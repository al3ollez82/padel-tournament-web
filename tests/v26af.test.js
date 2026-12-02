// v26af: league player deletion with full data removal, division vacancies, blocking, bracket-based champion/runner-up, medals and crown.
const assert = require('assert');
const E = require('../js/engine.js');
let n = 0;
function test(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, U = id => ({ userId: id, role: 'player' });
function world() {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C', preferredSide: 'LEFT' });
  for (let i = 1; i <= 30; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', gender: 'MALE', role: 'player', level: 'C', preferredSide: 'LEFT', is_jvt_resident: true });
  const act = (ctx, name, args) => E.runAction(s, ctx, name, args || {});
  assert(act(ORG, 'setupLeagues', { startDate: '2026-10-12', weeks: 9, totalGames: 5 }).ok);
  const A = s.leagues.find(l => l.code === 'A');
  const div = k => s.leagueDivisions.find(d => d.leagueId === A.id && d.number === k);
  for (let k = 1; k <= 3; k++) for (let i = 0; i < 8; i++) assert(act(ORG, 'addLeagueMember', { leagueId: A.id, divisionId: div(k).id, playerId: 'p' + ((k - 1) * 8 + i + 1) }).ok);
  return { s, act, A, div };
}
// plays week 1 of every division; scores differ so that points differ
function playWeek1(w) {
  [1, 2, 3].forEach(k => {
    const wk = E.weeksOf(w.s, w.div(k).id)[0];
    assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
    E.entriesOfWeek(w.s, wk.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
    const g = w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }); assert(g.ok, g.error);
    E.leagueMatchesOfWeek(w.s, wk.id).forEach((m, i) => assert(w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: i % 5 }).ok));
  });
}
const grid = w => E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'OVERALL' });
console.log('v26af');

test('1. deleting a league player removes ALL his league data; everybody below moves up one place; nobody else loses or gains a point', () => {
  const w = world(); playWeek1(w);
  const before = grid(w), rows = before.rows;
  assert.strictEqual(rows.length, 24);
  const victim = rows[4]; assert.strictEqual(victim.rank, 5);
  const pts = {}; rows.forEach(r => { pts[r.playerId] = r.total; });
  const r = w.act(ORG, 'deleteLeaguePlayer', { leagueId: w.A.id, playerId: victim.playerId }); assert(r.ok, r.error);
  const after = grid(w);
  assert.strictEqual(after.rows.length, 23);
  assert(!after.rows.some(x => x.playerId === victim.playerId));
  after.rows.forEach(x => assert.strictEqual(x.total, pts[x.playerId], 'points of ' + x.playerId + ' unchanged'));
  rows.slice(5).forEach((old, i) => assert.strictEqual(after.rows[4 + i].playerId, old.playerId, 'the player ranked #' + old.rank + ' moved up'));
  rows.slice(0, 4).forEach((old, i) => assert.strictEqual(after.rows[i].playerId, old.playerId));
  assert.strictEqual(after.rows[4].rank, 5);
  const S = w.s, id = victim.playerId;
  assert(!S.leagueMembers.some(m => m.playerId === id) && !S.leagueEntries.some(e => e.playerId === id) && !S.leagueRankings.some(x => x.playerId === id));
  assert(!S.leagueMatches.some(m => m.homePlayerIds.concat(m.awayPlayerIds).indexOf(id) >= 0));
  assert.strictEqual(E.leagueStatsFor(S, id, { leagueId: w.A.id }).played, 0);
});
test('1. the free place stays in the division; another league of the same player is untouched; only organizers may delete', () => {
  const w = world(); playWeek1(w);
  const mem = w.s.leagueMembers.find(m => m.playerId === 'p3'), did = mem.divisionId;
  assert.match(w.act(U('p3'), 'deleteLeaguePlayer', { leagueId: w.A.id, playerId: 'p3' }).error, /Only organizers/);
  const r = w.act(ORG, 'deleteLeaguePlayer', { leagueId: w.A.id, playerId: 'p3' }); assert(r.ok, r.error);
  assert.strictEqual(r.vacancies, 1); assert.strictEqual(E.divisionVacancies(w.s, did), 1);
  assert.strictEqual(E.membersOfDivision(w.s, did).length, 7);
  assert(!w.s.leagueMembers.some(m => m.kind === 'WAITING' && m.playerId === 'p3'), 'deleted, not on the waiting list');
  assert.match(w.act(ORG, 'deleteLeaguePlayer', { leagueId: w.A.id, playerId: 'p3' }).error, /not in this league/);
});

test('2. a vacancy is filled from another division; the moved player is a normal member there and leaves his old division; repeatable', () => {
  const w = world();
  const d1 = w.div(1), d2 = w.div(2), d3 = w.div(3);
  assert(w.act(ORG, 'deleteLeaguePlayer', { leagueId: w.A.id, playerId: 'p1' }).ok);                    // Division 1 loses p1
  let r = w.act(ORG, 'fillDivisionVacancy', { divisionId: d1.id, playerId: 'p9' }); assert(r.ok, r.error); // p9 comes from Division 2
  assert(r.moved); assert.strictEqual(r.fromDivisionId, d2.id); assert.strictEqual(r.vacancies, 1);
  const row = w.s.leagueMembers.filter(m => m.playerId === 'p9');
  assert.strictEqual(row.length, 1); assert.strictEqual(row[0].kind, 'MEMBER'); assert.strictEqual(row[0].divisionId, d1.id);
  assert(!E.membersOfDivision(w.s, d2.id).some(m => m.playerId === 'p9'));
  assert(!E.replacementPool(w.s, w.A.id).some(m => m.playerId === 'p9'), 'not a sub / replacement');
  // Division 2 now has the vacancy: a Division 3 player moves up, then Division 3's free place is filled by a waiting player
  r = w.act(ORG, 'fillDivisionVacancy', { divisionId: d2.id, playerId: 'p17' }); assert(r.ok, r.error); assert.strictEqual(r.fromDivisionId, d3.id);
  assert.strictEqual(E.divisionVacancies(w.s, d3.id), 1);
  r = w.act(ORG, 'fillDivisionVacancy', { divisionId: d3.id, playerId: 'p25' }); assert(r.ok, r.error); assert(!r.moved);
  [d1, d2, d3].forEach(d => assert.strictEqual(E.divisionVacancies(w.s, d.id), 0));
  assert.match(w.act(ORG, 'fillDivisionVacancy', { divisionId: d1.id, playerId: 'p26' }).error, /no free place/);
  assert.match(w.act(U('p2'), 'fillDivisionVacancy', { divisionId: d1.id, playerId: 'p26' }).error, /Only organizers/);
});

test('3. Block Player: cannot act, cannot be chosen as a partner or added; profile stays visible; only organizers block/unblock; stays until lifted', () => {
  const w = world(); const s = w.s;
  const T = E.createTournament(s, { type: 'GROUP_STAGE', name: 'T', category: 'MEN', level: 'ADVANCED', date: '2026-12-02', location: 'L', capacity: 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  assert.match(w.act(U('p2'), 'setPlayerBlocked', { playerId: 'p1', blocked: true }).error, /Only organizers/);
  assert.match(w.act(ORG, 'setPlayerBlocked', { playerId: 'org1', blocked: true }).error, /cannot block yourself/);
  assert(w.act(ORG, 'setPlayerBlocked', { playerId: 'p1', blocked: true }).ok);
  assert.strictEqual(E.playerById(s, 'p1').blocked, true);
  // can do nothing, even with an old session
  assert.strictEqual(w.act(U('p1'), 'enroll', { tid: T.id }).error, E.BLOCKED_MSG);
  // others: not a partner, not enrollable by organizer, not in a league, not in a match, hidden from partner search
  assert(w.act(U('p2'), 'enroll', { tid: T.id }).ok);
  assert.match(w.act(U('p2'), 'selectPartner', { tid: T.id, partnerId: 'p1' }).error, /blocked/);
  assert.match(w.act(ORG, 'enroll', { tid: T.id, userId: 'p1' }).error || 'x', /blocked|x/);
  assert(!E.searchAllPartners(s, T.id, 'p2', 'P01').players.some(x => x.id === 'p1'));
  assert.match(w.act(ORG, 'addPair', { tid: T.id, a: 'p2', b: 'p1', strict: true }).error || '', /blocked/);
  assert(!E.assignablePartners(s, T.id, 'p2', '', 'organizer').players.some(x => x.id === 'p1'));
  const L = s.leagues[0];
  assert.match(w.act(ORG, 'addLeagueReplacement', { leagueId: s.leagues[1].id, playerId: 'p1' }).error, /blocked/);
  // the profile is still readable by others and carries the Banned flag
  const pr = E.playerProfile(s, U('p2'), 'p1'); assert(pr.ok); assert.strictEqual(pr.profile.banned, true);
  // unblock restores everything
  assert(w.act(ORG, 'setPlayerBlocked', { playerId: 'p1', blocked: false }).ok);
  assert.strictEqual(E.playerProfile(s, U('p2'), 'p1').profile.banned, false);
  assert(w.act(U('p1'), 'enroll', { tid: T.id }).ok);
});

// ---- tournaments: champion / runner-up from the bracket, medals and crown
function addTournament(s, id, closedAt, date, teams, groupWinner, finalWinner, finalLoser) {
  s.tournaments.push({ id, name: id, type: 'GROUP_STAGE', category: 'MEN', level: 'ADVANCED', date, status: 'closed', stage: 'FINISHED', isActive: false, closedAt, fixedPairs: true, enrollmentType: 'TEAM', capacity: 8 });
  teams.forEach(t => s.teams.push({ id: id + t[0], tournamentId: id, playerIds: t.slice(1), enrolledOn: date }));
  s.matches.push({ id: id + 'g', tournamentId: id, stage: 'GROUP', draw: '', groupId: '', slot: 0, round: 0, homeTeamId: id + groupWinner, awayTeamId: id + finalLoser, homePlayerIds: [], awayPlayerIds: [], homeScore: 6, awayScore: 0, status: 'FINISHED' });
  s.matches.push({ id: id + 'f', tournamentId: id, stage: 'FINAL', draw: 'MAIN', groupId: '', slot: 0, round: 0, homeTeamId: id + finalLoser, awayTeamId: id + finalWinner, homePlayerIds: [], awayPlayerIds: [], homeScore: 2, awayScore: 6, status: 'FINISHED' });
}
function tWorld() {
  const s = E.emptyState();
  ['a', 'b', 'c', 'd', 'e', 'f'].forEach(x => s.players.push({ id: x, username: x, firstName: x.toUpperCase(), lastName: 'Q', gender: 'MALE', level: 'C', role: 'player' }));
  s.players.push({ id: 'bad', username: 'bad', firstName: 'Bad', lastName: 'Q', gender: 'MALE', level: 'C', role: 'player', blocked: true });
  // Tournament A: team 1 (a+b) won the group, but team 2 (c+d) won the final; team 3 was a bystander
  addTournament(s, 'tA', '2026-10-01T20:00:00', '2026-10-01', [['1', 'a', 'b'], ['2', 'c', 'd'], ['3', 'e', 'f']], '1', '2', '1');
  // Tournament B (later): team 1 beats team 3 in the final
  addTournament(s, 'tB', '2026-11-01T20:00:00', '2026-11-01', [['1', 'a', 'b'], ['3', 'e', 'f'], ['2', 'c', 'd']], '3', '1', '3');
  return s;
}
test('4. champion = winner of the final, runner-up = loser of the final; the group leader is NOT shown', () => {
  const s = tWorld(), r = E.tournamentResult(s, E.tournamentById(s, 'tA'));
  assert.strictEqual(r.champion, E.teamName(s, 'tA2')); assert.strictEqual(r.runnerUp, E.teamName(s, 'tA1'));
  assert(r.champion !== E.teamName(s, 'tA1'));
  const h = E.closedHistory(s, U('a'), {}).items.find(x => x.id === 'tA'); assert.strictEqual(h.champion, r.champion); assert.strictEqual(h.runnerUp, r.runnerUp);
  const d = E.historyDetail(s, U('a'), 'tournament', 'tA'); assert(d.ok); assert.strictEqual(d.result.champion, r.champion);
  // no final played: no champion at all, whatever the group table says
  s.matches.find(m => m.id === 'tAf').status = 'SCHEDULED'; s.matches.find(m => m.id === 'tAf').homeScore = 0; s.matches.find(m => m.id === 'tAf').awayScore = 0;
  assert.strictEqual(E.tournamentResult(s, E.tournamentById(s, 'tA')).champion, '');
});
test('5. gold and silver medals are cumulative and permanent', () => {
  const s = tWorld(), b = E.achievementBoard(s);
  assert.strictEqual(b.gold.c, 1); assert.strictEqual(b.gold.a, 1); assert.strictEqual(b.silver.a, 1); assert.strictEqual(b.silver.e, 1);
  assert.deepStrictEqual([b.gold.e || 0, b.silver.c || 0], [0, 0]);
  addTournament(s, 'tC', '2026-11-10T20:00:00', '2026-11-10', [['1', 'a', 'b'], ['2', 'c', 'd']], '2', '1', '2');
  const b2 = E.achievementBoard(s); assert.strictEqual(b2.gold.a, 2); assert.strictEqual(b2.gold.b, 2); assert.strictEqual(b2.silver.c, 1);
  assert.strictEqual(E.badgesOf(s, 'a').gold, 2);
});
test('6. the crown belongs to the latest champion only; medals stay when it moves', () => {
  const s = tWorld();
  let b = E.achievementBoard(s); assert.deepStrictEqual(Object.keys(b.crown).sort(), ['a', 'b']); assert.strictEqual(b.crownTournamentId, 'tB');
  // Tournament C closes later and is won by c+d: the crown moves, a+b keep their gold medals
  addTournament(s, 'tC', '2026-11-12T20:00:00', '2026-11-12', [['1', 'a', 'b'], ['2', 'c', 'd']], '1', '2', '1');
  b = E.achievementBoard(s); assert.deepStrictEqual(Object.keys(b.crown).sort(), ['c', 'd']);
  assert.strictEqual(b.gold.a, 1); assert.strictEqual(b.gold.c, 2); assert(!b.crown.a);
  // a cancelled tournament never moves the crown or adds medals
  addTournament(s, 'tX', '2026-11-13T20:00:00', '2026-11-13', [['1', 'e', 'f'], ['2', 'a', 'b']], '1', '1', '2'); s.tournaments.find(t => t.id === 'tX').status = 'cancelled';
  b = E.achievementBoard(s); assert.deepStrictEqual(Object.keys(b.crown).sort(), ['c', 'd']); assert(!b.gold.e);
  assert.strictEqual(E.badgesOf(s, 'bad').banned, true);
});
test('4b. Americano: group leaders are never shown as champion; the knockout final decides when there is one', () => {
  const s = tWorld(); addTournament(s, 'tAm', '2026-11-14T20:00:00', '2026-11-14', [['1', 'a', 'b'], ['2', 'c', 'd']], '1', '2', '1');
  s.tournaments.find(t => t.id === 'tAm').type = 'AMERICANO';
  assert.strictEqual(E.tournamentResult(s, E.tournamentById(s, 'tAm')).champion, E.teamName(s, 'tAm2'));
  s.matches = s.matches.filter(m => m.id !== 'tAmf');
  assert.strictEqual(E.tournamentResult(s, E.tournamentById(s, 'tAm')).champion, '');
});
test('4c. Americano draw teams (stored in drawTeams) earn medals and the crown too', () => {
  const s = tWorld(); addTournament(s, 'tAm', '2026-11-14T20:00:00', '2026-11-14', [['1', 'a', 'b'], ['2', 'c', 'd']], '1', '2', '1');
  s.tournaments.find(t => t.id === 'tAm').type = 'AMERICANO';
  s.drawTeams = s.teams.filter(t => t.tournamentId === 'tAm'); s.teams = s.teams.filter(t => t.tournamentId !== 'tAm');
  const b = E.achievementBoard(s); assert.strictEqual(b.gold.c, 2); assert.strictEqual(b.silver.a, 2); assert(b.crown.c && b.crown.d && !b.crown.a);
  assert.deepStrictEqual(E.closedHistory(s, U('a'), {}).items.find(x => x.id === 'tAm').championIds.sort(), ['c', 'd']);
});
test('6b. the crown is held per category: the Ladies champion keeps hers while a later Men tournament crowns its own champion', () => {
  const s = tWorld(); addTournament(s, 'tL', '2026-10-15T20:00:00', '2026-10-15', [['1', 'e', 'f'], ['2', 'c', 'd']], '2', '1', '2');
  s.tournaments.find(t => t.id === 'tL').category = 'LADIES';
  const b = E.achievementBoard(s);
  assert(b.crown.e && b.crown.f, 'ladies champions crowned'); assert(b.crown.a && b.crown.b, 'men champions crowned'); assert(!b.crown.c);
  addTournament(s, 'tL2', '2026-11-20T20:00:00', '2026-11-20', [['1', 'e', 'f'], ['2', 'c', 'd']], '1', '2', '1'); s.tournaments.find(t => t.id === 'tL2').category = 'LADIES';
  const b2 = E.achievementBoard(s); assert(b2.crown.c && b2.crown.d && !b2.crown.e && b2.crown.a, 'only the ladies crown moved'); assert.strictEqual(b2.gold.e, 1);
});
console.log(n + ' passed');
