// Run with: node tests/v26q.test.js   (v26q: Americano matches = group buttons > round buttons > one round > one Save)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const ORG = { userId: 'org', role: 'organizer' };
function setup(n, groups) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }];
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', role: 'player', preferredSide: 'LEFT' });
  s.players.push({ id: 'org', username: 'org', firstName: 'O', lastName: 'O', role: 'organizer' });
  const t = E.createTournament(s, { type: 'AMERICANO', name: 'Am', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16 }).tournament;
  for (let i = 1; i <= n; i++) E.enroll(s, t.id, 'p' + i);
  assert(E.createAmericanoGroups(s, t.id, { count: groups, size: n / groups, auto: true }).ok);
  assert(E.generateMatches(s, t.id, false).ok);
  return { s, tid: t.id };
}
test('every group has its own numbered rounds; each round holds only its matches and each match is in exactly one round', () => {
  const { s, tid } = setup(16, 2), rs = E.americanoRounds(s, tid);
  E.groupsOf(s, tid).forEach(g => {
    const mine = rs.filter(r => r.groupId === g.id);
    assert.deepStrictEqual(mine.map(r => r.round), [1, 2, 3, 4, 5, 6, 7]);
    mine.forEach(r => { assert.strictEqual(r.count, 2); r.matchIds.forEach(id => assert.strictEqual(E.matchById(s, id).groupId, g.id)); });
  });
  const ids = rs.reduce((a, r) => a.concat(r.matchIds), []);
  assert.strictEqual(new Set(ids).size, ids.length); assert.strictEqual(ids.length, E.matchesOfStage(s, tid, 'GROUP').length);
});
test('Save Round: all-or-nothing, rounds in order, and a saved round of one group does not touch the other group', () => {
  const { s, tid } = setup(16, 2), [g1, g2] = E.groupsOf(s, tid), r1 = E.americanoRoundOf(s, tid, g1.id, 1);
  const sc = r1.matchIds.map(id => ({ matchId: id, home: 9, away: 7 }));
  assert(!E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: g1.id, round: 2, scores: sc }).ok, 'round 2 waits for round 1');
  assert(!E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: g1.id, round: 1, scores: sc.slice(1) }).ok, 'every score needed');
  assert(!E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: g1.id, round: 1, scores: sc.map((x, i) => i ? x : { ...x, away: 8 }) }).ok, 'must add up to 16');
  assert(r1.matchIds.every(id => !E.isPlayed(E.matchById(s, id))));
  assert(E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: g1.id, round: 1, scores: sc }).ok);
  assert(E.americanoRoundOf(s, tid, g1.id, 2).open && E.americanoRoundOf(s, tid, g1.id, 1).saved);
  assert(E.americanoRoundOf(s, tid, g2.id, 1).open && !E.americanoRoundOf(s, tid, g2.id, 1).saved, 'the other group is untouched');
});
test('UI: group buttons, round buttons, one round shown, league layout, one Save, no per-match save', () => {
  const co = read('js/coach.js'), css = read('css/styles.css');
  assert(/am-groupbar/.test(co) && /lg-roundbar/.test(co) && /group: g\.id, round: ''/.test(co), 'group buttons reset the round');
  assert(/function roundsHtml/.test(co) && /roundCard\(s, t, sel/.test(co), 'only the selected round is drawn');
  assert(/UI\.scoreStack\(/.test(co) && /data-role="am-save"/.test(co) && !/data-act="am-save-match"/.test(co));
  assert((co.match(/type="submit"[^>]*data-role="am-save"/g) || []).length === 1);
  assert(/@media \(max-width: 640px\)[\s\S]*am-groupbar/.test(css));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
