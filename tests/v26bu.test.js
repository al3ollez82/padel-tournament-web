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
  assert.ok(/^26b[u-z]-1$/.test(E.APP_VERSION), 'version 26bu-1 or later'); ok();

  // ---- courts
  const C = (name) => { const r = T.matchCourt(name, COURTS); return r ? r.court.id + ':' + r.how : ''; };
  assert.strictEqual(C('court 1'), 'c1:NAME'); assert.strictEqual(C('C2'), 'c2:NUMBER'); assert.strictEqual(C('Court #1'), 'c1:NAME');
  assert.strictEqual(C('centre  court'), 'cx:NAME'); assert.strictEqual(C('Court 9'), '', 'an inactive court is not used'); assert.strictEqual(C('Main court 2'), '', 'other words: the admin picks');
  ok();

  const A = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont', 'Zainab Omar', 'Amal Aziz', 'Rana Sami'].map((nm, i) => acct('a' + i, ...nm.split(' ')));
  const plan = (draft, map) => { draft.people = X.matchDraft(draft, A); return T.buildPlan(draft, COURTS, map); };

  // ---- fixed pairs: teams named + pairs from matches, groups in seed order
  const fixed = {
    event: { name: 'Pairs Cup', eventDate: '2027-01-23', venue: 'JVT', category: 'LADIES' }, courts: [], groups: [{ name: 'Group A' }, { name: 'Group B' }], squads: [],
    players: [{ name: 'Sara Ali', group: 'Group A', ranking: '2' }, { name: 'Maria Jose', group: 'Group A', ranking: '2' }, { name: 'Hana Khan', group: 'Group A', ranking: '1' }, { name: 'Noor Saleh', group: 'Group A', ranking: '1' }],
    teams: [{ name: 'Falcons', group: 'Group A', players: ['Sara Ali', 'Maria Jose'] }],
    matches: [
      { number: '1', group: 'Group A', round: '1', side1: ['Falcons'], side2: ['Hana Khan', 'Noor Saleh'], court: 'C1', date: '', start: '18:00', end: '18:30' },
      { number: '2', group: 'Group B', round: '', side1: ['Lea Dupont', 'Zainab Omar'], side2: ['Amal Aziz', 'Ghost Name'], court: '', date: '2027-01-24', start: '', end: '' },
    ],
  };
  const p1 = plan(fixed);
  assert.strictEqual(p1.kind, 'FIXED'); assert.strictEqual(p1.tournament.type, 'GROUP_STAGE'); assert.strictEqual(p1.tournament.category, 'LADIES'); assert.strictEqual(p1.tournament.multiDate, true);
  assert.deepStrictEqual(p1.teams.map((t) => [t.name, t.names.join('+'), t.group, t.source]), [['Falcons', 'Sara Ali+Maria Jose', 'Group A', 'document'], ['', 'Hana Khan+Noor Saleh', 'Group A', 'match'], ['', 'Lea Dupont+Zainab Omar', 'Group B', 'match'], ['', 'Amal Aziz+Ghost Name', 'Group B', 'match']]);
  assert.deepStrictEqual(p1.groups.map((g) => [g.name, g.entries.map((e) => e.name)]), [['Group A', ['Hana Khan & Noor Saleh', 'Falcons']], ['Group B', ['Lea Dupont & Zainab Omar', 'Amal Aziz & Ghost Name']]], 'seed 1 first');
  assert.strictEqual(p1.matches[0].home.team.name, 'Falcons'); assert.strictEqual(p1.matches[0].courtId, 'c1'); assert.strictEqual(p1.matches[0].date, '2027-01-23', 'the event date when the match has none');
  const msg = (lvl, item) => p1.issues.filter((i) => i.level === lvl && i.item === item).map((i) => i.message).join(' | ');
  assert.match(msg('error', 'Amal Aziz & Ghost Name'), /no account yet \(Ghost Name\)/);
  assert.match(msg('warning', 'Match 2'), /no start time/); assert.match(msg('warning', 'Match 2'), /no court/);
  ok();

  // ---- changing partners: Americano with players in groups
  const rot = { event: { name: 'Americano', eventDate: '2027-02-01' }, courts: [{ name: 'Court 1' }, { name: 'Court X' }], groups: [{ name: 'A' }], squads: [], teams: [],
    players: ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh'].map((name) => ({ name, group: 'A' })),
    matches: [{ number: '1', group: 'A', round: '1', side1: ['Sara Ali', 'Maria Jose'], side2: ['Hana Khan', 'Noor Saleh'], court: 'Court 1', start: '19:00' }, { number: '2', group: 'A', round: '2', side1: ['Sara Ali', 'Hana Khan'], side2: ['Maria Jose', 'Noor Saleh'], court: 'Court X', start: '19:20' }] };
  const p2 = plan(rot);
  assert.strictEqual(p2.kind, 'ROTATING'); assert.strictEqual(p2.tournament.type, 'AMERICANO'); assert.strictEqual(p2.tournament.enrollmentType, 'INDIVIDUAL'); assert.strictEqual(p2.tournament.capacity, 4);
  assert.strictEqual(p2.teams.length, 0); assert.strictEqual(p2.groups[0].entries.length, 4);
  assert.ok(p2.issues.some((i) => i.level === 'error' && i.item === 'Court X')); assert.ok(p2.issues.some((i) => i.item === 'Scoring'));
  const p2b = T.buildPlan(rot, COURTS, { 'court x': 'c2' });
  assert.strictEqual(p2b.courts[1].how, 'ADMIN'); assert.strictEqual(p2b.matches[1].courtId, 'c2'); assert.ok(!p2b.issues.some((i) => i.level === 'error'));
  assert.strictEqual(T.buildPlan(rot, COURTS, { 'court x': '' }).courts[1].how, 'NONE', 'the admin may leave a court empty');
  assert.strictEqual(T.buildPlan(rot, COURTS, { 'court x': 'old' }).courts[1].how, 'GONE');
  ok();

  // ---- a social event has no tournament; squads keep their members
  const soc = { event: { name: 'Social', eventDate: '2027-03-01' }, courts: [], groups: [], teams: [], matches: [], players: [{ name: 'Sara Ali' }, { name: 'Rana Sami' }], squads: [{ name: 'Red', captain: 'Sara Ali', players: ['Rana Sami', 'Nobody Here'] }] };
  const p3 = plan(soc);
  assert.strictEqual(p3.kind, 'NONE'); assert.strictEqual(p3.tournament, null); assert.deepStrictEqual(p3.squads[0].playerIds, ['a7']); assert.strictEqual(p3.squads[0].captainId, 'a0');
  assert.ok(p3.issues.some((i) => i.item === 'Red'));
  ok();

  // ---- rows for the real tables
  let k = 0; const newId = (p) => p + (++k);
  const r1 = T.toCommit(p1, { tournamentId: 't1', newId });
  assert.deepStrictEqual(Object.keys(r1.tournament).sort(), ['capacity', 'category', 'date', 'drawMethod', 'drawOption', 'enrollmentType', 'fees', 'fixedPairs', 'id', 'isActive', 'level', 'location', 'name', 'rankingType', 'scoringMode', 'scoringTarget', 'stage', 'status', 'type']);
  assert.strictEqual(r1.teams.length, 3, 'a team with a member without an account is left out');
  assert.strictEqual(r1.groups[0].teamIds.length, 2); assert.strictEqual(r1.matches[0].homeTeamId, r1.teams[0].id); assert.strictEqual(r1.matches[1].awayTeamId, '');
  assert.deepStrictEqual(r1.matchMeta[0], { match_id: r1.matches[0].id, match_no: '1', end_time: '18:30', format: '', notes: '', source_line: '' });
  assert.ok(r1.players.every((p) => (p.status === 'ENROLLED') === !!p.player_id));
  const r2 = T.toCommit(p2b, { tournamentId: 't2', newId });
  assert.deepStrictEqual(r2.matches[1].homePlayerIds, ['a0', 'a2']); assert.strictEqual(r2.matches[1].round, 2); assert.strictEqual(r2.groups[0].playerIds.length, 4);
  const r3 = T.toCommit(p3, { tournamentId: '', newId });
  assert.strictEqual(r3.tournament, null); assert.strictEqual(r3.squads[0].captain_id, 'a0'); assert.ok(r3.players.find((p) => p.source_name === 'Rana Sami').squad_id);
  const cols = (t) => (read('supabase/functions/api/core.js').match(new RegExp('  ' + t + ": \\[([^\\]]+)\\]")) || [])[1];
  for (const [t, row] of [['tournaments', r1.tournament], ['teams', r1.teams[0]], ['groups', r1.groups[0]], ['matches', r1.matches[0]]]) for (const c of Object.keys(row)) assert.ok(cols(t).includes("'" + c + "'"), t + '.' + c + ' is a real column');
  ok();

  // ---- wiring
  const svc = read('supabase/functions/api/events/service.js');
  assert.ok(svc.includes("'events/import/structure': 'IMPORT'") && svc.includes("'events/import/court': 'IMPORT'") && svc.includes("'IMPORT_COURT_SET'"));
  const ui = read('js/events.js');
  assert.ok(/structureStep/.test(ui) && /step=structure/.test(ui) && /'events\/import\/court'/.test(ui));
  ok();
  console.log(n + ' v26bu tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
