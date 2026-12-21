// Run with: node tests/v26cp.test.js   (26cp redesign phase 5d: sign-in, profile, settings, styles only)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../js/engine.js');
let n = 0, bad = 0;
function t(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { bad++; console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); } }
console.log('v26cp');
t('version is 26cp-1 or later', () => assert.ok(/^26c[p-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('phase 5d styles are scoped to Default and Dark', () => {
  const css = rd('css/baseline.css'), part = css.slice(css.indexOf('*/', css.indexOf('26cp Phase 5d')) + 2).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(part.length > 100);
  const sels = part.split('{').slice(0, -1).map((x) => x.slice(x.lastIndexOf('}') + 1).trim()).filter((x) => x && !/^@media/.test(x));
  assert.ok(sels.length >= 6);
  sels.forEach((sel) => sel.split(/,(?![^(]*\))/).forEach((x) => assert.ok(/data-theme="default"\], \[data-theme="dark"\]/.test(x), 'unscoped: ' + x)));
});
t('sign-in split screen only where the sign-in page has its hero; the markup is unchanged', () => {
  const part = rd('css/baseline.css').slice(rd('css/baseline.css').indexOf('26cp Phase 5d'));
  assert.ok(/\.page:has\(> \.hero \+ \.auth\) \{ display: grid;/.test(part));
  const p = rd('js/player.js');
  assert.ok(p.indexOf("return '<div class=\"hero\">' + UI.courtSvg()") >= 0 && p.indexOf("'<div class=\"auth stack\">' +") >= 0);
  assert.ok(/form\.card:is\(\[data-form="profileEmail"\]/.test(part) && /::file-selector-button/.test(part));
});
console.log(n + ' passed' + (bad ? ', ' + bad + ' failed' : ''));
if (bad) process.exitCode = 1;
