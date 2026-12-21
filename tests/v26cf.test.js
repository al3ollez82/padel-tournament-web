'use strict';
// 26cf: Padel Community Marketplace, phase 4: posting, editing and My Marketplace (js/marketpost.js on top of js/market.js).
// Both files run here against a small stand-in for the app (no browser). The server routes are tested in supabase/tests.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL  ' + name + '\n', e); process.exitCode = 1; } };

function load(answers) {
  const calls = [];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = { esc, views: {}, acts: {}, forms: {}, changes: {}, inputs: {}, route: { parts: ['market'], query: {} },
    render() {}, toast() {}, go() {}, pill: (x) => '<span class="pill">' + esc(x) + '</span>', empty: (a, b, c) => '<div class="empty">' + esc(a) + ' ' + esc(b) + (c || '') + '</div>',
    sectionHead: (x) => '<h2>' + esc(x) + '</h2>', kv: (k, v) => '<div>' + esc(k) + v + '</div>', banner: (x) => '<div class="banner">' + esc(x) + '</div>',
    timeAgo: () => '2 h ago', safeImg: (u) => (/^(https?:\/\/|data:image\/)/i.test(String(u || '')) ? String(u) : ''), safeLink: (u) => String(u || '') };
  const S = { mode: 'supabase', session: { userId: 'u1', token: 'tk' }, state: {}, me: () => ({ id: 'u1' }), isOrganizer: () => false,
    market: (a, args) => { calls.push([a, args]); const r = answers && answers[a]; return r ? { then: (f) => f(typeof r === 'function' ? r(args) : r) } : new Promise(() => {}); } };
  UI.E = Object.assign({}, E, { accessFor: () => ({ resident: true }) }); UI.S = S;
  const ctx = { window: { PadelUI: UI, addEventListener() {}, scrollTo() {}, confirm: () => true }, document: { querySelector: () => null }, location: {}, console, Date, Promise, Math, Number, String, Object, Array, encodeURIComponent, decodeURIComponent, isFinite };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(read('js/market.js'), ctx); vm.runInContext(read('js/marketpost.js'), ctx);
  return { UI, calls };
}
const META = { ok: true, enabled: true, can: { post: true }, guidelinesAccepted: true, guidelines: 'Intro\n- Rule one\n- Rule two', categories: [{ id: 'rackets', name: 'Rackets', active: true }], locations: [], conditions: [{ key: 'NEW', label: 'Brand new' }], registeredPhoneUsable: true, assistedReturn: true, limits: { maxImages: 4 }, counts: {} };

t('version is 26cf-1 or later', () => assert.ok(/^26c[f-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

t('each kind shows its own fields', () => {
  const { UI } = load();
  const f = UI.marketFieldsFor;
  assert.ok(f('SALE').categoryRequired && f('SALE').priceRequired && f('SALE').condition && !f('SALE').lf);
  assert.ok(!f('FREE').price && f('FREE').category);
  assert.ok(f('WANTED').price && !f('WANTED').priceRequired);
  assert.ok(f('LOST').lf && !f('LOST').privateDetails && !f('LOST').category && !f('LOST').condition);
  assert.ok(f('FOUND').lf && f('FOUND').privateDetails && f('FOUND').assisted && !f('FOUND').descriptionRequired);
});

t('what the server gets: only the kind\'s fields; another number only when chosen; assisted return uses no number', () => {
  const { UI } = load();
  const v = { title: 'Bag', description: 'Black', categoryId: 'bags', condition: 'NEW', price: '50', eventDate: '2026-12-12', place: 'Court 2', extra: 'sticker', privateDetails: 'wallet inside', contactMode: 'OTHER', contactPhone: '+971501234567', locationId: '', locationText: '' };
  const lost = UI.marketPayload('LOST', v);
  assert.equal(lost.categoryId, undefined); assert.equal(lost.price, undefined); assert.equal(lost.privateDetails, undefined);
  assert.equal(lost.eventDate, '2026-12-12'); assert.equal(lost.contactPhone, '+971501234567');
  const found = UI.marketPayload('FOUND', Object.assign({}, v, { assisted: true }));
  assert.equal(found.privateDetails, 'wallet inside'); assert.equal(found.assisted, true); assert.equal(found.contactPhone, '', 'no own number when an organizer returns it');
  const sale = UI.marketPayload('SALE', Object.assign({}, v, { contactMode: 'REGISTERED' }));
  assert.equal(sale.price, '50'); assert.equal(sale.categoryId, 'bags'); assert.equal(sale.contactPhone, ''); assert.equal(sale.eventDate, undefined);
});

t('editing starts from the waiting edit, not the live text', () => {
  const { UI } = load();
  const v = UI.marketValuesOf({ title: 'Live title', description: 'Live', categoryId: 'rackets', condition: 'GOOD', price: 100, contactMode: 'ORGANIZER', lf: { date: '2026-12-01', place: 'A', extra: '', assisted: true },
    revision: { payload: { title: 'New title', event_date: '2026-12-02', category_id: null } } });
  assert.equal(v.title, 'New title'); assert.equal(v.description, 'Live'); assert.equal(v.eventDate, '2026-12-02'); assert.equal(v.categoryId, '');
  assert.equal(v.contactMode, 'REGISTERED'); assert.equal(v.assisted, true);
});

t('picture size: data URL bytes', () => {
  const { UI } = load();
  assert.equal(UI.marketBytesOf('data:image/jpeg;base64,' + 'A'.repeat(400)), 300);
});

t('Post an ad: guidelines first, then the kind, then the form for that kind; no posting without permission', () => {
  let x = load({ 'market/meta': Object.assign({}, META, { guidelinesAccepted: false }) });
  x.UI.route = { parts: ['market', 'new'], query: {} };
  let html = x.UI.views.market();
  assert.match(html, /Community guidelines/); assert.match(html, /<li>Rule one<\/li>/); assert.match(html, /data-form="mkGuidelines"/);
  x = load({ 'market/meta': META }); x.UI.route = { parts: ['market', 'new'], query: {} };
  html = x.UI.views.market();
  ['SALE', 'FREE', 'WANTED', 'LOST', 'FOUND'].forEach((k) => assert.ok(html.indexOf('/new?kind=' + k) >= 0, k));
  x.UI.route = { parts: ['market', 'new'], query: { kind: 'FOUND' } };
  html = x.UI.views.market();
  assert.match(html, /What did you find\?/); assert.match(html, /name="privateDetails"/); assert.match(html, /name="assisted"/); assert.ok(html.indexOf('name="price"') < 0);
  assert.match(html, /data-change="mk-new-pics"/); assert.match(html, /Submit for approval/);
  x = load({ 'market/meta': Object.assign({}, META, { can: { post: false } }) }); x.UI.route = { parts: ['market', 'new'], query: { kind: 'SALE' } };
  assert.match(x.UI.views.market(), /You cannot post right now/);
});

t('sending an ad: fields, pictures and the once-only key go to market/create', () => {
  const x = load({ 'market/meta': META, 'market/create': { ok: true, listing: { id: 'ml_9', title: 'X' }, similar: [] } });
  x.UI.route = { parts: ['market', 'new'], query: { kind: 'SALE' } };
  x.UI.views.market();
  const formEl = { elements: { title: { value: 'Nox AT10' }, categoryId: { value: 'rackets' }, price: { value: '900' }, description: { value: 'Good' } }, querySelector: (q) => (q === 'input[name=contactMode]:checked' ? { value: 'REGISTERED' } : null) };
  x.UI.forms.mkCreate(formEl, {});
  const c = x.calls.find(([a]) => a === 'market/create');
  assert.ok(c, 'create called'); assert.equal(c[1].fields.kind, 'SALE'); assert.equal(c[1].fields.title, 'Nox AT10'); assert.equal(c[1].fields.price, '900');
  assert.ok(Array.isArray(c[1].images)); assert.ok(/^k/.test(c[1].key), 'idempotency key');
});

t('My Marketplace: tabs with counts, the owner\'s actions, and the right "done" label per kind', () => {
  const items = [
    { id: 'a', kind: 'SALE', title: 'Racket', status: 'PUBLISHED', statusLabel: 'Published', tab: 'PUBLISHED', version: 2, price: 5, currency: 'AED', images: [], actions: ['edit', 'pause', 'complete', 'delete'] },
    { id: 'b', kind: 'LOST', title: 'Bag', status: 'CHANGES', statusLabel: 'Changes requested', reason: 'Add a <b>date</b>', tab: 'CHANGES', version: 1, images: [], actions: ['edit', 'resubmit', 'delete'] }];
  const x = load({ 'market/meta': META, 'market/mine': { ok: true, items, counts: { PUBLISHED: 1, CHANGES: 1 } } });
  x.UI.route = { parts: ['market', 'mine'], query: {} };
  let html = x.UI.views.market();
  assert.match(html, /My Marketplace/); assert.match(html, /Changes requested <span class="mk-tab-n">1<\/span>/); assert.ok(html.indexOf('>Sold <') < 0, 'empty tabs hidden');
  assert.match(html, /Mark as sold/); assert.match(html, /data-op="pause"/); assert.match(html, /data-op="resubmit"/); assert.match(html, /href="#\/market\/edit\/a"/);
  assert.match(html, /Add a &lt;b&gt;date&lt;\/b&gt;/, 'organizer note escaped');
  x.UI.route = { parts: ['market', 'mine'], query: { tab: 'CHANGES' } };
  html = x.UI.views.market();
  assert.ok(html.indexOf('Racket') < 0 && html.indexOf('Bag') >= 0);
  assert.equal(x.UI.marketDoneLabel.FOUND, 'Mark as returned'); assert.equal(x.UI.marketDoneLabel.LOST, 'Mark as recovered'); assert.equal(x.UI.marketDoneLabel.FREE, 'Mark as given away');
});

t('an owner action goes to market/status with op and version (never "action")', () => {
  const x = load({ 'market/status': { ok: true, listing: { id: 'a' } } });
  x.UI.acts['mk-op']({ dataset: { id: 'a', op: 'pause', version: '2' } });
  const c = x.calls.find(([a]) => a === 'market/status');
  assert.deepEqual(c[1], { id: 'a', op: 'pause', version: '2' });
});

t('wiring: script after market.js, offline shell, CSS', () => {
  const html = read('index.html'), sw = read('service-worker.js'), css = read('css/styles.css');
  assert.ok(html.indexOf('js/marketpost.js') > html.indexOf('js/market.js') && html.indexOf('js/marketpost.js') < html.indexOf('js/app.js'));
  assert.ok(sw.indexOf("'js/marketpost.js'") >= 0);
  assert.match(css, /\.mk-pic-add/); assert.match(css, /\.mk-mine /);
});

console.log(n + ' v26cf tests passed');
