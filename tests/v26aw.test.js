'use strict';
// v26aw: user text and stored picture/link addresses are made safe before they become page content.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
console.log('v26aw');

const BAD = '"\'><i class=xss></i><img src=x onerror=alert(1)>';
const injected = (html) => /<i class=xss>|<img src=x onerror/.test(html);

/** Loads ui.js + league.js in a sandbox with a stub store, signed in as `userId`. */
function loadUi(state, userId) {
  const el = () => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {} });
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: el() };
  const me = () => E.playerById(state, userId);
  const store = {
    state, mode: 'demo', session: { userId, token: 'demo' }, me,
    role: () => (me() || {}).role || 'player', isOrganizer: () => E.isOrganizerRole((me() || {}).role),
    isRemote: () => false, act: () => Promise.resolve({ ok: true }), subscribe() {},
  };
  const win = { PadelEngine: E, PadelStore: store, PADEL_CONFIG: { leagueForPlayers: true }, addEventListener() {}, location: { hash: '' },
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
  win.window = win; win.document = doc;
  const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
  ['ui.js', 'profile.js', 'league.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f }));
  return win.PadelUI;
}

test('safeImg keeps http(s), data:image and blob: pictures and drops everything else', () => {
  const UI = loadUi(E.emptyState(), 'x');
  ['https://x.supabase.co/storage/v1/object/public/images/p.jpg', 'http://example.com/a.png', 'data:image/jpeg;base64,AAAA', 'data:image/png;base64,AAAA',
    'data:image/svg+xml;utf8,%3Csvg%3E', 'blob:https://site/1234'].forEach((u) => assert.strictEqual(UI.safeImg(u), u, u));
  ['javascript:alert(1)', ' JavaScript:alert(1)', 'vbscript:x', 'data:text/html,<script>alert(1)</script>', '//evil.example/x.png', 'x" onerror="alert(1)', '', null, undefined]
    .forEach((u) => assert.strictEqual(UI.safeImg(u), '', String(u)));
});
test('safeLink keeps http(s) links only', () => {
  const UI = loadUi(E.emptyState(), 'x');
  assert.strictEqual(UI.safeLink('https://chat.whatsapp.com/AbC'), 'https://chat.whatsapp.com/AbC');
  ['javascript:alert(1)', 'data:text/html,x', 'chat.whatsapp.com/x', ''].forEach((u) => assert.strictEqual(UI.safeLink(u), '', u));
});
test('pictures and the WhatsApp group button never carry a javascript: address', () => {
  const UI = loadUi(E.emptyState(), 'x');
  const js = 'javascript:alert(1)';
  assert.strictEqual(UI.waButton(js), '');
  assert.ok(/chat\.whatsapp\.com/.test(UI.waButton('https://chat.whatsapp.com/AbC')));
  assert.ok(!/javascript:/i.test(UI.circleImg(js, 'League A')) && /<b>LA<\/b>/.test(UI.circleImg(js, 'League A')));
  assert.ok(!/javascript:/i.test(UI.avatar({ id: 'p', photoUrl: js })));
  assert.ok(!/javascript:/i.test(UI.tournamentImage({ id: 't', name: 'T', imageUrl: js })));
  assert.ok(!/javascript:/i.test(UI.imagePicker('imageUrl', js, 'Picture')));
});
test('UI.esc covers the five HTML characters', () => {
  const UI = loadUi(E.emptyState(), 'x');
  assert.strictEqual(UI.esc(BAD).indexOf('<'), -1);
  assert.strictEqual(UI.esc('a&b<c>d"e\'f'), 'a&amp;b&lt;c&gt;d&quot;e&#39;f');
});
test('league Rankings tab escapes division names (points note under the grid)', () => {
  const s = E.buildDemoState({ visitors: true }); E.normalise(s);
  s.leagueDivisions.forEach((d) => { d.name += BAD; });
  s.leagues.forEach((l) => { l.name += BAD; });
  const org = s.players.find((p) => p.role === 'organizer');
  const UI = loadUi(s, org.id);
  s.leagues.forEach((l) => ['rankings', 'weekly', 'divisions', 'settings'].forEach((tab) => {
    [{ tab }, { tab, view: 'overall' }, { tab, view: 'sub' }].forEach((query) => {
      UI.route = { path: '/league/' + l.id, parts: ['league', l.id], query };
      const html = UI.views.league();
      assert.ok(!injected(html), l.id + ' ' + JSON.stringify(query) + ' lets HTML through');
    });
  }));
});
test('every <img src> built in js/ goes through UI.safeImg (or is a fixed picture)', () => {
  const offenders = [];
  ['ui.js', 'coach.js', 'player.js', 'league.js', 'match.js', 'profile.js', 'menu.js', 'themes.js', 'pwa.js', 'app.js'].forEach((f) => {
    fs.readFileSync(path.join(root, 'js', f), 'utf8').split('\n').forEach((line, i) => {
      const re = /<img[^>]*src="' \+ ([^']*?) \+ '"/g; let m;
      while ((m = re.exec(line))) if (!/UI\.safeImg\(/.test(m[1])) offenders.push(f + ':' + (i + 1) + ' ' + m[1]);
    });
  });
  assert.deepStrictEqual(offenders, []);
});
test('version is 26aw-1 or later', () => assert.ok(/^26a[w-z]-1$|^26b[a-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
