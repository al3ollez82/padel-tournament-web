// v26z: waiting-list search, confirmed-team message, requests per tournament (tabs), UAE National Day theme.
const assert = require('assert');
const fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let n = 0;
function test(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const U = id => ({ userId: id, role: 'player' }), ORG = { userId: 'org', role: 'organizer' };
function world() {
  const s = E.emptyState();
  s.players.push({ id: 'org', username: 'org', firstName: 'Org', lastName: 'A', gender: 'MALE', level: 'ADVANCED', role: 'organizer', email: 'o@x.com', is_jvt_resident: true });
  const names = ['Ahmed', 'Bilal', 'Carlos', 'Dan', 'Emil', 'Farid', 'Gus', 'Hamad'];
  names.forEach((nm, i) => s.players.push({ id: 'p' + (i + 1), username: 'p' + (i + 1), firstName: nm, lastName: 'Zed', gender: 'MALE', level: 'ADVANCED', role: 'player', email: 'p' + (i + 1) + '@x.com', is_jvt_resident: true }));
  const mk = (name, date) => E.createTournament(s, { type: 'GROUP_STAGE', name, category: 'MEN', level: 'ADVANCED', date, location: 'L', capacity: 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  const A = mk('Tournament A', '2026-12-02'), B = mk('Tournament B', '2026-12-02'), C = mk('Tournament C', '2026-12-02');
  const act = (tid, who, name, args) => E.runAction(s, who, name, Object.assign({ tid }, args || {}));
  return { s, A, B, C, act };
}
console.log('v26z');
test('waiting list: No Partner players carry the waiting_list flag; search finds any enrolled player by name', () => {
  const w = world(), a = w.A.id;
  ['p1', 'p2', 'p3', 'p4'].forEach(x => w.act(a, U(x), 'enroll', {}));
  w.act(a, U('p3'), 'selectPartner', { partnerId: 'p4' }); w.act(a, U('p4'), 'respondPartnerRequest', { fromId: 'p3', decision: 'APPROVE' });
  const wl = E.availablePartners(w.s, a, 'p1'); assert.deepStrictEqual(wl.players.map(x => x.id), ['p2']); assert(wl.players[0].waitingList === true); assert.strictEqual(wl.count, 1);
  const r = E.searchPartners(w.s, a, 'p1', 'ah'); assert(r.ok); assert.deepStrictEqual(r.players.map(x => x.name), []); // p1 is Ahmed himself
  const r2 = E.searchPartners(w.s, a, 'p1', 'zed'); assert.deepStrictEqual(r2.players.map(x => x.id), ['p2', 'p3', 'p4'], 'open players first, then the confirmed team');
  assert.strictEqual(r2.players[0].selectable, true); assert.strictEqual(r2.players[1].confirmed, true);
  assert.strictEqual(r2.players[1].message, 'This player is already in a confirmed team.');
  assert(!E.searchPartners(w.s, a, 'p1', 'a').ok, 'at least 2 letters');
  assert.deepStrictEqual(E.searchPartners(w.s, a, 'p1', 'gus').players, [], 'p7 is not enrolled in this tournament');
  assert(!JSON.stringify(r2).match(/phone|email/));
});
test('picking a player in a confirmed team is blocked with the exact message (request and enroll)', () => {
  const w = world(), a = w.A.id;
  ['p1', 'p2', 'p3'].forEach(x => w.act(a, U(x), 'enroll', {}));
  w.act(a, U('p2'), 'selectPartner', { partnerId: 'p3' }); w.act(a, U('p3'), 'respondPartnerRequest', { fromId: 'p2', decision: 'APPROVE' });
  const r = w.act(a, U('p1'), 'selectPartner', { partnerId: 'p3' }); assert(!r.ok); assert.strictEqual(r.error, 'This player is already in a confirmed team.');
  const r2 = w.act(a, U('p5'), 'enroll', { partnerId: 'p2' }); assert(!r2.ok); assert.strictEqual(r2.error, 'This player is already in a confirmed team.');
  assert.strictEqual(E.PARTNER_TAKEN_MSG, 'This player is already in a confirmed team.');
});
test('a player who joined as No Partner can pick from the list or from the search later', () => {
  const w = world(), a = w.A.id;
  w.act(a, U('p1'), 'enroll', {}); w.act(a, U('p2'), 'enroll', {});
  const found = E.searchPartners(w.s, a, 'p1', 'bil').players[0]; assert.strictEqual(found.id, 'p2');
  assert(w.act(a, U('p1'), 'selectPartner', { partnerId: found.id }).ok);
  assert.strictEqual(E.requestsByTournament(w.s, a, 'p2').incoming[0].status, 'pending');
  assert(w.act(a, U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' }).ok);
  assert.strictEqual(E.partnerStatusOf(w.s, a, 'p1').partnerStatus, 'confirmed');
});
test('requests are per tournament: confirming in A leaves the requests in B and C active', () => {
  const w = world(), a = w.A.id, b = w.B.id, c = w.C.id;
  [a, b, c].forEach(t => ['p1', 'p2', 'p3', 'p4', 'p5'].forEach(x => w.act(t, U(x), 'enroll', {})));
  w.act(a, U('p2'), 'selectPartner', { partnerId: 'p1' }); w.act(b, U('p3'), 'selectPartner', { partnerId: 'p1' }); w.act(c, U('p4'), 'selectPartner', { partnerId: 'p1' }); w.act(c, U('p5'), 'selectPartner', { partnerId: 'p1' });
  const tabs = E.requestTabs(w.s, 'p1'); assert.deepStrictEqual(tabs.map(x => [x.name, x.pending]), [['Tournament A', 1], ['Tournament B', 1], ['Tournament C', 2]]);
  assert.strictEqual(E.requestsByTournament(w.s, b, 'p1').incoming.length, 1, 'filtered by tournament id');
  assert(w.act(a, U('p1'), 'respondPartnerRequest', { fromId: 'p2', decision: 'APPROVE' }).ok);
  assert.strictEqual(E.partnerStatusOf(w.s, a, 'p1').partnerStatus, 'confirmed');
  assert.strictEqual(E.partnerStatusOf(w.s, b, 'p1').partnerStatus, 'none', 'still looking in B');
  assert.strictEqual(E.partnerStatusOf(w.s, c, 'p1').partnerStatus, 'none');
  assert.strictEqual(E.requestsByTournament(w.s, b, 'p1').pending, 1, 'B request still pending');
  assert.strictEqual(E.requestsByTournament(w.s, c, 'p1').pending, 2, 'C requests still pending');
  const va = E.requestsByTournament(w.s, a, 'p1'); assert.strictEqual(va.incoming[0].status, 'approved'); assert.strictEqual(va.partnerStatus, 'confirmed'); assert(va.teamName);
  assert(w.act(b, U('p1'), 'respondPartnerRequest', { fromId: 'p3', decision: 'REJECT' }).ok);
  assert.strictEqual(E.requestsByTournament(w.s, b, 'p1').incoming[0].status, 'rejected');
  assert.strictEqual(E.partnerStatusOf(w.s, a, 'p1').partnerStatus, 'confirmed', 'rejecting in B keeps A');
  assert(!E.requestsByTournament(w.s, 'nope', 'p1').ok);
});
test('notifications: the approval alert says it is for this tournament only and links to its tab data', () => {
  const w = world(), a = w.A.id;
  w.act(a, U('p1'), 'enroll', {}); w.act(a, U('p2'), 'enroll', {}); w.act(a, U('p1'), 'selectPartner', { partnerId: 'p2' }); w.act(a, U('p2'), 'respondPartnerRequest', { fromId: 'p1', decision: 'APPROVE' });
  const al = w.s.alerts.filter(x => x.kind === 'PARTNER' && x.userId === 'p1' && /Team confirmed/.test(x.title))[0];
  assert(al && al.tournamentId === a && /this tournament only/.test(al.body));
  const asks = w.s.alerts.filter(x => x.kind === 'PARTNER' && x.userId === 'p2' && /Partner request/.test(x.title))[0]; assert(asks && asks.tournamentId === a);
});
test('UAE National Day theme: key, label, backend mapping, organizer default, CSS covers cards / headers / buttons / background / winner / league', () => {
  assert(E.THEME_KEYS.indexOf('uae-national-day') >= 0); assert.strictEqual(E.THEME_LABEL['uae-national-day'], 'UAE National Day');
  const cfg = E.themeConfig('uae-national-day'); assert.deepStrictEqual(Object.keys(cfg.palette).sort(), ['black', 'gold', 'green', 'red', 'sand', 'white']);
  ['tournament-cards', 'headers', 'buttons', 'background', 'winner-screen', 'league-dashboard'].forEach(x => assert(cfg.applies.indexOf(x) >= 0, x));
  assert.strictEqual(E.themeList(E.emptyState()).length, E.THEME_KEYS.length);
  const w = world();
  assert(E.runAction(w.s, ORG, 'setDefaultTheme', { theme: 'uae-national-day' }).ok); assert.strictEqual(E.createTournament(w.s, { type: 'GROUP_STAGE', name: 'N', category: 'MEN', level: 'ADVANCED', date: '2026-12-02', location: 'L', capacity: 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament.theme, 'uae-national-day');
  assert(E.runAction(w.s, U('p1'), 'setPreferredTheme', { theme: 'uae-national-day' }).ok);
  const css = fs.readFileSync(__dirname + '/../css/themes.css', 'utf8');
  ['.card', '.topbar', '.btn', 'body::before', 'body::after', '.card.gold', '.tie.champion.crowned', '.lg-tab', '.lg-table'].forEach(x => assert(css.indexOf('[data-theme="uae-national-day"] ' + x) >= 0, x));
  ['#e4002b', '#00843d', '#0b0b0b', '#ffffff'].forEach(x => assert(css.toLowerCase().indexOf(x) >= 0, x));
  assert(/--uae-skyline: url\("data:image\/svg\+xml/.test(css) && /--uae-falcon: url/.test(css), 'skyline and falcon artwork');
  assert(/uae-national-day/.test(fs.readFileSync(__dirname + '/../js/themes.js', 'utf8')), 'theme selector entry');
});
console.log(n + ' passed');
