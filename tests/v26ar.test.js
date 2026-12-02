// v26ar: Group Ranking labels (1st Group A ...) and switching the method on an existing tournament.
// (helpers copied from v26al)
// v26al: Overall Ranking tab, bracket map by Overall Ranking place (Ranked 1, Ranked 2 ...), knockout size from the map, recalculation on rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26ar');
function world(nTeams, groups, extra) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  s.players.push({ id: 'org1', username: 'org', firstName: 'O', lastName: 'O', gender: 'MALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= nTeams * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push(Object.assign({ id: 't', name: 'T', type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: nTeams, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' }, extra || {}));
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok);
  return s;
}
const idx = id => Number(String(id).replace(/\D/g, ''));
/** the team with the lower number wins every group match; the margin depends on the match so the table has no ties */
function playGroups(s) {
  assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => { const homeWins = idx(m.homeTeamId) < idx(m.awayTeamId); const w = 6, l = i % 5; assert(E.recordResult(s, m.id, homeWins ? w : l, homeWins ? l : w).ok); });
}
const upd = (s, extra) => E.updateTournament(s, 't', Object.assign({}, E.tournamentById(s, 't'), extra));
const save = (s, map, ctx) => E.runAction(s, ctx || ORG, 'saveBracketMap', { tid: 't', map });

const FULL = s => Object.assign({}, E.tournamentById(s, 't'), { type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM' });
const setSeeding = (s, v) => E.updateTournament(s, 't', Object.assign({}, FULL(s), { qualSeeding: v }));
test('1. Group Ranking: seed order and labels are 1st Group A, 2nd Group A, 1st Group B ...', () => {
  const s = world(12, 3); playGroups(s);
  assert(setSeeding(s, 'GROUP').ok);
  const rows = E.groupSeedRows(s, 't');
  assert.strictEqual(rows.length, 12);
  assert.deepStrictEqual(rows.slice(0, 5).map(r => r.seedLabel), ['1st Group A', '2nd Group A', '3rd Group A', '4th Group A', '1st Group B']);
  assert.deepStrictEqual(rows.map(r => r.seed), rows.map((r, i) => i + 1));
  const ui = fs.readFileSync(path.join(__dirname, '..', 'js/ui.js'), 'utf8');
  assert(/seedLabel/.test(ui) && /'Seed' : 'Rank'/.test(ui));
});
test('2. the bracket map offers group places in Group Ranking mode and Ranked n otherwise', () => {
  const s = world(12, 3);
  const labels = () => E.bracketMapView(s, 't').options.map(o => o.label);
  assert(labels().includes('Ranked 1') && !labels().includes('1st Group A'));
  assert(setSeeding(s, 'GROUP').ok);
  assert(labels().includes('1st Group A') && labels().includes('2nd Group B') && !labels().includes('Ranked 1'));
  const gA = E.groupsOf(s, 't').find(g => g.name.includes('A')), gB = E.groupsOf(s, 't').find(g => g.name.includes('B'));
  const map = { MAIN: { size: 4, slots: ['@' + gA.id + ':1', '@' + gB.id + ':2', '@' + gB.id + ':1', '@' + gA.id + ':2'] } };
  assert(E.runAction(s, ORG, 'saveBracketMap', { tid: 't', map }).ok);
  assert.deepStrictEqual(E.bracketMapView(s, 't').kinds[0].slots.map(x => x.label), ['1st Group A', '2nd Group B', '1st Group B', '2nd Group A']);
  assert(!E.runAction(s, ORG, 'saveBracketMap', { tid: 't', map: { MAIN: { size: 2, slots: ['@' + gA.id + ':9', ''] } } }).ok, 'a place that does not exist');
});
test('3. group places become teams when the groups finish, and the draw uses them', () => {
  const s = world(12, 3);
  assert(setSeeding(s, 'GROUP').ok);
  const gs = E.groupsOf(s, 't').slice().sort((a, b) => a.name < b.name ? -1 : 1);
  const map = { MAIN: { size: 4, slots: ['@' + gs[0].id + ':1', '@' + gs[1].id + ':2', '@' + gs[1].id + ':1', '@' + gs[0].id + ':2'] } };
  assert(E.runAction(s, ORG, 'saveBracketMap', { tid: 't', map }).ok);
  playGroups(s);
  const semis = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  assert.strictEqual(semis.length, 2);
  const win = g => E.standings(s, g.id)[0].teamId, second = g => E.standings(s, g.id)[1].teamId;
  assert.deepStrictEqual([semis[0].homeTeamId, semis[0].awayTeamId], [win(gs[0]), second(gs[1])]);
  assert.deepStrictEqual([semis[1].homeTeamId, semis[1].awayTeamId], [win(gs[1]), second(gs[0])]);
});
test('4. switching an existing tournament Overall <-> Group converts its bracket map; unmatched places become open', () => {
  const s = world(12, 3); playGroups(s);
  const map = { MAIN: { size: 4, slots: ['#1', '#4', '#2', '#3'] } };
  assert(E.runAction(s, ORG, 'saveBracketMap', { tid: 't', map }).ok);
  const top = E.overallRanking(s, 't');
  assert(setSeeding(s, 'GROUP').ok);
  const toks = E.bracketMapOf(E.tournamentById(s, 't')).MAIN.slots;
  assert(toks.every(x => x[0] === '@'), toks.join());
  const first = E.parseMapTokenForTest ? 0 : 0; assert.strictEqual(first, 0);
  assert.deepStrictEqual(E.bracketMapView(s, 't').kinds[0].slots.map(x => x.teamId), [top[0], top[3], top[1], top[2]].map(r => r.teamId), 'same teams as before');
  assert(setSeeding(s, 'OVERALL').ok);
  assert.deepStrictEqual(E.bracketMapOf(E.tournamentById(s, 't')).MAIN.slots, ['#1', '#4', '#2', '#3'], 'and back');
  // before the groups finish the places cannot be matched: open slots
  const s2 = world(12, 3);
  assert(E.runAction(s2, ORG, 'saveBracketMap', { tid: 't', map }).ok); assert(setSeeding(s2, 'GROUP').ok);
  assert.deepStrictEqual(E.bracketMapOf(E.tournamentById(s2, 't')).MAIN.slots, ['', '', '', '']);
});
