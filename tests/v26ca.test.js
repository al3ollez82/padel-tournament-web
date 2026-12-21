'use strict';
// v26ca: Events independent of Tournaments, ranked by GROUP. The pure rules (supabase/functions/api/events/groups.js) and the
// screens' wiring. The database and routes (tests A to E of the spec) are in supabase/tests/api.test.mjs.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };

(async () => {
  const G = await import(path.join(root, 'supabase/functions/api/events/groups.js'));
  assert.ok(/^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION), 'version 26ca-1 or later'); ok();

  // ---- points: win 3, tie 1, loss 0, for the group; every pair's games add up under its group
  assert.deepStrictEqual(G.POINTS, { WIN: 3, TIE: 1, LOSS: 0 });
  const groups = ['Six on Fire', 'Smash Queens', 'Net Ninjas', 'Golden Lobs'].map((name, i) => ({ id: 'g' + i, name, sort: i }));
  const M = (a, b, sa, sb, status) => ({ stage: 'GROUP', status: status || 'CONFIRMED', group_a_id: a, group_b_id: b, score_a: sa, score_b: sb });
  const t = G.standings(groups, [M('g0', 'g1', 6, 3), M('g0', 'g2', 4, 6), M('g0', 'g3', 5, 5), M('g1', 'g2', 6, 0), M('g3', 'g1', 6, 2, 'PLAYED')]);
  assert.strictEqual(t.length, 4, 'one row per group, never per player');
  const six = t.find((r) => r.groupId === 'g0');
  assert.deepStrictEqual([six.played, six.won, six.tied, six.lost, six.points, six.gamesWon, six.gamesLost, six.diff], [3, 1, 1, 1, 4, 15, 14, 1]);
  assert.strictEqual(t.find((r) => r.groupId === 'g3').played, 1, 'a result not confirmed yet does not count');
  assert.ok(t.every((r) => !('playerId' in r)), 'no player in the table');
  ok();

  // ---- order: points, games won, difference; still level -> flagged until the organizer orders them
  const lv = G.standings(groups.slice(0, 2), [M('g0', 'g1', 4, 4)]);
  assert.ok(lv.every((r) => r.tieFlag), 'level on everything: flagged');
  const decided = G.standings(groups.slice(0, 2).map((g, i) => Object.assign({}, g, { tie_order: 2 - i })), [M('g0', 'g1', 4, 4)]);
  assert.deepStrictEqual(decided.map((r) => [r.name, r.rank, r.tieFlag]), [['Smash Queens', 1, false], ['Six on Fire', 2, false]], 'the organizer decided');
  const gw = G.standings(groups.slice(0, 3), [M('g0', 'g2', 6, 2), M('g1', 'g2', 7, 5)]);
  assert.deepStrictEqual(gw.map((r) => r.name), ['Smash Queens', 'Six on Fire', 'Net Ninjas'], 'same points: more games won first');
  ok();

  // ---- schedule: every group meets every other; pairs come from the group; a player never twice in one match
  let k = 0;
  const members = (g) => [0, 1, 2, 3, 4, 5].map((i) => g + 'p' + i);
  const plan = G.generate({ groups: groups.map((g) => ({ id: g.id, members: members(g.id) })), perFixture: 3, legs: 1, courts: ['c1', 'c2', 'c3'], date: '2027-01-23', start: '18:00', minutes: 30, autoPairs: true, newId: (p) => p + (++k) });
  assert.strictEqual(plan.matches.length, 18, '4 groups: 6 meetings x 3 matches');
  assert.ok(plan.matches.every((m) => m.group_a_id !== m.group_b_id && m.players.length === 4));
  assert.ok(plan.matches.every((m) => m.players.every((p) => p.player_id.startsWith(p.group_id + 'p')) && new Set(m.players.map((p) => p.player_id)).size === 4), 'each pair from its own group');
  assert.deepStrictEqual(G.clashes(plan.matches, 30), [], 'no court or player in two matches at once');
  ok();

  // ---- the final: 1st v 2nd, only when every group match is confirmed or cancelled; a pair from its own group
  const done = [M('g0', 'g1', 6, 3), M('g2', 'g3', 6, 1), M('g0', 'g2', 6, 4), M('g1', 'g3', 6, 2)];
  const f = G.finalists(G.standings(groups, done), done);
  assert.deepStrictEqual([f.a, f.b], ['g0', 'g2']);
  assert.ok(G.finalists(G.standings(groups, done), done.concat([M('g0', 'g3', null, null, 'SCHEDULED')])).error, 'a group match still open');
  const fm = { group_a_id: 'g0', group_b_id: 'g2' };
  assert.strictEqual(G.pairProblem(fm, 'A', ['g0p0', 'g0p1'], members), '');
  assert.ok(G.pairProblem(fm, 'A', ['g0p0', 'g2p1'], members), 'a pair is not from two groups');
  ok();

  // ---- the screens
  const ui = read('js/eventplay.js'), ev = read('js/events.js'), idx = read('index.html'), sw = read('service-worker.js');
  assert.ok(idx.includes('js/eventplay.js') && sw.includes("'js/eventplay.js'"), 'loaded and cached');
  for (const f2 of ['groupsTab', 'scheduleTab', 'resultsTab', 'standingsTab', 'finalTab', 'historyTab', 'playerView', 'groupDetail']) assert.ok(new RegExp('function ' + f2 + '\\(').test(ui), f2);
  for (const r of ['events/groups/save', 'events/members/add', 'events/captain', 'events/courts/set', 'events/schedule/generate', 'events/match/save', 'events/result', 'events/tie/set', 'events/final/open', 'events/final/pick', 'events/history']) assert.ok(ui.includes("'" + r + "'"), r);
  assert.ok(/LIVE_TABS = \['overview', 'groups', 'players', 'schedule', 'results', 'standings', ('stats', )?'final', 'history'/.test(ev) && /LEGACY_TABS/.test(ev) && /UI\.evPlay\.playerView/.test(ev));
  const shown = ui.replace(/\/\*[\s\S]*?\*\//, '').replace(/no individual ranking|tournament rankings?|Players are not ranked/gi, '').replace(/Player ranking/g, '')      // 26cx: Ali asked for "Player ranking" of the pairs inside each flight (no event-wide player ranking);
  assert.ok(!/ranking/i.test(shown), 'no player ranking on any event screen');
  ok();
  console.log(n + ' v26ca tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
