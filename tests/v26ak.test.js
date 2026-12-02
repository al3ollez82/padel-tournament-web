// v26ak: group ranking (Points > Games Per Match > Games won > Head-to-Head). The bracket map tests moved to v26al (slots are Overall Ranking places since v26al).
const assert = require('assert');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26ak');
function world(nTeams, groups, extra) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  s.players.push({ id: 'org1', username: 'org', firstName: 'O', lastName: 'O', gender: 'MALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= nTeams * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push(Object.assign({ id: 't', name: 'T', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: nTeams, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' }, extra || {}));
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok);
  return s;
}
const idx = id => Number(String(id).replace(/\D/g, ''));
/** the team with the lower number wins every group match 6-2 */
function playGroups(s) {
  assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach(m => { const homeWins = idx(m.homeTeamId) < idx(m.awayTeamId); assert(E.recordResult(s, m.id, homeWins ? 6 : 2, homeWins ? 2 : 6).ok); });
}
function matchBetween(s, a, b) { return E.matchesOfStage(s, 't', 'GROUP').find(m => (m.homeTeamId === a && m.awayTeamId === b) || (m.homeTeamId === b && m.awayTeamId === a)); }
function result(s, a, b, ga, gb) { const m = matchBetween(s, a, b); assert(m, a + ' v ' + b); return E.recordResult(s, m.id, m.homeTeamId === a ? ga : gb, m.homeTeamId === a ? gb : ga); }
const order = (s) => E.standings(s, E.groupsOf(s, 't')[0].id).map(r => r.teamId);

// ------------------------------------------------------------------ 1. ranking
test('1. Games Per Match = games won / matches played (6-2, 6-1, 5-4, 4-0 -> 21 / 4 = 5.25)', () => {
  assert.strictEqual(E.gamesPerMatch(21, 4), 5.25); assert.strictEqual(E.gamesPerMatch(0, 0), 0);
  const s = world(5, 1); assert(E.generateGroupMatches(s, 't').ok);
  [[6, 2, 'tm1'], [6, 1, 'tm2'], [5, 4, 'tm3'], [4, 0, 'tm4']].forEach(([g, o, opp]) => assert(result(s, 'tm0', opp, g, o).ok));
  const row = E.standings(s, E.groupsOf(s, 't')[0].id).find(r => r.teamId === 'tm0');
  assert.strictEqual(row.gamesWon, 21); assert.strictEqual(row.played, 4); assert.strictEqual(row.gamesPerMatch, 5.25); assert.strictEqual(row.matchPoints, 12);
});
test('1. priority 1: total points (win 3, draw 1, loss 0) rank first, whatever the games', () => {
  const s = world(4, 1); assert(E.generateGroupMatches(s, 't').ok);
  assert(result(s, 'tm0', 'tm1', 6, 5).ok); assert(result(s, 'tm2', 'tm3', 4, 4).ok); assert(result(s, 'tm1', 'tm2', 6, 0).ok);
  const t = E.standings(s, E.groupsOf(s, 't')[0].id);
  assert(t[0].matchPoints >= t[1].matchPoints && t[1].matchPoints >= t[2].matchPoints && t[2].matchPoints >= t[3].matchPoints);
  assert.deepStrictEqual(t.map(r => r.matchPoints), [3, 3, 1, 1]);                // tm0 and tm1 each won one (3), tm2 and tm3 each drew once (1)
  assert.strictEqual(t.find(r => r.teamId === 'tm0').matchPoints, 3);
  assert.strictEqual(t.find(r => r.teamId === 'tm2').matchPoints, 1);        // a draw is 1 point
});
test('1. priority 2: level on points -> the higher Games Per Match wins, even with fewer total games', () => {
  const s = world(4, 1); assert(E.generateGroupMatches(s, 't').ok);
  assert(result(s, 'tm0', 'tm1', 6, 2).ok); assert(result(s, 'tm0', 'tm2', 1, 6).ok);       // tm0: 1 win 1 loss, 7 games / 2 matches = 3.5
  assert(result(s, 'tm3', 'tm1', 6, 1).ok);                                                  // tm3: 1 win, 6 games / 1 match = 6.0
  const o = order(s), t = E.standings(s, E.groupsOf(s, 't')[0].id);
  assert.strictEqual(t.find(r => r.teamId === 'tm0').matchPoints, 3); assert.strictEqual(t.find(r => r.teamId === 'tm3').matchPoints, 3);
  assert(t.find(r => r.teamId === 'tm0').gamesWon > t.find(r => r.teamId === 'tm3').gamesWon);
  assert(o.indexOf('tm3') < o.indexOf('tm0'), 'tm3 (6.0 per match) is above tm0 (3.5 per match)');
});
test('1. priority 3: level on points and Games Per Match -> the team with more total games won', () => {
  const s = world(4, 1); assert(E.generateGroupMatches(s, 't').ok);
  assert(result(s, 'tm0', 'tm1', 4, 2).ok); assert(result(s, 'tm0', 'tm2', 4, 6).ok);        // tm0: 3 points, 8 games, 2 matches = 4.0
  assert(result(s, 'tm3', 'tm1', 4, 0).ok);                                                  // tm3: 3 points, 4 games, 1 match = 4.0
  const t = E.standings(s, E.groupsOf(s, 't')[0].id), a = t.find(r => r.teamId === 'tm0'), b = t.find(r => r.teamId === 'tm3');
  assert.strictEqual(a.gamesPerMatch, b.gamesPerMatch); assert.strictEqual(a.matchPoints, b.matchPoints);
  const o = order(s); assert(o.indexOf('tm0') < o.indexOf('tm3'), '8 games beat 4 games');
});
test('1. priority 4: everything else level -> the head-to-head result decides (either way round, not the name)', () => {
  [['tm0', 'tm1'], ['tm1', 'tm0']].forEach(([w, l]) => {
    const s = world(4, 1); assert(E.generateGroupMatches(s, 't').ok);
    assert(result(s, w, l, 6, 4).ok);                      // w beats l
    assert(result(s, 'tm2', w, 6, 4).ok);                   // w: 3 points? no - w lost to tm2: 10 games in 2 matches
    assert(result(s, l, 'tm3', 6, 4).ok);                   // l beat tm3: 10 games in 2 matches, 3 points
    const t = E.standings(s, E.groupsOf(s, 't')[0].id), a = t.find(r => r.teamId === w), b = t.find(r => r.teamId === l);
    assert.strictEqual(a.matchPoints, b.matchPoints); assert.strictEqual(a.gamesPerMatch, b.gamesPerMatch); assert.strictEqual(a.gamesWon, b.gamesWon);
    const o = order(s); assert(o.indexOf(w) < o.indexOf(l), w + ' beat ' + l + ' so it is ranked higher');
  });
});
test('1. the group table (not the players\' profile ranking) decides who qualifies', () => {
  const s = world(8, 2); s.players.forEach(p => { p.ranking = 1 + idx(p.id) % 7; });
  playGroups(s);
  const plan = E.drawPlan(s, 't');
  E.groupsOf(s, 't').forEach(g => { const table = E.standings(s, g.id).map(r => r.teamId); assert.deepStrictEqual(table.slice(0, 2).sort(), g.teamIds.filter(id => plan.zones.MAIN.includes(id)).sort()); });
});

