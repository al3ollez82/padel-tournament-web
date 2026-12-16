// v26cr: a league closed without a stored top three must not crown a player who only receives his own ranking lines
// (the Ladies Beginners League showed a former member, now on the waiting list, as League Champion on her own screen).
const assert = require('assert');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' };
console.log('v26cr');

function closedLeagueWithoutPodium() {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= 8; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', role: 'player', level: 'C' });
  const act = (c, n, a) => E.runAction(s, c, n, a || {});
  assert(act(ORG, 'setupLeagues', { startDate: '2026-10-12', weeks: 9, totalGames: 5 }).ok);
  const L = s.leagues.find(l => l.code === 'A');
  const d = s.leagueDivisions.find(x => x.leagueId === L.id && x.number === 1);
  for (let i = 1; i <= 8; i++) assert(act(ORG, 'addLeagueMember', { leagueId: L.id, divisionId: d.id, playerId: 'p' + i }).ok);
  const wk = E.weeksOf(s, d.id)[0];
  assert(act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  E.entriesOfWeek(s, wk.id).forEach(e => act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  assert(act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  E.leagueMatchesOfWeek(s, wk.id).forEach((m, i) => assert(act(ORG, 'saveLeagueMatch', { matchId: m.id, home: i % 5 }).ok));
  L.status = 'closed'; L.closedAt = ''; L.podium = '';          // closed the old way: no stored top three
  return { s, L, d };
}

test('a former member who only sees his own lines is not the League Champion; everyone gets the real top three', () => {
  const { s, L } = closedLeagueWithoutPodium();
  const real = E.leaguePodium(s, L);
  assert(real && real.gold);
  const rows = E.leagueResult(s, L).rows;
  const last = rows[rows.length - 1].playerId;
  assert.notStrictEqual(last, real.gold);
  // the bottom player leaves the division (waiting list): he keeps only his own ranking lines
  const mem = s.leagueMembers.find(m => m.leagueId === L.id && m.playerId === last);
  mem.kind = 'WAITING'; mem.divisionId = '';
  const v = E.applyLeagueView(s, last, 'player');
  assert(v.leagues.some(l => l.id === L.id), 'he still sees the league');
  assert(v.leagueRankings.every(r => r.playerId === last), 'only his own lines');
  const b = E.achievementBoard(v);
  assert(!b.crown[last], 'no crown from partial data');
  assert(!b.gold[last], 'no gold from partial data');
  assert(b.crown[real.gold], 'the real champion wears the crown on his screen too');
  assert.deepStrictEqual(JSON.parse(v.leagues.find(l => l.id === L.id).podium), real);
  assert.strictEqual(L.podium, '', 'the stored league is not changed by a view');
});
test('a stored top three is sent as it is', () => {
  const { s, L } = closedLeagueWithoutPodium();
  L.podium = JSON.stringify({ gold: 'p8', silver: 'p7', bronze: 'p6' });
  const v = E.applyLeagueView(s, 'p1', 'player');
  assert.strictEqual(v.leagues.find(l => l.id === L.id).podium, L.podium);
  assert(E.achievementBoard(v).crown.p8);
});
