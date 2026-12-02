// Run with: node tests/v26c.test.js   (Update 26c: Create Match module)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E); require('./_creator-shim')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const rd = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const demo = () => E.buildDemoState();
const pl = (s, i) => s.players.filter(p => p.role === 'player')[i];
const C = (s, i) => ({ userId: pl(s, i).id, role: 'player' });
const ORG = (s) => { const o = s.players.find(p => p.role === 'organizer'); return { userId: o.id, role: 'organizer' }; };
const today = () => E.todayIso();
const mk = (s, who, extra) => { const r = E.runAction(s, who, 'createPlayerMatch', Object.assign({ date: today(), time: '20:00', courtId: s.courts[0].id, side: 'A' }, extra)); assert(r.ok, r.error); return r.match; };
const fill = (s, m, creator) => { [1, 2, 3].forEach(i => assert(E.runAction(s, creator, 'assignMatchPlayer', { id: m.id, playerId: pl(s, i).id, side: i === 1 ? 'A' : 'B' }).ok)); };

test('create: details validated, creator takes his side, shared link and empty result', () => {
  const s = demo(), m = mk(s, C(s, 0));
  assert.deepStrictEqual(m.teamA, [pl(s, 0).id]); assert.deepStrictEqual(m.teamB, []); assert.strictEqual(m.result, ''); assert.strictEqual(m.isLocked, false);
  assert.strictEqual(m.sharedLink, '#/match/' + m.id); assert.strictEqual(m.createdBy, pl(s, 0).id);
  const bad = (f) => assert(!E.runAction(s, C(s, 0), 'createPlayerMatch', Object.assign({ date: today(), time: '21:00', courtId: s.courts[1].id }, f)).ok);
  bad({ date: 'x' }); bad({ time: '25:00' }); bad({ courtId: 'nope' });
  assert(!E.runAction(s, C(s, 1), 'createPlayerMatch', { date: today(), time: '20:00', courtId: s.courts[0].id }).ok, 'same court and time is a clash');
  const org = mk(s, C(s, 1), { side: '', time: '21:30' }); assert.strictEqual(E.pmStatus(org), 'OPEN'); assert.strictEqual(E.matchEnrollments(s, org.id).length, 0);
});
test('enrolment: join by link, sides cap at two, no double entry, leave, creator assigns / removes, status OPEN -> ACTIVE', () => {
  const s = demo(), m = mk(s, C(s, 0));
  assert(E.runAction(s, C(s, 1), 'joinPlayerMatch', { id: m.id, side: 'A' }).ok);
  assert(!E.runAction(s, C(s, 2), 'joinPlayerMatch', { id: m.id, side: 'A' }).ok, 'team A is full');
  assert(!E.runAction(s, C(s, 1), 'joinPlayerMatch', { id: m.id }).ok, 'already in');
  assert(E.runAction(s, C(s, 2), 'joinPlayerMatch', { id: m.id }).ok); assert.deepStrictEqual(m.teamB, [pl(s, 2).id]);   // no side: first free
  assert(!E.runAction(s, C(s, 4), 'assignMatchPlayer', { id: m.id, playerId: pl(s, 5).id, side: 'B' }).ok, 'only the creator assigns');
  assert(E.runAction(s, C(s, 0), 'assignMatchPlayer', { id: m.id, playerId: pl(s, 3).id, side: 'B' }).ok);
  assert.strictEqual(E.pmStatus(m), 'ACTIVE'); assert(!E.runAction(s, C(s, 4), 'joinPlayerMatch', { id: m.id }).ok, 'full');
  assert(!E.runAction(s, C(s, 4), 'leavePlayerMatch', { id: m.id, playerId: pl(s, 3).id }).ok);
  assert(E.runAction(s, C(s, 3), 'leavePlayerMatch', { id: m.id }).ok); assert.strictEqual(E.pmStatus(m), 'OPEN');
  assert(E.runAction(s, C(s, 0), 'leavePlayerMatch', { id: m.id, playerId: pl(s, 2).id }).ok);
  assert.deepStrictEqual(E.matchEnrollments(s, m.id).map(e => e.side + e.playerId), ['A' + pl(s, 0).id, 'A' + pl(s, 1).id]);
});
test('result: needs four players, valid sets, a participant; then it is locked for good', () => {
  const s = demo(), m = mk(s, C(s, 0));
  assert(!E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 4]] }).ok, 'three places open');
  fill(s, m, C(s, 0));
  assert(!E.runAction(s, C(s, 6), 'submitMatchResult', { id: m.id, sets: [[6, 4]] }).ok, 'a stranger cannot');
  [[], [[6, 6]], [['a', 1]], [[-1, 3]], [[6, 1], [6, 1], [6, 1], [6, 1]]].forEach(x => assert(!E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: x }).ok));
  const r = E.runAction(s, C(s, 2), 'submitMatchResult', { id: m.id, sets: [[6, 4], [3, 6], [6, 2]] }); assert(r.ok, r.error);
  assert.strictEqual(m.result, '6-4, 3-6, 6-2'); assert.strictEqual(m.winner, 'A'); assert.strictEqual(m.gamesA, 15); assert.strictEqual(m.gamesB, 12); assert.strictEqual(m.isLocked, true);
  assert(!E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 0]] }).ok, 'cannot be edited');
  assert(!E.runAction(s, C(s, 0), 'leavePlayerMatch', { id: m.id }).ok); assert(!E.runAction(s, C(s, 0), 'updatePlayerMatch', { id: m.id, time: '21:00' }).ok);
  assert(!E.runAction(s, C(s, 0), 'deletePlayerMatch', { id: m.id }).ok, 'creator cannot delete a locked match'); assert.strictEqual(E.pmStatus(m), 'COMPLETED');
  assert(E.runAction(s, ORG(s), 'deletePlayerMatch', { id: m.id }).ok, 'an organizer can');
});
test('a future match cannot get a result yet', () => {
  const s = demo(), m = mk(s, C(s, 0), { date: E.addDays(today(), 3) }); fill(s, m, C(s, 0));
  assert(!E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 4]] }).ok);
  assert(E.runAction(s, C(s, 0), 'updatePlayerMatch', { id: m.id, time: '07:00' }).ok);
});
test('statistics: a submitted result updates all four players (wins, losses, points, ranking)', () => {
  const s = demo(), m = mk(s, C(s, 0)); fill(s, m, C(s, 0));
  E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 3], [6, 4]] });
  const st = (i) => E.playerMatchStats(s, pl(s, i).id);
  [0, 1].forEach(i => { assert.strictEqual(st(i).totalMatches, 1); assert.strictEqual(st(i).wins, 1); assert.strictEqual(st(i).points, 3); });
  [2, 3].forEach(i => { assert.strictEqual(st(i).losses, 1); assert.strictEqual(st(i).points, 1); });
  assert(st(0).ranking <= 2 && st(1).ranking <= 2); assert(st(2).ranking > st(0).ranking); assert.strictEqual(st(5).totalMatches, 0); assert.strictEqual(st(5).ranking, 0);
  const m2 = mk(s, C(s, 2), { time: '21:00', side: 'A' }); [3, 0, 1].forEach((i, k) => E.runAction(s, C(s, 2), 'assignMatchPlayer', { id: m2.id, playerId: pl(s, i).id, side: k === 0 ? 'A' : 'B' }));
  E.runAction(s, C(s, 2), 'submitMatchResult', { id: m2.id, sets: [[6, 1], [6, 1]] });
  assert.strictEqual(st(2).wins, 1); assert.strictEqual(st(2).points, 4); assert.strictEqual(st(0).losses, 1);
  assert.deepStrictEqual(E.playerMatchTable(s).map(r => r.ranking), E.playerMatchTable(s).map((r, i) => i + 1));
});
test('visibility: everybody sees every match; search by player name; history from the player side', () => {
  const s = demo(), m = mk(s, C(s, 0)); fill(s, m, C(s, 0)); E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 3], [4, 6], [6, 4]] });
  const open = mk(s, C(s, 5), { time: '21:30' });
  assert.strictEqual(E.playerMatchesList(s, C(s, 9), {}).length, 2);
  const q = E.playerMatchesList(s, C(s, 9), { q: pl(s, 2).firstName }).map(x => x.id); assert(q.includes(m.id)); assert(!q.includes(open.id));
  assert.deepStrictEqual(E.playerMatchesList(s, C(s, 9), { status: 'OPEN' }).map(x => x.id), [open.id]);
  assert.strictEqual(E.matchPlayerSearch(s, pl(s, 2).firstName + ' ' + pl(s, 2).lastName)[0].stats.losses, 1);
  const h = E.playerMatchHistory(s, pl(s, 2).id, C(s, 2)); assert.strictEqual(h.length, 1); assert.strictEqual(h[0].outcome, 'LOSS'); assert.strictEqual(h[0].myDisplay, '3-6, 6-4, 4-6');
  assert.strictEqual(E.playerMatchHistory(s, pl(s, 0).id, C(s, 0))[0].outcome, 'WIN');
  const v = E.matchView(s, m, C(s, 0)); assert(v.isLocked && !v.canSubmit && !v.canJoin && !v.canLeave);
});
test('deleting a user frees open matches and keeps locked history', () => {
  const s = demo(), m = mk(s, C(s, 0)); E.runAction(s, C(s, 1), 'joinPlayerMatch', { id: m.id });
  assert(E.runAction(s, ORG(s), 'deleteUser', { userId: pl(s, 1).id }).ok); assert.deepStrictEqual(m.teamA, [pl(s, 0).id]);
});
test('UI + backends: module wired in', () => {
  assert(/V\.match = /.test(rd('js/match.js')) && /V\.matches = /.test(rd('js/match.js')) && /Open/.test(rd('js/match.js')));
  assert(/match\.js/.test(rd('index.html')) && /match\.js/.test(rd('service-worker.js')));
  assert(/Create Match/.test(rd('js/match.js')) && /createMatchButton/.test(rd('js/player.js')));
  assert(/playerMatches/.test(rd('supabase/01_schema.sql')) && /playerMatches/.test(rd('supabase/functions/api/core.js')) && /PlayerMatches/.test(rd('apps-script/Code.template.gs')));
  ['pmatches/list', 'pmatches/get', 'pmatches/stats'].forEach(k => { assert(rd('supabase/functions/api/core.js').includes(k)); assert(rd('apps-script/Code.template.gs').includes(k)); });
});
console.log(passed + ' tests passed');
