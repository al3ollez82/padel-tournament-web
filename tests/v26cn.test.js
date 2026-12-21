// Run with: node tests/v26cn.test.js   (26cn redesign phase 5b: players, registrations, organizers and alerts, styles only)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../js/engine.js');
let n = 0, bad = 0;
function t(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { bad++; console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); } }
console.log('v26cn');
t('version is 26cn-1 or later', () => assert.ok(/^26c[n-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('phase 5b styles are scoped to Default and Dark', () => {
  const css = rd('css/baseline.css'), part = css.slice(css.indexOf('*/', css.indexOf('26cn Phase 5b')) + 2).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(part.length > 100);
  const sels = part.split('{').slice(0, -1).map((x) => x.slice(x.lastIndexOf('}') + 1).trim()).filter((x) => x && !/^@media/.test(x));
  assert.ok(sels.length >= 8);
  sels.forEach((sel) => sel.split(/,(?![^(]*\))/).forEach((x) => assert.ok(/data-theme="default"\], \[data-theme="dark"\]/.test(x), 'unscoped: ' + x)));
});
t('the player list rows keep their form and controls (markup unchanged)', () => {
  const c = rd('js/coach.js');
  assert.ok(/<form class="pick" style="cursor:default;flex-wrap:wrap" data-form="reset-pw"/.test(c));
  assert.ok(/form\.pick\[data-form="reset-pw"\]/.test(rd('css/baseline.css')));
});
console.log(n + ' passed' + (bad ? ', ' + bad + ' failed' : ''));
if (bad) process.exitCode = 1;
