// v26aq: seeding method + special pool format.
// (helpers copied from v26al)
// v26al: Overall Ranking tab, bracket map by Overall Ranking place (Ranked 1, Ranked 2 ...), knockout size from the map, recalculation on rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26aq');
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

const REC = { userId: 'p3', role: 'player' };
function special(n, groups) {
  const s = world(n, groups);
  assert(E.updateTournament(s, 't', Object.assign({}, E.tournamentById(s, 't'), { type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM', qualSeeding: 'NONE' })).ok);
  return s;
}
test('1. seeding method: default Overall for existing tournaments, Group and None selectable, None blocks automatic draws', () => {
  const s = world(12, 3);
  assert.strictEqual(E.qualSeedingOf(E.tournamentById(s, 't')), 'OVERALL');
  assert.deepStrictEqual(E.QUAL_SEEDINGS, ['OVERALL', 'GROUP', 'NONE']);
  assert(!E.isSpecialFormat(E.tournamentById(s, 't')));
  const full = Object.assign({}, E.tournamentById(s, 't'), { type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM' });
  assert(!E.updateTournament(s, 't', Object.assign({}, full, { qualSeeding: 'X' })).ok);
  assert(E.updateTournament(s, 't', Object.assign({}, full, { qualSeeding: 'GROUP' })).ok); playGroups(s);
  assert.strictEqual(E.drawPlan(s, 't').zones.MAIN.length, 6, 'Group Ranking: the top half of every group (3 groups x 2)');
  const s2 = special(12, 3); playGroups(s2);
  assert(E.isSpecialFormat(E.tournamentById(s2, 't')));
  assert(!E.generateDraw(s2, 't', {}).ok, 'no automatic qualification');
});
test('2. pools: qualifiers are the group winners plus the best runner-up of the pool', () => {
  const s = special(24, 6); playGroups(s);
  const setup = E.poolSetup(s, E.tournamentById(s, 't'));
  assert.strictEqual(setup.pools[0].groupIds.length, 3); assert.strictEqual(setup.pools[1].groupIds.length, 3);
  [0, 1].forEach(i => {
    const q = E.poolQualifiers(s, 't', i);
    assert(q.ready); assert.strictEqual(q.teams.length, 4);
    assert.deepStrictEqual(q.teams.map(r => r.groupPosition), [1, 1, 1, 2]);
    assert.strictEqual(new Set(q.teams.slice(0, 3).map(r => r.group)).size, 3, 'a winner of each group');
    q.teams.forEach(r => assert(setup.pools[i].groupIds.includes(E.groupOfTeam(s, 't', r.teamId).id)));
  });
});
test('3. pool bracket: manual semi finals, pool final, CUP final = winners, PLATE final = runners-up', () => {
  const s = special(24, 6); playGroups(s);
  const q1 = E.poolQualifiers(s, 't', 0), q2 = E.poolQualifiers(s, 't', 1), ids = q => q.teams.map(r => r.teamId);
  assert(!E.runAction(s, PLAYER, 'generatePool', { tid: 't', pool: 0, pairs: [[ids(q1)[0], ids(q1)[1]], [ids(q1)[2], ids(q1)[3]]] }).ok);
  assert(!E.runAction(s, ORG, 'generatePool', { tid: 't', pool: 0, pairs: [[ids(q1)[0], ids(q1)[0]], [ids(q1)[2], ids(q1)[3]]] }).ok, 'duplicate');
  assert(!E.runAction(s, ORG, 'generatePool', { tid: 't', pool: 0, pairs: [[ids(q2)[0], ids(q1)[1]], [ids(q1)[2], ids(q1)[3]]] }).ok, 'team of the other pool');
  // organizer's own pairing: 1 v 2 and 3 v 4 (no automatic pairing enforced)
  assert(E.runAction(s, ORG, 'generatePool', { tid: 't', pool: 0, pairs: [[ids(q1)[0], ids(q1)[1]], [ids(q1)[2], ids(q1)[3]]] }).ok);
  assert(E.runAction(s, ORG, 'generatePool', { tid: 't', pool: 1, pairs: [[ids(q2)[0], ids(q2)[3]], [ids(q2)[1], ids(q2)[2]]] }).ok);
  const sf = k => E.matchesOfStage(s, 't', 'SEMI', k), fin = k => E.matchesOfStage(s, 't', 'FINAL', k)[0];
  assert.strictEqual(sf('POOL1').length, 2); assert.strictEqual(sf('POOL2').length, 2);
  assert.deepStrictEqual([sf('POOL1')[0].homeTeamId, sf('POOL1')[0].awayTeamId], [ids(q1)[0], ids(q1)[1]]);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'KNOCKOUT');
  // play pool 1
  assert(E.recordResult(s, sf('POOL1')[0].id, 6, 2).ok); assert(E.recordResult(s, sf('POOL1')[1].id, 3, 6).ok);
  assert.deepStrictEqual([fin('POOL1').homeTeamId, fin('POOL1').awayTeamId], [ids(q1)[0], ids(q1)[3]]);
  assert(E.recordResult(s, fin('POOL1').id, 6, 4).ok);
  assert.strictEqual(fin('MAIN').homeTeamId, ids(q1)[0], 'winner of pool 1 -> CUP final home');
  assert.strictEqual(fin('PLATE').homeTeamId, ids(q1)[3], 'runner-up of pool 1 -> PLATE final home');
  assert(!E.isReady(fin('MAIN')), 'waits for pool 2');
  // pool 2
  assert(E.recordResult(s, sf('POOL2')[0].id, 6, 4).ok); assert(E.recordResult(s, sf('POOL2')[1].id, 2, 6).ok);
  const f2 = fin('POOL2'); assert(E.recordResult(s, f2.id, 1, 6).ok);
  assert.strictEqual(fin('MAIN').awayTeamId, f2.awayTeamId); assert.strictEqual(fin('PLATE').awayTeamId, f2.homeTeamId);
  assert(E.isReady(fin('MAIN')) && E.isReady(fin('PLATE')));
  // correcting a pool final is refused once the cup/plate final was played
  assert(E.recordResult(s, fin('PLATE').id, 6, 3).ok);
  assert(!E.recordResult(s, fin('POOL1').id, 4, 6).ok, 'the next round has started');
  assert.notStrictEqual(E.tournamentById(s, 't').stage, 'FINISHED');
  assert(E.recordResult(s, fin('MAIN').id, 6, 3).ok);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'FINISHED', 'closes after both finals');
  assert.strictEqual(E.drawChampionId(s, 't', 'MAIN'), fin('MAIN').homeTeamId);
  assert.strictEqual(E.drawChampionId(s, 't', 'PLATE'), fin('PLATE').homeTeamId);
});
test('4. pool config: names, groups, locking', () => {
  const s = special(24, 6); playGroups(s);
  const t = () => E.tournamentById(s, 't'), gs = E.groupsOf(s, 't').map(g => g.id);
  assert(E.runAction(s, ORG, 'savePoolConfig', { tid: 't', cup: 'Gold Cup', plate: 'Silver Plate', pools: [{ name: 'North', groupIds: gs.slice(0, 2) }, { name: 'South', groupIds: gs.slice(2) }] }).ok);
  assert.strictEqual(E.drawLabelT(t(), 'MAIN'), 'Gold Cup'); assert.strictEqual(E.drawLabelT(t(), 'POOL1'), 'North'); assert.strictEqual(E.poolSetup(s, t()).pools[1].groupIds.length, 4);
  assert(!E.runAction(s, ORG, 'savePoolConfig', { tid: 't', pools: [{ name: 'A', groupIds: [gs[0]] }, { name: 'B', groupIds: [gs[0]] }] }).ok, 'a group in both pools');
  assert(!E.runAction(s, PLAYER, 'savePoolConfig', { tid: 't' }).ok);
  const q = E.poolQualifiers(s, 't', 0), ids = q.teams.map(r => r.teamId);
  assert(E.runAction(s, ORG, 'generatePool', { tid: 't', pool: 0, pairs: [[ids[0], ids[3]], [ids[1], ids[2]]] }).ok);
  assert(!E.runAction(s, ORG, 'savePoolConfig', { tid: 't', pools: [{ name: 'North', groupIds: gs.slice(0, 3) }, { name: 'South', groupIds: gs.slice(3) }] }).ok, 'groups locked once generated');
  assert(E.runAction(s, ORG, 'savePoolConfig', { tid: 't', cup: 'Cup 2' }).ok, 'rename is still allowed');
  assert(E.runAction(s, ORG, 'generatePool', { tid: 't', pool: 0, pairs: [[ids[0], ids[1]], [ids[2], ids[3]]] }).ok, 're-pair while nothing is played');
});
test('5. recorders can be assigned to the pool and cup brackets; standard tournaments are unchanged', () => {
  const s = special(24, 6); playGroups(s);
  assert(E.runAction(s, ORG, 'setKnockoutRecorder', { tid: 't', kind: 'POOL1', playerId: 'p3' }).ok);
  assert(!E.runAction(s, ORG, 'setKnockoutRecorder', { tid: 't', kind: 'NOPE', playerId: 'p3' }).ok);
  const t2 = world(12, 3); playGroups(t2); assert(E.generateDraw(t2, 't', {}).ok); assert.strictEqual(E.matchesOfStage(t2, 't', 'QUARTER', 'MAIN').length, 4);
});
