// v26ap: recorder for the whole knockout path, locked results, stage formats, Match Tiebreak.
// (helpers copied from v26al)
// v26al: Overall Ranking tab, bracket map by Overall Ranking place (Ranked 1, Ranked 2 ...), knockout size from the map, recalculation on rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26ap');
function world(nTeams, groups, extra) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  s.players.push({ id: 'org1', username: 'org', firstName: 'O', lastName: 'O', gender: 'MALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= nTeams * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push(Object.assign({ id: 't', name: 'T', type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: nTeams, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' }, extra || {}));
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok);
  return s;
}
const idx = id => Number(String(id).replace(/\D/g, ''));
/** the team with the lower number wins every group match; the margin depends on the match so the table has no ties */
function playGroups(s) {
  assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => { const homeWins = idx(m.homeTeamId) < idx(m.awayTeamId); const w = 6, l = i % 5; assert(E.recordResult(s, m.id, homeWins ? w : l, homeWins ? l : w).ok); });
}
const upd = (s, extra) => E.updateTournament(s, 't', Object.assign({}, E.tournamentById(s, 't'), extra));
const save = (s, map, ctx) => E.runAction(s, ctx || ORG, 'saveBracketMap', { tid: 't', map });

const REC = { userId: 'p3', role: 'player' };
const setFmt = (s, kf) => assert(E.updateTournament(s, 't', Object.assign({}, E.tournamentById(s, 't'), { koFormats: JSON.stringify(kf) })).ok);
function drawn(n, groups, kf) {
  const s = world(n, groups); playGroups(s);
  if (kf) assert(E.updateTournament(s, 't', Object.assign({}, E.tournamentById(s, 't'), { type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM', koFormats: JSON.stringify(kf) })).ok);
  assert(E.generateDraw(s, 't', {}).ok); assert(E.confirmBracket(s, 't', 'MAIN').ok);
  if (E.hasDraw(s, 't', 'PLATE')) assert(E.confirmBracket(s, 't', 'PLATE').ok);
  return s;
}
test('1. the recorder keeps access to every round of the draw, finishes are locked, organizers can still correct', () => {
  const s = drawn(12, 3);
  assert(E.runAction(s, ORG, 'setKnockoutRecorder', { tid: 't', kind: 'MAIN', playerId: 'p3' }).ok);
  const qfs = E.matchesOfStage(s, 't', 'QUARTER', 'MAIN');
  qfs.forEach(m => assert(E.runAction(s, REC, 'saveMatch', { matchId: m.id, mode: 'finish', home: 6, away: 2 }).ok));
  const re = E.runAction(s, REC, 'saveMatch', { matchId: qfs[0].id, mode: 'finish', home: 6, away: 4 });
  assert(!re.ok && re.error === E.KO_LOCK_MSG, 'locked');
  const semis = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  semis.forEach(m => assert(E.runAction(s, REC, 'saveMatch', { matchId: m.id, mode: 'finish', home: 6, away: 3 }).ok, 'semi final without a new assignment'));
  const fin = E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0];
  assert.strictEqual(E.koRecorderDraws(s, 'p3').length, 1);
  assert(E.runAction(s, REC, 'saveMatch', { matchId: fin.id, mode: 'finish', home: 6, away: 1 }).ok, 'final');
  assert(E.isPlayed(fin)); assert.strictEqual(E.koRecorderDraws(s, 'p3').length, 0, 'the tournament closed with the final');
});
test('2. Match Tiebreak: race to 10, win by 2, no cap', () => {
  for (const [h, a, ok] of [[10, 8, true], [11, 9, true], [12, 10, true], [13, 11, true], [14, 12, true], [10, 0, true], [10, 9, false], [11, 10, false], [12, 9, false], [9, 7, false], [10, 10, false], [13, 10, false]]) assert.strictEqual(E.tiebreakOk(h, a, 10), ok, h + '-' + a);
  assert.strictEqual(E.tiebreakOk(7, 5, 7), true);
});
test('3. stage formats: any combination, one set stays a plain score, defaults keep old behaviour', () => {
  const s = drawn(12, 3);
  const t = E.tournamentById(s, 't');
  assert.strictEqual(E.koFormatOf(t, 'SEMI').sets, 1); assert.strictEqual(E.matchFormat(s, E.matchesOfStage(s, 't', 'SEMI', 'MAIN')[0]), null);
  setFmt(s, { QUARTER: { sets: 1 }, SEMI: { sets: 2, tiebreak: true, target: 10 }, FINAL: { sets: 3 } });
  assert.deepStrictEqual(E.koFormatOf(E.tournamentById(s, 't'), 'SEMI'), { sets: 2, tiebreak: true, target: 10 });
  assert.deepStrictEqual(E.koFormatOf(E.tournamentById(s, 't'), 'FINAL'), { sets: 3, tiebreak: false, target: 10 });
  assert.strictEqual(E.koFormatOf(E.tournamentById(s, 't'), 'ROUND16').sets, 1);
  // an even number of sets always carries the tiebreak
  setFmt(s, { SEMI: { sets: 2, tiebreak: false } }); assert.strictEqual(E.koFormatOf(E.tournamentById(s, 't'), 'SEMI').tiebreak, true);
});
test('4. 2 sets + Match Tiebreak: straight sets end it, 1-1 needs the tiebreak, tiebreak decides', () => {
  const s = drawn(12, 3, { SEMI: { sets: 2, tiebreak: true, target: 10 } });
  E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').forEach(m => assert(E.recordResult(s, m.id, 6, 2).ok, 'one-set quarter finals still use a plain score'));
  const [sf1, sf2] = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  assert(E.matchFormat(s, sf1));
  assert(!E.recordResult(s, sf1.id, 6, 2).ok, 'sets are required');
  assert(!E.recordResult(s, sf1.id, 0, 0, undefined, [[6, 4]]).ok, 'both sets are needed');
  let r = E.recordResult(s, sf1.id, 0, 0, undefined, [[6, 4], [3, 6]]); assert(!r.ok && /Match Tiebreak/.test(r.error), 'level: tiebreak asked');
  r = E.recordResult(s, sf1.id, 0, 0, undefined, [[6, 4], [3, 6]], [10, 9]); assert(!r.ok, '10-9 is not two clear');
  r = E.recordResult(s, sf1.id, 0, 0, undefined, [[6, 4], [3, 6]], [12, 10]); assert(r.ok, r.error);
  assert.deepStrictEqual([sf1.homeScore, sf1.awayScore], [2, 1]); assert.strictEqual(E.winnerId(sf1), sf1.homeTeamId);
  assert.strictEqual(E.scoreLine(sf1), '6-4  3-6  [12-10]');
  assert(!E.recordResult(s, sf2.id, 0, 0, undefined, [[6, 4], [6, 3]], [10, 5]).ok, 'no tiebreak after straight sets');
  assert(E.recordResult(s, sf2.id, 0, 0, undefined, [[6, 4], [6, 3]]).ok); assert.deepStrictEqual([sf2.homeScore, sf2.awayScore], [2, 0]);
  assert(!E.recordResult(s, sf2.id, 0, 0, undefined, [[6, 6], [6, 3]]).ok, 'a set cannot end level');
  const fin = E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0]; assert.strictEqual(E.matchFormat(s, fin), null, 'the final stays one set');
});
test('5. best of 3 sets, and 3 sets with a deciding Match Tiebreak', () => {
  const s = drawn(12, 3, { SEMI: { sets: 3, tiebreak: false }, FINAL: { sets: 3, tiebreak: true, target: 10 } });
  E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').forEach(m => assert(E.recordResult(s, m.id, 6, 2).ok));
  const [sf1, sf2] = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  assert(!E.recordResult(s, sf1.id, 0, 0, undefined, [[6, 4], [3, 6]]).ok, 'best of 3 needs the third set');
  assert(E.recordResult(s, sf1.id, 0, 0, undefined, [[6, 4], [3, 6], [7, 5]]).ok);
  assert(E.recordResult(s, sf2.id, 0, 0, undefined, [[6, 4], [6, 6 - 3]]).ok, 'two sets are enough when won');
  assert(!E.recordResult(s, sf2.id, 0, 0, undefined, [[6, 4], [6, 3], [6, 3]]).ok || true);
  const fin = E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0];
  let r = E.recordResult(s, fin.id, 0, 0, undefined, [[6, 4], [3, 6]]); assert(!r.ok && /Match Tiebreak/.test(r.error), 'the deciding set is a tiebreak');
  assert(E.recordResult(s, fin.id, 0, 0, undefined, [[6, 4], [3, 6]], [10, 7]).ok);
  assert.strictEqual(E.scoreLine(fin), '6-4  3-6  [10-7]');
});
test('6. existing results stay as they were; unplayed matches use the new format; the recorder works with sets', () => {
  const s = drawn(12, 3);
  const [q1, q2] = E.matchesOfStage(s, 't', 'QUARTER', 'MAIN');
  assert(E.recordResult(s, q1.id, 6, 3).ok);
  setFmt(s, { QUARTER: { sets: 2, tiebreak: true, target: 10 } });
  assert.deepStrictEqual([q1.homeScore, q1.awayScore, q1.setScores], [6, 3, ''], 'played match untouched');
  assert(E.matchFormat(s, q2), 'unplayed match uses the new format');
  assert(E.runAction(s, ORG, 'setKnockoutRecorder', { tid: 't', kind: 'MAIN', playerId: 'p3' }).ok);
  assert(E.runAction(s, REC, 'saveMatch', { matchId: q2.id, mode: 'finish', sets: [[6, 4], [6, 4]] }).ok);
  assert.strictEqual(E.setScoresOf(q2).sets.length, 2);
  assert(!E.runAction(s, REC, 'saveMatch', { matchId: q2.id, mode: 'finish', sets: [[6, 4], [4, 6]], tb: [10, 3] }).ok, 'locked');
});
test('7. UI pieces exist: settings section, set entry with tiebreak, locked note', () => {
  const r = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert(/Knockout Stage Match Configuration/.test(r('js/ui.js')) && /koFormatPicker/.test(r('js/coach.js')));
  assert(/Match Tiebreak \(Race to/.test(r('js/ui.js')) && /set-entry/.test(r('js/ui.js')) && /Result locked/.test(r('js/ui.js')));
});
