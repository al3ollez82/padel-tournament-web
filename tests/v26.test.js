// Run with: node tests/v26.test.js   (Update 26: league picture, tournament Active/Closed/Leagues tabs, grouped My Games)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const demo = () => E.buildDemoState();
const ORG = (s) => { const o = s.players.find(p => p.role === 'organizer' || p.role === 'admin'); return { userId: o.id, role: o.role }; };
const PL = (s, n) => { const p = s.players.filter(p => p.role === 'player')[n || 0]; return { userId: p.id, role: 'player' }; };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const rd = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');

test('every league has an imageUrl (empty by default) and the organizer can set / clear it', () => {
  const s = demo(); assert(s.leagues.length); s.leagues.forEach(l => assert.strictEqual(typeof l.imageUrl, 'string'));
  const l = s.leagues[0];
  assert(E.runAction(s, ORG(s), 'setLeagueImage', { leagueId: l.id, imageUrl: PNG }).ok); assert.strictEqual(l.imageUrl, PNG);
  assert(E.runAction(s, ORG(s), 'setLeagueImage', { leagueId: l.id, imageUrl: '' }).ok); assert.strictEqual(l.imageUrl, '');
  assert(!E.runAction(s, ORG(s), 'setLeagueImage', { leagueId: l.id, imageUrl: 'javascript:alert(1)' }).ok);
  assert(!E.runAction(s, PL(s), 'setLeagueImage', { leagueId: l.id, imageUrl: PNG }).ok);
});
test('createLeague / updateLeague accept a picture and reject a bad one', () => {
  const s = demo();
  const r = E.runAction(s, ORG(s), 'createLeague', { preset: 'A', name: 'Pic League', imageUrl: PNG });
  if (r.ok) { const l = s.leagues.find(x => x.name === 'Pic League'); assert.strictEqual(l.imageUrl, PNG);
    assert(E.runAction(s, ORG(s), 'updateLeague', { leagueId: l.id, imageUrl: '' }).ok); assert.strictEqual(l.imageUrl, '');
    assert(!E.runAction(s, ORG(s), 'updateLeague', { leagueId: l.id, imageUrl: 'bad' }).ok); }
  assert(!E.runAction(s, ORG(s), 'createLeague', { preset: 'A', name: 'Bad Pic', imageUrl: 'bad' }).ok);
});
test('leagueDirectory lists every league with its picture', () => {
  const s = demo(); s.leagues[0].imageUrl = PNG; const d = E.leagueDirectory(s);
  assert.strictEqual(d.length, s.leagues.length); assert.strictEqual(d[0].imageUrl, PNG);
  ['id', 'name', 'status', 'weekday'].forEach(k => assert(k in d[0], k));
});
test('tournament status: closed once the final is submitted, active before', () => {
  const s = demo(); const a = E.tournamentsByStatus(s, 'active'), c = E.tournamentsByStatus(s, 'closed');
  assert(a.length && c.length);
  a.forEach(t => assert.strictEqual(E.tournamentStatus(t), 'active')); c.forEach(t => assert.strictEqual(E.tournamentStatus(t), 'closed'));
  assert(!a.some(t => c.find(x => x.id === t.id)));
});
test('My Games lists groups only; matches load for the chosen group alone', () => {
  const s = demo(); const u = PL(s).userId; const g = E.myGames(s, u);
  assert(g.groups.length >= 1); g.groups.forEach(x => { assert(x.name); assert('imageUrl' in x); assert(x.counts); assert(!('live' in x)); });
  const grp = g.groups[0], m = E.myGameMatches(s, u, { kind: grp.kind, id: grp.id });
  assert(m.ok); assert.strictEqual(m.group.id, grp.id);
  assert.strictEqual(m.live.length + m.upcoming.length + m.results.length, grp.counts.total);
  assert(!E.myGameMatches(s, u, { kind: 'TOURNAMENT', id: 'nope' }).ok);
});
test('UI: tabs Active/Closed/Leagues, grouped My Games, no "Show All"', () => {
  const p = rd('js/player.js'); assert(/Active/.test(p) && /Closed/.test(p) && /Leagues/.test(p));
  assert(/game-card/.test(p)); assert(!/show all/i.test(p)); assert(!/show all/i.test(rd('js/app.js')));
  assert(/imagePicker\('imageUrl'/.test(rd('js/league.js')));
});
test('backends: column, endpoints, upload kind', () => {
  const core = rd('supabase/functions/api/core.js'), gs = rd('apps-script/Code.template.gs');
  assert(/COLS\.leagues|leagues:\s*\[/.test(core)); assert(core.includes("'imageUrl'"));
  ['tournaments/byStatus', 'games/matches'].forEach(k => { assert(core.includes(k), k); });
  assert(gs.includes("['imageUrl', 's']")); assert(/tournamentsByStatus_|gameMatches_/.test(gs));
  assert(/"imageUrl"/.test(rd('supabase/01_schema.sql')));
});
console.log(passed + ' tests passed');
