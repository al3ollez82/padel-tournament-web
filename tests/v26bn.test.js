// Run with: node tests/v26bn.test.js   (v26bn: public Privacy Policy and Data Deletion pages for Meta App Review.)
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

const privacy = rd('privacy-policy.html'), deletion = rd('data-deletion.html');
const text = (h) => h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('version is 26bn-1 or later', () => assert.ok(/^26b[n-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('both pages are complete static HTML with a title, description and canonical address', () => {
  [[privacy, 'Privacy Policy', '/privacy-policy'], [deletion, 'Data Deletion Instructions', '/data-deletion']].forEach(([h, t, p]) => {
    assert.ok(/^<!doctype html>/i.test(h));
    assert.ok(h.includes('<title>' + t + ' · JVT Padel</title>'));
    assert.ok(/<meta name="description" content="[^"]{60,}">/.test(h));
    assert.ok(h.includes('<link rel="canonical" href="https://jvtpadel.com' + p + '">'));
    assert.ok(h.includes('<meta name="viewport" content="width=device-width, initial-scale=1'));
    assert.ok(h.includes('<h1>' + t + '</h1>'));
    // content is in the HTML itself: no app scripts, no hash routing, no sign-in
    assert.ok(!/<script src=/.test(h)); assert.ok(!h.includes('#/'));
    // shared theme + links between the two pages
    ['/css/themes.css', '/css/styles.css', '/css/legal.css', 'href="/privacy-policy"', 'href="/data-deletion"', 'mailto:support@jvtpadel.com'].forEach((x) => assert.ok(h.includes(x), x));
    assert.ok(fs.existsSync(path.join(root, 'css/legal.css')));
  });
});

test('privacy policy has every section of the given text', () => {
  const t = text(privacy);
  ['Last updated: 7 December 2026', 'Introduction', 'JVT Padel is a community sports management platform that provides tournament management, league management, player rankings, scheduling, statistics, social features, and optional social media integrations.',
    'Information We Collect', 'Account Information', 'Tournament & League Data', 'Instagram Integration Data', 'Publishing permissions granted by the user', 'We do not collect passwords for Instagram accounts.',
    'How We Use Information', 'Publishing content to connected Instagram Business Accounts', 'Instagram Permissions', 'Publishing actions are always initiated by the account owner.',
    'Data Protection', 'Third Party Services', 'Supabase', 'Instagram Graph API', 'Meta Platforms', 'Hosting and analytics providers', 'Data Retention', 'User Rights', 'Disconnect Instagram accounts',
    'Contact Information', 'support@jvtpadel.com', 'https://jvtpadel.com'].forEach((x) => assert.ok(t.includes(x), x));
});

test('data deletion page has every section of the given text', () => {
  const t = text(deletion);
  ['JVT Padel respects user privacy and provides a process for requesting deletion of personal data and connected social media information.', 'How To Request Deletion', 'Registered email address', 'Full name',
    'Description of the deletion request', 'What Will Be Deleted', 'Social integration tokens', 'Associated user-generated content where applicable', 'Processing Time',
    'Deletion requests are typically processed within 30 days.', 'Instagram Data', 'Meta account settings', 'Once access is revoked, JVT Padel will no longer be able to access Instagram account data.', 'Contact'].forEach((x) => assert.ok(t.includes(x), x));
});

test('Netlify serves the clean addresses, with and without a trailing slash', () => {
  const n = rd('netlify.toml');
  ['privacy-policy', 'data-deletion'].forEach((p) => {
    assert.ok(new RegExp('from = "/' + p + '"\\s+to = "/' + p + '\\.html"\\s+status = 200').test(n), p);
    assert.ok(new RegExp('from = "/' + p + '/"\\s+to = "/' + p + '\\.html"\\s+status = 200').test(n), p + '/');
  });
});

test('the service worker leaves the legal pages to the network (offline app copy is never replaced)', () => {
  const sw = rd('service-worker.js');
  const m = sw.match(/if \((\/\^\\\/\(privacy-policy\|data-deletion\)[^)]*\)[^/]*\/)\.test\(url\.pathname\)\) return;/);
  assert.ok(m, 'bypass line');
  const re = eval(m[1]);
  ['/privacy-policy', '/privacy-policy/', '/privacy-policy.html', '/data-deletion', '/data-deletion/', '/data-deletion.html'].forEach((p) => assert.ok(re.test(p), p));
  ['/', '/index.html', '/privacy-policy-x', '/js/app.js'].forEach((p) => assert.ok(!re.test(p), p));
  assert.ok(sw.indexOf('privacy-policy') < sw.indexOf("req.mode === 'navigate'"));
});

test('sign-in page and Settings link to both pages', () => {
  const el = () => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {} });
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: el() };
  const state = E.emptyState();
  const store = { state, mode: 'supabase', session: null, me: () => null, role: () => 'player', isOrganizer: () => false, isRemote: () => true, act: () => Promise.resolve({ ok: true }), subscribe() {} };
  const win = { PadelEngine: E, PadelStore: store, PADEL_CONFIG: {}, addEventListener() {}, location: { hash: '' },
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
  win.window = win; win.document = doc;
  const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
  ['ui.js', 'profile.js', 'player.js', 'menu.js'].forEach((f) => vm.runInContext(rd('js/' + f), ctx, { filename: f }));
  const UI = win.PadelUI; UI.route = { parts: ['login'], query: {} };
  [UI.views.login(), UI.views.settings()].forEach((h) => { assert.ok(h.includes('href="/privacy-policy"')); assert.ok(h.includes('href="/data-deletion"')); });
});

console.log(passed + ' passed');
