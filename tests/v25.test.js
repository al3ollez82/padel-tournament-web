// Run with: node tests/v25.test.js   (Update 25: gallery folders, player permissions, Halloween theme, league / tournament statistics)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const demo = () => E.buildDemoState();
const ORG = (s) => { const o = s.players.find(p => p.role === 'organizer' || p.role === 'admin'); return { userId: o.id, role: o.role }; };
const PL = (s, i) => { const p = s.players.filter(p => p.role === 'player')[i || 0]; return { userId: p.id, role: 'player' }; };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('gallery folder is the tournament name as a slug (ladies-halloween, league-a-finals)', () => {
  assert.strictEqual(E.galleryFolder({ name: 'Ladies Halloween' }), 'ladies-halloween');
  assert.strictEqual(E.galleryFolder({ name: 'Men  Halloween!' }), 'men-halloween');
  assert.strictEqual(E.galleryFolder({ name: 'League A — Finals' }), 'league-a-finals');
  assert.strictEqual(E.galleryFolder({ name: 'Café & Padel' }), 'cafe-and-padel');
  assert.strictEqual(E.galleryFolder({ id: 't9', name: '???' }), 't9');
});
test('organizers add pictures with only the picture; players cannot add or delete', () => {
  const s = demo(), t = s.tournaments[0], before = E.mediaOf(s, t.id).length;
  const r = E.runAction(s, ORG(s), 'addMedia', { tid: t.id, uri: PNG });
  assert(r.ok, r.error); assert.strictEqual(E.mediaOf(s, t.id).length, before + 1);
  const m = r.item; assert.strictEqual(m.caption, ''); assert.strictEqual(m.date, t.date); assert.strictEqual(m.path, '');
  assert(!E.runAction(s, PL(s), 'addMedia', { tid: t.id, uri: PNG }).ok);
  assert(!E.runAction(s, PL(s), 'deleteMedia', { id: m.id }).ok);
  assert(!E.runAction(s, ORG(s), 'addMedia', { tid: t.id, uri: 'not a picture' }).ok);
  assert(E.runAction(s, ORG(s), 'deleteMedia', { id: m.id }).ok);
});
test('the gallery page has no old link text, no caption / court / album / date fields, and uses the tournament-gallery bucket', () => {
  const coach = fs.readFileSync(__dirname + '/../js/coach.js', 'utf8'), player = fs.readFileSync(__dirname + '/../js/player.js', 'utf8');
  assert(!/Photos are added by link/.test(coach + player));
  const form = coach.slice(coach.indexOf('V.coach_gallery'), coach.indexOf("F['media-add']"));
  ['name="caption"', 'name="stage"', 'name="courtId"', 'name="date"'].forEach(x => assert(!form.includes(x), x));
  assert(fs.readFileSync(__dirname + '/../supabase/06_storage_realtime.sql', 'utf8').includes("'tournament-gallery'"));
  assert(fs.readFileSync(__dirname + '/../supabase/functions/api/core.js', 'utf8').includes("GALLERY_BUCKET = 'tournament-gallery'"));
});
test('players cannot edit, delete or reset others; the player card (with WhatsApp) is readable by everyone', () => {
  const s = demo(), a = PL(s, 0), b = s.players.filter(p => p.role === 'player')[1];
  assert(!E.runAction(s, a, 'editUser', { userId: b.id, firstName: 'X' }).ok);
  assert(!E.runAction(s, a, 'deleteUser', { userId: b.id }).ok);
  const card = E.playerProfile(s, a, b.id); assert(card.ok); assert(card.profile.whatsappUrl); assert.strictEqual(card.profile.canManage, false); assert.strictEqual(card.profile.canDelete, false);
  const org = E.playerProfile(s, ORG(s), b.id); assert.strictEqual(org.profile.canManage, true);
  assert(E.runAction(s, ORG(s), 'editUser', Object.assign({ userId: b.id }, { firstName: b.firstName, lastName: b.lastName, phone: b.phone, gender: b.gender, level: b.level, preferredSide: b.preferredSide, address: b.address || 'Dubai' })).ok);
});
test('Halloween theme is a valid theme id, saved per player, with its CSS block and pattern', () => {
  assert(E.THEME_KEYS.includes('halloween'));
  const s = demo(), a = PL(s, 0); assert(E.runAction(s, a, 'setPreferredTheme', { theme: 'halloween' }).ok);
  assert.strictEqual(E.playerById(s, a.userId).preferredTheme, 'halloween');
  const css = fs.readFileSync(__dirname + '/../css/themes.css', 'utf8'), blk = css.slice(css.indexOf('[data-theme="halloween"] {'));
  ['--accent: #ff7a1a', '--bg-image: url(', 'Creepster', '--btn-shadow'].forEach(x => assert(blk.includes(x), x));
  assert(/data-theme="halloween"\] \.btn:hover/.test(css));
});
test('league and tournament statistics add up to the combined statistics', () => {
  const s = demo(), all = E.organizerStats(s), T = E.tournamentStats(s), L = E.leagueStats(s);
  assert.strictEqual(T.total, all.tournaments); assert.strictEqual(L.total, all.leagues);
  assert.strictEqual(T.matchesPlayed + L.matchesPlayed, all.matchesPlayed);
  assert.strictEqual(T.live + L.live, all.live); assert.strictEqual(L.players, all.leaguePlayers);
  assert(T.entries > 0 && T.fillRate > 0 && T.fillRate <= 100); assert(L.weeksPlayed > 0 && L.avgMatchesPerWeek > 0);
  assert.strictEqual(T.perMonth.length, 6); assert(T.perMonth.every(m => m.league === 0)); assert(L.perMonth.every(m => m.tournament === 0));
  assert.deepStrictEqual(E.tournamentStats(E.emptyState()).entriesPerTournament, []); assert.strictEqual(E.leagueStats(E.emptyState()).attendance, 0);
});
test('organizer dashboard: Statistics has All / Leagues / Tournaments; players get a Players menu', () => {
  const coach = fs.readFileSync(__dirname + '/../js/coach.js', 'utf8'), app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
  ["['all', 'All']", "['leagues', 'Leagues']", "['tournaments', 'Tournaments']", 'E.leagueStats(s)', 'E.tournamentStats(s)'].forEach(x => assert(coach.includes(x), x));
  assert(fs.readFileSync(__dirname + '/../js/menu.js', 'utf8').includes("['#/players', 'Players'"));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
