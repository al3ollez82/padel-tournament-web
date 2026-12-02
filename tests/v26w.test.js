// Run with: node tests/v26w.test.js   (v26w: ranking types for tournaments and leagues, Group Stage enrollment type and partner assignment)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const ORG = { userId: 'org', role: 'organizer' }, PL = { userId: 'p1', role: 'player' };
const act = (s, who, name, a) => E.runAction(s, who, name, a);
function base(n) {
  const s = E.emptyState();
  for (let i = 1; i <= 4; i++) s.courts.push({ id: 'c' + i, name: 'Court ' + i, surface: '', isActive: true });
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', role: 'player', gender: 'MALE', preferredSide: 'LEFT', level: 'C' });
  s.players.push({ id: 'org', username: 'org', firstName: 'O', lastName: 'O', role: 'organizer' });
  return s;
}
function americano(n, groups, extra) {
  const s = base(n);
  const r = E.createTournament(s, Object.assign({ type: 'AMERICANO', name: 'Am', category: 'MEN', level: 'ADVANCED', date: '2026-11-10', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16, drawOption: 'BOTH' }, extra || {}));
  assert(r.ok !== false, r.error);
  for (let i = 1; i <= n; i++) assert(E.enroll(s, r.tournament.id, 'p' + i).ok);
  assert(E.createAmericanoGroups(s, r.tournament.id, { count: groups, size: n / groups, auto: true }).ok);
  assert(E.generateMatches(s, r.tournament.id, false).ok);
  return { s, tid: r.tournament.id };
}
test('the ranking types exist, the default keeps the old order, and each has an explanation', () => {
  assert.deepStrictEqual(E.RANKING_TYPES, ['STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3', 'POINTS_MARGIN_AVG']);
  E.RANKING_TYPES.forEach(k => { assert(E.RANKING_LABEL[k] && E.RANKING_HELP[k]); });
  assert(/78/.test(E.RANKING_HELP.GAMES_FIRST), 'the 78 example is explained');
  const { s, tid } = americano(8, 1); assert.strictEqual(E.tournamentById(s, tid).rankingType, 'STANDARD');
});
test('comparison keys: Option 1/3 games won first, Option 2 match points first, Standard match points then difference', () => {
  const A = { won: 78, mp: 15, diff: 58 }, B = { won: 70, mp: 21, diff: 60 };
  assert(E.cmpRankValues('GAMES_FIRST', A, B) < 0 && E.cmpRankValues('GAMES_FIRST_3', A, B) < 0, 'A has more games won');
  assert(E.cmpRankValues('POINTS_FIRST', A, B) > 0 && E.cmpRankValues('STANDARD', A, B) > 0, 'B has more match points');
  const C = { won: 78, mp: 18, diff: 40 };      // same games as A, more match points
  assert(E.cmpRankValues('GAMES_FIRST', A, C) > 0, 'equal games won: match points decide');
  const D = { won: 78, mp: 15, diff: 50 };      // same games and match points as A, lower difference
  assert(E.cmpRankValues('GAMES_FIRST', A, D) < 0 && E.cmpRankValues('POINTS_FIRST', A, D) < 0, 'then the difference');
  assert(E.cmpRankValues('POINTS_FIRST', { won: 80, mp: 12, diff: 10 }, { won: 70, mp: 12, diff: 30 }) < 0, 'Option 2: equal match points, games won decide before the difference');
  assert(E.cmpRankValues('STANDARD', { won: 80, mp: 12, diff: 10 }, { won: 70, mp: 12, diff: 30 }) > 0, 'Standard: difference first');
});
test('head-to-head, then a stable draw, finish ties (Options 1-3)', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }], same = () => ({ won: 10, mp: 3, diff: 0 });
  const h = { 'b>a': 5, 'a>b': -5, 'a>c': 2, 'c>a': -2, 'b>c': 1, 'c>b': -1 };
  E.rankRows(rows, 'GAMES_FIRST', { v: same, id: r => r.id, name: () => 0, h2h: (x, y) => h[x.id + '>' + y.id] || 0 });
  assert.deepStrictEqual(rows.map(r => r.id), ['b', 'a', 'c'], 'net result against the others who are level');
  const run = () => { const r = [{ id: 'x1' }, { id: 'x2' }, { id: 'x3' }, { id: 'x4' }]; E.rankRows(r, 'POINTS_FIRST', { v: same, id: q => q.id, name: () => 0, h2h: () => 0 }); return r.map(q => q.id).join(); };
  assert.strictEqual(run(), run(), 'the draw is a fixed hash, a table does not reshuffle');
});
test('Americano group tables carry gamesWon / gamesLost / matchPoints / gamesDifference; the 7-match example gives 78 games won', () => {
  const { s, tid } = americano(8, 1), g = E.groupsOf(s, tid)[0], scores = [[15, 1], [16, 0], [9, 7], [14, 2], [8, 8], [8, 8], [8, 8]];
  const mine = E.matchesOfGroup(s, g.id).filter(m => E.sideOfPlayer(s, m, 'p1')).sort((a, b) => a.round - b.round);
  assert.strictEqual(mine.length, 7);
  E.matchesOfGroup(s, g.id).forEach(m => { m.homeScore = 8; m.awayScore = 8; m.status = 'FINISHED'; });
  mine.forEach((m, i) => { const side = E.sideOfPlayer(s, m, 'p1'); m.homeScore = side === 'home' ? scores[i][0] : scores[i][1]; m.awayScore = side === 'home' ? scores[i][1] : scores[i][0]; });
  const row = E.americanoRanking(s, g.id).find(r => r.playerId === 'p1');
  assert.strictEqual(row.gamesWon, 78); assert.strictEqual(row.gamesLost, 34); assert.strictEqual(row.gamesDifference, 44);
  assert.strictEqual(row.matchPoints, 4 * 3 + 3, '4 wins and 3 ties'); assert.strictEqual(row.points, row.matchPoints);
  const t = E.rankingTable(s, tid); assert(t.ok && t.rankingType === 'STANDARD' && t.groups[0].rows[0].gamesWon !== undefined);
  ['rank', 'name', 'played', 'matchPoints', 'gamesWon', 'gamesLost', 'gamesDifference'].forEach(k => assert(k in t.groups[0].rows[0], k));
});
test('the organizer picks the ranking type; the table re-orders by itself', () => {
  const { s, tid } = americano(8, 1), g = E.groupsOf(s, tid)[0];
  // a player with the most games won but fewer match points than another
  E.matchesOfGroup(s, g.id).forEach(m => { m.homeScore = 8; m.awayScore = 8; m.status = 'FINISHED'; });
  const mine = pid => E.matchesOfGroup(s, g.id).filter(m => E.sideOfPlayer(s, m, pid)).sort((a, b) => a.round - b.round);
  const setScores = (pid, list) => mine(pid).forEach((m, i) => { const side = E.sideOfPlayer(s, m, pid); m.homeScore = side === 'home' ? list[i][0] : list[i][1]; m.awayScore = side === 'home' ? list[i][1] : list[i][0]; });
  setScores('p1', [[16, 0], [16, 0], [16, 0], [0, 16], [0, 16], [0, 16], [16, 0]]);       // many games won, 4 wins
  const first = type => { assert(act(s, ORG, 'setRankingType', { tid, type }).ok); return E.americanoRanking(s, g.id).map(r => r.playerId); };
  const std = first('STANDARD'), gf = first('GAMES_FIRST'), pf = first('POINTS_FIRST');
  [std, gf, pf].forEach(o => assert.strictEqual(new Set(o).size, 8));
  assert.strictEqual(E.tournamentById(s, tid).rankingType, 'POINTS_FIRST');
  assert(!act(s, PL, 'setRankingType', { tid, type: 'GAMES_FIRST' }).ok, 'organizer only');
  assert(!act(s, ORG, 'setRankingType', { tid, type: 'NOPE' }).ok);
  const r = E.rankingTable(s, tid); assert.strictEqual(r.rankingType, 'POINTS_FIRST');
  const rows = r.groups[0].rows; for (let i = 1; i < rows.length; i++) assert(rows[i - 1].matchPoints >= rows[i].matchPoints, 'Option 2 sorts by match points');
  first('GAMES_FIRST'); const r1 = E.rankingTable(s, tid).groups[0].rows; for (let i = 1; i < r1.length; i++) assert(r1[i - 1].gamesWon >= r1[i].gamesWon, 'Option 1 sorts by games won');
  first('GAMES_FIRST_3'); const r3 = E.rankingTable(s, tid).groups[0].rows; for (let i = 1; i < r3.length; i++) assert(r3[i - 1].gamesWon >= r3[i].gamesWon);
});
test('a tournament is created with a ranking type and can be edited; Group Stage tables follow it too', () => {
  const s = base(8);
  const r = E.createTournament(s, { type: 'GROUP_STAGE', name: 'GS', category: 'MEN', level: 'C', date: '2026-11-10', location: 'L', capacity: 4, isActive: true, fees: 0, enrollmentType: 'TEAM', rankingType: 'GAMES_FIRST' });
  assert(r.ok !== false, r.error); const t = r.tournament; assert.strictEqual(t.rankingType, 'GAMES_FIRST'); assert.strictEqual(t.enrollmentType, 'TEAM'); assert.strictEqual(t.fixedPairs, true);
  const upd = type => E.updateTournament(s, t.id, { name: 'GS', type: 'GROUP_STAGE', category: 'MEN', level: 'C', date: '2026-11-10', location: 'L', capacity: 4, isActive: true, fees: 0, enrollmentType: 'TEAM', rankingType: type });
  assert(upd('POINTS_FIRST').ok); assert.strictEqual(t.rankingType, 'POINTS_FIRST'); assert(!upd('NOPE').ok);
  // standings carry the new names
  [['p1', 'p2'], ['p3', 'p4'], ['p5', 'p6']].forEach(([a, b]) => { assert(E.enroll(s, t.id, a, b).ok); assert(E.respondPartner(s, t.id, b, a, 'APPROVE').ok); });
  assert(E.createGroups(s, t.id, 1).ok); assert(E.generateGroupMatches(s, t.id, false).ok);
  const g = E.groupsOf(s, t.id)[0]; E.matchesOfGroup(s, g.id).forEach((m, i) => { m.homeScore = 6 + i; m.awayScore = 2; m.status = 'FINISHED'; });
  const rows = E.standings(s, g.id); ['gamesWon', 'gamesLost', 'matchPoints', 'gamesDifference'].forEach(k => assert(k in rows[0], k));
  for (let i = 1; i < rows.length; i++) assert(rows[i - 1].matchPoints >= rows[i].matchPoints, 'Option 2');
  assert(act(s, ORG, 'setRankingType', { tid: t.id, type: 'GAMES_FIRST' }).ok);
  const r1 = E.standings(s, g.id); for (let i = 1; i < r1.length; i++) assert(r1[i - 1].gamesWon >= r1[i].gamesWon, 'Option 1');
  assert(E.rankingTable(s, t.id).groups[0].rows[0].teamId);
});
test('a league has a ranking type (default Standard); changing it rebuilds the days', () => {
  const s = base(2); assert(act(s, ORG, 'setupLeagues', { startDate: '2027-03-01', weeks: 4, totalGames: 5 }).ok);
  const l = s.leagues[0]; assert.strictEqual(l.rankingType, 'STANDARD');
  assert(act(s, ORG, 'setRankingType', { leagueId: l.id, type: 'GAMES_FIRST' }).ok); assert.strictEqual(l.rankingType, 'GAMES_FIRST');
  assert(!act(s, PL, 'setRankingType', { leagueId: l.id, type: 'POINTS_FIRST' }).ok);
  assert(act(s, ORG, 'updateLeague', { id: l.id, rankingType: 'POINTS_FIRST' }).ok); assert.strictEqual(l.rankingType, 'POINTS_FIRST');
  assert(!act(s, ORG, 'updateLeague', { id: l.id, rankingType: 'NOPE' }).ok);
  const grid = E.leagueRankingGrid(s, { leagueId: l.id, scope: 'OVERALL' }); assert.strictEqual(grid.rankingType, 'POINTS_FIRST');
});
test('Group Stage enrollment type: Team (fixed pairs) or Individual; synced with fixedPairs; Americano is always individual', () => {
  const s = base(8), mk = x => E.createTournament(s, Object.assign({ type: 'GROUP_STAGE', name: 'GS' + Math.random(), category: 'MEN', level: 'C', date: '2026-11-10', location: 'L', capacity: 4, isActive: true, fees: 0 }, x)).tournament;
  const team = mk({ enrollmentType: 'TEAM' }), ind = mk({ enrollmentType: 'INDIVIDUAL' });
  assert(team.fixedPairs && !ind.fixedPairs); assert.strictEqual(E.enrollmentTypeOf(ind), 'INDIVIDUAL');
  assert(act(s, ORG, 'setEnrollmentType', { tid: team.id, type: 'INDIVIDUAL' }).ok); assert.strictEqual(team.fixedPairs, false);
  assert(!act(s, ORG, 'setEnrollmentType', { tid: team.id, type: 'NOPE' }).ok); assert(!act(s, PL, 'setEnrollmentType', { tid: team.id, type: 'TEAM' }).ok);
  const am = americano(8, 1); assert.strictEqual(E.enrollmentTypeOf(E.tournamentById(am.s, am.tid)), 'INDIVIDUAL'); assert(!act(am.s, ORG, 'setEnrollmentType', { tid: am.tid, type: 'TEAM' }).ok);
  const old = E.emptyState(); old.tournaments.push({ id: 'o', name: 'Old', type: 'GROUP_STAGE', level: 'C', date: '2026-01-01', location: 'x', capacity: 8, isActive: true, fees: 0, stage: 'REGISTRATION', fixedPairs: true });
  E.normalise(old); assert.strictEqual(old.tournaments[0].enrollmentType, 'TEAM');
});
test('Team Enrollment: the team is created at enrollment from two registered players; partner assignment is not available', () => {
  const s = base(8), t = E.createTournament(s, { type: 'GROUP_STAGE', name: 'T', category: 'MEN', level: 'C', date: '2026-11-10', location: 'L', capacity: 4, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  const r = E.enroll(s, t.id, 'p1', 'p2'); assert(r.ok); assert.strictEqual(r.partnerStatus, 'none'); assert(E.respondPartner(s, t.id, 'p2', 'p1', 'APPROVE').ok); assert.deepStrictEqual(E.teamOf(s, t.id, 'p1').playerIds, ['p1', 'p2']);
  assert(!E.enroll(s, t.id, 'p3', 'p1').ok, 'p1 already has a partner');
  const a = act(s, ORG, 'assignPartner', { tid: t.id, playerId: 'p3', partnerId: 'p4' }); assert(!a.ok && /Individual Enrollment/.test(a.error));
  const v = E.partnerAssignmentView(s, t.id); assert.strictEqual(v.enrollmentType, 'TEAM'); assert(!v.allowed);
  const row = v.rows.find(x => x.playerId === 'p1'); assert.strictEqual(row.teamId, r.team.id); assert.strictEqual(row.partnerId, 'p2');
});
test('Individual Enrollment: players enroll alone, the organizer assigns partners, teams are created, duplicates are refused', () => {
  const s = base(8), t = E.createTournament(s, { type: 'GROUP_STAGE', name: 'I', category: 'MEN', level: 'C', date: '2026-11-10', location: 'L', capacity: 8, isActive: true, fees: 0, enrollmentType: 'INDIVIDUAL' }).tournament, tid = t.id;
  for (let i = 1; i <= 7; i++) assert(E.enroll(s, tid, 'p' + i).ok);
  let v = E.partnerAssignmentView(s, tid); assert(v.allowed && v.waiting.length === 7 && !v.complete && v.errors.length);
  assert(/7 players still need a partner/.test(v.errors[0]), v.errors[0]);
  v.rows.forEach(x => { assert.strictEqual(x.teamId, ''); assert.strictEqual(x.partnerId, ''); assert.strictEqual(x.enrollmentType, 'INDIVIDUAL'); });
  const A = (pid, qid, who) => act(s, who || ORG, 'assignPartner', { tid, playerId: pid, partnerId: qid });
  assert(!A('p1', 'p1').ok, 'not himself'); assert(!A('p1', 'p8').ok, 'p8 is not enrolled'); assert(!A('p1', 'p2', PL).ok, 'organizer only');
  const ok = A('p1', 'p2'); assert(ok.ok); assert.deepStrictEqual(ok.team.playerIds, ['p1', 'p2']);
  const dup = A('p3', 'p2'); assert(!dup.ok && /already has a partner/.test(dup.error), dup.error);
  v = E.partnerAssignmentView(s, tid); const r1 = v.rows.find(x => x.playerId === 'p1'); assert(r1.teamId && r1.partnerId === 'p2'); assert.strictEqual(v.waiting.length, 5);
  assert(A('p1', 'p3').ok, 'changing a partner dissolves the old team'); v = E.partnerAssignmentView(s, tid); assert.strictEqual(v.rows.find(x => x.playerId === 'p2').teamId, ''); assert.strictEqual(v.rows.find(x => x.playerId === 'p3').partnerId, 'p1');
  assert(A('p1', '').ok); assert.strictEqual(E.partnerAssignmentView(s, tid).waiting.length, 7);
  const g = act(s, ORG, 'generateTeams', { tid }); assert(g.ok, g.error); assert.strictEqual(g.teams, 3); assert.strictEqual(g.left, 1);
  v = E.partnerAssignmentView(s, tid); assert.strictEqual(v.teams.length, 3); assert.strictEqual(v.waiting.length, 1);
  assert(!act(s, ORG, 'generateTeams', { tid }).ok, 'one player left cannot be paired');
  assert(E.enroll(s, tid, 'p8').ok); assert(act(s, ORG, 'generateTeams', { tid }).ok); assert(E.partnerAssignmentView(s, tid).complete);
  assert(E.createGroups(s, tid, 2).ok, 'the group stage uses the assigned teams');
  assert(!A('p1', 'p2').ok, 'locked once the groups exist');
  assert(!act(s, ORG, 'setEnrollmentType', { tid, type: 'TEAM' }).ok, 'the type is locked too');
});
test('UI, API and storage', () => {
  const co = read('js/coach.js'), ui = read('js/ui.js'), lg = read('js/league.js'), core = read('supabase/functions/api/core.js'), gs = read('apps-script/Code.template.gs'), sql = read('supabase/18_ranking_enrollment.sql');
  assert(/rankingTypePicker/.test(ui) && /rankingTypePicker/.test(co) && /rankingTypePicker/.test(lg), 'ranking type selector in tournament and league settings');
  assert(/Group Stage Enrollment Type/.test(co) && /data-change="assign-partner"/.test(co) && /generate-teams/.test(co), 'enrollment type selector and partner assignment screen');
  assert(/gamesWon/.test(ui) && /<th title="Games won">GW/.test(ui), 'ranking tables show games won / lost');
  ['ranking/fetch', 'ranking/type', 'enrollment/type', 'enrollment/partners', 'enrollment/assignPartner', 'enrollment/generateTeams'].forEach(r => assert(core.includes("'" + r + "'") && gs.includes("'" + r + "'"), r));
  assert(/rankingType/.test(core) && /enrollmentType/.test(core) && /rankingType/.test(gs) && /"rankingType"/.test(sql) && /"enrollmentType"/.test(sql));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
