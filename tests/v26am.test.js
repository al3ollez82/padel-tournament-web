// v26am: Top 8 -> Main Draw, Main/Plate selector, knockout recorder, hidden live buttons.
// (helpers copied from v26al)
// v26al: Overall Ranking tab, bracket map by Overall Ranking place (Ranked 1, Ranked 2 ...), knockout size from the map, recalculation on rule changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const ORG = { userId: 'org1', role: 'organizer' }, PLAYER = { userId: 'p1', role: 'player' };
console.log('v26am');
function world(nTeams, groups, extra) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  s.players.push({ id: 'org1', username: 'org', firstName: 'O', lastName: 'O', gender: 'MALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= nTeams * 2; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push(Object.assign({ id: 't', name: 'T', type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: nTeams, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'MAIN' }, extra || {}));
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  assert(E.createGroups(s, 't', groups).ok);
  return s;
}
const idx = id => Number(String(id).replace(/\D/g, ''));
/** the team with the lower number wins every group match; the margin depends on the match so the table has no ties */
function playGroups(s) {
  assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => { const homeWins = idx(m.homeTeamId) < idx(m.awayTeamId); const w = 6, l = i % 5; assert(E.recordResult(s, m.id, homeWins ? w : l, homeWins ? l : w).ok); });
}
const upd = (s, extra) => E.updateTournament(s, 't', Object.assign({}, E.tournamentById(s, 't'), extra));
const save = (s, map, ctx) => E.runAction(s, ctx || ORG, 'saveBracketMap', { tid: 't', map });

const REC = { userId: 'p3', role: 'player' };
function drawn(n, groups) { const s = world(n, groups); playGroups(s); assert(E.generateDraw(s, 't', {}).ok); ['MAIN', 'PLATE'].forEach(k => { if (E.hasDraw(s, 't', k)) assert(E.confirmBracket(s, 't', k).ok); }); return s; }
test('1. Top 8 of the Overall Ranking = Main Draw, everybody else = Plate Draw', () => {
  const s = world(12, 3); playGroups(s);
  const rows = E.overallRanking(s, 't'), plan = E.drawPlan(s, 't');
  assert.deepStrictEqual(plan.zones.MAIN, rows.slice(0, 8).map(r => r.teamId));
  assert.deepStrictEqual([...plan.zones.PLATE].sort(), rows.slice(8).map(r => r.teamId).sort());
  const ui = fs.readFileSync(path.join(__dirname, '..', 'js/ui.js'), 'utf8');
  assert(/r\.rank <= E\.MAIN_DRAW_SIZE/.test(ui) && E.MAIN_DRAW_SIZE === 8);
});
test('2. Main and Plate knockout selector exists in the coach and player views', () => {
  const root = path.join(__dirname, '..'), r = f => fs.readFileSync(root + '/js/' + f, 'utf8');
  assert(/UI\.drawSelector/.test(r('coach.js')) && /UI\.drawSelector/.test(r('player.js')));
  assert(/Main Knockout Draw/.test(r('ui.js')) && /Plate Knockout Draw/.test(r('ui.js')));
});
test('3. a recorder scores the knockout qualification round only, like a group organizer', () => {
  const s = drawn(12, 3);
  const qs = E.qualificationStage(s, 't', 'MAIN'); assert.strictEqual(qs, 'QUARTER');
  const qm = E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').find(m => !E.isBye(m));
  assert(!E.runAction(s, PLAYER, 'saveMatch', { matchId: qm.id, mode: 'finish', home: 6, away: 2 }).ok, 'a normal player cannot');
  assert(!E.runAction(s, REC, 'setKnockoutRecorder', { tid: 't', kind: 'MAIN', playerId: 'p3' }).ok, 'only organizers assign');
  assert(E.runAction(s, ORG, 'setKnockoutRecorder', { tid: 't', kind: 'MAIN', playerId: 'p3' }).ok);
  assert.strictEqual(E.koRecorderOf(E.tournamentById(s, 't'), 'MAIN'), 'p3');
  assert.strictEqual(E.koRecorderDraws(s, 'p3').length, 1);
  const pm = E.drawMatches(s, 't', 'PLATE').find(m => !E.isBye(m));
  if (pm) assert(!E.runAction(s, REC, 'saveMatch', { matchId: pm.id, mode: 'finish', home: 6, away: 2 }).ok, 'not the Plate draw');
  assert(E.runAction(s, REC, 'saveMatch', { matchId: qm.id, mode: 'finish', home: 6, away: 2 }).ok, 'recorder enters the result');
  assert(!E.runAction(s, REC, 'updateScore', { matchId: qm.id, home: 6, away: 3, finish: true }).ok, 'v26ap: the submitted result is locked for the recorder');
  assert(E.isPlayed(E.matchById(s, qm.id)));
  assert(E.runAction(s, ORG, 'setKnockoutRecorder', { tid: 't', kind: 'MAIN', playerId: '' }).ok);
  assert.strictEqual(E.koRecorderDraws(s, 'p3').length, 0);
});
test('4. Start match / +1 home / +1 away are hidden by CSS only; markup and backend stay', () => {
  const root = path.join(__dirname, '..'), ui = fs.readFileSync(root + '/js/ui.js', 'utf8'), css = fs.readFileSync(root + '/css/styles.css', 'utf8');
  assert(/data-act="bump"/.test(ui) && /value="live"/.test(ui) && /live-ctl/.test(ui));
  assert(/\.live-ctl\s*\{\s*display:\s*none\s*!important/.test(css));
  const s = drawn(12, 3), m = E.matchesOfStage(s, 't', 'QUARTER', 'MAIN').find(x => !E.isBye(x));
  assert(E.runAction(s, ORG, 'updateScore', { matchId: m.id, home: 1, away: 0 }).ok, 'live scoring still works');
});
