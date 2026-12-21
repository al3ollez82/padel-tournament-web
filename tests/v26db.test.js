// Run with: node tests/v26db.test.js   (26db: live-site polish: upcoming tournaments for visitors, sign-in welcome, link previews, splash, sync badge)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const read = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');

function state() {
  const s = E.emptyState();
  for (let i = 1; i <= 4; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', role: 'player', gender: 'MALE', level: 'C', phone: '+97150000000' + i });
  const t = (id, x) => Object.assign({ id, name: id, type: 'GROUP_STAGE', category: 'MEN', level: 'C', date: '2027-01-10', location: 'JVT', capacity: 8, isActive: true, fees: 40, stage: 'REGISTRATION', status: 'active' }, x);
  s.tournaments.push(t('later', { date: '2027-02-01' }), t('soon', { date: '2027-01-05' }), t('test', { isTestTournament: true }), t('draft', { isDraft: true }),
    t('event', { eventId: 'ev1' }), t('closed', { status: 'closed' }), t('inactive', { isActive: false }), t('past', { stage: 'GROUPS', date: '2026-01-01' }),
    t('playing', { stage: 'GROUPS', date: '2027-01-07' }), t('forgotten', { date: '2026-12-01' }), t('am', { type: 'AMERICANO', capacity: 4, date: '2027-01-06' }));
  s.teams.push({ id: 'tm1', tournamentId: 'soon', playerIds: ['p1', 'p2'] }, { id: 'tm2', tournamentId: 'am', playerIds: ['p3'] }, { id: 'tm3', tournamentId: 'am', playerIds: ['p4'] });
  return E.normalise(s);
}

test('publicUpcoming: only published, active, open tournaments, soonest first', () => {
  E.setClock(() => new Date('2026-12-21T10:00:00Z'));
  const list = E.publicUpcoming(state(), 6);
  E.setClock();
  assert.deepStrictEqual(list.map((t) => t.id), ['soon', 'am', 'later']);
});
test('publicUpcoming: facts about the tournament only, never a player or a picture', () => {
  E.setClock(() => new Date('2026-12-21T10:00:00Z'));
  const list = E.publicUpcoming(state(), 6);
  E.setClock();
  const soon = list.find((t) => t.id === 'soon'), am = list.find((t) => t.id === 'am');
  assert.strictEqual(soon.entries, 1); assert.strictEqual(soon.spotsLeft, 7); assert.strictEqual(soon.open, true); assert.strictEqual(soon.unit, 'teams');
  assert.strictEqual(am.entries, 2); assert.strictEqual(am.spotsLeft, 2); assert.strictEqual(am.unit, 'players');
  assert.doesNotMatch(JSON.stringify(list), /p1|p2|phone|playerIds|imageUrl|P1/);
});
test('publicUpcoming: at most the number asked for', () => {
  E.setClock(() => new Date('2026-12-21T10:00:00Z'));
  assert.strictEqual(E.publicUpcoming(state(), 2).length, 2);
  E.setClock();
});
test('the API answers public/upcoming without a sign-in', () => {
  const core = read('supabase/functions/api/core.js');
  assert.match(core, /case 'public\/upcoming': return await publicUpcoming\(\)/);
  assert.match(core, /E\.publicUpcoming\(state, 6\)/);
});
test('sign-in page: welcome list and upcoming tournaments; sign-up hints are not red', () => {
  const p = read('js/player.js');
  assert.match(p, /welcome\(\) \+ '<\/div><\/div>'/); assert.match(p, /upcoming\(\) \+ UI\.legalLinks\(\)/);
  assert.doesNotMatch(p, /color:#ff4d4d|color:#2ecc71/);
  assert.strictEqual(E.SIDE_CHOICE_LABEL.BOTH, 'Both sides');
});
test('link previews, robots.txt and sitemap.xml', () => {
  const h = read('index.html');
  for (const k of ['og:title', 'og:description', 'og:image', 'og:url', 'twitter:card']) assert.match(h, new RegExp('"' + k + '"'));
  assert.ok(fs.existsSync(__dirname + '/../icons/og-image.jpg'));
  assert.match(read('robots.txt'), /Sitemap: https:\/\/padel-lovers\.com\/sitemap\.xml/);
  assert.match(read('sitemap.xml'), /<loc>https:\/\/padel-lovers\.com\/<\/loc>/);
});
test('splash lasts 2.5 seconds; no backend name for visitors', () => {
  assert.match(read('js/splash.js'), /setTimeout\(finish, 2200\)/);
  assert.match(read('js/app.js'), /if \(!S\.session\) return '';/);
});
console.log(passed + ' tests passed');
