// Run with: node tests/v26s.test.js   (v26s: several courts per group, From -> To window, Halloween Scary + default theme, Live group/status tabs, organizer expiry)
const assert = require('assert'), fs = require('fs');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } finally { E.setClock(null); } }
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const ORG = { userId: 'org', role: 'organizer' }, at = (h, m, day) => () => new Date(Date.UTC(2026, 10, day || 1, h - 4, m));   // Dubai wall clock
function setup(n, groups) {
  const s = E.emptyState();
  for (let i = 1; i <= 4; i++) s.courts.push({ id: 'c' + i, name: 'Court ' + i, surface: '', isActive: true });
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', role: 'player', preferredSide: 'LEFT' });
  s.players.push({ id: 'org', username: 'org', firstName: 'O', lastName: 'O', role: 'organizer' }, { id: 'guest', username: 'guest', firstName: 'G', lastName: 'Q', role: 'player' });
  const t = E.createTournament(s, { type: 'AMERICANO', name: 'Am', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16 }).tournament;
  for (let i = 1; i <= n; i++) E.enroll(s, t.id, 'p' + i);
  assert(E.createAmericanoGroups(s, t.id, { count: groups, size: n / groups, auto: true }).ok);
  assert(E.generateMatches(s, t.id, false).ok);
  return { s, tid: t.id };
}
const gms = (s, g) => E.matchesOfStage(s, g.tournamentId, 'GROUP').filter(m => m.groupId === g.id).sort((a, b) => a.round - b.round || a.slot - b.slot);
test('several courts: the matches of a round play at the same time on different courts and rotate from round to round', () => {
  const { s, tid } = setup(16, 2), [gA] = E.groupsOf(s, tid);          // groups of 8 = 2 matches per round, 7 rounds
  const r = E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtIds: ['c1', 'c2'], fromTime: '07:00', toTime: '11:00' });
  assert(r.ok, r.error); assert.strictEqual(r.roundMinutes, Math.floor(240 / 7)); assert.strictEqual(r.slots, 7);
  assert.deepStrictEqual(E.groupById(s, gA.id).courtIds, ['c1', 'c2']);
  const ms = gms(s, gA), r1 = ms.filter(m => m.round === 1), r2 = ms.filter(m => m.round === 2);
  assert.strictEqual(r1[0].time, '07:00'); assert.strictEqual(r1[1].time, '07:00'); assert.notStrictEqual(r1[0].courtId, r1[1].courtId);
  assert.strictEqual(r2[0].time, '07:34'); assert.strictEqual(r2[0].courtId, 'c2', 'courts rotate');
  assert(ms.every(m => ['c1', 'c2'].includes(m.courtId))); assert.strictEqual(E.courtConflicts(s, tid).length, 0);
  assert(E.groupsOf(s, tid)[1].courtIds.length === 0, 'the other group is not touched');
});
test('three courts, one court, and the calculated round length follow matches, courts and window', () => {
  const { s, tid } = setup(16, 2), [gA] = E.groupsOf(s, tid);
  assert(E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtIds: ['c1', 'c2', 'c3'], fromTime: '08:00', toTime: '10:00' }).ok);
  assert.strictEqual(E.groupById(s, gA.id).roundMinutes, Math.floor(120 / 7));
  assert.deepStrictEqual([...new Set(gms(s, gA).map(m => m.courtId))].sort(), ['c1', 'c2', 'c3'], 'all three courts are used over the day');
  const one = E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtIds: ['c4'], fromTime: '08:00', toTime: '10:00' });
  assert(one.ok && one.slots === 14 && one.roundMinutes === Math.floor(120 / 14), 'one court: 14 slots');
  assert(gms(s, gA).every(m => m.courtId === 'c4'));
  const pv = E.previewGroupSchedule(s, { groupId: gA.id, courtIds: ['c1', 'c2'], fromTime: '07:00', toTime: '11:00' });
  assert(pv.ok && pv.roundMinutes === 34 && pv.rounds === 7 && pv.matches === 14 && pv.courts === 2);
});
test('From -> To is checked: order, format, a window that is too short; the old fields still work; players cannot change it', () => {
  const { s, tid } = setup(16, 2), [gA] = E.groupsOf(s, tid), go = x => E.runAction(s, ORG, 'setGroupSchedule', Object.assign({ tid, groupId: gA.id }, x));
  assert(!go({ fromTime: '09:00', toTime: '08:00' }).ok); assert(!go({ fromTime: '09:00', toTime: '09:00' }).ok);
  assert(!go({ fromTime: '', toTime: '10:00' }).ok); assert(!go({ fromTime: '25:00' }).ok); assert(!go({ courtIds: ['nope'] }).ok);
  const short = go({ courtIds: ['c1'], fromTime: '07:00', toTime: '07:30' }); assert(!short.ok && /too short/.test(short.error));
  assert(go({ courtId: 'c1', startTime: '07:00', roundMinutes: 30 }).ok, 'older callers (26r)');
  assert.strictEqual(E.groupById(s, gA.id).fromTime, '07:00');
  assert(!E.runAction(s, { userId: 'p1', role: 'player' }, 'setGroupSchedule', { tid, groupId: gA.id, fromTime: '10:00' }).ok);
});
test('a court changed by hand survives a new schedule; legacy groups with one court keep working', () => {
  const { s, tid } = setup(16, 2), [gA] = E.groupsOf(s, tid);
  E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtIds: ['c1', 'c2'], fromTime: '07:00', toTime: '11:00' });
  const m = gms(s, gA)[5]; E.assignCourt(s, m.id, 'c4');
  E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtIds: ['c1', 'c2'], fromTime: '08:00', toTime: '12:00' });
  assert.strictEqual(m.courtId, 'c4'); assert.strictEqual(gms(s, gA)[0].time, '08:00');
  const old = { id: 'g', tournamentId: 't', name: 'G', teamIds: [], playerIds: [], courtId: 'c3', startTime: '09:00', roundMinutes: 20 }; const st = { groups: [old] }; E.normalise(st);
  assert.deepStrictEqual(st.groups[0].courtIds, ['c3']); assert.strictEqual(st.groups[0].fromTime, '09:00');
});
test('group organizer: edits while the group runs and for 20 minutes after it finished, then only views; unlocking reopens', () => {
  const { s, tid } = setup(8, 2), [gA, gB] = E.groupsOf(s, tid), GO = { userId: 'guest', role: 'player' };
  E.runAction(s, ORG, 'setGroupOrganizer', { tid, groupId: gA.id, playerId: 'guest' });
  const save = (c, g, r) => E.runAction(s, c, 'saveAmericanoRound', { tid, groupId: g.id, round: r, scores: E.americanoRoundOf(s, tid, g.id, r).matchIds.map(id => ({ matchId: id, home: 9, away: 7 })) });
  E.setClock(at(10, 0));
  assert(save(GO, gA, 1).ok); assert(save(GO, gA, 2).ok);
  assert.strictEqual(E.groupById(s, gA.id).finishedAt, '', 'not finished yet'); assert(E.groupOrganizerActive(E.groupById(s, gA.id)));
  assert(save(GO, gA, 3).ok);
  const g = E.groupById(s, gA.id);
  assert.strictEqual(g.finishedAt, '2026-11-01T10:00'); assert.strictEqual(g.organizerExpiresAt, '2026-11-01T10:20');
  E.setClock(at(10, 19));
  assert(E.runAction(s, GO, 'unlockAmericanoRound', { tid, groupId: gA.id, round: 3 }).ok, '19 minutes after: still allowed');
  assert.strictEqual(E.groupById(s, gA.id).finishedAt, '', 'unlocking reopens the group');
  assert(save(GO, gA, 3).ok); E.setClock(at(10, 19)); assert.strictEqual(E.groupById(s, gA.id).organizerExpiresAt, '2026-11-01T10:39');
  E.setClock(at(10, 39));
  const late = E.runAction(s, GO, 'unlockAmericanoRound', { tid, groupId: gA.id, round: 3 });
  assert(!late.ok && late.error === E.GROUP_ORG_EXPIRED_MSG, 'after 20 minutes: view only');
  assert(!E.groupOrganizerActive(E.groupById(s, gA.id)));
  assert.deepStrictEqual(E.expireGroupOrganizers(s).map(x => x.groupId), [gA.id], 'the expiry job lists the groups that lost edit rights');
  assert(E.runAction(s, ORG, 'unlockAmericanoRound', { tid, groupId: gA.id, round: 3 }).ok, 'the main organizer always can');
  assert(!E.runAction(s, GO, 'setGroupSchedule', { tid, groupId: gA.id, fromTime: '10:00' }).ok, 'never courts / settings');
  assert(E.groupOrganizerGroups(s, 'guest').length === 1);
  assert(!save(GO, gB, 1).ok, 'never another group');
});
test('Live: one tab per group, the player\'s own group first; Running Now / Upcoming / Finished only for that group', () => {
  const { s, tid } = setup(8, 2), [gA, gB] = E.groupsOf(s, tid);
  E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gA.id, courtIds: ['c1'], fromTime: '07:00', toTime: '09:00' });
  E.runAction(s, ORG, 'setGroupSchedule', { tid, groupId: gB.id, courtIds: ['c2'], fromTime: '07:00', toTime: '09:00' });
  const tabs = E.liveGroupTabs(s, tid); assert.deepStrictEqual(tabs.map(x => x.name), [gA.name, gB.name]);
  const mine = gB.playerIds[0]; assert.strictEqual(E.defaultLiveGroup(s, tid, mine), gB.id); assert.strictEqual(E.defaultLiveGroup(s, tid, 'guest'), tabs[0].id);
  E.setClock(at(7, 10));
  let a = E.liveByGroup(s, tid, gA.id, 'running'); assert.strictEqual(a.counts.running, 1); assert.strictEqual(a.counts.upcoming, 2); assert.strictEqual(a.counts.finished, 0);
  assert(a.matches.every(d => d.groupId === gA.id));
  const r1 = E.americanoRoundOf(s, tid, gA.id, 1);
  assert(E.runAction(s, ORG, 'saveAmericanoRound', { tid, groupId: gA.id, round: 1, scores: r1.matchIds.map(id => ({ matchId: id, home: 9, away: 7 })) }).ok);
  a = E.liveByGroup(s, tid, gA.id, 'finished'); assert.strictEqual(a.matches.length, 1); assert.strictEqual(a.matches[0].homeScore, 9);
  assert.strictEqual(E.liveByGroup(s, tid, gA.id, 'running').counts.running, 0, 'a finished match disappears from Running Now');
  assert.strictEqual(E.liveByGroup(s, tid, gB.id, 'running').counts.running, 1, 'the other group is separate');
  assert.strictEqual(E.liveByGroup(s, tid, gA.id, 'nonsense').status, 'running');
});
test('default theme: organizer only; new tournaments start with it; old ones keep theirs; a tournament theme can be set', () => {
  const s = E.emptyState(); s.players.push({ id: 'org', username: 'org', firstName: 'O', lastName: 'O', role: 'organizer' }, { id: 'p', username: 'p', firstName: 'P', lastName: 'P', role: 'player' });
  const mk = n => E.createTournament(s, { type: 'AMERICANO', name: n, level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: 8, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16 }).tournament;
  const before = mk('Old'); assert.strictEqual(before.theme, 'default'); assert.strictEqual(E.defaultTheme(s), 'default');
  assert(!E.runAction(s, { userId: 'p', role: 'player' }, 'setDefaultTheme', { theme: 'halloween-scary' }).ok, 'players cannot');
  assert(!E.runAction(s, ORG, 'setDefaultTheme', { theme: 'rainbow' }).ok);
  assert(E.runAction(s, ORG, 'setDefaultTheme', { theme: 'halloween-scary' }).ok);
  assert.strictEqual(mk('New').theme, 'halloween-scary'); assert.strictEqual(before.theme, 'default'); assert.strictEqual(E.defaultTheme(s), 'halloween-scary');
  assert(E.runAction(s, ORG, 'setTournamentTheme', { tid: before.id, theme: 'men' }).ok); assert.strictEqual(before.theme, 'men');
  assert(E.runAction(s, { userId: 'p', role: 'player' }, 'setPreferredTheme', { theme: 'halloween-scary' }).ok);
});
test('UI + CSS + backends: checkboxes, From/To, Set as Default, Halloween Scary, live tabs, stored by every backend', () => {
  const co = read('js/coach.js'), pl = read('js/player.js'), th = read('js/themes.js'), css = read('css/themes.css');
  assert(/type="checkbox" name="courtIds"/.test(co) && /name="fromTime"/.test(co) && /name="toTime"/.test(co) && !/name="roundMinutes"/.test(co) && /data-role="gp-text"/.test(co));
  assert(/Running Now/.test(pl) && /Upcoming/.test(pl) && /Finished/.test(pl) && /liveGroupTabs/.test(pl) && /defaultLiveGroup/.test(pl));
  assert(/Set as Default Theme/.test(th) && /setDefaultTheme/.test(th) && /Halloween \(Scary Edition\)/.test(th));
  ['.btn', '.score-stack', '.summary-table', '.lg-tab.live', 'body::after', '.match'].forEach(x => assert(css.indexOf('[data-theme="halloween-scary"] ' + x) >= 0, x));
  assert(/#7d0a0f|#8a0a10/.test(css) && /%3Ccircle/.test(css.slice(css.indexOf('halloween-scary'))), 'skeleton artwork');
  const core = read('supabase/functions/api/core.js'), gs = read('apps-script/Code.template.gs'), sql = read('supabase/14_group_courts_theme.sql');
  ['courtIds', 'fromTime', 'toTime', 'finishedAt', 'organizerExpiresAt'].forEach(f => { assert(core.indexOf("'" + f + "'") >= 0, f + ' core'); assert(gs.indexOf("['" + f + "'") >= 0, f + ' apps script'); assert(sql.indexOf('"' + f + '"') >= 0, f + ' sql'); });
  assert(/settings: \['id', 'value'\]/.test(core) && /Settings: \[\['id', 's'\]/.test(gs) && /theme text not null default 'default'/.test(sql) && /expire_group_organizers/.test(sql) && /set_default_theme/.test(sql));
  assert(/@media \(max-width: 640px\)[\s\S]*\.score-stack \.input, \.score-stack \.ss-score \{ width: 56px; height: 56px/.test(read('css/styles.css')));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
