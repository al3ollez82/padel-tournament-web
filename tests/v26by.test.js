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
  assert.ok(/^26b[y-z]-1$/.test(E.APP_VERSION), 'version 26by-1 or later'); ok();
  const A = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont', 'Mia Rossi'].map((nm, i) => acct('a' + i, ...nm.split(' ')));
  const names = new Map(A.map((p) => [p.id, p.firstName + ' ' + p.lastName]));
  let k = 0; const newId = (p) => p + '_' + (++k);

  // ---- an event with fixed pairs, as phase 7 stores it
  const doc = (matches, extra) => Object.assign({ event: { name: 'Pairs Night', eventDate: '2027-02-06', venue: 'JVT' }, courts: [], groups: [{ name: 'A' }], squads: [], players: [],
    teams: [{ name: '', group: 'A', players: ['Sara Ali', 'Maria Jose'] }, { name: '', group: 'A', players: ['Hana Khan', 'Noor Saleh'] }, { name: '', group: 'A', players: ['Lea Dupont', 'Mia Rossi'] }], matches }, extra || {});
  const M = (number, s1, s2, start, court) => ({ number, group: 'A', side1: s1, side2: s2, court: court || 'Court 1', start });
  const d0 = doc([M('1', ['Sara Ali', 'Maria Jose'], ['Hana Khan', 'Noor Saleh'], '19:00'), M('2', ['Sara Ali', 'Maria Jose'], ['Lea Dupont', 'Mia Rossi'], '19:30')]);
  d0.people = X.matchDraft(d0, A);
  const rows = T.toCommit(T.buildPlan(d0, COURTS, {}), { tournamentId: 't1', newId, today: '2026-12-11' });
  const cur = () => JSON.parse(JSON.stringify({
    event: { id: 'ev1', name: 'Pairs Night', event_date: '2027-02-06', venue: 'JVT', status: 'DRAFT', version: 3, tournament_id: 't1', match_minutes: 30 },
    tournament: { id: 't1', type: 'GROUP_STAGE' }, teams: rows.teams.map((x) => Object.assign({ tournamentId: 't1' }, x)), groups: rows.groups.map((x) => Object.assign({ tournamentId: 't1' }, x)),
    matches: rows.matches.map((x) => Object.assign({ tournamentId: 't1' }, x)), meta: rows.matchMeta.map((x) => Object.assign({ event_id: 'ev1' }, x)),
    players: rows.players.map((x) => Object.assign({ event_id: 'ev1' }, x)), courts: COURTS }));
  const withNames = (c) => Object.assign(c, { names });
  const diffOf = (draft, c) => { draft.people = X.matchDraft(draft, A); const cc = withNames(c || cur()); return { c: cc, r: C.diff(cc, draft, T.buildPlan(draft, COURTS, {})) }; };

  // ---- the same document: nothing to change
  assert.deepStrictEqual(diffOf(doc(d0.matches)).r.changes, []); ok();

  // ---- a revised document: one time, one court, a new match, a new venue; nothing else
  {
    const d1 = doc([M('1', ['Sara Ali', 'Maria Jose'], ['Hana Khan', 'Noor Saleh'], '20:00'), M('2', ['Sara Ali', 'Maria Jose'], ['Lea Dupont', 'Mia Rossi'], '19:30', 'Court 2'),
      M('3', ['Hana Khan', 'Noor Saleh'], ['Lea Dupont', 'Mia Rossi'], '20:30')]);
    d1.event.venue = 'JVT Padel Club';
    const { c, r } = diffOf(d1);
    assert.deepStrictEqual(r.changes.map((x) => x.kind + ' ' + x.item).sort(), ['EVENT_FIELD Location / venue', 'MATCH_ADDED Match 3', 'MATCH_COURT Match 2', 'MATCH_TIME Match 1']);
    const t = r.changes.find((x) => x.kind === 'MATCH_TIME'); assert.deepStrictEqual([t.from, t.to], ['2027-02-06 19:00', '2027-02-06 20:00']);
    // accept the time and the new match; reject the court and the venue
    const sim = C.simulate(c, r.changes, r.changes.filter((x) => ['MATCH_TIME', 'MATCH_ADDED'].includes(x.kind)).map((x) => x.key), { newId, today: '2026-12-11' });
    assert.deepStrictEqual(sim.errors, []);
    const kinds = sim.ops.map((o) => o.op + ' ' + o.table).sort();
    assert.deepStrictEqual(kinds, ['insert event_match_meta', 'insert matches', 'update matches']);
    const ins = sim.ops.find((o) => o.op === 'insert' && o.table === 'matches').row;
    const tm = (ids) => c.teams.find((x) => x.playerIds.slice().sort().join() === ids.slice().sort().join()).id;
    assert.deepStrictEqual([ins.homeTeamId, ins.awayTeamId, ins.time, ins.courtId, ins.status], [tm(['a2', 'a3']), tm(['a4', 'a5']), '20:30', 'c1', 'NOT_STARTED']);
    assert.deepStrictEqual(sim.ops.find((o) => o.op === 'update').row, { time: '20:00' });
    ok();
  }

  // ---- a played match is locked; a time the document leaves out is not erased
  {
    const c = cur(); c.matches[0].status = 'FINISHED'; c.matches[0].homeScore = 6; c.matches[0].awayScore = 2;
    const d2 = doc([M('1', ['Sara Ali', 'Maria Jose'], ['Hana Khan', 'Noor Saleh'], '21:00'), M('2', ['Sara Ali', 'Maria Jose'], ['Lea Dupont', 'Mia Rossi'], '')]);
    const { c: cc, r } = diffOf(d2, c);
    assert.deepStrictEqual(r.changes.map((x) => x.kind + ' ' + x.item), ['MATCH_TIME Match 1']);
    assert.match(r.changes[0].locked, /played/);
    assert.match(C.simulate(cc, r.changes, [r.changes[0].key], { newId }).errors[0], /played/);
    ok();
  }

  // ---- partnerships change: two pairs out, two pairs in; a match on a removed pair must go with it
  {
    const d3 = doc([M('1', ['Sara Ali', 'Hana Khan'], ['Maria Jose', 'Noor Saleh'], '19:00'), M('2', ['Sara Ali', 'Hana Khan'], ['Lea Dupont', 'Mia Rossi'], '19:30')]);
    d3.teams = [{ name: '', group: 'A', players: ['Sara Ali', 'Hana Khan'] }, { name: '', group: 'A', players: ['Maria Jose', 'Noor Saleh'] }, { name: '', group: 'A', players: ['Lea Dupont', 'Mia Rossi'] }];
    const { c, r } = diffOf(d3);
    const kinds = r.changes.map((x) => x.kind).sort();
    assert.deepStrictEqual(kinds, ['MATCH_PLAYERS', 'MATCH_PLAYERS', 'TEAM_ADDED', 'TEAM_ADDED', 'TEAM_REMOVED', 'TEAM_REMOVED']);
    const only = (ks) => r.changes.filter((x) => ks.includes(x.kind)).map((x) => x.key);
    const half = C.simulate(c, r.changes, only(['TEAM_REMOVED']), { newId });
    assert.ok(half.errors.some((e) => /removed/.test(e)), 'removing the pairs alone leaves matches without a pair');
    const noTeams = C.simulate(c, r.changes, only(['MATCH_PLAYERS']), { newId });
    assert.ok(noTeams.errors.some((e) => /Accept that new pair/.test(e)));
    const all = C.simulate(c, r.changes, r.changes.map((x) => x.key), { newId });
    assert.deepStrictEqual(all.errors, []);
    const ep = all.ops.filter((o) => o.table === 'event_players' && o.op === 'update');
    assert.strictEqual(ep.length, 4, 'the four players whose pair changed get their new team');
    assert.ok(all.ops.some((o) => o.table === 'groups' && o.op === 'update'));
    ok();
  }

  // ---- players: a new name without an account is added unresolved; a removed player is marked REMOVED, never deleted
  {
    const d4 = doc(d0.matches.slice());
    d4.players = [{ name: 'Ghost Person', group: 'A' }];
    d4.teams = d4.teams.slice(0, 2); d4.matches = d4.matches.slice(0, 1);
    const { c, r } = diffOf(d4);
    const add = r.changes.find((x) => x.kind === 'PLAYER_ADDED'); assert.strictEqual(add.item, 'Ghost Person');
    const rm = r.changes.filter((x) => x.kind === 'PLAYER_REMOVED').map((x) => x.item).sort(); assert.deepStrictEqual(rm, ['Lea Dupont', 'Mia Rossi']);
    const sim = C.simulate(c, r.changes, r.changes.map((x) => x.key), { newId });
    assert.deepStrictEqual(sim.errors, []);
    assert.ok(!sim.ops.some((o) => o.table === 'event_players' && o.op === 'delete'));
    assert.strictEqual(sim.ops.filter((o) => o.table === 'event_players' && o.op === 'update' && o.row.status === 'REMOVED').length, 2);
    assert.strictEqual(sim.ops.find((o) => o.table === 'event_players' && o.op === 'insert').row.status, 'UNRESOLVED');
    const keepPair = C.simulate(c, r.changes, r.changes.filter((x) => x.kind !== 'TEAM_REMOVED' && x.kind !== 'MATCH_REMOVED').map((x) => x.key), { newId });
    assert.ok(keepPair.errors.length >= 1, 'removing players whose pair and match stay is refused');
    ok();
  }

  // ---- the shape must stay: fixed pairs cannot become an Americano from a document
  {
    const d5 = doc([M('1', ['Sara Ali', 'Maria Jose'], ['Hana Khan', 'Noor Saleh'], '19:00'), M('2', ['Sara Ali', 'Hana Khan'], ['Maria Jose', 'Noor Saleh'], '19:30')]);
    d5.teams = []; d5.players = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh'].map((name) => ({ name, group: 'A' }));
    assert.match(diffOf(d5).r.blocked[0], /fixed pairs|changing partners/);
    ok();
  }

  // ---- monitoring
  {
    const s = { players: A, tournaments: [{ id: 't1', type: 'GROUP_STAGE', isDraft: false }], courts: COURTS, teams: cur().teams, groups: cur().groups, matches: cur().matches };
    s.matches[1].time = '19:00';      // same court, same time: a court clash, and Sara and Maria play twice at once
    const e = Object.assign(cur().event, { status: 'PUBLISHED' });
    const L = Mon.live(e, cur().players, cur().meta, s);
    let m = Mon.monitor(L, { nowLocal: '2027-02-01T10:00' });
    assert.ok(m.issues.some((i) => i.check === 'courts' && i.level === 'error'));
    assert.ok(m.issues.some((i) => i.check === 'clashes' && /Sara Ali/.test(i.message)));
    s.matches[1].time = '19:30';
    m = Mon.monitor(Mon.live(e, cur().players, cur().meta, s), { nowLocal: '2027-02-06T19:20' });
    const late = m.issues.find((i) => i.check === 'delays'); assert.ok(late && /Match 1/.test(late.item) && /1 later match/.test(late.message), JSON.stringify(m.issues));
    m = Mon.monitor(Mon.live(e, cur().players, cur().meta, s), { nowLocal: '2027-02-07T09:00' });
    assert.strictEqual(m.issues.filter((i) => i.check === 'results').length, 2, 'both matches are due a result');
    const eps = cur().players.concat([{ id: 'epx', player_id: null, source_name: 'Ghost Person', status: 'UNRESOLVED', group_name: 'A' }]);
    m = Mon.monitor(Mon.live(e, eps, cur().meta, s), { nowLocal: '2027-02-01T10:00' });
    assert.ok(m.issues.some((i) => i.check === 'players' && i.item === 'Ghost Person'));
    const tDraft = Object.assign({}, s, { tournaments: [{ id: 't1', type: 'GROUP_STAGE', isDraft: true }] });
    assert.ok(Mon.monitor(Mon.live(e, cur().players, cur().meta, tDraft), { nowLocal: '2027-02-01T10:00' }).issues.some((i) => i.check === 'event' && i.level === 'error'));
    ok();
    // the AI fact sheet: names, matches and problems; no ids or contact details
    const f = Mon.facts(L, m, {});
    const txt = JSON.stringify(f);
    assert.ok(/Sara Ali/.test(txt) && /Court 1/.test(txt) && f.matches.length === 2);
    assert.ok(!/"a0"|playerId|phone|email/.test(txt));
    assert.ok(/ONLY/.test(Mon.ASK_SYSTEM) && /never claim/.test(Mon.ASK_SYSTEM));
    assert.strictEqual(Mon.dubaiNow(new Date('2026-12-11T20:30:00Z')), '2026-12-12T00:30');
    ok();
  }

  // ---- wiring: routes with roles, the SQL function, the screens
  const svc = read('supabase/functions/api/events/service.js'), ui = read('js/events.js'), sql = read('supabase/52_events_apply.sql');
  assert.ok(svc.includes("'events/monitor': 'MANAGER'") && svc.includes("'events/ask': 'MANAGER'") && svc.includes("'events/import/changes': 'IMPORT'") && svc.includes("'events/import/apply': 'IMPORT'"));
  assert.ok(/rpc\('events_apply'/.test(svc) && /every change/.test(svc));
  assert.ok(/a match that has been played cannot be changed/.test(sql) && /revoke all on function public\.events_apply\(jsonb\) from public, anon, authenticated/.test(sql));
  assert.ok(/'52_events_apply\.sql'/.test(read('supabase/tests/run.mjs')) && /'52_events_apply\.sql'/.test(read('supabase/tests/api.test.mjs')));
  assert.ok(/assistantTab/.test(ui) && /changesStep/.test(ui) && /'events\/ask'/.test(ui) && /'events\/import\/apply'/.test(ui) && /LIVE_TABS = \[[^\]]*'assistant'/.test(ui));
  ok();
  console.log(n + ' v26by tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
