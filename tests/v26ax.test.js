'use strict';
// v26ax: design D "Mobile First". Light Default theme, Black & Gold kept as a theme, bottom bar on phones,
// section tabs on desktop, a read-only Live page, next-match and "needs you" cards. No business rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
console.log('v26ax');

test('version is 26ax-1 or later', () => assert.ok(/^26a[x-z]-1$/.test(E.APP_VERSION)));
test('Black & Gold is a theme a player can pick; default stays the default key', () => {
  assert.ok(E.THEME_KEYS.indexOf('black-gold') === 1 && E.THEME_KEYS[0] === 'default');
  assert.strictEqual(E.THEME_LABEL['black-gold'], 'Black & Gold');
  const css = rd('css/themes.css');
  assert.ok(/:root, \[data-theme="black-gold"\] \{/.test(css), 'the dark look keeps the base values');
  assert.ok(/\[data-theme="default"\] \{[^}]*color-scheme: light;[^}]*--font-body: 'Manrope'/.test(css), 'default is the light design D look');
  assert.ok(/<html lang="en" data-theme="default">/.test(rd('index.html')) && /family=Manrope/.test(rd('index.html')));
  assert.ok(/'black-gold'/.test(rd('js/themes.js')));
});
test('SQL: the themes table gets black-gold, and the migration is in both test lists', () => {
  const sql = rd('supabase/40_theme_black_gold.sql');
  assert.ok(/'black-gold', 'Black & Gold'/.test(sql) && /on conflict \(key\) do update/.test(sql));
  ['supabase/tests/run.mjs', 'supabase/tests/api.test.mjs'].forEach((f) => assert.ok(rd(f).indexOf('40_theme_black_gold.sql') >= 0, f));
});
test('navigation: bottom bar on phones, tabs on desktop, side panel kept for everything else', () => {
  const m = rd('js/menu.js'), a = rd('js/app.js'), css = rd('css/styles.css');
  assert.ok(/UI\.tabBar = function/.test(m) && /UI\.tabNav = function/.test(m) && /data-act="menu-toggle"/.test(m));
  assert.ok(/UI\.tabNav\(org\)/.test(a) && /UI\.tabBar\(org\)/.test(a) && /UI\.menuPanel\(org\)/.test(a));
  ["'Home'", "'Events'", "'Live'", "'My games'", "'Dashboard'", "'Players'"].forEach((l) => assert.ok(m.indexOf(l) >= 0, l));
  assert.ok(/@media \(max-width: 760px\) \{\n  \.tabnav \{ display: none; \}/.test(css) && /\.tabbar \{ display: flex; position: fixed/.test(css));
  assert.ok(/'tournaments', 'live',/.test(a), 'organizers may open Live');
});
test('Live is a resident page: non-JVT players cannot open it, residents can', () => {
  assert.strictEqual(E.routeAllowed({ resident: false, nonJvt: true }, 'live'), false);
  assert.strictEqual(E.routeAllowed({ resident: true }, 'live'), true);
  assert.ok(/V\.live = function/.test(rd('js/player.js')));
});
test('page content: next-match card, organizer "needs you" cards, sticky Enroll button', () => {
  const p = rd('js/player.js'), c = rd('js/coach.js');
  assert.ok(/function nextUpCard\(d\)/.test(p) && /nextUpCard\(d\)/.test(p));
  assert.ok(/class="sticky-cta"/.test(p));
  assert.ok(/function actionCards\(s, nLive\)/.test(c) && /actionCards\(s, liveNow\.length\)/.test(c));
});
