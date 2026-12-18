'use strict';
// v26ct: knockout matches for events (supabase/functions/api/events/knockout.js, structure.js, importer.js): set scores, positions
// ("Men's C Grinch 1", "Group A 1", "Winner Match 25", "Loser Match 29"), the flight ranking (set points first) and the fill.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };
const acct = (id, firstName, lastName) => ({ id, firstName, lastName, username: id, role: 'player', is_approved: true });
const COURTS = [{ id: 'c1', name: 'Court 1', isActive: true }, { id: 'c2', name: 'Court 2', isActive: true }];

(async () => {
  const K = await import(path.join(root, 'supabase/functions/api/events/knockout.js'));
  const T = await import(path.join(root, 'supabase/functions/api/events/structure.js'));
  const X = await import(path.join(root, 'supabase/functions/api/events/matching.js'));
  const I = await import(path.join(root, 'supabase/functions/api/events/importer.js'));
  assert.ok(/^26(c[t-z]|d[a-z])-1$/.test(E.APP_VERSION), 'version 26ct-1 or later'); ok();

  // ---- set scores: a third set that reaches 10 is a match tie-break, one game
  assert.deepStrictEqual(K.parseSets('5-4 4-5 10-8'), { sets: [[5, 4], [4, 5], [10, 8]], setsA: 2, setsB: 1, gamesA: 10, gamesB: 9, text: '5-4 4-5 10-8' });
  assert.deepStrictEqual(K.parseSets('5-0, 3-5, 6-10'), { sets: [[5, 0], [3, 5], [6, 10]], setsA: 1, setsB: 2, gamesA: 8, gamesB: 6, text: '5-0 3-5 6-10' }, 'the set winner wins, not the games');
  assert.strictEqual(K.parseSets('6-4 7-5').gamesA, 13);
  assert.match(K.parseSets('5-5').error, /level/); assert.match(K.parseSets('five').error, /not a set score/); assert.match(K.parseSets('').error, /set scores/);
  ok();

  // ---- positions
  const FL = ["Men's A", "Men's B", 'Group A', 'Group B'], GR = [{ key: 'g1', name: 'Team Santa' }, { key: 'g2', name: 'Team Grinch' }];
  const P = (t) => K.parseSlot(t, FL, GR);
  assert.deepStrictEqual(P("Men's A Grinch 1"), { kind: 'F', flight: "Men's A", groupKey: 'g2', rank: 1 });
  assert.deepStrictEqual(P("men’s b team santa 2"), { kind: 'F', flight: "Men's B", groupKey: 'g1', rank: 2 }, 'case, apostrophe and "Team" do not matter');
  assert.deepStrictEqual(P('Group A 1'), { kind: 'F', flight: 'Group A', groupKey: '', rank: 1 });
  assert.deepStrictEqual(P('Group B 2nd'), { kind: 'F', flight: 'Group B', groupKey: '', rank: 2 });
  assert.deepStrictEqual(P('Winner Group A'), { kind: 'F', flight: 'Group A', groupKey: '', rank: 1 });
  assert.deepStrictEqual(P('Runner-up Group B'), { kind: 'F', flight: 'Group B', groupKey: '', rank: 2 });
  assert.deepStrictEqual(P('Winner Match 25'), { kind: 'W', matchNo: 25 }); assert.deepStrictEqual(P('winner of match 7'), { kind: 'W', matchNo: 7 });
  assert.deepStrictEqual(P('Loser Match 29'), { kind: 'L', matchNo: 29 });
  assert.strictEqual(P('Sara Ali'), null); assert.strictEqual(P("Men's C Grinch 1"), null, 'an unknown flight'); assert.strictEqual(P("Men's A Elves 1"), null, 'an unknown squad');
  assert.strictEqual(K.slotLabel(K.slotCode(P("Men's A Grinch 1"), (k) => 'id_' + k), (id) => (id === 'id_g2' ? 'Team Grinch' : '')), "Men's A · Team Grinch 1");
  assert.strictEqual(K.slotLabel('F|Group A||2'), 'Group A · 2nd'); assert.strictEqual(K.slotLabel('L|29'), 'Loser of match 29');
  ok();

  // ---- the flight ranking and the fill, on rows as the database holds them
  const pl = (side, a, b, g) => [{ side, slot: 1, player_id: a, group_id: g }, { side, slot: 2, player_id: b, group_id: g }];
  const gm = (no, flight, A, B, sets) => {
    const p = sets ? K.parseSets(sets) : null;
    return { id: 'm' + no, match_no: no, stage: 'GROUP', flight, status: p ? 'CONFIRMED' : 'SCHEDULED', group_a_id: 'S', group_b_id: 'G', score_a: p ? p.gamesA : null, score_b: p ? p.gamesB : null,
      sets_a: p ? p.setsA : null, sets_b: p ? p.setsB : null, version: 1, players: pl('A', A[0], A[1], 'S').concat(pl('B', B[0], B[1], 'G')) };
  };
  const ko = (no, a, b) => ({ id: 'k' + no, match_no: no, stage: 'KNOCKOUT', status: 'SCHEDULED', group_a_id: (K.slotOf(a) || {}).groupId || null, group_b_id: (K.slotOf(b) || {}).groupId || null, slot_a: a, slot_b: b, version: 1, players: [] });
  const groups = [{ id: 'S', name: 'Team Santa' }, { id: 'G', name: 'Team Grinch' }];
  const ms = [gm(1, 'F1', ['s1', 's2'], ['g1', 'g2'], '5-3 4-5 10-8'), gm(2, 'F1', ['s3', 's4'], ['g3', 'g4'], '2-5 1-5'), gm(3, 'F1', ['s1', 's2'], ['g3', 'g4'], '5-0 5-1'), gm(4, 'F1', ['s3', 's4'], ['g1', 'g2']),
    ko(10, 'F|F1|S|1', 'F|F1|G|2'), ko(11, 'F|F1|G|1', 'F|F1|S|2'), ko(12, 'W|10', 'W|11'), ko(13, 'L|10', 'L|11'), ko(14, 'F|F1||1', 'F|F1||4')];
  let t = K.flightTables(groups, ms);
  assert.strictEqual(t[0].done, false);
  assert.deepStrictEqual(K.fillOps(groups, ms, 'now').ops.length, 0, 'nothing is filled before the flight ends'); ok();
  Object.assign(ms[3], { status: 'CONFIRMED', score_a: 10, score_b: 8, sets_a: 2, sets_b: 0 });
  t = K.flightTables(groups, ms);
  const S = t[0].groups.find((g) => g.groupId === 'S'), G2 = t[0].groups.find((g) => g.groupId === 'G');
  assert.deepStrictEqual(S.pairs.map((p) => [p.playerIds.join('+'), p.points, p.won, p.setDiff]), [['s1+s2', 4, 2, 3], ['s3+s4', 2, 1, 0]]);
  assert.deepStrictEqual(G2.pairs.map((p) => [p.playerIds.join('+'), p.points, p.won]), [['g3+g4', 2, 1], ['g1+g2', 1, 0]]);
  assert.deepStrictEqual(t[0].all.map((p) => p.playerIds.join('+')), ['s1+s2', 'g3+g4', 's3+s4', 'g1+g2'], 'all pairs of the flight: set points, then matches won, set and game difference');
  const apply = (ops) => ops.forEach((o) => {
    const m = ms.find((x) => x.id === (o.key ? o.key.match_id || o.key.id : o.row.match_id));
    if (o.table === 'event_match_players' && o.op === 'delete') m.players = m.players.filter((p) => !(p.side === o.key.side && p.slot === o.key.slot));
    else if (o.table === 'event_match_players') m.players.push(o.row); else Object.assign(m, o.row);
  });
  const side = (no, s) => ms.find((m) => m.match_no === no).players.filter((p) => p.side === s).map((p) => p.player_id).join('+');
  apply(K.fillOps(groups, ms, 'now').ops);
  assert.deepStrictEqual([side(10, 'A'), side(10, 'B'), side(11, 'A'), side(11, 'B'), side(14, 'A'), side(14, 'B')], ['s1+s2', 'g1+g2', 'g3+g4', 's3+s4', 's1+s2', 'g1+g2']);
  assert.deepStrictEqual([ms[8].group_a_id, ms[8].group_b_id], ['S', 'G'], 'an overall place takes its pair\'s group');
  assert.strictEqual(K.fillOps(groups, ms, 'now').ops.length, 0, 'filling twice changes nothing'); ok();
  const done = (no, sets) => { const p = K.parseSets(sets); Object.assign(ms.find((m) => m.match_no === no), { status: 'CONFIRMED', score_a: p.gamesA, score_b: p.gamesB, sets_a: p.setsA, sets_b: p.setsB }); apply(K.fillOps(groups, ms, 'now').ops); };
  done(10, '5-1 5-1'); done(11, '1-5 2-5');
  const m12 = ms.find((m) => m.match_no === 12), m13 = ms.find((m) => m.match_no === 13);
  assert.deepStrictEqual([side(12, 'A'), side(12, 'B'), m12.group_a_id, m12.group_b_id], ['s1+s2', 's3+s4', 'S', 'S'], 'two pairs of one group may meet in a knockout match');
  assert.deepStrictEqual([side(13, 'A'), side(13, 'B')], ['g1+g2', 'g3+g4'], 'the losers play the 3rd-place match');
  // a corrected result moves the pair, while the next match is unplayed
  Object.assign(ms.find((m) => m.match_no === 11), { status: 'SCHEDULED', score_a: null, score_b: null, sets_a: null, sets_b: null }); apply(K.fillOps(groups, ms, 'now').ops);
  assert.deepStrictEqual([side(12, 'B'), m12.group_b_id], ['', null]);
  ok();

  // ---- import: a group-stage event with pools and a bracket written as places and winners (each pair its own group)
  const A = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont', 'Zainab Omar', 'Amal Aziz', 'Rana Sami'].map((nm, i) => acct('a' + i, ...nm.split(' ')));
  const doc = 'Pairs Cup. Group A: Sara Ali & Maria Jose v Hana Khan & Noor Saleh. Group B: Lea Dupont & Zainab Omar v Amal Aziz & Rana Sami. Match 3: Group A 1 v Group B 2. Match 4: Winner Group B v Runner-up Group A. Match 5: Winner Match 3 v Winner Match 4. Match 6: Loser Match 3 v Loser Match 4. Court 1 18:00 19:00 20:00 21:00';
  const mt = (no, g, s1, s2, start) => ({ number: String(no), round: '', group: g, side1: s1, side2: s2, court: 'Court 1', date: '', start, end: '', format: '', notes: '', quote: '' });
  const raw = { fields: [{ field: 'name', value: 'Pairs Cup', quote: 'Pairs Cup' }], courts: [], groups: [{ name: 'Group A', quote: '' }, { name: 'Group B', quote: '' }],
    players: ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont', 'Zainab Omar', 'Amal Aziz', 'Rana Sami'].map((name, i) => ({ name, group: i < 4 ? 'Group A' : 'Group B', team: '', ranking: '', level: '', quote: '' })), teams: [], squads: [], missing: [],
    matches: [mt(1, 'Group A', ['Sara Ali', 'Maria Jose'], ['Hana Khan', 'Noor Saleh'], '18:00'), mt(2, 'Group B', ['Lea Dupont', 'Zainab Omar'], ['Amal Aziz', 'Rana Sami'], '18:00'),
      mt(3, '', ['Group A 1'], ['Group B 2'], '19:00'), mt(4, '', ['Winner Group B'], ['Runner-up Group A'], '20:00'), mt(5, '', ['Winner Match 3'], ['Winner Match 4'], '21:00'), mt(6, '', ['Loser Match 3'], ['Loser Match 4'], '21:00')] };
  const { draft } = I.analyse(raw, doc);
  assert.deepStrictEqual([draft.matches.length, draft.knockouts.length], [2, 4], 'positions become knockout matches, never players');
  draft.people = X.matchDraft(draft, A);
  assert.ok(!draft.people.some((p) => /Group|Winner|Loser/.test(p.name)));
  const plan = T.buildPlan(draft, COURTS, {});
  assert.strictEqual(plan.kind, 'PAIRS');
  assert.deepStrictEqual(plan.issues.filter((i) => i.level === 'error'), []);
  assert.deepStrictEqual(plan.knockouts.map((k) => [k.slotA.kind, k.slotA.rank || k.slotA.matchNo, k.slotB.kind]), [['F', 1, 'F'], ['F', 1, 'F'], ['W', 3, 'W'], ['L', 3, 'L']]);
  let c = 0; const rows = T.toCommit(plan, { newId: (p) => p + (++c) });
  const kos = rows.ops.filter((o) => o.table === 'event_matches' && o.row.stage === 'KNOCKOUT').map((o) => o.row);
  assert.deepStrictEqual(kos.map((r) => [r.match_no, r.slot_a, r.slot_b, r.group_a_id]), [[3, 'F|Group A||1', 'F|Group B||2', null], [4, 'F|Group B||1', 'F|Group A||2', null], [5, 'W|3', 'W|4', null], [6, 'L|3', 'L|4', null]]);
  assert.strictEqual(rows.totals.knockouts, 4);
  // problems are reported: an unknown position, a missing match, a place that does not exist
  const bad = JSON.parse(JSON.stringify(draft));
  bad.knockouts = [{ number: '7', bracket: '', round: '', side1: ['Group C 1'], side2: ['Winner Match 9'], court: '', date: '', start: '', end: '', quote: '' }, { number: '8', bracket: '', round: '', side1: ['Group A 3'], side2: ['Group B 1'], court: '', date: '', start: '', end: '', quote: '' }];
  const msgs = T.buildPlan(bad, COURTS, {}).issues.filter((i) => i.level === 'error').map((i) => i.message).join(' | ');
  assert.match(msgs, /"Group C 1" is not a position/); assert.match(msgs, /no match 9/); assert.match(msgs, /has 2 pairs in Group A/);
  ok();

  // ---- the SQL, the routes and the screens
  const sql = read('supabase/58_event_knockouts.sql');
  assert.ok(/'KNOCKOUT'/.test(sql) && /slot_a/.test(sql) && /sets_a/.test(sql) && /set_scores/.test(sql) && /a knockout match needs a winner/.test(sql));
  assert.ok(read('supabase/tests/run.mjs').includes("'58_event_knockouts.sql'") && read('supabase/tests/api.test.mjs').includes("'58_event_knockouts.sql'"));
  const play = read('supabase/functions/api/events/play.js');
  assert.ok(/fillKnockouts/.test(play) && /'events\/knockout\/fill'/.test(play) && /setScores/.test(play));
  assert.ok(/'events\/knockout\/fill': 'MANAGER'/.test(read('supabase/functions/api/events/service.js')));
  const ui = read('js/eventplay.js');
  assert.ok(/flightsHtml/.test(ui) && /evk-fill/.test(ui) && (/name="sets"/.test(ui) || /setsGrid/.test(ui)) && /usesSets/.test(ui));
  assert.ok(/Knockout matches/.test(read('js/events.js')));
  ok();
  console.log(n + ' v26ct tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
