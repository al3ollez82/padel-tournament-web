// v26an: tiered Overall Ranking, regenerate, replace team member after groups.
// (helpers copied from v26al)
// v26al: Overall Ranking tab, bracket map by Overall Ranking place (Ranked 1, Ranked 2 ...), knockout size from the map, recalculation on rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26an');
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


test('1. Overall Ranking: all group winners, then all 2nd places, then 3rd places; rules decide inside a level', () => {
  const s = world(12, 3); playGroups(s);
  const rows = E.overallRanking(s, 't');
  assert.deepStrictEqual(rows.map(r => r.groupPosition), [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]);
  [0, 3, 6, 9].forEach(a => { for (let i = a + 1; i < a + 3; i++) { const x = rows[i - 1], y = rows[i]; assert(x.matchPoints > y.matchPoints || (x.matchPoints === y.matchPoints && (x.gamesPerMatch > y.gamesPerMatch || (x.gamesPerMatch === y.gamesPerMatch && x.gamesWon >= y.gamesWon)))); } });
  assert.deepStrictEqual(E.drawPlan(s, 't').zones.MAIN, rows.slice(0, 8).map(r => r.teamId), 'Top 8 = 3 winners + 3 runners-up + best 2 third places');
});
test('2. Refresh Overall Ranking: organizers only, same data = same result every time', () => {
  const s = world(12, 3); playGroups(s);
  const before = JSON.stringify(E.overallRanking(s, 't'));
  const r1 = E.runAction(s, ORG, 'regenerateOverallRanking', { tid: 't' }), r2 = E.runAction(s, ORG, 'regenerateOverallRanking', { tid: 't' });
  assert(r1.ok && r2.ok); assert.deepStrictEqual(r1.ranking, r2.ranking);
  assert.strictEqual(JSON.stringify(E.overallRanking(s, 't')), before);
  assert(!E.runAction(s, PLAYER, 'regenerateOverallRanking', { tid: 't' }).ok);
  const ui = fs.readFileSync(path.join(__dirname, '..', 'js/coach.js'), 'utf8');
  assert(/Refresh Overall Ranking/.test(ui) && !/Refresh Overall Ranking/.test(fs.readFileSync(path.join(__dirname, '..', 'js/player.js'), 'utf8')));
});
test('3. Replace a team member after the groups and fixtures exist: scores and standings stay', () => {
  const s = world(4, 2);
  s.players.push({ id: 'px', username: 'px', firstName: 'New', lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.teams.push({ id: 'solo', tournamentId: 't', playerIds: ['px'], enrolledOn: '2026-10-01' });
  playGroups(s);
  const before = JSON.stringify(E.overallRanking(s, 't')), nm = s.matches.length;
  assert.deepStrictEqual(E.replacementCandidates(s, 't'), ['px']);
  assert(!E.runAction(s, PLAYER, 'replaceTeamMember', { tid: 't', teamId: 'tm0', oldPlayerId: 'p2', newPlayerId: 'px' }).ok);
  assert(!E.runAction(s, ORG, 'replaceTeamMember', { tid: 't', teamId: 'tm0', oldPlayerId: 'p2', newPlayerId: 'p3' }).ok, 'p3 is in another team');
  assert(!E.runAction(s, ORG, 'replaceTeamMember', { tid: 't', teamId: 'tm0', oldPlayerId: 'p9', newPlayerId: 'px' }).ok, 'not a member');
  assert(E.runAction(s, ORG, 'replaceTeamMember', { tid: 't', teamId: 'tm0', oldPlayerId: 'p2', newPlayerId: 'px' }).ok);
  assert.deepStrictEqual(E.teamById(s, 'tm0').playerIds, ['p1', 'px']);
  assert.strictEqual(JSON.stringify(E.overallRanking(s, 't')), before, 'standings unchanged');
  assert.strictEqual(s.matches.length, nm);
  assert(!s.teams.some(t => t.id === 'solo'), 'single entry used up');
  assert.deepStrictEqual(E.replacementCandidates(s, 't'), ['p2'], 'the replaced player is free again');
  assert(!E.runAction(s, ORG, 'replaceTeamMember', { tid: 't', teamId: 'tm1', oldPlayerId: 'p3', newPlayerId: 'px' }).ok, 'px is now in a team');
  // team size / duplicates: a team always keeps exactly two different players
  s.teams.forEach(t => { if (t.playerIds.length === 2) assert.notStrictEqual(t.playerIds[0], t.playerIds[1]); });
});
test('4. Existing tournaments: everything is derived from stored results, no data migration needed', () => {
  const s = world(8, 2); playGroups(s);
  const copy = JSON.parse(JSON.stringify(s)), rows = E.overallRanking(copy, 't');
  assert.strictEqual(rows.length, 8); assert(E.runAction(copy, ORG, 'regenerateOverallRanking', { tid: 't' }).ok);
  assert.strictEqual(copy.matches.length, s.matches.length);
});
