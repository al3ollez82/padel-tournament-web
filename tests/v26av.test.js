'use strict';
// v26av: hidden test players, registration approval, login gate, filters, audit log
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
let n = 0; const t = (name, fn) => { fn(); n++; };
const ORG = { userId: 'org1', role: 'organizer' };
function base() {
  const s = E.emptyState();
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', role: 'organizer', gender: 'FEMALE', level: 'C' });
  for (let i = 1; i <= 4; i++) s.players.push({ id: 'p' + i, username: 'pl' + i, firstName: 'Real' + i, lastName: 'Player', role: 'player', gender: 'MALE', level: 'C', phone: '+9715000000' + i, address: 'x', joinedOn: '2026-01-01' });
  E.seedTestPlayers(s);
  s.tournaments.push({ id: 't', name: 'T', level: 'C', date: '2027-01-01', location: 'L', fixedPairs: true, capacity: 12, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'BOTH', type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM' });
  return E.normalise(s);
}
function register(s, id, extra) {
  const row = Object.assign({ id, username: id, firstName: 'New', lastName: id, role: 'player', gender: 'MALE', level: 'C', phone: '+971500009999', address: 'x', joinedOn: '2026-12-01', email: id + '@mail.test' }, E.registrationFields(), extra || {});
  s.players.push(row); s.alerts.push(E.registrationAlertRow(row)); E.normalise(s);
  return row;
}

t('32 test players: usernames firstname.lastname, flags, women for Ladies tournaments', () => {
  const s = base(), tp = s.players.filter(E.isTestPlayer);
  assert.strictEqual(tp.length, 32);
  assert.strictEqual(E.TEST_PLAYER_NAMES.length, 32);
  assert.ok(tp.every((p) => p.is_approved === true && p.approval_status === 'APPROVED' && /^[a-z]+\.[a-z]+$/.test(p.username)));
  ['ahmed.hassan', 'omar.khalid', 'james.wilson'].forEach((u) => assert.ok(tp.some((p) => p.username === u), u));
  assert.strictEqual(new Set(tp.map((p) => p.username)).size, 32);
  assert.ok(tp.some((p) => p.gender === 'FEMALE'));
  assert.strictEqual(E.seedTestPlayers(s), 0);      // running it again adds nothing
  assert.strictEqual(E.TEST_PASSWORD, '123456');
});
t('counters, statistics and exports never include test players', () => {
  const s = base(), st = E.organizerStats(s);
  assert.strictEqual(st.players, 5);               // 4 players + the organizer (as before); no test players
  assert.ok(E.exportPlayerRows(s, {}).every((r) => !/\.|Hassan/.test(r.fullName) || !E.TEST_PLAYER_NAMES.includes(r.fullName)));
  assert.strictEqual(E.exportPlayerRows(s, {}).length, 5);          // 4 players + the organizer
  assert.strictEqual(E.exportPlayerRows(s, { source: 'TEST' }).length, 32);
});
t('search: players never find test players; an organizer chooses Registered, Test or All', () => {
  const s = base();
  const find = (uid, q, src) => E.searchPlayers(s, uid, q, 't', src).players.map((p) => p.name);
  assert.deepStrictEqual(find('p1', 'Hassan'), []);
  assert.deepStrictEqual(find('p1', 'Hassan', 'TEST'), []);          // the source is ignored for a player
  assert.deepStrictEqual(find('p1', 'Hassan', 'ALL'), []);
  assert.deepStrictEqual(find('org1', 'Hassan'), []);                // default = registered players
  assert.ok(find('org1', 'Hassan', 'TEST').includes('Ahmed Hassan'));
  assert.deepStrictEqual(find('org1', 'Real', 'TEST'), []);          // Test source returns only test players
  assert.ok(find('org1', 'Real', 'ALL').length === 4 && find('org1', 'Hassan', 'ALL').length >= 1);
  assert.ok(find('org1', 'Real').length === 4);
  assert.ok(E.assignablePartners(s, 't', 'p1', 'Hassan', 'organizer', 'TEST').ok !== undefined);
});
t('organizers can pair test and real players; a player cannot pick a test player as a partner', () => {
  const s = base(), tpId = E.testPlayerRows()[0].id;
  assert.ok(E.runAction(s, ORG, 'addPair', { tid: 't', a: tpId, b: 'p1' }).ok);
  assert.ok(E.runAction(s, ORG, 'addPair', { tid: 't', a: E.testPlayerRows()[1].id, b: E.testPlayerRows()[2].id }).ok);
  const r = E.runAction(s, { userId: 'p2', role: 'player' }, 'enroll', { tid: 't', partnerId: E.testPlayerRows()[5].id });
  assert.strictEqual(r.ok, false);
});
t('registration: starts inactive, organizers get a notification, login is blocked with the exact message', () => {
  const s = base(), p = register(s, 'u_new1');
  assert.strictEqual(p.approval_status, 'PENDING'); assert.strictEqual(p.is_approved, false); assert.strictEqual(p.is_test_player, false);
  assert.strictEqual(E.accessMessage(p), 'Your account is still inactive. Please contact the organizer for support.');
  const al = E.adminAlerts(s).find((a) => a.kind === 'REGISTRATION');
  assert.ok(al && al.title === 'New Registration Request' && /New u_new1/.test(al.body) && /u_new1@mail.test/.test(al.body) && /\+971500009999/.test(al.body) && /2026-12-01/.test(al.body));
  assert.strictEqual(E.runAction(s, { userId: p.id, role: 'player' }, 'enroll', { tid: 't' }).ok, false);      // an open session does nothing either
  assert.strictEqual(E.accessMessage(s.players.find((x) => x.id === 'org1')), null);
  assert.strictEqual(E.accessMessage(s.players.find((x) => x.id === 'p1')), null);                              // existing accounts are active
  assert.strictEqual(E.registrationStats(s).pending, 1);
  assert.strictEqual(E.organizerStats(s).players, 5);                                                           // not counted before approval
});
t('approve: sets the fields, activates, logs, removes the notification; only organizers', () => {
  const s = base(), p = register(s, 'u_new2');
  assert.strictEqual(E.runAction(s, { userId: 'p1', role: 'player' }, 'approveRegistration', { playerId: p.id }).ok, false);
  assert.strictEqual(p.approval_status, 'PENDING');
  const r = E.runAction(s, ORG, 'approveRegistration', { playerId: p.id });
  assert.ok(r.ok, r.error);
  assert.strictEqual(p.is_approved, true); assert.strictEqual(p.approval_status, 'APPROVED'); assert.strictEqual(p.approved_by, 'org1'); assert.ok(/^\d{4}-\d\d-\d\dT/.test(p.approved_at));
  assert.strictEqual(E.accessMessage(p), null);
  assert.ok(E.runAction(s, { userId: p.id, role: 'player' }, 'enroll', { tid: 't' }).ok !== undefined);
  assert.strictEqual(E.adminAlerts(s).filter((a) => a.kind === 'REGISTRATION').length, 0);
  assert.deepStrictEqual(s.approvalLog.map((x) => [x.action, x.organizerName, x.playerName]), [['APPROVED', 'Olga Org', 'New u_new2']]);
  assert.strictEqual(E.runAction(s, ORG, 'approveRegistration', { playerId: p.id }).ok, false);               // already approved
  assert.strictEqual(E.organizerStats(s).players, 6);
  assert.deepStrictEqual(E.registrationStats(s), { pending: 0, approved: 5, rejected: 0 });
});
t('reject: blocks login with its own message, can be approved later, is logged', () => {
  const s = base(), p = register(s, 'u_new3');
  assert.ok(E.runAction(s, ORG, 'rejectRegistration', { playerId: p.id }).ok);
  assert.strictEqual(p.approval_status, 'REJECTED'); assert.strictEqual(p.is_approved, false);
  assert.strictEqual(E.accessMessage(p), E.REJECTED_MSG);
  assert.strictEqual(E.registrationStats(s).rejected, 1);
  assert.strictEqual(E.runAction(s, ORG, 'rejectRegistration', { playerId: p.id }).ok, false);
  assert.ok(E.runAction(s, ORG, 'approveRegistration', { playerId: p.id }).ok);
  assert.deepStrictEqual(s.approvalLog.map((x) => x.action), ['REJECTED', 'APPROVED']);
  assert.strictEqual(E.runAction(s, ORG, 'rejectRegistration', { playerId: p.id }).ok, false);               // an approved player is blocked, not rejected
  assert.strictEqual(E.runAction(s, ORG, 'approveRegistration', { playerId: E.testPlayerRows()[0].id }).ok, false);
});
t('pending players are not listed or chosen, and a player only receives approved real players', () => {
  const s = base(), p = register(s, 'u_new4');
  assert.deepStrictEqual(E.searchPlayers(s, 'p1', 'New', 't').players, []);
  assert.deepStrictEqual(E.searchPlayers(s, 'org1', 'New', 't', 'ALL').players, []);
  const v = E.stripHiddenPlayers(s, 'p1', 'player');
  assert.ok(!v.players.some((x) => x.id === p.id) && !v.players.some(E.isTestPlayer));
  assert.ok(E.stripHiddenPlayers(s, p.id, 'player').players.some((x) => x.id === p.id));                      // you still see yourself
  assert.strictEqual(E.stripHiddenPlayers(s, 'org1', 'organizer').players.length, s.players.length);
  E.runAction(s, ORG, 'addPair', { tid: 't', a: E.testPlayerRows()[0].id, b: 'p1' });
  assert.ok(E.stripHiddenPlayers(s, 'p2', 'player').players.some((x) => x.id === E.testPlayerRows()[0].id));  // a test player an organizer entered stays visible by name
});
t('older data (no approval columns) stays approved; stored rows are read correctly', () => {
  const s = E.normalise({ players: [{ id: 'a', username: 'a', role: 'player' }, { id: 'b', username: 'b', role: 'player', is_approved: false, approval_status: 'PENDING' }, { id: 'c', username: 'c', role: 'player', is_approved: 'FALSE' }] });
  assert.deepStrictEqual(s.players.map((p) => p.approval_status), ['APPROVED', 'PENDING', 'PENDING']);
  assert.strictEqual(E.approvalOf({ is_approved: true }), 'APPROVED');
  assert.strictEqual(E.accessMessage({ role: 'organizer', is_approved: false, approval_status: 'PENDING' }), null);
});
t('screens, store, server, sheet and SQL are wired', () => {
  const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const coach = rd('js/coach.js');
  ['Pending Requests', 'Approved Players', 'Rejected Players', 'Search Registered Players', 'Search Test Players', 'Show Real Players', 'Show Test Players', 'Show All Players', 'View Details', 'Approval history']
    .forEach((x) => assert.ok(coach.includes(x), x));
  assert.ok(/Open Profile/.test(coach + rd('js/player.js')) && /coach\/registrations/.test(rd('js/menu.js')));
  assert.ok(/source: source/.test(rd('js/store.js')) && /registrationAlertRow/.test(rd('js/store.js')));
  const core = rd('supabase/functions/api/core.js');
  assert.ok(/accessMessage/.test(core) && /registrationFields/.test(core) && /approvalLog/.test(core) && /req\.source/.test(core));
  const gs = rd('apps-script/Code.gs');
  assert.ok(/approval_status/.test(gs) && /ApprovalLog/.test(gs) && /accessMessage/.test(gs) && /SCHEMA_VERSION = '3\d'/.test(gs));
  const seed = rd('supabase/38_seed_test_players.sql'), mig = rd('supabase/37_test_players_approval.sql');
  E.TEST_PLAYER_NAMES.forEach((nm) => assert.ok(seed.includes("'" + nm.split(' ')[0] + "', '" + nm.split(' ').slice(1).join(' ') + "'"), nm));
  assert.ok(/is_test_player/.test(mig) && /is_approved/.test(mig) && /approved_by/.test(mig) && /approved_at/.test(mig) && /approvalLog/.test(mig) && /123456/.test(seed));
  assert.ok(/^26a[v-z]-1$|^26b[a-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION));
});
console.log('v26av: ' + n + ' tests passed');
