'use strict';
// v26bb: Statistics / Facts for old and closed events, in History, for everyone who can open the event there
// (the players who took part included). Read only: the same results the History page already lists.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const E = require('../js/engine.js');
const P = require('../js/stats.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
console.log('v26bb');

test('version is 26bb-1 or later', () => assert.ok(/^26b[b-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('a closed tournament gets its full Statistics / Facts, champion included', () => {
  const s = E.buildDemoState(), t = E.tournamentById(s, 't_past');
  assert.ok(E.isClosed(t));
  const r = P.forTournament(E, s, t.id, {});
  assert.ok(r.hasData);
  assert.strictEqual(r.matchesFinished, E.matchesOf(s, t.id).filter((m) => E.isPlayed(m) && E.hasScore(m) && !E.isBye(m)).length);
  const champ = r.sections.performance.filter((x) => x.key === 'champion')[0], o = E.bracketOutcome(s, t, 'MAIN');
  assert.strictEqual(champ.holder, E.teamName(s, o.winnerTeamId));
});

test('a player who took part sees the closed tournament in History, and its facts from the state they are sent', () => {
  const s = E.buildDemoState(), t = E.tournamentById(s, 't_past'), team = E.teamsOf(s, t.id)[0], pid = team.playerIds[0];
  assert.ok(E.historyDetail(s, { userId: pid, role: 'player' }, 'tournament', t.id).ok);
  const seen = E.stripHiddenPlayers(E.stripHiddenTests(s, pid, 'player'), pid, 'player');
  assert.strictEqual(P.forTournament(E, seen, t.id, {}).matchesFinished, P.forTournament(E, s, t.id, {}).matchesFinished);
});

test('a closed league keeps its facts for the players who played it', () => {
  const s = E.buildDemoState(), l = s.leagues[0];
  assert.ok(E.runAction(s, { userId: 'admin', role: 'admin' }, 'closeLeague', { leagueId: l.id }).ok);
  const pid = s.leagueMembers.filter((m) => m.leagueId === l.id)[0].playerId, seen = Object.assign({}, s, E.leagueStateFor(s, pid, 'player'));
  const r = P.forLeague(E, seen, l.id, {});
  assert.ok(r.hasData);
  assert.strictEqual(r.sections.performance.filter((x) => x.key === 'champion')[0].title, 'League Champion');
});

test('History: Summary / Statistics / Facts switch on a closed event, and a link from My history', () => {
  const p = rd('js/player.js');
  assert.ok(/\['', 'Summary'\], \['stats', 'Statistics \/ Facts'\]/.test(p));
  assert.ok(/UI\.factsForLeague\(S\.state, id, \[uid\(\)\]\)/.test(p) && /UI\.factsForTournament\(S\.state, id, myFactIds\(S\.state, id\)\)/.test(p));
  assert.ok(/function factsLink\(kind, ev\)/.test(p) && /factsLink\('tournament', t\)/.test(p) && /factsLink\('league', l\)/.test(p));
  assert.ok(/'&tab=stats'/.test(p));
});
