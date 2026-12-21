'use strict';
// 26cg: Padel Community Marketplace, phase 5: Lost & Found (js/marketlf.js with js/market.js and js/marketpost.js).
// The scripts run here against a small stand-in for the app (no browser). Server rules are tested in supabase/tests.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL  ' + name + '\n', e); process.exitCode = 1; } };

function load(answers, confirmAnswer) {
  const calls = [];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = { esc, views: {}, acts: {}, forms: {}, changes: {}, inputs: {}, route: { parts: ['market'], query: {} },
    render() {}, toast() {}, go() {}, pill: (x) => '<span class="pill">' + esc(x) + '</span>', empty: (a, b) => '<div class="empty">' + esc(a) + ' ' + esc(b) + '</div>',
    sectionHead: (x) => '<h2>' + esc(x) + '</h2>', kv: (k, v) => '<div>' + esc(k) + v + '</div>', banner: (x, c) => '<div class="banner ' + (c || '') + '">' + esc(x) + '</div>',
    timeAgo: () => '2 h ago', safeImg: (u) => (/^(https?:\/\/|data:image\/)/i.test(String(u || '')) ? String(u) : ''), safeLink: (u) => String(u || '') };
  const S = { mode: 'supabase', session: { userId: 'u1', token: 'tk' }, state: {}, me: () => ({ id: 'u1' }), isOrganizer: () => false,
    market: (a, args) => { calls.push([a, args]); const r = answers && answers[a]; return r ? { then: (f) => f(typeof r === 'function' ? r(args) : r) } : new Promise(() => {}); } };
  UI.E = Object.assign({}, E, { accessFor: () => ({ resident: true }) }); UI.S = S;
  const ctx = { window: { PadelUI: UI, addEventListener() {}, scrollTo() {}, confirm: () => confirmAnswer !== false }, document: { querySelector: () => null, getElementById: () => ({ value: '14' }) }, location: {}, console, Date, Promise, Math, Number, String, Object, Array, encodeURIComponent, decodeURIComponent, isFinite };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  ['js/market.js', 'js/marketpost.js', 'js/marketlf.js'].forEach((f) => vm.runInContext(read(f), ctx));
  return { UI, calls };
}
const META = { ok: true, enabled: true, can: { post: true }, assistedReturn: true, counts: {} };
const item = (o) => Object.assign({ id: 'x', kind: 'LOST', title: 'Bag', status: 'PUBLISHED', available: true, images: [], priority: 'NORMAL', lf: { date: '2026-12-12', place: 'Court 2', extra: '', assisted: false } }, o);

t('version is 26cg-1 or later', () => assert.ok(/^26c[g-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

t('the Lost & Found page asks for recent lost, recent found and resolved, and offers both posts', () => {
  const x = load({ 'market/meta': META, 'market/list': (a) => ({ ok: true, total: 1, counts: {}, items: [item({ id: 'i_' + (a.kind || ''), kind: a.kind === 'FOUND' ? 'FOUND' : 'LOST' })] }) });
  x.UI.route = { parts: ['market', 'lost-found'], query: {} };
  const html = x.UI.views.market();
  const lists = x.calls.filter(([a]) => a === 'market/list').map(([, a]) => a);
  assert.deepEqual(lists, [{ limit: 8, kind: 'LOST' }, { limit: 8, kind: 'FOUND' }, { limit: 8, kind: 'LF', lf: 'RESOLVED', availability: 'COMPLETED' }]);
  assert.match(html, /Recently lost/); assert.match(html, /Recently found/); assert.match(html, /Resolved/);
  assert.match(html, /new\?kind=LOST">I lost something/); assert.match(html, /new\?kind=FOUND">I found something/);
  assert.match(html, /Return through an organizer/, 'explained when the organizer number is set');
  assert.match(html, /href="#\/market\?s=LF&amp;lf=FOUND"/);
});

t('urgent items come first, then the server order', () => {
  const { UI } = load();
  const out = UI.marketUrgentFirst([item({ id: 'a' }), item({ id: 'b', priority: 'URGENT' }), item({ id: 'c' }), item({ id: 'd', priority: 'URGENT', available: false })]);
  assert.deepEqual(out.map((x) => x.id), ['b', 'a', 'c', 'd']);
});

t('a resolved listing says Recovered / Returned to owner; the finder who chose an organizer return is told', () => {
  const { UI } = load();
  assert.match(UI.mkLf.detail(item({ status: 'COMPLETED', available: false, lf: { resolvedAt: '2026-12-14T08:00:00Z' } })), /Recovered<\/b> on/);
  assert.match(UI.mkLf.detail(item({ kind: 'FOUND', status: 'COMPLETED', available: false, lf: {} })), /Returned to owner/);
  assert.match(UI.mkLf.detail(item({ kind: 'FOUND', mine: true, lf: { assisted: true } })), /hand the item to an organizer/);
  assert.equal(UI.mkLf.detail(item({ kind: 'SALE' })), '', 'nothing for other kinds');
});

t('organizer buttons only from the server\'s modActions; they send op, version and days to market/admin/moderate', () => {
  const x = load({ 'market/admin/moderate': { ok: true, listing: item({}) } });
  assert.ok(x.UI.mkLf.detail(item({ modActions: [] })).indexOf('mk-lf-op') < 0, 'players and owners get none');
  const html = x.UI.mkLf.detail(item({ version: 3, modActions: ['urgent', 'extend', 'resolve', 'remove'] }));
  assert.match(html, /data-op="urgent"/); assert.match(html, /data-op="extend"/); assert.match(html, /Mark recovered/); assert.ok(html.indexOf('data-op="remove"') < 0);
  x.UI.acts['mk-lf-op']({ dataset: { id: 'x', op: 'extend', version: '3' } });
  assert.deepEqual(x.calls.find(([a]) => a === 'market/admin/moderate')[1], { id: 'x', op: 'extend', version: '3', days: 14 });
});

t('resolving asks first; cancelling sends nothing', () => {
  const x = load({}, false);
  x.UI.acts['mk-lf-op']({ dataset: { id: 'x', op: 'resolve', version: '1' } });
  assert.equal(x.calls.filter(([a]) => a === 'market/admin/moderate').length, 0);
});

t('found items: private details are labelled for the viewer; the contact note explains an organizer return', () => {
  const x = load({ 'market/meta': META, 'market/get': { ok: true, listing: item({ id: 'f', kind: 'FOUND', title: 'Key', privateDetails: 'name tag inside', mine: false, lf: { date: '2026-12-13', place: 'Bench', extra: 'blue', assisted: true } }) } });
  x.UI.route = { parts: ['market', 'l', 'f'], query: {} };
  const html = x.UI.views.market();
  assert.match(html, /Only the finder and the organizers see this/); assert.match(html, /returned through an organizer/);
  assert.match(html, /← Lost &amp; Found/);
});

t('wiring: script after marketpost.js, offline shell, CSS', () => {
  const html = read('index.html'), sw = read('service-worker.js'), css = read('css/styles.css');
  assert.ok(html.indexOf('js/marketlf.js') > html.indexOf('js/marketpost.js') && html.indexOf('js/marketlf.js') < html.indexOf('js/app.js'));
  assert.ok(sw.indexOf("'js/marketlf.js'") >= 0);
  assert.match(css, /\.mk-lost-btn/);
});

console.log(n + ' v26cg tests passed');
