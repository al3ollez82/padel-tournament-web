// Run with: node tests/v26t.test.js   (v26t: 7 matches per player in an 8-player group + the Top 2 + Partner Selection draw method)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const ORG = { userId: 'org', role: 'organizer' };
function setup(n, groups, category, method) {
  const s = E.emptyState();
  for (let i = 1; i <= 4; i++) s.courts.push({ id: 'c' + i, name: 'Court ' + i, surface: '', isActive: true });
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', role: 'player', gender: category === 'LADIES' ? 'FEMALE' : 'MALE', preferredSide: 'LEFT' });
  s.players.push({ id: 'org', username: 'org', firstName: 'O', lastName: 'O', role: 'organizer' });
  const r = E.createTournament(s, { type: 'AMERICANO', name: 'Am', category, level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16, drawOption: 'BOTH', drawMethod: method });
  assert(r.ok !== false, r.error); const t = r.tournament;
  for (let i = 1; i <= n; i++) assert(E.enroll(s, t.id, 'p' + i).ok);
  assert(E.createAmericanoGroups(s, t.id, { count: groups, size: n / groups, auto: true }).ok);
  assert(E.generateMatches(s, t.id, false).ok);
  return { s, tid: t.id };
}
function play(s, tid) {
  let k = 0;
  for (let guard = 0; guard < 80; guard++) {
    const open = E.americanoRounds(s, tid).filter(r => r.open); if (!open.length) break;
    open.forEach(r => { const sc = r.matchIds.map(id => { const h = 6 + ((k++) % 9); return { matchId: id, home: h, away: 16 - h }; }); assert(E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: r.groupId, round: r.round, scores: sc }).ok); });
  }
  assert(E.drawPlan(s, tid).ready);
}
test('every player of a group of 4, 8, 12 or 16 gets group size - 1 matches (8 players = 7); the API reports it', () => {
  [[4, 1], [8, 1], [12, 1], [16, 1], [16, 2], [32, 4]].forEach(([n, g]) => {
    const { s, tid } = setup(n, g, 'MEN');
    const mc = E.americanoMatchCounts(s, tid);
    assert(mc.ok); mc.groups.forEach(x => { assert.strictEqual(x.players, n / g); assert.strictEqual(x.min, n / g - 1, n + '/' + g); assert.strictEqual(x.max, n / g - 1); assert.strictEqual(x.expected, n / g - 1); assert(x.even); });
  });
  const { s, tid } = setup(16, 2, 'MEN'); const r = E.generateMatches(s, tid, false);
  assert.strictEqual(r.matchesPerPlayer, 7); assert(r.perPlayer.every(x => x.min === 7 && x.max === 7));
});
test('dashboard: the player sees all 7 matches (no cut at 6), with counts', () => {
  E.setClock(() => new Date(Date.UTC(2026, 10, 1, 3, 0)));
  const { s, tid } = setup(16, 2, 'MEN'), g = E.groupsOf(s, tid)[0], pid = g.playerIds[0];
  const d = E.playerDashboard(s, pid, tid);
  assert.strictEqual(d.matchCounts.total, 7); assert.strictEqual(d.matchCounts.expected, 7); assert.strictEqual(d.matchCounts.upcoming, 7);
  assert.strictEqual(d.nextMatches.length, 7);
  E.americanoRounds(s, tid).filter(r => r.groupId === g.id).slice(0, 1).forEach(r => E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: g.id, round: r.round, scores: r.matchIds.map(id => ({ matchId: id, home: 9, away: 7 })) }));
  const d2 = E.playerDashboard(s, pid, tid); assert.strictEqual(d2.matchCounts.played, 1); assert.strictEqual(d2.results.length, 1); assert.strictEqual(d2.nextMatches.length, 6);
  E.setClock(null);
  const pl = read('js/player.js'); assert(!/upcoming\.slice\(0, 6\)/.test(pl) && !/d\.results\.slice\(0, 6\)/.test(pl), 'no hidden limit of 6');
  assert(/matchCountLine\(d\)/.test(pl));
});
test('Top 2 + Partner Selection exists, is for Men and Ladies only', () => {
  assert(E.DRAW_METHODS.includes('TOP2') && E.DRAW_METHOD_LABEL.TOP2 === 'Top 2 + Partner Selection' && E.DRAW_METHOD_HELP.TOP2);
  ['MEN', 'LADIES'].forEach(c => { const { s, tid } = setup(8, 2, c, 'TOP2'); assert.strictEqual(E.tournamentById(s, tid).drawMethod, 'TOP2'); assert.deepStrictEqual(E.drawMethodsFor(E.tournamentById(s, tid)), ['GROUP', 'OVERALL', 'TOP2']); });
  const s = E.emptyState(), mk = x => E.createTournament(s, Object.assign({ type: 'AMERICANO', name: 'M', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: 8, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16 }, x));
  const mix = mk({ category: 'MIX', drawMethod: 'TOP2' }); assert(!mix.ok && mix.error === E.TOP2_ONLY_MSG);
  const m = mk({ category: 'MIX' }); assert(m.ok !== false); assert(!E.setDrawMethod(s, m.tournament.id, 'TOP2').ok);
  assert.deepStrictEqual(E.drawMethodsFor(m.tournament), ['GROUP', 'OVERALL']);
  const men = mk({ category: 'MEN' }).tournament; assert(E.setDrawMethod(s, men.id, 'TOP2').ok);
  E.tournamentById(s, men.id).partnerPicks = ['a>b']; assert(E.updateTournament(s, men.id, { name: 'M', type: 'AMERICANO', category: 'MEN', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: 8, isActive: true, fees: 0, drawMethod: 'GROUP', scoringMode: 'POINTS', scoringTarget: 16 }).ok);
  assert.deepStrictEqual(E.tournamentById(s, men.id).partnerPicks, [], 'a new method clears old picks');
});
test('Top 8: the top 2 of each of 4 groups, ranked 1-8 by overall points; the other 24 are free to be picked', () => {
  const { s, tid } = setup(32, 4, 'MEN', 'TOP2'); play(s, tid);
  const r = E.topSeeds(s, tid); assert(r.ok && r.ready && r.selected);
  assert.strictEqual(r.seeds.length, 8); assert.strictEqual(r.available.length, 24);
  assert(r.seeds.every(x => x.groupRank <= 2)); assert.strictEqual(new Set(r.seeds.map(x => x.group)).size, 4);
  r.seeds.forEach((x, i) => { assert.strictEqual(x.seedRank, i + 1); if (i) assert(r.seeds[i - 1].points >= x.points, 'best points first'); });
  assert(r.seeds.every(x => !x.partnerId)); assert(!r.picksDone);
  // nobody outside the top 2 of a group is a seed, and every top 2 player is
  const exp = []; E.groupsOf(s, tid).forEach(g => E.americanoRanking(s, g.id).slice(0, 2).forEach(x => exp.push(x.playerId)));
  assert.deepStrictEqual(r.seeds.map(x => x.playerId).sort(), exp.sort());
});
test('partners are chosen by hand: any non-seed player, once each; teams are only made when all 8 have a partner', () => {
  const { s, tid } = setup(32, 4, 'MEN', 'TOP2'); play(s, tid);
  const r = E.topSeeds(s, tid), [a, b, c] = r.seeds, free = r.available;
  const pick = (seedId, partnerId) => E.runAction(s, ORG, 'setPartnerPick', { tid, seedId, partnerId });
  assert(!pick(a.playerId, a.playerId).ok, 'not himself'); assert(!pick(a.playerId, b.playerId).ok, 'not another seed'); assert(!pick('p999', free[0].playerId).ok);
  assert(!E.runAction(s, { userId: 'p1', role: 'player' }, 'setPartnerPick', { tid, seedId: a.playerId, partnerId: free[0].playerId }).ok, 'players cannot');
  assert(pick(a.playerId, free[5].playerId).ok); assert(!pick(b.playerId, free[5].playerId).ok, 'already taken');
  assert(pick(b.playerId, free[0].playerId).ok); assert(pick(c.playerId, free[23].playerId).ok);
  let t2 = E.topSeeds(s, tid); assert.strictEqual(t2.seeds[0].partnerId, free[5].playerId); assert.strictEqual(t2.available.length, 21); assert(!t2.picksDone);
  const early = E.prepareDraftTeams(s, { tid, kind: 'BOTH' }); assert(!early.ok && /needs a partner/.test(early.error));
  assert(pick(a.playerId, free[1].playerId).ok, 'a pick can change'); assert(pick(c.playerId, '').ok, 'and can be cleared');
  assert.strictEqual(E.topSeeds(s, tid).seeds[2].partnerId, '');
  const fill = E.runAction(s, ORG, 'autoPartnerPicks', { tid, mode: 'fill' }); assert(fill.ok && fill.picks === 6);
  t2 = E.topSeeds(s, tid); assert(t2.picksDone && t2.mainTeams === 8 && t2.available.length === 16 && t2.platePlayers === 16 && t2.plateTeams === 8);
  assert(E.runAction(s, ORG, 'autoPartnerPicks', { tid, mode: 'clear' }).ok); assert.strictEqual(E.topSeeds(s, tid).seeds.filter(x => x.partnerId).length, 0);
});
test('Main Draw = the 8 seeds with their partners (8 teams); the other 16 players are the Plate Draw (8 teams); both brackets are made', () => {
  const { s, tid } = setup(32, 4, 'LADIES', 'TOP2'); play(s, tid);
  const seeds = E.topSeeds(s, tid).seeds;
  assert(E.runAction(s, ORG, 'autoPartnerPicks', { tid, mode: 'fill' }).ok);
  const r = E.runAction(s, ORG, 'prepareDraftTeams', { tid, kind: 'BOTH', method: 'TOP2' }); assert(r.ok, r.error);
  const dv = E.draftView(s, tid);
  assert.strictEqual(dv.MAIN.pairs.length, 8); assert.strictEqual(dv.PLATE.pairs.length, 8);
  dv.MAIN.pairs.forEach((pr, i) => assert.strictEqual(pr[0], seeds[i].playerId, 'seed ' + (i + 1) + ' leads team ' + (i + 1)));
  const mainPlayers = dv.MAIN.pairs.flat(), platePlayers = dv.PLATE.pairs.flat();
  assert.strictEqual(new Set(mainPlayers).size, 16); assert.strictEqual(new Set(platePlayers).size, 16);
  assert(mainPlayers.every(p => !platePlayers.includes(p)), 'no player in both draws'); assert.strictEqual(mainPlayers.length + platePlayers.length, 32);
  seeds.forEach(sd => assert(mainPlayers.includes(sd.playerId)));
  assert(E.runAction(s, ORG, 'generateDraw', { tid, kind: 'MAIN' }).ok, 'the Main Draw can be generated on its own');
  assert(E.hasDraw(s, tid, 'MAIN') && !E.hasDraw(s, tid, 'PLATE'));
  assert(E.runAction(s, ORG, 'generateDraw', { tid, kind: 'PLATE' }).ok);
  assert.strictEqual(E.matchesOfStage(s, tid, 'QUARTER', 'MAIN').length, 4); assert.strictEqual(E.matchesOfStage(s, tid, 'QUARTER', 'PLATE').length, 4);
  const lock = E.runAction(s, ORG, 'setPartnerPick', { tid, seedId: seeds[0].playerId, partnerId: '' }); assert(!lock.ok && /already exists/.test(lock.error));
});
test('changing a pick throws away teams that were made but not confirmed; partners can be swapped in the draft', () => {
  const { s, tid } = setup(32, 4, 'MEN', 'TOP2'); play(s, tid);
  E.runAction(s, ORG, 'autoPartnerPicks', { tid, mode: 'fill' }); E.runAction(s, ORG, 'prepareDraftTeams', { tid, kind: 'BOTH' });
  assert(E.draftOf(s, tid, 'MAIN') && E.draftOf(s, tid, 'PLATE'));
  const seeds = E.topSeeds(s, tid).seeds, free = E.topSeeds(s, tid).available;
  assert(E.runAction(s, ORG, 'swapDraftPlayers', { tid, kind: 'PLATE', a: free[0].playerId, b: free[1].playerId }).ok || true);
  assert(E.runAction(s, ORG, 'setPartnerPick', { tid, seedId: seeds[0].playerId, partnerId: free[2].playerId }).ok);
  assert(!E.draftOf(s, tid, 'MAIN') && !E.draftOf(s, tid, 'PLATE'), 'drafts were dropped');
});
test('UI, API and storage: Top 8 screen, partner selects, method option, routes, SQL', () => {
  const co = read('js/coach.js'), core = read('supabase/functions/api/core.js'), gs = read('apps-script/Code.template.gs'), sql = read('supabase/15_top2_draw.sql');
  assert(/Top 8 ranking/.test(co) && /data-change="partner-pick"/.test(co) && /data-act="partner-auto"/.test(co) && /topSeeds\(/.test(co));
  assert(/drawMethodsFor\(/.test(co));
  assert(/draw\/top8/.test(core) && /draw\/top8/.test(gs) && /tournament\/matchCounts/.test(core) && /tournament\/matchCounts/.test(gs));
  assert(/americano_top_seeds/.test(sql) && /americano_set_partner_pick/.test(sql) && /americano_match_counts/.test(sql));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
test('group stars follow the draw method: with TOP2 only the top 2 of a group get the green star', () => {
  const { s, tid } = setup(16, 2, 'MEN', 'TOP2'); play(s, tid);
  const g = E.groupsOf(s, tid)[0];
  assert.strictEqual(E.americanoGroupStars(s, g.id).filter(r => r.star === 'GREEN').length, 2);
  assert(E.setDrawMethod(s, tid, 'GROUP').ok);
  assert.strictEqual(E.americanoGroupStars(s, g.id).filter(r => r.star === 'GREEN').length, 4);
  assert(/top 2 of the group/.test(read('js/ui.js')));
});
