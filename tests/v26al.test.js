// v26al: Overall Ranking tab, bracket map by Overall Ranking place (Ranked 1, Ranked 2 ...), knockout size from the map, recalculation on rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26al');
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
const QF = ['#1', '#8', '#4', '#5', '#2', '#7', '#3', '#6'];       // QF1 1 v 8, QF2 4 v 5, QF3 2 v 7, QF4 3 v 6

test('1. Overall Ranking: one table with every team of every group and all the requested columns', () => {
  const s = world(8, 2); playGroups(s);
  const rows = E.overallRanking(s, 't');
  assert.strictEqual(rows.length, 8);
  assert.deepStrictEqual(rows.map(r => r.rank), [1, 2, 3, 4, 5, 6, 7, 8]);
  ['rank', 'teamId', 'group', 'played', 'wins', 'ties', 'losses', 'matchPoints', 'gamesPerMatch', 'gamesWon'].forEach(k => assert(k in rows[0], 'column ' + k));
  assert.deepStrictEqual([...new Set(rows.map(r => r.group))].sort(), ['Group A', 'Group B']);
  rows.forEach(r => { assert.strictEqual(r.played, 3); assert.strictEqual(r.matchPoints, r.wins * 3 + r.ties); });
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    assert(a.matchPoints > b.matchPoints || (a.matchPoints === b.matchPoints && (a.gamesPerMatch > b.gamesPerMatch || (a.gamesPerMatch === b.gamesPerMatch && a.gamesWon >= b.gamesWon))), 'rank ' + (i) + ' vs ' + (i + 1) + ': points, then games per match, then games won');
  }
  assert.strictEqual(rows[0].gamesPerMatch, rows[0].gamesWon / rows[0].played);
});
test('1. Overall Ranking (v26an): every group winner ranks above every runner-up, even when the runner-up has more points', () => {
  const s = world(8, 2); assert(E.generateGroupMatches(s, 't').ok);
  const [gA, gB] = E.groupsOf(s, 't').slice().sort((a, b) => a.name < b.name ? -1 : 1);
  // group A: the lower team number wins every match. group B: every match is a 3-3 draw (3 points each).
  E.matchesOfStage(s, 't', 'GROUP').forEach(m => { const draw = m.groupId === gB.id, homeWins = idx(m.homeTeamId) < idx(m.awayTeamId); assert(E.recordResult(s, m.id, draw ? 3 : homeWins ? 6 : 1, draw ? 3 : homeWins ? 1 : 6).ok); });
  const rows = E.overallRanking(s, 't');
  const aSecond = rows.find(r => r.groupId === gA.id && r.groupPosition === 2), bFirst = rows.find(r => r.groupId === gB.id && r.groupPosition === 1);
  assert(bFirst.rank < aSecond.rank, 'group B first place (3 points) is above group A runner-up (6 points): winners first, then 2nd places');
  assert.deepStrictEqual(rows.filter(r => r.groupId === gA.id).map(r => r.groupPosition), [1, 2, 3, 4]);
});
test('1. Overall Ranking tab exists for organizers and players (source) and is for Group Stage only', () => {
  const root = path.join(__dirname, '..');
  assert(/\['overall', 'Overall Ranking'\]/.test(fs.readFileSync(root + '/js/coach.js', 'utf8')), 'organizer tab');
  assert(/\['overall', 'Overall Ranking'\]/.test(fs.readFileSync(root + '/js/player.js', 'utf8')), 'player tab');
  assert(/UI\.overallTable = /.test(fs.readFileSync(root + '/js/ui.js', 'utf8')));
  const s = world(4, 1); s.tournaments.push({ id: 'am', name: 'A', type: 'AMERICANO', level: 'C', date: '2026-11-01', location: 'L', capacity: 8, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' });
  assert.deepStrictEqual(E.overallRanking(s, 'am'), []);
});
test('2. Knockout Stage Size is gone from the settings and ignored by the engine', () => {
  const root = path.join(__dirname, '..');
  assert(!/name="knockoutSize"/.test(fs.readFileSync(root + '/js/coach.js', 'utf8')), 'no knockout size field in the tournament form');
  const s = world(10, 2, { knockoutSize: 'QUARTER' });
  playGroups(s);
  assert.strictEqual(E.drawPlan(s, 't').zones.MAIN.length, 8, 'automatic split: Top 8 of the Overall Ranking, whatever the old knockout size says');
  const r = upd(s, { knockoutSize: 'QUARTER' }); assert(r.ok, r.error); assert.strictEqual(E.tournamentById(s, 't').knockoutSize, '');
});
test('2. the bracket map defines the size: 8 -> Quarter Finals, 16 -> Round of 16, 32 -> Round of 32', () => {
  [[8, 'QUARTER', 4], [16, 'ROUND16', 8], [32, 'ROUND32', 16]].forEach(([n, stage, count]) => {
    const s = world(16, 4);
    const slots = []; if (n === 32) for (let r = 1; r <= 16; r++) slots.push('#' + r, 'BYE'); else for (let r = 1; r <= n; r++) slots.push('#' + r);
    assert(save(s, { MAIN: { size: n, slots } }).ok); playGroups(s);
    assert.strictEqual(E.matchesOfStage(s, 't', stage, 'MAIN').length, count, n + ' slots -> ' + stage);
    assert.strictEqual(E.drawsOf(s, 't')[0].size, n);
  });
});
test('3. qualification slots are Overall Ranking places: the example QF1 #1 v #8, QF2 #4 v #5, QF3 #2 v #7, QF4 #3 v #6', () => {
  const s = world(8, 2); assert(save(s, { MAIN: { size: 8, slots: QF } }).ok);
  const v = E.bracketMapView(s, 't');
  assert.deepStrictEqual(v.options.map(o => o.label).slice(0, 5), ['Open slot', 'BYE', 'Ranked 1', 'Ranked 2', 'Ranked 3']);
  assert.strictEqual(v.options.filter(o => o.rank).length, 8, 'one choice per team: Ranked 1 .. Ranked 8');
  assert.deepStrictEqual(v.kinds[0].matches.map(m => [m.home.label, m.away.label]), [['Ranked 1', 'Ranked 8'], ['Ranked 4', 'Ranked 5'], ['Ranked 2', 'Ranked 7'], ['Ranked 3', 'Ranked 6']]);
  assert(v.kinds[0].matches.every(m => !m.home.teamId && !m.away.teamId), 'placeholders before the groups are finished');
});
test('4. when every group match is finished the placeholders become the real teams (any ranking place to any slot)', () => {
  const s = world(8, 2); assert(save(s, { MAIN: { size: 8, slots: QF } }).ok);
  playGroups(s);
  const t = E.tournamentById(s, 't'); assert.strictEqual(t.stage, 'KNOCKOUT'); assert(!E.isBracketConfirmed(t, 'MAIN'), 'a draft');
  const rank = E.overallRanking(s, 't').map(r => r.teamId);
  const qf = E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').sort((a, b) => a.slot - b.slot);
  assert.deepStrictEqual(qf.map(m => [m.homeTeamId, m.awayTeamId]), [[rank[0], rank[7]], [rank[3], rank[4]], [rank[1], rank[6]], [rank[2], rank[5]]]);
  const v = E.bracketMapView(s, 't'); assert.strictEqual(v.kinds[0].matches[0].home.teamId, rank[0]); assert.strictEqual(v.kinds[0].matches[0].away.label, 'Ranked 8');
});
test('4. Main Draw (8) and Plate Draw (16 with byes) are filled from the same Overall Ranking', () => {
  const s = world(16, 4);
  const plate = []; ['#9', '#10', '#11', '#12', '#13', '#14', '#15', '#16'].forEach(x => plate.push(x, 'BYE'));
  assert(save(s, { MAIN: { size: 8, slots: QF }, PLATE: { size: 16, slots: plate } }).ok);
  assert.strictEqual(E.tournamentById(s, 't').drawOption, 'BOTH');
  playGroups(s);
  const rank = E.overallRanking(s, 't').map(r => r.teamId);
  assert.strictEqual(E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').length, 4); assert.strictEqual(E.matchesOfStage(s, 't', 'ROUND16', 'PLATE').length, 8);
  assert.strictEqual(E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').find(m => m.slot === 0).homeTeamId, rank[0]);
  const r16 = E.matchesOfStage(s, 't', 'ROUND16', 'PLATE').sort((a, b) => a.slot - b.slot);
  assert.deepStrictEqual(r16.map(m => m.homeTeamId), rank.slice(8)); assert(r16.every(m => E.isBye(m)));
});
test('4. the draft stays editable until Confirm Bracket; then locked; unlock reopens it', () => {
  const s = world(8, 2); assert(save(s, { MAIN: { size: 8, slots: QF } }).ok); playGroups(s);
  const qf = E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').sort((a, b) => a.slot - b.slot), h0 = qf[0].homeTeamId, h3 = qf[3].homeTeamId;
  assert(E.runAction(s, ORG, 'swapBracketMatches', { tid: 't', kind: 'MAIN', matchA: qf[0].id, matchB: qf[3].id }).ok);
  assert.strictEqual(E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').find(m => m.slot === 0).homeTeamId, h3);
  assert(E.runAction(s, ORG, 'confirmBracket', { tid: 't', kind: 'MAIN' }).ok);
  assert.match(E.runAction(s, ORG, 'swapBracketMatches', { tid: 't', kind: 'MAIN', matchA: qf[0].id, matchB: qf[3].id }).error || '', /locked/);
  assert.match(save(s, { MAIN: { size: 8, slots: QF.slice().reverse() } }).error || '', /locked/);
  assert(E.runAction(s, ORG, 'unlockBracket', { tid: 't', kind: 'MAIN' }).ok);
  assert(E.runAction(s, ORG, 'swapBracketMatches', { tid: 't', kind: 'MAIN', matchA: qf[0].id, matchB: qf[3].id }).ok);
  assert.strictEqual(h0, E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').find(m => m.slot === 0).homeTeamId, 'swapped back');
});
test('5. changing the tournament ranking rules recalculates the Overall Ranking and the draft bracket; a confirmed bracket is kept', () => {
  const s = world(8, 2);
  // scores built so that Points-first and Games-first rank differently: odd results
  assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => { const homeWins = idx(m.homeTeamId) < idx(m.awayTeamId), big = idx(m.homeTeamId) % 2 === 0; const w = big ? 6 : 4, l = big ? 0 : 3; assert(E.recordResult(s, m.id, homeWins ? w : l, homeWins ? l : w).ok); });
  const before = E.overallRanking(s, 't').map(r => r.teamId);
  assert(save(s, { MAIN: { size: 8, slots: QF } }).ok);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'KNOCKOUT', 'saving after the groups: draft made at once');
  const draft = () => E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').sort((a, b) => a.slot - b.slot).map(m => [m.homeTeamId, m.awayTeamId].join('>'));
  const d1 = draft();
  let changed = null;
  for (const type of E.RANKING_TYPES) {
    if (type === 'STANDARD') continue;
    const r = upd(s, { rankingType: type }); assert(r.ok, r.error);
    const after = E.overallRanking(s, 't').map(r => r.teamId);
    if (JSON.stringify(after) !== JSON.stringify(before)) { changed = { type, after }; break; }
  }
  assert(changed, 'a different ranking method gives a different Overall Ranking');
  const d2 = draft();
  assert.notStrictEqual(JSON.stringify(d1), JSON.stringify(d2), 'the draft bracket follows the new ranking');
  assert.strictEqual(E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').find(m => m.slot === 0).homeTeamId, changed.after[0], 'Ranked 1 = the new number one');
  assert(E.runAction(s, ORG, 'confirmBracket', { tid: 't', kind: 'MAIN' }).ok);
  assert(upd(s, { rankingType: 'STANDARD' }).ok);
  assert.strictEqual(JSON.stringify(draft()), JSON.stringify(d2), 'a confirmed bracket is not changed');
});
test('validation: a place used twice, a place beyond the teams, an old group token, bad size, players cannot, Americano refused', () => {
  const s = world(8, 2);
  assert.match(save(s, { MAIN: { size: 4, slots: ['#1', '#1'] } }).error, /twice/);
  assert.match(save(s, { MAIN: { size: 8, slots: ['#1', '#2'] }, PLATE: { size: 4, slots: ['#2'] } }).error, /twice/, 'also across Main and Plate');
  assert.match(save(s, { MAIN: { size: 4, slots: ['#9'] } }).error, /only 8 teams/);
  assert.match(save(s, { MAIN: { size: 4, slots: ['1.1'] } }).error, /ranking position/);
  assert.match(save(s, { MAIN: { size: 6, slots: [] } }).error, /size/);
  assert(!save(s, { MAIN: { size: 4, slots: ['#1', '#4'] } }, PLAYER).ok, 'only the organizer');
  assert(save(s, { MAIN: { size: 4, slots: ['#1', '#4', '#2', '#3'] } }).ok);
  assert(save(s, {}).ok); assert.strictEqual(E.tournamentById(s, 't').bracketMap, '');
});
test('an incomplete map blocks the draw until fixed; fixing it after the groups are done builds the draft at once', () => {
  const s = world(8, 2);
  assert(save(s, { MAIN: { size: 8, slots: ['#1', '#8', '', 'BYE', '#2', '#7', '#3', '#6'] } }).ok);
  assert(E.bracketMapView(s, 't').kinds[0].problems.some(p => /Quarter final 2 has no team/i.test(p)));
  playGroups(s);
  assert.strictEqual(E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').length, 0); assert.strictEqual(E.tournamentById(s, 't').stage, 'GROUP');
  assert(save(s, { MAIN: { size: 8, slots: QF } }).ok);
  assert.strictEqual(E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').length, 4);
});
test('without a map nothing changes: automatic top-50% split, seeded by the Overall Ranking', () => {
  const s = world(8, 2); playGroups(s);
  assert(E.generateDraw(s, 't', {}).ok);
  const rank = E.overallRanking(s, 't').map(r => r.teamId);
  const main = E.drawPlan(s, 't').zones.MAIN;
  assert.strictEqual(main.length, 4);
  assert.deepStrictEqual(main, rank.filter(id => main.includes(id)), 'the Main Draw list follows the Overall Ranking order');
});
