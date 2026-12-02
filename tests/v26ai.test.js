// v26ai: no team plays twice in the same time slot, Mini Tournament creation on its own, Mini medals without crowns.
const assert = require('assert');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' };
console.log('v26ai');

function groupTourney(nTeams, groups, nCourts) {
  const s = E.emptyState();
  s.courts = []; for (let i = 1; i <= nCourts; i++) s.courts.push({ id: 'c' + i, name: 'Court ' + i, surface: '', isActive: true });
  for (let i = 1; i <= nTeams * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push({ id: 't', name: 'T', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: nTeams, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' });
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok);
  return s;
}
test('1. default group schedule: no team is in two matches at the same time, whatever the number of courts', () => {
  [[4, 1, 2], [4, 1, 4], [5, 1, 3], [6, 2, 4], [8, 2, 6], [10, 2, 3]].forEach(([n, g, c]) => {
    const s = groupTourney(n, g, c); assert(E.generateGroupMatches(s, 't').ok);
    assert.deepStrictEqual(E.teamConflicts(s, 't'), [], n + ' teams / ' + g + ' groups / ' + c + ' courts');
    assert.strictEqual(E.matchesOfStage(s, 't', 'GROUP').length, E.matchesOfStage(s, 't', 'GROUP').length);
    const slots = {}; E.matchesOfStage(s, 't', 'GROUP').forEach(m => { const k = m.time + '|' + m.courtId; assert(!slots[k], 'court clash ' + k); slots[k] = 1; });
  });
});
test('1. a conflicting fixture moves to the next free time slot (A-B and A-C never share a time)', () => {
  const s = groupTourney(4, 1, 4); E.generateGroupMatches(s, 't');
  const ms = E.matchesOfStage(s, 't', 'GROUP'), ab = ms.find(m => m.homeTeamId === 'tm0' && m.awayTeamId === 'tm1'), ac = ms.find(m => m.homeTeamId === 'tm0' && m.awayTeamId === 'tm2');
  assert.notStrictEqual(ab.time, ac.time);
});
test('1. a configured group schedule (courts + From/To window) is also free of conflicts', () => {
  const s = groupTourney(6, 1, 3); E.generateGroupMatches(s, 't');
  const g = E.groupsOf(s, 't')[0];
  const r = E.runAction(s, ORG, 'setGroupSchedule', { tid: 't', groupId: g.id, courtIds: ['c1', 'c2', 'c3'], fromTime: '18:00', toTime: '21:00' }); assert(r.ok, r.error);
  assert.deepStrictEqual(E.teamConflicts(s, 't'), []);
  const r2 = E.runAction(s, ORG, 'setGroupSchedule', { tid: 't', groupId: g.id, courtIds: ['c1', 'c2'], fromTime: '18:00', roundMinutes: 40 }); assert(r2.ok, r2.error);
  assert.deepStrictEqual(E.teamConflicts(s, 't'), []);
});
test('1. old tournaments with round 0 conflicts are repaired when the group schedule is saved again', () => {
  const s = groupTourney(4, 1, 4); E.generateGroupMatches(s, 't');
  E.matchesOfStage(s, 't', 'GROUP').forEach(m => { m.time = '18:00'; });
  assert(E.teamConflicts(s, 't').length > 0);
  const g = E.groupsOf(s, 't')[0];
  assert(E.runAction(s, ORG, 'setGroupSchedule', { tid: 't', groupId: g.id, courtIds: ['c1', 'c2'], fromTime: '18:00', roundMinutes: 30 }).ok);
  assert.deepStrictEqual(E.teamConflicts(s, 't'), []);
});

// ---------------------------------------------------------------- Mini
function miniWorld() {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }];
  s.players.push({ id: 'org1', username: 'org', firstName: 'O', lastName: 'O', gender: 'MALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= 16; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  return s;
}
function playMini(s, id, date) {
  const act = (n, a) => E.runAction(s, ORG, n, a);
  const r = act('createTournament', { name: 'Mini ' + id, type: 'MINI', location: 'L', date, capacity: 4, fees: 0, level: 'C', category: 'MIX', isActive: true }); assert(r.ok, r.error);
  const t = s.tournaments[s.tournaments.length - 1];
  const base = id * 8; for (let i = 0; i < 4; i++) s.teams.push({ id: 'm' + id + 't' + i, tournamentId: t.id, playerIds: ['p' + (base + 2 * i + 1), 'p' + (base + 2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(act('miniAutoPlace', { tid: t.id }).ok); assert(act('confirmBracket', { tid: t.id, kind: 'MAIN' }).ok);
  ['SEMI', 'FINAL'].forEach(st => E.matchesOfStage(s, t.id, st, 'MAIN').forEach(m => { if (E.isReady(m) && !E.isPlayed(m)) assert(E.recordResult(s, m.id, 6, 3).ok); }));
  return t;
}
test('2. a Mini Tournament is created on its own: no Americano / Group Stage type error, bracket ready at once', () => {
  const s = miniWorld();
  const r = E.runAction(s, ORG, 'createTournament', { name: 'Solo', type: 'MINI', location: 'L', date: '2026-12-01', capacity: 8, fees: 0, level: 'C', category: 'MIX', isActive: true });
  assert(r.ok, r.error);
  const t = s.tournaments[0]; assert.strictEqual(t.type, 'MINI');
  assert.strictEqual(E.matchesOfStage(s, t.id, 'QUARTER', 'MAIN').length, 4);
  // an unknown type is still refused, with the full list of valid ones in the message
  assert.match(E.createTournament(s, { name: 'x', type: 'NOPE', location: 'L', date: '2026-12-01', capacity: 8, fees: 0, category: 'MIX' }).error, /Mini Tournament/);
});
test('3. Mini medals count in the overall medal statistics, but the Mini winner gets no crown', () => {
  const s = miniWorld(); const t = playMini(s, 0, '2026-11-02');
  assert.strictEqual(t.stage, 'FINISHED');
  const b = E.achievementBoard(s), champ = E.teamById(s, s.draws[0].championId);
  champ.playerIds.forEach(p => { assert.strictEqual(b.gold[p], 1); assert(!b.crown[p], 'no crown for a mini winner'); });
  assert.strictEqual(Object.keys(b.crown).length, 0);
  assert.strictEqual(b.crownTournamentId, '');
});
test('3. an earlier Group Stage champion keeps the crown after a later Mini Tournament', () => {
  const s = miniWorld(); const w = E.emptyState();
  // group stage champion from the shared fixtures of engine tests is heavy: build a finished 2-team tournament by hand through the bracket helpers
  s.tournaments.push({ id: 'g1', name: 'GS', type: 'GROUP_STAGE', level: 'C', category: 'MIX', date: '2026-10-01', location: 'L', fixedPairs: true, capacity: 4, isActive: true, fees: 0, stage: 'FINISHED', drawOption: 'MAIN', closedAt: '2026-10-02T20:00:00' });
  s.teams.push({ id: 'gA', tournamentId: 'g1', playerIds: ['p15', 'p16'], enrolledOn: '' }, { id: 'gB', tournamentId: 'g1', playerIds: ['p13', 'p14'], enrolledOn: '' });
  s.draws.push({ id: 'dg', tournamentId: 'g1', kind: 'MAIN', size: 2, entries: 2, status: 'DONE', championId: 'gA' });
  s.matches.push({ id: 'gf', tournamentId: 'g1', stage: 'FINAL', draw: 'MAIN', slot: 0, round: 0, homeTeamId: 'gA', awayTeamId: 'gB', homeScore: 6, awayScore: 2, status: 'FINISHED', date: '2026-10-01', time: '', courtId: '', groupId: '' });
  playMini(s, 0, '2026-11-02');
  const b = E.achievementBoard(s);
  assert(b.crown.p15 && b.crown.p16, 'group stage champion keeps the crown'); assert.strictEqual(b.gold.p15, 1);
  const mini = s.teams.find(x => x.id === E.winnerId(E.matchesOfStage(s, s.tournaments[1].id, 'FINAL', 'MAIN')[0]));
  mini.playerIds.forEach(p => { assert.strictEqual(b.gold[p], 1); assert(!b.crown[p]); });
});
