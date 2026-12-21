'use strict';
// v26az: padel identity on top of the 26ay design. Padel icons in the bars, a racket-and-ball mark, a faint court behind
// the pages, the next match drawn as a court, scoreboard scores, ball markers. Look only: no business rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
console.log('v26az');

test('version is 26az-1 or later', () => assert.ok(/^26a[z]-1$|^26b[a-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
test('bars use padel icons: court, ball, podium, scoreboard, racket', () => {
  const m = rd('js/menu.js');
  ['court:', 'ball:', 'racket:', 'podium:', 'board:'].forEach((k) => assert.ok(m.indexOf(k) >= 0, k));
  assert.ok(/'Home', 'court'/.test(m) && /'Live', 'ball'/.test(m) && /'Rankings', 'podium'/.test(m));
  assert.ok(/'Dashboard', 'court'/.test(m) && /'Results', 'board'/.test(m) && /'Players', 'racket'/.test(m));
});
test('padel mark beside the wordmark and racket art on empty pages', () => {
  const ui = rd('js/ui.js');
  assert.ok(/UI\.padelMark = function/.test(ui) && /UI\.padelMark\(\)/.test(rd('js/app.js')));
  assert.ok(/class="empty-art"/.test(ui) && /EMPTY_ART \+ '<h3>'/.test(ui));
});
test('next match card is drawn as a court with the net in the middle', () => {
  const p = rd('js/player.js'), css = rd('css/styles.css');
  assert.ok(/class="nu-court"/.test(p) && /class="nu-net"/.test(p));
  assert.ok(/Update 26az/.test(css) && /\.next-up \.nu-court \{/.test(css) && /--court-art:/.test(rd("css/themes.css")));
});
test('court background is limited to the Default and Light themes (the UAE theme keeps its skyline)', () => {
  const css = rd('css/styles.css');
  assert.ok(/\[data-theme="default"\] body::before, \[data-theme="light"\] body::before \{ content: ''/.test(css));
  assert.ok(!/^body::before/m.test(css));
});
