// Run with: node tests/v26d.test.js   (Update 26d: player pop-up, singles, History tab, result blocks, invite flow)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E); require('./_creator-shim')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const rd = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const demo = () => E.buildDemoState();
const pl = (s, i) => s.players.filter(p => p.role === 'player')[i];
const C = (s, i) => ({ userId: pl(s, i).id, role: 'player' });
const today = () => E.todayIso();
const mk = (s, who, extra) => { const r = E.runAction(s, who, 'createPlayerMatch', Object.assign({ date: today(), time: '20:00', courtId: s.courts[0].id, side: 'A' }, extra)); assert(r.ok, r.error); return r.match; };

test('singles: one a side, ACTIVE when two are in, no third player', () => {
  const s = demo(), m = mk(s, C(s, 0), { type: 'INDIVIDUAL' });
  assert.strictEqual(m.type, 'INDIVIDUAL'); assert.strictEqual(E.pmStatus(m), 'OPEN');
  assert(E.runAction(s, C(s, 1), 'joinPlayerMatch', { id: m.id }).ok); assert.strictEqual(E.pmStatus(m), 'ACTIVE');
  assert(!E.runAction(s, C(s, 2), 'joinPlayerMatch', { id: m.id }).ok);
  assert.strictEqual(E.matchView(s, m, C(s, 0)).size, 1);
});
test('result: up to three sets become blocks, winner/loser ids recorded, singles and doubles', () => {
  const s = demo(), m = mk(s, C(s, 0), { type: 'INDIVIDUAL' });
  E.runAction(s, C(s, 1), 'joinPlayerMatch', { id: m.id });
  assert(!E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 1], [6, 1], [6, 1], [6, 1]] }).ok, 'four sets');
  assert(E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 2], [4, 6], [6, 3]] }).ok);
  assert.deepStrictEqual(m.resultBlocks, ['6-2', '4-6', '6-3']); assert.strictEqual(m.winnerId, pl(s, 0).id); assert.strictEqual(m.loserId, pl(s, 1).id);
  const mine = E.matchView(s, m, C(s, 0)).blocks.map(b => b.outcome), theirs = E.matchView(s, m, C(s, 1)).blocks.map(b => b.outcome);
  assert.deepStrictEqual(mine, ['WIN', 'LOSS', 'WIN']); assert.deepStrictEqual(theirs, ['LOSS', 'WIN', 'LOSS']);
  const d = mk(s, C(s, 2), { time: '21:00' });
  [3, 4].forEach((i, k) => E.runAction(s, C(s, 2), 'assignMatchPlayer', { id: d.id, playerId: pl(s, i).id, side: k ? 'B' : 'A' }));
  E.runAction(s, C(s, 2), 'assignMatchPlayer', { id: d.id, playerId: pl(s, 5).id, side: 'B' });
  assert(E.runAction(s, C(s, 2), 'submitMatchResult', { id: d.id, sets: [[6, 4]] }).ok);
  assert.strictEqual(d.winnerId.split(',').length, 2); assert.strictEqual(d.loserId.split(',').length, 2);
});
test('history rows: type filter and shape', () => {
  const s = demo(), m = mk(s, C(s, 0), { type: 'INDIVIDUAL' });
  E.runAction(s, C(s, 1), 'joinPlayerMatch', { id: m.id }); E.runAction(s, C(s, 0), 'submitMatchResult', { id: m.id, sets: [[6, 0]] });
  const ind = E.matchHistoryRows(s, { type: 'INDIVIDUAL' }); assert.strictEqual(ind.length, 1); assert.strictEqual(ind[0].type, 'individual');
  assert(['matchId', 'result', 'resultBlocks', 'winnerId', 'loserId'].every(k => k in ind[0]));
  assert.strictEqual(E.matchHistoryRows(s, { type: 'TEAM' }).every(r => r.type === 'team'), true);
});
test('player search: name and phone, excludes members, never returns a phone', () => {
  const s = demo(), m = mk(s, C(s, 0)), o = pl(s, 3);
  const byName = E.searchMatchPlayers(s, pl(s, 0).id, o.firstName, m.id); assert(byName.ok && byName.players.some(p => p.id === o.id));
  const digits = o.phone.replace(/\D/g, '').slice(-5), byPhone = E.searchMatchPlayers(s, pl(s, 0).id, digits, m.id);
  assert(byPhone.players.some(p => p.id === o.id));
  assert(!E.searchMatchPlayers(s, pl(s, 0).id, pl(s, 0).firstName, m.id).players.some(p => p.id === pl(s, 0).id), 'already in the match');
  assert(!JSON.stringify(byPhone).includes(o.phone), 'no phone in the reply');
  assert.strictEqual(E.searchMatchPlayers(s, pl(s, 0).id, 'zzzzqq', m.id).players.length, 0);
});
test('invite: public basics only; unknown id fails', () => {
  const s = demo(), m = mk(s, C(s, 0)), r = E.matchInvite(s, m.id);
  assert(r.ok); assert.strictEqual(r.invite.openPlaces, 3); assert(!JSON.stringify(r).includes(pl(s, 0).phone));
  assert(!E.matchInvite(s, 'nope').ok);
});
test('structure: popup, History tab, invite redirect, no old picker', () => {
  const m = rd('js/match.js'), p = rd('js/player.js'), a = rd('js/app.js');
  assert(/pk-back/.test(m) && /pk-list/.test(m)); assert(/Individual Matches/.test(p)); assert(/padel_return/.test(a) && /#\/register/.test(a));
  assert(/pmatches\/players/.test(rd('supabase/functions/api/core.js')) && /pmatchesPlayers_/.test(rd('apps-script/Code.template.gs')));
});
console.log(`\n${passed} passed`);
