// Run with: node tests/v26da.test.js   (v26da: data protection. Privacy rules, legal pages, registration consent, Privacy Center, admin page.)
// The server routes and the SQL are tested in supabase/tests (run.mjs, api.test.mjs). No network here.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
const emit = process.emitWarning; process.emitWarning = function (w) { if (/Module type of file/.test(String(w && w.message || w))) return; return emit.apply(process, arguments); };
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

const PAGES = [['privacy-policy', 'Privacy Policy'], ['terms-and-conditions', 'Terms and Conditions'], ['cookie-policy', 'Cookie Policy'],
  ['data-protection', 'Data Protection'], ['data-deletion', 'Data Deletion Instructions'], ['contact-privacy', 'Contact the Privacy Team']];

function loadUi(store, files) {
  const el = () => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {} });
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: el() };
  const win = { PadelEngine: E, PadelStore: store, PADEL_CONFIG: {}, addEventListener() {}, location: { hash: '' },
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
  win.window = win; win.document = doc;
  const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
  files.forEach((f) => vm.runInContext(rd('js/' + f), ctx, { filename: f }));
  return win.PadelUI;
}
function world(role) {
  const s = E.emptyState();
  s.players.push({ id: 'p1', username: 'ali', firstName: 'Ali', lastName: 'K', gender: 'MALE', level: 'ADVANCED', role: role || 'player', is_jvt_resident: true, phone: '+971501111111', approval_status: 'APPROVED', is_approved: true, joinedOn: '2026-01-01' });
  s.players.push({ id: 'p9', username: 'deleted-p9', firstName: 'Former', lastName: 'player', gender: 'MALE', level: 'ADVANCED', role: 'player', is_jvt_resident: true, phone: '', approval_status: 'APPROVED', is_approved: true });
  const calls = [];
  const store = { state: s, mode: 'supabase', session: { userId: 'p1', token: 't' }, me: () => s.players[0], role: () => role || 'player', isOrganizer: () => role === 'admin' || role === 'organizer', isRemote: () => true,
    act: () => Promise.resolve({ ok: true }), subscribe() {}, privacy: (a, args) => { calls.push([a, args]); return new Promise(() => {}); } };
  return { s, store, calls };
}

(async () => {
  const R = await import('../supabase/functions/api/privacy/rules.js');

  await test('version is 26da-1 or later', () => assert.ok(/^26d[a-z]-1$/.test(E.APP_VERSION)));

  await test('26dc visibility: private for players, on for organizers, a choice always wins, nothing for a deleted account', () => {
    const v = (row, role) => Object.values(R.visibilityOf(row, role)).join(), all = (x) => [x, x, x, x, x].join();
    const none = { show_phone: null, show_email: null, show_photo: null, show_stats: null, allow_whatsapp: null };
    assert.strictEqual(v(null, 'player'), all(false)); assert.strictEqual(v(none, 'player'), all(false)); assert.strictEqual(v(null, undefined), all(false));
    ['organizer', 'admin'].forEach((r) => { assert.strictEqual(v(undefined, r), all(true)); assert.strictEqual(v(Object.assign({}, none, { show_photo: false }), r), 'true,true,false,true,true'); });
    assert.strictEqual(v(Object.assign({}, none, { show_email: true }), 'player'), 'false,true,false,false,false');
    assert.strictEqual(v({ show_phone: true }, 'player'), all(false), 'before migration 61 "true" was only the default');
    assert.strictEqual(v({ show_phone: false }, 'organizer'), 'false,true,true,true,true');
    assert.strictEqual(v(Object.assign({}, none, { show_photo: true, anonymized_at: '2026-12-21' }), 'organizer'), all(false));
  });

  await test('privacy rules: requests, status changes, retention, incidents, picture paths', () => {
    assert.ok(R.checkRequest({ kind: 'nope' }).error);
    assert.deepStrictEqual(R.checkRequest({ kind: 'deletion' }), { kind: 'DELETION', details: '' });
    assert.ok(R.checkRequest({ kind: 'CORRECTION', details: 'x' }).error, 'a correction needs details');
    assert.strictEqual(R.checkRequest({ kind: 'EXPORT', details: ' a\u0000b ' }).kind, 'EXPORT');
    assert.strictEqual(R.checkStatusChange('OPEN', 'COMPLETED'), '');
    assert.ok(R.checkStatusChange('COMPLETED', 'OPEN'), 'closed requests stay closed');
    assert.ok(R.checkStatusChange('OPEN', 'WHATEVER'));
    assert.deepStrictEqual(R.checkRetention({ retentionDays: '' }).fields, { retention_days: null, enabled: false });
    assert.ok(R.checkRetention({ retentionDays: '', enabled: true }).error, 'cannot switch on without a period');
    assert.ok(R.checkRetention({ retentionDays: '0' }).error);
    assert.strictEqual(R.checkRetention({ retentionDays: '365', enabled: 'true' }).fields.retention_days, 365);
    assert.ok(R.checkIncident({}).error);
    assert.ok(R.checkIncident({ title: 'x', affectedCount: '1.5' }).error);
    assert.strictEqual(R.checkIncident({ title: 'Lost phone', severity: 'high' }).fields.severity, 'HIGH');
    assert.strictEqual(R.photoPath('https://x.supabase.co/storage/v1/object/public/images/players/p1-123.jpg?t=1'), 'players/p1-123.jpg');
    assert.strictEqual(R.photoPath('https://evil.example/images/../secret.jpg'), '');
    assert.strictEqual(R.photoPath('data:image/png;base64,xx'), '');
    assert.ok(/^jvt-padel-my-data-ali-2026-12-21\.json$/.test(R.exportFileName('ali', '2026-12-21T10:00:00Z')));
    assert.ok(R.accepted('true') && R.accepted(true) && R.accepted('on') && !R.accepted('') && !R.accepted(undefined) && !R.accepted('false'));
    // no retention period and no legal deadline is invented by the app
    assert.ok(!/days\s*:\s*\d/.test(rd('supabase/functions/api/privacy/rules.js')));
  });

  await test('six public legal pages: static, versioned, linked to each other, no Google Fonts, owner items flagged', () => {
    PAGES.forEach(([p, t]) => {
      const h = rd(p + '.html');
      assert.ok(/^<!doctype html>/i.test(h), p);
      assert.ok(h.includes('<title>' + t + ' · JVT Padel</title>'), p + ' title');
      assert.ok(h.includes('<link rel="canonical" href="https://padel-lovers.com/' + p + '">'), p + ' canonical');
      assert.ok(h.includes('<h1>' + t + '</h1>'), p + ' h1');
      assert.ok(/Version \d+\.\d+ · Last updated/.test(h), p + ' version line');
      assert.ok(!/<script src=/.test(h) && !h.includes('#/'), p + ' no app scripts');
      assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(h), p + ' no Google Fonts');
      assert.ok(h.includes('/css/fonts.css') && h.includes('/css/legal.css'), p + ' styles');
      PAGES.forEach(([q]) => assert.ok(h.includes('href="/' + q + '"'), p + ' links to ' + q));
      assert.ok(h.includes('mailto:support@jvtpadel.com'), p + ' contact');
    });
    // open owner / legal questions are marked on the page, never guessed
    assert.ok((rd('privacy-policy.html').match(/class="legal-todo"/g) || []).length >= 3);
    // the cookie policy matches the app: no analytics, so no banner is needed
    assert.ok(/does not set cookies and does not use analytics/i.test(rd('cookie-policy.html')));
  });

  await test('Google Fonts are served by the site itself', () => {
    assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(rd('index.html')));
    assert.ok(rd('index.html').includes('href="css/fonts.css"'));
    const css = rd('css/fonts.css');
    (css.match(/url\(([^)]+)\)/g) || []).forEach((u) => { const f = u.slice(4, -1).replace(/['"]/g, ''); assert.ok(fs.existsSync(f.charAt(0) === '/' ? path.join(root, f) : path.join(root, 'css', f)), f); });
    assert.ok(rd('service-worker.js').includes("'css/fonts.css'"));
  });

  await test('Netlify serves every legal page and sends the security headers', () => {
    const n = rd('netlify.toml');
    PAGES.forEach(([p]) => {
      assert.ok(new RegExp('from = "/' + p + '"\\s+to = "/' + p + '\\.html"\\s+status = 200').test(n), p);
      assert.ok(new RegExp('from = "/' + p + '/"\\s+to = "/' + p + '\\.html"\\s+status = 200').test(n), p + '/');
    });
    assert.ok(/Strict-Transport-Security/.test(n) && /Permissions-Policy/.test(n));
    const sw = rd('service-worker.js');
    PAGES.forEach(([p]) => assert.ok(sw.includes(p), 'service worker bypass ' + p));
  });

  await test('registration asks for the privacy acknowledgement; club news is optional and not pre-ticked', () => {
    const { store } = world(); store.session = null; store.me = () => null;
    const UI = loadUi(store, ['ui.js', 'profile.js', 'player.js', 'menu.js']);
    UI.route = { parts: ['register'], query: {} };
    const h = UI.views.register();
    assert.ok(/<input type="checkbox" name="acceptPrivacy" value="true" required>/.test(h));
    assert.ok(/<input type="checkbox" name="confirmAge" value="true" required>/.test(h), 'age 14+ box');
    assert.ok(/<input type="checkbox" name="marketingWhatsapp" value="true">/.test(h), 'marketing box is optional and unticked');
    assert.ok(!/name="marketingWhatsapp"[^>]*checked/.test(h));
    ['/privacy-policy', '/terms-and-conditions'].forEach((x) => assert.ok(h.includes('href="' + x + '"'), x));
    // the store refuses a registration without the acknowledgement in every mode, the server too
    assert.ok(/acceptPrivacy/.test(rd('js/store.js')));
    assert.ok(/PRIVACY_ACK_MSG/.test(rd('supabase/functions/api/core.js')));
  });

  await test('Privacy Center: route open to every signed-in person, menu entry, tabs call the server', () => {
    assert.ok(E.routeAllowed({ resident: false, nav: {} }, 'privacy'), 'non-JVT players reach it');
    assert.ok(/'market', 'privacy'\]\.indexOf\(name\)/.test(rd('js/app.js')), 'organizers reach it');
    const { store, calls } = world();
    const UI = loadUi(store, ['ui.js', 'profile.js', 'player.js', 'menu.js', 'whatsapp.js', 'privacy.js']);
    UI.route = { parts: ['privacy'], query: {} };
    const h = UI.views.privacy();
    assert.ok(h.includes('Privacy &amp; my data') && h.includes('Loading'));
    assert.deepStrictEqual(calls[0], ['overview', undefined]);
    UI.route = { parts: ['settings'], query: {} };
    assert.ok(UI.views.settings().includes('href="#/privacy"'));
    UI.route = { parts: ['profile'], query: {} };
    assert.ok(UI.views.profile().includes('href="#/privacy"'));
    store.mode = 'demo';
    UI.route = { parts: ['privacy'], query: {} };
    assert.ok(UI.views.privacy().includes('not available in demo'));
  });

  await test('Data Protection page: admins only, menu entry only for admins', () => {
    const admin = world('admin');
    const UI = loadUi(admin.store, ['ui.js', 'profile.js', 'player.js', 'menu.js', 'whatsapp.js', 'privacy.js', 'privacyadmin.js']);
    UI.route = { parts: ['coach', 'privacy'], query: {} };
    const h = UI.views.coach_privacy();
    assert.ok(h.includes('Data protection') && !h.includes('Admins only'));
    assert.deepStrictEqual(admin.calls.map((c) => c[0]).sort(), ['admin/dashboard', 'admin/requests']);
    const menu = rd('js/menu.js');
    assert.ok(menu.includes("S.role() === 'admin' ? [['#/coach/whatsapp', 'WhatsApp', 'wa', cur[1] === 'whatsapp'], ['#/coach/privacy', 'Data protection'"));
    const org = world('organizer');
    const UI2 = loadUi(org.store, ['ui.js', 'profile.js', 'player.js', 'menu.js', 'whatsapp.js', 'privacy.js', 'privacyadmin.js']);
    UI2.route = { parts: ['coach', 'privacy'], query: {} };
    assert.ok(UI2.views.coach_privacy().includes('Admins only'));
    assert.strictEqual(org.calls.length, 0);
  });

  await test('anonymised accounts are not listed as players', () => {
    const { s } = world();
    assert.ok(E.isAnonymized(s.players[1]) && !E.isAnonymized(s.players[0]));
  });

  await test('WhatsApp: club news is a separate, opt-in event', async () => {
    const T = await import('../supabase/functions/api/notifications/templates.js');
    assert.deepStrictEqual(T.MARKETING_EVENTS, ['promotion']);
    assert.ok(/marketingOptIns/.test(rd('supabase/functions/api/notifications/service.js')));
  });

  await test('migration 60 is in both SQL test lists and keeps the golden rules', () => {
    ['supabase/tests/run.mjs', 'supabase/tests/api.test.mjs'].forEach((f) => assert.ok(rd(f).includes("'60_data_protection.sql'"), f));
    const sql = rd('supabase/60_data_protection.sql');
    assert.ok(!/drop table|truncate table|delete from public\.players/i.test(sql), 'no destructive statements');
    assert.ok(/drop policy if exists images_read on storage\.objects/.test(sql));
    assert.ok(!/service_role_key|sb_secret_/i.test(rd('js/config.js')));
  });

  console.log(passed + ' passed');
})();
