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
  assert.ok(/^26b[w-z]-1$/.test(E.APP_VERSION), 'version 26bw-1 or later'); ok();
  const A = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont'].map((nm, i) => acct('a' + i, ...nm.split(' ')));
  let k = 0; const newId = (p) => p + (++k);

  // ---- Americano: every matched player in its groups or matches gets one one-player entry; unresolved names get none
  const rot = { event: { name: 'Americano', eventDate: '2027-02-01' }, courts: [], groups: [{ name: 'A' }], squads: [], teams: [],
    players: ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Nobody Known'].map((name) => ({ name, group: 'A' })),
    matches: [{ number: '1', group: 'A', side1: ['Sara Ali', 'Maria Jose'], side2: ['Hana Khan', 'Noor Saleh'], court: 'Court 1', start: '19:00' }, { number: '2', group: 'A', side1: ['Sara Ali', 'Hana Khan'], side2: ['Maria Jose', 'Noor Saleh'], court: 'Court 1', start: '19:20' }] };
  rot.people = X.matchDraft(rot, A);
  const pr = T.buildPlan(rot, COURTS, {});
  const r1 = T.toCommit(pr, { tournamentId: 't1', newId, today: '2026-12-11' });
  assert.deepStrictEqual(r1.teams.map((t) => t.playerIds), [['a0'], ['a1'], ['a2'], ['a3']]);
  assert.ok(r1.teams.every((t) => t.enrolledOn === '2026-12-11'));
  assert.strictEqual(r1.players.find((p) => p.source_name === 'Nobody Known').status, 'UNRESOLVED');
  assert.strictEqual(new Set(r1.players.filter((p) => p.player_id).map((p) => p.player_id)).size, r1.players.filter((p) => p.player_id).length, 'one row per account');
  ok();

  // ---- fixed pairs keep their teams (two players), dated
  const fx = { event: { name: 'Cup', eventDate: '2027-02-01' }, courts: [], groups: [{ name: 'A' }], squads: [], players: [],
    teams: [{ name: 'One', group: 'A', players: ['Sara Ali', 'Maria Jose'] }, { name: 'Two', group: 'A', players: ['Hana Khan', 'Noor Saleh'] }],
    matches: [{ number: '1', group: 'A', side1: ['One'], side2: ['Two'], court: 'Court 1', start: '19:00' }] };
  fx.people = X.matchDraft(fx, A);
  const r2 = T.toCommit(T.buildPlan(fx, COURTS, {}), { tournamentId: 't2', newId, today: '2026-12-11' });
  assert.deepStrictEqual(r2.teams.map((t) => [t.playerIds.length, t.enrolledOn]), [[2, '2026-12-11'], [2, '2026-12-11']]);
  assert.strictEqual(r2.matches[0].homeTeamId, r2.teams[0].id);
  ok();

  // ---- wiring
  const svc = read('supabase/functions/api/events/service.js');
  assert.ok(svc.includes("'events/import/create': 'IMPORT'") && svc.includes("'PLAYERS_ENROLLED'") && /commitKey: 'import:' \+ imp\.id/.test(svc));
  assert.ok(/needsApproval/.test(svc) && /P\.eligible\(/.test(svc), 'approval and active accounts are checked again');
  const ui = read('js/events.js');
  assert.ok(/createStep/.test(ui) && /step=create/.test(ui) && /'events\/import\/create'/.test(ui) && /LIVE_STEPS = [78]/.test(ui));
  ok();
  console.log(n + ' v26bw tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
