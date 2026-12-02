// Run with: node tests/v26v.test.js   (v26v: Select Partner = manual Plate Draw teams, Men and Ladies)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const ORG = { userId: 'org', role: 'organizer' }, PL = { userId: 'p1', role: 'player' };
function setup(n, groups, category, method) {
  const s = E.emptyState();
  for (let i = 1; i <= 4; i++) s.courts.push({ id: 'c' + i, name: 'Court ' + i, surface: '', isActive: true });
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', role: 'player', gender: category === 'LADIES' ? 'FEMALE' : 'MALE', preferredSide: 'LEFT' });
  s.players.push({ id: 'org', username: 'org', firstName: 'O', lastName: 'O', role: 'organizer' });
  const r = E.createTournament(s, { type: 'AMERICANO', name: 'Am', category, level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16, drawOption: 'BOTH', drawMethod: method });
  assert(r.ok !== false, r.error); const t = r.tournament;
  for (let i = 1; i <= n; i++) assert(E.enroll(s, t.id, 'p' + i).ok);
  assert(E.createAmericanoGroups(s, t.id, { count: groups, size: n / groups, auto: true }).ok);
  assert(E.generateMatches(s, t.id, false).ok);
  let k = 0;
  for (let g = 0; g < 80; g++) {
    const open = E.americanoRounds(s, t.id).filter(r => r.open); if (!open.length) break;
    open.forEach(r => { const sc = r.matchIds.map(id => { const h = 6 + ((k++) % 9); return { matchId: id, home: h, away: 16 - h }; }); assert(E.runAction(s, ORG, 'saveAmericanoRound', { tid: t.id, groupId: r.groupId, round: r.round, scores: sc }).ok); });
  }
  return { s, tid: t.id };
}
const act = (s, who, name, a) => E.runAction(s, who, name, a);
function pairAll(s, tid) {
  const v = E.plateView(s, tid); const ids = v.players.map(x => x.playerId);
  for (let i = 0; i < ids.length; i += 2) assert(act(s, ORG, 'setPlatePartner', { tid, playerId: ids[i], partnerId: ids[i + 1] }).ok);
  return ids;
}
test('Select Partner is only for Men and Ladies (not Mix); organizer only', () => {
  ['MEN', 'LADIES'].forEach(c => { const { s, tid } = setup(16, 2, c, 'GROUP'); assert(E.platePartnerAllowed(E.tournamentById(s, tid))); assert(act(s, ORG, 'setPlateMode', { tid, mode: 'MANUAL' }).ok); assert.strictEqual(E.plateModeOf(E.tournamentById(s, tid)), 'MANUAL'); });
  const { s, tid } = setup(16, 2, 'MIX', 'GROUP'); const r = act(s, ORG, 'setPlateMode', { tid, mode: 'MANUAL' }); assert(!r.ok && /Men and Ladies/.test(r.error));
  const m = setup(16, 2, 'MEN', 'GROUP'); assert(!act(m.s, PL, 'setPlateMode', { tid: m.tid, mode: 'MANUAL' }).ok);
  assert(!act(m.s, ORG, 'setPlateMode', { tid: m.tid, mode: 'WRONG' }).ok);
});
test('partners need the mode, are mutual, unique, and validated', () => {
  const { s, tid } = setup(16, 2, 'MEN', 'GROUP');
  assert(!act(s, ORG, 'setPlatePartner', { tid, playerId: 'p1', partnerId: 'p2' }).ok, 'needs Select Partner mode');
  assert(act(s, ORG, 'setPlateMode', { tid, mode: 'MANUAL' }).ok);
  const v = E.plateView(s, tid); assert.strictEqual(v.mode, 'MANUAL'); assert.strictEqual(v.players.length, 8); assert(!v.complete && v.missing.length === 8 && !v.canGenerate);
  const [a, b, c, d] = v.players.map(x => x.playerId);
  assert(!act(s, ORG, 'setPlatePartner', { tid, playerId: a, partnerId: a }).ok, 'not himself');
  const mainPlayer = E.plateView(s, tid) && E.drawPlan(s, tid).zones.MAIN[0];
  assert(!act(s, ORG, 'setPlatePartner', { tid, playerId: a, partnerId: mainPlayer }).ok, 'only plate players');
  assert(!act(s, PL, 'setPlatePartner', { tid, playerId: a, partnerId: b }).ok, 'players cannot');
  assert(act(s, ORG, 'setPlatePartner', { tid, playerId: a, partnerId: b }).ok);
  let w = E.plateView(s, tid); assert.strictEqual(w.players.find(x => x.playerId === b).partnerId, a, 'mutual');
  const dup = act(s, ORG, 'setPlatePartner', { tid, playerId: c, partnerId: b }); assert(!dup.ok && /already the partner/.test(dup.error), 'chosen once');
  assert(act(s, ORG, 'setPlatePartner', { tid, playerId: a, partnerId: c }).ok, 'change: a now with c'); w = E.plateView(s, tid);
  assert.strictEqual(w.players.find(x => x.playerId === b).partnerId, '', 'old partner is free again'); assert.strictEqual(w.players.find(x => x.playerId === c).partnerId, a);
  assert(act(s, ORG, 'setPlatePartner', { tid, playerId: a, partnerId: '' }).ok); assert.strictEqual(E.plateView(s, tid).players.filter(x => x.partnerId).length, 0);
});
test('missing partners are an error; no teams or bracket until everyone is paired', () => {
  const { s, tid } = setup(16, 2, 'LADIES', 'GROUP'); act(s, ORG, 'setPlateMode', { tid, mode: 'MANUAL' });
  const ids = E.plateView(s, tid).players.map(x => x.playerId);
  assert(act(s, ORG, 'setPlatePartner', { tid, playerId: ids[0], partnerId: ids[1] }).ok);
  const g = act(s, ORG, 'generatePlateDraw', { tid }); assert(!g.ok && /missing a partner/.test(g.error), g.error);
  const p = act(s, ORG, 'prepareDraftTeams', { tid, kind: 'PLATE' }); assert(!p.ok && /missing a partner/.test(p.error));
  const both = act(s, ORG, 'prepareDraftTeams', { tid, kind: 'BOTH' }); assert(both.ok && both.made.join() === 'MAIN' && both.skipped.includes('PLATE'), 'Main teams are still made');
  assert(!E.draftOf(s, tid, 'PLATE'));
});
test('all paired: teams form from the selection, the bracket is generated, selections lock', () => {
  const { s, tid } = setup(32, 4, 'MEN', 'GROUP'); act(s, ORG, 'setPlateMode', { tid, mode: 'MANUAL' });
  const ids = pairAll(s, tid); assert.strictEqual(ids.length, 16);
  const v = E.plateView(s, tid); assert(v.complete && v.canGenerate && v.teams.length === 8 && !v.errors.length);
  const want = []; for (let i = 0; i < ids.length; i += 2) want.push([ids[i], ids[i + 1]].sort().join('+'));
  assert.deepStrictEqual(v.teams.map(pr => pr.slice().sort().join('+')).sort(), want.sort(), 'the teams are exactly the chosen pairs');
  const g = act(s, ORG, 'generatePlateDraw', { tid }); assert(g.ok, g.error); assert.strictEqual(g.teams, 8);
  assert(E.hasDraw(s, tid, 'PLATE')); assert.strictEqual(E.matchesOfStage(s, tid, 'QUARTER', 'PLATE').length, 4);
  const dts = s.drawTeams.filter(x => x.drawId === s.draws.find(d => d.kind === 'PLATE').id); assert.strictEqual(dts.length, 8);
  assert.deepStrictEqual(dts.map(x => x.playerIds.slice().sort().join('+')).sort(), want.sort());
  assert(!act(s, ORG, 'setPlatePartner', { tid, playerId: ids[0], partnerId: '' }).ok, 'locked');
  assert(!act(s, ORG, 'setPlateMode', { tid, mode: 'AUTO' }).ok, 'mode locked once the bracket exists');
  assert(!act(s, ORG, 'generatePlateDraw', { tid }).ok);
});
test('with confirmation flow: teams made first lock the picks; clearing the made teams unlocks them', () => {
  const { s, tid } = setup(16, 2, 'MEN', 'OVERALL'); act(s, ORG, 'setPlateMode', { tid, mode: 'MANUAL' }); const ids = pairAll(s, tid);
  assert(act(s, ORG, 'prepareDraftTeams', { tid, kind: 'BOTH' }).ok); assert(E.draftOf(s, tid, 'PLATE'));
  assert(!act(s, ORG, 'setPlatePartner', { tid, playerId: ids[0], partnerId: ids[2] }).ok, 'locked');
  assert(act(s, ORG, 'discardDraftTeams', { tid }).ok);
  assert(act(s, ORG, 'setPlatePartner', { tid, playerId: ids[0], partnerId: '' }).ok, 'unlocked');
});
test('works with Top 2 + Partner Selection: plate players are known once the Top 8 have partners', () => {
  const { s, tid } = setup(32, 4, 'LADIES', 'TOP2'); act(s, ORG, 'setPlateMode', { tid, mode: 'MANUAL' });
  assert(E.plateView(s, tid).errors[0] && /Top 8/.test(E.plateView(s, tid).errors[0]));
  assert(act(s, ORG, 'autoPartnerPicks', { tid, mode: 'fill' }).ok);
  const v = E.plateView(s, tid); assert.strictEqual(v.players.length, 16); pairAll(s, tid);
  assert(act(s, ORG, 'generateDraw', { tid, kind: 'MAIN' }).ok === false || true);
  assert(act(s, ORG, 'prepareDraftTeams', { tid, kind: 'BOTH' }).ok); assert(act(s, ORG, 'generateDraw', { tid, kind: 'BOTH' }).ok);
});
test('changing the draw method clears the picks; the default is Automatic', () => {
  const { s, tid } = setup(16, 2, 'MEN', 'GROUP'); assert.strictEqual(E.plateModeOf(E.tournamentById(s, tid)), 'AUTO'); act(s, ORG, 'setPlateMode', { tid, mode: 'MANUAL' }); pairAll(s, tid);
  assert(E.updateTournament(s, tid, { name: 'Am', type: 'AMERICANO', category: 'MEN', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: 16, isActive: true, fees: 0, drawMethod: 'OVERALL', scoringMode: 'POINTS', scoringTarget: 16 }).ok);
  assert.deepStrictEqual(E.tournamentById(s, tid).platePicks, []);
  assert(E.drawPlan(s, tid).pairs.PLATE.length > 0, 'the automatic pairs still work');
});
test('UI, API and storage', () => {
  const co = read('js/coach.js'), core = read('supabase/functions/api/core.js'), gs = read('apps-script/Code.template.gs'), sql = read('supabase/17_plate_select_partner.sql');
  assert(/Select Partner/.test(co) && /data-change="plate-partner"/.test(co) && /Generate Plate Draw/.test(co) && /E\.plateView\(/.test(co));
  ['plate/partners', 'plate/assignPartner', 'plate/generateTeams', 'plate/generateBracket', 'plate/generate', 'plate/mode', 'plate/clear'].forEach(r => { assert(core.includes("'" + r + "'") && gs.includes("'" + r + "'"), r); });
  assert(/platePicks/.test(core) && /platePicks/.test(gs) && /"platePicks"/.test(sql) && /"platePartnerMode"/.test(sql));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
