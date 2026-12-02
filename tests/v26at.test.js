// v26at: fixed ranks in the Overall Ranking (special exception for one tournament).
const assert = require('assert'), fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26at');
function world() {
  const s = E.emptyState(), n = 16;
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }];
  s.players.push({ id: 'org1', username: 'org', firstName: 'O', lastName: 'O', gender: 'MALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= n * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push({ id: 't', name: 'T', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: n, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN', type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM' });
  for (let i = 0; i < n; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', 4).ok); assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach(m => { const h = Number(m.homeTeamId.slice(2)) < Number(m.awayTeamId.slice(2)); assert(E.recordResult(s, m.id, h ? 9 : 7, h ? 7 : 9).ok); });
  return s;
}
const ids = s => E.overallRanking(s, 't').map(r => r.teamId);
test('1. two teams fixed at 13 and 14; everybody else keeps the normal order', () => {
  const s = world(), normal = ids(s);
  const a = normal[2], b = normal[5];                                   // two teams from the top, forced to the bottom
  assert(E.runAction(s, ORG, 'setRankOverride', { tid: 't', teamId: a, rank: 13 }).ok);
  assert(E.runAction(s, ORG, 'setRankOverride', { tid: 't', teamId: b, rank: 14 }).ok);
  const rows = E.overallRanking(s, 't');
  assert.strictEqual(rows[12].teamId, a); assert.strictEqual(rows[13].teamId, b);
  assert.strictEqual(rows[12].rank, 13); assert.strictEqual(rows[13].rank, 14);
  assert(rows[12].rankOverride && rows[13].rankOverride && rows.filter(r => r.rankOverride).length === 2);
  assert.deepStrictEqual(rows.map(r => r.teamId).filter(x => x !== a && x !== b), normal.filter(x => x !== a && x !== b), 'the others keep their relative order');
  assert.deepStrictEqual(rows.map(r => r.rank), rows.map((r, i) => i + 1));
});
test('2. validation, clearing, organizers only, other tournaments untouched', () => {
  const s = world(), normal = ids(s);
  assert(!E.runAction(s, PLAYER, 'setRankOverride', { tid: 't', teamId: normal[0], rank: 13 }).ok);
  assert(!E.runAction(s, ORG, 'setRankOverride', { tid: 't', teamId: normal[0], rank: 99 }).ok);
  assert(!E.runAction(s, ORG, 'setRankOverride', { tid: 't', teamId: 'nope', rank: 3 }).ok);
  assert(E.runAction(s, ORG, 'setRankOverride', { tid: 't', teamId: normal[0], rank: 13 }).ok);
  assert(!E.runAction(s, ORG, 'setRankOverride', { tid: 't', teamId: normal[1], rank: 13 }).ok, 'two teams cannot share a fixed rank');
  assert(E.runAction(s, ORG, 'setRankOverride', { tid: 't', teamId: normal[0], rank: '' }).ok);
  assert.deepStrictEqual(ids(s), normal, 'cleared = back to the calculated ranking');
  assert.strictEqual(E.tournamentById(s, 't').rankOverrides, '');
});
test('3. the bracket map / draft brackets use the fixed ranks', () => {
  const s = world(), normal = ids(s);
  const a = normal[0];
  assert(E.runAction(s, ORG, 'setRankOverride', { tid: 't', teamId: a, rank: 13 }).ok);
  const top8 = E.overallRanking(s, 't').slice(0, 8).map(r => r.teamId);
  assert(top8.indexOf(a) < 0, 'a team fixed at 13 is no longer in the Top 8');
  const plan = E.drawPlan(s, 't');
  if (plan && plan.zones) assert(plan.zones.MAIN.indexOf(a) < 0, 'and not in the Main Draw');
});
test('4. screens, columns and version', () => {
  const root = path.join(__dirname, '..');
  assert(/rankOverride/.test(fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8')) && /rank-override/.test(fs.readFileSync(path.join(root, 'js/coach.js'), 'utf8')));
  assert(/'rankOverrides'/.test(fs.readFileSync(path.join(root, 'supabase/functions/api/core.js'), 'utf8')) && /rankOverrides/.test(fs.readFileSync(path.join(root, 'apps-script/Code.template.gs'), 'utf8')));
});
