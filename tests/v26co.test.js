// Run with: node tests/v26co.test.js   (26co redesign phase 5c: marketplace, events and leagues, styles only)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../js/engine.js');
let n = 0, bad = 0;
function t(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { bad++; console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); } }
console.log('v26co');
t('version is 26co-1 or later', () => assert.ok(/^26c[o-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('phase 5c styles are scoped to Default and Dark', () => {
  const css = rd('css/baseline.css'), part = css.slice(css.indexOf('*/', css.indexOf('26co Phase 5c')) + 2).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(part.length > 100);
  const sels = part.split('{').slice(0, -1).map((x) => x.slice(x.lastIndexOf('}') + 1).trim()).filter((x) => x && !/^@media/.test(x));
  assert.ok(sels.length >= 6);
  sels.forEach((sel) => sel.split(/,(?![^(]*\))/).forEach((x) => assert.ok(/data-theme="default"\], \[data-theme="dark"\]/.test(x), 'unscoped: ' + x)));
});
t('label/value rows keep labels whole; tables get compact cells (markup unchanged)', () => {
  const css = rd('css/baseline.css'), part = css.slice(css.indexOf('26co Phase 5c'));
  assert.ok(/\.kv > span:first-child \{ flex: none; white-space: nowrap;/.test(part));
  assert.ok(/\.tbl th/.test(part) && /\.mk-table td/.test(part));
  assert.ok(/UI\.kv = function \(k, v\) \{ return '<div class="kv"><span>'/.test(rd('js/ui.js')));
});
console.log(n + ' passed' + (bad ? ', ' + bad + ' failed' : ''));
if (bad) process.exitCode = 1;
