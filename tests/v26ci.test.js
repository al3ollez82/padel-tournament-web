'use strict';
// 26ci: Padel Community Marketplace, phase 7: release checks and the tablet top-bar fix.
// The acceptance journey is in supabase/tests/api.test.mjs ("26ci market acceptance"); the page check is tools/market-ui-check.js.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL  ' + name + '\n', e); process.exitCode = 1; } };

t('version is 26ci-1 or later', () => assert.ok(/^26c[i-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('top-bar tabs carry their name as a tooltip', () => assert.ok(/class="' \+ cls \+ '" href="' \+ it\[0\] \+ '" title="' \+ esc\(it\[1\]\) \+ '"/.test(read('js/menu.js'))));
t('tablets: tabs show icons only, the open tab keeps its name, names stay for screen readers', () => {
  const css = read('css/styles.css');
  const m = css.match(/@media \(min-width: 761px\) and \(max-width: 1100px\) \{([\s\S]*?)\n\}/); assert.ok(m, 'tablet rule');
  assert.ok(/\.tn-link:not\(\[aria-current='page'\]\) > span \{[^}]*clip: rect\(0 0 0 0\)/.test(m[1]));
  assert.ok(!/display:\s*none/.test(m[1]), 'not display:none, so screen readers keep the name');
  assert.ok(/@media \(max-width: 760px\) \{\s*\.tabnav \{ display: none; \}/.test(css), 'phones unchanged: bottom bar');
});
t('the page check covers every marketplace page and the four failure kinds', () => {
  const s = read('tools/market-ui-check.js');
  for (const h of ['#/market', '#/market/l/', '#/market/lost-found', '#/market/mine', '#/market/new', '#/market/edit/', '#/coach/market', '#/coach/market/l/', '#/coach/market/reports', '#/coach/market/settings']) assert.ok(s.includes("'" + h), h);
  for (const k of ['JavaScript error', 'wider than the screen', 'title written as HTML ran', 'phone number is on a card']) assert.ok(s.includes(k), k);
  assert.ok(s.includes('onerror'), 'a hostile title is in the data');
  assert.ok(!/supabase\.co|service_role/.test(s), 'no server, no keys');
});
t('the acceptance journey and the release check are in place', () => {
  assert.ok(read('supabase/tests/api.test.mjs').includes("26ci market acceptance"));
  const doc = read('docs/MARKETPLACE.md'); assert.ok(doc.includes('## Release check') && doc.includes('## Known limits'));
  assert.ok(read('README.md').includes('## Update 26ci'));
});
console.log(n + ' v26ci tests passed');
