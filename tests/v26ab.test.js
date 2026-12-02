// v26ab: dashboards show only active + coming events; closed events live in a searchable History.
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let n = 0;
function test(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const U = id => ({ userId: id, role: 'player' }), ORG = { userId: 'org', role: 'organizer' };
console.log('v26ab');
test('lifecycle: coming -> active -> closed, from the start date and the stored status', () => {
  const s = E.buildDemoState(), by = id => E.tournamentById(s, id);
  assert.strictEqual(E.tournamentPhase(by('t_open'), undefined, s), 'coming');
  assert.strictEqual(E.tournamentPhase(by('t_amer'), undefined, s), 'active');
  assert.strictEqual(E.tournamentPhase(by('t_past'), undefined, s), 'closed');
  assert.strictEqual(E.tournamentPhase(by('t_live'), undefined, s), 'active', 'future date but matches already played = running');
  const t = by('t_open'); assert.strictEqual(E.tournamentPhase(t, E.addDays(t.date, 1), s), 'active', 'the start date passes');
  assert.strictEqual(E.leaguePhase(s, s.leagues[0]), 'active');
  const l = Object.assign({}, s.leagues[0], { id: 'lx', startDate: E.addDays(E.todayIso(), 20), status: 'active' }); s.leagues.push(l);
  assert.strictEqual(E.leaguePhase(s, l), 'coming'); l.status = 'closed'; assert.strictEqual(E.leaguePhase(s, l), 'closed');
  assert.strictEqual(E.inHistory(s, by('t_past'), 'tournament'), true); assert.strictEqual(E.inHistory(s, by('t_open'), 'tournament'), false);
});
test('dashboard lists: only active and coming; closed tournaments and leagues are gone', () => {
  const s = E.buildDemoState();
  const a = E.activeTournaments(s, U('u1'));
  assert.deepStrictEqual(a.active.map(x => x.id).sort(), ['t_amer', 't_live']); assert.deepStrictEqual(a.coming.map(x => x.id).sort(), ['t_ocup', 't_open']);
  assert(![].concat(a.active, a.coming).some(x => x.status === 'closed' || x.inHistory));
  const o = E.activeTournaments(s, ORG); assert(!o.active.concat(o.coming).some(x => x.id === 't_past'), 'the organizer dashboard hides it too');
  assert(E.tournamentsByStatus(s, 'active', U('u1')).every(t => !E.isClosed(t)));
  s.leagues.push({ id: 'lc', name: 'Old League', startDate: '2026-01-01', status: 'closed', weeks: 4, gender: 'MIXED', weekday: 1, startTime: '19:00', endTime: '21:00', code: '' });
  const lg = E.activeLeagues(s); assert(!lg.active.concat(lg.coming).some(x => x.id === 'lc'));
  assert(!E.leagueCardsFor(s, 'u1').some(x => x.id === 'lc'));
});
test('closed events leave partner, registration and reminder screens', () => {
  const s = E.buildDemoState(), tp = E.tournamentById(s, 't_past');
  assert(!E.requestTabs(s, 'u1').some(x => x.tid === 't_past'));
  assert(!E.incomingPartnerRequests(s, 'u1').some(x => x.tid === 't_past'));
  const r = E.runAction(s, U('u7'), 'enroll', { tid: 't_past' }); assert(!r.ok);
  E.runAction(s, ORG, 'setActive', { tid: 't_open', active: true });
  s.alerts.push({ id: 'zz1', audience: 'PLAYER', userId: 'u1', kind: 'STATUS', title: 'x', body: 'y', at: new Date().toISOString().slice(0, 19) + 'Z', isRead: false, tournamentId: 't_past', matchId: '' });
  s.alerts.push({ id: 'zz2', audience: 'PLAYER', userId: 'u1', kind: 'STATUS', title: 'x', body: 'y', at: new Date().toISOString().slice(0, 19) + 'Z', isRead: false, tournamentId: 't_open', matchId: '' });
  const al = E.alertsFor(s, 'u1'); assert(!al.some(a => a.id === 'zz1') && al.some(a => a.id === 'zz2'), 'alerts of closed events are hidden');
  assert(tp.isActive === false);
});
test('History: every closed event, with champion, runner-up and the search filters', () => {
  const s = E.buildDemoState();
  s.leagues.push({ id: 'lc', name: 'Winter League', startDate: '2026-01-10', status: 'closed', weeks: 4, gender: 'FEMALE', weekday: 1, startTime: '19:00', endTime: '21:00', code: 'LADIES' });
  const all = E.closedHistory(s, U('u1'), {}); assert.deepStrictEqual(all.items.map(x => x.name).sort(), ['Autumn Classic', 'Winter League']);
  const t = all.items.find(x => x.id === 't_past'); assert.strictEqual(t.champion, 'Lucia Ferrer & Diego Marin'); assert.strictEqual(t.runnerUp, 'Maya Haddad & Omar Kader');      // v26ak: the group table (not the profile ranking) orders the teams, so the demo bracket is seeded the other way round assert.strictEqual(t.mine, true); assert(t.themeLabel);
  const f = (o) => E.closedHistory(s, U('u1'), o).items.map(x => x.name);
  assert.deepStrictEqual(f({ kind: 'league' }), ['Winter League']); assert.deepStrictEqual(f({ kind: 'tournament' }), ['Autumn Classic']);
  assert.deepStrictEqual(f({ q: 'autumn' }), ['Autumn Classic']); assert.deepStrictEqual(f({ name: 'winter' }), ['Winter League']);
  assert.deepStrictEqual(f({ q: 'omar' }), ['Autumn Classic'], 'champion'); assert.deepStrictEqual(f({ champion: 'diego' }), ['Autumn Classic'], 'runner-up');
  var pastDate = s.tournaments.find(function (t) { return t.id === 't_past'; }).date; assert.deepStrictEqual(f({ date: pastDate.slice(0, 7) }), ['Autumn Classic']); assert.deepStrictEqual(f({ date: pastDate }), ['Autumn Classic']); assert.deepStrictEqual(f({ date: '1999-01' }), []);
  assert.deepStrictEqual(f({ from: '2026-01-01', to: '2026-02-01' }), ['Winter League']);
  assert.deepStrictEqual(f({ category: 'LADIES' }), ['Winter League']); assert.deepStrictEqual(f({ q: 'zzz' }), []);
  assert.deepStrictEqual(f({ q: 'ladies league' }), ['Winter League']);
});
test('History detail: results, rankings, teams, match scores, theme and media', () => {
  const s = E.buildDemoState(), d = E.historyDetail(s, U('u1'), 'tournament', 't_past');
  assert(d.ok); assert.strictEqual(d.result.champion, 'Lucia Ferrer & Diego Marin'); assert.strictEqual(d.result.draws.length, 2);
  assert(d.rankings.length && d.rankings[0].rows[0].rank === 1); assert(d.teams.length >= 4); assert(d.matches.length && /\d – \d/.test(d.matches[0].score));
  assert(d.themeLabel); assert(d.media.length >= 1 && d.media[0].url);
  assert(!E.historyDetail(s, U('u1'), 'tournament', 't_open').ok, 'an open tournament is not in History');
  assert(!E.historyDetail(s, U('u1'), 'league', s.leagues[0].id).ok, 'a running league is not in History');
});
test('status transition: closing moves a tournament out of the dashboard into History', () => {
  const s = E.buildDemoState();
  assert(E.activeTournaments(s, U('u1')).coming.some(x => x.id === 't_open'));
  const r = E.runAction(s, ORG, 'finishTournament', { tid: 't_open' }); assert(r.ok, r.error);
  assert(!E.activeTournaments(s, U('u1')).coming.some(x => x.id === 't_open')); assert(E.closedHistory(s, U('u1'), {}).items.some(x => x.id === 't_open'));
  assert.strictEqual(E.tournamentById(s, 't_open').status, 'closed'); assert.strictEqual(E.inHistory(s, E.tournamentById(s, 't_open'), 'tournament'), true);
});
test('test tournaments stay hidden from History for players', () => {
  const s = E.buildDemoState(); const t = E.tournamentById(s, 't_past'); t.isTestTournament = true;
  assert(!E.closedHistory(s, U('u1'), {}).items.some(x => x.id === 't_past') || s.teams.some(tm => tm.tournamentId === 't_past' && tm.playerIds.includes('u1')));
  assert(E.closedHistory(s, ORG, {}).items.some(x => x.id === 't_past'));
});
console.log(n + ' passed');
