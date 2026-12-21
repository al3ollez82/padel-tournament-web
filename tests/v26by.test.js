'use strict';
// v26by: event monitoring, the AI Assistant's fact sheet, and a revised document against the event (change report, accept or
// reject each change, the result checked before anything is written). Pure functions; the routes are tested in supabase/tests.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };
const acct = (id, firstName, lastName) => ({ id, firstName, lastName, username: id, role: 'player', is_approved: true });
const COURTS = [{ id: 'c1', name: 'Court 1', isActive: true }, { id: 'c2', name: 'Court 2', isActive: true }];

(async () => {
  const T = await import(path.join(root, 'supabase/functions/api/events/structure.js'));
  const X = await import(path.join(root, 'supabase/functions/api/events/matching.js'));
  const Mon = await import(path.join(root, 'supabase/functions/api/events/monitor.js'));
  const C = await import(path.join(root, 'supabase/functions/api/events/changes.js'));
  assert.ok(/^26(b[y-z]|c[a-z]|d[a-z])-1$/.test(E.APP_VERSION), 'version 26by-1 or later'); ok();
  const A = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont', 'Mia Rossi'].map((nm, i) => acct('a' + i, ...nm.split(' ')));
  const names = new Map(A.map((p) => [p.id, p.firstName + ' ' + p.lastName]));
  let k = 0; const newId = (p) => p + '_' + (++k);

  const G = await import(path.join(root, 'supabase/functions/api/events/groups.js'));
  A.push(acct('a6', 'Amal', 'Aziz'), acct('a7', 'Rana', 'Sami'));
  names.set('a6', 'Amal Aziz'); names.set('a7', 'Rana Sami');

  // ---- 26ca: an event of two groups (squads), as the importer stores it in the event's own tables
  const RED = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh'], BLUE = ['Lea Dupont', 'Mia Rossi', 'Amal Aziz', 'Rana Sami'];
  const doc = (matches, extra) => Object.assign({ event: { name: 'Team Night', eventDate: '2027-02-06', venue: 'JVT' }, courts: [], groups: [], teams: [], players: [],
    squads: [{ name: 'Red', captain: 'Sara Ali', players: RED.slice() }, { name: 'Blue', captain: 'Lea Dupont', players: BLUE.slice() }], matches }, extra || {});
  const M = (number, s1, s2, start, court) => ({ number, group: '', side1: s1, side2: s2, court: court || 'Court 1', start });
  const d0 = doc([M('1', ['Sara Ali', 'Maria Jose'], ['Lea Dupont', 'Mia Rossi'], '19:00'), M('2', ['Hana Khan', 'Noor Saleh'], ['Amal Aziz', 'Rana Sami'], '19:30')]);
  d0.people = X.matchDraft(d0, A);
  const rows = T.toCommit(T.buildPlan(d0, COURTS, {}), { newId });
  const ins = (t) => rows.ops.filter((o) => o.table === t && o.op === 'insert').map((o) => Object.assign({ event_id: 'ev1' }, o.row));
  const cur = () => {
    const groups = ins('event_groups').map((g) => Object.assign({ captain_id: '', tie_order: null }, g));
    rows.ops.filter((o) => o.table === 'event_groups' && o.op === 'update').forEach((o) => Object.assign(groups.find((g) => g.id === o.key.id), o.row));
    const mp = ins('event_match_players');
    return JSON.parse(JSON.stringify({
      event: { id: 'ev1', name: 'Team Night', event_date: '2027-02-06', venue: 'JVT', status: 'DRAFT', version: 3, model: 'GROUPS', match_minutes: 30 },
      groups, members: ins('event_group_members'), players: ins('event_players'), courts: COURTS,
      matches: ins('event_matches').map((m) => Object.assign({ status: 'SCHEDULED', score_a: null, score_b: null, version: 1 }, m, { players: mp.filter((x) => x.match_id === m.id) })),
    }));
  };
  const withNames = (c) => Object.assign(c, { names });
  const diffOf = (draft, c) => { draft.people = X.matchDraft(draft, A); const cc = withNames(c || cur()); return { c: cc, r: C.diff(cc, draft, T.buildPlan(draft, COURTS, {})) }; };

  // ---- the same document: nothing to change
  assert.deepStrictEqual(diffOf(doc(d0.matches)).r.changes, []); ok();

  // ---- a revised document: one time, one court, a new match, a new venue; nothing else
  {
    const d1 = doc([M('1', ['Sara Ali', 'Maria Jose'], ['Lea Dupont', 'Mia Rossi'], '20:00'), M('2', ['Hana Khan', 'Noor Saleh'], ['Amal Aziz', 'Rana Sami'], '19:30', 'Court 2'),
      M('3', ['Sara Ali', 'Hana Khan'], ['Mia Rossi', 'Rana Sami'], '20:30')]);
    d1.event.venue = 'JVT Padel Club';
    const { c, r } = diffOf(d1);
    assert.deepStrictEqual(r.changes.map((x) => x.kind + ' ' + x.item).sort().map((x) => x.replace(/ \(.*\)$/, '')), ['EVENT_FIELD Location / venue', 'MATCH_ADDED Match 3', 'MATCH_COURT Match 2', 'MATCH_TIME Match 1']);
    // accept the time and the new match; reject the court and the venue
    const sim = C.simulate(c, r.changes, r.changes.filter((x) => ['MATCH_TIME', 'MATCH_ADDED'].includes(x.kind)).map((x) => x.key), { newId });
    assert.deepStrictEqual(sim.errors, []);
    assert.ok(!sim.ops.some((o) => /^(tournaments|teams|groups|matches)$/.test(o.table)), 'never a tournament table');
    const nm = sim.ops.find((o) => o.op === 'insert' && o.table === 'event_matches').row;
    const gid = (n) => c.groups.find((g) => g.name === n).id;
    assert.deepStrictEqual([nm.group_a_id, nm.group_b_id, nm.start_time, nm.court_id], [gid('Red'), gid('Blue'), '20:30', 'c1']);
    assert.strictEqual(sim.ops.filter((o) => o.op === 'insert' && o.table === 'event_match_players').length, 4);
    assert.ok(sim.ops.some((o) => o.op === 'update' && o.table === 'event_matches' && o.row.start_time === '20:00'));
    ok();
  }

  // ---- a played match is locked
  {
    const c = cur(); c.matches[0].status = 'CONFIRMED'; c.matches[0].score_a = 6; c.matches[0].score_b = 2;
    const d2 = doc([M('1', ['Sara Ali', 'Maria Jose'], ['Lea Dupont', 'Mia Rossi'], '21:00'), M('2', ['Hana Khan', 'Noor Saleh'], ['Amal Aziz', 'Rana Sami'], '19:30')]);
    const { c: cc, r } = diffOf(d2, c);
    assert.deepStrictEqual(r.changes.map((x) => x.kind), ['MATCH_TIME']);
    assert.match(r.changes[0].locked, /played/);
    assert.ok(C.simulate(cc, r.changes, [r.changes[0].key], { newId }).errors.some((e) => /played/.test(e)));
    ok();
  }

  // ---- a player moves group; a new name without an account is added unresolved; a removed player is marked REMOVED, never deleted
  {
    const d3 = doc(d0.matches.slice());
    d3.squads[0].players = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Ghost Person'];
    d3.squads[1].players = ['Lea Dupont', 'Mia Rossi', 'Amal Aziz', 'Rana Sami'];
    const { r } = diffOf(d3);
    assert.ok(r.changes.some((x) => x.kind === 'PLAYER_ADDED' && x.item === 'Ghost Person'));
    const d4 = doc([M('1', ['Sara Ali', 'Maria Jose'], ['Lea Dupont', 'Mia Rossi'], '19:00')]);
    d4.squads[0].players = ['Sara Ali', 'Maria Jose']; d4.squads[1].players = ['Lea Dupont', 'Mia Rossi'];
    const { c: c4, r: r4 } = diffOf(d4);
    assert.deepStrictEqual(r4.changes.filter((x) => x.kind === 'PLAYER_REMOVED').map((x) => x.item).sort(), ['Amal Aziz', 'Hana Khan', 'Noor Saleh', 'Rana Sami']);
    const sim = C.simulate(c4, r4.changes, r4.changes.map((x) => x.key), { newId });
    assert.deepStrictEqual(sim.errors, []);
    assert.ok(!sim.ops.some((o) => o.table === 'event_players' && o.op === 'delete'));
    assert.strictEqual(sim.ops.filter((o) => o.table === 'event_players' && o.op === 'update' && o.row.status === 'REMOVED').length, 4);
    const keep = C.simulate(c4, r4.changes, r4.changes.filter((x) => x.kind === 'PLAYER_REMOVED').map((x) => x.key), { newId });
    assert.ok(keep.errors.length >= 1, 'removing players whose match stays is refused');
    ok();
  }

  // ---- monitoring and the AI fact sheet, on the event's own groups and matches
  {
    const c = cur();
    const gname = new Map(c.groups.map((g) => [g.id, g.name]));
    const side = (m, s) => m.players.filter((x) => x.side === s).map((x) => ({ playerId: x.player_id, name: names.get(x.player_id) }));
    const playOf = (ms) => ({
      groups: c.groups.map((g) => ({ id: g.id, name: g.name, captainId: g.captain_id, captainName: names.get(g.captain_id) || '', members: c.members.filter((m) => m.group_id === g.id).map((m) => ({ playerId: m.player_id, name: names.get(m.player_id) })) })),
      matches: ms.map((m) => ({ id: m.id, no: m.match_no, stage: m.stage, status: m.status, statusLabel: m.status, date: m.match_date, start: m.start_time, end: m.end_time, courtId: m.court_id, court: m.court_id ? 'Court 1' : '',
        groupA: { id: m.group_a_id, name: gname.get(m.group_a_id) }, groupB: { id: m.group_b_id, name: gname.get(m.group_b_id) }, pairA: side(m, 'A'), pairB: side(m, 'B'), scoreA: m.score_a, scoreB: m.score_b })),
      standings: G.standings(c.groups, ms), final: null, champion: null });
    const e = Object.assign({}, c.event, { status: 'PUBLISHED' });
    const ms = JSON.parse(JSON.stringify(c.matches)); ms[1].start_time = '19:00';      // same court, same time
    let m = Mon.monitor(Mon.live(e, playOf(ms), c.players), { nowLocal: '2027-02-01T10:00' });
    assert.ok(m.issues.some((i) => i.check === 'courts' && i.level === 'error'), JSON.stringify(m.issues));
    const ms2 = JSON.parse(JSON.stringify(c.matches)); ms2[1].players = ms2[0].players.map((x) => Object.assign({}, x, { match_id: ms2[1].id })); ms2[1].start_time = '19:00'; ms2[1].court_id = 'c2';
    m = Mon.monitor(Mon.live(e, playOf(ms2), c.players), { nowLocal: '2027-02-01T10:00' });
    assert.ok(m.issues.some((i) => i.check === 'clashes' && /Sara Ali/.test(i.message)), 'a player in two matches at once');
    m = Mon.monitor(Mon.live(e, playOf(c.matches), c.players), { nowLocal: '2027-02-06T19:20' });
    assert.ok(m.issues.some((i) => i.check === 'delays' && /Match 1/.test(i.item)), JSON.stringify(m.issues));
    m = Mon.monitor(Mon.live(e, playOf(c.matches), c.players), { nowLocal: '2027-02-07T09:00' });
    assert.strictEqual(m.issues.filter((i) => i.check === 'results').length, 2, 'both matches are due a result');
    const eps = c.players.concat([{ id: 'epx', player_id: null, source_name: 'Ghost Person', status: 'UNRESOLVED', group_name: 'Red' }]);
    m = Mon.monitor(Mon.live(e, playOf(c.matches), eps), { nowLocal: '2027-02-01T10:00' });
    assert.ok(m.issues.some((i) => i.check === 'players' && i.item === 'Ghost Person'));
    const done = JSON.parse(JSON.stringify(c.matches)); done.forEach((x) => Object.assign(x, { status: 'CONFIRMED', score_a: 3, score_b: 3 }));
    const L = Mon.live(e, playOf(done), c.players);
    m = Mon.monitor(L, { nowLocal: '2027-02-07T09:00' });
    assert.ok(m.issues.some((i) => i.check === 'standings' && /Level with/.test(i.message)), 'groups level on everything: the organizer decides');
    assert.ok(m.issues.some((i) => i.check === 'final' && /final can be set up/.test(i.message)));
    // the AI fact sheet: groups ranked, players never; names only, no ids or contact details
    const f = Mon.facts(L, m);
    const txt = JSON.stringify(f);
    assert.ok(/Sara Ali/.test(txt) && /Court 1/.test(txt) && f.matches.length === 2 && f.standings.length === 2 && f.standings.every((r) => r.group));
    assert.ok(/Groups are ranked, never players/.test(f.rankingRules));
    assert.ok(!/"a0"|playerId|phone|email/.test(txt));
    assert.ok(/ONLY/.test(Mon.ASK_SYSTEM) && /never claim/.test(Mon.ASK_SYSTEM) && /GROUPS only/.test(Mon.ASK_SYSTEM));
    assert.strictEqual(Mon.dubaiNow(new Date('2026-12-11T20:30:00Z')), '2026-12-12T00:30');
    ok();
  }

  // ---- wiring: routes with roles, the SQL function, the screens
  const svc = read('supabase/functions/api/events/service.js'), ui = read('js/events.js'), sql = read('supabase/52_events_apply.sql');
  assert.ok(svc.includes("'events/monitor': 'MANAGER'") && svc.includes("'events/ask': 'MANAGER'") && svc.includes("'events/import/changes': 'IMPORT'") && svc.includes("'events/import/apply': 'IMPORT'"));
  assert.ok(/apply: \{ importId/.test(svc) && /every change/.test(svc), '26ca: a revised document is written by events_write');
  assert.ok(/a match that has been played cannot be changed/.test(sql) && /revoke all on function public\.events_apply\(jsonb\) from public, anon, authenticated/.test(sql));
  const sql53 = read('supabase/53_event_groups.sql');
  assert.ok(/revoke all on function public\.events_write\(jsonb\)/.test(sql53) && /'53_event_groups\.sql'/.test(read('supabase/tests/run.mjs')));
  assert.ok(/'52_events_apply\.sql'/.test(read('supabase/tests/run.mjs')) && /'52_events_apply\.sql'/.test(read('supabase/tests/api.test.mjs')));
  assert.ok(/assistantTab/.test(ui) && /changesStep/.test(ui) && /'events\/ask'/.test(ui) && /'events\/import\/apply'/.test(ui) && /LIVE_TABS = \[[^\]]*'assistant'/.test(ui));
  ok();
  console.log(n + ' v26by tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
