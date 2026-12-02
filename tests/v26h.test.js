// Run with: node tests/v26h.test.js   (Update 26h: the organizer switch for Create Match & View Matches, three ways to add a player, guests)
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const demo = () => E.buildDemoState({ visitors: true });
const day = (n) => E.addDays(E.todayIso(), n);
const ORG = { userId: 'u2', role: 'organizer' };
const PL = (id) => ({ userId: id, role: 'player' });
const mk = (s, extra) => Object.assign({ date: day(1), time: '20:00', courtId: s.courts[0].id, side: 'A' }, extra);

test('allow_players_create_match: boolean, defaults to off, read from stored text', () => {
  const s = E.emptyState();
  s.players.push({ id: 'a', firstName: 'A', lastName: 'A', role: 'organizer', allow_players_create_match: 'TRUE' }, { id: 'b', firstName: 'B', lastName: 'B' });
  E.normalise(s);
  assert.deepStrictEqual(s.players.map(p => p.allow_players_create_match), [true, false]);
  assert.strictEqual(E.allowPlayersCreateMatch(s), true);
  assert.strictEqual(E.allowPlayersCreateMatch(demo()), false);
});
test('organizers always see Create Match and View Matches; the switch never hides them', () => {
  const s = demo();
  [false, true].forEach(v => {
    assert(E.runAction(s, ORG, 'setAllowPlayersCreateMatch', { value: v }).ok);
    const a = E.accessFor(s, 'u2');
    assert.strictEqual(a.nav.createMatch, true); assert.strictEqual(a.nav.showMatches, true);
    assert(E.routeAllowed(a, 'matches', ['matches'])); assert(E.routeAllowed(a, 'match', ['match', 'new']));
    assert(E.runAction(s, ORG, 'createPlayerMatch', mk(s, { time: v ? '03:10' : '03:20' })).ok);
  });
});
test('the switch: OFF hides both buttons from JVT residents, ON shows them; a non-JVT player never gets them', () => {
  const s = demo();
  let r = E.accessFor(s, 'u1'); assert.strictEqual(r.nav.createMatch, false); assert.strictEqual(r.nav.showMatches, false);
  assert(!E.routeAllowed(r, 'matches', ['matches'])); assert.strictEqual(E.runAction(s, PL('u1'), 'createPlayerMatch', mk(s)).error, E.PLAYERS_CANNOT_CREATE_MSG);
  assert(E.runAction(s, ORG, 'setAllowPlayersCreateMatch', { value: true }).ok);
  r = E.accessFor(s, 'u1'); assert.strictEqual(r.nav.createMatch, true); assert.strictEqual(r.nav.showMatches, true);
  assert(E.routeAllowed(r, 'matches', ['matches'])); assert(E.routeAllowed(r, 'match', ['match', 'new']));
  const made = E.runAction(s, PL('u1'), 'createPlayerMatch', mk(s)); assert(made.ok, made.error);
  const ben = E.accessFor(s, 'u19'); assert.strictEqual(ben.nav.createMatch, false); assert(!E.routeAllowed(ben, 'matches', ['matches']));
  assert.strictEqual(E.runAction(s, PL('u19'), 'createPlayerMatch', mk(s, { time: '21:00' })).error, E.NON_JVT_CREATE_MSG);
  // turning it off again takes the buttons away at once (state is shared, so every device sees it on its next sync)
  assert(E.runAction(s, ORG, 'setAllowPlayersCreateMatch', { value: false }).ok);
  assert.strictEqual(E.accessFor(s, 'u1').nav.createMatch, false);
  assert.strictEqual(E.runAction(s, PL('u1'), 'createPlayerMatch', mk(s, { time: '22:00' })).error, E.PLAYERS_CANNOT_CREATE_MSG);
});
test('only an organizer flips the switch; it is one switch for all organizers, and a new organizer inherits it', () => {
  const s = demo();
  assert(!E.runAction(s, PL('u1'), 'setAllowPlayersCreateMatch', { value: true }).ok);
  assert.match(E.runAction(s, ORG, 'setAllowPlayersCreateMatch', {}).error, /Choose/);
  assert(E.runAction(s, ORG, 'setAllowPlayersCreateMatch', { value: true }).ok);
  s.players.filter(p => E.isOrganizerRole(p.role)).forEach(p => assert.strictEqual(p.allow_players_create_match, true));
  assert(E.runAction(s, ORG, 'addOrganizer', { playerId: 'u3' }).ok);
  assert.strictEqual(E.playerById(s, 'u3').allow_players_create_match, true);
  assert(E.runAction(s, ORG, 'setAllowPlayersCreateMatch', { value: false }).ok);
  assert.strictEqual(E.allowPlayersCreateMatch(s), false);
});
test('Option 1: search existing players by name or phone; the result carries the picture field and the residency status', () => {
  const s = demo();
  const byName = E.searchMatchPlayers(s, 'u2', 'maya', '').players; assert.strictEqual(byName[0].id, 'u1'); assert.strictEqual(byName[0].residency, 'JVT resident'); assert('photoUrl' in byName[0]);
  const ben = E.searchMatchPlayers(s, 'u2', 'carter', '').players[0]; assert.strictEqual(ben.residency, 'Non JVT'); assert.strictEqual(ben.nonJvtLabel, 'Non JVT');
  const phone = E.playerById(s, 'u1').phone.replace(/\D/g, '').slice(-6);
  assert(E.searchMatchPlayers(s, 'u2', phone, '').players.some(p => p.id === 'u1'));
  assert(E.searchMatchPlayers(s, 'u2', '', '').players.every(p => !('phone' in p)), 'no phone number is returned');
});
test('Option 2: search among Non JVT players only (is_jvt_resident = false)', () => {
  const s = demo();
  const list = E.searchMatchPlayers(s, 'u2', '', '', 'NONJVT').players;
  assert(list.length >= 2); list.forEach(p => { assert.strictEqual(p.nonJvt, true); assert.strictEqual(E.playerById(s, p.id).is_jvt_resident, false); });
  assert(!list.some(p => p.id === 'u1'));
  assert.deepStrictEqual(E.searchMatchPlayers(s, 'u2', 'maya', '', 'NONJVT').players, []);
  assert.strictEqual(E.searchMatchPlayers(s, 'u2', 'hana', '', 'NONJVT').players[0].id, 'u20');
  assert(!list.some(p => E.isOrganizerRole(E.playerById(s, p.id).role)), 'organizers are never listed as non-JVT');
});
test('a Non JVT player picked from the list shows "Non JVT" under the name in match details', () => {
  const s = demo();
  const r = E.runAction(s, ORG, 'createPlayerMatch', mk(s, { teamA: ['u3'], teamB: ['u19'] })); assert(r.ok, r.error);
  const v = E.matchView(s, r.match, ORG), ben = v.teamB[0];
  assert.strictEqual(ben.id, 'u19'); assert.strictEqual(ben.nonJvtLabel, 'Non JVT');
  assert.strictEqual(v.teamA.find(p => p.id === 'u3').nonJvtLabel, '');
});
test('Option 3: a name typed in by hand becomes a guest, treated as Non JVT, with "Non JVT" under the name', () => {
  const s = demo();
  const id = E.makeGuestId('  Sami   Al-Rashid '); assert(E.isGuestId(id)); assert.strictEqual(E.guestName(id), 'Sami Al-Rashid');
  assert.strictEqual(E.makeGuestId('   '), ''); assert.strictEqual(E.makeGuestId('<b>x</b>'.repeat(20)).length > 0, true);
  assert(E.guestName(E.makeGuestId('x'.repeat(90))).length <= E.GUEST_NAME_MAX);
  const r = E.runAction(s, ORG, 'createPlayerMatch', mk(s, { type: 'TEAM', teamA: [id], teamB: [] })); assert(r.ok, r.error);
  const v = E.matchView(s, r.match, ORG), g = v.teamA.find(p => p && p.id === id);
  assert(g, 'the guest fills a place'); assert.strictEqual(g.name, 'Sami Al-Rashid'); assert.strictEqual(g.nonJvt, true); assert.strictEqual(g.nonJvtLabel, 'Non JVT'); assert.strictEqual(g.guest, true);
  assert.strictEqual(g.photoUrl, ''); assert.strictEqual(g.short, 'Sami A.');
  // added later to an existing match, by the organizer; the same name twice is two guests, and a bad id is refused
  const m = E.runAction(s, ORG, 'createPlayerMatch', mk(s, { time: '21:30' })).match;
  assert(E.runAction(s, ORG, 'assignMatchPlayer', { id: m.id, playerId: E.makeGuestId('Sami'), side: 'B' }).ok);
  assert(E.runAction(s, ORG, 'assignMatchPlayer', { id: m.id, playerId: E.makeGuestId('Sami'), side: 'B' }).ok);
  assert.match(E.runAction(s, ORG, 'assignMatchPlayer', { id: m.id, playerId: 'guest:abc:', side: 'A' }).error, /name/);
  assert.match(E.runAction(s, ORG, 'assignMatchPlayer', { id: m.id, playerId: 'nobody', side: 'A' }).error, /not found/);
  // a plain player cannot add anybody to somebody else's match
  assert(!E.runAction(s, PL('u1'), 'assignMatchPlayer', { id: m.id, playerId: E.makeGuestId('Eve'), side: 'A' }).ok);
});
test('a resident can use all three options once the switch is on', () => {
  const s = demo(); E.runAction(s, ORG, 'setAllowPlayersCreateMatch', { value: true });
  const r = E.runAction(s, PL('u1'), 'createPlayerMatch', mk(s, { side: 'A', teamA: ['u3'], teamB: ['u20', E.makeGuestId('Walk In')] })); assert(r.ok, r.error);
  const v = E.matchView(s, r.match, PL('u1')); const all = v.teamA.concat(v.teamB);
  assert.deepStrictEqual(all.filter(p => p.nonJvt).map(p => p.name).sort(), ['Hana Kim', 'Walk In']);
  assert.strictEqual(v.status, 'ACTIVE');
});
test('guests have no account: no stats row, no alerts, results and history still work', () => {
  const s = demo(); const g = E.makeGuestId('Guest One');
  const r = E.runAction(s, ORG, 'createPlayerMatch', mk(s, { date: E.todayIso(), teamA: ['u3', g], teamB: ['u4', 'u5'], side: '' })); assert(r.ok, r.error);
  const alertsBefore = s.alerts.length;
  const sub = E.runAction(s, ORG, 'submitMatchResult', { id: r.match.id, sets: '6-4, 6-3' }); assert(sub.ok, sub.error);
  assert(!E.playerMatchTable(s).some(x => E.isGuestId(x.playerId)), 'no ranking row for a guest');
  assert(E.playerMatchStats(s, 'u3').wins >= 1);
  assert(!s.alerts.some(a => E.isGuestId(a.userId)), 'no alert addressed to a guest');
  assert(s.alerts.length > alertsBefore);
  assert.strictEqual(E.playerMatchesList(s, ORG, { q: 'guest one' }).length, 1, 'the match is found by the guest name');
});
test('the guest and switch actions are registered and exported', () => {
  assert.strictEqual(E.runAction(demo(), PL('u1'), 'setAllowPlayersCreateMatch', {}).error, 'Only organizers can do that.');
  ['allowPlayersCreateMatch', 'makeGuestId', 'isGuestId', 'guestName', 'guestPerson'].forEach(n => assert.strictEqual(typeof E[n], 'function', n));
});
test('v26l: the JVT tab lists residents only (organizers included), the Non-JVT tab non-residents only; the two never mix', () => {
  const s = demo();
  const jvt = E.searchMatchPlayers(s, 'u2', '', '', 'JVT').players, non = E.searchMatchPlayers(s, 'u2', '', '', 'NONJVT').players;
  assert(jvt.length > 10 && jvt.every(p => !p.nonJvt)); assert(non.length >= 2 && non.every(p => p.nonJvt));
  assert(!jvt.some(p => non.some(x => x.id === p.id)));
  assert.strictEqual(jvt.length + non.length, E.searchMatchPlayers(s, 'u2', '', '').players.length);
  assert.deepStrictEqual(E.searchMatchPlayers(s, 'u2', 'hana', '', 'JVT').players, []);
  assert.strictEqual(E.searchMatchPlayers(s, 'u2', 'maya', '', 'JVT').players[0].id, 'u1');
});
console.log(passed + ' passed' + (process.exitCode ? ', with failures' : ''));
