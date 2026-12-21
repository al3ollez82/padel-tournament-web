// Run with: node tests/v26ck.test.js   (26ck Baseline design system: Default = Baseline light, new Dark theme, styles only)
const assert = require('assert'), fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

t('version is 26ck-1 or later', () => assert.ok(/^26c[k-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('dark is a theme key right after default; every key has a label and a CSS block', () => {
  assert.strictEqual(E.THEME_KEYS[0], 'default'); assert.strictEqual(E.THEME_KEYS[1], 'dark');
  const css = rd('css/themes.css');
  E.THEME_KEYS.forEach((k) => { assert.ok(E.THEME_LABEL[k], k); assert.ok(css.indexOf('[data-theme="' + k + '"]') >= 0, k); });
});
t('Default and Dark are Baseline: tokens, Geist fonts, canvas from the tokens', () => {
  const css = rd('css/themes.css');
  assert.ok(/:root\[data-theme="default"\], \[data-theme="default"\] \{[^}]*--bl-brand: #2563EB[^}]*--canvas: var\(--bl-bg\)/.test(css));
  assert.ok(/:root\[data-theme="dark"\], \[data-theme="dark"\] \{[^}]*--bl-bg: #0B1220[^}]*--canvas: var\(--bl-bg\)/.test(css));
  assert.ok(/@font-face \{ font-family: 'Geist'; src: url\('\.\.\/fonts\/Geist-Variable\.woff2'\)/.test(css));
  ['fonts/Geist-Variable.woff2', 'fonts/GeistMono-Variable.woff2', 'fonts/OFL.txt'].forEach((f) => assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f));
});
t('the component layer is loaded after styles.css, scoped to Default and Dark, and cached by the service worker', () => {
  const html = rd('index.html');
  assert.ok(html.indexOf('css/styles.css') < html.indexOf('css/baseline.css'));
  const bl = rd('css/baseline.css');
  const rules = bl.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((r) => r.trim()).filter((r) => r && r.indexOf('{') > 0 && !/^@media/.test(r));
  rules.forEach((r) => { const sel = r.slice(r.lastIndexOf('\n') >= 0 && r.indexOf('@media') >= 0 ? r.lastIndexOf('\n') : 0, r.indexOf('{')).trim(); sel.split(',').filter((x) => x.trim() && !/^:root:is|^\[data-theme|^:is\(\[/.test(x.trim()) && !/data-theme/.test(x)).forEach((x) => assert.fail('unscoped selector: ' + x)); });
  const sw = rd('service-worker.js');
  ['css/baseline.css', 'fonts/Geist-Variable.woff2'].forEach((f) => assert.ok(sw.indexOf("'" + f + "'") >= 0, f));
});
t('SQL 56 adds the Dark row, keeps player and tournament keys, and is in both test lists', () => {
  const sql = rd('supabase/56_theme_baseline.sql');
  assert.ok(/'dark', 'Dark Theme'/.test(sql) && /on conflict \(key\) do update/.test(sql));
  assert.ok(!/update public\.(players|tournaments)/.test(sql));
  ['supabase/tests/run.mjs', 'supabase/tests/api.test.mjs'].forEach((f) => assert.ok(rd(f).indexOf('56_theme_baseline.sql') >= 0, f));
});
t('no view, route or menu file changed its markup for the redesign (styles only)', () => {
  // the Themes page lists Dark; nothing else in js/ mentions the Baseline layer
  assert.ok(/'dark': \{ label: 'Dark'/.test(rd('js/themes.js')));
  ['js/app.js', 'js/menu.js', 'js/ui.js', 'js/player.js', 'js/coach.js'].forEach((f) => assert.ok(rd(f).indexOf('baseline') < 0, f));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
