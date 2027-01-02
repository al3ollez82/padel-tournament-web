// Run with: node tests/v26dh.test.js   (26dh: 1 to 12 divisions, scoring per division, guests, promotion / relegation review, audit history)
// No _autoconfirm here: the review before a league day opens is part of what is tested.
const assert = require('assert');
const E = require('../js/engine.js'), PS = require('../js/stats.js');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

const ORG = { userId: 'org1', role: 'organizer' }, ADMIN = { userId: 'adm1', role: 'admin' };
function world(n) {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C', preferredSide: 'LEFT' });
  s.players.push({ id: 'adm1', username: 'adm', firstName: 'Ada', lastName: 'Min', gender: 'FEMALE', role: 'admin', level: 'C', preferredSide: 'LEFT' });
  for (let i = 1; i <= (n || 60); i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: i === 1 ? 'Reine' : 'P' + String(i).padStart(3, '0'), lastName: 'Z', gender: 'FEMALE', role: 'player', level: 'C', preferredSide: 'LEFT' });
  const act = (ctx, name, args) => E.runAction(s, ctx, name, args || {});
  const good = (name, args, ctx) => { const r = act(ctx || ORG, name, args); assert(r.ok, name + ': ' + r.error); return r; };
  const bad = (name, args, re, ctx) => { const r = act(ctx || ORG, name, args); assert(!r.ok, name + ' should be refused'); assert.match(r.error, re); return r; };
  return { s, act, good, bad };
}
const BASE = { name: 'Winter League', startDate: '2030-01-07', weekday: 1, weeks: 6, totalGames: 5, startTime: '08:00', endTime: '23:00', courtIds: ['c1', 'c2'] };
function league(w, f) { return w.good('createLeague', Object.assign({}, BASE, f)).league; }
const divs = (w, l) => E.divisionsOfLeague(w.s, l.id);
const wk = (w, d, n) => E.weeksOf(w.s, d.id).find((x) => x.weekNo === n);
function fill(w, l, d, from, n) { for (let i = 0; i < n; i++) w.good('addLeagueMember', { leagueId: l.id, divisionId: d.id, playerId: 'p' + (from + i) }); }
/** Opens a day, confirming the reviewed plan like the screen does. */
function open(w, l, n) { const pv = E.leagueCyclePreview(w.s, l.id, n); return w.good('openLeagueWeek', { leagueId: l.id, weekNo: n, planKey: pv ? pv.key : '' }); }
/** Plays the day of a division. The lower the number in the id, the better the result; `best` players win everything, `worst` ones win only next to them. */
function play(w, d, n, best, worst) {
  const day = wk(w, d, n);
  E.entriesOfWeek(w.s, day.id).forEach((e) => { if (!e.confirmed) w.good('setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }); });
  w.good('generateLeagueMatches', { weekId: day.id, allowShort: true });
  const T = E.weekTotalGames(w.s, day), pow = (id) => (best || []).includes(id) ? 1000 : (worst || []).includes(id) ? 0 : 100 - Number(id.slice(1));
  E.leagueMatchesOfWeek(w.s, day.id).forEach((m) => {
    const h = m.homePlayerIds.reduce((a, x) => a + pow(x), 0), a = m.awayPlayerIds.reduce((x, y) => x + pow(y), 0);
    w.good('saveLeagueMatch', { matchId: m.id, home: h > a ? T : h < a ? 0 : Math.floor(T / 2) });
  });
  assert.strictEqual(day.status, 'FINISHED');
}
const members = (w, d) => E.membersOfDivision(w.s, d.id).map((m) => m.playerId).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

test('1. a league with one division works from start to finish', () => {
  const w = world(), l = league(w, {});
  assert.deepStrictEqual(divs(w, l).map((d) => [d.name, d.promote, d.demote]), [['Division 1', 0, 0]], 'the default is one division');
  const d = divs(w, l)[0]; fill(w, l, d, 1, 8);
  open(w, l, 1); play(w, d, 1); open(w, l, 2); play(w, d, 2);
  assert.strictEqual(members(w, d).length, 8, 'nobody moves');
  assert.strictEqual(E.divisionRanking(w.s, d.id, 1)[0].awardPoints, 48);
});

test('2. a league with twelve divisions: names, times, points ladder, promotion and relegation', () => {
  const w = world(100), l = league(w, { divisions: 12 }), ds = divs(w, l);
  assert.deepStrictEqual(ds.map((d) => d.name), Array.from({ length: 12 }, (_, i) => 'Division ' + (i + 1)));
  assert.deepStrictEqual(ds.map((d) => E.leaguePointsRange(w.s, l, d).top), [96, 88, 80, 72, 64, 56, 48, 40, 32, 24, 16, 8]);
  for (let i = 0; i < 11; i++) assert.strictEqual(ds[i].demote, ds[i + 1].promote);
  assert(ds.every((d) => d.startTime < d.endTime));
  ds.forEach((d, i) => fill(w, l, d, 1 + i * 8, 8));
  open(w, l, 1); ds.forEach((d) => play(w, d, 1)); const r = open(w, l, 2);
  assert(r.movement.up > 0); assert(ds.every((d) => E.membersOfDivision(w.s, d.id).length <= 8));
});

test('3. more than 12 divisions (or 0, or half a division) are refused, also when added one by one', () => {
  const w = world();
  [13, 0, -1, 2.5, 'many', 100].forEach((n) => w.bad('createLeague', Object.assign({}, BASE, { divisions: n }), /1 to 12 divisions/));
  assert.strictEqual(w.s.leagues.length, 0);
  const l = league(w, { divisions: 12 });
  w.bad('addLeagueDivision', { leagueId: l.id }, /1 to 12 divisions/);
  const one = league(w, { name: 'One' }); w.bad('removeLeagueDivision', { id: divs(w, one)[0].id }, /at least one/);
});

test('divisions are added at the bottom and removed only without players and history', () => {
  const w = world(), l = league(w, { divisions: 2 }), [a, b] = divs(w, l);
  fill(w, l, a, 1, 8); fill(w, l, b, 9, 8); open(w, l, 1); play(w, a, 1); play(w, b, 1);
  const sorted = () => w.s.leagueRankings.map((r) => JSON.stringify(r)).sort(), pts = sorted();
  const r = w.good('addLeagueDivision', { leagueId: l.id, scoringSystem: 'POINTS', scoringTarget: 21 });
  assert.strictEqual(r.division.name, 'Division 3'); assert.strictEqual(r.fromWeek, 2); assert.strictEqual(E.weeksOf(w.s, r.division.id)[0].weekNo, 2);
  w.good('addLeagueDivision', { leagueId: l.id });
  w.good('rebuildLeagueRankings', { leagueId: l.id }); assert.deepStrictEqual(sorted(), pts, 'points earned before the change stay the same');
  w.bad('removeLeagueDivision', { id: b.id }, /8 players/);
  E.membersOfDivision(w.s, b.id).forEach((m) => w.good('removeLeagueMember', { memberId: m.id, toWaiting: false }));
  w.bad('removeLeagueDivision', { id: b.id }, /league history/);
  w.good('removeLeagueDivision', { id: r.division.id });
  assert(!w.s.leagueWeeks.some((x) => x.divisionId === r.division.id));
  w.bad('addLeagueDivision', { leagueId: l.id }, /Only organizers/, { userId: 'p1', role: 'player' });
});

test('a division added during a season does not block the review and starts with the next day', () => {
  const w = world(), l = league(w, { divisions: 1 }), a = divs(w, l)[0]; fill(w, l, a, 1, 8); open(w, l, 1); play(w, a, 1);
  const d2 = w.good('addLeagueDivision', { leagueId: l.id }).division; fill(w, l, d2, 9, 8);
  const pv = E.leagueCyclePreview(w.s, l.id, 2); assert(pv.ready, JSON.stringify(pv.missing));
  assert.deepStrictEqual([pv.promoted.length, pv.toWaiting.length], [0, 0], 'nobody of the new division moves without having played');
  open(w, l, 2); play(w, d2, 2);
});

test('4. every division has its own scoring; entry is checked against it; a change never touches a day with results', () => {
  const w = world(), l = league(w, { divisions: 4, divisionConfigs: [{ scoringSystem: 'GAMES', scoringTarget: 4 }, { scoringSystem: 'GAMES', scoringTarget: 6 }, { scoringSystem: 'POINTS', scoringTarget: 16 }, { scoringSystem: 'POINTS', scoringTarget: 21 }] });
  const ds = divs(w, l);
  assert.deepStrictEqual(ds.map((d) => E.divisionFormat(w.s, d).label), ['Race to 4 games', 'Race to 6 games', '16 points', '21 points']);
  ds.forEach((d, i) => fill(w, l, d, 1 + i * 8, 8)); open(w, l, 1);
  const d4 = ds[3], day = wk(w, d4, 1);
  E.entriesOfWeek(w.s, day.id).forEach((e) => w.good('setLeagueAttendance', { entryId: e.id, confirmed: 'YES' })); w.good('generateLeagueMatches', { weekId: day.id });
  const m = E.leagueMatchesOfWeek(w.s, day.id)[0];
  w.bad('saveLeagueMatch', { matchId: m.id, home: 22 }, /more than 21 points/); w.bad('saveLeagueMatch', { matchId: m.id, home: 11, away: 9 }, /21 points in total/); w.bad('saveLeagueMatch', { matchId: m.id, home: -1 }, /negative/);
  w.good('saveLeagueMatch', { matchId: m.id, home: 12 }); assert.deepStrictEqual([m.homeScore, m.awayScore], [12, 9]);
  const r = w.good('updateLeagueDivision', { id: d4.id, scoringSystem: 'GAMES', scoringTarget: 6 });
  assert.strictEqual(r.keptDays, 1); assert.deepStrictEqual([m.homeScore, m.awayScore, E.weekFormat(w.s, day).label], [12, 9, '21 points']);
  play(w, ds[0], 1); assert(E.leagueMatchesOfWeek(w.s, wk(w, ds[0], 1).id).every((x) => x.homeScore + x.awayScore === 4));
  w.good('updateLeague', { id: l.id, totalGames: 7 }); assert.strictEqual(E.weekTotalGames(w.s, wk(w, ds[1], 1)), 6, 'the league setting does not overrule a division of its own');
  w.bad('updateLeagueDivision', { id: d4.id, scoringSystem: 'POINTS', scoringTarget: 0 }, /target/); w.bad('updateLeagueDivision', { id: d4.id, scoringSystem: 'SETS', scoringTarget: 3 }, /Games or Points/);
  w.bad('updateLeagueDivision', { id: d4.id, scoringTarget: 8 }, /Only organizers/, { userId: 'p1', role: 'player' });
  // statistics: points are never added to games
  const pid = m.homePlayerIds[0], c = E.careerStatsFor(w.s, pid);
  assert.deepStrictEqual([c.played, c.gamesWon, c.gamesLost, c.leaguePointsScored, c.leaguePointsConceded], [1, 0, 0, 12, 9]);
  const rep = PS.forLeague(E, w.s, l.id, {}); assert(rep.unitNote);
  assert(Number(rep.analytics.find((t) => t.key === 'avgGames').value) === 4, 'averages use the games matches only');
  assert(/points/.test(PS.forLeague(E, w.s, l.id, { group: d4.id }).sections.performance.find((x) => x.key === 'mostGames').value));
});

/** Two divisions (R = `demote` of Division 1), the top one with n permanents and g guests who win everything, played for one day. */
function cycle(n, g, R) {
  const w = world(), l = league(w, { divisions: 2 }), [a, b] = divs(w, l);
  w.good('setLeagueMovement', { leagueId: l.id, divisions: [{ divisionId: a.id, promote: 0, demote: 0 }, { divisionId: b.id, promote: 0, demote: R }] });
  fill(w, l, a, 1, 8); fill(w, l, b, 11, n);
  for (let i = 1; i <= g; i++) w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p' + i });
  open(w, l, 1); play(w, a, 1); play(w, b, 1, ['p1', 'p2', 'p3']);
  return { w, l, a, b };
}

test('5. to 8. Reine, Division 1, plays Division 4 as a guest: recorded, no points, always under the permanent players', () => {
  const w = world(), l = league(w, { divisions: 4 }), ds = divs(w, l), d1 = ds[0], d4 = ds[3];
  fill(w, l, d1, 1, 8); fill(w, l, ds[1], 11, 8); fill(w, l, ds[2], 21, 8); fill(w, l, d4, 31, 6);
  const nPlayers = w.s.players.length, reine = w.s.players.find((p) => p.id === 'p1'), keep = JSON.stringify(reine);
  assert(E.guestOptions(w.s, d4.id).find((o) => o.id === 'p1' && o.available && o.home === 'Division 1'));
  w.good('addLeagueGuest', { divisionId: d4.id, playerId: 'p1' }); w.good('addLeagueGuest', { divisionId: d4.id, playerId: 'p2' });
  open(w, l, 1); play(w, d1, 1); play(w, d4, 1, ['p1'], ['p2']);
  const day = wk(w, d4, 1);
  // 6. results are recorded under the one and only profile
  assert(E.leagueMatchesOfWeek(w.s, day.id).some((m) => m.homePlayerIds.concat(m.awayPlayerIds).includes('p1')));
  const gh = E.guestHistory(w.s, 'p1', l.id); assert.strictEqual(gh.length, 1); assert(gh[0].played > 0 && gh[0].wins === gh[0].played); assert.strictEqual(gh[0].homeDivision, 'Division 1');
  assert.deepStrictEqual(gh[0].days.map((x) => x.weekNo), [1]);
  const info = E.leaguePlayerInfo(w.s, 'p1', l.id);
  assert.strictEqual(info.currentDivision, 'Division 1'); assert.strictEqual(info.stats.played, E.leagueStatsFor(w.s, 'p1', { weekId: wk(w, d1, 1).id }).played, 'official numbers leave the guest matches out');
  assert.strictEqual(E.leagueStatsFor(w.s, 'p1', { leagueId: l.id }).played, info.stats.played + gh[0].played, 'the career counts both');
  // 7. no official points in the guest division, home ranking untouched
  const gr = w.s.leagueRankings.filter((r) => r.weekId === day.id && r.playerId === 'p1'); assert.deepStrictEqual(gr.map((r) => [r.kind, r.awardPoints, r.totalAward || 0]), [['GUEST', 0, 0]]);
  const grid = E.leagueRankingGrid(w.s, { leagueId: l.id, scope: 'OVERALL' }), rows = grid.rows.filter((r) => r.playerId === 'p1');
  assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].total, E.divisionRanking(w.s, d1.id, 1).find((r) => r.playerId === 'p1').awardPoints);
  // 8. the best player of the day is still listed under all six permanent players, guests ordered by their result
  const perm = E.divisionRanking(w.s, d4.id, 1), guests = E.guestRanking(w.s, day.id);
  assert.strictEqual(perm.length, 6); assert(perm.every((r) => r.kind !== 'GUEST')); assert.deepStrictEqual(guests.map((r) => [r.playerId, r.weekPosition]), [['p1', 7], ['p2', 8]]);
  assert.deepStrictEqual(perm.map((r) => r.awardPoints), [8, 7, 6, 5, 4, 3].map((x) => x + E.leaguePointsRange(w.s, l, d4).top - 8), 'the permanent players take the places from the top');
  const dg = E.leagueRankingGrid(w.s, { leagueId: l.id, scope: 'DIVISION', divisionId: d4.id }); assert.deepStrictEqual(dg.guests.map((g) => [g.rank, g.name, g.home]), [[7, 'Reine Z', 'Division 1'], [8, 'P002 Z', 'Division 1']]); assert(!dg.rows.some((r) => r.playerId === 'p1'));
  // 17. one player, one profile
  assert.strictEqual(w.s.players.length, nPlayers); assert.strictEqual(JSON.stringify(reine), keep);
  assert.strictEqual(w.s.leagueMembers.filter((m) => m.playerId === 'p1').length, 1);
  assert(!E.leagueCyclePreview(w.s, l.id, 2).promoted.some((x) => x.id === 'p1' && x.from === 'Division 4'));
});

test('one round robin gives the permanent players the same points whether the extra player is a guest or not in the table', () => {
  const a = cycle(6, 2, 2), rows = E.divisionRanking(a.w.s, a.b.id, 1);
  assert.deepStrictEqual(rows.map((r) => r.weekPosition), [1, 2, 3, 4, 5, 6]);
  assert(rows.every((r) => r.points === r.wins * 3 + r.ties), 'normal match points against guests');
});

test('9. to 12. permanent relegations = relegation places minus guests, never below 0', () => {
  [[6, 2, 0], [7, 1, 1], [5, 3, 0], [8, 0, 2]].forEach(([n, g, want]) => {
    const { w, l, b } = cycle(n, g, 2), pv = E.leagueCyclePreview(w.s, l.id, 2);
    assert.strictEqual(pv.toWaiting.length, want, n + ' permanents + ' + g + ' guests'); assert.strictEqual(pv.guests.length, g);
    const last = E.divisionRanking(w.s, b.id, 1).slice(-want || 99).map((r) => r.playerId);
    if (want) assert.deepStrictEqual(pv.toWaiting.map((x) => x.id).sort(), last.sort(), 'the lowest permanent players go');
    const r = open(w, l, 2); assert.strictEqual(r.movement.out, want); assert.strictEqual(E.membersOfDivision(w.s, b.id).length, n - want, 'no guest became permanent, no place was filled silently');
    assert.strictEqual(E.guestsOfWeek(w.s, wk(w, b, 2).id).length, 0, 'the guest place ends with the day'); assert(E.divisionsOfLeague(w.s, l.id)[0] && members(w, divs(w, l)[0]).includes('p1'), 'the guest is still in the home division');
  });
});

test('guests in the middle division: normal promotion from below continues, nobody is over the number of places', () => {
  const w = world(), l = league(w, { divisions: 3 }), [a, b, c] = divs(w, l);
  w.good('setLeagueMovement', { leagueId: l.id, divisions: [{ divisionId: a.id, promote: 0, demote: 2 }, { divisionId: b.id, promote: 2, demote: 2 }, { divisionId: c.id, promote: 2, demote: 0 }] });
  fill(w, l, a, 1, 8); fill(w, l, b, 11, 7); fill(w, l, c, 21, 8); w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p1' });
  open(w, l, 1); [a, b, c].forEach((d) => play(w, d, 1));
  const pv = E.leagueCyclePreview(w.s, l.id, 2);
  assert.strictEqual(pv.relegated.filter((x) => x.from === 'Division 2').length, 1, '2 places, 1 guest'); assert.strictEqual(pv.promoted.filter((x) => x.to === 'Division 2').length, 2, 'the promotion setting is unchanged');
  open(w, l, 2); assert.deepStrictEqual([a, b, c].map((d) => E.membersOfDivision(w.s, d.id).length), [8, 8, 7]);
});

test('13. a waiting-list player is added permanently; a guest only by an explicit action', () => {
  const { w, l, a, b } = cycle(6, 2, 2);
  open(w, l, 2);
  E.membersOfDivision(w.s, b.id).slice(0, 1).forEach((m) => w.good('removeLeagueMember', { memberId: m.id }));
  const wait = E.waitingOf(w.s, l.id)[0]; assert(wait);
  w.bad('addLeagueGuest', { divisionId: b.id, playerId: wait.playerId }, /waiting list/);
  w.good('fillDivisionVacancy', { divisionId: b.id, playerId: wait.playerId });
  assert(members(w, b).includes(wait.playerId)); assert.strictEqual(E.waitingOf(w.s, l.id).length, 0);
  w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p3' }); assert(!members(w, b).includes('p3'));
  w.good('fillDivisionVacancy', { divisionId: b.id, playerId: 'p3' });
  assert(members(w, b).includes('p3') && !members(w, a).includes('p3')); assert.strictEqual(E.guestsOfWeek(w.s, wk(w, b, 2).id).length, 0);
  assert.strictEqual(E.entriesOfWeek(w.s, wk(w, b, 2).id).filter((e) => e.playerId === 'p3').length, 1);
});

test('14. without guests and own formats every ranking number is what the version before made', () => {
  // the numbers of tests/league.test.js and tests/snapshot.test.js cover this; here: the points table and the movement of the three-division league
  const w = world(); w.good('setupLeagues', { startDate: '2030-01-07', weeks: 9, totalGames: 5 });
  const top = (code) => { const l = w.s.leagues.find((x) => x.code === code); return divs(w, l).map((d) => { const r = E.leaguePointsRange(w.s, l, d); return r.top + '-' + r.bottom; }); };
  assert.deepStrictEqual([top('A'), top('B'), top('LADIES')], [['48-41', '40-33', '32-25'], ['24-17', '16-9', '8-1'], ['24-17', '16-9', '8-1']]);
  const A = w.s.leagues.find((x) => x.code === 'A'); assert.deepStrictEqual(divs(w, A).map((d) => [d.name, d.promote, d.demote]), [['Div 1', 0, 2], ['Div 2', 2, 3], ['Div 3', 3, 4]]);
});

test('15. history: a state saved by the version before loads unchanged; a league with results is not deleted by accident', () => {
  const { w, l, b } = cycle(8, 0, 2), old = JSON.parse(JSON.stringify(w.s));
  delete old.leagueGuests; delete old.leagueAudit; old.leagueDivisions.forEach((d) => { delete d.scoringSystem; delete d.scoringTarget; }); old.leagueWeeks.forEach((x) => { delete x.scoringSystem; delete x.pointsTop; }); old.leagues.forEach((x) => { delete x.maxGuestAppearances; delete x.maxGuestsPerDivision; });
  const n = E.normalise(JSON.parse(JSON.stringify(old))); assert.deepStrictEqual([n.leagueRankings, n.leagueMatches], [old.leagueRankings, old.leagueMatches]);
  assert.strictEqual(E.runAction(n, ORG, 'rebuildLeagueRankings', { leagueId: l.id }).ok, true);
  const strip = (x) => x.map((r) => [r.weekId, r.playerId, r.weekPosition, r.awardPoints, r.totalAward, r.points].join()).sort(); assert.deepStrictEqual(strip(n.leagueRankings), strip(old.leagueRankings));
  w.bad('deleteLeague', { id: l.id }, /only an admin/); w.bad('deleteLeague', { id: l.id }, /exact name/, ADMIN);
  w.good('deleteLeague', { id: l.id, confirmName: 'winter league' }, ADMIN); assert.strictEqual(w.s.leagues.length, 0); assert.strictEqual(E.leagueAuditOf(w.s, l.id)[0].action, 'LEAGUE_DELETED');
});

test('16. league actions leave tournaments alone', () => {
  const w = world(); w.good('createTournament', { name: 'Cup', level: 'C', location: 'JVT', date: '2030-02-01', category: 'LADIES', capacity: 4, fees: 0, type: 'GROUP_STAGE' });
  const T = JSON.stringify([w.s.tournaments, w.s.teams, w.s.matches, w.s.groups]);
  const l = league(w, { divisions: 2 }), [a, b] = divs(w, l); fill(w, l, a, 1, 8); fill(w, l, b, 11, 6); w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }); open(w, l, 1); play(w, a, 1); play(w, b, 1); open(w, l, 2);
  assert.strictEqual(JSON.stringify([w.s.tournaments, w.s.teams, w.s.matches, w.s.groups]), T);
});

test('18. nothing moves before the review is confirmed; an old review is refused', () => {
  const { w, l, a, b } = cycle(7, 1, 2), before = JSON.stringify(w.s.leagueMembers);
  const r = w.bad('openLeagueWeek', { leagueId: l.id, weekNo: 2 }, /Review the promotion/); assert(r.needsReview);
  w.bad('openLeagueWeek', { leagueId: l.id, weekNo: 2, planKey: '2-old' }, /changed since/);
  assert.strictEqual(JSON.stringify(w.s.leagueMembers), before); assert.strictEqual(wk(w, b, 2).status, 'SCHEDULED');
  const pv = E.leagueCyclePreview(w.s, l.id, 2);
  assert.strictEqual(JSON.stringify(w.s.leagueMembers), before, 'the preview changes nothing');
  assert.deepStrictEqual(pv.guests.map((g) => [g.name, g.from, g.home]), [['Reine Z', 'Division 2', 'Division 1']]); assert.deepStrictEqual(pv.vacancies.map((v) => [v.name, v.free]), [['Division 2', 2]]);
  assert.strictEqual(E.leagueOverview(w.s, l.id).reviewWeek, 2);
  w.bad('openLeagueWeek', { leagueId: l.id, weekNo: 2, planKey: pv.key }, /Only organizers/, { userId: 'p1', role: 'player' });
  w.good('openLeagueWeek', { leagueId: l.id, weekNo: 2, planKey: pv.key }); assert.strictEqual(E.waitingOf(w.s, l.id).length, 1);
  assert.strictEqual(E.leagueOverview(w.s, l.id).reviewWeek, 0); assert(a);
});

test('19. no double booking: same time, twice the same day, own division, limits', () => {
  const w = world(), l = league(w, { divisions: 3 }), [a, b, c] = divs(w, l); fill(w, l, a, 1, 8); fill(w, l, b, 11, 4); fill(w, l, c, 21, 5);
  w.bad('addLeagueGuest', { divisionId: a.id, playerId: 'p11' }, /full/); w.bad('addLeagueGuest', { divisionId: b.id, playerId: 'p11' }, /permanent player of Division 2/); w.bad('addLeagueGuest', { divisionId: b.id, playerId: 'p50' }, /no permanent division/);
  w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }); w.bad('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }, /already a guest/);
  w.good('addLeagueGuest', { divisionId: c.id, playerId: 'p1' });                                                                // two divisions at different times are fine
  assert.strictEqual(E.guestHistory(w.s, 'p1').length, 2);
  w.bad('updateLeagueDivision', { id: c.id, startTime: b.startTime, endTime: b.endTime }, /guest/);                              // moving a time may not create a clash
  w.good('updateLeagueDivision', { id: a.id, startTime: '20:00', endTime: '21:00' }); w.bad('updateLeagueDivision', { id: a.id, startTime: b.startTime, endTime: b.endTime }, /guest/);
  w.bad('addLeagueMember', { leagueId: l.id, divisionId: c.id, playerId: 'p1' }, /already in a division/);                       // one permanent division
  const l2 = league(w, { name: 'Same evening', startTime: b.startTime, endTime: b.endTime }), x = divs(w, l2)[0]; fill(w, l2, x, 31, 4);
  w.bad('addLeagueGuest', { divisionId: b.id, playerId: 'p31' }, /plays Division 1 at that time/);
  w.good('updateLeague', { id: l.id, maxGuestsPerDivision: 1, maxGuestAppearances: 1 }); w.bad('addLeagueGuest', { divisionId: b.id, playerId: 'p2' }, /allows 1 per division/);
  w.good('removeLeagueGuest', { guestId: E.guestsOfWeek(w.s, wk(w, b, 1).id)[0].id }); w.bad('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }, /already a guest 1 time/); w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p2' });
  w.bad('addLeagueGuest', { divisionId: b.id, playerId: 'p3' }, /Only organizers/, { userId: 'p3', role: 'player' });
  w.good('updateLeague', { id: l.id, maxGuestsPerDivision: 0, maxGuestAppearances: 0 }); w.bad('updateLeague', { id: l.id, maxGuestsPerDivision: -1 }, /whole numbers/);
  w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p3' }); w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p4' }); w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p5' });
  w.bad('addLeagueMember', { leagueId: l.id, divisionId: b.id, playerId: 'p40' }, /Guests fill the free places/);
  open(w, l, 1); play(w, b, 1); w.bad('removeLeagueGuest', { weekId: wk(w, b, 1).id, playerId: 'p2' }, /already exist/); w.bad('addLeagueGuest', { divisionId: b.id, weekId: wk(w, b, 1).id, playerId: 'p6' }, /already exist/);
});

test('a guest who leaves the league, or no longer fits when the day opens, is dropped and reported', () => {
  const { w, l, a, b } = cycle(6, 0, 2);
  w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }); w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p2' });
  w.good('removeLeagueMember', { memberId: w.s.leagueMembers.find((m) => m.playerId === 'p1').id }); assert.strictEqual(E.guestsOfWeek(w.s, wk(w, b, 2).id).length, 1);
  w.s.players.find((p) => p.id === 'p2').blocked = true;
  const r = open(w, l, 2); assert.deepStrictEqual(r.guestsRemoved.map((g) => g.playerId), ['p2']); assert(a);
});

test('a guest who cannot play gets a replacement; the guest place still counts, the replacement earns nothing', () => {
  const w = world(), l = league(w, { divisions: 2 }), [a, b] = divs(w, l); fill(w, l, a, 1, 8); fill(w, l, b, 11, 7);
  w.good('setLeagueMovement', { leagueId: l.id, divisions: [{ divisionId: a.id, promote: 0, demote: 0 }, { divisionId: b.id, promote: 0, demote: 2 }] });
  w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }); open(w, l, 1);
  const e = E.entriesOfWeek(w.s, wk(w, b, 1).id).find((x) => x.playerId === 'p1'); w.good('setLeagueAttendance', { entryId: e.id, confirmed: 'NO', replacementId: 'p2' });
  play(w, a, 1); play(w, b, 1);
  assert.strictEqual(E.divisionRanking(w.s, b.id, 1).length, 7); assert(!w.s.leagueRankings.some((r) => r.weekId === wk(w, b, 1).id && r.playerId === 'p1')); assert.strictEqual(E.leagueCyclePreview(w.s, l.id, 2).toWaiting.length, 1);
});

test('dashboard numbers and health follow the lists', () => {
  const w = world(), l = league(w, { divisions: 2, divisionConfigs: [{}, { scoringSystem: 'POINTS', scoringTarget: 16 }] }), [a, b] = divs(w, l); fill(w, l, a, 1, 8); fill(w, l, b, 11, 6);
  w.good('setLeagueMovement', { leagueId: l.id, divisions: [{ divisionId: a.id, promote: 0, demote: 0 }, { divisionId: b.id, promote: 0, demote: 2 }] });
  const x = () => E.leagueOverview(w.s, l.id).divisions[1], keys = () => x().flags.map((f) => f.key).join();
  assert.deepStrictEqual([x().permanent, x().guests, x().total, x().available, x().relegations, x().format.label, keys()], [6, 0, 6, 2, 2, '16 points', 'MISSING,GUESTS']);
  w.good('addLeagueWaiting', { leagueId: l.id, playerId: 'p8' }); assert.strictEqual(keys(), 'MISSING,WAITING');
  w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }); w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p2' });
  assert.deepStrictEqual([x().guests, x().total, x().available, x().relegations, keys()], [2, 8, 0, 0, 'FULL']);
  open(w, l, 1); E.entriesOfWeek(w.s, wk(w, b, 1).id).forEach((e) => w.good('setLeagueAttendance', { entryId: e.id, confirmed: 'YES' })); assert.strictEqual(keys(), 'FULL,READY');
});

test('26dj: a guest counts in the division total: 7 permanent + 1 guest = 8 of 8, until the league day is over', () => {
  const w = world(), l = league(w, { divisions: 2 }), [a, b] = divs(w, l); fill(w, l, a, 1, 8); fill(w, l, b, 11, 7);
  const hc = () => { const h = E.divisionHeadcount(w.s, b.id); return [h.permanent, h.guests, h.weekNo, h.total, h.size]; }, ov = () => { const d = E.leagueOverview(w.s, l.id).divisions[1]; return [d.total, d.available, d.flags[0].key]; };
  assert.deepStrictEqual(hc(), [7, 0, 0, 7, 8]);
  const g = w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }); assert.deepStrictEqual(hc(), [7, 1, 1, 8, 8]); assert.deepStrictEqual(ov(), [8, 0, 'FULL']);
  assert.deepStrictEqual(E.divisionHeadcount(w.s, a.id).total, 8, 'the guest still counts at home');
  w.good('removeLeagueGuest', { guestId: w.s.leagueGuests[0].id }); assert.deepStrictEqual(hc(), [7, 0, 0, 7, 8]); w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p2' });
  open(w, l, 1); assert.strictEqual(hc()[3], 8); E.entriesOfWeek(w.s, wk(w, b, 1).id).forEach((e) => w.good('setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  w.good('generateLeagueMatches', { weekId: wk(w, b, 1).id }); assert.deepStrictEqual(hc(), [7, 1, 1, 8, 8], 'while the day is being played');
  E.leagueMatchesOfWeek(w.s, wk(w, b, 1).id).forEach((m) => w.good('saveLeagueMatch', { matchId: m.id, home: 3 })); play(w, a, 1);
  assert.deepStrictEqual(hc(), [7, 0, 0, 7, 8], 'the day is over: the place is free again');
  w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p3' }); assert.deepStrictEqual(hc(), [7, 1, 2, 8, 8]); assert.deepStrictEqual(ov(), [8, 0, 'FULL'], 'the overview counts a guest chosen for the next day'); void g;
});

test('audit history: who, when and what; never shown to players', () => {
  const { w, l, b } = cycle(7, 1, 2); open(w, l, 2); w.good('updateLeagueDivision', { id: b.id, scoringSystem: 'POINTS', scoringTarget: 21 });
  const log = E.leagueAuditOf(w.s, l.id), has = (k) => log.find((x) => x.action === k);
  ['LEAGUE_CREATED', 'PLAYER_ADDED', 'GUEST_ADDED', 'GUEST_EXPIRED', 'RELEGATED_WAITING', 'MOVEMENT_CHANGED', 'DIVISION_CHANGED'].forEach((k) => { assert(has(k), k); assert.strictEqual(has(k).byId, 'org1'); assert(E.LEAGUE_AUDIT_LABEL[k], k); });
  assert.match(has('DIVISION_CHANGED').detail, /Race to 5 games to 21 points/); assert.match(log[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);
  assert(!JSON.stringify(log).includes('Reine'), 'ids only'); assert.strictEqual(new Set(log.map((x) => x.id)).size, log.length);
  assert.deepStrictEqual(E.leagueStateFor(w.s, 'p1', 'player').leagueAudit, []); assert(E.leagueStateFor(w.s, 'org1', 'organizer').leagueAudit.length);
});

test('what players receive: guests of divisions they can see, without who assigned them; a guest from another league sees the day and the answer buttons', () => {
  const w = world(), l = league(w, { startTime: '08:00', endTime: '10:00' }), l2 = league(w, { name: 'League B', startTime: '18:00', endTime: '20:00' }), a = divs(w, l)[0], b = divs(w, l2)[0];
  fill(w, l, a, 1, 8); fill(w, l2, b, 11, 7); const r = w.good('addLeagueGuest', { divisionId: b.id, playerId: 'p1' }); assert.strictEqual(r.homeDivision, 'Winter League · Division 1');
  open(w, l2, 1);
  const seen = E.leagueStateFor(w.s, 'p11', 'player').leagueGuests; assert.deepStrictEqual(seen.map((g) => [g.playerId, g.createdBy, g.homeName]), [['p1', '', 'Winter League · Division 1']]);
  assert.strictEqual(E.leagueStateFor(w.s, 'p2', 'player').leagueGuests.length, 0); assert.strictEqual(E.leagueStateFor(w.s, 'p60', 'player').leagueGuests.length, 0);
  // the browser of the player only has this stripped state
  const v = Object.assign({}, w.s, E.leagueStateFor(w.s, 'p1', 'player')), dash = E.leagueDashboard(v, 'p1', { leagueId: l2.id });
  assert.deepStrictEqual(dash.guestDays.map((g) => [g.divisionName, g.status, g.home]), [['Division 1', 'OPEN', 'Winter League · Division 1']]);
  w.good('setLeagueAttendance', { entryId: dash.guestDays[0].entryId, confirmed: 'YES' }, { userId: 'p1', role: 'player' });
  assert.strictEqual(E.leaguePlayerInfo(v, 'p1', l2.id).role, 'GUEST'); assert.strictEqual(E.leaguePlayerInfo(v, 'p1', l.id).role, 'MEMBER');
  play(w, b, 1); const v2 = Object.assign({}, w.s, E.leagueStateFor(w.s, 'p11', 'player')); assert.strictEqual(E.leagueDashboard(v2, 'p11', { leagueId: l2.id }).week.ranking.slice(-1)[0].guest, true);
});

test('promotion and relegation history of a player', () => {
  const w = world(), l = league(w, { divisions: 2 }), [a, b] = divs(w, l); fill(w, l, a, 1, 8); fill(w, l, b, 11, 8); open(w, l, 1); play(w, a, 1); play(w, b, 1); const down = E.leagueCyclePreview(w.s, l.id, 2).relegated[0].id; open(w, l, 2);
  assert.deepStrictEqual(E.leaguePlayerInfo(w.s, down, l.id).moves, [{ afterWeek: 1, up: false, from: 'Division 1', to: 'Division 2' }]);
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
