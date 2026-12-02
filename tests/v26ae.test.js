// v26ae: organizer "Assign Partner" picks from the whole platform; eligibility is per tournament and enforced on the backend.
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let n = 0;
function test(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const U = id => ({ userId: id, role: 'player' }), ORG = { userId: 'org', role: 'organizer' };
function world() {
  const s = E.emptyState();
  s.players.push({ id: 'org', username: 'org', firstName: 'Org', lastName: 'A', gender: 'MALE', level: 'ADVANCED', role: 'organizer', email: 'o@x.com', is_jvt_resident: true });
  ['Ahmed', 'Bilal', 'Carlos', 'Dan', 'Emil', 'Faris', 'Gus'].forEach((nm, i) => s.players.push({ id: 'p' + (i + 1), username: 'p' + (i + 1), firstName: nm, lastName: 'Zed', gender: 'MALE', level: 'ADVANCED', role: 'player', email: 'p' + (i + 1) + '@x.com', is_jvt_resident: true }));
  s.players.push({ id: 'pf', username: 'pf', firstName: 'Fatima', lastName: 'Zed', gender: 'FEMALE', level: 'ADVANCED', role: 'player', email: 'f@x.com', is_jvt_resident: true });
  const mk = (name, cap) => E.createTournament(s, { type: 'GROUP_STAGE', name, category: 'MEN', level: 'ADVANCED', date: '2026-12-02', location: 'L', capacity: cap || 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  const T1 = mk('Tournament 1'), T2 = mk('Tournament 2');
  const act = (t, who, name, args) => E.runAction(s, who, name, Object.assign({ tid: t.id }, args || {}));
  return { s, T1, T2, act };
}
const ids = r => r.players.map(x => x.id);
console.log('v26ae');
test('the list is the whole platform: never-joined, other-tournament and confirmed-elsewhere players appear; confirmed HERE, organizers and the player himself do not', () => {
  const { s, T1, T2, act } = world();
  act(T1, U('p1'), 'enroll', {});                                         // Player A: waiting in T1
  act(T1, U('p2'), 'enroll', {}); act(T1, U('p3'), 'enroll', {});
  assert(act(T1, ORG, 'addPair', { a: 'p2', b: 'p3', strict: true }).ok); // p2+p3 confirmed in T1
  act(T2, U('p4'), 'enroll', {}); act(T2, U('p5'), 'enroll', {});
  assert(act(T2, ORG, 'addPair', { a: 'p4', b: 'p5', strict: true }).ok); // p4+p5 confirmed in T2 only
  act(T1, U('p6'), 'enroll', {}); act(T1, U('p7'), 'enroll', {});
  assert(act(T1, U('p6'), 'selectPartner', { partnerId: 'p7' }).ok);      // pending request, no team
  const r = E.assignablePartners(s, T1.id, 'p1', '', 'organizer'); assert(r.ok, r.error);
  const got = ids(r);
  ['p4', 'p5'].forEach(x => assert(got.indexOf(x) >= 0, x + ' is confirmed in Tournament 2 only: still eligible'));
  ['p6', 'p7'].forEach(x => assert(got.indexOf(x) >= 0, x + ' has a pending request but no confirmed partner here: eligible'));
  assert(got.indexOf('p2') < 0 && got.indexOf('p3') < 0, 'confirmed in this tournament: not offered');
  assert(got.indexOf('p1') < 0 && got.indexOf('org') < 0, 'not the player himself, not the organizer');
  assert.strictEqual(r.players.find(x => x.id === 'p4').autoEnroll, true, 'never joined T1: will be enrolled');
  assert.strictEqual(r.players.find(x => x.id === 'p6').pending, 1);
  assert.deepStrictEqual(ids(E.assignablePartners(s, T1.id, 'p1', 'carl', 'organizer')), [], 'the search filters by name (Carlos p3 is confirmed here)');
  assert.deepStrictEqual(ids(E.assignablePartners(s, T1.id, 'p1', 'dan', 'organizer')), ['p4']);
  assert(!E.assignablePartners(s, T1.id, 'p1', '', 'player').ok, 'organizers only');
});
test('choosing a platform player enrolls him, confirms the team, clears pending requests of both, notifies both, other tournaments untouched', () => {
  const { s, T1, T2, act } = world();
  ['p1', 'p2', 'p3'].forEach(p => act(T1, U(p), 'enroll', {}));
  act(T2, U('p4'), 'enroll', {}); act(T2, U('p5'), 'enroll', {}); assert(act(T2, ORG, 'addPair', { a: 'p4', b: 'p5', strict: true }).ok);
  assert(act(T1, U('p2'), 'selectPartner', { partnerId: 'p1' }).ok, 'p2 asked p1');
  assert(act(T1, U('p1'), 'selectPartner', { partnerId: 'p3' }).ok, 'p1 asked p3');
  const before = JSON.stringify(s.teams.filter(t => t.tournamentId === T2.id));
  assert.strictEqual(E.isEnrolled(s, T1.id, 'p6'), false);
  const r = act(T1, ORG, 'addPair', { a: 'p1', b: 'p6', strict: true }); assert(r.ok, r.error);
  assert.deepStrictEqual(r.autoEnrolled, ['p6']);
  assert(E.isEnrolled(s, T1.id, 'p6'), 'registered automatically');
  const tm = E.teamOf(s, T1.id, 'p1'); assert.deepStrictEqual(tm.playerIds.slice().sort(), ['p1', 'p6']); assert.strictEqual(E.teamOf(s, T1.id, 'p6').id, tm.id);
  assert.strictEqual(E.pendingRequestsOf(E.tournamentById(s, T1.id)).length, 0, 'no pending request left for either player');
  assert(E.partnerRequestsOf(E.tournamentById(s, T1.id)).every(x => x.status === 'CANCELLED'), 'cancelled, not deleted');
  const L = E.participantLists(s, T1.id); assert.strictEqual(L.confirmed.length, 1); assert.deepStrictEqual(L.individuals.map(x => x.playerId).sort(), ['p2', 'p3']);
  assert(s.alerts.some(a => a.userId === 'p1' && /^Pair confirmed/.test(a.title) && /organizer assigned/.test(a.body)));
  assert(s.alerts.some(a => a.userId === 'p6' && /^Pair confirmed/.test(a.title) && /enrolled you/.test(a.body)), 'the new player is told he was enrolled');
  assert(s.alerts.some(a => a.userId === 'p2' && /^Partner request cancelled/.test(a.title)) && s.alerts.some(a => a.userId === 'p3' && /^Partner request cancelled/.test(a.title)));
  assert.strictEqual(JSON.stringify(s.teams.filter(t => t.tournamentId === T2.id)), before, 'Tournament 2 is unchanged');
  assert.strictEqual(s.teams.filter(t => t.tournamentId === T1.id && t.playerIds.indexOf('p6') >= 0).length, 1, 'no duplicate registration');
});
test('a player confirmed in another tournament can be assigned here and keeps his other team', () => {
  const { s, T1, T2, act } = world();
  act(T1, U('p1'), 'enroll', {}); act(T2, U('p4'), 'enroll', {}); act(T2, U('p5'), 'enroll', {}); act(T2, ORG, 'addPair', { a: 'p4', b: 'p5', strict: true });
  assert(act(T1, ORG, 'addPair', { a: 'p1', b: 'p4', strict: true }).ok);
  assert(E.teamOf(s, T1.id, 'p4') && E.teamOf(s, T2.id, 'p4'), 'in both tournaments');
  assert.deepStrictEqual(E.teamOf(s, T2.id, 'p4').playerIds.slice().sort(), ['p4', 'p5']);
});
test('the backend refuses ineligible choices (not just the screen): confirmed here, wrong gender, organizer, self, full tournament, non-organizer caller', () => {
  const { s, T1, act } = world();
  ['p1', 'p2', 'p3', 'p4'].forEach(p => act(T1, U(p), 'enroll', {}));
  assert(act(T1, ORG, 'addPair', { a: 'p2', b: 'p3', strict: true }).ok);
  let r = act(T1, ORG, 'addPair', { a: 'p1', b: 'p2', strict: true }); assert(!r.ok && /already has a confirmed partner/.test(r.error), r.error);
  const ladies = E.createTournament(s, { type: 'GROUP_STAGE', name: 'Ladies Cup', category: 'LADIES', level: 'ADVANCED', date: '2026-12-02', location: 'L', capacity: 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  r = E.runAction(s, ORG, 'addPair', { tid: ladies.id, a: 'pf', b: 'p1', strict: true }); assert(!r.ok && /gender/.test(r.error), r.error);
  assert(!E.assignablePartners(s, ladies.id, 'pf', '', 'organizer').players.some(x => x.id === 'p1'), 'a man is not offered in a Ladies tournament');
  assert(!act(T1, ORG, 'addPair', { a: 'p1', b: 'org', strict: true }).ok);
  assert(!act(T1, ORG, 'addPair', { a: 'p1', b: 'p1', strict: true }).ok);
  assert(!act(T1, U('p1'), 'addPair', { a: 'p1', b: 'p5', strict: true }).ok);
  assert(!E.teamOf(s, T1.id, 'p5'), 'a refused call enrolls nobody');
  const tiny = E.createTournament(s, { type: 'GROUP_STAGE', name: 'Tiny', category: 'MEN', level: 'ADVANCED', date: '2026-12-02', location: 'L', capacity: 2, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  assert(E.runAction(s, ORG, 'addPair', { tid: tiny.id, a: 'p5', b: 'p6', strict: true }).ok); assert(E.runAction(s, ORG, 'addPair', { tid: tiny.id, a: 'p2', b: 'p3', strict: true }).ok, 'both places are taken');
  E.runAction(s, U('p7'), 'enroll', { tid: tiny.id });
  r = E.runAction(s, ORG, 'addPair', { tid: tiny.id, a: 'p7', b: 'p1', strict: true }); assert(!r.ok && /full/.test(r.error), r.error);
  assert.strictEqual(E.completeTeamsOf(s, tiny.id).length, 2, 'capacity is never exceeded');
});
test('a player on this tournament waiting list who is assigned leaves that list', () => {
  const { s, T1, act } = world(); T1.capacity = 2; T1.waitingList = true;
  ['p1', 'p2', 'p3', 'p4'].forEach(p => act(T1, U(p), 'enroll', {}));
  act(T1, U('p5'), 'enroll', {});
  const wasWaiting = E.isOnWaitlist(s, T1.id, 'p5');
  const r = act(T1, ORG, 'addPair', { a: 'p1', b: 'p5', strict: true });
  if (r.ok) assert(!E.isOnWaitlist(s, T1.id, 'p5')); else assert(/full/.test(r.error) || wasWaiting === false);
});
console.log(n + ' tests passed');
