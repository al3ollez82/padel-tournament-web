'use strict';
// 26ch: Padel Community Marketplace, phase 6: the organizer and admin screens (js/marketadmin.js).
// The scripts run here against a small stand-in for the app (no browser). The routes are tested in supabase/tests.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL  ' + name + '\n', e); process.exitCode = 1; } };

function load(answers, opts) {
  opts = opts || {};
  const calls = [];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = { esc, views: {}, acts: {}, forms: {}, changes: {}, inputs: {}, route: { parts: ['coach', 'market'], query: {} },
    render() {}, toast() {}, go() {}, pill: (x, c) => '<span class="pill ' + (c || '') + '">' + esc(x) + '</span>', empty: (a, b) => '<div class="empty">' + esc(a) + ' ' + esc(b) + '</div>',
    sectionHead: (x, r) => '<h2>' + esc(x) + '</h2>' + (r || ''), kv: (k, v) => '<div>' + esc(k) + v + '</div>', banner: (x) => '<div class="banner">' + esc(x) + '</div>',
    timeAgo: () => '2 h ago', safeImg: (u) => (/^(https?:\/\/|data:image\/)/i.test(String(u || '')) ? String(u) : ''), safeLink: (u) => String(u || '') };
  const S = { mode: 'supabase', session: { userId: 'o1', token: 'tk' }, state: { players: [{ id: 'p1', firstName: 'Sam', lastName: 'Lee' }] }, me: () => ({ id: 'o1' }), isOrganizer: () => opts.org !== false, role: () => opts.role || 'organizer',
    market: (a, args) => { calls.push([a, args]); const r = answers && answers[a]; return r ? { then: (f) => f(typeof r === 'function' ? r(args) : r) } : new Promise(() => {}); } };
  UI.E = Object.assign({}, E, { accessFor: () => ({ resident: true }) }); UI.S = S;
  const ctx = { window: { PadelUI: UI, addEventListener() {}, scrollTo() {}, confirm: () => opts.confirm !== false, prompt: () => opts.prompt }, document: { querySelector: () => null, getElementById: () => null }, location: {}, console, Date, Promise, Math, Number, String, Object, Array, encodeURIComponent, decodeURIComponent, isFinite };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  ['js/market.js', 'js/marketpost.js', 'js/marketlf.js', 'js/marketadmin.js'].forEach((f) => vm.runInContext(read(f), ctx));
  return { UI, calls };
}
const STATS = { total: 9, pending: 2, published: 5, sale: 2, free: 1, wanted: 1, lost: 1, found: 0, resolved: 1, reported: 1 };
const ROW = { id: 'ml_abc', title: '<b>Racket</b>', kind: 'SALE', playerName: 'Sam', categoryName: 'Rackets', submittedAt: '2026-12-14T08:00:00Z', status: 'PENDING', statusLabel: 'Pending approval', priority: 'URGENT', openReports: 2, editWaiting: false, version: 1 };

t('version is 26ch-1 or later', () => assert.ok(/^26c[h-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

t('management page: the 10 numbers, the filters, the table, escaped titles; the filter goes to the server', () => {
  const x = load({ 'market/meta': { ok: true }, 'market/admin/dashboard': { ok: true, stats: STATS, total: 1, rows: [ROW] } });
  x.UI.route = { parts: ['coach', 'market'], query: { f: 'pending', q: 'rack' } };
  const html = x.UI.views.coach_market();
  assert.equal(x.UI.marketAdminTiles.length, 10);
  ['Total listings', 'Pending approval', 'Published', 'For Sale', 'Free items', 'Looking For', 'Lost items', 'Found items', 'Lost &amp; Found resolved', 'Reported'].forEach((l) => assert.ok(html.indexOf(l) >= 0, l));
  ['Pending', 'Reported', 'Suspended', 'Completed'].forEach((l) => assert.ok(html.indexOf('>' + l + '<') >= 0, l));
  assert.deepEqual(x.calls.find(([a]) => a === 'market/admin/dashboard')[1], { filter: 'PENDING', q: 'rack', offset: 0 });
  assert.ok(html.indexOf('<b><b>Racket') < 0 && html.indexOf('&lt;b&gt;Racket') >= 0, 'title escaped');
  assert.match(html, /2 reports/); assert.match(html, /Urgent/); assert.match(html, /href="#\/coach\/market\/l\/ml_abc"/);
  assert.equal(x.UI.marketPendingCount(), 3, 'menu badge: pending + reported');
});

t('players never get the management page', () => {
  const x = load({}, { org: false });
  assert.match(x.UI.views.coach_market(), /for organizers and admins/);
  assert.equal(x.calls.length, 0);
});

const LISTING = { id: 'ml_abc', kind: 'FOUND', title: 'Key', status: 'PENDING', statusLabel: 'Pending approval', version: 4, playerName: 'Sam', images: [], privateDetails: 'tag "R.K."', contactMode: 'ORGANIZER', lf: { date: '2026-12-13', place: 'Bench', extra: '', assisted: true },
  revision: { createdAt: '2026-12-14T08:00:00Z', payload: { title: 'Car key', place: 'Court 3' } }, modActions: ['approve', 'reject', 'changes', 'urgent', 'revisionApprove', 'revisionReject', 'remove'] };

t('review page: only the server\'s actions, the private details, the edit side by side, reports and history', () => {
  const x = load({ 'market/meta': { ok: true }, 'market/admin/get': { ok: true, listing: LISTING, history: [{ action: 'CREATE', by: 'Sam', at: '2026-12-14T07:00:00Z' }], reports: [{ reasonLabel: 'Spam', status: 'OPEN', by: 'Ann', at: '2026-12-14T07:30:00Z' }] } });
  x.UI.route = { parts: ['coach', 'market', 'l', 'ml_abc'], query: {} };
  const html = x.UI.views.coach_market();
  ['approve', 'reject', 'changes', 'urgent', 'revisionApprove', 'revisionReject', 'remove'].forEach((op) => assert.ok(html.indexOf('data-op="' + op + '"') >= 0, op));
  assert.ok(html.indexOf('data-op="suspend"') < 0, 'not offered by the server, not shown');
  assert.match(html, /tag &quot;R\.K\.&quot;/); assert.match(html, /Only the finder and the organizers/);
  assert.match(html, /Edit waiting for approval/); assert.match(html, /<td>Title<\/td><td class="pre-wrap">Key<\/td><td class="pre-wrap mk-new">Car key<\/td>/);
  assert.match(html, /Return through an organizer/); assert.match(html, /The organizers/);
  assert.match(html, /Spam/); assert.match(html, /create<\/b> by Sam/);
});

t('own listing: no actions, a clear note', () => {
  const x = load({ 'market/meta': { ok: true }, 'market/admin/get': { ok: true, listing: Object.assign({}, LISTING, { mine: true, modActions: [] }), history: [], reports: [] } });
  x.UI.route = { parts: ['coach', 'market', 'l', 'ml_abc'], query: {} };
  const html = x.UI.views.coach_market();
  assert.match(html, /your own listing/); assert.ok(html.indexOf('data-act="ma-op"') < 0);
});

t('actions: approve asks then sends op + version; reject needs a reason first, then sends it', () => {
  const x = load({ 'market/admin/moderate': { ok: true, listing: { id: 'ml_abc' } } });
  x.UI.acts['ma-op']({ dataset: { id: 'ml_abc', op: 'approve', version: '4' } });
  assert.deepEqual(x.calls.find(([a]) => a === 'market/admin/moderate')[1], { id: 'ml_abc', op: 'approve', version: '4' });
  const y = load({ 'market/admin/moderate': { ok: true, listing: { id: 'ml_abc' } } });
  y.UI.acts['ma-op']({ dataset: { id: 'ml_abc', op: 'reject', version: '4' } });
  assert.equal(y.calls.filter(([a]) => a === 'market/admin/moderate').length, 0, 'the reason box opens first');
  y.UI.forms.maOp({ dataset: { id: 'ml_abc', op: 'reject', version: '4' } }, { reason: 'x' });
  assert.equal(y.calls.filter(([a]) => a === 'market/admin/moderate').length, 0, 'too short');
  y.UI.forms.maOp({ dataset: { id: 'ml_abc', op: 'reject', version: '4' } }, { reason: 'Blurry pictures' });
  assert.deepEqual(y.calls.find(([a]) => a === 'market/admin/moderate')[1], { id: 'ml_abc', op: 'reject', version: '4', reason: 'Blurry pictures' });
  const z = load({}, { confirm: false });
  z.UI.acts['ma-op']({ dataset: { id: 'ml_abc', op: 'approve', version: '4' } });
  assert.equal(z.calls.length, 0, 'cancelled');
});

t('reports: grouped; uphold with remove sends the reason; dismiss sends no action', () => {
  const x = load({ 'market/admin/reports': { ok: true, status: 'OPEN', groups: [{ listingId: 'ml_abc', title: 'Racket', kind: 'SALE', version: 2, owner: 'Sam', reports: [{ reasonLabel: 'Spam', by: 'Ann', at: '2026-12-14T07:00:00Z' }] }] }, 'market/admin/report': { ok: true } });
  x.UI.route = { parts: ['coach', 'market', 'reports'], query: {} };
  const html = x.UI.views.coach_market();
  assert.match(html, /1 report/); assert.match(html, /value="UPHOLD"/); assert.match(html, /value="DISMISS"/);
  const form = { dataset: { id: 'ml_abc', version: '2' } };
  x.UI.forms.maReport(form, { _submitter: 'UPHOLD', op: 'remove', note: 'Fake ad' });
  assert.deepEqual(x.calls.filter(([a]) => a === 'market/admin/report')[0][1], { listingId: 'ml_abc', decision: 'UPHOLD', note: 'Fake ad', op: 'remove', reason: 'Fake ad', version: '2' });
  x.UI.forms.maReport(form, { _submitter: 'DISMISS', op: 'remove', note: '' });
  assert.deepEqual(x.calls.filter(([a]) => a === 'market/admin/report')[1][1], { listingId: 'ml_abc', decision: 'DISMISS', note: '' });
});

t('settings: admins edit; organizers see the lists read only', () => {
  const lists = { ok: true, items: [{ id: 'rackets', name: 'Rackets', active: true }, { id: 'old', name: 'Old', active: false }] };
  const acc = { ok: true, moderators: [{ id: 'a', name: 'Ali', role: 'admin', canModerate: true }, { id: 'o', name: 'Nadia', role: 'organizer', canModerate: false }], cannotPost: [] };
  const st = { ok: true, settings: { enabled: true, expiryDays: 30, lfExpiryDays: 60, warnDays: 3, perDay: 5, maxOpen: 15, reportsPerDay: 10, contactsPerHour: 30, maxFeatured: 6, assistedPhone: '', guidelines: 'Be kind to each other always.', guidelinesVersion: 2 } };
  const a = load({ 'market/admin/categories': lists, 'market/admin/locations': lists, 'market/admin/access': acc, 'market/admin/settings': st }, { role: 'admin' });
  a.UI.route = { parts: ['coach', 'market', 'settings'], query: {} };
  let html = a.UI.views.coach_market();
  assert.match(html, /data-form="maSettings"/); assert.match(html, /version 2/); assert.match(html, /data-form="maAdd"/); assert.match(html, /data-change="ma-mod"/); assert.match(html, /Run the check/);
  assert.match(html, /Old <span class="muted small">\(hidden\)/);
  const o = load({ 'market/admin/categories': lists, 'market/admin/locations': lists, 'market/admin/access': acc });
  o.UI.route = { parts: ['coach', 'market', 'settings'], query: {} };
  html = o.UI.views.coach_market();
  assert.ok(html.indexOf('data-form="maSettings"') < 0 && html.indexOf('data-form="maAdd"') < 0 && html.indexOf('ma-mod') < 0);
  assert.ok(!o.calls.some(([c]) => c === 'market/admin/settings'), 'organizers do not ask for the admin settings');
});

t('settings save sends every number and the switch; list changes use op', () => {
  const x = load({ 'market/admin/settings': { ok: true, settings: {} }, 'market/admin/categories': { ok: true, items: [] } }, { role: 'admin' });
  x.UI.forms.maSettings({ querySelector: () => ({ checked: true }) }, { expiryDays: '30', lfExpiryDays: '60', warnDays: '3', perDay: '5', maxOpen: '15', reportsPerDay: '10', contactsPerHour: '30', maxFeatured: '6', assistedPhone: '', guidelines: 'g' });
  const p = x.calls.find(([a]) => a === 'market/admin/settings')[1].patch;
  assert.equal(p.enabled, true); assert.equal(p.lfExpiryDays, 60); assert.equal(p.maxFeatured, 6);
  x.UI.forms.maAdd({ dataset: { kind: 'categories' } }, { name: 'Grips' });
  assert.deepEqual(x.calls.find(([a]) => a === 'market/admin/categories')[1], { op: 'create', name: 'Grips' });
});

t('wiring: script, offline shell, menu entry, CSS', () => {
  const html = read('index.html'), sw = read('service-worker.js'), menu = read('js/menu.js'), css = read('css/styles.css');
  assert.ok(html.indexOf('js/marketadmin.js') > html.indexOf('js/marketlf.js') && html.indexOf('js/marketadmin.js') < html.indexOf('js/app.js'));
  assert.ok(sw.indexOf("'js/marketadmin.js'") >= 0);
  assert.match(menu, /'#\/coach\/market', 'Marketplace management', 'bag'/);
  assert.match(css, /\.mk-tiles/);
});

console.log(n + ' v26ch tests passed');
