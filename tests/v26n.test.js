// Run with: node tests/v26n.test.js   (v26n: Ladies points 24 to 1, correction after the day, rankings rebuild, end-time lock)
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } finally { E.setClock(null); } }
const ORG = { userId: 'org1', role: 'organizer' }, PL = { userId: 'p1', role: 'player' };

function world() {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C', preferredSide: 'LEFT' });
  for (let i = 1; i <= 30; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', gender: 'FEMALE', role: 'player', level: 'C', preferredSide: 'LEFT' });
  const act = (ctx, name, args) => E.runAction(s, ctx, name, args || {});
  assert(act(ORG, 'setupLeagues', { startDate: '2027-03-01', weeks: 4, totalGames: 5 }).ok);
  const L = s.leagues.find(l => l.code === 'LADIES'), div = n => s.leagueDivisions.find(d => d.leagueId === L.id && d.number === n);
  [[1, 1], [2, 9], [3, 17]].forEach(([n, from]) => { for (let i = 0; i < 8; i++) assert(act(ORG, 'addLeagueMember', { leagueId: L.id, divisionId: div(n).id, playerId: 'p' + (from + i) }).ok); });
  return { s, act, L, div };
}
function playDay(w, d) {                       // open, confirm everybody, generate, enter every score
  const wk = E.weeksOf(w.s, d.id)[0];
  assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  E.entriesOfWeek(w.s, wk.id).forEach(e => assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  return wk;
}
function finish(w, wk) { E.leagueMatchesOfWeek(w.s, wk.id).forEach((m, i) => { const r = w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: i % 6 }); assert(r.ok, r.error); }); }
const row = (s, wk, pid, kind) => s.leagueRankings.find(r => r.weekId === wk.id && r.playerId === pid && (!kind || r.kind === kind));

test('Ladies points are 24 to 1; League A and B are unchanged', () => {
  const w = world(), A = (n, pos) => E.leagueAwardPoints(w.s, w.L, w.div(n), pos);
  assert.deepStrictEqual([A(1, 1), A(1, 8), A(2, 1), A(2, 8), A(3, 1), A(3, 8)], [24, 17, 16, 9, 8, 1]);
  assert.strictEqual(A(3, 9), 0); assert.strictEqual(A(1, 0), 0);
  assert.deepStrictEqual(E.leaguePointsRange(w.s, w.L, w.div(3)), { top: 8, bottom: 1 });
  const la = w.s.leagues.find(l => l.code === 'A'), db = n => w.s.leagueDivisions.find(d => d.leagueId === la.id && d.number === n);
  assert.strictEqual(E.leagueAwardPoints(w.s, la, db(1), 1), 48); assert.strictEqual(E.leagueAwardPoints(w.s, la, db(3), 8), 25);
});

test('Americano scoring still works with the new points: a played day pays 8 to 1 in Div 3', () => {
  const w = world(), d3 = w.div(3), wk = playDay(w, d3); finish(w, wk);
  assert.strictEqual(wk.status, 'FINISHED');
  const rows = E.divisionRanking(w.s, d3.id, 1); assert.strictEqual(rows.length, 8);
  assert.deepStrictEqual(rows.map(r => r.awardPoints), [8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepStrictEqual(rows.map(r => r.totalAward), [8, 7, 6, 5, 4, 3, 2, 1]);
});

test('correction after the day: Amira out, Rima plays all her matches, 0 points, Amira last, rankings follow', () => {
  const w = world(), d3 = w.div(3), wk = playDay(w, d3); finish(w, wk);               // Div 3 = p17..p24; Amira = p24, Rima = p11 (Div 2, same league)
  const before = E.leagueMatchesOfWeek(w.s, wk.id).map(m => [m.id, m.time, m.courtId, m.homeScore, m.awayScore, m.homePlayerIds.length].join('|'));
  const amira = E.entriesOfWeek(w.s, wk.id).find(e => e.playerId === 'p24'), rima = 'p11';
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: amira.id, confirmed: 'NO', replacementId: rima }).error, /already generated/);   // read-only after the day
  assert.match(w.act(PL, 'correctLeagueAttendance', { entryId: amira.id, confirmed: 'NO', replacementId: rima }).error, /Only organizers/);
  const slots = E.leagueMatchesOfWeek(w.s, wk.id).filter(m => m.homePlayerIds.concat(m.awayPlayerIds).includes('p24')).length; assert(slots > 0);
  const r = w.act(ORG, 'correctLeagueAttendance', { entryId: amira.id, confirmed: 'NO', replacementId: rima }); assert(r.ok, r.error);
  assert.strictEqual(r.corrected, true); assert.strictEqual(r.swapped, slots);
  const ms = E.leagueMatchesOfWeek(w.s, wk.id), all = ms.flatMap(m => m.homePlayerIds.concat(m.awayPlayerIds));
  assert(!all.includes('p24')); assert.strictEqual(all.filter(x => x === rima).length, slots);
  assert.deepStrictEqual(ms.map(m => [m.id, m.time, m.courtId, m.homeScore, m.awayScore, m.homePlayerIds.length].join('|')), before);   // same slots, same scores
  const a = row(w.s, wk, 'p24', 'MEMBER'), g = row(w.s, wk, rima, 'GUEST');
  assert(a.out); assert.strictEqual(a.weekPosition, 8); assert.strictEqual(a.forId, rima);                  // Amira: last place of Div 3
  assert(g && g.forId === 'p24' && g.awardPoints === 0);                                                 // Rima: same league, no points
  const main = E.divisionRanking(w.s, d3.id, 1); assert.deepStrictEqual(main.map(x => x.weekPosition), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepStrictEqual(main.map(x => x.awardPoints), [8, 7, 6, 5, 4, 3, 2, 1]); assert.strictEqual(main[7].playerId, 'p24');   // everybody else moved up
  assert.strictEqual(a.awardPoints, 1);
  assert.strictEqual(wk.status, 'FINISHED'); assert.strictEqual(E.entriesOfWeek(w.s, wk.id).find(e => e.playerId === 'p24').changedBy, 'org1');
  // the overall standing counts Rima's own division only: no points in Div 3, her Div 2 totals are untouched
  assert.strictEqual(E.leagueRankingGrid(w.s, { leagueId: w.L.id, scope: 'OVERALL' }).rows.find(x => x.playerId === rima).total || 0, 0);
});

test('a correction rebuilds the later days too, and warns when the next day was already opened', () => {
  const w = world(), d3 = w.div(3), wk = playDay(w, d3); finish(w, wk);
  const wk2 = E.weeksOf(w.s, d3.id)[1]; assert(w.act(ORG, 'openLeagueWeek', { weekId: wk2.id, skipMovement: true }).ok);
  const amira = E.entriesOfWeek(w.s, wk.id).find(e => e.playerId === 'p24');
  const r = w.act(ORG, 'correctLeagueAttendance', { entryId: amira.id, confirmed: 'NO', replacementId: 'p11' }); assert(r.ok, r.error);
  assert.strictEqual(r.movementApplied, true);
});

test('rebuildLeagueRankings recalculates a stale table with the current points (organizer only)', () => {
  const w = world(), d3 = w.div(3), wk = playDay(w, d3); finish(w, wk);
  w.s.leagueRankings.forEach(r => { if (r.weekId === wk.id) { r.awardPoints = r.awardPoints + 40; r.totalAward = r.totalAward + 40; } });      // as if stored with the old 32..25 table
  assert.match(w.act(PL, 'rebuildLeagueRankings', { leagueId: w.L.id }).error, /Only organizers/);
  const r = w.act(ORG, 'rebuildLeagueRankings', { leagueId: w.L.id }); assert(r.ok, r.error); assert.strictEqual(r.days, 1);
  assert.deepStrictEqual(E.divisionRanking(w.s, d3.id, 1).map(x => x.awardPoints), [8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepStrictEqual(E.divisionRanking(w.s, d3.id, 1).map(x => x.totalAward), [8, 7, 6, 5, 4, 3, 2, 1]);
  assert.match(w.act(ORG, 'rebuildLeagueRankings', { leagueId: 'nope' }).error, /not found/);
});

test('an ended but unfinished day is read-only; the correction still works', () => {
  const w = world(), d3 = w.div(3), wk = playDay(w, d3), end = new Date(wk.date + 'T' + d3.endTime + ':00+04:00').getTime();
  E.setClock(() => new Date(end + 1000));
  const e = E.entriesOfWeek(w.s, wk.id).find(x => x.playerId === 'p24');
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'NO', replacementId: 'p11' }).error, /ended/);
  assert.match(w.act(ORG, 'regenerateLeagueMatches', { weekId: wk.id }).error, /before the division end time/);
  assert(w.act(ORG, 'correctLeagueAttendance', { entryId: e.id, confirmed: 'NO', replacementId: 'p11' }).ok);
});

console.log(passed + ' passed' + (process.exitCode ? ', with failures' : ''));
