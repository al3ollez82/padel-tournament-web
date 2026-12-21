'use strict';
// v26ay: design D structure in Concept A black and gold. Black & gold is the Default theme again, the light look is the
// "light" theme; Rankings (players) and Results (organizers) in the bottom bar; "Enter result" task card on Home;
// Concept C score chips, LIVE marker and Main / Plate bracket columns. No business rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
console.log('v26ay');

test('version is 26ay-1 or later', () => assert.ok(/^26a[y-z]-1$|^26b[a-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
test('themes: default is black and gold, light is a theme, black-gold is gone', () => {
  assert.ok(E.THEME_KEYS.indexOf('default') === 0 && E.THEME_KEYS.indexOf('light') >= 0 && E.THEME_KEYS.indexOf('black-gold') < 0);
  assert.ok(E.THEME_KEYS.indexOf('uae-national-day') >= 0);
  const css = rd('css/themes.css');
  // 26ck: the black and gold values stay as the base (:root) for the decorative themes; Default itself is Baseline (tests/v26ck.test.js)
  assert.ok(/:root \{[^}]*--canvas: #0b0b0c/.test(css), 'base canvas is black');
  assert.ok(/\[data-theme="light"\] \{[^}]*--canvas: #f1efea/.test(css), 'light theme exists');
  assert.ok(/data-theme="default"/.test(rd('index.html')));
});
test('SQL 41 moves black-gold to default, adds light, and is in both test lists', () => {
  const sql = rd('supabase/41_theme_default_dark_light.sql');
  assert.ok(/'light'/.test(sql) && /black-gold/.test(sql) && /on conflict \(key\) do update/.test(sql));
  ['supabase/tests/run.mjs', 'supabase/tests/api.test.mjs'].forEach((f) => assert.ok(rd(f).indexOf('41_theme_default_dark_light.sql') >= 0, f));
});
test('bottom bar: player Home Events Live Rankings, organizer Dashboard Events Results Players', () => {
  const m = rd('js/menu.js');
  ["'Home'", "'Events'", "'Live'", "'Rankings'", "'Dashboard'", "'Results'", "'Players'"].forEach((l) => assert.ok(m.indexOf(l) >= 0, l));
  assert.ok(/#\/rankings/.test(m) && /#\/results/.test(m));
});
test('pages: Rankings and Results exist; Results is organizer only; both are watched', () => {
  const p = rd('js/player.js'), c = rd('js/coach.js'), a = rd('js/app.js');
  assert.ok(/V\.rankings = function/.test(p) && /V\.results = function/.test(c) && /UI\.resultsDueCount = function/.test(c));
  assert.ok(/name === 'results'\)\) \{ location\.hash = '#\/home'/.test(a), 'players are sent home from Results');
  assert.ok(/'live', 'results', 'rankings',/.test(a) && /name === 'results' \|\| name === 'rankings'/.test(a));
  assert.strictEqual(E.routeAllowed({ resident: false, nonJvt: true }, 'rankings'), false);
  assert.strictEqual(E.routeAllowed({ resident: true }, 'rankings'), true);
});
test('Home: Enter result task card for group organizers and recorders', () => {
  const p = rd('js/player.js');
  assert.ok(/function enterResultCard\(s, id\)/.test(p) && /enterResultCard\(s, id\) \+/.test(p));
});
test('Concept C components: score chips, LIVE marker, Main / Plate columns', () => {
  const css = rd('css/styles.css'), ui = rd('js/ui.js');
  assert.ok(/Update 26ay/.test(css) && /\.match \.score\.is-vs/.test(css) && /\.draw-block\.draw-main/.test(css) && /\.pill\.live \{ background: #d1452b/.test(css));
  assert.ok(/draw-block draw-' \+ k\.toLowerCase\(\)/.test(ui) && /' is-vs'/.test(ui));
});
