// Run with: node tests/v26r.test.js   (v26r: group court + time, group organizer, all active tournaments, live logic, grouped lists, square score boxes)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const ORG = { userId: 'org', role: 'organizer' };
function setup(n, groups) {
  const s = E.emptyState();
  for (let i = 1; i <= 3; i++) s.courts.push({ id: 'c' + i, name: 'Court ' + i, surface: '', isActive: true });
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', role: 'player', preferredSide: 'LEFT' });
  s.players.push({ id: 'org', username: 'org', firstName: 'O', lastName: 'O', role: 'organizer' });
  s.players.push({ id: 'guest', username: 'guest', firstName: 'G', lastName: 'Q', role: 'player' });
  const t = E.createTournament(s, { type: 'AMERICANO', name: 'Am', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16 }).tournament;
  for (let i = 1; i <= n; i++) E.enroll(s, t.id, 'p' + i);
  assert(E.createAmericanoGroups(s, t.id, { count: groups, size: n / groups, auto: true }).ok);
  assert(E.generateMatches(s, t.id, false).ok);
  return { s, tid: t.id };
}
const times = (s, g, r) => E.americanoRoundOf(s, g.tournamentId, g.id, r).matchIds.map(id => E.matchById(s, id).time);
test('group court + start time: rounds start 7:00, 7:30, 8:00 and the group court applies to the whole group', () => {
  const { s, tid } = setup(8, 2), [gA, gB] = E.groupsOf(s, tid);
  const beforeB = JSON.stringify(E.matchesOfStage(s, tid, 'GROUP').filter(m => m.groupId === gB.id).map(m => [m.time, m.courtId]));
  const r = E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtId: 'c1', startTime: '07:00', roundMinutes: 30 });
  assert(r.ok, r.error);
  assert.deepStrictEqual([1, 2, 3].map(n => times(s, gA, n)[0]), ['07:00', '07:30', '08:00']);
  E.matchesOfStage(s, tid, 'GROUP').filter(m => m.groupId === gA.id).forEach(m => assert(m.courtId));
  assert.strictEqual(E.americanoRoundOf(s, tid, gA.id, 1).matchIds.map(id => E.matchById(s, id).courtId)[0], 'c1');
  assert.strictEqual(JSON.stringify(E.matchesOfStage(s, tid, 'GROUP').filter(m => m.groupId === gB.id).map(m => [m.time, m.courtId])), beforeB, 'other group untouched');
  assert(E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gB.id, courtId: 'c2', startTime: '08:15', roundMinutes: 20 }).ok);
  assert.deepStrictEqual([1, 2].map(n => times(s, gB, n)[0]), ['08:15', '08:35']);
});
test('a court changed by hand on one match survives a new group schedule; bad input is refused', () => {
  const { s, tid } = setup(8, 2), [gA] = E.groupsOf(s, tid);
  E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtId: 'c1', startTime: '07:00', roundMinutes: 30 });
  const m = E.matchById(s, E.americanoRoundOf(s, tid, gA.id, 2).matchIds[0]);
  E.assignCourt(s, m.id, 'c3');
  E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtId: 'c1', startTime: '09:00', roundMinutes: 45 });
  assert.strictEqual(m.courtId, 'c3'); assert.strictEqual(m.time, '09:45');
  for (const bad of [{ startTime: '25:00' }, { startTime: '7am' }, { roundMinutes: 1 }, { roundMinutes: 999 }, { courtId: 'nope' }])
    assert(!E.runAction(s, ORG, 'setGroupSchedule', Object.assign({ tid, groupId: gA.id }, bad)).ok, JSON.stringify(bad));
  assert(!E.runAction(s, { userId: 'p1', role: 'player' }, 'setGroupSchedule', { tid, groupId: gA.id, startTime: '10:00' }).ok, 'players cannot');
});
test('group organizer: any registered user scores only their own group; main organizer scores all', () => {
  const { s, tid } = setup(8, 2), [gA, gB] = E.groupsOf(s, tid);
  assert(!E.runAction(s, ORG, 'setGroupOrganizer', { tid, groupId: gA.id, playerId: 'ghost' }).ok);
  assert(E.runAction(s, ORG, 'setGroupOrganizer', { tid, groupId: gA.id, playerId: 'guest' }).ok, 'a non-enrolled user is allowed');
  const GO = { userId: 'guest', role: 'player' };
  const sc = (g, r) => E.americanoRoundOf(s, tid, g.id, r).matchIds.map(id => ({ matchId: id, home: 9, away: 7 }));
  assert(!E.runAction(s, GO, 'saveAmericanoRound', { tid, groupId: gB.id, round: 1, scores: sc(gB, 1) }).ok, 'other group refused');
  assert(E.runAction(s, GO, 'saveAmericanoRound', { tid, groupId: gA.id, round: 1, scores: sc(gA, 1) }).ok, 'own group allowed');
  assert(E.runAction(s, GO, 'unlockAmericanoRound', { tid, groupId: gA.id, round: 1 }).ok, 'may correct own round');
  assert(!E.runAction(s, GO, 'setGroupSchedule', { tid, groupId: gA.id, startTime: '10:00' }).ok, 'cannot change schedule');
  assert(!E.runAction(s, GO, 'setGroupOrganizer', { tid, groupId: gA.id, playerId: 'p1' }).ok, 'cannot reassign');
  assert(E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: gB.id, round: 1, scores: sc(gB, 1) }).ok, 'main organizer scores any group');
  assert.strictEqual(E.groupOrganizerGroups(s, 'guest').length, 1);
  assert(E.tournamentVisible(s, { isTestTournament: true, id: tid }, 'guest', 'player'));
});
test('every active tournament is visible to every player; closed ones are not in the active list', () => {
  const { s, tid } = setup(8, 2);
  const t2 = E.createTournament(s, { type: 'AMERICANO', name: 'Other', level: 'ADVANCED', date: '2026-11-05', location: 'L', capacity: 8, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16 }).tournament;
  const V = { userId: 'guest', role: 'player' };
  assert.deepStrictEqual(E.tournamentsByStatus(s, 'active', V).map(t => t.id).sort(), [tid, t2.id].sort());
  E.tournamentById(s, t2.id).status = 'closed';
  const act = E.tournamentsByStatus(s, 'active', V).map(t => t.id);
  assert(act.includes(tid) && !act.includes(t2.id));
  assert(E.tournamentsByStatus(s, 'closed', V).some(t => t.id === t2.id));
});
test('Live Now = not finished and (LIVE, or scheduled time reached today); finished matches disappear; Up Next / All are grouped by group name', () => {
  const { s, tid } = setup(8, 2), [gA, gB] = E.groupsOf(s, tid);
  const ms = E.matchesOfStage(s, tid, 'GROUP');
  const [a, b, c] = ms;
  a.date = '2026-11-01'; a.time = '07:00'; b.date = '2026-11-01'; b.time = '09:00'; c.date = '2026-11-02'; c.time = '07:00';
  assert(E.isLiveNow(a, '2026-11-01T07:10'));
  assert(!E.isLiveNow(b, '2026-11-01T07:10'), 'not yet started');
  assert(!E.isLiveNow(c, '2026-11-01T07:10'), 'another day');
  a.status = 'FINISHED'; assert(!E.isLiveNow(a, '2026-11-01T07:10'), 'finished disappears');
  a.status = 'SCHEDULED'; b.status = 'LIVE'; assert(E.isLiveNow(b, '2026-11-01T07:10'), 'LIVE status counts');
  const lm = E.liveMatches(s, tid);
  assert(Array.isArray(lm.upcomingByGroup) && Array.isArray(lm.allByGroup));
  assert.deepStrictEqual(lm.allByGroup.map(x => x.name), [gA.name, gB.name].sort());
  assert.strictEqual(lm.allByGroup.reduce((n, x) => n + x.matches.length, 0), lm.all.length);
});
test('UI: group setup form, grouped Live/Up Next/All, square mobile score boxes, SQL', () => {
  const co = read('js/coach.js'), pl = read('js/player.js'), css = read('css/styles.css');
  assert(/group-setup/.test(co) && /setGroupSchedule/.test(co) && /setGroupOrganizer/.test(co));
  assert(/upcomingByGroup|groupedMatches/.test(pl) && /allByGroup|groupedMatches/.test(pl) && /Running Now/.test(pl));
  assert(/\.score-stack \.input \{ width: 56px; height: 56px/.test(css), 'square boxes');
  assert(!/\.score-stack \.input \{ width: 100%/.test(css), 'no full-width bars on phones');
  const sql13 = read('supabase/13_group_schedule.sql'), sql11 = read('supabase/11_americano_rounds.sql');
  assert(/"organizerId"/.test(sql13) && /set_group_schedule/.test(sql13) && /americano_assert_group_scorer\(g\."organizerId"/.test(sql11));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
