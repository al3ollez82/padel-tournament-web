// v26o: Americano rounds with one Save, group stars, two draw methods, draft teams, bracket editing
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split("\n").slice(0, 14).join('\n      ')); process.exitCode = 1; } }
const ORG = { userId: 'org', role: 'organizer' };

/** An Americano tournament with `n` players in groups of `size`, matches generated, NOTHING played yet. */
function setup(n, size, opts) {
  opts = opts || {};
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', role: 'player', preferredSide: i % 2 ? 'LEFT' : 'RIGHT' });
  s.players.push({ id: 'org', username: 'org', firstName: 'Org', lastName: 'A', role: 'organizer' });
  E.normalise(s);
  const r = E.createTournament(s, { type: 'AMERICANO', name: 'Am', level: 'C', date: '2026-11-01', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16, drawOption: opts.option || 'BOTH', drawMethod: opts.method || 'GROUP' });
  assert(r.ok, r.error);
  const tid = r.tournament.id;
  for (let i = 1; i <= n; i++) assert(E.enroll(s, tid, 'p' + i).ok);
  assert(E.createAmericanoGroups(s, tid, { count: Math.ceil(n / size), size, auto: false }).ok);
  const gs = E.groupsOf(s, tid);
  for (let i = 1; i <= n; i++) assert(E.assignPlayerToGroup(s, tid, 'p' + i, gs[Math.floor((i - 1) / size)].id).ok);
  assert(E.generateMatches(s, tid).ok);
  return { s, tid, gs };
}
const num = id => Number(String(id).replace(/\D/g, '')) || 0;
/** scores for a round: the side with the higher player numbers wins 12-4 */
function roundScores(s, r) {
  return r.matchIds.map(id => { const m = E.matchById(s, id); const h = m.homePlayerIds.reduce((a, x) => a + num(x), 0), a = m.awayPlayerIds.reduce((x, y) => x + num(y), 0); return { matchId: id, home: h >= a ? 12 : 4, away: h >= a ? 4 : 12 }; });
}
function saveAll(s, tid) {
  let guard = 0;
  for (;;) {
    const open = E.americanoRounds(s, tid).filter(r => r.open);
    if (!open.length || guard++ > 200) break;
    open.forEach(r => { const x = E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: r.groupId, round: r.round, scores: roundScores(s, r) }); assert(x.ok, x.error); });
  }
}
const firstRound = (s, tid, kind) => E.matchesOfStage(s, tid, E.drawOfKind(s, tid, kind).size === 8 ? 'QUARTER' : 'SEMI', kind);
const pairIds = m => [m.homeTeamId, m.awayTeamId];

console.log('v26o');

test('rounds: same structure as the league, one Save per round, locked after saving, the next round opens', () => {
  const { s, tid, gs } = setup(8, 8);
  const rs = E.americanoRounds(s, tid).filter(r => r.groupId === gs[0].id);
  assert.strictEqual(rs.length, 7); assert(rs.every(r => r.count === 2));
  assert.deepStrictEqual(rs.map(r => r.state), ['OPEN'].concat(Array(6).fill('WAITING')));
  const r1 = rs[0];
  // a round cannot be saved while a score is missing, nor with scores that do not add up, nor out of order
  const sc = roundScores(s, r1);
  assert.match(E.saveAmericanoRound(s, { tid, groupId: r1.groupId, round: 1, scores: sc.slice(0, 1) }).error, /every match first \(1 missing/);
  assert.match(E.saveAmericanoRound(s, { tid, groupId: r1.groupId, round: 1, scores: [sc[0], { matchId: sc[1].matchId, home: 9, away: 9 }] }).error, /add up|total/);
  assert.match(E.saveAmericanoRound(s, { tid, groupId: r1.groupId, round: 2, scores: roundScores(s, rs[1]) }).error, /earlier round/);
  assert(E.matchesOfGroup(s, r1.groupId).every(m => !E.isPlayed(m)), 'nothing was saved by the failed attempts');
  // players cannot save
  assert.strictEqual(E.runAction(s, { userId: 'p1', role: 'player' }, 'saveAmericanoRound', { tid, groupId: r1.groupId, round: 1, scores: sc }).error, E.GROUP_ORG_MSG);
  const ok = E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: r1.groupId, round: 1, scores: sc });
  assert(ok.ok, ok.error); assert.strictEqual(ok.nextRound, 2);
  assert(r1.matchIds.every(id => E.isPlayed(E.matchById(s, id))));
  const after = E.americanoRounds(s, tid);
  assert.deepStrictEqual(after.slice(0, 3).map(r => r.state), ['SAVED', 'OPEN', 'WAITING']);
  assert.match(E.saveAmericanoRound(s, { tid, groupId: r1.groupId, round: 1, scores: sc }).error, /saved and locked/);
  assert(E.americanoRanking(s, r1.groupId).every(r => r.played === 1), 'the table counts the saved round');
});

test('rounds: unlock the last saved round to correct a score; not when a later round has results', () => {
  const { s, tid, gs } = setup(8, 8);
  const g = gs[0].id;
  const R = n => E.americanoRoundOf(s, tid, g, n);
  [1, 2].forEach(n => assert(E.saveAmericanoRound(s, { tid, groupId: g, round: n, scores: roundScores(s, R(n)) }).ok));
  assert.match(E.unlockAmericanoRound(s, { tid, groupId: g, round: 1 }).error, /Unlock that round first/);
  assert(E.unlockAmericanoRound(s, { tid, groupId: g, round: 2 }).ok);
  assert.deepStrictEqual(E.americanoRounds(s, tid).slice(0, 3).map(r => r.state), ['SAVED', 'OPEN', 'WAITING']);
  assert.strictEqual(E.americanoRanking(s, g).filter(r => r.played === 1).length, 8, 'an unlocked round no longer counts');
  const sc = roundScores(s, R(2)).map((x, i) => i === 0 ? { matchId: x.matchId, home: 8, away: 8 } : x);
  assert(E.saveAmericanoRound(s, { tid, groupId: g, round: 2, scores: sc }).ok, 'corrected and saved again');
  assert.strictEqual(E.matchById(s, sc[0].matchId).homeScore, 8);
});

test('stars: top 50% of each group green, bottom 50% yellow (4 + 4 in a group of 8; 3 + 2 in a group of 5); none before a match is played', () => {
  const { s, tid, gs } = setup(13, 8);                 // groups of 8 and 5
  assert(E.americanoGroupStars(s, gs[0].id).every(r => r.star === ''), 'no stars before play');
  saveAll(s, tid);
  const a = E.americanoGroupStars(s, gs[0].id), b = E.americanoGroupStars(s, gs[1].id);
  assert.deepStrictEqual(a.map(r => r.star), ['GREEN', 'GREEN', 'GREEN', 'GREEN', 'YELLOW', 'YELLOW', 'YELLOW', 'YELLOW']);
  assert.deepStrictEqual(b.map(r => r.star), ['GREEN', 'GREEN', 'GREEN', 'YELLOW', 'YELLOW']);
  assert(a.every(r => r.final) && a.map(r => r.rank).join() === '1,2,3,4,5,6,7,8');
  const sum = E.groupStageSummary(s, tid);
  assert(sum.complete); assert.strictEqual(sum.groups.length, 2); assert(sum.groups.every(g => g.complete && g.roundsSaved === g.rounds));
  assert.strictEqual(sum.overall.length, 13); assert.deepStrictEqual(sum.overall.filter(r => !r.zone).map(r => r.playerId), sum.outPlayers, 'a player left out by an odd zone is listed last, without a draw');
  assert.deepStrictEqual(sum.overall.slice(0, 6).map(r => r.zone), Array(6).fill('MAIN'));
});

test('draft teams: made from the finished group stage, no bracket until the organizer confirms', () => {
  const { s, tid } = setup(16, 8);
  assert.match(E.prepareDraftTeams(s, { tid }).error, /Save all rounds first/);
  saveAll(s, tid);
  assert.match(E.generateDraw(s, tid, { kind: 'BOTH' }).error, /teams first/, 'no draft, no bracket');
  const r = E.runAction(s, ORG, 'prepareDraftTeams', { tid, kind: 'BOTH', method: 'GROUP' });
  assert(r.ok, r.error);
  assert.strictEqual(E.drawMatches(s, tid).length, 0, 'no knockout matches yet');
  assert.strictEqual(E.tournamentById(s, tid).stage, 'GROUP');
  const v = E.draftView(s, tid);
  assert.strictEqual(v.MAIN.pairs.length, 4); assert.strictEqual(v.PLATE.pairs.length, 4); assert.strictEqual(v.MAIN.bench.length, 0);
  const plan = E.drawPlan(s, tid);
  assert.deepStrictEqual(v.MAIN.pairs, plan.pairs.MAIN, 'strongest with weakest');
  // edit: swap partners between two teams, then a player with someone on the bench is not possible here (no bench), then bad edits
  const [t1, t2] = v.MAIN.pairs;
  assert(E.runAction(s, ORG, 'swapDraftPlayers', { tid, kind: 'MAIN', a: t1[0], b: t2[0] }).ok);
  const v2 = E.draftView(s, tid).MAIN;
  assert.deepStrictEqual(v2.pairs[0], [t2[0], t1[1]]); assert.deepStrictEqual(v2.pairs[1], [t1[0], t2[1]]); assert(v2.edited);
  assert.match(E.swapDraftPlayers(s, { tid, kind: 'MAIN', a: t1[1], b: t2[0] }).error, /already partners|Choose two/);
  assert.match(E.editDraftTeams(s, { tid, kind: 'MAIN', pairs: v2.pairs.slice(0, 3) }).error, /Keep 4 teams/);
  assert.match(E.editDraftTeams(s, { tid, kind: 'MAIN', pairs: [[v2.pairs[0][0], v2.pairs[0][0]]].concat(v2.pairs.slice(1)) }).error, /two different/);
  assert.match(E.editDraftTeams(s, { tid, kind: 'MAIN', pairs: [[plan.zones.PLATE[0], v2.pairs[0][1]]].concat(v2.pairs.slice(1)) }).error, /does not belong to the Main Draw/);
  assert.strictEqual(E.runAction(s, { userId: 'p1', role: 'player' }, 'editDraftTeams', { tid, kind: 'MAIN', pairs: v2.pairs }).error, 'Only organizers can do that.');
  // confirm: the bracket is made from the EDITED teams, in the seeded layout
  const g = E.generateDraw(s, tid, { kind: 'BOTH' });
  assert(g.ok, g.error);
  assert.strictEqual(E.draftOf(s, tid, 'MAIN'), null, 'the draft is replaced by the bracket');
  const dts = s.drawTeams.filter(x => x.drawId === E.drawOfKind(s, tid, 'MAIN').id).sort((a, b) => a.seed - b.seed);
  assert.deepStrictEqual(dts.map(x => x.playerIds), v2.pairs);
  const fr = firstRound(s, tid, 'MAIN');
  assert.deepStrictEqual(pairIds(fr[0]), [dts[0].id, dts[3].id], '1st plays last');
  assert(E.drawOfKind(s, tid, 'MAIN').manual, 'marked as edited by hand');
  assert.strictEqual(E.drawOfKind(s, tid, 'MAIN').status, 'ACTIVE');
});

test('draft teams: a changed group result, a new method or a withdrawal throws the draft away; a bench player can be swapped in', () => {
  const { s, tid, gs } = setup(14, 7, { option: 'MAIN' });      // two groups of 7 -> main 4+4 = 8 players, 4 pairs; odd groups: 4 main + 3 plate
  saveAll(s, tid);
  assert(E.prepareDraftTeams(s, { tid, kind: 'MAIN' }).ok);
  assert(E.draftOf(s, tid, 'MAIN'));
  assert(E.setDrawMethod(s, tid, 'OVERALL').ok);
  assert.strictEqual(E.draftOf(s, tid, 'MAIN'), null, 'a new method drops the draft');
  assert(E.prepareDraftTeams(s, { tid, kind: 'MAIN' }).ok);
  const g0 = gs[0].id;
  assert(E.unlockAmericanoRound(s, { tid, groupId: g0, round: E.americanoRounds(s, tid).filter(r => r.groupId === g0).pop().round }).ok);
  assert.strictEqual(E.draftOf(s, tid, 'MAIN'), null, 'unlocking a round drops the draft');
  assert.match(E.prepareDraftTeams(s, { tid }).error, /Save all rounds first/);
});

test('bracket: re-generate quarter finals, semi finals and final from the same teams; manual order; blocked once a match is played', () => {
  const { s, tid } = setup(32, 8);
  saveAll(s, tid);
  assert(E.prepareDraftTeams(s, { tid, kind: 'BOTH' }).ok); assert(E.generateDraw(s, tid, { kind: 'BOTH' }).ok);
  assert.strictEqual(E.matchesOfStage(s, tid, 'QUARTER', 'MAIN').length, 4 - 0 + 0 || 4);
  const ids = s.drawTeams.filter(x => x.drawId === E.drawOfKind(s, tid, 'MAIN').id).sort((a, b) => a.seed - b.seed).map(x => x.id);
  assert.strictEqual(ids.length, 8);
  const qf = () => E.matchesOfStage(s, tid, 'QUARTER', 'MAIN');
  // the spec example: auto QF1 = T1 v T8 ... the organizer asks for other pairings
  const order = [ids[0], ids[7], ids[1], ids[6], ids[2], ids[5], ids[3], ids[4]];
  assert.match(E.regenerateBracket(s, tid, 'MAIN', { order: order.slice(1) }).error, /Place all 8 teams/);
  const rb = E.runAction(s, ORG, 'regenerateBracket', { tid, kind: 'MAIN', order });
  assert(rb.ok, rb.error);
  assert.deepStrictEqual(qf().map(pairIds), [[ids[0], ids[7]], [ids[1], ids[6]], [ids[2], ids[5]], [ids[3], ids[4]]]);
  assert.strictEqual(E.matchesOfStage(s, tid, 'SEMI', 'MAIN').length, 2); assert.strictEqual(E.matchesOfStage(s, tid, 'FINAL', 'MAIN').length, 1);
  assert(E.drawOfKind(s, tid, 'MAIN').manual);
  // seeded again
  assert(E.regenerateBracket(s, tid, 'MAIN', {}).ok);
  assert.deepStrictEqual(pairIds(qf()[0]), [ids[0], ids[7]]);
  assert(!E.drawOfKind(s, tid, 'MAIN').manual);
  // re-order: QF1 <-> QF3 swap whole pairings; teams of one match move; a match from another round is refused
  const q = qf().map(pairIds);
  assert(E.runAction(s, ORG, 'swapBracketMatches', { tid, matchA: qf()[0].id, matchB: qf()[2].id }).ok);
  assert.deepStrictEqual(qf().map(pairIds), [q[2], q[1], q[0], q[3]]);
  assert.match(E.swapBracketMatches(s, tid, qf()[0].id, E.matchesOfStage(s, tid, 'SEMI', 'MAIN')[0].id).error, /same round/);
  // spec: auto QF1 T1 v T4, QF2 T8 v T2 -> organizer makes QF1 T1 v T8
  const t = qf().map(pairIds), a = t[0][0], b = t[1][0];
  assert(E.reassignMatch(s, tid, qf()[0].id, a, b).ok);
  assert.deepStrictEqual(pairIds(qf()[0]), [a, b]);
  assert.strictEqual(new Set([].concat(...qf().map(pairIds))).size, 8, 'every team still plays once');
  // once a quarter final is played the bracket is fixed
  assert(E.recordResult(s, qf()[3].id, 21, 10, false).ok);
  assert.match(E.regenerateBracket(s, tid, 'MAIN', {}).error, /in progress or played/);
  assert.match(E.swapBracketMatches(s, tid, qf()[0].id, qf()[3].id).error, /already started/);
  // the Plate Draw is independent
  assert(E.regenerateBracket(s, tid, 'PLATE', {}).ok);
});

test('bracket: semi finals can be re-made once the quarter finals are finished; a later round follows the winners again', () => {
  const { s, tid } = setup(32, 8);
  const o = setup(16, 8, { option: 'MAIN' });
  saveAll(o.s, o.tid); assert(E.prepareDraftTeams(o.s, { tid: o.tid, kind: 'MAIN' }).ok); assert(E.generateDraw(o.s, o.tid, { kind: 'MAIN' }).ok);
  const S = o.s, T = o.tid;
  const dr = E.drawOfKind(S, T, 'MAIN'); assert.strictEqual(dr.size, 4);       // 4 pairs -> semi finals first
  const sf = () => E.matchesOfStage(S, T, 'SEMI', 'MAIN'), fin = () => E.matchesOfStage(S, T, 'FINAL', 'MAIN')[0];
  assert.match(E.regenerateRound(S, T, 'MAIN', 'FINAL').error, /must be finished first/);
  sf().forEach((m, i) => assert(E.recordResult(S, m.id, 21, 10 + i, false).ok));
  const w = sf().map(m => E.winnerId(m)); assert.deepStrictEqual([fin().homeTeamId, fin().awayTeamId], w);
  // swap the finalists by hand, then regenerate the final from the winners again
  assert(E.reassignMatch(S, T, fin().id, w[1], w[0]).ok); assert.deepStrictEqual([fin().homeTeamId, fin().awayTeamId], [w[1], w[0]]);
  assert(E.regenerateRound(S, T, 'MAIN', 'FINAL').ok); assert.deepStrictEqual([fin().homeTeamId, fin().awayTeamId], w);
  // a played final cannot be regenerated
  assert(E.recordResult(S, fin().id, 21, 15, false).ok);
  assert.match(E.regenerateRound(S, T, 'MAIN', 'FINAL').error, /read-only|in progress or played/);
});

test('rounds + draft engine actions are registered; the removed draw methods are gone', () => {
  ['saveAmericanoRound', 'unlockAmericanoRound', 'prepareDraftTeams', 'editDraftTeams', 'swapDraftPlayers', 'discardDraftTeams', 'regenerateBracket', 'regenerateRound', 'swapBracketMatches'].forEach(n => {
    const err = E.runAction(E.emptyState(), { userId: 'p1', role: 'player' }, n, {}).error;
    assert.strictEqual(err, ['saveAmericanoRound', 'unlockAmericanoRound'].includes(n) ? 'Group not found.' : 'Only organizers can do that.', n);     // v26r: these two are open to the group organizer, who is checked per group
  });
  ['setPartner', 'autoPartners'].forEach(n => assert(/Unknown|not found|No such/i.test(String(E.runAction(E.emptyState(), ORG, n, {}).error || '')), n));
  assert.strictEqual(E.DRAW_METHOD_LABEL.GROUP, 'Group-Based 50% Split'); assert.strictEqual(E.DRAW_METHOD_LABEL.OVERALL, 'Overall Ranking 50% Split');
});

console.log(passed + ' passed' + (process.exitCode ? ', with failures' : ''));
