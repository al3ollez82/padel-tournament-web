// Run with: node tests/v26e.test.js   (Update 26e: career match statistics, one-game dashboard, match filters)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E); require('./_creator-shim')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const rd = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const demo = () => E.buildDemoState();
const pl = (s, i) => s.players.filter(p => p.role === 'player')[i];
const C = (s, i) => ({ userId: pl(s, i).id, role: 'player' });
const day = (n) => { const d = new Date(E.todayIso() + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const single = (s, a, b, n, time, sets) => {
  const r = E.runAction(s, C(s, a), 'createPlayerMatch', { date: day(n), time, courtId: s.courts[0].id, side: 'A', type: 'INDIVIDUAL' }); assert(r.ok, r.error);
  assert(E.runAction(s, C(s, a), 'assignMatchPlayer', { id: r.match.id, playerId: pl(s, b).id, side: 'B' }).ok);
  if (sets) assert(E.runAction(s, C(s, a), 'submitMatchResult', { id: r.match.id, sets }).ok);
  return r.match;
};

test('career statistics: Create Match results add matches, wins, losses, sets and win rate straight away', () => {
  const s = demo(), a = pl(s, 0).id, b = pl(s, 1).id, c0 = E.careerStatsFor(s, a), c1b = E.careerStatsFor(s, b);
  single(s, 0, 1, -1, '09:00', [[6, 2], [3, 6], [6, 3]]);
  const c = E.careerStatsFor(s, a), d = E.careerStatsFor(s, b);
  assert.strictEqual(c.played, c0.played + 1); assert.strictEqual(c.wins, c0.wins + 1); assert.strictEqual(c.losses, c0.losses);
  assert.strictEqual(c.setsWon, c0.setsWon + 2); assert.strictEqual(c.setsLost, c0.setsLost + 1);
  assert.strictEqual(d.losses, c1b.losses + 1); assert.strictEqual(d.setsWon, c1b.setsWon + 1); assert.strictEqual(d.setsLost, c1b.setsLost + 2);
  assert.strictEqual(c.winRate, Math.floor(c.wins * 100 / c.played));
  assert.strictEqual(E.winRatePct(1, 3), 33); assert.strictEqual(E.winRatePct(0, 0), 0);
});
test('career statistics: tournament and league matches still count (one scored set each)', () => {
  const s = demo(); const p = s.players.filter(x => x.role === 'player').find(x => E.statsFor(s, x.id).played > 0);
  const c = E.careerStatsFor(s, p.id); assert(c.played >= E.statsFor(s, p.id).played);
  assert.strictEqual(c.setsWon, E.statsFor(s, p.id).wins + E.leagueStatsFor(s, p.id, {}).wins);
});
test('match statistics: the six figures', () => {
  const s = demo(); single(s, 0, 1, -1, '09:00', [[6, 2], [6, 3]]);
  const st = E.playerMatchStats(s, pl(s, 0).id);
  assert.deepStrictEqual([st.totalMatches, st.wins, st.losses, st.setsWon, st.setsLost, st.winRate], [1, 1, 0, 2, 0, 100]);
  assert.deepStrictEqual([E.playerMatchStats(s, pl(s, 9).id).winRate, E.playerMatchStats(s, pl(s, 9).id).setsWon], [0, 0]);
});
test('dashboard: the active game, else only the last completed game, never the whole list', () => {
  const s = demo(), me = pl(s, 0).id, v = C(s, 0);
  assert.strictEqual(E.dashboardMatch(s, me, v).kind, 'NONE');
  single(s, 0, 1, -3, '09:00', [[6, 1], [6, 1]]); const last = single(s, 0, 2, -1, '10:00', [[6, 1], [1, 6], [6, 4]]);
  let d = E.dashboardMatch(s, me, v); assert.strictEqual(d.kind, 'LAST'); assert.strictEqual(d.match.id, last.id); assert.strictEqual(d.completedCount, 2);
  const open = E.runAction(s, v, 'createPlayerMatch', { date: day(2), time: '18:00', courtId: s.courts[0].id, side: 'A', type: 'TEAM' }).match;
  d = E.dashboardMatch(s, me, v); assert.strictEqual(d.kind, 'LAST'); assert.strictEqual(d.openCount, 1);                      // waiting for players is not active
  const act = single(s, 0, 3, 1, '20:00');                                                                                   // both in, not played yet
  const act2 = single(s, 0, 4, 2, '20:00');
  d = E.dashboardMatch(s, me, v); assert.strictEqual(d.kind, 'ACTIVE'); assert.strictEqual(d.match.id, act.id); assert.strictEqual(d.activeCount, 2);   // the soonest
  assert(open && act2);
});
test('filters: date (single / range), win / lose, player; all combine', () => {
  const s = demo(), v = C(s, 0), me = pl(s, 0).id;
  single(s, 0, 1, -2, '09:00', [[6, 2], [6, 3]]); single(s, 0, 2, -5, '10:00', [[3, 6], [2, 6]]); single(s, 1, 2, -4, '11:00', [[6, 0], [6, 0]]);
  const L = (o) => E.playerMatchesList(s, v, Object.assign({ type: 'INDIVIDUAL' }, o)).length;
  assert.strictEqual(L({}), 3);
  assert.strictEqual(L({ from: day(-2), to: day(-2) }), 1); assert.strictEqual(L({ from: day(-6), to: day(-4) }), 2); assert.strictEqual(L({ from: day(-3) }), 1); assert.strictEqual(L({ to: day(-3) }), 2);
  assert.strictEqual(L({ result: 'WIN' }), 1, 'win for the viewer'); assert.strictEqual(L({ result: 'LOSS' }), 1);
  assert.strictEqual(L({ playerId: me, result: 'WIN' }), 1);
  assert.strictEqual(L({ q: pl(s, 2).firstName }), 2, 'every match involving that player');
  assert.strictEqual(L({ q: pl(s, 2).firstName, result: 'WIN' }), 1, 'matches that player won');
  assert.strictEqual(L({ q: pl(s, 2).firstName, result: 'LOSS' }), 1);
  assert.strictEqual(L({ q: pl(s, 2).firstName, from: day(-5), to: day(-5), result: 'WIN' }), 1);
  assert.strictEqual(L({ q: pl(s, 2).firstName, from: day(-2) }), 0);
  const open = E.runAction(s, v, 'createPlayerMatch', { date: day(-1), time: '12:00', courtId: s.courts[0].id, side: 'A', type: 'INDIVIDUAL' }).match; assert(open);
  assert.strictEqual(L({ result: 'WIN' }), 1, 'unplayed matches are neither a win nor a loss');
});
test('structure: filters under Match status, View All, six-field tiles, endpoints', () => {
  const m = rd('js/match.js'), core = rd('supabase/functions/api/core.js'), gs = rd('apps-script/Code.template.gs');
  assert(/Match status/.test(m) && /By date/.test(m) && /By status/.test(m) && /By players/.test(m) && /View All/.test(m) && /type="date"/.test(m));
  assert(/Single date/.test(m) && /Range/.test(m) && /match-flt/.test(m));
  assert(!/tile\('Points'/.test(m) && !/tile\('Ranking'/.test(m), 'no extra fields in match statistics');
  assert(/pmatches\/dashboard/.test(core) && /pmatchesDashboard_/.test(gs) && /result: req\.result/.test(core) && /result: req\.result/.test(gs));
  assert(/Sets won/.test(rd('js/player.js')) && /statTiles/.test(rd('js/profile.js')));
});
console.log(`\n${passed} passed`);
