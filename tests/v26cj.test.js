'use strict';
// 26cj: Marketplace listing page polish (js/market.js detailPage).
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL  ' + name + '\n', e); process.exitCode = 1; } };

function page(listing) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UI = { esc, views: {}, acts: {}, forms: {}, changes: {}, inputs: {}, route: { parts: ['market', 'l', listing.id], query: {} },
    render() {}, toast() {}, go() {}, pill: (x) => '<span class="pill">' + esc(x) + '</span>', empty: (a) => '<div class="empty">' + esc(a) + '</div>', banner: (x) => '<div class="banner">' + esc(x) + '</div>',
    sectionHead: (x) => '<h2>' + esc(x) + '</h2>', kv: (k, v) => '<div class="kv">' + esc(k) + v + '</div>', timeAgo: () => '2 h ago', safeImg: (u) => (/^(https?:\/\/|data:image\/)/i.test(String(u || '')) ? String(u) : ''), safeLink: (u) => String(u || '') };
  const answers = { 'market/meta': { ok: true, enabled: true, can: { post: true }, categories: [], locations: [], counts: {} }, 'market/get': { ok: true, listing } };
  const S = { mode: 'supabase', session: { userId: 'p1', token: 'tk' }, state: { players: [] }, me: () => ({ id: 'p1' }), isOrganizer: () => false, role: () => 'player',
    market: (a) => ({ then: (f) => f(answers[a] || { ok: true }) }) };
  UI.E = Object.assign({}, E, { accessFor: () => ({ resident: true }) }); UI.S = S;
  const ctx = { window: { PadelUI: UI, addEventListener() {}, scrollTo() {} }, document: { querySelector: () => null, getElementById: () => null }, location: {}, console, Date, Promise, Math, Number, String, Object, Array, encodeURIComponent, decodeURIComponent, isFinite };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(read('js/market.js'), ctx);
  return UI.views.market();
}
const base = { id: 'ml_1', title: 'Christmas mug', description: 'Christmas mug with bag', status: 'PUBLISHED', available: true, playerName: 'Rima Katkhada', postedAt: '2026-12-15T09:00:00Z', images: [{ url: 'https://x.test/a.jpg' }] };

t('version is 26cj-1 or later', () => assert.ok(/^26c[j-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('a found item: date and place as tiles, the same area is not repeated, "Waiting for its owner", "Found by"', () => {
  const h = page(Object.assign({}, base, { kind: 'FOUND', lf: { date: '2026-12-13', place: 'Court 2' }, locationName: 'Court 2' }));
  assert.ok(h.includes('class="mk-factgrid"')); assert.ok(h.includes('Date found') && h.includes('Where it was found'));
  assert.ok(!h.includes('>Area<'), 'no duplicate area'); assert.equal((h.match(/Court 2/g) || []).length, 1);
  assert.ok(h.includes('Waiting for its owner') && !h.includes('Availability')); assert.ok(h.includes('Found by') && h.includes('>RK<'));
  assert.ok(!h.includes('Found item</div>'), 'no repeated kind line'); assert.ok(h.includes('class="card mk-about found"'));
});
t('an area different from the place is kept', () => {
  const h = page(Object.assign({}, base, { kind: 'LOST', lf: { date: '2026-12-13', place: 'Court 2' }, locationName: 'Clubhouse' }));
  assert.ok(h.includes('>Area<') && h.includes('Clubhouse') && h.includes('Still missing') && h.includes('Reported by'));
});
t('a sale: price, Available chip, pick-up, condition and category tiles; a sold one shows its outcome', () => {
  const h = page(Object.assign({}, base, { kind: 'SALE', price: 350, currency: 'AED', conditionLabel: 'Like new', categoryName: 'Rackets', locationName: 'Clubhouse' }));
  assert.ok(/mk-dprice sale">AED 350/.test(h)); assert.ok(h.includes('class="mk-status on sale"') && h.includes('>Available<'));
  for (const x of ['Pick-up location', 'Condition', 'Category']) assert.ok(h.includes(x), x);
  const s = page(Object.assign({}, base, { kind: 'SALE', price: 350, status: 'COMPLETED', available: false, outcomeLabel: 'Sold' }));
  assert.ok(s.includes('class="mk-status done"') && s.includes('>Sold<'));
});
t('the owner of a listing waiting for approval sees no availability chip (the status is in "Your listing")', () => {
  const h = page(Object.assign({}, base, { kind: 'WANTED', mine: true, status: 'PENDING', statusLabel: 'Pending approval', available: false }));
  assert.ok(!h.includes('mk-status')); assert.ok(h.includes('Asked by'));
});
t('a hostile name or title stays text; the picture gets a blurred copy behind it', () => {
  const h = page(Object.assign({}, base, { kind: 'FREE', title: '<img src=x onerror=1>', playerName: '<b>Bad</b> Name' }));
  assert.ok(!/<img src=x/.test(h) && !h.includes('<b>Bad</b>'));
  assert.ok(h.includes('class="mk-blur" src="https://x.test/a.jpg" alt="" aria-hidden="true"'));
});
t('the details card has its own padding (not .card.flat)', () => {
  const css = read('css/styles.css'); assert.ok(/\.card\.mk-facts \{ padding: 16px;/.test(css)); assert.ok(!read('js/market.js').includes('card flat mk-facts'));
});
console.log(n + ' v26cj tests passed');
