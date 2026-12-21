// Run with: node tests/v26cq.test.js   (26cq redesign phases 6 and 7: responsive pass and the app-wide UI check)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const E = require('../js/engine.js');
let n = 0, bad = 0;
function t(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { bad++; console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); } }
console.log('v26cq');
t('version is 26cq-1 or later', () => assert.ok(/^26c[q-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('phone tap targets for the statistics info and +N buttons, scoped to Default and Dark', () => {
  const part = rd('css/baseline.css').slice(rd('css/baseline.css').indexOf('26cq Phases 6 and 7'));
  assert.ok(/@media \(max-width: 760px\)/.test(part));
  assert.ok(/:root:is\(\[data-theme="default"\], \[data-theme="dark"\]\) \.fx-info, [^{]*\{ width: 28px; height: 28px;/.test(part));
  assert.ok(/\.fx-more \{ min-height: 28px;/.test(part));
});
t('the app-wide UI check covers every size, both themes, the sidebar and is documented', () => {
  const tool = rd('tools/app-ui-check.js');
  ['1920', '1440', '1280', '768', '390', '360'].forEach((w) => assert.ok(tool.indexOf("['" + w + "', " + w) >= 0, w));
  assert.ok(/for \(const theme of \['default', 'dark'\]\)/.test(tool) && /sidebar links differ/.test(tool) && /small tap targets/.test(tool));
  assert.ok(/tools\/app-ui-check\.js/.test(rd('CLAUDE.md')));
});
console.log(n + ' passed' + (bad ? ', ' + bad + ' failed' : ''));
if (bad) process.exitCode = 1;
