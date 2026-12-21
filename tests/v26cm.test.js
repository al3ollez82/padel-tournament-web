// Run with: node tests/v26cm.test.js   (26cm redesign phase 5a: dashboards and tournament pages, styles only)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../js/engine.js');
let n = 0, bad = 0;
function t(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { bad++; console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); } }
console.log('v26cm');
t('version is 26cm-1 or later', () => assert.ok(/^26c[m-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('phase 5a styles live in the Default/Dark component layer only', () => {
  const css = rd('css/baseline.css'), part = css.slice(css.indexOf('26cm Phase 5a'));
  assert.ok(part.length > 100);
  part.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((r) => r.trim()).filter((r) => r.indexOf('{') > 0).forEach((r) => {
    const sel = r.slice(r.lastIndexOf('\n') + 1 > 0 && /@media/.test(r) ? r.lastIndexOf('{', r.lastIndexOf('{') - 1) + 1 : 0, r.lastIndexOf('{')).trim();
    sel.split(/,(?![^(]*\))/).filter((x) => x.trim()).forEach((x) => assert.ok(/data-theme="(default|dark)"/.test(x), 'unscoped: ' + x));
  });
  ['.stats.org-stats', '.act-grid', '.section-head h2::before', '.match.is-live'].forEach((s) => assert.ok(part.indexOf(s) >= 0, s));
});
t('lime is not used on light-page markers (signal only on dark fills)', () => {
  const part = rd('css/baseline.css').slice(rd('css/baseline.css').indexOf('26cm Phase 5a'));
  assert.ok(/:root\[data-theme="default"\] \.section-head h2::before \{ background: var\(--bl-brand\)/.test(part));
  assert.ok(/:root\[data-theme="default"\] \.match\.is-live \{ box-shadow: inset 3px 0 0 var\(--bl-brand\)/.test(part));
});
console.log(n + ' passed' + (bad ? ', ' + bad + ' failed' : ''));
if (bad) process.exitCode = 1;
