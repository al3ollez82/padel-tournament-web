// Run with: node tests/league.test.js   (League module: setup, weekly flow, americano, ranking, stats, visibility)
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

const ORG = { userId: 'org1', role: 'organizer' };
function world() {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C', preferredSide: 'LEFT' });
  for (let i = 1; i <= 30; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', gender: i <= 20 ? 'FEMALE' : 'MALE', role: 'player', level: 'C', preferredSide: 'LEFT' });
  const act = (ctx, name, args) => E.runAction(s, ctx, name, args || {});
  const r = act(ORG, 'setupLeagues', { startDate: '2026-10-12', weeks: 9, totalGames: 5 });
  assert(r.ok, r.error);
  return { s, act, A: s.leagues.find(l => l.code === 'A'), B: s.leagues.find(l => l.code === 'B'), L: s.leagues.find(l => l.code === 'LADIES') };
}
const div = (s, l, n) => s.leagueDivisions.find(d => d.leagueId === l.id && d.number === n);
function fill(w, l, n, from) { for (let i = 0; i < 8; i++) assert(w.act(ORG, 'addLeagueMember', { leagueId: l.id, divisionId: div(w.s, l, n).id, playerId: 'p' + (from + i) }).ok); }
function finishWeek(w, wk, scoreOf) {
  E.leagueMatchesOfWeek(w.s, wk.id).forEach((m, i) => { const h = scoreOf ? scoreOf(m, i) : (i % 5); const r = w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: h }); assert(r.ok, r.error); });
}

test('three leagues with the fixed structure: divisions, weekly day, times, courts', () => {
  const { s, A, B, L } = world();
  assert.deepStrictEqual(s.leagues.map(l => l.name), ['League A', 'League B', 'Ladies Beginners League']);
  assert.deepStrictEqual(E.divisionsOfLeague(s, A.id).map(d => d.name), ['Div 1', 'Div 2', 'Div 3']);
  assert.deepStrictEqual(E.divisionsOfLeague(s, B.id).map(d => d.name), ['Div 4', 'Div 5', 'Div 6']);
  assert.deepStrictEqual(E.divisionsOfLeague(s, L.id).map(d => d.name), ['Ladies Div 1', 'Ladies Div 2', 'Ladies Div 3']);
  assert.strictEqual(A.weekday, 1); assert.strictEqual(B.weekday, 1); assert.strictEqual(L.weekday, 0); assert.strictEqual(L.gender, 'FEMALE');
  assert.deepStrictEqual(A.courtIds, ['c1', 'c2']); assert.deepStrictEqual(B.courtIds, ['c3', 'c4']); assert.deepStrictEqual(L.courtIds, ['c3', 'c4']);
  const t = (l, n) => [div(s, l, n).startTime, div(s, l, n).endTime].join('-');
  assert.strictEqual(t(A, 3), '18:00-19:30'); assert.strictEqual(t(A, 2), '19:30-21:00'); assert.strictEqual(t(A, 1), '21:00-22:30');
  assert.strictEqual(t(B, 6), '18:00-19:30'); assert.strictEqual(t(B, 4), '21:00-22:30');
  assert.strictEqual(t(L, 3), '19:00-20:00'); assert.strictEqual(t(L, 1), '21:00-22:00');
  assert(s.leagueDivisions.every(d => d.size === 8));
  assert.strictEqual(s.leagueWeeks.length, 81);
  const wk = E.weeksOf(s, div(s, A, 1).id); assert.strictEqual(wk.length, 9);
  assert(wk.every(w => new Date(w.date + 'T00:00').getDay() === 1)); assert.strictEqual(wk[0].date, '2026-10-12'); assert.strictEqual(wk[8].date, '2026-12-07');
  assert(E.weeksOf(s, div(s, L, 1).id).every(w => new Date(w.date + 'T00:00').getDay() === 0));
  assert.match(E.runAction(s, ORG, 'setupLeagues', { startDate: '2026-10-12', weeks: 9, totalGames: 5 }).error, /already exist/);
});

test('league information is validated; only organizers manage leagues', () => {
  const w = world();
  const bad = (f, re) => assert.match(w.act(ORG, 'createLeague', { preset: 'A', name: 'X' + Math.random(), startDate: '2026-11-02', weeks: 4, totalGames: 4, ...f }).error, re);
  bad({ weeks: 0 }, /weeks/); bad({ totalGames: 0 }, /total games/); bad({ startDate: '' }, /start date/); bad({ courtIds: ['nope'] }, /Court not found/); bad({ startTime: '23:00', endTime: '22:00' }, /start and end/);
  assert.match(w.act({ userId: 'p1', role: 'player' }, 'createLeague', { preset: 'A', name: 'Mine', startDate: '2026-11-02', weeks: 4, totalGames: 4 }).error, /Only organizers/);
  const ok1 = w.act(ORG, 'createLeague', { name: 'Custom', startDate: '2026-11-04', weeks: 6, totalGames: 7, weekday: 3, startTime: '17:00', endTime: '20:00', courtIds: ['c1'] });
  assert(ok1.ok, ok1.error); assert.strictEqual(ok1.league.totalGames, 7);
  assert.match(w.act(ORG, 'createLeague', { name: 'custom', startDate: '2026-11-04', weeks: 6, totalGames: 7, weekday: 3, startTime: '17:00', endTime: '20:00', courtIds: ['c1'] }).error, /already exists/);
  const up = w.act(ORG, 'updateLeague', { id: w.A.id, weeks: 11, totalGames: 4 }); assert(up.ok, up.error);
  assert.strictEqual(E.weeksOf(w.s, div(w.s, w.A, 1).id).length, 11); assert.strictEqual(w.A.totalGames, 4);
});

test('rosters: 8 per division, one division per league, ladies league is female only', () => {
  const w = world(); const d1 = div(w.s, w.A, 1).id;
  fill(w, w.A, 1, 1);
  assert.match(w.act(ORG, 'addLeagueMember', { leagueId: w.A.id, divisionId: d1, playerId: 'p9' }).error, /full/);
  assert.match(w.act(ORG, 'addLeagueMember', { leagueId: w.A.id, divisionId: div(w.s, w.A, 2).id, playerId: 'p1' }).error, /already in a division/);
  assert.match(w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: div(w.s, w.L, 1).id, playerId: 'p25' }).error, /female/i);
  assert(w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: div(w.s, w.L, 1).id, playerId: 'p2' }).ok);
  assert.match(w.act(ORG, 'addLeagueReplacement', { leagueId: w.L.id, playerId: 'p26' }).error, /female/i);
  assert(w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p26' }).ok);
  assert.match(w.act({ userId: 'p1', role: 'player' }, 'addLeagueMember', { leagueId: w.A.id, divisionId: d1, playerId: 'p9' }).error, /Only organizers/);
});

test('weekly flow: load division list, confirm Yes/No, replacements, then Generate Americano Matches', () => {
  const w = world(); const A1 = div(w.s, w.A, 1); fill(w, w.A, 1, 1);
  assert(w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p26' }).ok);
  fill(w, w.A, 2, 9);
  const wk1 = E.weeksOf(w.s, A1.id)[0];
  assert.match(w.act(ORG, 'generateLeagueMatches', { weekId: wk1.id }).error, /Open the league day/);
  assert(w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 1 }).ok);
  assert.strictEqual(wk1.status, 'OPEN'); assert.strictEqual(E.entriesOfWeek(w.s, wk1.id).length, 8);
  assert.match(w.act(ORG, 'generateLeagueMatches', { weekId: wk1.id }).error, /not confirmed/);
  const es = E.entriesOfWeek(w.s, wk1.id);
  es.slice(0, 7).forEach(e => assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok));
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: es[7].id, confirmed: 'NO' }).ok);
  assert.match(w.act(ORG, 'generateLeagueMatches', { weekId: wk1.id }).error, /without a replacement/);
  // replacement rules
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: es[7].id, replacementId: es[0].playerId }).error, /already plays/);   // a division mate who is playing
  assert.match(w.act({ userId: es[7].playerId, role: 'player' }, 'setLeagueAttendance', { entryId: es[7].id, replacementId: 'p26' }).error, /organizer/);
  assert.match(w.act({ userId: es[0].playerId, role: 'player' }, 'setLeagueAttendance', { entryId: es[7].id, confirmed: 'YES' }).error, /yourself/);
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: es[7].id, replacementId: 'p26' }).ok);
  assert.strictEqual(E.entryParticipant(es[7]), 'p26'); assert.strictEqual(es[7].confirmed, 'NO');
  // the replacement cannot cover two places the same day
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: E.entriesOfWeek(w.s, wk1.id)[6].id, replacementId: 'p26' }).error, /already plays/);
  // a member of Div 2 (plays 19:30-21:00) can cover Div 1 (21:00-22:30) but not a division at the same time
  const g = w.act(ORG, 'generateLeagueMatches', { weekId: wk1.id }); assert(g.ok, g.error);
  assert.strictEqual(g.count, 14); assert.strictEqual(g.slotMinutes, 12);
  const ms = E.leagueMatchesOfWeek(w.s, wk1.id);
  assert.strictEqual(ms.length, 14); assert(ms.every(m => m.homePlayerIds.length === 2 && m.awayPlayerIds.length === 2 && ['c1', 'c2'].includes(m.courtId)));
  assert.strictEqual(ms[0].time, '21:00'); assert(ms.every(m => m.time >= '21:00' && m.time < '22:30'));
  assert(ms.every(m => m.date === wk1.date));
  // every player partners every other player exactly once; the replacement plays instead of the absent player
  const parts = E.entriesOfWeek(w.s, wk1.id).map(E.entryParticipant); assert(parts.includes('p26') && !parts.includes(es[7].playerId));
  const pairs = new Set(); ms.forEach(m => [m.homePlayerIds, m.awayPlayerIds].forEach(p => pairs.add(p.slice().sort().join('+'))));
  assert.strictEqual(pairs.size, 28);
  // two matches never use the same court at the same time; nobody plays twice in a time slot
  const key = new Set(); ms.forEach(m => { const k = m.time + m.courtId; assert(!key.has(k)); key.add(k); });
  const by = {}; ms.forEach(m => m.homePlayerIds.concat(m.awayPlayerIds).forEach(p => { const k = p + m.time; assert(!by[k]); by[k] = 1; }));
  assert.strictEqual(wk1.status, 'GENERATED');
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: es[0].id, confirmed: 'NO' }).error, /no longer be changed/);
});

test('americano score logic: total games 5, one side 3 -> the other side gets 2 (any total)', () => {
  const w = world(); fill(w, w.A, 1, 1); const wk = E.weeksOf(w.s, div(w.s, w.A, 1).id)[0];
  w.act(ORG, 'openLeagueWeek', { weekId: wk.id }); E.entriesOfWeek(w.s, wk.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  const [m1, m2, m3] = E.leagueMatchesOfWeek(w.s, wk.id);
  let r = w.act(ORG, 'saveLeagueMatch', { matchId: m1.id, home: 3 }); assert(r.ok, r.error); assert.deepStrictEqual([m1.homeScore, m1.awayScore, m1.status], [3, 2, 'FINISHED']);
  r = w.act(ORG, 'saveLeagueMatch', { matchId: m2.id, away: 1 }); assert.deepStrictEqual([m2.homeScore, m2.awayScore], [4, 1]);
  assert(w.act(ORG, 'saveLeagueMatch', { matchId: m3.id, home: 0, away: 5 }).ok);
  assert.match(w.act(ORG, 'saveLeagueMatch', { matchId: m3.id, home: 3, away: 3 }).error, /add up to more than 5/);
  assert.match(w.act(ORG, 'saveLeagueMatch', { matchId: m3.id, home: 6 }).error, /more than 5/);
  assert.match(w.act(ORG, 'saveLeagueMatch', { matchId: m3.id, home: 2, away: 2 }).error, /5 games in total/);
  assert.match(w.act(ORG, 'saveLeagueMatch', { matchId: m3.id, home: -1 }).error, /negative/);
  // live score keeps the match open; correcting a finished match is allowed
  const m4 = E.leagueMatchesOfWeek(w.s, wk.id)[3];
  assert(w.act(ORG, 'saveLeagueMatch', { matchId: m4.id, home: 2, away: 1, finish: false }).ok); assert.strictEqual(m4.status, 'LIVE');
  assert(w.act(ORG, 'saveLeagueMatch', { matchId: m1.id, home: 2 }).ok); assert.deepStrictEqual([m1.homeScore, m1.awayScore], [2, 3]);
  assert.match(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).error, /already started/);
  assert.match(w.act({ userId: 'p1', role: 'player' }, 'saveLeagueMatch', { matchId: m1.id, home: 1 }).error, /Only the organizer/);
  // another total, e.g. 4 (ties possible) and 7
  const w2 = world(); w2.act(ORG, 'updateLeague', { id: w2.A.id, totalGames: 4 }); fill(w2, w2.A, 1, 1);
  const k = E.weeksOf(w2.s, div(w2.s, w2.A, 1).id)[0]; w2.act(ORG, 'openLeagueWeek', { weekId: k.id }); E.entriesOfWeek(w2.s, k.id).forEach(e => w2.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  w2.act(ORG, 'generateLeagueMatches', { weekId: k.id }); const q = E.leagueMatchesOfWeek(w2.s, k.id)[0];
  w2.act(ORG, 'saveLeagueMatch', { matchId: q.id, home: 2 }); assert.deepStrictEqual([q.homeScore, q.awayScore], [2, 2]);
});

function playWeek1(w, A1) {
  const wk = E.weeksOf(w.s, A1.id)[0];
  w.act(ORG, 'openLeagueWeek', { weekId: wk.id }); E.entriesOfWeek(w.s, wk.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok); finishWeek(w, wk); return wk;
}
test('weekly ranking: positions 1-8 per division, stored per week / league / division; week 2 loads last week\'s order', () => {
  const w = world(); const A1 = div(w.s, w.A, 1); fill(w, w.A, 1, 1); fill(w, w.A, 2, 9);
  const wk1 = playWeek1(w, A1);
  assert.strictEqual(wk1.status, 'FINISHED');
  const rk = E.divisionRanking(w.s, A1.id, 1);
  assert.deepStrictEqual(rk.map(r => r.position), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert(rk.every(r => r.leagueId === w.A.id && r.divisionId === A1.id && r.weekId === wk1.id && r.weekNo === 1 && r.played === 7));
  assert.strictEqual(rk.reduce((a, r) => a + r.gamesFor, 0), 14 * 10);   // 14 matches x 5 games x 2 players per side
  for (let i = 1; i < rk.length; i++) assert(rk[i - 1].totalPoints >= rk[i].totalPoints);
  assert.strictEqual(E.divisionRanking(w.s, div(w.s, w.A, 2).id, 1).length, 0);            // other divisions have no ranking yet
  // week 2: the list is loaded in last week's order
  w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2, skipMovement: true });
  const wk2 = E.weeksOf(w.s, A1.id)[1], es = E.entriesOfWeek(w.s, wk2.id);
  assert.deepStrictEqual(es.map(e => e.lastPosition).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.strictEqual(es.find(e => e.playerId === rk[0].playerId).lastPosition, 1);
  const d = E.leagueDashboard(w.s, 'p1', { weekNo: 2 }); assert.deepStrictEqual(d.week.entries.map(e => e.lastPosition), [1, 2, 3, 4, 5, 6, 7, 8]);
  // season ranking accumulates; week 2 results change positions and are stored separately
  E.entriesOfWeek(w.s, wk2.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  w.act(ORG, 'generateLeagueMatches', { weekId: wk2.id }); finishWeek(w, wk2, (m, i) => 5 - (i % 5));
  const r2 = E.divisionRanking(w.s, A1.id, 2); assert.strictEqual(r2.length, 8);
  r2.forEach(r => { const r1 = rk.find(x => x.playerId === r.playerId); assert.strictEqual(r.totalPoints, r1.points + r.points); });
  assert.strictEqual(E.divisionRanking(w.s, A1.id, 1).length, 8);                           // week 1 untouched
  assert.deepStrictEqual(r2.map(r => r.weekPosition).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('player view: ranking per day, week stats, games played/won/lost, best partner', () => {
  const w = world(); const A1 = div(w.s, w.A, 1); fill(w, w.A, 1, 1); const wk1 = playWeek1(w, A1);
  const d = E.leagueDashboard(w.s, 'p3', {});
  assert.strictEqual(d.league.name, 'League A'); assert.strictEqual(d.week.weekNo, 1); assert.strictEqual(d.week.ranking.length, 8);
  const st = d.week.myStats; assert.strictEqual(st.played, 7); assert.strictEqual(st.gamesPlayed, st.gamesFor + st.gamesAgainst); assert.strictEqual(st.gamesPlayed, 35);
  assert.strictEqual(st.wins + st.losses + st.ties, 7);
  assert(st.bestPartner && st.bestPartner.name); assert.strictEqual(d.week.myRank.position, d.week.ranking.find(r => r.isMe).position);
  const mine = d.week.matches.filter(m => m.mine); assert.strictEqual(mine.length, 7); assert(mine.every(m => m.court && m.time && m.outcome));
  // best partner = most wins together, then game difference
  const rows = {}; E.leagueMatchesOfWeek(w.s, wk1.id).forEach(m => { ['home', 'away'].forEach(sd => { const ids = sd === 'home' ? m.homePlayerIds : m.awayPlayerIds; if (!ids.includes('p3')) return; const mine2 = sd === 'home' ? m.homeScore : m.awayScore, th = sd === 'home' ? m.awayScore : m.homeScore; const o = ids.find(x => x !== 'p3'); rows[o] = rows[o] || { w: 0, d: 0, f: 0 }; if (mine2 > th) rows[o].w++; rows[o].d += mine2 - th; rows[o].f += mine2; }); });
  const best = Object.entries(rows).sort((a, b) => b[1].w - a[1].w || b[1].d - a[1].d || b[1].f - a[1].f || (a[0] < b[0] ? -1 : 1))[0][0]; assert.strictEqual(st.bestPartner.partnerId, best);
  // league totals and history
  assert.strictEqual(d.leagueStats.played, 7); assert.strictEqual(d.history.length, 1); assert.strictEqual(d.history[0].weeksPlayed, 1);
});

test('visibility: only league players see league data; a replacement sees the division day once it starts', () => {
  const w = world(); const A1 = div(w.s, w.A, 1); fill(w, w.A, 1, 1);
  w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p26' });
  const wk = E.weeksOf(w.s, A1.id)[0]; w.act(ORG, 'openLeagueWeek', { weekId: wk.id });
  const es = E.entriesOfWeek(w.s, wk.id); es.slice(1).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  w.act(ORG, 'setLeagueAttendance', { entryId: es[0].id, replacementId: 'p26' });
  // outsider: nothing, not even league names
  const out = E.leagueStateFor(w.s, 'p30'); E.LEAGUE_KEYS.forEach(k => assert.strictEqual(out[k].length, 0, k));
  assert.deepStrictEqual(E.leagueDashboard(w.s, 'p30', {}).leagues, []);
  // replacement before the division starts: sees only their assignment, no matches / rankings / other players' confirmations of other weeks
  let rep = E.leagueStateFor(w.s, 'p26'); assert.strictEqual(rep.leagues.length, 1); assert.strictEqual(rep.leagueMatches.length, 0); assert.strictEqual(rep.leagueRankings.length, 0);
  assert.strictEqual(rep.leagueWeeks.length, 1); assert.strictEqual(rep.leagueMembers.length, 0);
  assert.strictEqual(E.leagueDashboard(w.s, 'p26', {}).week.matches.length, 0);
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  rep = E.leagueStateFor(w.s, 'p26'); assert.strictEqual(rep.leagueMatches.length, 7, 'only his own matches'); assert(rep.leagueRankings.length <= 2 && rep.leagueRankings.every(r => r.playerId === 'p26' || r.playedBy === 'p26'), 'only his own ranking lines, no division ranking'); assert.strictEqual(rep.leagueWeeks.length, 1);
  assert.strictEqual(rep.leagueDivisions.length, 1);                                         // only that division, not the other divisions of League A
  finishWeek(w, wk);
  const dash = E.leagueDashboard(w.s, 'p26', {}); assert.strictEqual(dash.week.matches.length, 7); assert.strictEqual(dash.week.myStats.played, 7); assert.strictEqual(dash.week.ranking.length <= 1, true, 'a sub has no division ranking');
  // all stats go to the replacement's profile, and the absent member's do not
  const c26 = E.careerStatsFor(w.s, 'p26'), c1 = E.careerStatsFor(w.s, 'p1');
  assert.strictEqual(c26.played, 7); assert.strictEqual(c26.leagueMatches, 7); assert.strictEqual(c26.leagueParticipation, 1); assert(c26.leagueHistory[0].asReplacement);
  assert.strictEqual(c1.played, 0);
  // the member who was out still sees the league (and the place), organizers see everything, other leagues stay hidden
  assert.strictEqual(E.leagueStateFor(w.s, 'p1').leagueMatches.length, 14); assert.strictEqual(E.leagueStateFor(w.s, 'p1').leagues.length, 1);
  assert.strictEqual(E.leagueStateFor(w.s, 'org1').leagues.length, 3);
  assert.strictEqual(E.leagueStateFor(w.s, 'p26').leagueMembers.length, 0);               // the replacement pool is never shown to players
  // another league's members cannot see League A
  fill(w, w.B, 4, 9); assert.deepStrictEqual(E.leagueStateFor(w.s, 'p9').leagues.map(l => l.name), ['League B']);
});

test('career statistics: matches, W/L/T, win rate, games played / won / lost, league participation', () => {
  const s = E.buildDemoState(); const base = E.careerStatsFor(s, 'u1'), t = E.statsFor(s, 'u1');
  ['played', 'wins', 'losses', 'ties', 'winRate', 'gamesPlayed', 'gamesWon', 'gamesLost', 'leagueParticipation'].forEach(k => assert(k in base, k));
  assert.strictEqual(base.played, t.played + base.leagueMatches); assert(base.leagueMatches > 0, 'demo league feeds the career stats'); assert.strictEqual(base.gamesPlayed, base.gamesWon + base.gamesLost);
  const d = E.playerDashboard(s, 'u1', ''); assert.strictEqual(d.stats.gamesWon, base.gamesWon);
  assert.strictEqual(E.playerProfile(s, { userId: 'u2', role: 'organizer' }, 'u1').profile.stats.gamesPlayed, base.gamesPlayed);
  // league matches add to the career totals
  const w = world(); fill(w, w.A, 1, 1); playWeek1(w, div(w.s, w.A, 1));
  const c = E.careerStatsFor(w.s, 'p2'); assert.strictEqual(c.played, 7); assert.strictEqual(c.gamesPlayed, 35); assert.strictEqual(c.winRate, Math.floor(c.wins * 100 / 7));
  assert.strictEqual(E.playerDashboard(w.s, 'p2', '').stats.leagueParticipation, 1);
});

test('courts: organizer changes a division day\'s courts (and one match); deleting a user cleans league data', () => {
  const w = world(); const A1 = div(w.s, w.A, 1); fill(w, w.A, 1, 1);
  const wk = E.weeksOf(w.s, A1.id)[0]; w.act(ORG, 'openLeagueWeek', { weekId: wk.id }); E.entriesOfWeek(w.s, wk.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  assert(w.act(ORG, 'setLeagueWeekCourts', { weekId: wk.id, courtIds: ['c3', 'c4'] }).ok);
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok); assert(E.leagueMatchesOfWeek(w.s, wk.id).every(m => ['c3', 'c4'].includes(m.courtId)));
  assert(w.act(ORG, 'setLeagueWeekCourts', { weekId: wk.id, courtIds: ['c1'] }).ok); assert(E.leagueMatchesOfWeek(w.s, wk.id).every(m => m.courtId === 'c1'));
  const m = E.leagueMatchesOfWeek(w.s, wk.id)[0]; assert(w.act(ORG, 'assignLeagueCourt', { matchId: m.id, courtId: 'c2' }).ok); assert.strictEqual(m.courtId, 'c2');
  assert.match(w.act(ORG, 'setLeagueWeekCourts', { weekId: wk.id, courtIds: ['zz'] }).error, /Court not found/);
  assert.match(w.act({ userId: 'p1', role: 'player' }, 'assignLeagueCourt', { matchId: m.id, courtId: 'c1' }).error, /Only organizers/);
  // a different league's courts are its own
  assert.deepStrictEqual(E.leagueCourts(w.s, w.B, div(w.s, w.B, 4), null), ['c3', 'c4']);
  w.act(ORG, 'updateLeagueDivision', { id: A1.id, courtIds: ['c4'] }); assert.deepStrictEqual(E.leagueCourts(w.s, w.A, A1, null), ['c4']);
  const del = w.act(ORG, 'deleteUser', { userId: 'p3' }); assert(del.ok, del.error);
  assert(!w.s.leagueMembers.some(x => x.playerId === 'p3') && !w.s.leagueMatches.some(x => x.homePlayerIds.concat(x.awayPlayerIds).includes('p3')) && !w.s.leagueRankings.some(x => x.playerId === 'p3'));
});

// ---------------------------------------------------------------- v13: sub players, replacement rules, overall points, grids
function setup13() {
  const w = world();
  fill(w, w.A, 1, 1); fill(w, w.A, 2, 9); fill(w, w.A, 3, 17);
  ['p25', 'p26'].forEach(id => assert(w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: id }).ok));
  return w;
}
// plays week `n` of a division: everybody says yes except the `outs` ([{ place, rep }], in the order they drop out)
function playDay(w, l, divNo, n, outs, scoreOf) {
  const d = div(w.s, l, divNo), wk = E.weeksOf(w.s, d.id)[n - 1];
  if (wk.status === 'SCHEDULED') assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id, skipMovement: true }).ok);
  E.entriesOfWeek(w.s, wk.id).forEach(e => { if (!(outs || []).some(o => o.place === e.playerId)) assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok); });
  (outs || []).forEach(o => { const e = E.entriesOfWeek(w.s, wk.id).find(x => x.playerId === o.place); const r = w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'NO', replacementId: o.rep }); assert(r.ok, r.error); });
  const g = w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }); assert(g.ok, g.error);
  finishWeek(w, wk, scoreOf);
  return wk;
}
const rowsOf = (w, wk) => w.s.leagueRankings.filter(r => r.weekId === wk.id);

test('points ranges: League A Div 1 48-41, Div 2 40-33, Div 3 32-25; League B Div 4 24-17, Div 5 16-9, Div 6 8-1', () => {
  const w = setup13(), d = n => div(w.s, w.A, n), P = (l, dv, pos) => E.leagueAwardPoints(w.s, l, dv, pos);
  assert.strictEqual(P(w.A, d(1), 1), 48); assert.strictEqual(P(w.A, d(1), 2), 47); assert.strictEqual(P(w.A, d(1), 8), 41);
  assert.strictEqual(P(w.A, d(2), 1), 40); assert.strictEqual(P(w.A, d(2), 8), 33);
  assert.strictEqual(P(w.A, d(3), 1), 32); assert.strictEqual(P(w.A, d(3), 8), 25);
  const b = n => div(w.s, w.B, n);
  assert.strictEqual(P(w.B, b(4), 1), 24); assert.strictEqual(P(w.B, b(4), 8), 17);
  assert.strictEqual(P(w.B, b(5), 1), 16); assert.strictEqual(P(w.B, b(5), 8), 9);
  assert.strictEqual(P(w.B, b(6), 1), 8); assert.strictEqual(P(w.B, b(6), 8), 1);
  assert.deepStrictEqual(E.leaguePointsRange(w.s, w.A, d(2)), { top: 40, bottom: 33 });
  assert.strictEqual(P(w.L, div(w.s, w.L, 1), 1), 24, 'v26n: the Ladies league pays 24 to 1');
  // the points follow the finishing position of the day automatically
  const wk = playDay(w, w.A, 1, 1, []);
  const rows = rowsOf(w, wk);
  assert.strictEqual(rows.length, 8);
  rows.forEach(r => { assert.strictEqual(r.awardPosition, r.weekPosition); assert.strictEqual(r.awardPoints, 48 - (r.awardPosition - 1)); });
  assert.deepStrictEqual(rows.map(r => r.awardPosition).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('replacement list: every league player of other divisions, every sub player, other leagues; same division is not offered', () => {
  const w = setup13(); assert(w.act(ORG, 'addLeagueMember', { leagueId: w.B.id, divisionId: div(w.s, w.B, 4).id, playerId: 'p27' }).ok);
  const d1 = div(w.s, w.A, 1), wk = E.weeksOf(w.s, d1.id)[0]; assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  const e = E.entriesOfWeek(w.s, wk.id)[0], opts = E.replacementOptions(w.s, e.id), ids = opts.map(o => o.id);
  assert(ids.includes('p9') && ids.includes('p17'), 'players of Div 2 and Div 3');
  assert(ids.includes('p25') && ids.includes('p26'), 'sub players');
  assert(!E.entriesOfWeek(w.s, wk.id).some(x => ids.includes(x.playerId)), 'nobody of this division');
  assert.strictEqual(opts.find(o => o.id === 'p9').group, 'LEAGUE'); assert.strictEqual(opts.find(o => o.id === 'p9').earnsPoints, false);
  assert.strictEqual(opts.find(o => o.id === 'p25').group, 'REPLACEMENT'); assert.strictEqual(opts.find(o => o.id === 'p25').earnsPoints, true);
  // a league player of another league
  const other = w.s.leagueMembers.find(m => m.leagueId === w.B.id && m.kind === 'MEMBER');
  assert(opts.some(o => o.id === other.playerId && o.group === 'OTHER'));
  // the organizer can pick a player of another division, and that player still plays in his own division
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, replacementId: 'p9' }).ok);
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: E.entriesOfWeek(w.s, wk.id)[1].id, replacementId: 'p10' }).ok);
  // a member of the same division cannot replace inside it
  assert(!w.act(ORG, 'setLeagueAttendance', { entryId: E.entriesOfWeek(w.s, wk.id)[2].id, replacementId: E.entriesOfWeek(w.s, wk.id)[5].playerId }).ok);
});

test('sub players: replacements who earn points, only in the Sub Ranking, never in the main ranking', () => {
  const w = setup13();
  const wk = playDay(w, w.A, 1, 1, [{ place: 'p1', rep: 'p25' }]);
  const rows = rowsOf(w, wk), sub = rows.find(r => r.playerId === 'p25'), p1 = rows.find(r => r.playerId === 'p1');
  assert.strictEqual(sub.kind, 'SUB'); assert.strictEqual(sub.forId, 'p1'); assert(sub.dayPosition >= 1 && sub.dayPosition <= 8);
  assert.strictEqual(sub.awardPoints, E.leagueAwardPoints(w.s, w.A, div(w.s, w.A, 1), sub.dayPosition), 'he gets the points of the position he finished in');
  // main ranking: no sub, 8 places
  const main = E.divisionRanking(w.s, div(w.s, w.A, 1).id, 1);
  assert.strictEqual(main.length, 8); assert(!main.some(r => r.playerId === 'p25'));
  const og = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'OVERALL' });
  assert(!og.rows.some(r => r.playerId === 'p25'), 'not in the overall ranking');
  const sg = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'SUB' });
  assert.deepStrictEqual(sg.rows.map(r => r.playerId).sort(), ['p25', 'p26']);
  const g25 = sg.rows.find(r => r.playerId === 'p25'); assert.strictEqual(g25.rank, 1); assert.strictEqual(g25.total, sub.awardPoints); assert.strictEqual(g25.cells[1].points, sub.awardPoints);
  assert.strictEqual(sg.rows.find(r => r.playerId === 'p26').total, 0);
  // a sub can be added any time, and is in the replacement list straight away
  assert(w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p27' }).ok);
  assert(E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'SUB' }).rows.some(r => r.playerId === 'p27'));
  // stats: the sub's points are Sub points, his matches count for him
  const st = E.leagueStatsFor(w.s, 'p25', {}); assert.strictEqual(st.subPoints, sub.awardPoints); assert.strictEqual(st.leaguePoints, 0); assert.strictEqual(st.played, 7);
  assert.strictEqual(E.careerStatsFor(w.s, 'p25').subPoints, sub.awardPoints);
  assert.strictEqual(p1.out, true);
});

test('a league player replacing in another division gets no points for it; only his own division counts', () => {
  const w = setup13();
  const d2wk = playDay(w, w.A, 2, 1, []);                                     // p9 plays his own Div 2 day (7:30-9:00)
  const p9own = rowsOf(w, d2wk).find(r => r.playerId === 'p9');
  const wk = playDay(w, w.A, 1, 1, [{ place: 'p2', rep: 'p9' }]);             // and covers p2 in Div 1 (9:00-10:30)
  const g = rowsOf(w, wk).find(r => r.playerId === 'p9' && r.kind === 'GUEST');
  assert(g, 'the replacement match is kept as a guest line'); assert.strictEqual(g.awardPoints, 0); assert.strictEqual(g.forId, 'p2');
  assert(!E.divisionRanking(w.s, div(w.s, w.A, 1).id, 1).some(r => r.playerId === 'p9'));
  const og = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'OVERALL' }), r9 = og.rows.find(r => r.playerId === 'p9');
  assert.strictEqual(r9.total, p9own.awardPoints, 'only the main division counts'); assert.strictEqual(r9.cells[1].points, p9own.awardPoints);
  assert.strictEqual(E.leagueStatsFor(w.s, 'p9', {}).played, 14, 'but both days are in his match stats');
  assert.strictEqual(E.leagueStatsFor(w.s, 'p9', {}).subPoints, 0);
});

test('a replaced player takes the last place; with two out, the one whose replacement finished lower is last', () => {
  for (const [r1, r2] of [['p25', 'p26'], ['p26', 'p25']]) {
    const w = setup13();
    const wk = playDay(w, w.A, 1, 1, [{ place: 'p3', rep: r1 }, { place: 'p5', rep: r2 }]);
    const rows = rowsOf(w, wk), subs = rows.filter(r => r.kind === 'SUB').sort((a, b) => b.dayPosition - a.dayPosition);
    const lastId = subs[0].forId, secondId = subs[1].forId;           // replaced by the worse / the better finisher
    assert.strictEqual(rows.find(r => r.playerId === lastId && r.kind === 'MEMBER').awardPosition, 8);
    assert.strictEqual(rows.find(r => r.playerId === secondId && r.kind === 'MEMBER').awardPosition, 7);
    assert.strictEqual(rows.find(r => r.playerId === lastId && r.kind === 'MEMBER').weekPosition, 8);
    assert.strictEqual(rows.find(r => r.playerId === secondId && r.kind === 'MEMBER').weekPosition, 7);
    assert.strictEqual(rows.find(r => r.playerId === lastId && r.kind === 'MEMBER').awardPoints, 41);
    assert.strictEqual(rows.find(r => r.playerId === secondId && r.kind === 'MEMBER').awardPoints, 42);
    assert.strictEqual(rows.find(r => r.playerId === lastId && r.kind === 'MEMBER').played, 0, 'the replaced player did not play');
    // the others move up on the weekly ranking: 1..6, ordered by what they did that day
    const played = rows.filter(r => r.kind === 'MEMBER' && !r.out).sort((a, b) => a.weekPosition - b.weekPosition);
    assert.deepStrictEqual(played.map(r => r.weekPosition), [1, 2, 3, 4, 5, 6]);
    for (let i = 1; i < played.length; i++) assert(played[i - 1].dayPosition < played[i].dayPosition);
    // the overall ranking uses the forced positions for the two replaced players
    const og = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'OVERALL' });
    assert.strictEqual(og.rows.find(r => r.playerId === lastId).cells[1].points, 41); assert(og.rows.find(r => r.playerId === lastId).cells[1].forced);
    assert.strictEqual(og.rows.find(r => r.playerId === secondId).cells[1].points, 42);
    assert.strictEqual(E.divisionRanking(w.s, div(w.s, w.A, 1).id, 1)[7].playerId, lastId);
  }
});
test('adjustment example: a sub in the middle of the raw result is removed, everybody moves up, the absent player is at the bottom', () => {
  let middle = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const w = setup13(), sc = (m, i) => (i * seed * 7 + seed) % 6;
    const wk = playDay(w, w.A, 1, 1, [{ place: 'p6', rep: 'p25' }], sc);          // F (p6) is absent, K (p25) is a sub
    const rows = rowsOf(w, wk), K = rows.find(r => r.playerId === 'p25'), F = rows.find(r => r.playerId === 'p6');
    const raw = rows.filter(r => r.dayPosition).sort((a, b) => a.dayPosition - b.dayPosition);      // raw order, K included
    assert.strictEqual(raw.length, 8); assert.strictEqual(K.kind, 'SUB');
    assert.strictEqual(K.awardPoints, 48 - (K.dayPosition - 1), 'K keeps the points of his raw finishing position');
    if (K.dayPosition >= 2 && K.dayPosition <= 7) middle++;
    // main table: raw order without K, then F at the bottom, paid 48..41 in that order
    const expected = raw.filter(r => r.playerId !== 'p25').map(r => r.playerId).concat(['p6']);
    const main = E.divisionRanking(w.s, div(w.s, w.A, 1).id, 1);
    assert.deepStrictEqual(main.map(r => r.playerId), expected); assert(!main.some(r => r.playerId === 'p25'));
    assert.deepStrictEqual(main.map(r => r.awardPoints), [48, 47, 46, 45, 44, 43, 42, 41]);
    assert.strictEqual(F.awardPoints, 41); assert.strictEqual(F.awardPosition, 8);
    // K is only in the Sub Ranking, with those points
    assert.strictEqual(E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'SUB' }).rows.find(r => r.playerId === 'p25').total, K.awardPoints);
    assert(!E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'OVERALL' }).rows.some(r => r.playerId === 'p25'));
  }
  assert(middle > 5, 'the sub finished in the middle in several runs (' + middle + ')');
});
test('a replacement from another division also leaves the main table and only orders the absent players', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const w = setup13(), sc = (m, i) => (i * seed * 5 + 2 * seed) % 6;
    playDay(w, w.A, 2, 1, [], sc);                                               // p9 plays his own Div 2 day
    const wk = playDay(w, w.A, 1, 1, [{ place: 'p3', rep: 'p9' }, { place: 'p4', rep: 'p25' }], sc);
    const rows = rowsOf(w, wk), g = rows.find(r => r.playerId === 'p9' && r.kind === 'GUEST'), k = rows.find(r => r.playerId === 'p25');
    assert.strictEqual(g.awardPoints, 0);
    const main = E.divisionRanking(w.s, div(w.s, w.A, 1).id, 1);
    assert.deepStrictEqual(main.map(r => r.awardPoints), [48, 47, 46, 45, 44, 43, 42, 41]);
    // the absent player whose replacement finished lower is last
    const lastForId = g.dayPosition > k.dayPosition ? 'p3' : 'p4';
    assert.strictEqual(main[7].playerId, lastForId);
    assert.strictEqual(main[6].playerId, lastForId === 'p3' ? 'p4' : 'p3');
  }
});
test('an absent player nobody replaced is below every replaced player', () => {
  const w = setup13(), d1 = div(w.s, w.A, 1), wk = E.weeksOf(w.s, d1.id)[0];
  assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  const en = E.entriesOfWeek(w.s, wk.id), e3 = en.find(x => x.playerId === 'p3'), e5 = en.find(x => x.playerId === 'p5');
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: e5.id, confirmed: 'NO', replacementId: 'p25' }).ok);
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: e3.id, confirmed: 'NO' }).ok);
  en.filter(x => ![e3.id, e5.id].includes(x.id)).forEach(x => w.act(ORG, 'setLeagueAttendance', { entryId: x.id, confirmed: 'YES' }));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id, allowShort: true }).ok); finishWeek(w, wk);
  const rows = rowsOf(w, wk); assert.strictEqual(rows.find(r => r.playerId === 'p3').awardPosition, 8); assert.strictEqual(rows.find(r => r.playerId === 'p5').awardPosition, 7);
});

test('a sub player assigned to a division becomes a normal league player and leaves the sub list', () => {
  const w = setup13(), d2 = div(w.s, w.A, 2);
  assert(w.s.leagueMembers.filter(m => m.kind === 'REPLACEMENT').every(m => m.divisionId === ''), 'subs belong to no division');
  assert(!w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p1' }).ok, 'a division player cannot also be a sub');
  const wk = playDay(w, w.A, 1, 1, [{ place: 'p1', rep: 'p25' }]);
  const subPts = rowsOf(w, wk).find(r => r.playerId === 'p25').awardPoints;
  // make room in Div 2 and assign the sub
  w.act(ORG, 'removeLeagueMember', { leagueId: w.A.id, playerId: 'p16' }); w.act(ORG, 'removeLeagueMember', { leagueId: w.A.id, playerId: 'p9' });
  const r = w.act(ORG, 'addLeagueMember', { leagueId: w.A.id, divisionId: d2.id, playerId: 'p25' }); assert(r.ok, r.error); assert.strictEqual(r.promotedFromSub, true);
  assert(!w.s.leagueMembers.some(m => m.playerId === 'p25' && m.kind === 'REPLACEMENT'), 'removed from the sub list for good');
  assert(w.s.leagueMembers.some(m => m.playerId === 'p25' && m.kind === 'MEMBER' && m.divisionId === d2.id));
  assert(!E.replacementPool(w.s, w.A.id).some(m => m.playerId === 'p25'));
  assert(!E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'SUB' }).rows.some(x => x.playerId === 'p25'), 'no longer in the Sub Ranking');
  assert(E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'OVERALL' }).rows.some(x => x.playerId === 'p25'), 'now in the overall ranking');
  assert(!w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p25' }).ok, 'cannot become a sub again while a main player');
  // the sub points of the days he played as a sub are kept when that day is recalculated
  const m = E.leagueMatchesOfWeek(w.s, wk.id)[0]; assert(w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: m.homeScore }).ok);
  assert.strictEqual(rowsOf(w, wk).find(x => x.playerId === 'p25').kind, 'SUB'); assert(subPts >= 0);
  assert.strictEqual(E.leagueStatsFor(w.s, 'p25', {}).subPoints > 0 || subPts === 0, true);
});

test('ranking grid: Player | Week 1..N points | Total overall points; division, overall (1-24) and sub views', () => {
  const w = setup13();
  playDay(w, w.A, 1, 1, [{ place: 'p1', rep: 'p25' }]); playDay(w, w.A, 2, 1, []); playDay(w, w.A, 3, 1, []);
  playDay(w, w.A, 1, 2, []);
  const dg = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'DIVISION', divisionId: div(w.s, w.A, 1).id });
  assert.strictEqual(dg.weeks, 9); assert.strictEqual(dg.rows.length, 8);
  dg.rows.forEach(r => { assert.strictEqual(r.total, (r.cells[1] ? r.cells[1].points : 0) + (r.cells[2] ? r.cells[2].points : 0)); assert(r.cells[3] === undefined); });
  assert.deepStrictEqual(dg.rows.map(r => r.rank), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (let i = 1; i < dg.rows.length; i++) assert(dg.rows[i - 1].total >= dg.rows[i].total);
  const og = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'OVERALL' });
  assert.strictEqual(og.rows.length, 24); assert.deepStrictEqual(og.rows.map(r => r.rank), Array.from({ length: 24 }, (_, i) => i + 1));
  for (let i = 1; i < og.rows.length; i++) assert(og.rows[i - 1].total >= og.rows[i].total);
  // a Div 2 player who won his day (39) cannot beat the leader of Div 1 after two weeks
  assert.strictEqual(og.rows[0].divisionName, 'Div 1'); assert(og.rows[0].total >= 41 + 41);
  // the grid has one column per week of the league
  assert.strictEqual(E.leagueRankingGrid(w.s, { leagueId: w.B.id, scope: 'OVERALL' }).weeks, 9);
  // the division standing carries the total of the ranking points; week 3 loads it as "last position"
  const d1 = div(w.s, w.A, 1), top = E.divisionRanking(w.s, d1.id, 2).find(r => r.position === 1);
  assert.strictEqual(top.position, 1); assert.strictEqual(top.totalAward, dg.rows[0].total);
  // the dashboard hands the same grids to the screen
  const dash = E.leagueDashboard(w.s, 'p5', { leagueId: w.A.id }); assert(dash.canOverall); assert.strictEqual(dash.overall.rows.length, 24); assert.strictEqual(dash.grid.rows.length, 8);
});

test('sub ranking and sub points are only visible to organizers and to the sub himself', () => {
  const w = setup13();
  playDay(w, w.A, 1, 1, [{ place: 'p1', rep: 'p25' }]);
  const member = E.leagueStateFor(w.s, 'p5'), sub = E.leagueStateFor(w.s, 'p25');
  assert(member.leagueRankings.length > 0 && member.leagueRankings.every(r => r.kind === 'MEMBER'), 'members never receive sub lines');
  assert(!member.leagueMembers.some(m => m.kind === 'REPLACEMENT'));
  assert(sub.leagueRankings.some(r => r.playerId === 'p25' && r.kind === 'SUB')); assert(sub.leagueRankings.filter(r => r.kind === 'SUB').every(r => r.playerId === 'p25'));
  assert.strictEqual(E.leagueDashboard(w.s, 'p25', { leagueId: w.A.id }).canOverall, false); assert.strictEqual(E.leagueDashboard(w.s, 'p25', { leagueId: w.A.id }).overall, null);
  assert(E.leagueDashboard(w.s, 'p25', { leagueId: w.A.id }).mySubPoints > 0);
  assert.strictEqual(E.leagueStateFor(w.s, 'p30').leagueRankings.length, 0);
  assert.strictEqual(E.leagueStateFor(w.s, 'org1', 'organizer').leagueRankings.length, w.s.leagueRankings.length);
  // a replaced player's points show on his own profile and in his history
  const h = E.leagueHistory(w.s, 'p1')[0]; assert.strictEqual(h.weeks[0].out, true); assert.strictEqual(h.weeks[0].awardPoints, 41);
  assert.strictEqual(E.careerStatsFor(w.s, 'p1').leaguePoints, 41);
  const hs = E.leagueHistory(w.s, 'p25').find(x => x.asReplacement); assert.strictEqual(hs.weeks[0].sub, true); assert(hs.weeks[0].awardPoints > 0);
});


test('dashboard league cards: only active leagues the player is in (member or sub); nothing for strangers', () => {
  const w = setup13();
  const c1 = E.leagueCardsFor(w.s, 'p1');
  assert.strictEqual(c1.length, 1); assert.strictEqual(c1[0].name, 'League A'); assert.strictEqual(c1[0].role, 'MEMBER'); assert.strictEqual(c1[0].divisionName, 'Div 1');
  assert.strictEqual(c1[0].categoryLabel, 'Mixed'); assert(c1[0].date && c1[0].status.indexOf('Week') === 0);
  assert.strictEqual(E.leagueCardsFor(w.s, 'p25').length, 0, 'a sub sees the league only once he is assigned to a league day');
  playDay(w, w.A, 1, 1, [{ place: 'p1', rep: 'p25' }]);
  const sub = E.leagueCardsFor(w.s, 'p25'); assert.strictEqual(sub.length, 1); assert.strictEqual(sub[0].role, 'SUB'); assert.strictEqual(sub[0].divisionName, 'Sub player');
  assert.strictEqual(E.leagueCardsFor(w.s, 'p30').length, 0, 'a player in no league gets no card');
  w.A.status = 'closed'; assert.strictEqual(E.leagueCardsFor(w.s, 'p1').length, 0, 'finished leagues are not shown');
});


// ---------------------------------------------------------------- v19: waiting list, promotion / demotion
const rankIds = (w, l, n, weekNo) => E.divisionRanking(w.s, div(w.s, l, n).id, weekNo).map(r => r.playerId);
function week1AllDivisions() {
  const w = setup13();
  [1, 2, 3].forEach(n => playDay(w, w.A, n, 1, []));
  return w;
}
test('v19: promotion / demotion defaults per division (League A and B) and the settings validation', () => {
  const w = world();
  [w.A, w.B].forEach(l => assert.deepStrictEqual(E.divisionsOfLeague(w.s, l.id).map(d => [d.promote, d.demote]), [[0, 2], [2, 3], [3, 4]]));
  const d = E.divisionsOfLeague(w.s, w.A.id);
  assert.match(w.act(ORG, 'setLeagueMovement', { leagueId: w.A.id, divisions: [{ divisionId: d[0].id, demote: 3 }] }).error, /must match/);
  assert.match(w.act(ORG, 'setLeagueMovement', { leagueId: w.A.id, divisions: [{ divisionId: d[0].id, promote: 1 }] }).error, /top division/);
  assert.match(w.act(ORG, 'setLeagueMovement', { leagueId: w.A.id, divisions: [{ divisionId: d[2].id, demote: 'x' }] }).error, /whole numbers/);
  assert(w.act(ORG, 'setLeagueMovement', { leagueId: w.A.id, divisions: [{ divisionId: d[0].id, demote: 1 }, { divisionId: d[1].id, promote: 1 }, { divisionId: d[2].id, demote: 2 }] }).ok);
  assert.deepStrictEqual(E.divisionsOfLeague(w.s, w.A.id).map(x => [x.promote, x.demote]), [[0, 1], [1, 3], [3, 2]].map((x, i) => i === 1 ? [1, 3] : i === 2 ? [3, 2] : x));
  assert.strictEqual(E.runAction(w.s, { userId: 'p1', role: 'player' }, 'setLeagueMovement', { leagueId: w.A.id, divisions: [] }).ok, false);
});
test('v19: waiting list - only by removal from a division or the sub list, separate from both, ordered, unlimited', () => {
  const w = world(); fill(w, w.A, 1, 1);
  assert(w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p25' }).ok);
  const m1 = E.membersOfDivision(w.s, div(w.s, w.A, 1).id), sub = E.replacementPool(w.s, w.A.id)[0];
  assert(w.act(ORG, 'removeLeagueMember', { memberId: m1[0].id }).ok);
  assert(w.act(ORG, 'removeLeagueReplacement', { memberId: sub.id }).ok);
  assert(w.act(ORG, 'removeLeagueMember', { memberId: m1[1].id }).ok);
  assert.deepStrictEqual(E.waitingOf(w.s, w.A.id).map(m => m.playerId), ['p1', 'p25', 'p2']);       // in the order they were removed
  assert.strictEqual(E.membersOfDivision(w.s, div(w.s, w.A, 1).id).length, 6);
  assert.strictEqual(E.replacementPool(w.s, w.A.id).length, 0);
  assert.match(w.act(ORG, 'addLeagueReplacement', { leagueId: w.A.id, playerId: 'p1' }).error, /waiting list/);
  // leaving the league for good
  const m3 = E.membersOfDivision(w.s, div(w.s, w.A, 1).id)[0];
  assert(w.act(ORG, 'removeLeagueMember', { memberId: m3.id, toWaiting: false }).ok);
  assert(!E.leagueOfPlayer(w.s, w.A.id, m3.playerId).length);
  // many players, still ordered
  for (let i = 27; i <= 30; i++) { assert(w.act(ORG, 'addLeagueMember', { leagueId: w.A.id, divisionId: div(w.s, w.A, 3).id, playerId: 'p' + i }).ok); }
  E.membersOfDivision(w.s, div(w.s, w.A, 3).id).forEach(m => w.act(ORG, 'removeLeagueMember', { memberId: m.id }));
  assert.strictEqual(E.waitingOf(w.s, w.A.id).length, 7);
  assert.strictEqual(E.waitingPosition(w.s, w.A.id, 'p27'), 4);
  // promoting a waiting player to a division removes him from the list
  const r = w.act(ORG, 'addLeagueMember', { leagueId: w.A.id, divisionId: div(w.s, w.A, 1).id, playerId: 'p25' }); assert(r.ok && r.promotedFromWaiting);
  assert(!E.waitingOf(w.s, w.A.id).some(m => m.playerId === 'p25'));
  assert(w.act(ORG, 'removeLeagueWaiting', { leagueId: w.A.id, playerId: 'p2' }).ok); assert.strictEqual(E.waitingPosition(w.s, w.A.id, 'p2'), 0);
  // nobody is ever in two lists of the same league
  w.s.leagueMembers.push({ id: 'dup', leagueId: w.A.id, divisionId: '', playerId: 'p25', kind: 'WAITING', joinedOn: '', seed: 99 }); E.normalise(w.s);
  assert(!w.s.leagueMembers.some(m => m.id === 'dup'));
});
test('v19: weekly promotion / demotion mapping (Div 1 <-> 2 <-> 3) and Div 3 demotion to the waiting list', () => {
  const w = week1AllDivisions();
  const r1 = rankIds(w, w.A, 1, 1), r2 = rankIds(w, w.A, 2, 1), r3 = rankIds(w, w.A, 3, 1);
  // before the next day is opened the markers show who goes up and who goes down
  const mk1 = E.movementMarks(w.s, div(w.s, w.A, 1).id, 1), mk2 = E.movementMarks(w.s, div(w.s, w.A, 2).id, 1), mk3 = E.movementMarks(w.s, div(w.s, w.A, 3).id, 1);
  assert.deepStrictEqual(Object.keys(mk1).sort(), [r1[6], r1[7]].sort()); assert(Object.values(mk1).every(v => v === 'DOWN'));
  assert.deepStrictEqual([mk2[r2[0]], mk2[r2[1]], mk2[r2[5]], mk2[r2[7]], mk2[r2[3]]], ['UP', 'UP', 'DOWN', 'DOWN', undefined]);
  assert.deepStrictEqual([mk3[r3[0]], mk3[r3[2]], mk3[r3[3]], mk3[r3[4]], mk3[r3[7]]], ['UP', 'UP', undefined, 'OUT', 'OUT']);
  const o = w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2 }); assert(o.ok, o.error);
  assert.strictEqual(w.A.movedWeek, 2);
  const at = (n) => E.entriesOfWeek(w.s, E.weeksOf(w.s, div(w.s, w.A, n).id)[1].id).sort((a, b) => a.lastPosition - b.lastPosition).map(e => e.playerId);
  // Div 1: first six stay, then 1st and 2nd of Div 2 become 7th and 8th
  assert.deepStrictEqual(at(1), r1.slice(0, 6).concat(r2[0], r2[1]));
  // Div 2: 7th, 8th of Div 1 are 1st, 2nd; the middle three stay; 1st-3rd of Div 3 are 6th-8th
  assert.deepStrictEqual(at(2), [r1[6], r1[7]].concat(r2.slice(2, 5), r3.slice(0, 3)));
  // Div 3: 6th-8th of Div 2 are 1st-3rd; the 4th of Div 3 stays; the bottom four are out
  assert.deepStrictEqual(at(3), r2.slice(5).concat(r3[3]));
  assert.deepStrictEqual(E.waitingOf(w.s, w.A.id).map(m => m.playerId), r3.slice(4));               // bottom of the waiting list, in ranking order
  assert.strictEqual(E.membersOfDivision(w.s, div(w.s, w.A, 3).id).length, 4);
  // applied once
  assert.match(w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2 }).error, /already open/);
  // the markers of week 1 are still shown after the move; the ranking and statistics carry over
  assert.strictEqual(E.movementMarks(w.s, div(w.s, w.A, 1).id, 1)[r1[7]], 'DOWN');
  const g = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'OVERALL' });
  assert.strictEqual(g.rows.length, 24);
  const row = pid => g.rows.find(x => x.playerId === pid);
  assert.strictEqual(row(r1[7]).cells[1].points, E.leagueAwardPoints(w.s, w.A, div(w.s, w.A, 1), 8));
  assert.strictEqual(row(r3[7]).divisionName, 'Waiting list');
  assert.strictEqual(row(r2[0]).divisionName, div(w.s, w.A, 1).name);
});
test('v19: next day is not opened before every division finished; skipMovement opens it without moving anyone', () => {
  const w = setup13(); playDay(w, w.A, 1, 1, []); playDay(w, w.A, 2, 1, []);
  const wk3 = E.weeksOf(w.s, div(w.s, w.A, 3).id)[0]; assert.strictEqual(wk3.status, 'SCHEDULED');
  const before = JSON.stringify(w.s.leagueMembers.map(m => [m.playerId, m.divisionId]));
  assert.match(w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2 }).error, /Finish league day 1/);
  assert.strictEqual(JSON.stringify(w.s.leagueMembers.map(m => [m.playerId, m.divisionId])), before);
  assert(w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2, skipMovement: true }).ok);
  assert.strictEqual(JSON.stringify(w.s.leagueMembers.map(m => [m.playerId, m.divisionId])), before);
  assert.strictEqual(E.waitingOf(w.s, w.A.id).length, 0);
});
test('v19: waiting list players - refill from the list, replace as guests, see the league, stats count', () => {
  const w = week1AllDivisions();
  const r3 = rankIds(w, w.A, 3, 1), out = r3.slice(4);
  w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2 });
  const d3 = div(w.s, w.A, 3), wk = E.weeksOf(w.s, d3.id)[1];
  // a waiting player is offered as a replacement (no league points, like any guest)
  const first = E.entriesOfWeek(w.s, wk.id)[0], opt = E.replacementOptions(w.s, first.id).find(o => o.id === out[0]);
  assert(opt && opt.group === 'WAITING' && opt.earnsPoints === false);
  // he sees the league, with his place on the waiting list
  const dash = E.leagueDashboard(w.s, out[1], {});
  assert(dash.league && dash.waiting && dash.waiting.position === 2 && dash.waiting.total === 4);
  const cards = E.leagueCardsFor(w.s, out[1]); assert.strictEqual(cards.length, 1); assert.strictEqual(cards[0].role, 'WAITING'); assert.match(cards[0].divisionName, /Waiting list/);
  assert.strictEqual(E.leagueStateFor(w.s, out[1], 'player').leagueMembers.filter(m => m.kind === 'WAITING').length, 1);      // only his own line
  // replacement play counts in the career statistics
  E.entriesOfWeek(w.s, wk.id).forEach(e => assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok));
  const e1 = E.entriesOfWeek(w.s, wk.id)[0]; assert(w.act(ORG, 'setLeagueAttendance', { entryId: e1.id, confirmed: 'NO', replacementId: out[0] }).ok);
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok); finishWeek(w, wk);
  assert(E.careerStatsFor(w.s, out[0]).leagueMatches > 4);     // 4 in Div 3 on day 1 + the replacement matches
  // refill Div 3 from the waiting list, in order; only the free places
  const fill4 = w.act(ORG, 'fillDivisionFromWaiting', { divisionId: d3.id }); assert(fill4.ok, fill4.error); assert.strictEqual(fill4.added, 4);
  assert.strictEqual(E.membersOfDivision(w.s, d3.id).length, 8); assert.strictEqual(E.waitingOf(w.s, w.A.id).length, 0);
  assert.match(w.act(ORG, 'fillDivisionFromWaiting', { divisionId: d3.id }).error, /full/);
});
test('v19: a player who is in no list of the league cannot be put on the waiting list directly', () => {
  const w = world();
  assert.strictEqual(typeof E.runAction(w.s, ORG, 'addLeagueWaiting', { leagueId: w.A.id, playerId: 'p1' }).ok, 'boolean');
  assert.strictEqual(E.runAction(w.s, ORG, 'addLeagueWaiting', { leagueId: w.A.id, playerId: 'p1' }).ok, false);
  assert.strictEqual(E.waitingOf(w.s, w.A.id).length, 0);
});

test('v19: after promotion / demotion every division grid lists each current player once, and totals carry over', () => {
  const w = week1AllDivisions();
  const r1 = rankIds(w, w.A, 1, 1), r2 = rankIds(w, w.A, 2, 1);
  assert(w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2 }).ok);
  [1, 2, 3].forEach(n => {
    const d = div(w.s, w.A, n), g = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'DIVISION', divisionId: d.id });
    const members = E.membersOfDivision(w.s, d.id).map(m => m.playerId).sort();
    assert.deepStrictEqual(g.rows.map(r => r.playerId).sort(), members);                 // no former members, no duplicates
    assert.strictEqual(new Set(g.rows.map(r => r.playerId)).size, g.rows.length);
  });
  // a promoted player brings his week 1 points into the new division's grid
  const g1 = E.leagueRankingGrid(w.s, { leagueId: w.A.id, scope: 'DIVISION', divisionId: div(w.s, w.A, 1).id });
  const up = g1.rows.find(r => r.playerId === r2[0]);
  assert.strictEqual(up.cells[1].points, E.leagueAwardPoints(w.s, w.A, div(w.s, w.A, 2), 1)); assert.strictEqual(up.total, up.cells[1].points);
  // play day 2: the season totals of the ranking rows continue from the points earned in the other division
  [1, 2, 3].forEach(n => playDay(w, w.A, n, 2, []));
  const row = E.divisionRanking(w.s, div(w.s, w.A, 1).id, 2).find(r => r.playerId === r2[0]);
  assert.strictEqual(row.totalAward, up.cells[1].points + row.awardPoints);
  assert(!r1.includes(r2[0]));
});

test('v19b: duplicate lines are impossible (same ids) and old duplicates are cleaned; rebuild applies a missed promotion / demotion', () => {
  const w = week1AllDivisions();
  const r1 = rankIds(w, w.A, 1, 1), r2 = rankIds(w, w.A, 2, 1);
  // a day opened "the old way": no movement, then a repeated open and a stray duplicate line
  assert(w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2, skipMovement: true }).ok);
  const wk = E.weeksOf(w.s, div(w.s, w.A, 1).id)[1], first = E.entriesOfWeek(w.s, wk.id)[0];
  w.s.leagueEntries.push(Object.assign({}, first, { id: 'le_stray' })); first.confirmed = 'YES';
  assert.deepStrictEqual(E.duplicateLeagueRows(w.s).leagueEntries, ['le_stray']);
  E.normalise(w.s); assert.strictEqual(E.entriesOfWeek(w.s, wk.id).length, 8);
  assert(E.entriesOfWeek(w.s, wk.id).find(e => e.playerId === first.playerId).confirmed === 'YES');      // the line with the answer is kept
  assert.match(w.act(ORG, 'openLeagueWeek', { leagueId: w.A.id, weekNo: 2 }).error, /already open/);
  assert.strictEqual(new Set(w.s.leagueEntries.map(e => e.id)).size, w.s.leagueEntries.length);
  // the missed movement is applied by the rebuild; lists are complete, answers cleared, nobody twice
  assert.strictEqual(w.A.movementWeek, 0);
  const rb = w.act(ORG, 'rebuildLeagueDay', { leagueId: w.A.id, weekNo: 2 }); assert(rb.ok, rb.error);
  assert.strictEqual(w.A.movementWeek, 2);
  const at = n => E.entriesOfWeek(w.s, E.weeksOf(w.s, div(w.s, w.A, n).id)[1].id).sort((a, b) => a.lastPosition - b.lastPosition);
  assert.deepStrictEqual(at(1).map(e => e.playerId), r1.slice(0, 6).concat(r2[0], r2[1]));
  assert.deepStrictEqual(at(1).map(e => e.lastPosition), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert(at(1).every(e => e.confirmed === ''));
  [1, 2, 3].forEach(n => { const ids = at(n).map(e => e.playerId); assert.strictEqual(new Set(ids).size, ids.length); });
  assert.strictEqual(E.waitingOf(w.s, w.A.id).length, 4);
  // rebuilding again does not move anybody a second time
  const before = JSON.stringify(w.s.leagueMembers.map(m => [m.playerId, m.divisionId, m.kind]).sort());
  assert(w.act(ORG, 'rebuildLeagueDay', { leagueId: w.A.id, weekNo: 2 }).ok);
  assert.strictEqual(JSON.stringify(w.s.leagueMembers.map(m => [m.playerId, m.divisionId, m.kind]).sort()), before);
  assert.deepStrictEqual(at(1).map(e => e.playerId), r1.slice(0, 6).concat(r2[0], r2[1]));
  // not after the matches exist
  const wk1 = E.weeksOf(w.s, div(w.s, w.A, 1).id)[1]; E.entriesOfWeek(w.s, wk1.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk1.id }).ok);
  assert.match(w.act(ORG, 'rebuildLeagueDay', { leagueId: w.A.id, weekNo: 2 }).error, /Matches already exist/);
});

test('v20: player league info - roles, divisions, overall ranking, past weeks (own matches only), Ladies-only gate', () => {
  const w = world(); const L1 = div(w.s, w.L, 1);
  for (let i = 1; i <= 8; i++) assert(w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: L1.id, playerId: 'p' + i }).ok);
  assert(w.act(ORG, 'addLeagueReplacement', { leagueId: w.L.id, playerId: 'p18' }).ok);
  w.s.leagueMembers.push({ id: 'wt19', leagueId: w.L.id, divisionId: '', playerId: 'p19', kind: 'WAITING', joinedOn: '', seed: 1 }); E.normalise(w.s);
  const wk = E.weeksOf(w.s, L1.id)[0]; w.act(ORG, 'openLeagueWeek', { weekId: wk.id });
  const es = E.entriesOfWeek(w.s, wk.id); es.filter(e => e.playerId !== 'p1').forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  w.act(ORG, 'setLeagueAttendance', { entryId: es.find(e => e.playerId === 'p1').id, replacementId: 'p18' });
  w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }); finishWeek(w, wk);
  // gate: Ladies players only (member, sub, waiting); League A players and outsiders get "stay tuned"
  ['p2', 'p18'].forEach(id => assert(E.leagueOpenForPlayer(w.s, id), id));
  assert(!E.leagueOpenForPlayer(w.s, 'p30'));
  fill(w, w.A, 1, 21); assert(!E.leagueOpenForPlayer(w.s, 'p21'), 'League A only');
  // member: current division, overall ranking, own matches in the past weeks
  const m = E.leaguePlayerInfo(w.s, 'p2', w.L.id); assert.strictEqual(m.role, 'MEMBER'); assert.strictEqual(m.currentDivision, L1.name); assert(m.overall && m.overall.rank >= 1);
  assert.strictEqual(m.weeks.length, 1); assert.strictEqual(m.weeks[0].matches.length, 7); assert(m.weeks[0].matches.every(x => x.mine));
  // sub: own matches and sub points only, no division / overall ranking, cannot see other matches
  const sub = E.leaguePlayerInfo(w.s, 'p18', w.L.id); assert.strictEqual(sub.role, 'SUB'); assert.strictEqual(sub.overall, null); assert.strictEqual(sub.currentDivision, '');
  assert.strictEqual(sub.weeks[0].matches.length, 7); assert(sub.weeks[0].asSub); assert(sub.stats.subPoints > 0); assert.strictEqual(sub.stats.leaguePoints, 0);
  assert.strictEqual(E.leagueStateFor(w.s, 'p18').leagueMatches.length, 7);
  // waiting list: registered (league visible), no division, no matches, nothing to browse
  const wt = E.leaguePlayerInfo(w.s, 'p19', w.L.id); assert.strictEqual(wt.role, 'WAITING'); assert.strictEqual(wt.overall, null); assert.strictEqual(wt.weeks.length, 0); assert.strictEqual(wt.stats.played, 0);
  const ws = E.leagueStateFor(w.s, 'p19'); assert.strictEqual(ws.leagues.length, 1); assert.strictEqual(ws.leagueDivisions.length, 0); assert.strictEqual(ws.leagueMatches.length, 0); assert.strictEqual(ws.leagueRankings.length, 0);
});

test('v21: Ladies Beginners League week 1 -> 2: promotion / demotion, also while the lower divisions are still empty', () => {
  // full: Div 1-3 with 8 players each
  let w = world(); for (let i = 31; i <= 34; i++) w.s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'FEMALE', role: 'player', level: 'C', preferredSide: 'LEFT' });
  const ids = []; for (let i = 1; i <= 20; i++) ids.push('p' + i); ids.push('p31', 'p32', 'p33', 'p34');
  [1, 2, 3].forEach((n, j) => { for (let i = 0; i < 8; i++) assert(w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: div(w.s, w.L, n).id, playerId: ids[j * 8 + i] }).ok); });
  [1, 2, 3].forEach(n => playDay(w, w.L, n, 1, []));
  const plan = E.leagueMovementPlan(w.s, w.L, 1); assert(plan.ready);
  assert.deepStrictEqual(plan.divisions.map(x => [x.up.length, x.down.length, x.out.length]), [[0, 2, 0], [2, 3, 0], [3, 0, 4]]);   // League defaults apply to the Ladies league too
  assert(w.act(ORG, 'openLeagueWeek', { leagueId: w.L.id, weekNo: 2 }).ok);
  const d1 = E.membersOfDivision(w.s, div(w.s, w.L, 1).id).length; assert.strictEqual(d1, 8);
  assert.strictEqual(E.waitingOf(w.s, w.L.id).length, 4);
  // sparse: only Div 1 is filled, Div 2 / 3 are empty -> the bottom two of Div 1 move down to Div 2
  w = world(); for (let i = 1; i <= 8; i++) assert(w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: div(w.s, w.L, 1).id, playerId: 'p' + i }).ok);
  const wk = playDay(w, w.L, 1, 1, []);
  const marks = E.movementMarks(w.s, div(w.s, w.L, 1).id, 1); assert.strictEqual(Object.values(marks).filter(x => x === 'DOWN').length, 2, 'red markers shown for the demoted');
  const bottom = Object.keys(marks);
  assert(w.act(ORG, 'openLeagueWeek', { leagueId: w.L.id, weekNo: 2 }).ok);
  assert.strictEqual(E.membersOfDivision(w.s, div(w.s, w.L, 1).id).length, 6); assert.strictEqual(E.membersOfDivision(w.s, div(w.s, w.L, 2).id).length, 2);
  bottom.forEach(id => assert.strictEqual(E.membersOfDivision(w.s, div(w.s, w.L, 2).id).some(m => m.playerId === id), true));
  assert.strictEqual(E.entriesOfWeek(w.s, E.weeksOf(w.s, div(w.s, w.L, 2).id)[1].id).length, 2, 'week 2 lists exist for the receiving division');
});

test('v21: alerts live 24 hours and are then deleted (all kinds), new alerts carry a UTC timestamp', () => {
  const w = world(); const L1 = div(w.s, w.L, 1);
  for (let i = 1; i <= 8; i++) w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: L1.id, playerId: 'p' + i });
  w.act(ORG, 'openLeagueWeek', { weekId: E.weeksOf(w.s, L1.id)[0].id });
  const mine = E.alertsFor(w.s, 'p1'); assert(mine.length >= 1); assert.match(mine[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  // age everything by 25 hours: nothing is shown any more, and the stored rows are removed on the next load
  const old = new Date(Date.now() - 25 * 3600 * 1000).toISOString().slice(0, 19) + 'Z';
  w.s.alerts.forEach(a => { a.at = old; });
  assert.strictEqual(E.alertsFor(w.s, 'p1').length, 0); assert.strictEqual(E.unreadCountFor(w.s, 'p1'), 0); assert.strictEqual(E.adminAlerts(w.s).length, 0);
  E.normalise(w.s); assert.strictEqual(w.s.alerts.length, 0);
  // a fresh one (23 h) stays
  w.s.alerts.push({ id: 'x', audience: 'PLAYER', userId: 'p1', kind: 'STATUS', title: 't', body: 'b', at: new Date(Date.now() - 23 * 3600 * 1000).toISOString().slice(0, 19) + 'Z', isRead: false, tournamentId: '', matchId: '' });
  E.normalise(w.s); assert.strictEqual(E.alertsFor(w.s, 'p1').length, 1);
});

test('v21: History lists ongoing and past leagues / tournaments, no future ones; players see only their own', () => {
  const w = world(); const L1 = div(w.s, w.L, 1), today = E.todayIso();
  for (let i = 1; i <= 8; i++) w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: L1.id, playerId: 'p' + i });
  w.act(ORG, 'addLeagueReplacement', { leagueId: w.L.id, playerId: 'p18' });
  w.s.leagues.forEach(l => { l.startDate = E.addDays(today, -7); });
  const wk = E.weeksOf(w.s, L1.id)[0]; w.s.leagueWeeks.filter(x => x.leagueId === w.L.id).forEach((x, n) => { x.date = E.addDays(today, -7 + 7 * n); });
  w.act(ORG, 'openLeagueWeek', { weekId: wk.id }); const es = E.entriesOfWeek(w.s, wk.id);
  es.slice(1).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' })); w.act(ORG, 'setLeagueAttendance', { entryId: es[0].id, replacementId: 'p18' });
  w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }); finishWeek(w, wk);
  let h = E.historyIndex(w.s, 'p2'); assert.deepStrictEqual(h.ongoing.map(x => x.name), ['Ladies Beginners League']); assert.strictEqual(h.past.length, 0);
  assert.strictEqual(E.historyIndex(w.s, 'p18').ongoing.length, 1, 'a sub sees the league he played in');
  assert.strictEqual(E.historyIndex(w.s, 'p30').ongoing.length, 0, 'someone who is not in a league sees nothing');
  assert.strictEqual(E.historyIndex(w.s, 'org1').ongoing.length, 3, 'the organizer sees every league');
  // a league that has not started yet is not listed; a finished league moves to Past
  w.A.startDate = E.addDays(today, 10); assert.strictEqual(E.historyIndex(w.s, 'org1').ongoing.length, 2);
  w.L.status = 'closed'; h = E.historyIndex(w.s, 'p2'); assert.strictEqual(h.ongoing.length, 0); assert.strictEqual(h.past.length, 1);
  // tournaments: future ones are excluded
  const t = w.act(ORG, 'createTournament', { name: 'Future cup', type: 'GROUP_STAGE', category: 'MIX', date: E.addDays(today, 5), time: '18:00', location: 'X', level: 'C', maxTeams: 8, fixedPairs: false, groupSize: 4 });
  assert(!E.historyIndex(w.s, 'org1').ongoing.concat(E.historyIndex(w.s, 'org1').past).some(x => x.name === 'Future cup'));
});

test('v22: Div Organizer per week and division enters the scores; organizer plays in a league; upcoming matches', () => {
  const w = world(); const L1 = div(w.s, w.L, 1);
  w.s.players.find(p => p.id === 'org1').gender = 'FEMALE';
  assert(w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: L1.id, playerId: 'org1' }).ok, 'the organizer can be a league player');
  for (let i = 1; i <= 7; i++) w.act(ORG, 'addLeagueMember', { leagueId: w.L.id, divisionId: L1.id, playerId: 'p' + i });
  w.act(ORG, 'addLeagueReplacement', { leagueId: w.L.id, playerId: 'p18' });
  const wk = E.weeksOf(w.s, L1.id)[0]; w.act(ORG, 'openLeagueWeek', { weekId: wk.id });
  E.entriesOfWeek(w.s, wk.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  const m0 = E.leagueMatchesOfWeek(w.s, wk.id)[0], P = id => ({ userId: id, role: 'player' });
  assert.match(E.runAction(w.s, P('p1'), 'saveLeagueMatch', { matchId: m0.id, home: 3 }).error, /Div Organizer/);
  assert.match(E.runAction(w.s, P('p1'), 'setDivOrganizer', { weekId: wk.id, playerId: 'p1' }).error, /Only organizers/);
  assert.match(w.act(ORG, 'setDivOrganizer', { weekId: wk.id, playerId: 'p30' }).error, /enrolled in this league to be a division organizer/);
  assert(w.act(ORG, 'setDivOrganizer', { weekId: wk.id, playerId: 'p18' }).ok, 'any player of the league, even a sub');
  assert.strictEqual(E.runAction(w.s, P('p18'), 'saveLeagueMatch', { matchId: m0.id, home: 3 }).ok, true);
  assert.strictEqual(E.runAction(w.s, P('p2'), 'saveLeagueMatch', { matchId: m0.id, home: 2 }).ok, false);
  // the Div Organizer sees the whole day; changing him takes the right away
  assert.strictEqual(E.leagueStateFor(w.s, 'p18').leagueMatches.length, 14);
  assert(w.act(ORG, 'setDivOrganizer', { weekId: wk.id, playerId: 'p3' }).ok);
  assert.strictEqual(E.runAction(w.s, P('p18'), 'saveLeagueMatch', { matchId: m0.id, home: 1 }).ok, false);
  assert.strictEqual(E.leagueStateFor(w.s, 'p18').leagueMatches.length, 0);
  // the organizer as a player: his own league view, matches and stats
  const mine = E.leagueUpcomingMatches(w.s, 'org1'); assert.strictEqual(mine.length, 7); assert(mine.every(x => x.round && x.time && x.court && x.opponents.length === 2 && x.statusLabel));
  assert.deepStrictEqual([...new Set(mine.map(x => x.statusLabel))].sort(), ['Completed', 'Not Started'].filter(x => mine.some(y => y.statusLabel === x)).sort());
  assert.strictEqual(E.leagueCardsFor(w.s, 'org1').length, 1);
  assert.strictEqual(E.leaguePlayerInfo(w.s, 'org1', w.L.id).role, 'MEMBER');
  const st = E.organizerStats(w.s); assert.strictEqual(st.leagues, 3); assert(st.leaguePlayers >= 8); assert.strictEqual(st.perMonth.length, 6);
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
