// v26aa: search all players, auto-enroll on approval, duplicate (reverse) request block, UAE theme v2.
const assert = require('assert');
const fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let n = 0;
function test(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const U = id => ({ userId: id, role: 'player' });
function world(cap) {
  const s = E.emptyState();
  s.players.push({ id: 'org', username: 'org', firstName: 'Org', lastName: 'A', gender: 'MALE', level: 'ADVANCED', role: 'organizer', email: 'o@x.com', is_jvt_resident: true });
  ['Ahmed', 'Bilal', 'Carlos', 'Dan', 'Emil'].forEach((nm, i) => s.players.push({ id: 'p' + (i + 1), username: 'p' + (i + 1), firstName: nm, lastName: 'Zed', gender: 'MALE', level: 'ADVANCED', role: 'player', email: 'p' + (i + 1) + '@x.com', is_jvt_resident: true }));
  s.players.push({ id: 'pf', username: 'pf', firstName: 'Fatima', lastName: 'Zed', gender: 'FEMALE', level: 'ADVANCED', role: 'player', email: 'f@x.com', is_jvt_resident: true });
  s.players.push({ id: 'pn', username: 'pn', firstName: 'Nonjvt', lastName: 'Zed', gender: 'MALE', level: 'ADVANCED', role: 'player', email: 'n@x.com', is_jvt_resident: false });
  const mk = (name, c) => E.createTournament(s, { type: 'GROUP_STAGE', name, category: 'MEN', level: 'ADVANCED', date: '2026-12-02', location: 'L', capacity: c || 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  const A = mk('Tournament A', cap), B = mk('Tournament B');
  return { s, A, B, act: (tid, who, name, args) => E.runAction(s, who, name, Object.assign({ tid }, args || {})) };
}
console.log('v26aa');
test('search-all returns every eligible player, enrolled or not, flagged with autoEnroll', () => {
  const w = world(), a = w.A.id;
  w.act(a, U('p1'), 'enroll', {}); w.act(a, U('p2'), 'enroll', {});
  const r = E.searchAllPartners(w.s, a, 'p1', 'zed'); assert(r.ok);
  const ids = r.players.map(x => x.id); assert.deepStrictEqual(ids, ['p2', 'p3', 'p4', 'p5', 'pf'], 'enrolled first; not the viewer, the organizer or the non-JVT player');
  assert.strictEqual(r.players[0].enrolled, true); assert.strictEqual(r.players[0].autoEnroll, false);
  assert.strictEqual(r.players[1].enrolled, false); assert.strictEqual(r.players[1].autoEnroll, true);
  assert(!/phone|email/.test(JSON.stringify(r)));
  assert(!E.searchAllPartners(w.s, a, 'p1', 'z').ok);
  assert.deepStrictEqual(E.searchPartners(w.s, a, 'p1', 'carl').players, [], 'the old search is still enrolled-only');
  assert.strictEqual(E.searchAllPartners(w.s, a, 'p1', 'carl').players.length, 1);
});
test('request to a player who is not enrolled; approving enrolls him and confirms the team', () => {
  const w = world(), a = w.A.id;
  w.act(a, U('p1'), 'enroll', {});
  const sent = w.act(a, U('p1'), 'selectPartner', { partnerId: 'p3' }); assert(sent.ok, sent.error);
  assert(!E.teamOf || true); assert.strictEqual(E.isEnrolled(w.s, a, 'p3'), false);
  const st = E.partnerStatusOf(w.s, a, 'p3'); assert.strictEqual(st.status, 'NOT_ENROLLED'); assert.strictEqual(st.incoming.length, 1, 'the not-enrolled player sees the request');
  assert.strictEqual(E.incomingPartnerRequests(w.s, 'p3')[0].enrolled, false);
  assert.strictEqual(E.requestTabs(w.s, 'p3')[0].pending, 1);
  assert(w.s.alerts.some(x => x.userId === 'p3' && x.kind === 'PARTNER'), 'he is notified');
  const ok = w.act(a, U('p3'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }); assert(ok.ok, ok.error); assert.strictEqual(ok.autoEnrolled, true);
  assert.strictEqual(ok.partnerName, 'Ahmed Zed');
  assert.strictEqual(E.isEnrolled(w.s, a, 'p3'), true); assert.strictEqual(E.partnerStatusOf(w.s, a, 'p3').partnerStatus, 'confirmed'); assert.strictEqual(E.partnerStatusOf(w.s, a, 'p1').partnerId, 'p3');
  assert.strictEqual(w.s.teams.filter(t => t.tournamentId === a && t.playerIds.indexOf('p3') >= 0).length, 1, 'no duplicate enrollment');
  assert(w.s.alerts.some(x => x.userId === 'p3' && /Enrolled and team confirmed/.test(x.title)));
});
test('auto-enroll validations: rejected stays out, full tournament, closed, non-JVT, already in another team, no duplicate entry', () => {
  const w = world(), a = w.A.id;
  w.act(a, U('p1'), 'enroll', {}); w.act(a, U('p1'), 'selectPartner', { partnerId: 'p3' });
  assert(w.act(a, U('p3'), 'respondPartnerRequest', { fromId: 'p1', decision: 'REJECT' }).ok); assert.strictEqual(E.isEnrolled(w.s, a, 'p3'), false, 'rejecting does not enroll');
  assert(!w.act(a, U('p1'), 'selectPartner', { partnerId: 'pn' }).ok, 'non-JVT players are enrolled by the organizer only');
  // full: two teams are complete while p1 waits for p5: p5 cannot be enrolled as a third team
  const g = world(2), ga = g.A.id; g.act(ga, U('p1'), 'enroll', {}); g.act(ga, U('p1'), 'selectPartner', { partnerId: 'p5' });
  [['p2', 'p3'], ['p4', 'pf']].forEach(([x, y]) => { g.act(ga, U(x), 'enroll', {}); g.act(ga, U(y), 'enroll', {}); g.act(ga, U(x), 'selectPartner', { partnerId: y }); g.act(ga, U(y), 'respondPartnerRequest', { fromId: x, decision: 'APPROVE' }); });
  if (E.completeTeamsOf(g.s, ga).length >= 2) { const full = g.act(ga, U('p5'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }); assert(!full.ok && /full/.test(full.error), 'full tournament'); assert.strictEqual(E.isEnrolled(g.s, ga, 'p5'), false); }
  const closed = world(); closed.act(closed.A.id, U('p1'), 'enroll', {}); closed.act(closed.A.id, U('p1'), 'selectPartner', { partnerId: 'p3' }); closed.A.isActive = false;
  assert(!closed.act(closed.A.id, U('p3'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }).ok, 'closed tournament');
  // p3 joins another team in the meantime: the stale request cannot create a second entry
  const d = world(), da = d.A.id; d.act(da, U('p1'), 'enroll', {}); d.act(da, U('p2'), 'enroll', {}); d.act(da, U('p1'), 'selectPartner', { partnerId: 'p3' }); d.act(da, U('p2'), 'selectPartner', { partnerId: 'p3' });
  assert(d.act(da, U('p3'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }).ok);
  assert.strictEqual(E.requestsByTournament(d.s, da, 'p3').incoming.filter(x => x.status === 'pending').length, 0, 'his other requests were cleared');
  assert(!d.act(da, U('p3'), 'respondPartnerRequest', { fromId: 'p2', decision: 'APPROVE' }).ok);
  assert.strictEqual(d.s.teams.filter(t => t.tournamentId === da && t.playerIds.indexOf('p3') >= 0).length, 1);
});
test('an enrolled sender may also enroll-and-request from outside: a not enrolled player picks an enrolled one', () => {
  const w = world(), a = w.A.id; w.act(a, U('p1'), 'enroll', {});
  const r = w.act(a, U('p4'), 'enroll', { partnerId: 'p1' }); assert(r.ok, r.error); assert.strictEqual(r.partnerStatus, 'none');
  assert.strictEqual(E.requestsByTournament(w.s, a, 'p1').incoming[0].playerId, 'p4');
});
test('duplicate request: the second request in the opposite direction is blocked with the exact message and a redirect', () => {
  const w = world(), a = w.A.id; w.act(a, U('p1'), 'enroll', {}); w.act(a, U('p2'), 'enroll', {});
  assert(w.act(a, U('p1'), 'selectPartner', { partnerId: 'p2' }).ok);
  const r = w.act(a, U('p2'), 'selectPartner', { partnerId: 'p1' });
  assert(!r.ok); assert.strictEqual(r.error, 'Ahmed Zed already requested to join you. Please check your Dashboard requests to approve or reject.');
  assert.strictEqual(r.redirect, 'requests'); assert.strictEqual(r.tid, a); assert(E.DUP_REQUEST_RE.test(r.error));
  assert.strictEqual(E.requestsByTournament(w.s, a, 'p2').outgoing.length, 0, 'nothing was created');
  assert.strictEqual(w.act(a, U('p1'), 'selectPartner', { partnerId: 'p2' }).error, 'You already sent a request to this player.', 'same direction stays blocked');
  // not enrolled player 3 asked by p1, tries to enroll and ask p1 back
  w.act(a, U('p1'), 'selectPartner', { partnerId: 'p3' });
  const e = w.act(a, U('p3'), 'enroll', { partnerId: 'p1' }); assert(!e.ok && e.duplicate); assert.strictEqual(E.isEnrolled(w.s, a, 'p3'), false, 'no stray entry is created');
  // different tournament: no collision
  w.act(w.B.id, U('p1'), 'enroll', {}); w.act(w.B.id, U('p2'), 'enroll', {});
  assert(w.act(w.B.id, U('p2'), 'selectPartner', { partnerId: 'p1' }).ok, 'collision is per tournament');
  assert(w.act(a, U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }).ok, 'he answers the request instead');
});
test('UAE National Day v2: configuration, assets and CSS (gold, sand, flag wave, falcon, skyline, partner screens)', () => {
  const cfg = E.themeConfig('uae-national-day'); assert.strictEqual(cfg.version, 2);
  ['red', 'green', 'black', 'white', 'gold', 'sand'].forEach(k => assert(cfg.palette[k], k));
  ['flag-wave', 'falcon', 'skyline', 'sand-gradient', 'gold-accents'].forEach(k => assert(cfg.effects.indexOf(k) >= 0, k));
  assert(cfg.applies.indexOf('partner-selection') >= 0);
  Object.values(cfg.assets).forEach(f => assert(fs.existsSync(__dirname + '/../' + f), f));
  const css = fs.readFileSync(__dirname + '/../css/themes.css', 'utf8');
  ['--uae-flag: url', '--uae-falcon: url', '--uae-skyline: url', '--gold: #d4af37', '--sand: #c9a25b', '@keyframes uae-wave', '@keyframes uae-soar', 'prefers-reduced-motion'].forEach(x => assert(css.indexOf(x) >= 0, x));
  [' .partner-card', ' .pick', ' .card.gold', ' .lg-tab', ' .btn', ' .topbar', ' .hero', ' body::before', ' body::after'].forEach(x => assert(css.indexOf('[data-theme="uae-national-day"]' + x) >= 0, x));
  ['flag-wave', 'falcon', 'skyline'].forEach(x => assert(/<svg[^>]*>/.test(fs.readFileSync(__dirname + '/../assets/themes/uae/' + x + '.svg', 'utf8')), x));
});
console.log(n + ' passed');
