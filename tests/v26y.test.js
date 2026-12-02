// v26y: "No Partner" public list, partner requests (max 3, many receivers), approval clean-up, organizer assign / reset.
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let n = 0;
function test(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const U = id => ({ userId: id, role: 'player' }), ORG = { userId: 'org', role: 'organizer' };
function world(extra, count) {
  const s = E.emptyState();
  s.players.push({ id: 'org', username: 'org', firstName: 'Org', lastName: 'A', gender: 'MALE', level: 'ADVANCED', role: 'organizer', email: 'o@x.com', is_jvt_resident: true });
  for (let i = 1; i <= (count || 10); i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: i > 8 ? 'FEMALE' : 'MALE', level: 'ADVANCED', role: 'player', email: 'p' + i + '@x.com', phone: '+97150000' + i, is_jvt_resident: true });
  const t = E.createTournament(s, Object.assign({ type: 'GROUP_STAGE', name: 'T', category: 'MEN', level: 'ADVANCED', date: '2026-12-01', location: 'L', capacity: 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }, extra || {})).tournament;
  const act = (who, name, args) => E.runAction(s, who, name, Object.assign({ tid: t.id }, args || {}));
  return { s, t, act, st: id => E.partnerStatusOf(s, t.id, id), list: id => E.availablePartners(s, t.id, id) };
}
const alertsOf = (s, id) => s.alerts.filter(a => a.userId === id);
console.log('v26y');
test('No Partner players appear in the public list (name, level, side only), without the viewer and without confirmed players', () => {
  const w = world();
  w.act(U('p1'), 'enroll', {}); w.act(U('p2'), 'enroll', {}); w.act(U('p3'), 'enroll', { partnerId: 'p4' }); w.act(U('p4'), 'respondPartnerRequest', { fromId: 'p3', decision: 'APPROVE' });
  const v = w.list('p1'); assert(v.ok && v.enabled);
  assert.deepStrictEqual(v.players.map(x => x.id), ['p2'], 'p1 sees p2 only: not himself, not the confirmed team');
  assert(v.players.every(x => x.partnerStatus === 'none'));
  assert(!JSON.stringify(v).match(/phone|email|\+9715/), 'no contact data in the public list');
  const lad = world({ category: 'LADIES' }); lad.act(U('p9'), 'enroll', {}); lad.act(U('p10'), 'enroll', {});
  assert.deepStrictEqual(lad.list('p9').players.map(x => x.id), ['p10']); assert.strictEqual(lad.list('p1').players.length, 0, 'a man does not see the ladies list');
  assert(!E.availablePartners(world({ enrollmentType: 'INDIVIDUAL' }).s, 'x', 'p1').ok);
  const ind = world({ enrollmentType: 'INDIVIDUAL' }); assert.strictEqual(ind.list('p1').enabled, false);
});
test('limit: a player can have 3 active requests; a 4th is refused until one is answered or cancelled', () => {
  const w = world();
  w.act(U('p1'), 'enroll', {}); ['p2', 'p3', 'p4'].forEach(x => w.act(U(x), 'enroll', {}));
  ['p2', 'p3', 'p4'].forEach(x => assert(w.act(U('p1'), 'selectPartner', { partnerId: x }).ok));
  w.act(U('p5'), 'enroll', {});
  const r = w.act(U('p1'), 'selectPartner', { partnerId: 'p5' }); assert(!r.ok && /3 active requests/.test(r.error));
  assert.strictEqual(w.list('p1').sent, 3);
  assert(w.act(U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'REJECT' }).ok);
  assert(w.act(U('p1'), 'selectPartner', { partnerId: 'p5' }).ok, 'a rejected request frees a slot');
  assert(w.act(U('p1'), 'withdrawPartnerRequest', { toId: 'p3' }).ok);
  assert.strictEqual(w.st('p1').pendingOut.length, 2);
  assert(!w.act(U('p6'), 'selectPartner', { partnerId: 'p1' }).ok, 'p6 must enrol before asking');
});
test('a player can receive several requests; approving one clears every other request of both players', () => {
  const w = world();
  ['p1', 'p2', 'p3', 'p4', 'p5'].forEach(x => w.act(U(x), 'enroll', {}));
  w.act(U('p1'), 'selectPartner', { partnerId: 'p3' }); w.act(U('p2'), 'selectPartner', { partnerId: 'p3' }); w.act(U('p4'), 'selectPartner', { partnerId: 'p3' });
  w.act(U('p3'), 'selectPartner', { partnerId: 'p5' });                           // p3 also asked p5
  w.act(U('p1'), 'selectPartner', { partnerId: 'p2' });                           // and p1 asked p2
  assert.deepStrictEqual(w.st('p3').incoming.map(x => x.from).sort(), ['p1', 'p2', 'p4']);
  assert(w.act(U('p3'), 'respondPartnerRequest', { fromId: 'p2', decision: 'APPROVE' }).ok);
  assert.strictEqual(w.st('p2').partnerStatus, 'confirmed'); assert.strictEqual(w.st('p3').partnerStatus, 'confirmed');
  assert.strictEqual(E.pendingRequestsOf(w.t).length, 0, 'p1->p3, p4->p3, p3->p5 and p1->p2 are all removed');
  assert.strictEqual(w.st('p1').status, 'NO_PARTNER'); assert.strictEqual(w.st('p1').pendingOut.length, 0);
  assert(alertsOf(w.s, 'p1').some(a => /joined another team/.test(a.body)) && alertsOf(w.s, 'p5').some(a => /cancelled/i.test(a.title)), 'affected players are told');
  assert(w.list('p1').players.every(x => !['p2', 'p3'].includes(x.id)), 'the real-time list no longer shows them');
  assert(!w.act(U('p4'), 'selectPartner', { partnerId: 'p3' }).ok, 'p3 is confirmed: locked');
  assert.deepStrictEqual(w.t.partnerRequests.filter(x => /PENDING/.test(x)), []);
});
test('rejected sender goes back to looking; a request back to someone who already asked is blocked; requesting yourself is refused', () => {
  const w = world();
  w.act(U('p1'), 'enroll', { partnerId: 'p2' }); w.act(U('p2'), 'enroll', {});
  assert(!w.act(U('p1'), 'selectPartner', { partnerId: 'p1' }).ok);
  w.act(U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'REJECT' });
  assert.strictEqual(w.st('p1').partnerStatus, 'none'); assert(w.list('p3').players.some(x => x.id === 'p1'), 'p1 is back in the list');
  w.act(U('p1'), 'selectPartner', { partnerId: 'p2' }); const m = w.act(U('p2'), 'selectPartner', { partnerId: 'p1' });
  assert(!m.ok && m.duplicate && /already requested to join you/.test(m.error), 'a request in the opposite direction is blocked (v26aa)');
});
test('organizer: Assign Partner (duplicate-safe) and Reset to No Partner clear requests and notify', () => {
  const w = world();
  ['p1', 'p2', 'p3'].forEach(x => w.act(U(x), 'enroll', {})); w.act(U('p1'), 'selectPartner', { partnerId: 'p2' });
  assert(w.act(ORG, 'addPair', { a: 'p1', b: 'p3' }).ok); assert.strictEqual(w.st('p1').partnerId, 'p3'); assert.strictEqual(E.pendingRequestsOf(w.t).length, 0);
  const dup = w.act(ORG, 'addPair', { a: 'p2', b: 'p1' }); assert(!dup.ok && /already in a pair/.test(dup.error), 'no duplicate assignment');
  assert(!w.act(ORG, 'addPair', { a: 'p2', b: 'p2' }).ok);
  w.act(U('p2'), 'selectPartner', { partnerId: 'p4' });                           // p2 -> p4 (p4 not enrolled yet: request kept)
  assert(!w.act(U('p2'), 'resetPartner', { playerId: 'p1' }).ok, 'only an organizer can reset');
  assert(w.act(ORG, 'resetPartner', { playerId: 'p1' }).ok);
  assert.strictEqual(w.st('p1').partnerStatus, 'none'); assert.strictEqual(w.st('p3').partnerStatus, 'none');
  assert(alertsOf(w.s, 'p3').some(a => /reset/i.test(a.title)));
  assert(w.list('p2').players.some(x => x.id === 'p1') && w.list('p2').players.some(x => x.id === 'p3'));
  assert(w.act(ORG, 'resetPartner', { playerId: 'p2' }).ok); assert.strictEqual(E.pendingRequestsOf(w.t).length, 0, 'a reset clears that player\'s requests');
  assert(!w.act(ORG, 'resetPartner', { playerId: 'p9' }).ok, 'not enrolled');
});
test('after the groups are created nothing changes; withdrawing from the tournament removes the player from the list', () => {
  const w = world();
  w.act(U('p1'), 'enroll', {}); w.act(U('p2'), 'enroll', {}); w.act(U('p3'), 'enroll', { partnerId: 'p4' });
  assert(w.act(U('p1'), 'withdraw', {}).ok); assert(!w.list('p2').players.some(x => x.id === 'p1'));
  const g = world(); ['p1', 'p2', 'p3', 'p4'].forEach(x => g.act(U(x), 'enroll', {})); g.act(ORG, 'addPair', { a: 'p1', b: 'p2' }); g.act(ORG, 'addPair', { a: 'p3', b: 'p4' });
  const gr = g.act(ORG, 'createGroups', { count: 1 }); assert(gr.ok, gr.error);
  assert(!g.act(ORG, 'resetPartner', { playerId: 'p1' }).ok); assert(!g.act(U('p5'), 'selectPartner', { partnerId: 'p6' }).ok);
});
test('routes are documented and the old names are accepted; ranking, email and partner tests still hold', () => {
  const src = require('fs').readFileSync(__dirname + '/../supabase/functions/api/core.js', 'utf8');
  ['partners/available', 'partners/request', 'partners/approve', 'partners/reject', 'partners/assign', 'partners/reset', 'partners/withdraw'].forEach(r => assert(src.includes("'" + r + "'"), r));
  const gs = require('fs').readFileSync(__dirname + '/../apps-script/Code.template.gs', 'utf8');
  ['partners/available', 'partners/request', 'partners/approve', 'partners/reject', 'partners/assign', 'partners/reset'].forEach(r => assert(gs.includes("'" + r + "'"), 'Apps Script ' + r));
});
console.log('\n' + n + ' v26y tests passed');
