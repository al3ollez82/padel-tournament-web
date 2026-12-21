'use strict';
// v26bu: the event structure from an import (supabase/functions/api/events/structure.js): courts, fixed pairs or changing
// partners, groups in seed order, teams from the matches, squads, the problems it reports, and the rows for the real tables.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };
const acct = (id, firstName, lastName) => ({ id, firstName, lastName, username: id, role: 'player', is_approved: true });
const COURTS = [{ id: 'c1', name: 'Court 1', isActive: true }, { id: 'c2', name: 'Court 2', isActive: true }, { id: 'cx', name: 'Centre Court', isActive: true }, { id: 'old', name: 'Court 9', isActive: false }];

(async () => {
  const T = await import(path.join(root, 'supabase/functions/api/events/structure.js'));
  const X = await import(path.join(root, 'supabase/functions/api/events/matching.js'));
  assert.ok(/^26(b[u-z]|c[a-z]|d[a-z])-1$/.test(E.APP_VERSION), 'version 26bu-1 or later'); ok();

  // ---- courts
  const C = (name) => { const r = T.matchCourt(name, COURTS); return r ? r.court.id + ':' + r.how : ''; };
  assert.strictEqual(C('court 1'), 'c1:NAME'); assert.strictEqual(C('C2'), 'c2:NUMBER'); assert.strictEqual(C('Court #1'), 'c1:NAME');
  assert.strictEqual(C('centre  court'), 'cx:NAME'); assert.strictEqual(C('Court 9'), '', 'an inactive court is not used'); assert.strictEqual(C('Main court 2'), '', 'other words: the admin picks');
  ok();

  const A = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont', 'Zainab Omar', 'Amal Aziz', 'Rana Sami'].map((nm, i) => acct('a' + i, ...nm.split(' ')));
  const plan = (draft, map) => { draft.people = X.matchDraft(draft, A); return T.buildPlan(draft, COURTS, map); };

  // ---- 26ca: squads become groups; every match is one group against another, each side a pair from its own group
  const squads = { event: { name: 'Team Challenge', eventDate: '2027-01-23', venue: 'JVT', category: 'LADIES' }, courts: [], groups: [], teams: [], players: [],
    squads: [{ name: 'Red', captain: 'Sara Ali', players: ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh'] }, { name: 'Blue', captain: 'Lea Dupont', players: ['Lea Dupont', 'Zainab Omar', 'Amal Aziz', 'Ghost Name'] }],
    matches: [
      { number: '1', group: '', round: '1', side1: ['Sara Ali', 'Maria Jose'], side2: ['Lea Dupont', 'Zainab Omar'], court: 'C1', date: '', start: '18:00', end: '18:30' },
      { number: '2', group: '', round: '1', side1: ['Hana Khan', 'Noor Saleh'], side2: ['Amal Aziz', 'Lea Dupont'], court: '', date: '', start: '', end: '' },
    ] };
  const p1 = plan(squads);
  assert.strictEqual(p1.kind, 'GROUPS'); assert.strictEqual(p1.tournament, null, 'no tournament is made');
  assert.deepStrictEqual(p1.groups.map((g) => [g.name, g.captainId, g.entries.map((e) => e.playerId || e.name)]), [['Red', 'a0', ['a0', 'a1', 'a2', 'a3']], ['Blue', 'a4', ['a4', 'a5', 'a6', 'Ghost Name']]]);
  assert.deepStrictEqual(p1.matches.map((m) => [m.groupAName, m.groupBName, m.courtId, m.date]), [['Red', 'Blue', 'c1', '2027-01-23'], ['Red', 'Blue', '', '2027-01-23']]);
  const msg = (lvl, item) => p1.issues.filter((i) => i.level === lvl && i.item === item).map((i) => i.message).join(' | ');
  assert.match(msg('warning', 'Blue'), /Ghost Name has no account/); assert.match(msg('warning', 'Match 2'), /no start time/); assert.match(msg('warning', 'Match 2'), /no court/);
  assert.ok(!p1.issues.some((i) => i.level === 'error'), JSON.stringify(p1.issues));
  ok();

  // ---- a pair made of two groups, or a side from neither group, is an error
  const bad = JSON.parse(JSON.stringify(squads)); delete bad.people;
  bad.matches = [{ number: '1', group: '', round: '1', side1: ['Sara Ali', 'Lea Dupont'], side2: ['Zainab Omar', 'Amal Aziz'], court: 'C1', start: '18:00' }];
  assert.ok(plan(bad).issues.some((i) => i.level === 'error'), 'a pair must come from one group');
  ok();

  // ---- pools of pairs (the old "Group A" lists): each pair is its own group, the pool kept as a label; a court is mapped by the admin
  const pairs = { event: { name: 'Pairs Cup', eventDate: '2027-02-01' }, courts: [{ name: 'Court 1' }, { name: 'Court X' }], groups: [{ name: 'Group A' }], squads: [],
    players: ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh'].map((name) => ({ name, group: 'Group A', ranking: '2' })),
    teams: [{ name: 'Falcons', group: 'Group A', players: ['Sara Ali', 'Maria Jose'] }],
    matches: [{ number: '1', group: 'Group A', round: '1', side1: ['Falcons'], side2: ['Hana Khan', 'Noor Saleh'], court: 'Court X', start: '19:00' }] };
  const p2 = plan(pairs);
  assert.strictEqual(p2.kind, 'PAIRS');
  assert.deepStrictEqual(p2.groups.map((g) => [g.name, g.pool, g.entries.length]), [['Falcons', 'Group A', 2], ['Hana Khan & Noor Saleh', 'Group A', 2]]);
  assert.ok(p2.issues.some((i) => i.level === 'error' && i.item === 'Court X')); assert.ok(p2.issues.some((i) => /never single players|not used/.test(i.message)), 'individual rankings are not used');
  const p2b = T.buildPlan(pairs, COURTS, { 'court x': 'c2' });
  assert.strictEqual(p2b.courts[1].how, 'ADMIN'); assert.strictEqual(p2b.matches[0].courtId, 'c2'); assert.ok(!p2b.issues.some((i) => i.level === 'error'));
  assert.strictEqual(T.buildPlan(pairs, COURTS, { 'court x': '' }).courts[1].how, 'NONE', 'the admin may leave a court empty');
  assert.strictEqual(T.buildPlan(pairs, COURTS, { 'court x': 'old' }).courts[1].how, 'GONE');
  ok();

  // ---- a social event: groups (squads) without matches
  const soc = { event: { name: 'Social', eventDate: '2027-03-01' }, courts: [], groups: [], teams: [], matches: [], players: [{ name: 'Sara Ali' }, { name: 'Rana Sami' }], squads: [{ name: 'Red', captain: 'Sara Ali', players: ['Rana Sami', 'Nobody Here'] }] };
  const p3 = plan(soc);
  assert.strictEqual(p3.tournament, null); assert.strictEqual(p3.matches.length, 0); assert.ok(p3.issues.some((i) => i.item === 'Red'));
  ok();

  // ---- rows for the event's own tables (written by events_write)
  let k = 0; const newId = (p) => p + (++k);
  const r1 = T.toCommit(p1, { newId });
  assert.deepStrictEqual(r1.totals, { groups: 2, members: 7, matches: 2, knockouts: 0, pairs: 4, rounds: 1, courts: 1, players: 8, enrolled: 7, unresolved: 1 });
  const tables = [...new Set(r1.ops.map((o) => o.table))];
  assert.deepStrictEqual(tables.sort(), ['event_courts', 'event_fixtures', 'event_group_members', 'event_groups', 'event_match_players', 'event_matches', 'event_players', 'event_rounds']);
  assert.ok(!r1.ops.some((o) => /^(tournaments|teams|groups|matches)$/.test(o.table)), 'nothing is written to tournament tables');
  const mp = r1.ops.filter((o) => o.table === 'event_match_players').map((o) => o.row);
  const gOf = new Map(r1.ops.filter((o) => o.table === 'event_group_members').map((o) => [o.row.player_id, o.row.group_id]));
  assert.ok(mp.every((r) => gOf.get(r.player_id) === r.group_id), 'every pair belongs to its own group');
  assert.deepStrictEqual(r1.ops.filter((o) => o.table === 'event_groups' && o.op === 'update').map((o) => o.row.captain_id), ['a0', 'a4']);
  assert.ok(r1.ops.filter((o) => o.table === 'event_players').every((o) => (o.row.status === 'ENROLLED') === !!o.row.player_id));
  const sql = read('supabase/53_event_groups.sql'), sql58 = read('supabase/58_event_knockouts.sql');      // 26ct: 58 adds event_matches columns
  for (const o of r1.ops) for (const c of Object.keys(o.row || {})) assert.ok(o.table === 'event_players' || new RegExp('create table if not exists public\\.' + o.table + ' \\([\\s\\S]*?\\n  ' + c + '\\s').test(sql) || new RegExp('alter table public\\.' + o.table + ' add column if not exists ' + c + '\\s').test(sql58), o.table + '.' + c + ' is a real column');
  const r2 = T.toCommit(p2b, { newId });
  assert.strictEqual(r2.ops.filter((o) => o.table === 'event_groups').every((o) => o.row.pool === 'Group A'), true);
  ok();

  // ---- wiring
  const svc = read('supabase/functions/api/events/service.js');
  assert.ok(svc.includes("'events/import/structure': 'IMPORT'") && svc.includes("'events/import/court': 'IMPORT'") && svc.includes("'IMPORT_COURT_SET'"));
  const ui = read('js/events.js');
  assert.ok(/structureStep/.test(ui) && /step=structure/.test(ui) && /'events\/import\/court'/.test(ui));
  ok();
  console.log(n + ' v26bu tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
