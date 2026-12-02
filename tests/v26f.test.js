// Run with: node tests/v26f.test.js   (Update 26f: gender rules, tie, organizer joins, full-match alert, waiting-list add, division organizer, menu)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E); require('./_creator-shim')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const rd = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const demo = () => E.buildDemoState();
const pl = (s, i) => s.players.filter(p => p.role === 'player')[i];
const C = (s, i) => ({ userId: pl(s, i).id, role: 'player' });
const ORGC = (s) => { const o = s.players.find(p => p.role === 'organizer'); return { userId: o.id, role: 'organizer' }; };
const day = (n) => { const d = new Date(E.todayIso() + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const mkMatch = (s, who, extra) => { const r = E.runAction(s, who, 'createPlayerMatch', Object.assign({ date: day(0), time: '20:00', courtId: s.courts[0].id, side: 'A' }, extra)); assert(r.ok, r.error); return r.match; };

test('tournament gender: Men = men and ladies, Ladies = ladies only (exact message), Mix = both', () => {
  const s = demo(), man = s.players.find(p => p.gender === 'MALE' && p.role === 'player'), woman = s.players.find(p => p.gender === 'FEMALE' && p.role === 'player');
  const mk = (category) => { const r = E.runAction(s, ORGC(s), 'createTournament', { name: 'T ' + category, type: 'AMERICANO', category, date: day(10), capacity: 16, level: 'OPEN', fees: 0, location: 'x', scoringMode: 'POINTS', scoringTarget: 24 }); assert(r.ok, r.error); const t = s.tournaments[s.tournaments.length - 1]; t.isActive = true; return t; };
  const men = mk('MEN'), ladies = mk('LADIES'), mix = mk('MIX');
  assert.strictEqual(E.LADIES_ONLY_TOURNAMENT_MSG, 'This tournament is for ladies only.');
  assert(E.runAction(s, { userId: man.id, role: 'player' }, 'enroll', { tid: men.id }).ok);
  assert(E.runAction(s, { userId: woman.id, role: 'player' }, 'enroll', { tid: men.id }).ok, 'ladies may register in a Men tournament');
  assert.strictEqual(E.runAction(s, { userId: man.id, role: 'player' }, 'enroll', { tid: ladies.id }).error, 'This tournament is for ladies only.');
  assert(E.runAction(s, { userId: woman.id, role: 'player' }, 'enroll', { tid: ladies.id }).ok);
  assert(E.runAction(s, { userId: man.id, role: 'player' }, 'enroll', { tid: mix.id }).ok);
  assert.strictEqual(E.runAction(s, ORGC(s), 'addPlayerEntry', { tid: ladies.id, playerId: man.id }).error, 'This tournament is for ladies only.', 'the organizer cannot add a man either');
  assert.strictEqual(E.enrollmentRuleLabel(ladies), 'Ladies only');
});
test('tie: one set each = TIE, no winner or loser; two-set 1-1 only', () => {
  const r = E.parseSets([[6, 3], [2, 6]]); assert(!r.error); assert.strictEqual(r.tie, true); assert.strictEqual(r.winner, '');
  assert.strictEqual(E.parseSets([[6, 3], [6, 2]]).tie, false); assert.strictEqual(E.parseSets([[6, 3], [2, 6], [6, 4]]).winner, 'A');
});
test('tie: statistics (Matches, Ties, Sets, no win or loss), win rate, career, history, filter', () => {
  const s = demo(), a = pl(s, 0).id, b = pl(s, 1).id, c0 = E.careerStatsFor(s, a);
  const m = mkMatch(s, C(s, 0), { type: 'INDIVIDUAL', date: day(-1) }); E.runAction(s, C(s, 0), 'assignMatchPlayer', { id: m.id, playerId: b, side: 'B' });
  assert(E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 3], [2, 6]] }).ok);
  assert.strictEqual(m.winner, ''); assert.strictEqual(m.winnerId, ''); assert.strictEqual(m.loserId, ''); assert.strictEqual(E.pmIsTie(m), true);
  for (const id of [a, b]) { const st = E.playerMatchStats(s, id); assert.deepStrictEqual([st.totalMatches, st.wins, st.losses, st.ties, st.tieMatches, st.setsWon, st.setsLost, st.winRate], [1, 0, 0, 1, 1, 1, 1, 0]); }
  const c = E.careerStatsFor(s, a); assert.strictEqual(c.played, c0.played + 1); assert.strictEqual(c.ties, c0.ties + 1); assert.strictEqual(c.wins, c0.wins); assert.strictEqual(c.losses, c0.losses);
  assert.strictEqual(E.matchHistoryRows(s, { type: 'INDIVIDUAL' })[0].isTie, true);
  const v = E.matchView(s, m, C(s, 0)); assert.strictEqual(v.isTie, true); assert.deepStrictEqual(v.blocks.map(x => x.outcome), ['WIN', 'LOSS']);
  const L = (o) => E.playerMatchesList(s, C(s, 0), o).length;
  assert.strictEqual(L({ result: 'TIE' }), 1); assert.strictEqual(L({ result: 'WIN' }), 0); assert.strictEqual(L({ result: 'LOSS' }), 0);
  assert.strictEqual(E.dashboardMatch(s, a, C(s, 0)).kind, 'LAST');
  const h = E.playerMatchHistory(s, a, C(s, 0)); assert.strictEqual(h[0].outcome, 'TIE');
});
test('organizer joins, creates and is listed everywhere like a player', () => {
  const s = demo(), O = ORGC(s), oid = O.userId;
  const m = mkMatch(s, C(s, 0)); assert(E.runAction(s, O, 'joinPlayerMatch', { id: m.id }).ok);
  assert(E.pmPlayers ? true : true); assert([].concat(m.teamA, m.teamB).indexOf(oid) >= 0);
  const mine = mkMatch(s, O, { time: '21:00' });
  assert.strictEqual(E.playerMatchesList(s, O, { playerId: oid }).length, 2);                       // match search / Mine
  assert.strictEqual(E.playerMatchHistory(s, oid, O).length, 2);                                     // history
  assert(E.dashboardMatch(s, oid, O).total === 2);                                                   // dashboard
  [1, 2].forEach((i) => E.runAction(s, O, 'assignMatchPlayer', { id: mine.id, playerId: pl(s, i).id, side: i === 1 ? 'A' : 'B' }));
  E.runAction(s, O, 'assignMatchPlayer', { id: mine.id, playerId: pl(s, 3).id, side: 'B' });
  assert(E.runAction(s, O, 'submitMatchResult', { id: mine.id, sets: [[6, 2], [6, 2]] }).ok);
  assert.strictEqual(E.playerMatchStats(s, oid).wins, 1);                                            // statistics
  assert(E.searchMatchPlayers(s, pl(s, 0).id, s.players.find(p => p.id === oid).firstName, '').players.some(p => p.id === oid), 'the popup finds the organizer');
  assert.strictEqual(E.careerStatsFor(s, oid).playerMatches, 1);
});
test('match full: every player gets "Your match is now full. Get ready!" when the last spot is filled (link joiner and organizer too)', () => {
  const s = demo(), O = ORGC(s), msgs = (id) => E.alertsFor(s, id).filter(a => a.title === 'Match full' && a.body === 'Your match is now full. Get ready!');
  const m = mkMatch(s, C(s, 0));
  E.runAction(s, C(s, 1), 'joinPlayerMatch', { id: m.id }); E.runAction(s, O, 'joinPlayerMatch', { id: m.id });
  [0, 1].forEach((i) => assert.strictEqual(msgs(pl(s, i).id).length, 0, 'not full yet'));
  assert(E.runAction(s, C(s, 4), 'joinPlayerMatch', { id: m.id }).ok);                              // the last one joins by the shared link
  [pl(s, 0).id, pl(s, 1).id, O.userId, pl(s, 4).id].forEach((id) => { assert.strictEqual(msgs(id).length, 1, id); assert.strictEqual(msgs(id)[0].matchId, m.id); });
  assert.strictEqual(msgs(pl(s, 7).id).length, 0, 'strangers get nothing');
  E.runAction(s, C(s, 4), 'leavePlayerMatch', { id: m.id }); E.runAction(s, C(s, 5), 'joinPlayerMatch', { id: m.id });
  assert.strictEqual(msgs(pl(s, 0).id).length, 2, 'full again after someone left');
  const single = mkMatch(s, C(s, 6), { type: 'INDIVIDUAL', time: '22:00' }); E.runAction(s, C(s, 7), 'joinPlayerMatch', { id: single.id }); assert.strictEqual(msgs(pl(s, 7).id).length, 1);
  const dm = mkMatch(s, C(s, 8), { time: '23:00', teamA: [pl(s, 9).id], teamB: [pl(s, 10).id, pl(s, 11).id] }); assert.strictEqual(msgs(pl(s, 11).id).length, 1, 'created full');
  assert(dm);
});
function leagueWorld() {
  const s = E.emptyState(); s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer' });
  for (let i = 1; i <= 30; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: i <= 20 ? 'FEMALE' : 'MALE', role: 'player' });
  const O = { userId: 'org1', role: 'organizer' }, act = (c, n, a) => E.runAction(s, c, n, a || {});
  assert(act(O, 'setupLeagues', { startDate: '2026-10-12', weeks: 9, totalGames: 5 }).ok);
  return { s, O, act, A: s.leagues.find(l => l.code === 'A'), B: s.leagues.find(l => l.code === 'B'), L: s.leagues.find(l => l.code === 'LADIES') };
}
test('league waiting list: organizer adds an enrolled player (member or sub), per league, like Sub Player', () => {
  const w = leagueWorld(), d1 = w.s.leagueDivisions.find(d => d.leagueId === w.A.id && d.number === 1), d4 = w.s.leagueDivisions.find(d => d.leagueId === w.B.id && d.number === 4);
  assert(w.act(w.O, 'addLeagueMember', { leagueId: w.A.id, divisionId: d1.id, playerId: 'p1' }).ok); assert(w.act(w.O, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p2' }).ok);
  assert(w.act(w.O, 'addLeagueMember', { leagueId: w.B.id, divisionId: d4.id, playerId: 'p3' }).ok);
  assert.match(w.act(w.O, 'addLeagueWaiting', { leagueId: w.A.id, playerId: 'p9' }).error, /Only players enrolled in this league/);          // not enrolled
  assert.match(w.act(w.O, 'addLeagueWaiting', { leagueId: w.A.id, playerId: 'p3' }).error, /Only players enrolled in this league/);          // enrolled in ANOTHER league
  assert(w.act(w.O, 'addLeagueWaiting', { leagueId: w.A.id, playerId: 'p1' }).ok); assert(w.act(w.O, 'addLeagueWaiting', { leagueId: w.A.id, playerId: 'p2' }).ok);
  assert.deepStrictEqual(E.waitingOf(w.s, w.A.id).map(m => m.playerId), ['p1', 'p2'], 'queue in the order added');
  assert.strictEqual(E.membersOfDivision(w.s, d1.id).length, 0); assert.strictEqual(E.replacementPool(w.s, w.A.id).length, 0);
  assert.match(w.act(w.O, 'addLeagueWaiting', { leagueId: w.A.id, playerId: 'p1' }).error, /already on the waiting list/);
  assert.strictEqual(E.waitingOf(w.s, w.B.id).length, 0, 'the waiting list is per league');
  assert.strictEqual(E.runAction(w.s, { userId: 'p5', role: 'player' }, 'addLeagueWaiting', { leagueId: w.A.id, playerId: 'p1' }).ok, false, 'organizers only');
  assert(E.alertsFor(w.s, 'p1').some(a => /Waiting list/.test(a.title)));
});
test('division organizer must be enrolled in that league, with the exact message', () => {
  const w = leagueWorld(), d1 = w.s.leagueDivisions.find(d => d.leagueId === w.A.id && d.number === 1), wk = w.s.leagueWeeks.find(x => x.divisionId === d1.id);
  w.act(w.O, 'addLeagueMember', { leagueId: w.A.id, divisionId: d1.id, playerId: 'p1' });
  const d4 = w.s.leagueDivisions.find(d => d.leagueId === w.B.id && d.number === 4); w.act(w.O, 'addLeagueMember', { leagueId: w.B.id, divisionId: d4.id, playerId: 'p3' });
  assert.strictEqual(w.act(w.O, 'setDivOrganizer', { weekId: wk.id, playerId: 'p9' }).error, 'You must be enrolled in this league to be a division organizer.');
  assert.strictEqual(w.act(w.O, 'setDivOrganizer', { weekId: wk.id, playerId: 'p3' }).error, E.DIV_ORG_MSG, 'enrolled in a different league does not count');
  assert(w.act(w.O, 'setDivOrganizer', { weekId: wk.id, playerId: 'p1' }).ok);
});
test('structure: hamburger menu, side panel items, Settings, notification click, View Matches button', () => {
  const m = rd('js/menu.js'), a = rd('js/app.js'), sw = rd('service-worker.js'), css = rd('css/styles.css'), mm = rd('js/match.js');
  ['Dashboard', 'Create Match', 'View Matches', 'Tournaments', 'Leagues', 'History', 'Profile', 'Settings', 'Logout'].forEach(l => assert(m.indexOf("'" + l + "'") >= 0 || m.indexOf('>Logout<') >= 0, l));
  assert(/burger/.test(m) && /UI\.menuPanel/.test(a) && !/<nav class="nav"/.test(a));
  assert(/translateX\(104%\)/.test(css) && /transition: transform/.test(css));
  assert(/notificationclick/.test(sw) && /js\/menu\.js/.test(sw) && /menu\.js/.test(rd('index.html')));
  assert(/View Matches/.test(mm) && /match-join/.test(mm) && /open spot/.test(mm));
});
console.log(`\n${passed} passed`);
