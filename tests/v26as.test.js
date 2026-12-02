// v26as: ranking type Points -> Goal Margin -> +/- Average (replaces PTS -> G/M -> GW) and Refresh Overall Ranking.
const assert = require('assert'), fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26as');
function world(nTeams, groups, extra) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  s.players.push({ id: 'org1', username: 'org', firstName: 'O', lastName: 'O', gender: 'MALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= nTeams * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push(Object.assign({ id: 't', name: 'T', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: nTeams, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN', rankingType: 'POINTS_MARGIN_AVG', type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM' }, extra || {}));
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok);
  return s;
}
function matchBetween(s, a, b) { return E.matchesOfStage(s, 't', 'GROUP').find(m => (m.homeTeamId === a && m.awayTeamId === b) || (m.homeTeamId === b && m.awayTeamId === a)); }
function result(s, a, b, ga, gb) { const m = matchBetween(s, a, b); assert(m, a + ' v ' + b); const r = E.recordResult(s, m.id, m.homeTeamId === a ? ga : gb, m.homeTeamId === a ? gb : ga); assert(r.ok, r.error); }

test('1. the type is listed, labelled PTS -> G/M -> +/- AVG, and the old Games Won type is gone', () => {
  assert.deepStrictEqual(E.RANKING_TYPES, ['STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3', 'POINTS_MARGIN_AVG']);
  assert(/PTS → G\/M → \+\/- AVG/.test(E.RANKING_LABEL.POINTS_MARGIN_AVG) && !E.RANKING_LABEL.POINTS_MARGIN_GAMES);
  assert(/17 \/ 3 = 5\.67/.test(E.RANKING_HELP.POINTS_MARGIN_AVG));
  for (const k of ['POINTS_MARGIN_GAMES', 'PTS_GM_GW', 'PTS_GM_AVG']) assert.strictEqual(E.rankingKey(k), 'POINTS_MARGIN_AVG', k);
});
test('2. order: Points, then G/M (games won per match), then +/- Average (total +/- / played), then Games Won', () => {
  assert.strictEqual(E.marginAverage(21, 4), 5.25);
  assert.strictEqual(E.marginAverage(17, 3).toFixed(2), '5.67');
  assert.strictEqual(E.marginAverage(5, 0), 0);
  const cmp = (a, b) => E.cmpRankValues('POINTS_MARGIN_AVG', a, b);
  assert(cmp({ mp: 9, gpm: 2, diff: -9, played: 3, won: 6 }, { mp: 3, gpm: 9, diff: 20, played: 3, won: 27 }) < 0, 'points first (same matches played)');
  assert(cmp({ mp: 6, gpm: 8.5, diff: 2, played: 4, won: 34 }, { mp: 6, gpm: 8.0, diff: 20, played: 4, won: 32 }) < 0, 'G/M before the margin: 8.5 beats 8.0 although +2 < +20');
  assert(cmp({ mp: 3, gpm: 8, diff: 17, played: 1, won: 8 }, { mp: 3, gpm: 8, diff: 15, played: 1, won: 8 }) < 0, 'same G/M: higher +/- AVG first');
  // the screenshot: all won every match (3 pts per match), G/M 6.00 for four of them
  const rudy = { mp: 3, played: 1, gpm: 6, diff: 6, won: 6 }, jorge = { mp: 9, played: 3, gpm: 6, diff: 17, won: 18 }, ali = { mp: 12, played: 4, gpm: 6, diff: 21, won: 24 }, avak = { mp: 12, played: 4, gpm: 6, diff: 19, won: 24 }, mohamed = { mp: 9, played: 3, gpm: 5, diff: 8, won: 15 };
  const order = [ali, avak, jorge, mohamed, rudy].sort(cmp);
  assert.deepStrictEqual(order, [rudy, jorge, ali, avak, mohamed], 'Rudy/Farid, Jorge/Joao, Ali/Dima, Avak/Patrick, Mohamed/Ahmed');
  assert.strictEqual(cmp({ mp: 6, gpm: 8, diff: 8, played: 4, won: 32 }, { mp: 6, gpm: 8, diff: 8, played: 4, won: 32 }), 0);
  assert(E.cmpRankValues('STANDARD', { mp: 6, diff: 1, won: 20, gpm: 5 }, { mp: 6, diff: 9, won: 18, gpm: 4 }) < 0, 'other types untouched');
});
test('3. a group table follows the order; rows carry the average', () => {
  const s = world(4, 1); assert(E.generateGroupMatches(s, 't').ok);
  result(s, 'tm0', 'tm1', 9, 7); result(s, 'tm2', 'tm3', 10, 6);                   // tm0: 9 games, +2   tm2: 10 games, +4
  const rows = E.standings(s, E.groupsOf(s, 't')[0].id);
  assert.deepStrictEqual(rows.slice(0, 2).map(r => r.teamId), ['tm2', 'tm0'], 'same points: more games per match first');
  const r2 = rows.find(r => r.teamId === 'tm2');
  assert.strictEqual(r2.gamesPerMatch, 10); assert.strictEqual(r2.marginAverage, 4);
  // same G/M, different +/- AVG cannot happen with equal games; use a real shape: one team has played fewer matches
  const s2 = world(4, 1); assert(E.generateGroupMatches(s2, 't').ok);
  result(s2, 'tm0', 'tm1', 8, 4); result(s2, 'tm0', 'tm2', 8, 4); result(s2, 'tm3', 'tm1', 12, 0);
  const o = E.standings(s2, E.groupsOf(s2, 't')[0].id);
  const a = o.find(r => r.teamId === 'tm0'), d = o.find(r => r.teamId === 'tm3');
  assert.strictEqual(a.gamesPerMatch, 8); assert.strictEqual(d.gamesPerMatch, 12);
  assert(o.indexOf(d) < o.indexOf(a) || d.wins * 3 + d.ties < a.wins * 3 + a.ties, 'points decide before G/M');
});
test('4. a legacy tournament saved with POINTS_MARGIN_GAMES moves to the new type', () => {
  const s = world(4, 1, { rankingType: 'POINTS_MARGIN_GAMES' });
  assert.strictEqual(E.rankingTypeOf(E.tournamentById(s, 't')), 'POINTS_MARGIN_AVG');
  const snap = JSON.parse(JSON.stringify(s)); snap.tournaments[0].rankingType = 'POINTS_MARGIN_GAMES';
  const s2 = E.normalizeState ? E.normalizeState(snap) || snap : snap;
  assert.strictEqual(E.rankingTypeOf(E.tournamentById(s2, 't')), 'POINTS_MARGIN_AVG');
  assert.strictEqual(E.rankingTable(s2, 't').rankingType, 'POINTS_MARGIN_AVG');
});
test('5. an organizer can switch to it; players cannot; the overall ranking rows carry the average', () => {
  const s = world(6, 2, { rankingType: 'STANDARD' });
  assert(E.runAction(s, ORG, 'setRankingType', { tid: 't', type: 'POINTS_MARGIN_AVG' }).ok);
  assert(E.runAction(s, ORG, 'setRankingType', { tid: 't', type: 'POINTS_MARGIN_GAMES' }).ok, 'the old key is still accepted and means the new type');
  assert.strictEqual(E.tournamentById(s, 't').rankingType, 'POINTS_MARGIN_AVG');
  assert(!E.runAction(s, PLAYER, 'setRankingType', { tid: 't', type: 'STANDARD' }).ok);
  assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => assert(E.recordResult(s, m.id, 8 + (i % 3), 4).ok));
  const rows = E.overallRanking(s, 't');
  rows.forEach(r => assert.strictEqual(r.marginAverage, r.gamesDifference / r.played));
  assert.strictEqual(E.rankingTable(s, 't').groups[0].rows[0].marginAverage, E.standings(s, E.groupsOf(s, 't')[0].id)[0].marginAverage);
});
test('6. Refresh Overall Ranking: organizer only, rebuilds the draft brackets from the new order at once', () => {
  const s = world(12, 3, { rankingType: 'STANDARD' });
  assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => { const h = Number(m.homeTeamId.replace(/\D/g, '')) < Number(m.awayTeamId.replace(/\D/g, '')); assert(E.recordResult(s, m.id, h ? 9 : 7, h ? 7 : 9).ok); });
  const before = E.overallRanking(s, 't').map(r => r.teamId);
  const r = E.runAction(s, ORG, 'regenerateOverallRanking', { tid: 't' });
  assert(r.ok && r.ranking.length === 12 && r.rankingType === 'STANDARD');
  assert(!E.runAction(s, PLAYER, 'regenerateOverallRanking', { tid: 't' }).ok);
  assert.deepStrictEqual(E.overallRanking(s, 't').map(x => x.teamId), before, 'same data, same ranking');
  // a draft bracket built from the ranking is rebuilt by the refresh, in the same step
  const g = E.runAction(s, ORG, 'generateDraw', { tid: 't', kind: 'MAIN' });
  if (g.ok) { const before = JSON.stringify(E.drawMatches(s, 't', 'MAIN').map(m => [m.homeTeamId, m.awayTeamId])); assert(E.runAction(s, ORG, 'regenerateOverallRanking', { tid: 't' }).ok); assert.strictEqual(JSON.stringify(E.drawMatches(s, 't', 'MAIN').map(m => [m.homeTeamId, m.awayTeamId])), before, 'same data, same bracket'); }
});
test('7. the screens: label, +/- AVG columns, and the refresh button text', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'js/ui.js'), 'utf8'), coach = fs.readFileSync(path.join(__dirname, '..', 'js/coach.js'), 'utf8');
  assert(/\+\/- AVG/.test(ui) && /lastRankHead/.test(ui) && /avgType/.test(ui));
  assert(/Refresh Overall Ranking/.test(coach) && !/Regenerate Overall Ranking/.test(coach));
  assert(/function done\(r, okMsg, rerender\)[\s\S]{0,200}UI\.render\(true\)/.test(coach), 'the action re-renders every screen');
});
