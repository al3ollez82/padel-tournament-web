// Run with: node tests/v26b.test.js   (Update 26b: Americano Test Tournament, deep delete, Create Game button)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const rd = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const ORG = (s) => { const o = s.players.find(p => p.role === 'organizer' || p.role === 'admin'); return { userId: o.id, role: o.role }; };
const players = (s) => s.players.filter(p => p.role === 'player');
const PL = (s, i) => ({ userId: players(s)[i || 0].id, role: 'player' });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const base = { name: 'Test Americano', type: 'AMERICANO', category: 'MIX', level: 'C', date: '2026-12-01', location: 'JVT', capacity: 8, fees: 0, isActive: true, scoringMode: 'POINTS', scoringTarget: 16, isTestTournament: true };
function make(s, extra) {
  const r = E.runAction(s, ORG(s), 'createTournament', Object.assign({}, base, extra)); assert(r.ok, r.error); return r.tournament;
}
// players the organizer enters (mixed genders so a MIX americano can start)
function enrol(s, t, n) { players(s).slice(0, n).forEach(p => assert(E.runAction(s, ORG(s), 'addPlayerEntry', { tid: t.id, playerId: p.id }).ok)); }

function start(s, t) {
  const a = E.runAction(s, ORG(s), 'createAmericanoGroups', { tid: t.id, count: 1, size: 8, auto: true }); assert(a.ok, a.error);
  const g = E.runAction(s, ORG(s), 'generateMatches', { tid: t.id }); assert(g.ok, g.error);
}
test('a test tournament is an Americano with is_test flag (isTestTournament); other formats are refused', () => {
  const s = E.buildDemoState(), t = make(s);
  assert.strictEqual(t.isTestTournament, true); assert.strictEqual(E.typeLabel(t), 'Americano (Test Mode)');
  assert(!E.runAction(s, ORG(s), 'createTournament', Object.assign({}, base, { type: 'GROUP_STAGE', fixedPairs: true })).ok);
  const normal = make(s, { isTestTournament: false, name: 'Normal' }); assert.strictEqual(normal.isTestTournament, false);
  s.tournaments.forEach(x => assert.strictEqual(typeof x.isTestTournament, 'boolean'));
});
test('enrolment is locked for players and organizers-as-players; withdraw is blocked; the organizer can add players', () => {
  const s = E.buildDemoState(), t = make(s);
  assert.strictEqual(E.runAction(s, PL(s), 'enroll', { tid: t.id }).error, E.TEST_LOCK_MSG);
  assert(!E.isOpenForEnrollment(t));
  assert(E.runAction(s, ORG(s), 'addPlayerEntry', { tid: t.id, playerId: players(s)[0].id }).ok);
  assert(!E.runAction(s, PL(s, 0), 'withdraw', { tid: t.id }).ok);
  assert(E.runAction(s, ORG(s), 'registerAsPlayer', { tid: t.id }).ok);       // an organizer may enter himself
  assert(E.isEnrolled(s, t.id, players(s)[0].id));
});
test('no announcement is sent when a test tournament is created', () => {
  const s = E.buildDemoState(), before = s.alerts.length; make(s);
  assert(!s.alerts.slice(before).some(a => a.type === 'NEW_TOURNAMENT'));
});
test('visibility: hidden from lists and from players who were not entered; visible to organizers and assigned players', () => {
  const s = E.buildDemoState(), t = make(s); enrol(s, t, 1);
  const assigned = players(s)[0], other = players(s)[1];
  const ids = (viewer) => E.tournamentsByStatus(s, 'active', viewer).map(x => x.id);
  assert(!ids({ userId: other.id, role: 'player' }).includes(t.id));
  assert(ids({ userId: assigned.id, role: 'player' }).includes(t.id));
  assert(ids(ORG(s)).includes(t.id));
  assert(!E.tournamentVisible(s, t, other.id, 'player'));
  const cut = E.stripHiddenTests(s, other.id, 'player');
  assert(!cut.tournaments.some(x => x.id === t.id)); assert(!cut.teams.some(x => x.tournamentId === t.id));
  assert(E.stripHiddenTests(s, assigned.id, 'player').tournaments.some(x => x.id === t.id));
  assert.strictEqual(E.stripHiddenTests(s, ORG(s).userId, 'organizer'), s);
});
test('assigned players follow it like a normal Americano: groups, matches, My Games', () => {
  const s = E.buildDemoState(), t = make(s); enrol(s, t, 8);
  start(s, t);
  assert(E.matchesOf(s, t.id).length > 0);
  const u = players(s)[0].id, g = E.myGames(s, u);
  assert(g.groups.some(x => x.id === t.id));
  const m = E.myGameMatches(s, u, { kind: 'TOURNAMENT', id: t.id }); assert(m.ok);
});
test('deep delete removes every trace and reports the files to clean', () => {
  const s = E.buildDemoState(), keep = JSON.stringify(s.tournaments.map(x => x.id));
  const t = make(s, { imageUrl: PNG }); enrol(s, t, 8);
  start(s, t);
  assert(E.runAction(s, ORG(s), 'addMedia', { tid: t.id, uri: PNG }).ok);
  s.alerts.push({ id: 'zz', tournamentId: t.id, audience: 'PLAYER', title: 'x', body: '', createdAt: new Date().toISOString() });
  s.pairs.push({ id: 'pp', tournamentId: t.id });
  const r = E.runAction(s, ORG(s), 'deleteTournament', { id: t.id });
  assert(r.ok, r.error); assert(r.removed.matches > 0 && r.removed.teams === 8 && r.removed.media === 1);
  assert(r.files.imageUrl); assert.deepStrictEqual(E.tournamentLeftovers(s, t.id), []);
  assert.strictEqual(JSON.stringify(s.tournaments.map(x => x.id)), keep);
  assert(!E.myGames(s, players(s)[0].id).groups.some(x => x.id === t.id));
  assert(!E.runAction(s, PL(s), 'deleteTournament', { id: t.id }).ok);
  assert(!E.runAction(s, ORG(s), 'deleteTournament', { id: t.id }).ok);       // already gone
});
test('deleting a test tournament does not touch other tournaments or the players', () => {
  const s = E.buildDemoState(), snap = JSON.stringify({ t: s.tournaments, m: s.matches, tm: s.teams, p: s.players.length });
  const t = make(s); enrol(s, t, 4); E.runAction(s, ORG(s), 'deleteTournament', { id: t.id });
  assert.strictEqual(JSON.stringify({ t: s.tournaments, m: s.matches, tm: s.teams, p: s.players.length }), snap);
});
test('UI + backends: toggle, Create Game placeholder, columns, cleanup hooks', () => {
  assert(/Test Tournament \(Organizer Only\)/.test(rd('js/coach.js'))); assert(/name="isTestTournament"/.test(rd('js/coach.js')));
  assert(/createMatchButton/.test(rd('js/match.js')) && /UI\.createMatchButton\(\)/.test(rd('js/player.js')));   // the Create Game placeholder became the live Create Match button (v26c)
  assert(rd('supabase/functions/api/core.js').includes("'isTestTournament'")); assert(rd('apps-script/Code.template.gs').includes("['isTestTournament', 'b']"));
  assert(/isTestTournament/.test(rd('supabase/01_schema.sql')));
  assert(/removeTournamentFiles/.test(rd('supabase/functions/api/core.js'))); assert(/deleteTournamentFiles_/.test(rd('apps-script/Code.template.gs')));
});
console.log(passed + ' tests passed');
