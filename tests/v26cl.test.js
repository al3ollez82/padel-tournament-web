// Run with: node tests/v26cl.test.js   (26cl Baseline app shell: a desktop sidebar built from the existing menu entries, styles only)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const E = require('../js/engine.js');
let n = 0, bad = 0;
function t(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { bad++; console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); } }
console.log('v26cl');
t('version is 26cl-1 or later', () => assert.ok(/^26c[l-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('the sidebar is built only from the tab and side-panel entries (no new addresses)', () => {
  const m = rd('js/menu.js'), side = m.slice(m.indexOf('function sideGroups'), m.indexOf('UI.sideNav = function'));
  assert.ok(/tabItems\(org\)\.forEach\(add\); it\.main\.forEach\(add\); it\.more\.forEach\(add\);/.test(side));
  assert.ok(/it\.social\.forEach/.test(side));
  assert.ok(!/href="#\//.test(side), 'no hard-coded links in the grouping');
  assert.ok(/g\[k == null \? 5 : k\]/.test(side), 'unknown addresses still show, under More');
});
t('the sidebar keeps Settings and Logout, and the shell still renders the top bar, bottom bar and side panel', () => {
  const m = rd('js/menu.js'), a = rd('js/app.js');
  assert.ok(/UI\.sideNav = function/.test(m) && /it\.settings\[0\]/.test(m) && /class="sn-link sn-logout" data-act="logout"/.test(m));
  assert.ok(/UI\.sideNav\(org\) \+ '<header class="topbar">/.test(a) && /UI\.tabBar\(org\) \+ UI\.menuPanel\(org\)/.test(a));
});
t('the sidebar shows only on Default and Dark from 1100px; hidden elsewhere and in print', () => {
  const css = rd('css/baseline.css');
  const st = rd('css/styles.css');
  assert.ok(/\n\.sidenav \{ display: none; \}/.test(st));
  assert.ok(/@media \(min-width: 1100px\) \{\n  :root:is\(\[data-theme="default"\], \[data-theme="dark"\]\) \{ --bl-side-w/.test(css));
  assert.ok(/@media print \{ \.sidenav \{ display: none !important; \}/.test(st));
  assert.ok(!/sidenav/.test(rd('css/themes.css')));
});
console.log(n + ' passed' + (bad ? ', ' + bad + ' failed' : ''));
if (bad) process.exitCode = 1;
