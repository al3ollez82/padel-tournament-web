// v26aj: group matches in start-time order, one group at a time.
const assert = require('assert');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
console.log('v26aj');
function world(n, groups, courts) {
  const s = E.emptyState();
  s.courts = []; for (let i = 1; i <= courts; i++) s.courts.push({ id: 'c' + i, name: 'Court ' + i, surface: '', isActive: true });
  for (let i = 1; i <= n * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push({ id: 't', name: 'T', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: n, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' });
  for (let i = 0; i < n; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok); assert(E.generateGroupMatches(s, 't').ok);
  return s;
}
const sorted = l => l.every((m, i) => !i || (l[i - 1].date + ' ' + (l[i - 1].time || '99:99')) <= (m.date + ' ' + (m.time || '99:99')));
test('1. stored matches and every group list are in start-time order', () => {
  const s = world(12, 3, 2);
  assert(sorted(E.matchesOf(s, 't').filter(m => m.stage === 'GROUP')), 'stored order');
  E.groupsOf(s, 't').forEach(g => assert(sorted(E.matchesOfGroup(s, g.id)), g.name));
});
test('1. a later group start time puts that group\'s matches later; the order follows the clock, not the group order', () => {
  const s = world(8, 2, 2); const [a, b] = E.groupsOf(s, 't');
  const ORG = { userId: 'o', role: 'organizer' };
  assert(E.runAction(s, ORG, 'setGroupSchedule', { tid: 't', groupId: a.id, courtIds: ['c1'], fromTime: '20:00', roundMinutes: 30 }).ok);
  assert(E.runAction(s, ORG, 'setGroupSchedule', { tid: 't', groupId: b.id, courtIds: ['c2'], fromTime: '18:00', roundMinutes: 30 }).ok);
  assert(E.matchesOfGroup(s, a.id)[0].time >= '20:00'); assert.strictEqual(E.matchesOfGroup(s, b.id)[0].time, '18:00');
  assert(sorted(E.sortedMatches(s, 't')));
});
