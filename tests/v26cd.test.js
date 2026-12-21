'use strict';
// 26cd: Padel Community Marketplace, phase 2 (backend). The pure rules in supabase/functions/api/market/rules.js, the WhatsApp
// template, and the engine's link for MARKET alerts. The routes and SQL are tested in supabase/tests (api.test.mjs, run.mjs).
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0; const tests = [];
const t = (name, fn) => tests.push([name, fn]);

(async () => {
  const R = await import(path.join(root, 'supabase/functions/api/market/rules.js'));
  const T = await import(path.join(root, 'supabase/functions/api/notifications/templates.js'));
  const ctx = { categories: new Set(['rackets', 'bags']), locations: new Set(['clubhouse']), today: '2026-12-14', assistedPhone: '' };

  t('version is 26cd-1 or later', () => assert.ok(/^26c[d-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

  t('WhatsApp numbers: international digits, the same as the engine for usable numbers; unusable ones refused', () => {
    for (const [inp, out] of [['+971 50 118 2244', '971501182244'], ['00971501182244', '971501182244'], ['050 118 2244', '971501182244'], ['(050) 118-2244', '971501182244'],
      ['+44 7700 900123', '447700900123'], ['+1 (415) 555-0100', '14155550100']]) {
      assert.equal(R.phoneDigits(inp), out, inp);
      assert.equal(E.whatsappDigits(inp), out, 'engine agrees: ' + inp);
    }
    for (const bad of ['', '12', '1234567', 'call me', '+971 50 abc', '0000', '1234567890123456', null]) assert.equal(R.phoneDigits(bad), '', String(bad));
  });

  t('the prepared message per kind, encoded so quotes, & and Arabic survive the wa.me link', () => {
    assert.equal(R.contactMessage('SALE', 'Wilson Bela Pro V2'), "Hi! I saw your advertisement 'Wilson Bela Pro V2' on our Padel Community Marketplace. Is it still available?");
    assert.match(R.contactMessage('FREE', 'Bag'), /free item 'Bag'.*would love to have it/);
    assert.match(R.contactMessage('WANTED', 'Metalbone'), /your request 'Metalbone'.*something that could help/);
    assert.match(R.contactMessage('LOST', 'Racket'), /lost item announcement 'Racket'. I may have some information/);
    assert.match(R.contactMessage('FOUND', 'Bag'), /found item announcement 'Bag'. I believe this might be mine/);
    const title = 'Rackets & Bags "50%" مضرب #1?';
    const url = R.waLink('971501182244', R.contactMessage('SALE', title));
    assert.ok(url.startsWith('https://wa.me/971501182244?text='));
    assert.equal(decodeURIComponent(url.split('?text=')[1]), R.contactMessage('SALE', title));
    assert.ok(!/[ &"#?]/.test(url.split('?text=')[1]), 'nothing breaks the address');
    assert.equal(R.contactMessage('SALE', 'a‮b\n c'), "Hi! I saw your advertisement 'ab c' on our Padel Community Marketplace. Is it still available?");
  });

  t('the form per kind: required fields, FREE price 0, optional WANTED budget, no price or condition for Lost & Found', () => {
    const v = (x) => R.validate(x, ctx);
    assert.deepEqual(v({ kind: 'SALE' }).errors.map((e) => e.field).sort(), ['categoryId', 'description', 'price', 'title']);
    assert.equal(v({ kind: 'X' }).errors[0].field, 'kind');
    const s = v({ kind: 'sale', title: '  Wilson   Bela ', description: 'Great\r\n\r\n\r\n\r\nracket', categoryId: 'rackets', price: '1,250.50', condition: 'like_new' });
    assert.deepEqual(s.errors, []); assert.equal(s.fields.title, 'Wilson Bela'); assert.equal(s.fields.description, 'Great\n\nracket'); assert.equal(s.fields.price, 1250.5); assert.equal(s.fields.condition, 'LIKE_NEW');
    assert.match(v({ kind: 'SALE', title: 'abc', description: 'x', categoryId: 'rackets', price: 1.234 }).errors[0].message, /two decimals/);
    assert.match(v({ kind: 'SALE', title: 'abc', description: 'x', categoryId: 'rackets', price: -1 }).errors[0].message, /between 0/);
    assert.equal(v({ kind: 'FREE', title: 'Bag', description: 'x', price: 99 }).fields.price, 0);
    assert.equal(v({ kind: 'WANTED', title: 'Shoes', description: 'x' }).fields.price, null);
    assert.equal(v({ kind: 'WANTED', title: 'Shoes', description: 'x', price: '200' }).fields.price, 200);
    const lost = v({ kind: 'LOST', title: 'Lost racket', description: 'x', price: 5, condition: 'NEW', eventDate: '2026-12-13', place: 'Court 2', privateDetails: 'no' });
    assert.deepEqual(lost.errors, []); assert.equal(lost.fields.price, null); assert.equal(lost.fields.condition, ''); assert.equal(lost.lf.place, 'Court 2'); assert.equal(lost.privateDetails, null, 'private details only for FOUND');
    assert.match(v({ kind: 'LOST', title: 'Lost racket', description: 'x', eventDate: '2026-12-15' }).errors[0].message, /future/);
    assert.match(v({ kind: 'LOST', title: 'Lost racket', description: 'x', eventDate: '2025-12-13' }).errors[0].message, /last year/);
    assert.match(v({ kind: 'LOST', title: 'Lost racket', description: 'x', eventDate: '2026-02-30' }).errors[0].message, /YYYY-MM-DD/);
    assert.deepEqual(v({ kind: 'FOUND', title: 'Found bag' }).errors, [], 'a found item needs only a title');
    assert.match(v({ kind: 'FOUND', title: 'Found bag', assisted: true }).errors[0].message, /not available yet/);
    const fo = R.validate({ kind: 'FOUND', title: 'Found bag', assisted: true, privateDetails: 'keys' }, Object.assign({}, ctx, { assistedPhone: '+97145550000' }));
    assert.equal(fo.fields.contact_mode, 'ORGANIZER'); assert.equal(fo.privateDetails, 'keys'); assert.equal(fo.lf.assisted, true);
    assert.equal(v({ kind: 'SALE', title: 'abc', description: 'x', categoryId: 'rackets', price: 1, contactMode: 'ORGANIZER' }).fields.contact_mode, 'REGISTERED', 'only a found item goes through an organizer');
    const other = v({ kind: 'SALE', title: 'abc', description: 'x', categoryId: 'rackets', price: 1, contactMode: 'OTHER', contactPhone: '050 111 2233' });
    assert.equal(other.fields.contact_phone, '+971501112233');
    assert.match(v({ kind: 'SALE', title: 'x'.repeat(81), description: 'x', categoryId: 'rackets', price: 1 }).errors[0].message, /80/);
    assert.match(v({ kind: 'SALE', title: 'abc', description: 'x', categoryId: 'rackets', price: 1, locationId: 'mars' }).errors[0].message, /location/);
  });

  t('edits of a live listing: price, location and contact at once; what players read waits for approval', () => {
    const cur = { title: 'A', description: 'B', category_id: 'rackets', condition: 'GOOD', price: 100, location_id: null, location_text: '', contact_mode: 'REGISTERED', contact_phone: '' };
    const sp = R.splitEdit(cur, Object.assign({}, cur, { title: 'A2', price: 90, location_text: 'Court 1', condition: 'GOOD' }));
    assert.deepEqual(sp.now, { price: 90, location_text: 'Court 1' }); assert.deepEqual(sp.review, { title: 'A2' });
    assert.deepEqual(R.splitEdit(cur, Object.assign({}, cur, { location_id: '' })), { now: {}, review: {} }, 'null and empty are the same');
  });

  t('status: expiry is applied when shown; owners and moderators get the right actions', () => {
    const now = new Date('2026-12-14T10:00:00Z');
    const l = { kind: 'SALE', status: 'PUBLISHED', expires_at: '2026-12-14T09:59:00Z', priority: 'NORMAL' };
    assert.equal(R.effectiveStatus(l, now), 'EXPIRED');
    assert.equal(R.effectiveStatus(Object.assign({}, l, { expires_at: '2026-12-15T00:00:00Z' }), now), 'PUBLISHED');
    assert.deepEqual(R.ownerActions(l, now, false), ['edit', 'complete', 'renew', 'delete']);
    assert.deepEqual(R.ownerActions({ kind: 'SALE', status: 'REJECTED' }, now, false), ['edit', 'resubmit', 'delete']);
    assert.deepEqual(R.ownerActions({ kind: 'SALE', status: 'SUSPENDED' }, now, false), ['delete']);
    assert.ok(R.ownerActions({ kind: 'SALE', status: 'PUBLISHED', expires_at: '2027-01-01' }, now, true).includes('withdrawEdit'));
    assert.deepEqual(R.modActions({ kind: 'LOST', status: 'PENDING', priority: 'NORMAL' }, now, false), ['approve', 'reject', 'changes', 'urgent', 'remove']);
    assert.ok(R.modActions({ kind: 'FOUND', status: 'PUBLISHED', expires_at: '2027-01-01', priority: 'URGENT' }, now, false).includes('resolve'));
    assert.equal(R.mineTab({ kind: 'SALE', status: 'COMPLETED', outcome: 'SOLD' }, now), 'SOLD');
    assert.equal(R.mineTab({ kind: 'LOST', status: 'COMPLETED', outcome: 'RECOVERED' }, now), 'LF_RESOLVED');
    assert.equal(R.expiryFrom('LOST', { expiry_days: 30, lf_expiry_days: 60 }, now).toISOString(), '2027-02-12T10:00:00.000Z');
  });

  t('duplicates: alike titles score high, different ones low', () => {
    assert.ok(R.similarity('Wilson Bela Pro V2', 'wilson bela pro v2 2025') >= R.DUPLICATE_AT);
    assert.ok(R.similarity('Wilson Bela Pro V2', 'Adidas padel bag') < 0.3);
    assert.equal(R.similarity('', 'x'), 0);
  });

  t('pictures: the type comes from the bytes; sizes are read', () => {
    const png = Buffer.alloc(40); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(png); png.writeUInt32BE(640, 16); png.writeUInt32BE(480, 20);
    assert.deepEqual(R.sniffImage(png), { mime: 'image/png', width: 640, height: 480 });
    const jpg = Buffer.alloc(40); Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc2, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80]).copy(jpg);
    assert.deepEqual(R.sniffImage(jpg), { mime: 'image/jpeg', width: 640, height: 480 });
    const webp = Buffer.alloc(40); Buffer.from('RIFF....WEBPVP8X', 'latin1').copy(webp); webp.writeUIntLE(1599, 24, 3); webp.writeUIntLE(899, 27, 3);
    assert.deepEqual(R.sniffImage(webp), { mime: 'image/webp', width: 1600, height: 900 });
    assert.equal(R.sniffImage(Buffer.from('GIF89a' + 'x'.repeat(20))).mime, '');
    assert.equal(R.sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).mime, '');
  });

  t('WhatsApp template market_update: approved, rejected with reason, changes, expiring', () => {
    assert.ok(T.EVENTS.includes('market_update') && T.EVENT_LABEL.market_update);
    const c = { name: 'Sam', brand: 'JVT Padel Community' };
    assert.match(T.render('market_update', { kind: 'approved', title: 'Bag' }, c), /^✅ Hi Sam, your listing \*Bag\* is approved/);
    assert.match(T.render('market_update', { kind: 'rejected', title: 'Bag', reason: 'No picture' }, c), /not approved\.\nReason: No picture/);
    assert.match(T.render('market_update', { kind: 'changes', title: 'Bag', reason: 'Add a price' }, c), /asked for changes.*\nAdd a price/s);
    assert.match(T.render('market_update', { kind: 'expiring', title: 'Bag', dateLabel: 'Friday, 18 December 2026' }, c), /expires on Friday, 18 December 2026/);
  });

  t('MARKET alerts open the listing (players) or the management page (organizers); reports open the reports queue', () => {
    const s = E.emptyState();
    assert.deepEqual(E.alertLink(s, { id: 'mka_ml_0a1b2c_x1', kind: 'MARKET', title: 'Listing approved' }, 'p1', false), { href: '#/market/l/ml_0a1b2c', label: 'Open listing', state: 'ok' });
    assert.equal(E.alertLink(s, { id: 'mka_ml_0a1b2c_x1', kind: 'MARKET', title: 'Marketplace: new listing to approve' }, '', true).href, '#/coach/market/l/ml_0a1b2c');
    assert.equal(E.alertLink(s, { id: 'mka_ml_0a1b2c_x1', kind: 'MARKET', title: 'Marketplace: listing reported' }, '', true).href, '#/coach/market/reports');
    assert.equal(E.alertLink(s, { id: 'odd', kind: 'MARKET', title: 'x' }, 'p1', false).href, '#/market/mine');
  });

  t('wiring: core.js routes market/ to the marketplace; the migration is in both SQL test lists; the edge storage signs links', () => {
    const core = read('supabase/functions/api/core.js');
    assert.ok(/a\.indexOf\('market\/'\) === 0\) return await market\.handle\(req\)/.test(core));
    assert.ok(/marketplace = await market\.tick\(\)/.test(core), 'the WhatsApp schedule also runs the marketplace check');
    assert.ok(read('supabase/tests/run.mjs').includes("'55_marketplace.sql'") && read('supabase/tests/api.test.mjs').includes("'55_marketplace.sql'"));
    assert.ok(/createSignedUrls/.test(read('supabase/functions/api/index.ts')));
    const sqlText = read('supabase/55_marketplace.sql');
    assert.ok(/'marketplace', 'marketplace', false/.test(sqlText), 'private bucket');
    assert.ok(!/grant (select|insert|update|delete|all)[^;]*market_/i.test(sqlText), 'no grants to players');
  });

  for (const [name, fn] of tests) { try { await fn(); n++; } catch (e) { console.error('FAIL ' + name + '\n' + (e.stack || e.message)); process.exitCode = 1; } }
  console.log(n + ' passed');
})();
