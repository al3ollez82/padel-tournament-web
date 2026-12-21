'use strict';
// v26au: AI prompt-file scheduling and draw generation (engine side: validation, preview, approval-gated apply)
const assert = require('assert');
const E = require('../js/engine.js');
let n = 0; const t = (name, fn) => { fn(); n++; };
function seed(withResults) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', isActive: true }, { id: 'c2', name: 'Court 2', isActive: true }];
  s.players.push({ id: 'org1', username: 'o', firstName: 'O', lastName: 'O', role: 'organizer' });
  for (let i = 1; i <= 24; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'C', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  s.tournaments.push({ id: 't', name: 'T', level: 'C', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: 12, isActive: true, fees: 0, stage: 'REGISTRATION', drawOption: 'BOTH', type: 'GROUP_STAGE', category: 'MEN', enrollmentType: 'TEAM' });
  for (let i = 0; i < 12; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026' });
  E.createGroups(s, 't', 3);
  if (withResults) { E.generateGroupMatches(s, 't'); E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => E.recordResult(s, m.id, 9, i % 3)); }
  return s;
}
const nm = (s, id) => E.teamName(s, id);
function roundRobin(s) {      // a conflict-free plan taken from the standard generator run on a copy
  const c = JSON.parse(JSON.stringify(s)); E.generateGroupMatches(c, 't', false);
  const cn = (id) => (c.courts.filter((x) => x.id === id)[0] || {}).name;
  return E.matchesOfStage(c, 't', 'GROUP').map((m) => ({ home: nm(c, m.homeTeamId), away: nm(c, m.awayTeamId), time: m.time, court: cn(m.courtId) }));
}

t('schedule: a valid plan is accepted and saved as the group matches', () => {
  const s = seed(false), plan = { summary: 'ok', matches: roundRobin(s) };
  const c = E.aiScheduleCheck(s, 't', plan);
  assert.ok(c.ok, c.errors.join('|')); assert.strictEqual(c.matches.length, 18);
  const r = E.runAction(s, { userId: 'org1', role: 'organizer' }, 'applyAiSchedule', { tid: 't', plan });
  assert.ok(r.ok, r.error);
  const ms = E.matchesOfStage(s, 't', 'GROUP');
  assert.strictEqual(ms.length, 18); assert.ok(ms.every((m) => m.groupId && m.courtId && m.time));
});
t('schedule: names are mapped (order, case, single player) and reported; unknown teams are refused', () => {
  const s = seed(false), rr = roundRobin(s), g = E.groupsOf(s, 't')[0];
  const a = E.teamName(s, g.teamIds[0]).split(' & ').reverse().join(' / ').toUpperCase();
  const plan = { matches: rr.map((m) => Object.assign({}, m)) }; plan.matches[0].home = a;
  const c = E.aiScheduleCheck(s, 't', plan);
  assert.ok(c.ok, c.errors.join('|')); assert.ok(c.mapped.length >= 1 && c.mapped[0].to === nm(s, g.teamIds[0]));
  plan.matches[1].home = 'Nobody Real & Ghost Team';
  const d = E.aiScheduleCheck(s, 't', plan);
  assert.ok(!d.ok && d.unknown.length === 1 && /not an enrolled team/.test(d.errors[0]));
  assert.strictEqual(E.runAction(s, { userId: 'org1', role: 'organizer' }, 'applyAiSchedule', { tid: 't', plan }).ok, false);
  assert.strictEqual(E.matchesOfStage(s, 't', 'GROUP').length, 0);
});
t('schedule: court and team double-booking are errors; rest and missing pairs are warnings', () => {
  const s = seed(false), rr = roundRobin(s);
  const p1 = { matches: rr.map((m) => Object.assign({}, m)) }; p1.matches[1].court = p1.matches[0].court; p1.matches[1].time = p1.matches[0].time;
  assert.ok(E.aiScheduleCheck(s, 't', p1).errors.some((e) => /overlaps/.test(e)));
  const g = E.groupsOf(s, 't')[0], x = [g.teamIds[0], g.teamIds[1]], y = [g.teamIds[0], g.teamIds[2]];
  const p2 = { matches: [{ home: nm(s, x[0]), away: nm(s, x[1]), time: '10:00', court: 'Court 1' }, { home: nm(s, y[0]), away: nm(s, y[1]), time: '10:30', court: 'Court 2' }] };
  assert.ok(E.aiScheduleCheck(s, 't', p2).errors.some((e) => /booked twice/.test(e)));
  const p3 = { constraints: { minRestMinutes: 20 }, matches: [{ home: nm(s, x[0]), away: nm(s, x[1]), time: '10:00', court: 'Court 1' }, { home: nm(s, y[0]), away: nm(s, y[1]), time: '11:10', court: 'Court 2' }] };
  const c3 = E.aiScheduleCheck(s, 't', p3);
  assert.ok(c3.ok && c3.warnings.some((w) => /less than 20 min rest/.test(w)) && c3.warnings.some((w) => /not scheduled/.test(w)));
  const other = E.groupsOf(s, 't')[1];
  const p4 = { matches: [{ home: nm(s, x[0]), away: nm(s, other.teamIds[0]), time: '10:00', court: 'Court 1' }] };
  assert.ok(E.aiScheduleCheck(s, 't', p4).errors.some((e) => /different groups/.test(e)));
  const p5 = { matches: [{ home: nm(s, x[0]), away: nm(s, x[1]), time: '25:00', court: 'Court 1' }] };
  assert.ok(!E.aiScheduleCheck(s, 't', p5).ok);
  const p6 = { matches: [{ home: nm(s, x[0]), away: nm(s, x[1]), time: '10:00', court: 'Centre' }] };
  assert.ok(E.aiScheduleCheck(s, 't', p6).errors.some((e) => /does not exist/.test(e)));
});
t('schedule: refused for players or once results exist; organizers only', () => {
  const s = seed(false), plan = { matches: roundRobin(s) };
  assert.strictEqual(E.runAction(s, { userId: 'p1', role: 'player' }, 'applyAiSchedule', { tid: 't', plan }).ok, false);
  const r = seed(true);
  assert.ok(!E.aiScheduleCheck(r, 't', { matches: roundRobin(r) }).ok);
});
t('prompt + parsing: only real participants are sent; fenced JSON is parsed', () => {
  const s = seed(false), p = E.aiBuildPrompt(s, 't', 'SCHEDULE', 'Group A first.');
  assert.ok(p.user.includes(nm(s, 'tm0')) && p.user.includes('Court 2') && p.user.includes('Group A first.'));
  assert.ok(/Never invent/.test(p.system));
  assert.deepStrictEqual(E.aiParsePlan('Here:\n```json\n{"matches":[1]}\n```'), { matches: [1] });
  assert.strictEqual(E.aiParsePlan('no json'), null);
});
t('draw: refused before the groups are finished', () => {
  const s = seed(false);
  const c = E.aiDrawCheck(s, 't', { map: { MAIN: { size: 8, slots: ['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8'] } } });
  assert.ok(!c.ok && /Finish every group match/.test(c.errors[0]));
});
t('draw: map by team name / rank, schedule on the courts, preview does not save, apply saves', () => {
  const s = seed(true), rank = E.overallRanking(s, 't'), top = (i) => nm(s, rank[i].teamId);
  const plan = {
    map: { MAIN: { size: 8, slots: [top(0), top(7), top(3), top(4), top(1), top(6), '#3', 'Rank 6'] }, PLATE: { size: 4, slots: ['#9', '#12', '#10', '#11'] } },
    schedule: [{ draw: 'MAIN', stage: 'SEMI', match: 1, time: '18:00', court: 'Court 1' }, { draw: 'MAIN', stage: 'SEMI', match: 2, time: '18:00', court: 'Court 2' },
      { draw: 'MAIN', stage: 'FINAL', match: 1, time: '20:00', court: 'Court 1' }, { draw: 'MAIN', stage: 'QUARTER', match: 1, time: '15:00', court: 'Court 1' }]
  };
  const before = JSON.stringify(s.matches), c = E.aiDrawCheck(s, 't', plan);
  assert.ok(c.ok, c.errors.join('|'));
  assert.strictEqual(JSON.stringify(s.matches), before);
  const q = c.matches.filter((m) => m.draw === 'MAIN' && m.stage === 'QUARTER');
  assert.strictEqual(q.length, 4); assert.strictEqual(q[0].home, top(0)); assert.strictEqual(q[0].away, top(7)); assert.strictEqual(q[1].home, top(3));
  const r = E.runAction(s, { userId: 'org1', role: 'organizer' }, 'applyAiDraw', { tid: 't', plan });
  assert.ok(r.ok, r.error);
  const fin = E.drawMatches(s, 't', 'MAIN').filter((m) => m.stage === 'FINAL')[0];
  assert.strictEqual(fin.time, '20:00'); assert.strictEqual(fin.courtId, 'c1');
  assert.strictEqual(E.drawMatches(s, 't', 'MAIN').filter((m) => m.stage === 'SEMI').every((m) => m.time === '18:00'), true);
});
t('draw: unknown team, duplicate team, double-booked court, final before semis are errors', () => {
  const s = seed(true), rank = E.overallRanking(s, 't'), top = (i) => nm(s, rank[i].teamId);
  const base = () => ({ map: { MAIN: { size: 4, slots: [top(0), top(3), top(1), top(2)] } } });
  let p = base(); p.map.MAIN.slots[1] = 'Ghost & Phantom';
  assert.ok(E.aiDrawCheck(s, 't', p).errors.some((e) => /not an enrolled team/.test(e)));
  p = base(); p.map.MAIN.slots[1] = top(0);
  assert.ok(E.aiDrawCheck(s, 't', p).errors.some((e) => /placed twice/.test(e)));
  p = base(); p.schedule = [{ draw: 'MAIN', stage: 'SEMI', match: 1, time: '18:00', court: 'Court 1' }, { draw: 'MAIN', stage: 'SEMI', match: 2, time: '18:30', court: 'Court 1' }];
  assert.ok(E.aiDrawCheck(s, 't', p).errors.some((e) => /double-booked/.test(e)));
  p = base(); p.schedule = [{ draw: 'MAIN', stage: 'SEMI', match: 1, time: '18:00', court: 'Court 1' }, { draw: 'MAIN', stage: 'SEMI', match: 2, time: '18:00', court: 'Court 2' }, { draw: 'MAIN', stage: 'FINAL', match: 1, time: '18:30', court: 'Court 1' }];
  assert.ok(E.aiDrawCheck(s, 't', p).errors.some((e) => /can finish/.test(e)));
  p = base(); p.schedule = [{ draw: 'MAIN', stage: 'SEMI', match: 9, time: '18:00', court: 'Court 1' }];
  assert.ok(E.aiDrawCheck(s, 't', p).errors.some((e) => /there is no MAIN/.test(e)));
  assert.strictEqual(E.runAction(s, { userId: 'p1', role: 'player' }, 'applyAiDraw', { tid: 't', plan: base() }).ok, false);
  assert.strictEqual(E.drawMatches(s, 't').length, 0);
});
t('screens, store and server are wired; version', () => {
  const fs = require('fs'), rd = (f) => fs.readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  const coach = rd('js/coach.js');
  ['Generate Matches Using AI Prompt File', 'Analyze with AI', 'Preview Generated Schedule', 'Generate Schedule', 'Upload MD File', 'Draw Creation Mode', 'Follow Tournament Settings', 'Follow AI Prompt File', 'Analyze Draw Logic', 'Preview Bracket', 'Generate Draw']
    .forEach((x) => assert.ok(coach.includes(x), x));
  assert.ok(/store\.aiPlan/.test(rd('js/store.js')) && /ai\/plan/.test(rd('js/store.js')));
  assert.ok(/case 'ai\/plan'/.test(rd('supabase/functions/api/core.js')) && /ANTHROPIC_API_KEY/.test(rd('supabase/functions/api/index.ts')));
  assert.ok(/applyAiSchedule/.test(rd('supabase/functions/api/engine.generated.js')) && /applyAiDraw/.test(rd('apps-script/Code.gs')));
  assert.ok(/^26a[u-z]-1$|^26b[a-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION));
});
console.log('v26au: ' + n + ' tests passed');
