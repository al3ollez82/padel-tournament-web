// v26x: e-mail capture, ranking names, partner request / approval flow, "No Partner".
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let n = 0;
function test(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const U = id => ({ userId: id, role: 'player' }), ORG = { userId: 'org', role: 'organizer' };
function world(extra) {
  const s = E.emptyState();
  s.players.push({ id: 'org', username: 'org', firstName: 'Org', lastName: 'A', gender: 'MALE', level: 'ADVANCED', role: 'organizer', email: 'o@x.com', is_jvt_resident: true });
  for (let i = 1; i <= 8; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'ADVANCED', role: 'player', email: '', is_jvt_resident: true });
  const t = E.createTournament(s, Object.assign({ type: 'GROUP_STAGE', name: 'T', category: 'MEN', level: 'ADVANCED', date: '2026-12-01', location: 'L', capacity: 4, isActive: true, fees: 0, enrollmentType: 'TEAM' }, extra || {})).tournament;
  const act = (who, name, args) => E.runAction(s, who, name, Object.assign({ tid: t.id }, args || {}));
  return { s, t, act, status: id => E.partnerStatusOf(s, t.id, id) };
}
const alertsOf = (s, id) => s.alerts.filter(a => a.audience === 'PLAYER' && a.userId === id);

console.log('v26x');
test('email: any valid domain passes, bad formats are refused, it is stored trimmed and lower case', () => {
  ['a@gmail.com', 'b.c+d@hotmail.com', 'x@outlook.co.uk', 'y_z@yahoo.com', 'me@my-company.ae'].forEach(m => assert.strictEqual(E.validateEmail(m), null, m));
  ['', '   ', 'abc', 'a@b', 'a@@b.com', 'a b@c.com', '@c.com', 'a@.com', 'a@b..com', 'a@b.c1'].forEach(m => assert(E.validateEmail(m), 'should fail: ' + m));
  const w = world();
  assert(E.needsEmail(E.playerById(w.s, 'p1')) && !E.needsEmail(E.playerById(w.s, 'org')));
  assert(!w.act(U('p1'), 'setMyEmail', { email: 'nope' }).ok);
  assert(w.act(U('p1'), 'setMyEmail', { email: ' P1@Gmail.COM ' }).ok);
  assert.strictEqual(E.playerById(w.s, 'p1').email, 'p1@gmail.com'); assert(!E.needsEmail(E.playerById(w.s, 'p1')));
  assert.strictEqual(E.maskEmail('p1@gmail.com'), 'p***@gmail.com');
});
test('password e-mail: has the username and the temporary password, escapes HTML', () => {
  const m = E.passwordEmail({ firstName: 'A<b>', lastName: 'Z', username: 'az' }, 'Tmp12345xy');
  assert(/Password: Tmp12345xy/.test(m.text) && /Username: az/.test(m.text) && m.subject.length);
  assert(m.html.includes('Tmp12345xy') && !m.html.includes('A<b>'));
  assert(E.validNewPassword('123') && !E.validNewPassword('123456'));
});
test('ranking names: Points / Win/Draw/Loss / Difference / Head to Head; keys and descriptions unchanged; old and new names both work', () => {
  assert.deepStrictEqual(Object.values(E.RANKING_LABEL), ['Points', 'Win/Draw/Loss', 'Difference', 'Head to Head', 'Points → G/M → +/- Average (PTS → G/M → +/- AVG)']);
  assert(/78/.test(E.RANKING_HELP.GAMES_FIRST) && /Match Points/.test(E.RANKING_HELP.STANDARD));
  assert.deepStrictEqual(E.RANKING_TYPES, ['STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3', 'POINTS_MARGIN_AVG']);
  assert.strictEqual(E.rankingKey('Head to Head'), 'GAMES_FIRST_3'); assert.strictEqual(E.rankingKey('win/draw/loss'), 'GAMES_FIRST'); assert.strictEqual(E.rankingKey('POINTS'), 'STANDARD'); assert.strictEqual(E.rankingKey('DIFFERENCE'), 'POINTS_FIRST');
  const w = world();
  assert(w.act(ORG, 'setRankingType', { type: 'DIFFERENCE' }).ok); assert.strictEqual(w.t.rankingType, 'POINTS_FIRST');
  assert(w.act(ORG, 'setRankingType', { rankingType: 'Head to Head' }).ok); assert.strictEqual(w.t.rankingType, 'GAMES_FIRST_3');
  assert.strictEqual(E.rankingTable(w.s, w.t.id).label, 'Head to Head');
  assert(!w.act(ORG, 'setRankingType', { type: 'rainbow' }).ok);
});
test('partner request: A chooses B, A is "No Partner" (partner_status none) until B approves; then the team is official', () => {
  const w = world();
  const r = w.act(U('p1'), 'enroll', { partnerId: 'p2' }); assert(r.ok); assert.strictEqual(r.partnerStatus, 'none');
  assert.strictEqual(w.status('p1').status, 'NO_PARTNER'); assert.deepStrictEqual(w.status('p1').pendingOut.map(x => x.to), ['p2']);
  assert.strictEqual(E.completeTeamsOf(w.s, w.t.id).length, 0, 'not an official team yet');
  assert.deepStrictEqual(E.incomingPartnerRequests(w.s, 'p2').map(x => x.from), ['p1']);
  assert(alertsOf(w.s, 'p2').some(a => /partner with you/.test(a.body)), 'B is notified');
  assert(w.act(U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }).ok);
  assert.strictEqual(w.status('p1').partnerStatus, 'confirmed'); assert.strictEqual(w.status('p2').partnerId, 'p1');
  assert.strictEqual(E.completeTeamsOf(w.s, w.t.id).length, 1); assert.strictEqual(E.incomingPartnerRequests(w.s, 'p2').length, 0);
  assert(!w.act(U('p1'), 'selectPartner', { partnerId: 'p3' }).ok, 'a confirmed team is changed by the organizer only');
});
test('a confirmed player is locked with the exact message; a player with open requests is still available', () => {
  const w = world();
  w.act(U('p1'), 'enroll', { partnerId: 'p2' }); w.act(U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' });
  const r = w.act(U('p3'), 'enroll', { partnerId: 'p2' }); assert(!r.ok); assert.strictEqual(r.error, 'This player is already in a confirmed team.');
  assert(!E.isEnrolled(w.s, w.t.id, 'p3'), 'a refused choice does not enrol p3');
  w.act(U('p4'), 'enroll', { partnerId: 'p5' });                                   // p5 now has an open request ...
  assert.strictEqual(E.partnerLockReason(w.s, w.t, 'p5', 'p6'), '', '... and is still free for others');
  assert(w.act(U('p6'), 'enroll', { partnerId: 'p5' }).ok);
});
test('reject: the sender is looking for a partner again, the receiver stays available, new requests work', () => {
  const w = world();
  w.act(U('p1'), 'enroll', { partnerId: 'p2' });
  assert(w.act(U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'REJECT' }).ok);
  assert.strictEqual(w.status('p1').status, 'NO_PARTNER'); assert.strictEqual(w.status('p1').pendingOut.length, 0);
  assert(alertsOf(w.s, 'p1').some(a => /declined/.test(a.body)), 'A is told');
  assert.strictEqual(E.partnerLockReason(w.s, w.t, 'p2', 'p3'), '', 'B is free again');
  assert(w.act(U('p3'), 'enroll', { partnerId: 'p2' }).ok, 'someone else can pick B');
  assert(w.act(U('p1'), 'selectPartner', { partnerId: 'p4' }).ok); assert.deepStrictEqual(w.status('p1').pendingOut.map(x => x.to), ['p4']);
  assert(w.act(U('p1'), 'selectPartner', { partnerId: 'p2' }).ok, 'p1 can ask p2 again after a rejection');
});
test('No Partner: enroll alone, request later, withdraw one or all; a reverse request is blocked', () => {
  const w = world();
  assert(w.act(U('p1'), 'enroll', {}).ok); assert.strictEqual(w.status('p1').status, 'NO_PARTNER'); assert(w.status('p1').canChoose);
  assert(w.act(U('p1'), 'selectPartner', { partnerId: 'p2' }).ok); assert.strictEqual(w.status('p1').pendingOut.length, 1);
  assert(!w.act(U('p1'), 'selectPartner', { partnerId: 'p2' }).ok, 'no duplicate request');
  assert(w.act(U('p1'), 'withdrawPartnerRequest', { toId: 'p2' }).ok); assert.strictEqual(E.incomingPartnerRequests(w.s, 'p2').length, 0);
  assert(!w.act(U('p1'), 'withdrawPartnerRequest', { toId: 'p2' }).ok);
  w.act(U('p1'), 'selectPartner', { partnerId: 'p2' }); w.act(U('p1'), 'selectPartner', { partnerId: 'p3' });
  assert(w.act(U('p1'), 'selectPartner', { partnerId: '' }).ok); assert.strictEqual(w.status('p1').pendingOut.length, 0, 'No Partner withdraws every request');
  w.act(U('p1'), 'selectPartner', { partnerId: 'p2' });
  w.act(U('p2'), 'enroll', {});
  const back = w.act(U('p2'), 'selectPartner', { partnerId: 'p1' }); assert(!back.ok && back.duplicate);      // v26aa: p1 already asked p2: blocked, p2 answers the request
  assert(w.act(U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }).ok);
  assert.strictEqual(w.status('p1').status, 'CONFIRMED');
  assert(!w.act(U('p5'), 'selectPartner', { partnerId: 'p6' }).ok, 'enroll first');
});
test('B not enrolled yet approves: B joins A\'s team; a full tournament cannot confirm another team', () => {
  const w = world({ capacity: 2 });
  w.act(U('p1'), 'enroll', { partnerId: 'p3' });                                   // p3 is not enrolled
  assert(w.act(U('p3'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }).ok);
  assert.deepStrictEqual(E.teamOf(w.s, w.t.id, 'p1').playerIds, ['p1', 'p3']);
  w.act(U('p6'), 'enroll', {}); w.act(U('p7'), 'enroll', {});
  assert(w.act(U('p6'), 'selectPartner', { partnerId: 'p7' }).ok, 'a request can be sent while there is room ...');
  w.act(U('p4'), 'enroll', { partnerId: 'p5' }); assert(w.act(U('p5'), 'respondPartnerRequest', { fromId: 'p4', decision: 'APPROVE' }).ok);
  assert.strictEqual(E.completeTeamsOf(w.s, w.t.id).length, 2);
  const full = w.act(U('p7'), 'respondPartnerRequest', { fromId: 'p6', decision: 'APPROVE' }); assert(!full.ok && /full/.test(full.error), '... but a full tournament cannot confirm another team');
});
test('organizer override: pairing directly cancels open requests; the organizer can cancel one; withdraw cancels; Individual Enrollment has no player choice', () => {
  const w = world();
  w.act(U('p1'), 'enroll', { partnerId: 'p2' });
  assert(w.act(ORG, 'cancelPartnerRequest', { fromId: 'p1' }).ok); assert.strictEqual(w.status('p1').status, 'NO_PARTNER');
  w.act(U('p1'), 'selectPartner', { partnerId: 'p2' });
  assert(w.act(ORG, 'addPair', { a: 'p1', b: 'p3' }).ok);                                      // organizer decides
  assert.strictEqual(w.status('p1').partnerId, 'p3'); assert.strictEqual(E.incomingPartnerRequests(w.s, 'p2').length, 0);
  w.act(U('p4'), 'enroll', {}); w.act(U('p4'), 'selectPartner', { partnerId: 'p5' });
  assert(w.act(U('p4'), 'withdraw', {}).ok); assert.strictEqual(E.incomingPartnerRequests(w.s, 'p5').length, 0);
  assert(!w.act(U('p2'), 'cancelPartnerRequest', {}).ok, 'players cannot use the organizer action');
  const ind = world({ enrollmentType: 'INDIVIDUAL' });
  ind.act(U('p1'), 'enroll', {}); assert(!ind.act(U('p1'), 'selectPartner', { partnerId: 'p2' }).ok);
  const grp = world(); grp.act(U('p1'), 'enroll', {}); grp.act(U('p2'), 'enroll', {}); grp.act(ORG, 'addPair', { a: 'p1', b: 'p2' });
  grp.act(ORG, 'createGroups', { count: 1 }); assert(!grp.act(U('p3'), 'selectPartner', { partnerId: 'p4' }).ok);
});
test('requests are stored as a text array and survive normalise(); old data without the field reads as none', () => {
  const w = world(); w.act(U('p1'), 'enroll', { partnerId: 'p2' });
  assert(Array.isArray(w.t.partnerRequests) && /^p1>p2>PENDING>/.test(w.t.partnerRequests[0]));
  const copy = JSON.parse(JSON.stringify(w.s)); delete copy.tournaments[0].partnerRequests; E.normalise(copy); assert.deepStrictEqual(copy.tournaments[0].partnerRequests, []);
});
console.log('\n' + n + ' v26x tests passed');
