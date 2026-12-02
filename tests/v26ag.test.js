// v26ag: Close League (gold/silver/bronze, moving crown), group qualification, knockout size, byes, smart seeding, Confirm Bracket.
const assert = require('assert');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' };
function tourney(nTeams, groups, size) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  s.players.push({ id: 'org1', username: 'org', firstName: 'O', lastName: 'O', gender: 'MALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= nTeams * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push({ id: 't', name: 'T', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: nTeams, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' });
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok); assert(E.generateGroupMatches(s, 't').ok);
  if (size && SIZE_OF[size]) mapForSize(s, SIZE_OF[size]);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => assert(E.recordResult(s, m.id, 6, i % 5).ok));
  return s;
}

const SIZE_OF = { SEMI: 4, QUARTER: 8, R16: 16, R32: 32, R64: 64 };
function seedOrder(n) { let o = [1]; while (o.length < n) { const m = o.length * 2 + 1; o = o.reduce((a, x) => a.concat([x, m - x]), []); } return o; }
/** v26al: the knockout size is no longer a setting; the bracket map defines it. Ranked 1..n play in the usual seeded order, missing teams are byes. */
function mapForSize(s, n) {
  const total = E.overallRanking(s, 't').length;
  const slots = seedOrder(n).map(r => r <= total ? '#' + r : 'BYE');
  assert(E.runAction(s, { userId: 'org1', role: 'organizer' }, 'saveBracketMap', { tid: 't', map: { MAIN: { size: n, slots } } }).ok);
}
const mainIds = s => E.drawPlan(s, 't').zones.MAIN;
const grp = (s, id) => E.drawPlan(s, 't').entries.find(e => e.teamId === id).groupId;
console.log('v26ag');

test('3. default qualification: top 50% per group, a group of exactly 5 sends only 2', () => {
  assert.deepStrictEqual(E.qualifierQuotas([[1, 2, 3, 4]], 0, false), [2]);
  assert.deepStrictEqual(E.qualifierQuotas([[1, 2, 3, 4, 5]], 0, false), [2]);
  assert.deepStrictEqual(E.qualifierQuotas([[1, 2, 3, 4, 5, 6]], 0, false), [3]);
  assert.deepStrictEqual(E.qualifierQuotas([[1, 2, 3, 4, 5, 6, 7, 8]], 0, false), [4]);
});
test('4+8. knockout size adapts qualifiers: 2 groups of 5, quarter finals -> top 4 of each, 8 qualify, 2 eliminated', () => {
  const s = tourney(10, 2, 'QUARTER');
  const plan = E.drawPlan(s, 't');
  assert.strictEqual(plan.zones.MAIN.length, 8);
  assert(E.generateDraw(s, 't', {}).ok);
  assert.strictEqual(E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').length, 4);
});
test('semi final size with 2 groups of 5 -> top 2 each', () => {
  const s = tourney(10, 2, 'SEMI'); assert.strictEqual(mainIds(s).length, 4);
  assert(E.generateDraw(s, 't', {}).ok); assert.strictEqual(E.matchesOfStage(s, 't', 'SEMI', 'MAIN').length, 2);
});
test('5. Round of 16 with 12 qualified teams: 4 byes go to the best group winners first', () => {
  const s = tourney(12, 3, 'R16');                   // 3 groups of 4: all 12 teams qualify, a 16 bracket needs 4 byes
  assert.strictEqual(mainIds(s).length, 12);
  assert(E.generateDraw(s, 't', {}).ok);
  const r16 = E.matchesOfStage(s, 't', 'ROUND16', 'MAIN'); assert.strictEqual(r16.length, 8);
  const byes = r16.filter(m => E.isBye(m)); assert.strictEqual(byes.length, 4);
  const plan = E.drawPlan(s, 't');
  const byeTeams = byes.map(m => m.homeTeamId || m.awayTeamId);
  const places = byeTeams.map(id => plan.entries.find(e => e.teamId === id).groupPlace);
  assert.strictEqual(places.filter(p => p === 1).length, 3, 'all three group winners rest first');
  assert(places.every(p => p <= 2), 'the last bye goes to the best runner-up');
});
test('6. same-group teams are not drawn against each other in round 1 and sit in different halves', () => {
  const s = tourney(16, 4);                // 4 groups of 4 -> 2 each = 8 (automatic: no bracket map)
  assert(E.generateDraw(s, 't', {}).ok);
  E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').forEach(m => assert.notStrictEqual(grp(s, m.homeTeamId), grp(s, m.awayTeamId)));
});
test('7. Confirm Bracket: no match can start before it; teams can be swapped before; locked after', () => {
  const s = tourney(8, 2, 'SEMI');
  assert(E.generateDraw(s, 't', {}).ok);
  const sf = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  assert.match(E.recordResult(s, sf[0].id, 6, 2).error, /Confirm the Main Draw bracket/);
  const sw = E.runAction(s, ORG, 'swapBracketMatches', { tid: 't', matchA: sf[0].id, matchB: sf[1].id }); assert(sw.ok, sw.error);
  assert(E.runAction(s, ORG, 'confirmBracket', { tid: 't', kind: 'MAIN' }).ok);
  assert.match(E.runAction(s, ORG, 'swapBracketMatches', { tid: 't', matchA: sf[0].id, matchB: sf[1].id }).error, /locked/);
  assert(E.runAction(s, ORG, 'unlockBracket', { tid: 't', kind: 'MAIN' }).ok);
  assert(E.runAction(s, ORG, 'confirmBracket', { tid: 't', kind: 'MAIN' }).ok);
  assert(E.recordResult(s, sf[0].id, 6, 2).ok);
  assert.match(E.runAction(s, ORG, 'unlockBracket', { tid: 't', kind: 'MAIN' }).error, /stays locked/);
  assert.strictEqual(E.runAction(s, { userId: 'p1', role: 'player' }, 'confirmBracket', { tid: 't', kind: 'MAIN' }).ok, false);
});

// ---------------------------------------------------------------- leagues
function league() {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= 16; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', gender: 'MALE', role: 'player', level: 'C' });
  const act = (c, n, a) => E.runAction(s, c, n, a || {});
  assert(act(ORG, 'setupLeagues', { startDate: '2026-10-12', weeks: 9, totalGames: 5 }).ok);
  return { s, act };
}
function play(w, L) {
  const d = w.s.leagueDivisions.find(x => x.leagueId === L.id && x.number === 1);
  for (let i = 0; i < 8; i++) assert(w.act(ORG, 'addLeagueMember', { leagueId: L.id, divisionId: d.id, playerId: 'p' + (i + 1) }).ok);
  const wk = E.weeksOf(w.s, d.id)[0];
  assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  E.entriesOfWeek(w.s, wk.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  E.leagueMatchesOfWeek(w.s, wk.id).forEach((m, i) => assert(w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: i % 5 }).ok));
}
test('1+2. Close League: gold + crown, silver, bronze stored; the crown moves to the next league champion, gold stays', () => {
  const w = league(); const A = w.s.leagues.find(l => l.code === 'A');
  play(w, A);
  assert.strictEqual(w.act({ userId: 'p1', role: 'player' }, 'closeLeague', { leagueId: A.id }).ok, false);
  const r = w.act(ORG, 'closeLeague', { leagueId: A.id }); assert(r.ok, r.error);
  assert(r.podium.gold && r.podium.silver && r.podium.bronze);
  const b = E.achievementBoard(w.s);
  assert.strictEqual(b.gold[r.podium.gold], 1); assert.strictEqual(b.silver[r.podium.silver], 1); assert.strictEqual(b.bronze[r.podium.bronze], 1);
  assert(b.crown[r.podium.gold]);
  assert.match(w.act(ORG, 'closeLeague', { leagueId: A.id }).error, /already closed/);
  // a later league of the same gender closes: crown moves, medals accumulate
  const B = w.s.leagues.find(l => l.code === 'B' && l.gender === A.gender) || w.s.leagues.find(l => l.id !== A.id && l.gender === A.gender);
  if (B) {
    const old = r.podium.gold;
    const d = w.s.leagueDivisions.find(x => x.leagueId === B.id);
    ['p16', 'p15', 'p14', 'p13', 'p12', 'p11', 'p10', 'p9'].forEach(id => w.act(ORG, 'addLeagueMember', { leagueId: B.id, divisionId: d.id, playerId: id }));
    const wk = E.weeksOf(w.s, d.id)[0]; w.act(ORG, 'openLeagueWeek', { weekId: wk.id });
    E.entriesOfWeek(w.s, wk.id).forEach(e => w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }));
    w.act(ORG, 'generateLeagueMatches', { weekId: wk.id });
    E.leagueMatchesOfWeek(w.s, wk.id).forEach((m, i) => w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: i % 5 }));
    const r2 = w.act(ORG, 'closeLeague', { leagueId: B.id });
    assert(r2.ok, r2.error); { const b2 = E.achievementBoard(w.s); assert.strictEqual(b2.gold[old], 1); assert(b2.crown[r2.podium.gold]); assert(!b2.crown[old]); }
  }
});
test('Confirm/knockout actions exist (the knockout size setting is retired)', () => {
  assert.deepStrictEqual(Object.keys(E.KNOCKOUT_SIZES), ['SEMI', 'QUARTER', 'R16', 'R32', 'R64']);
  assert.strictEqual(E.maxBracketFor({ knockoutSize: 'R16' }), 128);      // v26al: the setting is retired, the bracket map decides the size
  assert.strictEqual(E.maxBracketFor({}), 128);
  ['leagueResult', 'closeLeague', 'confirmBracket', 'unlockBracket', 'isBracketConfirmed', 'KNOCKOUT_SIZE_LABEL'].forEach(k => assert(E[k], 'exported: ' + k));
});
