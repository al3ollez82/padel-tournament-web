// v26ah: Mini Tournament, universal bracket sizing (up to 128), automatic byes, manual placement before confirmation.
const assert = require('assert');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' };
console.log('v26ah');

function mini(n, cap) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  for (let i = 1; i <= 2 * (n || 1) + 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  const r = E.createTournament(s, { name: 'Mini', type: 'MINI', location: 'L', date: '2026-12-01', capacity: cap || n, fees: 0, level: 'C', category: 'MIX', isActive: true });
  assert(r.ok, r.error);
  const t = s.tournaments[0];
  for (let i = 0; i < n; i++) s.teams.push({ id: 'tm' + i, tournamentId: t.id, playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  return { s, t, act: (name, a) => E.runAction(s, ORG, name, Object.assign({ tid: t.id }, a || {})) };
}
const stageCount = (s, t, st) => E.matchesOfStage(s, t.id, st, 'MAIN').length;

test('bracket size table: 2-4 SF, 5-8 QF, 9-16 R16, 17-32 R32, 33-64 R64, 65-128 R128', () => {
  const want = { 2: 'SEMI', 3: 'SEMI', 4: 'SEMI', 5: 'QUARTER', 8: 'QUARTER', 9: 'ROUND16', 12: 'ROUND16', 16: 'ROUND16', 17: 'ROUND32', 32: 'ROUND32', 33: 'ROUND64', 64: 'ROUND64', 65: 'ROUND128', 128: 'ROUND128' };
  Object.keys(want).filter(n => n !== '2').forEach(n => assert.strictEqual(E.firstStageFor(E.bracketSlots(+n)), want[n], n));
  assert.strictEqual(E.firstStageFor(E.bracketSlots(2)), 'FINAL');       // two qualifiers just play the final (a Mini Tournament still starts at the semi final)
});
test('Mini Tournament: bracket exists the moment it is created, sized by the number of teams', () => {
  [[3, 'SEMI', 2], [8, 'QUARTER', 4], [12, 'ROUND16', 8], [20, 'ROUND32', 16], [40, 'ROUND64', 32]].forEach(([n, st, c]) => {
    const w = mini(0, n);
    assert.strictEqual(stageCount(w.s, w.t, st), c, st);
    assert(E.isMini(w.t) && w.t.fixedPairs && w.t.enrollmentType === 'TEAM');
  });
  assert.match(E.createTournament(E.emptyState(), { name: 'x', type: 'MINI', location: 'L', date: '2026-12-01', capacity: 1, fees: 0, category: 'MIX' }).error, /number of teams/);
});
test('12 teams, Round of 16: auto place gives the top 4 seeds a bye into the quarter finals', () => {
  const w = mini(12); assert(w.act('miniAutoPlace').ok);
  const r16 = E.matchesOfStage(w.s, w.t.id, 'ROUND16', 'MAIN');
  assert.strictEqual(r16.filter(E.isBye).length, 4);
  const through = E.matchesOfStage(w.s, w.t.id, 'QUARTER', 'MAIN').map(m => m.homeTeamId).filter(Boolean).sort();
  assert.deepStrictEqual(through, ['tm0', 'tm1', 'tm2', 'tm3']);
});
test('manual placement in any round: a team goes straight into a quarter final, the rest play the Round of 16', () => {
  const w = mini(12), r16 = () => E.matchesOfStage(w.s, w.t.id, 'ROUND16', 'MAIN'), qf = () => E.matchesOfStage(w.s, w.t.id, 'QUARTER', 'MAIN');
  assert.match(w.act('confirmBracket', { kind: 'MAIN' }).error, /not in the bracket yet|At least two/);
  // the eight R16 matches take 8 teams; four teams go directly into QF home slots
  for (let i = 0; i < 4; i++) assert(w.act('miniPlaceTeam', { matchId: qf()[i].id, side: 'home', teamId: 'tm' + i }).ok);
  let k = 4;
  [1, 3, 5, 7].forEach(slot => { assert(w.act('miniPlaceTeam', { matchId: r16()[slot].id, side: 'home', teamId: 'tm' + k++ }).ok); assert(w.act('miniPlaceTeam', { matchId: r16()[slot].id, side: 'away', teamId: 'tm' + k++ }).ok); });
  // R16 slot 0 feeds QF 0 home, which was filled by hand: not allowed
  assert.match(w.act('miniPlaceTeam', { matchId: r16()[0].id, side: 'home', teamId: 'tm0' }).error, /already placed directly/);
  assert.strictEqual(r16().filter(m => !E.isBye(m) && m.homeTeamId && m.awayTeamId).length, 4);
  // a slot fed by a real match cannot be filled by hand
  assert.match(w.act('miniPlaceTeam', { matchId: E.matchesOfStage(w.s, w.t.id, 'SEMI', 'MAIN')[0].id, side: 'home', teamId: 'tm0' }).error, /previous round|later round|filled/);
  assert(w.act('confirmBracket', { kind: 'MAIN' }).ok);
  assert.strictEqual(w.t.stage, 'KNOCKOUT');
  assert.match(w.act('miniPlaceTeam', { matchId: qf()[0].id, side: 'home', teamId: '' }).error, /locked/);
});
test('moving a team onto an occupied slot swaps them; clearing frees the slot; unplaced teams block confirmation', () => {
  const w = mini(4); const sf = E.matchesOfStage(w.s, w.t.id, 'SEMI', 'MAIN');
  assert(w.act('miniAutoPlace').ok);
  const a = [sf[0].homeTeamId, sf[0].awayTeamId, sf[1].homeTeamId, sf[1].awayTeamId];
  assert(w.act('miniPlaceTeam', { matchId: sf[0].id, side: 'home', teamId: a[2] }).ok);
  const sf2 = E.matchesOfStage(w.s, w.t.id, 'SEMI', 'MAIN');
  assert.strictEqual(sf2[0].homeTeamId, a[2]); assert.strictEqual(sf2[1].homeTeamId, a[0]);
  assert(w.act('miniPlaceTeam', { matchId: sf[1].id, side: 'away', teamId: '' }).ok);
  assert.match(w.act('confirmBracket', { kind: 'MAIN' }).error, /not in the bracket yet|final needs/);
});
test('Mini Tournament plays through to a champion (byes included) and finishes', () => {
  const w = mini(6, 8); assert(w.act('miniAutoPlace').ok);
  assert(w.act('confirmBracket', { kind: 'MAIN' }).ok);
  ['QUARTER', 'SEMI', 'FINAL'].forEach(st => E.matchesOfStage(w.s, w.t.id, st, 'MAIN').forEach(m => { if (E.isReady(m) && !E.isPlayed(m)) assert(E.recordResult(w.s, m.id, 6, 3).ok); }));
  const fin = E.matchesOfStage(w.s, w.t.id, 'FINAL', 'MAIN')[0];
  assert(E.isPlayed(fin)); assert.strictEqual(w.s.draws[0].championId, E.winnerId(fin));
  assert.strictEqual(w.t.stage, 'FINISHED');
});
test('a mini tournament refuses groups and a generated draw, and unlock sends it back to registration', () => {
  const w = mini(4);
  assert.match(w.act('createGroups', { count: 2 }).error || E.createGroups(w.s, w.t.id, 2).error, /no groups/);
  assert.match(E.generateDraw(w.s, w.t.id, {}).error, /Mini Tournament/);
  w.act('miniAutoPlace'); assert(w.act('confirmBracket', { kind: 'MAIN' }).ok);
  assert(w.act('unlockBracket', { kind: 'MAIN' }).ok); assert.strictEqual(w.t.stage, 'REGISTRATION');
});

// ---------------------------------------------------------------- qualification tournaments

const SIZE_OF = { SEMI: 4, QUARTER: 8, R16: 16, R32: 32, R64: 64 };
function seedOrder(n) { let o = [1]; while (o.length < n) { const m = o.length * 2 + 1; o = o.reduce((a, x) => a.concat([x, m - x]), []); } return o; }
/** v26al: the knockout size is no longer a setting; the bracket map defines it. Ranked 1..n play in the usual seeded order, missing teams are byes. */
function mapForSize(s, n) {
  const total = E.overallRanking(s, 't').length;
  const slots = seedOrder(n).map(r => r <= total ? '#' + r : 'BYE');
  assert(E.runAction(s, { userId: 'org1', role: 'organizer' }, 'saveBracketMap', { tid: 't', map: { MAIN: { size: n, slots } } }).ok);
}
function tourney(nTeams, groups, size) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  for (let i = 1; i <= nTeams * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push({ id: 't', name: 'T', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: nTeams, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' });
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok); assert(E.generateGroupMatches(s, 't').ok);
  if (size && SIZE_OF[size]) mapForSize(s, SIZE_OF[size]);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => assert(E.recordResult(s, m.id, 6, i % 5).ok));
  return s;
}
test('Example 2 (v26am): 5 groups x 4 teams -> the Top 8 of the Overall Ranking play the Main Draw, quarter finals without byes', () => {
  const s = tourney(20, 5);
  const plan = E.drawPlan(s, 't'); assert.strictEqual(plan.zones.MAIN.length, 8); assert.strictEqual(plan.zones.PLATE.length, 12);
  assert(E.generateDraw(s, 't', {}).ok);
  assert.strictEqual(E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').length, 4);
});
test('Example 1: 12 qualified -> 16 bracket, top 4 ranked teams rest, the other 8 play the Round of 16', () => {
  const s = tourney(12, 3, 'R16');
  assert(E.generateDraw(s, 't', {}).ok);
  const r16 = E.matchesOfStage(s, 't', 'ROUND16', 'MAIN');
  assert.strictEqual(r16.filter(E.isBye).length, 4); assert.strictEqual(r16.filter(m => !E.isBye(m)).length, 4);
});
test('automatic sizing for a bigger field: 40 teams in 4 groups with Round of 32 -> 32 qualify, no byes', () => {
  const s = tourney(40, 4, 'R32');
  assert.strictEqual(E.drawPlan(s, 't').zones.MAIN.length, 32);
  assert(E.generateDraw(s, 't', {}).ok);
  assert.strictEqual(E.matchesOfStage(s, 't', 'ROUND32', 'MAIN').length, 16);
  assert.strictEqual(E.matchesOfStage(s, 't', 'ROUND32', 'MAIN').filter(E.isBye).length, 0);
});
test('two teams in a Mini Tournament: semi final with two byes, straight to a ready final', () => {
  const w = mini(2); assert.strictEqual(stageCount(w.s, w.t, 'SEMI'), 2);
  assert(w.act('miniAutoPlace').ok); assert(w.act('confirmBracket', { kind: 'MAIN' }).ok);
  const fin = E.matchesOfStage(w.s, w.t.id, 'FINAL', 'MAIN')[0]; assert(E.isReady(fin));
});
