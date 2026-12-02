// Run with: node tests/v26g.test.js   (Update 26g: JVT residency, organizer-only Create Match, Americano draw methods, re-pairing, bracket reassignment)
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const demo = () => E.buildDemoState({ visitors: true });
const day = (n) => E.addDays(E.todayIso(), n);
const ORG = (s) => ({ userId: 'u2', role: 'organizer' });
const PL = (id) => ({ userId: id, role: 'player' });
const firstRound = (s, tid, kind) => { const d = E.drawOfKind(s, tid, kind), st = d.size === 8 ? 'QUARTER' : d.size === 4 ? 'SEMI' : 'FINAL'; return E.matchesOfStage(s, tid, st, kind).slice().sort((a, b) => a.slot - b.slot); };
const mkMatchArgs = (s, extra) => Object.assign({ date: day(1), time: '20:00', courtId: s.courts[0].id, side: 'A' }, extra);

// ---------------------------------------------------------------------------------------------------- data model
test('residency and the create-match setting: older data counts as resident, stored flags are read as booleans', () => {
  const s = E.emptyState();
  s.players.push({ id: 'a', firstName: 'A', lastName: 'A' }, { id: 'b', firstName: 'B', lastName: 'B', is_jvt_resident: 'FALSE', allow_players_create_match: 'true' }, { id: 'c', firstName: 'C', lastName: 'C', is_jvt_resident: 'TRUE' }, { id: 'd', firstName: 'D', lastName: 'D', is_jvt_resident: '' });
  E.normalise(s);
  assert.deepStrictEqual(s.players.map(p => p.is_jvt_resident), [true, false, true, true]);
  assert.deepStrictEqual(s.players.map(p => p.allow_players_create_match), [false, true, false, false]);
  assert.strictEqual(E.NEW_PLAYER_RESIDENT, true);      // v26i: new accounts start as JVT residents
});

// ---------------------------------------------------------------------------------------------------- access control
test('access: organizer, JVT resident, non-JVT player, and the Ladies Beginners League exception', () => {
  const s = demo();
  const org = E.accessFor(s, 'u2'), res = E.accessFor(s, 'u1'), ben = E.accessFor(s, 'u19'), hana = E.accessFor(s, 'u20');
  assert.strictEqual(org.nav.createMatch, true); assert.strictEqual(org.nav.showMatches, true);
  assert.strictEqual(res.nav.createMatch, false); assert.strictEqual(res.nav.showMatches, false);    // players never see them
  assert(res.nav.profile && res.nav.alerts && res.nav.players && res.nav.leagues && res.nav.tournaments);
  // a non-JVT player: Dashboard, History, Tournaments, My games, Settings only
  assert.deepStrictEqual(Object.keys(ben.nav).filter(k => ben.nav[k]).sort(), ['dashboard', 'games', 'history', 'settings', 'tournaments']);
  assert.strictEqual(ben.canEnroll, false); assert.strictEqual(ben.canViewLeague, false);
  // a lady in the Ladies Beginners League keeps the League pages
  assert.strictEqual(hana.nonJvt, true); assert.strictEqual(hana.canViewLeague, true); assert.strictEqual(hana.nav.leagues, true); assert.strictEqual(hana.nav.profile, false);
  assert(E.routeAllowed(hana, 'league', ['league']));
  assert(!E.routeAllowed(ben, 'league', ['league']));
  ['home', 'tournaments', 't', 'history', 'games', 'settings', 'themes'].forEach(n => assert(E.routeAllowed(ben, n, [n]), n));
  ['enroll', 'match', 'matches', 'profile', 'alerts', 'players', 'league'].forEach(n => assert(!E.routeAllowed(ben, n, [n, 'x']), n));
  // players cannot open the Create Match / Show Matches pages either; a shared match link still opens for a resident
  assert(!E.routeAllowed(res, 'matches', ['matches'])); assert(!E.routeAllowed(res, 'match', ['match', 'new'])); assert(E.routeAllowed(res, 'match', ['match', 'pm_1']));
  assert(E.routeAllowed(org, 'matches', ['matches'])); assert(E.routeAllowed(org, 'match', ['match', 'new']));
});
test('a non-JVT lady who is NOT in the Ladies Beginners League has no League pages', () => {
  const s = demo(); const p = s.players.find(x => x.id === 'u20'); p.is_jvt_resident = false;
  const lg = s.leagues.find(l => l.code === 'LADIES'); s.leagueMembers = s.leagueMembers.filter(m => !(m.leagueId === lg.id && m.playerId === 'u20'));
  assert.strictEqual(E.accessFor(s, 'u20').canViewLeague, false);
  assert.strictEqual(E.leagueOpenForPlayer(s, 'u20'), false);
});
test('only an organizer sets is_jvt_resident (setResidency and editUser); the player is told', () => {
  const s = demo();
  assert(!E.runAction(s, PL('u1'), 'setResidency', { playerId: 'u1', value: false }).ok, 'a player cannot');
  assert(!E.runAction(s, PL('u19'), 'setResidency', { playerId: 'u19', value: true }).ok, 'a non-JVT player cannot make himself a resident');
  assert(E.runAction(s, ORG(s), 'setResidency', { playerId: 'u19', value: true }).ok);
  assert.strictEqual(E.playerById(s, 'u19').is_jvt_resident, true);
  assert(E.alertsFor(s, 'u19').some(a => /Welcome, JVT resident/.test(a.title)));
  assert(E.accessFor(s, 'u19').nav.profile);
  const u = E.playerById(s, 'u3');
  const r = E.runAction(s, ORG(s), 'editUser', { userId: 'u3', firstName: u.firstName, lastName: u.lastName, phone: u.phone, gender: u.gender, level: u.level, preferredSide: u.preferredSide, address: u.address, is_jvt_resident: false });
  assert(r.ok, r.error); assert.strictEqual(E.playerById(s, 'u3').is_jvt_resident, false);
  assert(E.alertsFor(s, 'u3').some(a => /access was updated/.test(a.title)));
  assert.match(E.runAction(s, ORG(s), 'setResidency', { playerId: 'u3' }).error, /Choose/);
});

// ---------------------------------------------------------------------------------------------------- tournaments
test('non-JVT players can see tournaments but cannot enroll; the organizer enrolls them by hand', () => {
  const s = demo(), tid = 't_open';
  assert(E.browsableTournaments(s).some(t => t.id === tid), 'visible');
  assert.strictEqual(E.runAction(s, PL('u19'), 'enroll', { tid }).error, E.NON_JVT_ENROLL_MSG);
  assert.strictEqual(E.isEnrolled(s, tid, 'u19'), false);
  assert(E.runAction(s, ORG(s), 'addPlayerEntry', { tid, playerId: 'u19' }).ok, 'the organizer can');
  assert.strictEqual(E.isEnrolled(s, tid, 'u19'), true);
  // once enrolled it is one of his tournaments
  assert(E.activeEnrolledTournaments(s, 'u19').some(t => t.id === tid));
  assert(E.routeAllowed(E.accessFor(s, 'u19'), 't', ['t', tid]));
});
test('a resident cannot pick a non-JVT partner; partner lists and search leave non-JVT players out for players, not for organizers', () => {
  const s = demo(), tid = 't_ocup';          // fixed pairs, JVT Open Cup
  const lists = (uid) => E.partnerOptions(s, tid, uid).map(p => p.id);
  assert(!lists('u12').includes('u19')); assert(lists('u2').includes('u19'));
  assert(E.searchPlayers(s, 'u12', 'carter', tid).players.length === 0);
  assert(E.searchPlayers(s, 'u2', 'carter', tid).players.some(p => p.id === 'u19'));
  const r = E.runAction(s, PL('u12'), 'enroll', { tid, partnerId: 'u19' });
  assert(!r.ok); assert(/not a JVT resident/.test(r.error), r.error);
  assert(E.runAction(s, PL('u12'), 'enroll', { tid, partnerId: 'u16' }).ok);
});

// ---------------------------------------------------------------------------------------------------- Create Match
test('players cannot create matches while the switch is off; organizers can add anyone, and a non-JVT name is labelled "Non JVT"', () => {
  const s = demo();
  assert.strictEqual(E.runAction(s, PL('u1'), 'createPlayerMatch', mkMatchArgs(s)).error, E.PLAYERS_CANNOT_CREATE_MSG);
  assert.strictEqual(E.runAction(s, PL('u19'), 'createPlayerMatch', mkMatchArgs(s)).error, E.NON_JVT_CREATE_MSG);
  const r = E.runAction(s, ORG(s), 'createPlayerMatch', mkMatchArgs(s, { teamA: ['u3'], teamB: ['u19', 'u4'] }));
  assert(r.ok, r.error);
  const v = E.matchView(s, r.match, ORG(s));
  const all = v.teamA.concat(v.teamB).filter(Boolean);
  assert.strictEqual(all.find(p => p.id === 'u19').nonJvtLabel, 'Non JVT'); assert.strictEqual(all.find(p => p.id === 'u19').nonJvt, true);
  assert.strictEqual(all.find(p => p.id === 'u3').nonJvt, false); assert.strictEqual(all.find(p => p.id === 'u2').nonJvt, false);
  // the player pop-up also says who is non-JVT
  const hit = E.searchMatchPlayers(s, 'u2', 'carter', r.match.id).players;
  assert.strictEqual(hit.length, 0, 'already in the match');
  assert.strictEqual(E.searchMatchPlayers(s, 'u2', 'hana', r.match.id).players[0].nonJvtLabel, 'Non JVT');
  // a non-JVT player cannot take a place himself; a resident can, through the shared link
  const m2 = E.runAction(s, ORG(s), 'createPlayerMatch', mkMatchArgs(s, { time: '21:30' })).match;
  assert.strictEqual(E.runAction(s, PL('u20'), 'joinPlayerMatch', { id: m2.id }).error, E.NON_JVT_JOIN_MSG);
  assert.strictEqual(E.matchView(s, m2, PL('u20')).canJoin, false);
  assert.strictEqual(E.matchView(s, m2, PL('u1')).canJoin, true);
  assert(E.runAction(s, PL('u1'), 'joinPlayerMatch', { id: m2.id }).ok);
  // the organizer can place a non-JVT player by hand
  assert(E.runAction(s, ORG(s), 'assignMatchPlayer', { id: m2.id, playerId: 'u20', side: 'B' }).ok);
});

// ---------------------------------------------------------------------------------------------------- Americano draws
function americano(n, groups, size, method) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', role: 'player', preferredSide: i % 2 ? 'LEFT' : 'RIGHT' });
  s.players.push({ id: 'org', username: 'org', firstName: 'Org', lastName: 'A', role: 'organizer' });
  E.normalise(s);
  const r = E.createTournament(s, { type: 'AMERICANO', name: 'Am', level: 'C', date: '2026-11-01', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16, drawOption: 'BOTH', drawMethod: method });
  assert(r.ok, r.error);
  const tid = r.tournament.id;
  for (let i = 1; i <= n; i++) assert(E.enroll(s, tid, 'p' + i).ok);
  assert(E.createAmericanoGroups(s, tid, { count: groups, size, auto: false }).ok);
  const gs = E.groupsOf(s, tid);
  for (let i = 1; i <= n; i++) assert(E.assignPlayerToGroup(s, tid, 'p' + i, gs[Math.floor((i - 1) / size)].id).ok);
  assert(E.generateMatches(s, tid).ok);
  E.matchesOf(s, tid).forEach((m, i) => { const h = 4 + ((i * 5 + 3) % 9); assert(E.recordResult(s, m.id, h, 16 - h).ok); });
  return { s, tid };
}
const rows = (s, tid) => E.rankedPlayersByGroup(s, tid);
test('the draw methods are known, labelled, and Group-Based stays the default', () => {
  assert.deepStrictEqual(E.DRAW_METHODS, ['GROUP', 'OVERALL', 'TOP2']);
  E.DRAW_METHODS.forEach(k => assert(E.DRAW_METHOD_LABEL[k] && E.DRAW_METHOD_HELP[k]));
  const { s, tid } = americano(8, 2, 4);
  assert.strictEqual(E.tournamentById(s, tid).drawMethod, 'GROUP'); assert.strictEqual(E.drawPlan(s, tid).method, 'GROUP');
  assert.match(E.createTournament(s, { type: 'AMERICANO', name: 'X', level: 'C', date: '2026-11-01', location: 'L', capacity: 8, scoringMode: 'POINTS', scoringTarget: 16, drawMethod: 'NOPE' }).error, /split/);
});
test('Group-Based Method: the top 50% of EACH group go to the Main Draw, the rest to the Plate Draw', () => {
  const { s, tid } = americano(16, 4, 4, 'GROUP');
  const plan = E.drawPlan(s, tid);
  assert.strictEqual(plan.zones.MAIN.length, 8); assert.strictEqual(plan.zones.PLATE.length, 8);
  rows(s, tid).forEach(g => { g.slice(0, 2).forEach(r => assert(plan.zones.MAIN.includes(r.playerId))); g.slice(2).forEach(r => assert(plan.zones.PLATE.includes(r.playerId))); });
});
test('Overall Points Method: everyone ranked together by total points, top 50% Main, bottom 50% Plate; shown best to worst', () => {
  const { s, tid } = americano(16, 4, 4, 'OVERALL');
  const all = [].concat(...rows(s, tid)).sort((a, b) => b.points - a.points || b.diff - a.diff || b.scored - a.scored || a.rankKey - b.rankKey);
  const plan = E.drawPlan(s, tid);
  assert.strictEqual(plan.method, 'OVERALL');
  assert.deepStrictEqual(plan.zones.MAIN, all.slice(0, 8).map(r => r.playerId));
  assert.deepStrictEqual(plan.zones.PLATE, all.slice(8).map(r => r.playerId));
  // order top to bottom with a ranking number
  const main = plan.entries.filter(e => e.zone === 'MAIN'); assert.deepStrictEqual(main.map(e => e.overallRank), main.map((e, i) => i + 1));
  const plate = plan.entries.filter(e => e.zone === 'PLATE'); assert.deepStrictEqual(plate.map(e => e.overallRank), plate.map((e, i) => 9 + i));
  assert(main.every((e, i) => i === 0 || main[i - 1].points >= e.points));
  // it differs from the group-based split for this data
  const g = americano(16, 4, 4, 'GROUP'); assert.notDeepStrictEqual(g.s && E.drawPlan(g.s, g.tid).zones.MAIN.slice().sort(), plan.zones.MAIN.slice().sort());
});
test('the method can be chosen when the teams are made, and cannot change once the bracket exists or knockout matches were played', () => {
  const { s, tid } = americano(16, 4, 4, 'GROUP');
  assert.match(E.prepareDraftTeams(s, { tid, kind: 'BOTH', method: 'NOPE' }).error, /50% Split/);
  assert(E.runAction(s, { userId: 'org', role: 'organizer' }, 'prepareDraftTeams', { tid, kind: 'BOTH', method: 'OVERALL' }).ok);
  assert.strictEqual(E.tournamentById(s, tid).drawMethod, 'OVERALL');
  const plan = E.drawPlan(s, tid); assert.strictEqual(plan.method, 'OVERALL');
  assert(E.generateDraw(s, tid, { kind: 'BOTH' }).ok);
  assert.match(E.prepareDraftTeams(s, { tid, kind: 'BOTH', method: 'GROUP' }).error, /cannot change once a bracket exists/);
  assert.match(E.setDrawMethod(s, tid, 'GROUP').error, /already made/);
  const qf = firstRound(s, tid, 'MAIN').filter(m => !E.isBye(m))[0];
  assert(E.recordResult(s, qf.id, 21, 10).ok);
  assert.match(E.generateDraw(s, tid, { kind: 'BOTH', method: 'GROUP' }).error, /cannot change/);
  assert.match(E.updateTournament(s, tid, Object.assign({}, E.tournamentById(s, tid), { drawMethod: 'GROUP' })).error, /cannot change/);
  assert.match(E.generateDraw(s, 'nope', { method: 'GROUP' }).error, /not found/);
  const gs = E.createTournament(s, { type: 'GROUP_STAGE', name: 'G', level: 'C', date: '2026-11-01', location: 'L', capacity: 8, fixedPairs: true, fees: 0, drawMethod: 'OVERALL' });
  assert.strictEqual(gs.tournament.drawMethod, 'OVERALL'); assert.strictEqual(E.drawMethodOf(gs.tournament), 'GROUP');   // only Americano uses it
});
test('methods and pairs survive normalise (old data has no drawMethod)', () => {
  const s = demo(); delete s.tournaments[0].drawMethod; E.normalise(s); assert.strictEqual(s.tournaments[0].drawMethod, 'GROUP');
});

// ---------------------------------------------------------------------------------------------------- re-pairing
test('re-pairing: swap two players between pairs, or set every pair; matches keep their place; only unplayed pairs change', () => {
  const { s, tid } = americano(16, 4, 4, 'GROUP');
  assert(E.prepareDraftTeams(s, { tid, kind: 'BOTH' }).ok);
  assert(E.generateDraw(s, tid, { kind: 'BOTH' }).ok);
  const d = E.drawOfKind(s, tid, 'MAIN'), dts = () => s.drawTeams.filter(x => x.drawId === d.id).sort((a, b) => a.seed - b.seed);
  const before = dts().map(x => x.playerIds.slice()), ids = dts().map(x => x.id);
  const a = before[0][0], b = before[1][0];
  assert.match(E.swapDrawPlayers(s, tid, 'MAIN', a, before[0][1]).error, /already partners/);
  assert.match(E.swapDrawPlayers(s, tid, 'MAIN', a, 'p-none').error, /Both players/);
  const alerts0 = E.alertsFor(s, a).length;
  assert(E.runAction(s, { userId: 'org', role: 'organizer' }, 'swapDrawPlayers', { tid, kind: 'MAIN', a, b }).ok);
  assert.deepStrictEqual(dts().map(x => x.id), ids, 'same teams, same bracket places');
  assert.deepStrictEqual(dts()[0].playerIds.slice().sort(), [b, before[0][1]].sort()); assert.deepStrictEqual(dts()[1].playerIds.slice().sort(), [a, before[1][1]].sort());
  assert(E.alertsFor(s, a).length > alerts0, 'the player is told about the new partner');
  // the bracket shows the new partners
  const m = firstRound(s, tid, 'MAIN').find(x => x.homeTeamId === ids[0] || x.awayTeamId === ids[0]);
  assert(E.matchHasPlayer(s, m, b));
  // repairDraw with a full list: validation
  const cur = dts().map(x => x.playerIds.slice());
  assert.match(E.repairDraw(s, tid, 'MAIN', cur.slice(1)).error, /Keep 4 pairs/);
  assert.match(E.repairDraw(s, tid, 'MAIN', [[cur[0][0], cur[0][0]]].concat(cur.slice(1))).error, /two different/);
  assert.match(E.repairDraw(s, tid, 'MAIN', [[cur[0][0], cur[1][0]], [cur[0][1], cur[1][0]]].concat(cur.slice(2))).error, /two pairs/);
  assert.match(E.repairDraw(s, tid, 'MAIN', [[cur[0][0], 'p-x']].concat(cur.slice(1))).error, /not in the Main Draw/);
  assert.match(E.repairDraw(s, tid, 'PLATE', cur).error, /not in the Plate|Keep/);
  assert.strictEqual(E.repairDraw(s, tid, 'MAIN', cur).changed, 0);
  const rotated = [[cur[0][0], cur[1][0]], [cur[0][1], cur[1][1]]].concat(cur.slice(2));
  assert.strictEqual(E.repairDraw(s, tid, 'MAIN', rotated).changed, 2);
  // once a pair has played it is locked, an untouched pair is not
  const first = firstRound(s, tid, 'MAIN').filter(x => !E.isBye(x))[0];
  assert(E.recordResult(s, first.id, 21, 12).ok);
  const t0 = dts().find(x => x.id === first.homeTeamId || x.id === first.awayTeamId), pl0 = t0.playerIds[0];
  const other = dts().find(x => x.id !== first.homeTeamId && x.id !== first.awayTeamId && x.id !== (E.nextMatchOf(s, first) || {}).id);
  assert.match(E.swapDrawPlayers(s, tid, 'MAIN', pl0, other.playerIds[0]).error, /already played/);
  const free = dts().filter(x => ![first.homeTeamId, first.awayTeamId].includes(x.id));
  assert(E.swapDrawPlayers(s, tid, 'MAIN', free[0].playerIds[0], free[1].playerIds[0]).ok);
  assert.match(E.repairDraw(s, 'nope', 'MAIN', cur).error, /not found/);
  const g = E.createTournament(s, { type: 'GROUP_STAGE', name: 'G', level: 'C', date: '2026-11-01', location: 'L', capacity: 8, fixedPairs: true, fees: 0 });
  assert.match(E.repairDraw(s, g.tournament.id, 'MAIN', []).error, /Americano/);
});

// ---------------------------------------------------------------------------------------------------- bracket reassignment
const pairIds = (m) => [m.homeTeamId, m.awayTeamId];
test('bracket reassignment: Team 1 plays Team 6 instead of Team 7; the displaced team takes the vacated place', () => {
  const { s, tid } = americano(32, 8, 4, 'GROUP');
  assert(E.prepareDraftTeams(s, { tid, kind: 'MAIN' }).ok);
  assert(E.generateDraw(s, tid, { kind: 'MAIN' }).ok);
  const fr = firstRound(s, tid, 'MAIN'); assert.strictEqual(fr.length, 4);
  const t1 = fr[0].homeTeamId, t8 = fr[0].awayTeamId, t2 = fr[1].homeTeamId, t7 = fr[1].awayTeamId, t3 = fr[2].homeTeamId, t6 = fr[2].awayTeamId, t4 = fr[3].homeTeamId, t5 = fr[3].awayTeamId;
  assert(E.runAction(s, { userId: 'org', role: 'organizer' }, 'reassignMatch', { tid, matchId: fr[0].id, homeTeamId: t1, awayTeamId: t6 }).ok);
  assert.deepStrictEqual(pairIds(firstRound(s, tid, 'MAIN')[0]), [t1, t6]);
  assert.deepStrictEqual(pairIds(firstRound(s, tid, 'MAIN')[2]), [t3, t8], 'the team that was displaced takes the place that was left');
  assert.deepStrictEqual(pairIds(firstRound(s, tid, 'MAIN')[1]), [t2, t7], 'the others are untouched');
  const seen = [].concat(...firstRound(s, tid, 'MAIN').map(pairIds)); assert.strictEqual(new Set(seen).size, 8, 'every team still appears exactly once');
  assert(E.reassignMatch(s, tid, fr[1].id, t7, t2).ok); assert.deepStrictEqual(pairIds(firstRound(s, tid, 'MAIN')[1]), [t7, t2]);
  assert.match(E.reassignMatch(s, tid, fr[0].id, t1, t1).error, /two different/);
  assert.match(E.reassignMatch(s, tid, fr[0].id, t1, 'nope').error, /in this round/);
  assert.match(E.reassignMatch(s, tid, E.matchesOfStage(s, tid, 'FINAL', 'MAIN')[0].id, t1, t3).error, /must be finished/);
  assert.match(E.reassignMatch(s, tid, 'nope', t1, t3).error, /not found/);
  assert.strictEqual(E.reassignMatch(s, tid, fr[0].id, t1, t6).changed, 0);
  assert(E.alertsFor(s, E.teamById(s, t6).playerIds[0]).some(a => /Bracket updated/.test(a.title)), 'the players of the changed match are told');
  assert(E.recordResult(s, fr[3].id, 21, 9).ok);
  assert.match(E.reassignMatch(s, tid, fr[0].id, t1, t4).error, /already started/);
  assert.deepStrictEqual(pairIds(firstRound(s, tid, 'MAIN')[0]), [t1, t6], 'a refused change leaves the bracket as it was');
  E.tournamentById(s, tid).status = 'closed'; E.tournamentById(s, tid).isActive = false;
  assert.strictEqual(E.runAction(s, { userId: 'org', role: 'organizer' }, 'reassignMatch', { tid, matchId: fr[0].id, homeTeamId: t6, awayTeamId: t1 }).error, E.CLOSED_MSG);
  assert.strictEqual(E.runAction(s, { userId: 'p1', role: 'player' }, 'reassignMatch', { tid }).error, 'Only organizers can do that.');
  assert.ok(t5);
});
test('bracket reassignment with a bye: the seed that had the bye can be moved and the final is updated dynamically', () => {
  const { s, tid } = americano(12, 3, 4, 'GROUP');
  assert(E.prepareDraftTeams(s, { tid, kind: 'MAIN' }).ok);
  assert(E.generateDraw(s, tid, { kind: 'MAIN' }).ok);
  const fr = firstRound(s, tid, 'MAIN'); assert.strictEqual(fr.length, 2);
  const fin = () => E.matchesOfStage(s, tid, 'FINAL', 'MAIN')[0];
  const seed1 = fr[0].homeTeamId, t2 = fr[1].homeTeamId, t3 = fr[1].awayTeamId;
  assert.strictEqual(fr[0].awayTeamId, ''); assert.strictEqual(fin().homeTeamId, seed1, 'the bye moved the top seed straight into the final');
  assert(E.reassignMatch(s, tid, fr[1].id, seed1, t3).ok);
  assert.deepStrictEqual(pairIds(firstRound(s, tid, 'MAIN')[1]), [seed1, t3]);
  assert.deepStrictEqual(pairIds(firstRound(s, tid, 'MAIN')[0]), [t2, ''], 'the team that was displaced gets the bye');
  assert.strictEqual(E.isBye(firstRound(s, tid, 'MAIN')[0]), true);
  assert.strictEqual(fin().homeTeamId, t2, 'the final shows the new team');
  // back again
  assert(E.reassignMatch(s, tid, firstRound(s, tid, 'MAIN')[1].id, t2, t3).ok);
  assert.strictEqual(fin().homeTeamId, seed1);
  assert.strictEqual(fin().awayTeamId, '');
  assert.deepStrictEqual(pairIds(firstRound(s, tid, 'MAIN')[1]), [t2, t3]);
  // once the final has a result the bye cannot move
  assert(E.recordResult(s, firstRound(s, tid, 'MAIN')[1].id, 21, 8).ok);
  assert(E.recordResult(s, fin().id, 21, 14).ok);
  assert.match(E.reassignMatch(s, tid, firstRound(s, tid, 'MAIN')[1].id, t3, t2).error, /already started/);
});
test('bracket reassignment also works for Group Stage teams (the demo)', () => {
  const s = demo(), tid = 't_live';
  const kind = ['MAIN', 'PLATE'].find(k => E.hasDraw(s, tid, k)); assert(kind);
  const fr = firstRound(s, tid, kind).filter(m => m.homeTeamId && m.awayTeamId);
  if (fr.length >= 2 && fr.every(m => !E.isPlayed(m))) {
    const a = fr[0], b = fr[1];
    assert(E.reassignMatch(s, tid, a.id, a.homeTeamId, b.homeTeamId).ok);
    assert.strictEqual(a.awayTeamId, b.homeTeamId);
  }
});
test('every new action is registered and the engine exports are in place', () => {
  ['setResidency', 'setAllowPlayersCreateMatch', 'repairDraw', 'swapDrawPlayers', 'reassignMatch'].forEach(n => assert(E.runAction(demo(), PL('u1'), n, {}).error === 'Only organizers can do that.', n));
  ['accessFor', 'routeAllowed', 'isJvtResident', 'isNonJvt', 'canCreateMatchFor', 'drawMethodOf', 'drawStarted'].forEach(n => assert.strictEqual(typeof E[n], 'function', n));
});

console.log(passed + ' passed' + (process.exitCode ? ', with failures' : ''));
