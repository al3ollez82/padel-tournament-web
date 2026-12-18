'use strict';
// v26cw: groups (squads) can score points per set won, weighted per round (events.settings.scoring), group and knockout matches.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;

(async () => {
  const G = await import(path.join(root, 'supabase/functions/api/events/groups.js'));
  assert.ok(/^26(c[w-z]|d[a-z])-1$/.test(E.APP_VERSION), 'version 26cw-1 or later'); n++;
  assert.deepStrictEqual(G.scoringOf({}), { mode: 'MATCHES', perRound: {} });
  assert.deepStrictEqual(G.scoringOf({ settings: { scoring: { mode: 'SETS', perRound: { ' Round  2 ': 2, x: 12 } } } }), { mode: 'SETS', perRound: { 'round 2': 2 } }); n++;
  const rounds = [{ id: 'r1', number: 1, name: 'Round 1' }, { id: 'r9', number: 9, name: '' }];
  assert.deepStrictEqual([G.roundLabelOf({ round_id: 'r1' }, rounds), G.roundLabelOf({ round_id: 'r9' }, rounds), G.roundLabelOf({ ko_round: 'Round 2', round_id: 'r1' }, rounds), G.roundLabelOf({}, rounds)], ['Round 1', 'Round 9', 'Round 2', '']); n++;
  const groups = [{ id: 'S', name: 'Team Santa' }, { id: 'G', name: 'Team Grinch' }];
  const m = (stage, round, a, b, sa, sb, extra) => Object.assign({ stage, status: 'CONFIRMED', group_a_id: 'S', group_b_id: 'G', round_id: round, score_a: a, score_b: b, sets_a: sa, sets_b: sb }, extra || {});
  const ms = [m('GROUP', 'r1', 10, 9, 2, 1), m('GROUP', 'r1', 3, 10, 0, 2), m('KNOCKOUT', '', 8, 4, 2, 0, { ko_round: 'Round 2' }), m('GROUP', '', 4, 10, 0, 2), m('FINAL', '', 10, 0, 2, 0)];
  const scoring = G.scoringOf({ settings: { scoring: { mode: 'SETS', perRound: { 'Round 1': 1, 'Round 2': 2, '': 3 } } } });
  const t = G.standings(groups, ms, { scoring, rounds });
  // Santa: 2x1 + 0 + 2x2 + 0 = 6; Grinch: 1 + 2 + 0 + 2x3 = 9. The final never counts.
  assert.deepStrictEqual(t.map((r) => [r.name, r.points, r.won, r.lost, r.setsWon, r.setsLost]), [['Team Grinch', 9, 2, 2, 5, 4], ['Team Santa', 6, 2, 2, 4, 5]]); n++;
  // without the setting nothing changes: 3 per win, group matches only
  const old = G.standings(groups, ms);
  assert.deepStrictEqual(old.map((r) => [r.name, r.points, r.played]), [['Team Grinch', 6, 3], ['Team Santa', 3, 3]]); n++;
  // level: same points, matches won, set and game difference and games conceded
  const lv = G.standings(groups, [m('GROUP', 'r1', 10, 9, 2, 1), m('GROUP', 'r1', 9, 10, 1, 2)], { scoring, rounds });
  assert.ok(lv.every((r) => r.tieFlag) && G.isLevel(lv[0], lv[1], scoring)); n++;
  const sql = read('supabase/59_event_set_points.sql');
  assert.ok(/sets_won/.test(sql) && /'SETS'/.test(sql) && /'KNOCKOUT'/.test(sql) && /perRound/.test(sql));
  assert.ok(read('supabase/tests/run.mjs').includes("'59_event_set_points.sql'") && read('supabase/tests/api.test.mjs').includes("'59_event_set_points.sql'")); n++;
  const ui = read('js/eventplay.js');
  assert.ok(/F\.evScoring/.test(ui) && /events\/scoring\/save/.test(ui) && /How the groups score/.test(ui) && /setMode\(play\)/.test(ui)); n++;
  assert.ok(/'events\/scoring\/save': 'MANAGER'/.test(read('supabase/functions/api/events/service.js'))); n++;
  console.log(n + ' v26cw tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
