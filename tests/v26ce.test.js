'use strict';
// 26ce: Padel Community Marketplace, phase 3 (the pages). js/market.js runs here against a small stand-in for the app (no browser):
// filters from the address, the addresses they make, the cards (escaping, no phone numbers), who sees the menu entry and the wiring.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL  ' + name + '\n', e); process.exitCode = 1; } };

/** Loads js/market.js with a stand-in PadelUI. who: 'resident' | 'nonjvt' | 'org'; mode: 'supabase' | 'demo'. */
function load(who, mode) {
  const calls = [];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = { E, esc, views: {}, acts: {}, forms: {}, changes: {}, inputs: {}, route: { parts: ['market'], query: {} },
    render() {}, toast() {}, go() {}, pill: (x) => '<span class="pill">' + esc(x) + '</span>', empty: (a, b) => '<div class="empty">' + esc(a) + ' ' + esc(b) + '</div>',
    sectionHead: (x, r) => '<h2>' + esc(x) + '</h2>' + (r || ''), kv: (k, v) => '<div>' + esc(k) + v + '</div>', banner: (x) => '<div class="banner">' + esc(x) + '</div>',
    timeAgo: () => '2 h ago', safeImg: (u) => (/^(https?:\/\/|data:image\/)/i.test(String(u || '')) ? String(u) : ''), safeLink: (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '') };
  const S = { mode, session: { userId: 'u1', token: 'tk' }, state: {}, me: () => ({ id: 'u1' }), isOrganizer: () => who === 'org',
    market: (a, args) => { calls.push([a, args]); return new Promise(() => {}); } };
  const E2 = Object.assign({}, E, { accessFor: () => ({ resident: who !== 'nonjvt' }) });
  UI.E = E2; UI.S = S;
  const win = { PadelUI: UI, addEventListener() {} };
  vm.runInNewContext(read('js/market.js'), { window: win, document: { querySelector: () => null }, location: {}, console, Date, Promise, Number, String, Object, Array, encodeURIComponent, decodeURIComponent, isFinite });
  return { UI, S, calls };
}

t('version is 26ce-1 or later', () => assert.ok(/^26c[e-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

t('filters from the address: unknown values dropped, Lost & Found sub-filter only in its section', () => {
  const { UI } = load('resident', 'supabase');
  const f = UI.marketFilters({ s: 'sale', q: '  vertex  ', cond: 'NEW,good,<x>', min: '10', max: 'abc', av: 'all', lf: 'LOST', days: '9', sort: 'price_asc' });
  assert.equal(f.s, 'SALE'); assert.equal(f.q, 'vertex'); assert.deepEqual(f.cond, ['NEW', 'GOOD']); assert.equal(f.min, '10'); assert.equal(f.max, '');
  assert.equal(f.av, 'ALL'); assert.equal(f.lf, '', 'lf only in Lost & Found'); assert.equal(f.days, ''); assert.equal(f.sort, 'PRICE_ASC');
  assert.equal(UI.marketFilters({ s: 'LF', lf: 'resolved' }).lf, 'RESOLVED');
  assert.equal(UI.marketFilters({ s: 'nonsense' }).s, 'ALL');
});

t('filters go back into the address (shareable), empty ones left out; changing section drops the Lost & Found sub-filter', () => {
  const { UI } = load('resident', 'supabase');
  const f = UI.marketFilters({ s: 'LF', lf: 'FOUND', q: 'key & ring' });
  assert.equal(UI.marketHref(f), '#/market?s=LF&q=key%20%26%20ring&lf=FOUND');
  assert.equal(UI.marketHref(f, { s: 'SALE' }), '#/market?s=SALE&q=key%20%26%20ring');
  assert.equal(UI.marketHref(UI.marketFilters({})), '#/market');
  assert.equal(UI.marketHref(UI.marketFilters({ cond: 'NEW,USED', min: '5' })), '#/market?cond=NEW%2CUSED&min=5');
});

t('the page asks the server with the filters (sub-filters mapped to the market/list fields)', () => {
  const { UI, calls } = load('resident', 'supabase');
  UI.route = { parts: ['market'], query: { s: 'SALE', cat: 'rackets', cond: 'NEW', min: '100', sort: 'PRICE_DESC', q: 'nox' } };
  const html = UI.views.market();
  assert.match(html, /Padel Community Marketplace/);
  assert.ok(calls.some(([a]) => a === 'market/meta'));
  const list = calls.find(([a]) => a === 'market/list');
  assert.deepEqual(list[1], { limit: 24, kind: 'SALE', q: 'nox', category: 'rackets', condition: 'NEW', min: 100, sort: 'PRICE_DESC', offset: 0 });
});

t('cards: kind badge and price line per kind, text escaped, no phone number, link to the details page', () => {
  const { UI } = load('resident', 'supabase');
  const base = { id: 'ml_1', title: '<img src=x onerror=alert(1)>', currency: 'AED', images: [{ url: 'javascript:alert(1)' }], status: 'PUBLISHED', postedAt: '2026-12-14T08:00:00Z', locationName: 'Clubhouse' };
  const sale = UI.marketCard(Object.assign({}, base, { kind: 'SALE', price: 650, conditionLabel: 'Like new' }));
  assert.ok(sale.indexOf('<img src=x') < 0 && sale.indexOf('&lt;img src=x') >= 0, 'title escaped');
  assert.ok(sale.indexOf('javascript:') < 0, 'unsafe picture address dropped');
  assert.match(sale, /mk-badge sale">For Sale/); assert.match(sale, /AED 650/); assert.match(sale, /href="#\/market\/l\/ml_1"/);
  assert.match(UI.marketCard(Object.assign({}, base, { kind: 'FREE' })), /mk-price free">FREE/);
  assert.equal(UI.marketPriceLine({ kind: 'WANTED', price: null }), 'Looking for');
  assert.match(UI.marketPriceLine({ kind: 'WANTED', price: 200, currency: 'AED' }), /^Budget AED 200$/);
  assert.match(UI.marketPriceLine({ kind: 'LOST', lf: { date: '2026-12-12' } }), /^Lost .*12/);
  const done = UI.marketCard(Object.assign({}, base, { kind: 'SALE', price: 1, status: 'COMPLETED', outcomeLabel: 'Sold' }));
  assert.match(done, /mk-done">Sold/);
  assert.ok(!/phone|wa\.me|\+971/i.test(sale), 'cards never carry a phone number');
});

t('who sees it: JVT residents and organizers on the server; non-JVT players and demo mode do not', () => {
  assert.equal(load('resident', 'supabase').UI.marketAllowed(), true);
  assert.equal(load('org', 'supabase').UI.marketAllowed(), true);
  assert.equal(load('nonjvt', 'supabase').UI.marketAllowed(), false);
  assert.equal(load('resident', 'demo').UI.marketAllowed(), false);
  const nj = load('nonjvt', 'supabase'); assert.match(nj.UI.views.market(), /for JVT community members/); assert.equal(nj.calls.length, 0, 'no server call');
  assert.equal(nj.UI.marketHomeTile(), '');
  assert.ok(E.NONJVT_ROUTES ? E.NONJVT_ROUTES.indexOf('market') < 0 : true, 'not a non-JVT route');
});

t('WhatsApp: the number comes only from market/contact, and only a wa.me link is opened', () => {
  const js = read('js/market.js');
  assert.match(js, /call\('market\/contact', \{ id: id \}\)/);
  assert.match(js, /\/\^https:\\\/\\\/wa\\\.me\\\/\/\.test\(url\)/);
  assert.match(js, /CONTACT VIA WHATSAPP/);
  assert.ok(!/contactPhone/.test(js), 'the page never shows the listing phone');
});

t('wiring: script tag, offline shell, store, menu, Home tile, organizer route, CSS kind colours', () => {
  const html = read('index.html'), sw = read('service-worker.js'), store = read('js/store.js'), menu = read('js/menu.js'), app = read('js/app.js'), player = read('js/player.js');
  assert.ok(html.indexOf('js/market.js') > html.indexOf('js/events.js') && html.indexOf('js/market.js') < html.indexOf('js/app.js'));
  assert.ok(sw.indexOf("'js/market.js'") >= 0);
  assert.match(store, /store\.market = function \(action, args\)/);
  assert.match(menu, /\['#\/market', 'Marketplace', 'bag'/);
  assert.match(player, /UI\.marketHomeTile/);
  assert.match(app, /'myevents', 'market'(, 'privacy')?\]\.indexOf\(name\)/);
  const css = read('css/themes.css');
  ['--mk-sale', '--mk-free', '--mk-wanted', '--mk-lost', '--mk-found'].forEach((v) => assert.ok(css.indexOf(v + ':') >= 0, v));
  assert.ok(!/tabItems[\s\S]{0,1500}#\/market/.test(menu.slice(menu.indexOf('function tabItems'), menu.indexOf('function tabLink'))), 'not in the bottom bar');
});

console.log(n + ' v26ce tests passed');
