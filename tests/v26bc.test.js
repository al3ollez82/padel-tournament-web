'use strict';
// v26bc: a new ladies league season created from the form (no preset code) opens itself from the player dashboard.
// Before, "Ladies Beginner League Season 2" had code '' and the player's league page only accepted code LADIES,
// so its link fell back to the first ladies league: the closed old season.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
console.log('v26bc');

const ORG = { userId: 'admin', role: 'admin' };
function twoSeasons() {
  const s = E.buildDemoState({ visitors: true });
  const old = s.leagues.filter((l) => l.code === 'LADIES')[0];
  assert.ok(old, 'demo has the Ladies Beginners League');
  const pid = 'u20';
  assert.ok(s.leagueMembers.some((m) => m.leagueId === old.id && m.playerId === pid));
  assert.ok(E.runAction(s, ORG, 'cancelLeague', { id: old.id }).ok);   // "Mark as Closed / Finished"
  assert.strictEqual(E.leaguePhase(s, old, E.todayIso()), 'closed');
  const r = E.runAction(s, ORG, 'createLeague', { name: 'Ladies Beginner League Season 2', gender: 'FEMALE', startDate: E.addDays(E.todayIso(), 7), weeks: 6, totalGames: 4,
    weekday: 0, startTime: '19:00', endTime: '22:00', courtIds: ['c3', 'c4'] });
  assert.ok(r.ok, r.error);
  const s2 = r.league;
  assert.strictEqual(s2.code, '', 'a league made from the form has no preset code');
  const div = E.divisionsOfLeague(s, s2.id)[0];
  assert.ok(E.runAction(s, ORG, 'addLeagueMember', { leagueId: s2.id, divisionId: div.id, playerId: pid }).ok);
  return { s, old, s2, pid };
}

test('version is 26bc-1 or later', () => assert.ok(/^26b[c-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('isPlayerLeague: the LADIES preset and any ladies league count, a mixed league does not', () => {
  assert.strictEqual(E.isPlayerLeague({ code: 'LADIES', gender: 'FEMALE' }), true);
  assert.strictEqual(E.isPlayerLeague({ code: '', gender: 'FEMALE' }), true);
  assert.strictEqual(E.isPlayerLeague({ code: 'A', gender: 'MIXED' }), false);
  assert.strictEqual(E.isPlayerLeague({ code: '', gender: 'MIXED' }), false);
  assert.strictEqual(E.isPlayerLeague(null), false);
});

test('Season 2 shows on the dashboard cards with its own id, the closed season does not', () => {
  const { s, old, s2, pid } = twoSeasons();
  const cards = E.leagueCardsFor(s, pid).filter(E.isPlayerLeague);
  assert.deepStrictEqual(cards.map((c) => c.id), [s2.id]);
  assert.ok(!cards.some((c) => c.id === old.id));
  assert.strictEqual(cards[0].gender, 'FEMALE');
});

test('the league page list the link resolves against contains Season 2 (so ?league=<id> finds it, no fallback to the old season)', () => {
  const { s, old, s2, pid } = twoSeasons();
  const list = E.leagueStateFor(s, pid, 'player').leagues.filter(E.isPlayerLeague);
  assert.ok(list.some((x) => x.id === s2.id));
  assert.ok(list.some((x) => x.id === old.id), 'the old season stays reachable');
  // the page then asks for that league's dashboard by id
  const d = E.leagueDashboard(s, pid, { leagueId: s2.id });
  assert.strictEqual(d.league.id, s2.id);
  assert.strictEqual(d.league.name, 'Ladies Beginner League Season 2');
});

test('My Games lists Season 2 for the player', () => {
  const { s, s2, pid } = twoSeasons();
  assert.ok(E.myGames(s, pid).groups.some((g) => g.kind === 'LEAGUE' && g.id === s2.id));
});

test('a player only in a new ladies season (no LADIES code) can still open the league pages', () => {
  const s = E.buildDemoState();
  const r = E.runAction(s, ORG, 'createLeague', { name: 'Ladies Season X', gender: 'FEMALE', startDate: E.addDays(E.todayIso(), 7), weeks: 4, totalGames: 4, weekday: 0, startTime: '19:00', endTime: '22:00', courtIds: ['c3'] });
  assert.ok(r.ok, r.error);
  const pid = 'u_new_lady';
  s.players.push({ id: pid, username: 'newlady', firstName: 'New', lastName: 'Lady', gender: 'FEMALE', level: 'BEGINNER', role: 'player', approved: true });
  assert.ok(E.runAction(s, ORG, 'addLeagueMember', { leagueId: r.league.id, divisionId: E.divisionsOfLeague(s, r.league.id)[0].id, playerId: pid }).ok);
  assert.strictEqual(E.leagueOpenForPlayer(s, pid), true);
});

test('player screens use isPlayerLeague, and the league page defaults to the running season, not the closed one', () => {
  const lg = rd('js/league.js'), pl = rd('js/player.js');
  assert.ok(!/x\.code === 'LADIES'/.test(lg));
  assert.ok(!/\.code === 'LADIES'/.test(pl));
  assert.ok(/E\.isPlayerLeague\(x\)/.test(lg));
  assert.ok(/\(a\.status === 'closed'\) - \(b\.status === 'closed'\)/.test(lg));
});
