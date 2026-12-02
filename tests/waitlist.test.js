// Run with: node tests/waitlist.test.js   (Tournament waiting list: enrol when full, order, automatic promotion, notifications)
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

const ORG = { userId: 'org1', role: 'organizer' };
const U = (id) => ({ userId: id, role: 'player' });
function world(extra, nPlayers) {
  const s = E.emptyState();
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C', preferredSide: 'LEFT' });
  for (let i = 1; i <= (nPlayers || 12); i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', gender: i % 2 ? 'FEMALE' : 'MALE', role: 'player', level: 'C', preferredSide: 'LEFT' });
  const act = (ctx, name, args) => E.runAction(s, ctx, name, args || {});
  const f = Object.assign({ name: 'Cup', type: 'AMERICANO', level: 'C', date: E.addDays(E.todayIso(), 10), location: 'Dubai', capacity: 4, isActive: true, fees: 0, scoringMode: 'GAMES', scoringTarget: 5, category: 'MIX', waitingList: true }, extra || {});
  const r = act(ORG, 'createTournament', f); assert(r.ok, r.error);
  return { s, act, t: r.tournament };
}
const mainIds = (w) => E.enrolledPlayerIds(w.s, w.t.id).sort();
const alertsFor = (w, uid, kind) => w.s.alerts.filter(a => a.userId === uid && (!kind || a.kind === kind));

test('Waiting List Enabled is a tournament option (default off, editable, old tournaments read as off)', () => {
  const w = world(); assert.strictEqual(w.t.waitingList, true);
  const off = world({ waitingList: false }); assert.strictEqual(off.t.waitingList, false);
  assert(w.act(ORG, 'updateTournament', { id: w.t.id, name: 'Cup', type: 'AMERICANO', level: 'C', date: w.t.date, location: 'Dubai', capacity: 4, isActive: true, fees: 0, scoringMode: 'GAMES', scoringTarget: 5, category: 'MIX', waitingList: false }).ok);
  assert.strictEqual(w.s.tournaments[0].waitingList, false);
  const old = E.emptyState(); old.tournaments.push({ id: 't9', name: 'Old', type: 'AMERICANO', level: 'C', date: '2026-01-01', location: 'x', capacity: 8, isActive: true, fees: 0, stage: 'REGISTRATION' });
  E.normalise(old); assert.strictEqual(old.tournaments[0].waitingList, false);
});

test('a full tournament without a waiting list refuses; with it, extra players join the list in enrolment order', () => {
  const off = world({ waitingList: false });
  for (let i = 1; i <= 4; i++) assert(off.act(U('p' + i), 'enroll', { tid: off.t.id }).ok);
  assert.strictEqual(off.act(U('p5'), 'enroll', { tid: off.t.id }).error, 'This tournament is full.');
  const w = world();
  for (let i = 1; i <= 4; i++) { const r = w.act(U('p' + i), 'enroll', { tid: w.t.id }); assert(r.ok && !r.waiting); }
  const r5 = w.act(U('p5'), 'enroll', { tid: w.t.id }), r6 = w.act(U('p6'), 'enroll', { tid: w.t.id }), r7 = w.act(U('p7'), 'enroll', { tid: w.t.id });
  assert(r5.ok && r5.waiting && r5.position === 1); assert(r6.waiting && r6.position === 2); assert(r7.waiting && r7.position === 3);
  assert.deepStrictEqual(mainIds(w), ['p1', 'p2', 'p3', 'p4']);
  assert.deepStrictEqual(E.waitlistOf(w.s, w.t.id).map(x => x.playerIds[0]), ['p5', 'p6', 'p7']);
  assert(!E.isEnrolled(w.s, w.t.id, 'p5') && E.isOnWaitlist(w.s, w.t.id, 'p5') && E.waitlistPosition(w.s, w.t.id, 'p6') === 2);
  assert.match(w.act(U('p5'), 'enroll', { tid: w.t.id }).error, /already on the waiting list/);
  assert(alertsFor(w, 'p5', 'ENROLLMENT').some(a => /Waiting list/.test(a.title)));
  assert(w.s.alerts.some(a => a.audience === 'ADMIN' && /Waiting list/.test(a.title)), 'the organizer is told');
  assert.strictEqual(w.act(U('p5'), 'enroll', { tid: w.t.id }).ok, false);
});

test('a withdrawing player is replaced by the first on the list: confirmation to the player, notification to the organizer', () => {
  const w = world();
  for (let i = 1; i <= 7; i++) w.act(U('p' + i), 'enroll', { tid: w.t.id });
  const before = w.s.alerts.length;
  const r = w.act(U('p2'), 'withdraw', { tid: w.t.id }); assert(r.ok, r.error); assert.strictEqual(r.promoted, 1);
  assert.deepStrictEqual(mainIds(w), ['p1', 'p3', 'p4', 'p5']);
  assert.deepStrictEqual(E.waitlistOf(w.s, w.t.id).map(x => x.playerIds[0]), ['p6', 'p7']);
  const conf = alertsFor(w, 'p5', 'ENROLLMENT').find(a => /Enrollment confirmed/.test(a.title)); assert(conf, 'enrollment confirmation');
  assert(w.s.alerts.slice(before).some(a => a.audience === 'ADMIN' && /Moved up from the waiting list/.test(a.title) && /P05/.test(a.body)), 'organizer notification');
  // the organizer withdrawing a player does the same
  const r2 = w.act(ORG, 'withdrawPlayer', { tid: w.t.id, playerId: 'p1' }); assert(r2.ok && r2.promoted === 1);
  assert.deepStrictEqual(mainIds(w), ['p3', 'p4', 'p5', 'p6']); assert.deepStrictEqual(E.waitlistOf(w.s, w.t.id).map(x => x.playerIds[0]), ['p7']);
  // deleting a user too
  assert(w.act(ORG, 'deleteUser', { userId: 'p3' }).ok);
  assert.deepStrictEqual(mainIds(w), ['p4', 'p5', 'p6', 'p7']); assert.strictEqual(E.waitlistOf(w.s, w.t.id).length, 0);
});

test('leaving or being removed from the waiting list; a bigger capacity moves people up', () => {
  const w = world();
  for (let i = 1; i <= 8; i++) w.act(U('p' + i), 'enroll', { tid: w.t.id });
  assert.deepStrictEqual(E.waitlistOf(w.s, w.t.id).map(x => x.playerIds[0]), ['p5', 'p6', 'p7', 'p8']);
  assert(w.act(U('p6'), 'withdraw', { tid: w.t.id }).ok); assert.strictEqual(E.isOnWaitlist(w.s, w.t.id, 'p6'), false);
  assert.strictEqual(E.waitlistPosition(w.s, w.t.id, 'p7'), 2);
  assert(w.act(ORG, 'withdrawPlayer', { tid: w.t.id, playerId: 'p7' }).ok); assert.strictEqual(E.isOnWaitlist(w.s, w.t.id, 'p7'), false);
  assert.deepStrictEqual(mainIds(w), ['p1', 'p2', 'p3', 'p4']);
  assert(alertsFor(w, 'p7').some(a => /Removed from the waiting list/.test(a.title)));
  const t = w.t;
  assert(w.act(ORG, 'updateTournament', { id: t.id, name: t.name, type: t.type, level: t.level, date: t.date, location: t.location, capacity: 6, isActive: true, fees: 0, scoringMode: 'GAMES', scoringTarget: 5, category: 'MIX', waitingList: true }).ok);
  assert.deepStrictEqual(mainIds(w), ['p1', 'p2', 'p3', 'p4', 'p5', 'p8']); assert.strictEqual(E.waitlistOf(w.s, t.id).length, 0);
});

test('the same gender rule applies to the waiting list; no promotion once the draw is published', () => {
  const w = world({ category: 'LADIES' });
  const women = ['p1', 'p3', 'p5', 'p7', 'p9', 'p11'];
  women.slice(0, 4).forEach(id => assert(w.act(U(id), 'enroll', { tid: w.t.id }).ok));
  assert.strictEqual(w.act(U('p2'), 'enroll', { tid: w.t.id }).error, 'This tournament is for ladies only.', 'a man cannot even wait');
  assert(w.act(U('p9'), 'enroll', { tid: w.t.id }).waiting);
  w.s.tournaments[0].stage = 'GROUP';
  assert.strictEqual(E.promoteWaitlist(w.s, w.t.id).length, 0);
  assert.strictEqual(E.waitlistOf(w.s, w.t.id).length, 1);
});

test('fixed pairs: a pair waits together, a lone player can be joined, promotion fills the free place', () => {
  const w = world({ type: 'GROUP_STAGE', fixedPairs: true, capacity: 2, scoringMode: '', scoringTarget: 0 });
  assert(w.act(U('p1'), 'enroll', { tid: w.t.id, partnerId: 'p2' }).ok); assert(w.act(U('p2'), 'respondPartnerRequest', { tid: w.t.id, fromId: 'p1', decision: 'APPROVE' }).ok);
  assert(w.act(U('p3'), 'enroll', { tid: w.t.id, partnerId: 'p4' }).ok); assert(w.act(U('p4'), 'respondPartnerRequest', { tid: w.t.id, fromId: 'p3', decision: 'APPROVE' }).ok);
  const r = w.act(U('p5'), 'enroll', { tid: w.t.id, partnerId: 'p6' }); assert(r.waiting && r.position === 1);
  const r2 = w.act(U('p7'), 'enroll', { tid: w.t.id }); assert(r2.waiting && r2.position === 2);
  assert(w.act(U('p8'), 'enroll', { tid: w.t.id, partnerId: 'p7' }).ok);                 // joins the waiting single, who becomes a pair
  assert.deepStrictEqual(E.waitlistOf(w.s, w.t.id).map(x => x.playerIds), [['p5', 'p6'], ['p7', 'p8']]);
  assert(w.act(U('p1'), 'withdraw', { tid: w.t.id }).ok);                                  // p2 is left single in a pair that was complete: a place frees up
  assert(E.isEnrolled(w.s, w.t.id, 'p5') && E.isEnrolled(w.s, w.t.id, 'p6'));
  const team = E.teamOf(w.s, w.t.id, 'p5'); assert.deepStrictEqual(team.playerIds, ['p5', 'p6']); assert(E.isComplete(w.s, team));
  assert.deepStrictEqual(E.waitlistOf(w.s, w.t.id).map(x => x.playerIds), [['p7', 'p8']]);
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
