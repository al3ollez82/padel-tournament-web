// Marketplace layout and safety check (26ci). Not part of `npm run check`: it needs Playwright and Chromium.
//   node tools/market-ui-check.js [shotsFolder]
// Serves this folder in demo mode with a stubbed marketplace API (no server, no network), then opens every marketplace page
// at phone, tablet and desktop width in the default and light themes and fails when a page
//   - throws a JavaScript error,
//   - is wider than the screen (sideways scrolling),
//   - lets a listing title written as HTML run (a hostile title is in the data on purpose),
//   - shows a phone number on a card.
// With a folder name it also saves a full-page screenshot of each page there.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/js/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.PADEL_CONFIG={supabaseUrl:'',supabaseAnonKey:'',sheetsUrl:''};"); }
  if (p === '/service-worker.js') { res.writeHead(404); return res.end(); }
  const f = path.join(ROOT, p); if (f.indexOf(ROOT) !== 0) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b); });
}).listen(0);
const port = srv.address().port;
const pic = (bg, fg, label) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="${bg}"/><ellipse cx="400" cy="260" rx="150" ry="170" fill="none" stroke="${fg}" stroke-width="22"/><rect x="385" y="420" width="30" height="150" rx="10" fill="${fg}"/><text x="400" y="290" font-family="Arial" font-size="42" font-weight="700" fill="${fg}" text-anchor="middle">${label}</text></svg>`);
const now = Date.now(), ago = (h) => new Date(now - h * 3600e3).toISOString();
const L = [
  { id: 'ml_1', kind: 'SALE', title: 'Bullpadel Vertex 04 racket, used 3 months', price: 650, condition: 'LIKE_NEW', conditionLabel: 'Like new', categoryName: 'Rackets', locationName: 'Clubhouse', featured: true, img: pic('#1c1c1f', '#d4af5f', 'VERTEX') , h: 2},
  { id: 'ml_2', kind: 'FREE', title: 'Box of 12 used padel balls', price: null, locationName: 'Parking', img: pic('#0f2a1b', '#7fe0a2', 'BALLS'), h: 5 },
  { id: 'ml_3', kind: 'WANTED', title: 'Looking for size 43 padel shoes', price: 200, locationName: 'JVT', img: '', h: 9 },
  { id: 'ml_4', kind: 'LOST', title: 'Black Adidas padel bag', lf: { date: '2026-12-12', place: 'Court 2' }, priority: 'URGENT', img: pic('#2a1111', '#ff8a8a', 'BAG'), h: 20 },
  { id: 'ml_5', kind: 'FOUND', title: 'Car key with blue keyring', lf: { date: '2026-12-13', place: 'Clubhouse bench' }, img: '', h: 26 },
  { id: 'ml_6', kind: 'SALE', title: 'Nox AT10 Genius 18K', price: 900, condition: 'GOOD', conditionLabel: 'Good', locationName: 'Court 1', img: pic('#14161c', '#9ec1ff', 'NOX'), h: 30 },
  { id: 'ml_7', kind: 'SALE', title: 'Head overgrips <img src=x onerror="window.__xss=1"> pack of 6', price: 45, condition: 'NEW', conditionLabel: 'Brand new', locationName: 'Clubhouse', img: pic('#1f1a10', '#f1c75b', 'GRIPS'), h: 40 },
  { id: 'ml_8', kind: 'SALE', title: 'Babolat Air Viper', price: 480, condition: 'USED', conditionLabel: 'Used', locationName: 'JVT', img: '', h: 50, status: 'COMPLETED', outcomeLabel: 'Sold' },
].map((x) => Object.assign({ kindLabel: x.kind, currency: 'AED', description: 'Great condition, comes with cover. Pick up at the club any evening this week.', status: 'PUBLISHED', available: x.status !== 'COMPLETED', postedAt: ago(x.h), playerName: 'Sara Ahmed', images: x.img ? [{ id: 'i' + x.id, url: x.img, primary: true }] : [], lf: x.lf ? Object.assign({ extra: '' }, x.lf) : null, priority: x.priority || 'NORMAL', locationText: '' }, x));
const counts = { SALE: 3, FREE: 1, WANTED: 1, LOST: 1, FOUND: 1 };
const meta = { ok: true, enabled: true, kinds: [], conditions: [['NEW', 'Brand new'], ['LIKE_NEW', 'Like new'], ['GOOD', 'Good'], ['USED', 'Used'], ['PARTS', 'For parts / repair']].map(([key, label]) => ({ key, label })),
  categories: [['rackets', 'Rackets'], ['shoes', 'Shoes'], ['bags', 'Bags'], ['balls', 'Balls']].map(([id, name]) => ({ id, name, active: true })), locations: [['clubhouse', 'Clubhouse'], ['parking', 'Parking'], ['jvt', 'JVT']].map(([id, name]) => ({ id, name, active: true })),
  counts, reportReasons: [{ key: 'SPAM', label: 'Spam' }, { key: 'OTHER', label: 'Other concern' }], can: { post: true, moderate: false }, isTest: false, guidelinesAccepted: true, guidelines: 'Sell, give away, find and return padel things within our community.\n- No prohibited, illegal, counterfeit or stolen items.\n- Describe items honestly, with real pictures and a fair price.\nEvery listing is checked by an organizer before it is published.', registeredPhoneUsable: true, assistedReturn: true, limits: { maxImages: 4, expiryDays: 30, lfExpiryDays: 60 } };
const PAGES = [['home', '#/market'], ['filtered', '#/market?s=SALE&q=racket&min=100&max=900&sort=PRICE_ASC'], ['detail', '#/market/l/ml_1'], ['found', '#/market/l/ml_5'],
  ['lostfound', '#/market/lost-found'], ['mine', '#/market/mine'], ['new', '#/market/new?kind=FOUND'], ['edit', '#/market/edit/ml_7'],
  ['dash', '#/coach/market'], ['review', '#/coach/market/l/ml_7'], ['reports', '#/coach/market/reports'], ['settings', '#/coach/market/settings']];
const SIZES = [['phone', 360, 780], ['tablet', 820, 1180], ['desktop', 1366, 900]];
(async () => {
  const b = await chromium.launch(), problems = []; let pages = 0;
  for (const theme of ['default', 'light']) for (const [name, w, h] of SIZES) {
    const pg = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await pg.addInitScript(() => { try { sessionStorage.setItem('padel.splash', '1'); } catch (e) {} });
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`http://localhost:${port}/#/login`); await pg.waitForTimeout(400);
    await pg.evaluate(({ L, meta, counts, theme }) => {
      const UI = window.PadelUI, S = UI.S;
      const me = S.state.players.find((p) => p.role === 'admin') || S.state.players.find((p) => p.role === 'organizer');
      me.email = me.email || 'player@example.com'; S.setSession({ userId: me.id, token: 'demo', name: me.firstName });
      document.documentElement.setAttribute('data-theme', theme); try { me.preferredTheme = theme; } catch (e) {}
      S.marketAvailable = () => true;
      S.market = (a, args) => Promise.resolve(a === 'market/meta' ? meta : a === 'market/list' ? (args.lf === 'RESOLVED' ? { ok: true, total: 1, counts, items: [Object.assign({}, L[4], { id: 'ml_r', title: 'Blue water bottle', status: 'COMPLETED', available: false, outcomeLabel: 'Returned to owner' })] } : { ok: true, total: (args.kind ? L.filter((x) => x.kind === args.kind || (args.kind === 'LF' && /LOST|FOUND/.test(x.kind))) : L).length, counts, items: args.kind ? L.filter((x) => x.kind === args.kind || (args.kind === 'LF' && /LOST|FOUND/.test(x.kind))) : L }) :
        a === 'market/get' && args.id === 'ml_5' ? { ok: true, listing: Object.assign({}, L[4], { mine: false, version: 2, privateDetails: 'Toyota key, name tag "R. Khan" inside the keyring', priority: 'URGENT', expiresAt: new Date(Date.now() + 40 * 864e5).toISOString(), modActions: ['suspend', 'normal', 'extend', 'resolve', 'remove'], lf: { date: '2026-12-13', place: 'Clubhouse bench', extra: 'Blue keyring with a small padel racket charm', assisted: true } }) } :
        a === 'market/get' ? { ok: true, listing: Object.assign({}, L.find((x) => x.id === args.id), { mine: true, version: 3, status: 'CHANGES', statusLabel: 'Changes requested', reason: 'Please add a picture of the grip.', views: 0, contacts: 0, contactMode: 'REGISTERED', contactPhone: '', actions: ['edit', 'resubmit', 'delete'], images: [Object.assign({ state: 'LIVE' }, L[0].images[0]), { id: 'b', url: L[5].images[0].url, state: 'LIVE' }] }) } :
        a === 'market/mine' ? { ok: true, counts: { PENDING: 1, PUBLISHED: 2, CHANGES: 1, SOLD: 1 }, items: [
          Object.assign({}, L[0], { status: 'PUBLISHED', statusLabel: 'Published', tab: 'PUBLISHED', views: 41, contacts: 6, expiresAt: new Date(Date.now() + 20 * 864e5).toISOString(), version: 2, actions: ['edit', 'pause', 'complete', 'delete'] }),
          Object.assign({}, L[1], { status: 'PENDING', statusLabel: 'Pending approval', tab: 'PENDING', version: 1, actions: ['edit', 'delete'] }),
          Object.assign({}, L[3], { status: 'CHANGES', statusLabel: 'Changes requested', tab: 'CHANGES', reason: 'Please add the date you lost it.', version: 1, actions: ['edit', 'resubmit', 'delete'] }),
          Object.assign({}, L[5], { status: 'PUBLISHED', statusLabel: 'Published', tab: 'PUBLISHED', views: 12, contacts: 1, version: 4, revision: { payload: { title: 'x' } }, actions: ['edit', 'pause', 'complete', 'withdrawEdit', 'delete'] }),
          Object.assign({}, L[7], { tab: 'SOLD', views: 30, contacts: 4, actions: ['delete'] })] } :
        a === 'market/duplicates' ? { ok: true, similar: [{ id: 'ml_1', title: 'Bullpadel Vertex 04 racket, used 3 months', kind: 'SALE', mine: false }] } : { ok: true });
      window.__meta = meta;
      const now2 = Date.now(), iso2 = (h) => new Date(now2 - h * 36e5).toISOString();
      const rows = L.map((x, i) => ({ id: x.id, title: x.title, kind: x.kind, playerName: ['Sara Ahmed', 'Omar Ali', 'Lina Haddad'][i % 3], categoryName: x.categoryName || '', submittedAt: iso2(x.h), status: i < 3 ? 'PENDING' : x.status, statusLabel: i < 3 ? 'Pending approval' : 'Published', priority: x.priority || 'NORMAL', openReports: i === 5 ? 2 : 0, editWaiting: i === 6, isTest: false, own: false, version: 1 }));
      const admin = {
        'market/admin/dashboard': { ok: true, stats: { total: 38, pending: 3, published: 27, sale: 14, free: 4, wanted: 3, lost: 3, found: 3, resolved: 6, reported: 1 }, total: rows.length, rows },
        'market/admin/get': { ok: true, listing: Object.assign({}, L[6], { mine: false, version: 4, status: 'PUBLISHED', statusLabel: 'Published', contactMode: 'REGISTERED', views: 21, contacts: 3, submittedAt: iso2(40), approvedAt: iso2(30), expiresAt: new Date(now2 + 20 * 864e5).toISOString(),
          images: [{ id: 'a', url: L[6].images[0].url, primary: true, state: 'LIVE' }, { id: 'b', url: L[0].images[0].url, state: 'PENDING' }],
          revision: { createdAt: iso2(2), payload: { title: 'Head padel overgrips, pack of 12', description: 'Unopened pack of 12, white.', pictures: true } },
          modActions: ['suspend', 'feature', 'extend', 'revisionApprove', 'revisionReject', 'remove'] }),
          history: [{ action: 'EDIT_SUBMITTED', by: 'Sara Ahmed', at: iso2(2) }, { action: 'APPROVE', by: 'Ali Kasem', from: 'PENDING', to: 'PUBLISHED', at: iso2(30) }, { action: 'CREATE', by: 'Sara Ahmed', at: iso2(40) }],
          reports: [{ id: 'r1', reason: 'MISLEADING', reasonLabel: 'Misleading information', details: 'The pack is opened.', status: 'OPEN', by: 'Omar Ali', at: iso2(5) }] },
        'market/admin/reports': { ok: true, status: 'OPEN', groups: [{ listingId: 'ml_6', title: 'Nox AT10 Genius 18K', kind: 'SALE', status: 'PUBLISHED', version: 2, owner: 'Lina Haddad', reports: [{ reasonLabel: 'Suspicious advertisement', details: 'Price looks too low, asked for a deposit.', by: 'Omar Ali', at: iso2(3) }, { reasonLabel: 'Spam', by: 'Maya K', at: iso2(1) }] }] },
        'market/admin/categories': { ok: true, items: [['rackets', 'Rackets'], ['shoes', 'Shoes'], ['bags', 'Bags'], ['balls', 'Balls'], ['clothing', 'Clothing']].map(([id, name], i) => ({ id, name, active: i !== 4, sort: i })) },
        'market/admin/locations': { ok: true, items: [['clubhouse', 'Clubhouse'], ['parking', 'Parking'], ['court_1', 'Court 1']].map(([id, name], i) => ({ id, name, active: true, sort: i })) },
        'market/admin/access': { ok: true, moderators: [{ id: 'o1', name: 'Ali Kasem', role: 'admin', canModerate: true }, { id: 'o2', name: 'Nadia R', role: 'organizer', canModerate: true }, { id: 'o3', name: 'Tom B', role: 'organizer', canModerate: false }], cannotPost: [{ id: 'p9', name: 'Spam Account' }] },
        'market/admin/settings': { ok: true, settings: { enabled: true, expiryDays: 30, lfExpiryDays: 60, warnDays: 3, perDay: 5, maxOpen: 15, reportsPerDay: 10, contactsPerHour: 30, maxFeatured: 6, assistedPhone: '+971501234567', guidelines: meta.guidelines, guidelinesVersion: 1 } },
        'market/health': { ok: true, checks: [{ name: 'table market_listings', ok: true }, { name: 'picture links (storage.signedUrls)', ok: true }, { name: 'WhatsApp messages', ok: false, detail: 'WhatsApp is not set up: in-app alerts only.' }] } };
      const base = S.market;
      S.market = (a, args) => admin[a] ? Promise.resolve(admin[a]) : base(a, args);

    }, { L, meta, counts, theme });
    for (const [tag, hash] of PAGES) {
      errs.length = 0;
      await pg.evaluate((x) => { location.hash = x; }, hash); await pg.waitForTimeout(350);
      await pg.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      const r = await pg.evaluate(() => ({ wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, xss: !!window.__xss || !!document.querySelector('img[src="x"]'),
        phone: Array.prototype.some.call(document.querySelectorAll('.mk-card'), (c) => /\+?971\s?5\d|\b05\d{8}\b/.test(c.textContent)), text: (document.querySelector('main') || document.body).textContent.length }));
      const where = `${theme} ${name} ${tag} (${hash})`; pages++;
      if (errs.length) problems.push(where + ': JavaScript error ' + errs.join(' | '));
      if (r.wide > 1) problems.push(where + `: ${r.wide}px wider than the screen`);
      if (r.xss) problems.push(where + ': a title written as HTML ran');
      if (r.phone) problems.push(where + ': a phone number is on a card');
      if (r.text < 40) problems.push(where + ': the page looks empty');
      if (OUT) await pg.screenshot({ path: path.join(OUT, `${theme}-${name}-${tag}.png`), fullPage: true });
    }
    await pg.close();
  }
  await b.close(); srv.close();
  if (problems.length) { console.log(problems.join('\n')); console.log(`${problems.length} problem(s) on ${pages} pages`); process.exit(1); }
  console.log(`${pages} marketplace pages checked: no errors, no sideways scrolling, no HTML from titles, no phone numbers on cards`);
})();
