// Run with: node tests/theme.test.js   (Theme selection: preferredTheme field, setPreferredTheme action, backend columns)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const world = () => { const s = E.emptyState(); s.players.push({ id: 'p1', username: 'p1', firstName: 'A', lastName: 'B', gender: 'FEMALE', role: 'player' }, { id: 'o1', username: 'o1', firstName: 'O', lastName: 'Z', gender: 'MALE', role: 'organizer' }); E.normalise(s); return s; };
const P = { userId: 'p1', role: 'player' };

test('the six themes exist and a player who never chose one has the default', () => {
  assert.deepStrictEqual(E.THEME_KEYS, ['default', 'dark', 'light', 'padel-pro', 'ladies', 'men', 'halloween', 'halloween-scary', 'uae-national-day']);
  const s = world(); assert.strictEqual(s.players[0].preferredTheme, 'default');
  s.players[0].preferredTheme = 'neon'; E.normalise(s); assert.strictEqual(s.players[0].preferredTheme, 'default');
});
test('setPreferredTheme saves each valid theme on the player, and reset returns to default', () => {
  const s = world();
  E.THEME_KEYS.forEach(t => { const r = E.runAction(s, P, 'setPreferredTheme', { theme: t }); assert(r.ok, r.error); assert.strictEqual(s.players[0].preferredTheme, t); });
  E.runAction(s, P, 'setPreferredTheme', { theme: 'ladies' });
  assert(E.runAction(s, P, 'setPreferredTheme', { theme: 'default' }).ok); assert.strictEqual(s.players[0].preferredTheme, 'default');
  E.runAction(s, P, 'setPreferredTheme', { theme: 'men' });
  assert(E.runAction(s, P, 'setPreferredTheme', { theme: '' }).ok); assert.strictEqual(s.players[0].preferredTheme, 'default');
});
test('an unknown theme is refused and changes nothing; the choice is per player (organizers too)', () => {
  const s = world(); E.runAction(s, P, 'setPreferredTheme', { theme: 'men' });
  const r = E.runAction(s, P, 'setPreferredTheme', { theme: 'rainbow' }); assert(!r.ok);
  assert.strictEqual(s.players[0].preferredTheme, 'men');
  assert(E.runAction(s, { userId: 'o1', role: 'organizer' }, 'setPreferredTheme', { theme: 'padel-pro' }).ok);
  assert.strictEqual(s.players[1].preferredTheme, 'padel-pro'); assert.strictEqual(s.players[0].preferredTheme, 'men');
});
test('the field is stored by every backend and the CSS defines all four themes', () => {
  assert(/'preferredTheme'[\],]/.test(fs.readFileSync(__dirname + '/../supabase/functions/api/core.js', 'utf8')));
  assert(/\['preferredTheme', 's'\]/.test(fs.readFileSync(__dirname + '/../apps-script/Code.template.gs', 'utf8')));
  assert(/"preferredTheme" text not null default 'default'/.test(fs.readFileSync(__dirname + '/../supabase/01_schema.sql', 'utf8')));
  const css = fs.readFileSync(__dirname + '/../css/themes.css', 'utf8');
  E.THEME_KEYS.forEach(t => assert(css.indexOf('[data-theme="' + t + '"]') >= 0, t));
  const used = new Set(); fs.readFileSync(__dirname + '/../css/styles.css', 'utf8').replace(/var\((--[a-z0-9-]+)/g, (m, v) => used.add(v));
  used.forEach(v => assert(css.indexOf(v + ':') >= 0, 'undefined CSS variable ' + v));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
