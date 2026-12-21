'use strict';
// v26bw: create the event from the approved preview. toCommit enrols players in the backing tournament the engine's way
// (fixed pairs = their teams; an Americano = one-player entries), and the create route and step 7 are wired.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };
const acct = (id, firstName, lastName) => ({ id, firstName, lastName, username: id, role: 'player', is_approved: true });
const COURTS = [{ id: 'c1', name: 'Court 1', isActive: true }];

(async () => {
  const T = await import(path.join(root, 'supabase/functions/api/events/structure.js'));
  const X = await import(path.join(root, 'supabase/functions/api/events/matching.js'));
  assert.ok(/^26(b[w-z]|c[a-z]|d[a-z])-1$/.test(E.APP_VERSION), 'version 26bw-1 or later'); ok();
  const A = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont'].map((nm, i) => acct('a' + i, ...nm.split(' ')));
  let k = 0; const newId = (p) => p + (++k);

  // ---- 26ca: changing partners (an Americano) cannot be an event of groups: every player is in one group, so it is an error
  const rot = { event: { name: 'Americano', eventDate: '2027-02-01' }, courts: [], groups: [{ name: 'A' }], squads: [], teams: [],
    players: ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Nobody Known'].map((name) => ({ name, group: 'A' })),
    matches: [{ number: '1', group: 'A', side1: ['Sara Ali', 'Maria Jose'], side2: ['Hana Khan', 'Noor Saleh'], court: 'Court 1', start: '19:00' }, { number: '2', group: 'A', side1: ['Sara Ali', 'Hana Khan'], side2: ['Maria Jose', 'Noor Saleh'], court: 'Court 1', start: '19:20' }] };
  rot.people = X.matchDraft(rot, A);
  const pr = T.buildPlan(rot, COURTS, {});
  assert.deepStrictEqual(pr.issues.filter((i) => i.level === 'error').map((i) => i.item).sort(), ['Hana Khan', 'Maria Jose', 'Noor Saleh', 'Sara Ali']);
  assert.match(pr.issues.find((i) => i.item === 'Sara Ali').message, /more than one pair/);
  ok();

  // ---- fixed pairs: each pair is a group of two; the match is pair against pair; unresolved names get an UNRESOLVED row only
  const fx = { event: { name: 'Cup', eventDate: '2027-02-01' }, courts: [], groups: [{ name: 'A' }], squads: [], players: [{ name: 'Nobody Known', group: 'A' }],
    teams: [{ name: 'One', group: 'A', players: ['Sara Ali', 'Maria Jose'] }, { name: 'Two', group: 'A', players: ['Hana Khan', 'Noor Saleh'] }],
    matches: [{ number: '1', group: 'A', side1: ['One'], side2: ['Two'], court: 'Court 1', start: '19:00' }] };
  fx.people = X.matchDraft(fx, A);
  const pf = T.buildPlan(fx, COURTS, {});
  assert.strictEqual(pf.kind, 'PAIRS'); assert.ok(!pf.issues.some((i) => i.level === 'error'), JSON.stringify(pf.issues));
  const r2 = T.toCommit(pf, { newId });
  const rows = (t) => r2.ops.filter((o) => o.table === t && o.op === 'insert').map((o) => o.row);
  assert.deepStrictEqual(rows('event_groups').map((g) => [g.name, g.pool]), [['One', 'A'], ['Two', 'A']]);
  assert.deepStrictEqual(rows('event_group_members').map((m) => m.player_id), ['a0', 'a1', 'a2', 'a3']);
  const m = rows('event_matches')[0];
  assert.deepStrictEqual([m.group_a_id, m.group_b_id], rows('event_groups').map((g) => g.id));
  assert.strictEqual(rows('event_players').find((p) => p.source_name === 'Nobody Known').status, 'UNRESOLVED');
  assert.strictEqual(new Set(rows('event_players').filter((p) => p.player_id).map((p) => p.player_id)).size, rows('event_players').filter((p) => p.player_id).length, 'one row per account');
  ok();

  // ---- wiring
  const svc = read('supabase/functions/api/events/service.js');
  assert.ok(svc.includes("'events/import/create': 'IMPORT'") && /commitKey: 'import:' \+ imp\.id/.test(svc) && /rpc\('events_write'/.test(svc));
  assert.ok(/needsApproval/.test(svc) && /P\.eligible\(/.test(svc), 'approval and active accounts are checked again');
  const ui = read('js/events.js');
  assert.ok(/createStep/.test(ui) && /step=create/.test(ui) && /'events\/import\/create'/.test(ui) && /LIVE_STEPS = [78]/.test(ui));
  ok();
  console.log(n + ' v26bw tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
