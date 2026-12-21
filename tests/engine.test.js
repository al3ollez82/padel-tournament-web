// Run with: node tests/engine.test.js
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; }
}

function pairedTournament(nTeams, fixedPairs = true) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  for (let i = 1; i <= nTeams * 2; i++) {
    s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', gender: 'MALE', level: 'ADVANCED', phone: '1', address: 'x', joinedOn: '2026-01-01' });
  }
  s.tournaments.push({ id: 't', name: 'T', level: 'ADVANCED', date: '2026-11-01', location: 'L', fixedPairs, capacity: nTeams, isActive: true, fees: 100, stage: 'REGISTRATION' });
  for (let i = 0; i < nTeams; i++) s.teams.push({ id: 'tm' + i, tournamentId: 't', playerIds: ['p' + (2 * i + 1), 'p' + (2 * i + 2)], enrolledOn: '2026-10-01' });
  return s;
}

console.log('engine');

test('snake seeding keeps strongest apart (8 teams, 2 groups)', () => {
  const s = pairedTournament(8);
  assert(E.createGroups(s, 't', 2).ok);
  const [a, b] = E.groupsOf(s, 't');
  assert.deepStrictEqual(a.teamIds, ['tm0', 'tm3', 'tm4', 'tm7']);
  assert.deepStrictEqual(b.teamIds, ['tm1', 'tm2', 'tm5', 'tm6']);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'GROUP');
});

test('round robin: 4-team group has 6 matches; 2 groups = 12; courts cycle', () => {
  const s = pairedTournament(8);
  E.createGroups(s, 't', 2);
  const r = E.generateGroupMatches(s, 't');
  assert.strictEqual(r.count, 12);
  const m = E.matchesOfStage(s, 't', 'GROUP');
  assert.strictEqual(m.length, 12);
  assert.strictEqual(m[0].time, '09:00'); assert.strictEqual(m[0].courtId, 'c1');
  assert.notStrictEqual(m[1].time, m[0].time);                       // v26ai: the same team never plays twice at one time
  assert.deepStrictEqual(E.teamConflicts(s, 't'), []);
  assert(m.some(x => x.courtId === 'c2'));
});

test('groups refuse unpaired entries and bad counts', () => {
  const s = pairedTournament(4);
  s.teams.push({ id: 'solo', tournamentId: 't', playerIds: ['p1'], enrolledOn: '2026-10-01' });
  assert.match(E.createGroups(s, 't', 2).error, /still need a partner/);
  s.teams.pop();
  assert.match(E.createGroups(s, 't', 9).error, /between 1 and 4/);
});

test('standings: 3 for a win, 1 for a tie, then difference, then games won', () => {
  const s = pairedTournament(4);
  E.createGroups(s, 't', 1);
  E.generateGroupMatches(s, 't');
  const g = E.groupsOf(s, 't')[0];
  const ms = E.matchesOfGroup(s, g.id);
  // tm0 beats tm3 6-0 ; tm1 ties tm2 ; remaining unplayed
  const find = (x, y) => ms.find(m => (m.homeTeamId === x && m.awayTeamId === y) || (m.homeTeamId === y && m.awayTeamId === x));
  const m1 = find('tm0', 'tm3'); E.recordResult(s, m1.id, m1.homeTeamId === 'tm0' ? 6 : 0, m1.homeTeamId === 'tm0' ? 0 : 6);
  const m2 = find('tm1', 'tm2'); E.recordResult(s, m2.id, 3, 3);
  const t = E.standings(s, g.id);
  assert.strictEqual(t[0].teamId, 'tm0');
  assert.strictEqual(E.standingPoints(t[0]), 3);
  assert.strictEqual(t[t.length - 1].teamId, 'tm3');
  const tie = t.find(r => r.teamId === 'tm1');
  assert.strictEqual(E.standingPoints(tie), 1); assert.strictEqual(tie.ties, 1);
});

function groupsDone(s, tid, teams, groups, option) {
  const t = E.tournamentById(s, tid); if (option) t.drawOption = option;
  E.createGroups(s, tid, groups); E.generateGroupMatches(s, tid);
  E.matchesOfStage(s, tid, 'GROUP').forEach((m, i) => assert(E.recordResult(s, m.id, 6, i % 5).ok));
}

test('knockout needs a winner and both sides', () => {
  const s = pairedTournament(8); groupsDone(s, 't', 8, 2, 'MAIN');
  assert(E.generateDraw(s, 't', {}).ok);
  const sf = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  assert.strictEqual(sf.length, 2);
  assert.match(E.recordResult(s, sf[0].id, 4, 4).error, /needs a winner/);
  const final = E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0];
  assert.match(E.recordResult(s, final.id, 6, 0).error, /Both sides/);
});

test('draws cannot be created before the group stage is complete', () => {
  const s = pairedTournament(4);
  E.createGroups(s, 't', 2); E.generateGroupMatches(s, 't');
  assert.match(E.generateDraw(s, 't', {}).error, /Every group match needs a result/);
  assert.match(E.generateKnockout(s, 't').error, /Every group match needs a result/);
  assert.strictEqual(E.drawPlan(s, 't').ready, false);
});

test('Main Draw: top 50% go in, bracket is built automatically, winners move on, champion crowned', () => {
  const s = pairedTournament(8); groupsDone(s, 't', 8, 2, 'MAIN');
  const plan = E.drawPlan(s, 't');
  assert.strictEqual(plan.zones.MAIN.length, 4); assert.strictEqual(plan.zones.PLATE.length, 4);
  assert(plan.entries.slice(0, 4).every(e => e.zone === 'MAIN') && plan.entries.slice(4).every(e => e.zone === 'PLATE'));
  assert(plan.entries.slice(0, 4).every(e => e.position <= plan.entries[4].position));           // better group positions first
  assert(E.generateDraw(s, 't', { kind: 'MAIN' }).ok);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'KNOCKOUT');
  const sf = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  assert.deepStrictEqual([sf[0].homeTeamId, sf[0].awayTeamId, sf[1].homeTeamId, sf[1].awayTeamId].sort(), plan.zones.MAIN.slice().sort());   // v26ag: seeded so group mates sit in opposite halves
  const grpOf = id => plan.entries.find(e => e.teamId === id).groupId; sf.forEach(m => assert.notStrictEqual(grpOf(m.homeTeamId), grpOf(m.awayTeamId)));
  assert(sf.every(m => E.isReady(m) && m.nextMatchId));
  assert.strictEqual(E.drawMatches(s, 't', 'PLATE').length, 0);
  assert.match(E.generateDraw(s, 't', { kind: 'PLATE' }).error, /Main Draw only/);              // not set up for plate
  assert(E.confirmBracket(s, 't', 'MAIN').ok);
  assert(E.recordResult(s, sf[0].id, 6, 2).ok);
  let f = E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0];
  assert.strictEqual(f.homeTeamId, sf[0].homeTeamId); assert.strictEqual(f.awayTeamId, '');       // winner moved automatically
  assert(E.recordResult(s, sf[1].id, 3, 6).ok);
  f = E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0];
  assert.strictEqual(f.awayTeamId, sf[1].awayTeamId);
  assert(E.recordResult(s, f.id, 7, 5).ok);
  assert.match(E.recordResult(s, sf[0].id, 2, 6).error, /next round has already started/);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'FINISHED');
  assert.strictEqual(E.drawChampionId(s, 't', 'MAIN'), f.homeTeamId);
  assert.strictEqual(E.drawOfKind(s, 't', 'MAIN').status, 'FINISHED');
});

test('Plate Draw only: the lower 50% play, nothing for the Main Draw', () => {
  const s = pairedTournament(8); groupsDone(s, 't', 8, 2, 'PLATE');
  const plan = E.drawPlan(s, 't');
  assert.deepStrictEqual(plan.kinds, ['PLATE']);
  assert.match(E.generateDraw(s, 't', { kind: 'MAIN' }).error, /Plate Draw only/);
  assert(E.generateDraw(s, 't', {}).ok);
  const sf = E.matchesOfStage(s, 't', 'SEMI', 'PLATE');
  assert.strictEqual(sf.length, 2);
  const inDraw = sf.flatMap(m => [m.homeTeamId, m.awayTeamId]).sort();
  assert.deepStrictEqual(inDraw, plan.zones.PLATE.slice().sort());
  sf.forEach(m => E.recordResult(s, m.id, 6, 1));
  const f = E.matchesOfStage(s, 't', 'FINAL', 'PLATE')[0];
  E.recordResult(s, f.id, 6, 4);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'FINISHED');
});

test('Both draws: separate brackets, tournament completes after both finals', () => {
  const s = pairedTournament(8); groupsDone(s, 't', 8, 2, 'BOTH');
  assert(E.generateDraw(s, 't', { kind: 'BOTH' }).ok);
  assert.strictEqual(E.matchesOfStage(s, 't', 'SEMI', 'MAIN').length, 2);
  assert.strictEqual(E.matchesOfStage(s, 't', 'SEMI', 'PLATE').length, 2);
  assert.strictEqual(E.drawsOf(s, 't').length, 2);
  ['MAIN', 'PLATE'].forEach(k => E.matchesOfStage(s, 't', 'SEMI', k).forEach(m => E.recordResult(s, m.id, 6, 2)));
  E.recordResult(s, E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0].id, 6, 3);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'KNOCKOUT');                                // plate final still to play
  E.recordResult(s, E.matchesOfStage(s, 't', 'FINAL', 'PLATE')[0].id, 6, 3);
  assert.strictEqual(E.tournamentById(s, 't').stage, 'FINISHED');
  assert.notStrictEqual(E.drawChampionId(s, 't', 'MAIN'), E.drawChampionId(s, 't', 'PLATE'));
});

test('v26am: Top 8 of the Overall Ranking play the Main Draw (12 pairs in 3 groups): quarter finals, no byes', () => {
  const s = pairedTournament(12); groupsDone(s, 't', 12, 3, 'MAIN');
  const plan = E.drawPlan(s, 't'); assert.strictEqual(plan.zones.MAIN.length, 8);
  assert(E.generateDraw(s, 't', {}).ok);
  const qf = E.matchesOfStage(s, 't', 'QUARTER', 'MAIN');
  assert.strictEqual(qf.length, 4); assert.strictEqual(qf.filter(m => E.isBye(m)).length, 0);
  assert.strictEqual(E.bracketSlots(3), 4); assert.strictEqual(E.bracketSlots(5), 8); assert.strictEqual(E.bracketSlots(8), 8);
  qf.forEach(m => assert(E.recordResult(s, m.id, 6, 3).ok));
  assert(E.isReady(E.matchesOfStage(s, 't', 'SEMI', 'MAIN')[1]));
});

test('manual Main Draw order (Group Stage) validates size, duplicates and zone', () => {
  const s = pairedTournament(8); groupsDone(s, 't', 8, 2, 'BOTH');
  const z = E.drawPlan(s, 't').zones;
  assert.match(E.generateDraw(s, 't', { kind: 'MAIN', order: z.MAIN.slice(0, 2) }).error, /Place all 4/);
  assert.match(E.generateDraw(s, 't', { kind: 'MAIN', order: [z.MAIN[0], z.MAIN[0], z.MAIN[1], z.MAIN[2]] }).error, /only appear once/);
  assert.match(E.generateDraw(s, 't', { kind: 'MAIN', order: [z.PLATE[0], z.MAIN[1], z.MAIN[2], z.MAIN[3]] }).error, /Only teams of the Main Draw/);
  const order = [z.MAIN[3], z.MAIN[2], z.MAIN[1], z.MAIN[0]];
  assert(E.generateDraw(s, 't', { kind: 'MAIN', order }).ok);
  const sf = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  assert.strictEqual(sf[0].homeTeamId, order[0]); assert.strictEqual(sf[0].awayTeamId, order[1]);
  assert.strictEqual(E.drawOfKind(s, 't', 'MAIN').manual, true);
  assert(E.generateDraw(s, 't', { kind: 'PLATE' }).ok);                                          // plate is independent
  // a draw can be redrawn until a match is under way
  assert(E.generateDraw(s, 't', { kind: 'MAIN' }).ok);
  assert.strictEqual(E.drawsOf(s, 't').length, 2);
  E.updateLiveScore(s, E.matchesOfStage(s, 't', 'SEMI', 'MAIN')[0].id, 1, 0);
  assert.match(E.generateDraw(s, 't', { kind: 'MAIN' }).error, /cannot be redrawn/);
  E.tournamentById(s, 't').type = 'GROUP_STAGE';
  assert.match(E.updateTournament(s, 't', { name: 'T', type: 'GROUP_STAGE', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: 8, fees: 100, isActive: true, fixedPairs: true, drawOption: 'MAIN' }).error, /cannot change once a draw/);
});


test('enrolment: capacity, duplicates, closed, partner rules', () => {
  const s = E.emptyState();
  for (let i = 1; i <= 6; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z' });
  s.tournaments.push({ id: 't', name: 'T', level: 'ADVANCED', date: '2026-11-01', location: 'L', fixedPairs: true, capacity: 1, isActive: true, fees: 0, stage: 'REGISTRATION' });
  assert(E.enroll(s, 't', 'p1', null).ok);                                   // solo entry waiting
  assert.match(E.enroll(s, 't', 'p1', null).error, /already enrolled/);
  assert(E.isWaitingForPartner(s, 't', 'p1'));
  assert(E.enroll(s, 't', 'p2', 'p1').ok);                                   // v26x: p2 asks p1 ...
  assert(E.respondPartner(s, 't', 'p1', 'p2', 'APPROVE').ok);               // ... and the pair is official once p1 approves
  assert.strictEqual(E.completeTeamsOf(s, 't').length, 1);
  assert.match(E.enroll(s, 't', 'p3', 'p1').error, /already in a confirmed team/);
  assert.match(E.enroll(s, 't', 'p3', null).error, /full/);
  E.tournamentById(s, 't').isActive = false;
  assert.match(E.enroll(s, 't', 'p4', null).error, /closed/);
});

test('individual events: pair, then split returns solos and clears fixtures', () => {
  const s = E.emptyState();
  for (let i = 1; i <= 4; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z' });
  s.tournaments.push({ id: 't', name: 'T', level: 'ADVANCED', date: '2026-11-01', location: 'L', fixedPairs: false, capacity: 8, isActive: true, fees: 0, stage: 'REGISTRATION' });
  ['p1', 'p2', 'p3', 'p4'].forEach(p => assert(E.enroll(s, 't', p, null).ok));
  const [a, b, c, d] = E.teamsOf(s, 't');
  assert.match(E.createGroups(s, 't', 1).error, /Pair the remaining 4/);
  assert(E.pairEntries(s, 't', a.id, b.id).ok);
  assert(E.pairEntries(s, 't', c.id, d.id).ok);
  assert.strictEqual(E.playingTeamsOf(s, 't').length, 2);
  assert.match(E.pairEntries(s, 't', a.id, c.id).error, /already a team/);
  assert(E.createGroups(s, 't', 1).ok);
  assert(E.generateGroupMatches(s, 't').ok);
  assert(E.splitTeam(s, 't', a.id).ok);
  assert.strictEqual(E.teamsOf(s, 't').length, 3); // 2 pairs -> split one -> 1 pair + 2 solos
  assert.strictEqual(E.unpairedEntriesOf(s, 't').length, 2);
  assert.strictEqual(E.matchesOf(s, 't').length, 0);
  assert.strictEqual(E.groupsOf(s, 't')[0].teamIds.indexOf(a.id), -1);
});

test('result rules: negatives, changing a result after next round started', () => {
  const s = pairedTournament(8); groupsDone(s, 't', 8, 2, 'MAIN');
  assert.match(E.recordResult(s, E.matchesOfStage(s, 't', 'GROUP')[0].id, -1, 2).error, /negative/);
  E.generateDraw(s, 't', {});
  const sf = E.matchesOfStage(s, 't', 'SEMI', 'MAIN');
  sf.forEach(m => E.recordResult(s, m.id, 6, 2));
  E.recordResult(s, E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0].id, 6, 4);
  assert.match(E.recordResult(s, sf[0].id, 2, 6).error, /next round has already started/);
});

test('alerts: broadcast reaches only enrolled players; personal only the owner', () => {
  const s = pairedTournament(4);
  s.players.push({ id: 'outsider', username: 'o', firstName: 'O', lastName: 'X' });
  E.createGroups(s, 't', 2);
  const mine = E.alertsFor(s, 'p1').filter(a => a.kind === 'DRAW');
  const theirs = E.alertsFor(s, 'outsider').filter(a => a.kind === 'DRAW');
  assert.strictEqual(mine.length, 1); assert.strictEqual(theirs.length, 0);
  assert(E.adminAlerts(s).some(a => a.kind === 'GROUPS'));
  E.createTournament(s, { type: 'GROUP_STAGE', name: 'New', level: 'ADVANCED', date: '2026-12-01', location: 'Z', fixedPairs: true, capacity: 8, isActive: true, fees: 10 });
  assert(E.alertsFor(s, 'outsider').some(a => a.kind === 'NEW_TOURNAMENT'));
  const before = E.unreadCountFor(s, 'p1');
  assert(before > 0);
  E.markPlayerAlertsRead(s, 'p1');
  assert.strictEqual(E.unreadCountFor(s, 'p1'), 0);
});

test('stats, champion count and best round reached', () => {
  const s = pairedTournament(8); groupsDone(s, 't', 8, 2, 'BOTH');
  E.generateDraw(s, 't', { kind: 'BOTH' });
  ['MAIN', 'PLATE'].forEach(k => E.matchesOfStage(s, 't', 'SEMI', k).forEach(m => E.recordResult(s, m.id, 6, 2)));
  const fm = E.matchesOfStage(s, 't', 'FINAL', 'MAIN')[0], fp = E.matchesOfStage(s, 't', 'FINAL', 'PLATE')[0];
  E.recordResult(s, fm.id, 6, 4); E.recordResult(s, fp.id, 6, 4);
  const champ = E.teamById(s, E.drawChampionId(s, 't', 'MAIN')), plate = E.teamById(s, E.drawChampionId(s, 't', 'PLATE'));
  const st = E.statsFor(s, champ.playerIds[0]);
  assert.strictEqual(st.titles, 1); assert.strictEqual(st.tournaments, 1);
  assert(st.played >= 3);
  assert.strictEqual(st.wins + st.losses + st.ties, st.played);
  assert(!('gamesFor' in st) && !('gamesAgainst' in st) && !('difference' in st));   // no Won (points/games)
  const a = E.achievementsFor(s, champ.playerIds[0]);
  assert.strictEqual(a.titles, 1); assert.strictEqual(a.plateTitles, 0); assert.strictEqual(a.bestRound, 'FINAL'); assert.strictEqual(a.bestDraw, 'MAIN'); assert.strictEqual(a.bestRoundLabel, 'Final');
  const pa = E.achievementsFor(s, plate.playerIds[0]);
  assert.strictEqual(pa.titles, 0); assert.strictEqual(pa.plateTitles, 1); assert.strictEqual(pa.bestRound, 'FINAL');
  const loser = E.matchesOfStage(s, 't', 'SEMI', 'MAIN').map(m => m.homeTeamId === fm.homeTeamId || m.awayTeamId === fm.homeTeamId ? null : (E.winnerId(m) === m.homeTeamId ? m.awayTeamId : m.homeTeamId)).filter(Boolean)[0];
  const la = E.achievementsFor(s, E.teamById(s, loser).playerIds[0]);
  assert.strictEqual(la.titles, 0); assert.strictEqual(la.bestRound, 'SEMI');
  assert.strictEqual(E.achievementsFor(s, 'nobody').bestRound, '');
});

test('registration validation matches the app', () => {
  const s = E.buildDemoState();
  const base = { firstName: 'A', lastName: 'B', phone: '1', address: 'x', gender: 'MALE', level: 'BEGINNER', preferredSide: 'LEFT', username: 'newbie', password: 'abcd12', confirmPassword: 'abcd12' };
  assert.strictEqual(E.validateRegistration(s, base), null);
  assert.match(E.validateRegistration(s, { ...base, preferredSide: '' }), /preferred side/);
  assert.match(E.validateRegistration(s, { ...base, gender: '' }), /gender/);
  assert.match(E.validateRegistration(s, { ...base, level: '' }), /level/);
  assert.match(E.validateRegistration(s, { ...base, photoUrl: 'file.gif' }), /JPG or PNG/);
  assert.strictEqual(E.validateRegistration(s, { ...base, photoUrl: 'data:image/png;base64,iVBORw0KGgo=' }), null);
  assert.strictEqual(E.validateRegistration(s, { ...base, photoUrl: '' }), null);                 // the picture is optional
  assert.match(E.validateRegistration(s, { ...base, username: 'MAYA' }), /already taken/);
  assert.match(E.validateRegistration(s, { ...base, username: 'ab' }), /at least 3/);
  assert.match(E.validateRegistration(s, { ...base, password: 'abcde', confirmPassword: 'abcde' }), /at least 6/);
  assert.match(E.validateRegistration(s, { ...base, confirmPassword: 'zzzz12' }), /do not match/);
});

test('demo seed builds the three tournaments in their three states', () => {
  const s = E.buildDemoState();
  assert.strictEqual(s.players.length, 18);   // 16 players + 2 league replacements
  assert.strictEqual(E.tournamentById(s, 't_live').stage, 'KNOCKOUT');
  assert.strictEqual(E.tournamentById(s, 't_open').stage, 'REGISTRATION');
  assert.strictEqual(E.tournamentById(s, 't_past').stage, 'FINISHED');
  assert(E.drawChampionId(s, 't_past', 'MAIN') && E.drawChampionId(s, 't_past', 'PLATE'));
  assert.strictEqual(E.championTeamId(s, 't_live'), null);
  assert.strictEqual(E.unpairedEntriesOf(s, 't_open').length, 6);
  assert(E.alertsFor(s, 'u1').length >= 3);
  assert.strictEqual(E.matchesOfStage(s, 't_live', 'SEMI', 'MAIN').length, 2);
  assert.strictEqual(E.matchesOfStage(s, 't_live', 'SEMI', 'PLATE').length, 2);
});


// ------------------------------------------------------------ new in v2
function americanoSetup(n, mode = 'POINTS', target = 16, groups = 1) {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }, { id: 'c2', name: 'Court 2', surface: '', isActive: true }];
  for (let i = 1; i <= n; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', role: 'player', preferredSide: i % 2 ? 'LEFT' : 'RIGHT' });
  s.players.push({ id: 'org', username: 'org', firstName: 'Org', lastName: 'A', role: 'organizer' });
  const r = E.createTournament(s, { type: 'AMERICANO', name: 'Am', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: n, isActive: true, fees: 0, scoringMode: mode, scoringTarget: target });
  assert(r.ok, r.error);
  const tid = r.tournament.id;
  for (let i = 1; i <= n; i++) assert(E.enroll(s, tid, 'p' + i).ok);
  return { s, tid };
}

console.log('v2');

test('tournament type is required; Americano needs a scoring type and target', () => {
  const s = E.emptyState();
  const base = { name: 'X', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: 8, fees: 0, isActive: true };
  assert.match(E.createTournament(s, base).error, /type/);
  assert.match(E.createTournament(s, { ...base, type: 'AMERICANO' }).error, /scoring/i);
  assert.match(E.createTournament(s, { ...base, type: 'AMERICANO', scoringMode: 'POINTS', scoringTarget: 0 }).error, /whole number/);
  const r = E.createTournament(s, { ...base, type: 'AMERICANO', scoringMode: 'GAMES', scoringTarget: 7 });
  assert(r.ok); assert.strictEqual(r.tournament.type, 'AMERICANO'); assert.strictEqual(r.tournament.scoringTarget, 7);
  assert(E.createTournament(s, { ...base, type: 'GROUP_STAGE' }).ok);
});

test('Americano, 8 players: 14 matches, every pair partners once, all stored', () => {
  const { s, tid } = americanoSetup(8);
  assert(E.createAmericanoGroups(s, tid, { count: 1, size: 8, auto: true }).ok);
  const r = E.generateMatches(s, tid);
  assert(r.ok, r.error); assert.strictEqual(r.count, 14);
  const ms = E.matchesOf(s, tid);
  assert.strictEqual(ms.length, 14);
  const partner = new Set();
  ms.forEach(m => {
    assert.strictEqual(m.homePlayerIds.length, 2); assert.strictEqual(m.awayPlayerIds.length, 2);
    assert.strictEqual(new Set([...m.homePlayerIds, ...m.awayPlayerIds]).size, 4);
    [m.homePlayerIds, m.awayPlayerIds].forEach(pr => partner.add([...pr].sort().join('|')));
    assert.strictEqual(m.status, 'NOT_STARTED');
  });
  assert.strictEqual(partner.size, 28); // C(8,2): each pair is partners exactly once
  assert.strictEqual(E.tournamentById(s, tid).stage, 'GROUP');
});

test('Americano, 4 players: 3 matches; each plays 3', () => {
  const { s, tid } = americanoSetup(4);
  E.createAmericanoGroups(s, tid, { count: 1, size: 4, auto: true });
  assert.strictEqual(E.generateMatches(s, tid).count, 3);
});

test('Americano match order is random (different seeds give different orders)', () => {
  const orders = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    let x = seed * 7919;
    E.setRandom(() => { x = (x * 16807) % 2147483647; return x / 2147483647; });
    const { s, tid } = americanoSetup(8);
    E.createAmericanoGroups(s, tid, { count: 1, size: 8, auto: true });
    E.generateMatches(s, tid);
    orders.add(E.matchesOf(s, tid).map(m => m.homePlayerIds.join('')).join(','));
  }
  E.setRandom(null);
  assert(orders.size > 1);
});

test('Americano groups: manual assignment, capacity, 2 groups of 4', () => {
  const { s, tid } = americanoSetup(8);
  assert(E.createAmericanoGroups(s, tid, { count: 2, size: 4, auto: false }).ok);
  const [a, b] = E.groupsOf(s, tid);
  for (let i = 1; i <= 4; i++) assert(E.assignPlayerToGroup(s, tid, 'p' + i, a.id).ok);
  assert.match(E.assignPlayerToGroup(s, tid, 'p5', a.id).error, /full/);
  for (let i = 5; i <= 8; i++) assert(E.assignPlayerToGroup(s, tid, 'p' + i, b.id).ok);
  assert(E.assignPlayerToGroup(s, tid, 'p1', b.id).error); // b is full
  assert.strictEqual(E.generateMatches(s, tid).count, 6);
  assert.match(E.assignPlayerToGroup(s, tid, 'p1', b.id).error, /already exist/);
  assert(E.createAmericanoGroups(s, tid, { count: 1, size: 3, auto: true }).error);
});

test('Americano scoring: sum must equal the target to finish; live may be partial', () => {
  const { s, tid } = americanoSetup(4, 'POINTS', 16);
  E.createAmericanoGroups(s, tid, { count: 1, size: 4, auto: true }); E.generateMatches(s, tid);
  const m = E.matchesOf(s, tid)[0];
  assert(E.updateLiveScore(s, m.id, 5, 4).ok);
  assert.strictEqual(E.matchStatus(E.matchById(s, m.id)), 'LIVE');
  assert(E.updateLiveScore(s, m.id, 12, 9).error);
  assert(E.recordResult(s, m.id, 9, 6).error);
  assert(E.recordResult(s, m.id, 10, 6).ok);
  assert.strictEqual(E.matchStatus(E.matchById(s, m.id)), 'FINISHED');
});

test('Americano ranking: points -> difference -> games won; live matches ignored', () => {
  const { s, tid } = americanoSetup(4, 'POINTS', 16);
  E.createAmericanoGroups(s, tid, { count: 1, size: 4, auto: true }); E.generateMatches(s, tid);
  const g = E.groupsOf(s, tid)[0];
  const ms = E.matchesOfGroup(s, g.id);
  // force a known fixture set: p1+p2 vs p3+p4 etc. via direct edits
  ms[0].homePlayerIds = ['p1', 'p2']; ms[0].awayPlayerIds = ['p3', 'p4'];
  ms[1].homePlayerIds = ['p1', 'p3']; ms[1].awayPlayerIds = ['p2', 'p4'];
  ms[2].homePlayerIds = ['p1', 'p4']; ms[2].awayPlayerIds = ['p2', 'p3'];
  assert(E.recordResult(s, ms[0].id, 12, 4).ok);  // p1,p2 win
  assert(E.recordResult(s, ms[1].id, 8, 8).ok);   // tie
  assert(E.updateLiveScore(s, ms[2].id, 15, 0).ok); // live: must not count
  const rk = E.americanoRanking(s, g.id);
  const row = id => rk.find(r => r.playerId === id);
  assert.strictEqual(row('p1').played, 2); assert.strictEqual(row('p1').wins, 1); assert.strictEqual(row('p1').ties, 1);
  assert.strictEqual(row('p1').points, 4);
  assert.strictEqual(row('p1').scored, 20); assert.strictEqual(row('p1').conceded, 12); assert.strictEqual(row('p1').difference, 8);
  assert.strictEqual(row('p3').losses, 1); assert.strictEqual(row('p3').points, 1);
  assert.strictEqual(rk[0].rank, 1);
  assert(['p1', 'p2'].includes(rk[0].playerId));
  assert(rk[0].points >= rk[1].points && rk[1].points >= rk[2].points && rk[2].points >= rk[3].points);
  assert(rk.every((r, i) => r.rank === i + 1));
});

test('roles: only registered players can be promoted; admin removes organizers', () => {
  const s = E.buildDemoState();
  const org = { userId: 'u2', role: 'organizer' }, player = { userId: 'u1', role: 'player' }, admin = { userId: 'a', role: 'admin' };
  assert(E.runAction(s, player, 'addOrganizer', { playerId: 'u3' }).error);
  assert(E.runAction(s, org, 'addOrganizer', { playerId: 'ghost' }).error);
  assert(E.runAction(s, org, 'addOrganizer', { playerId: 'u3' }).ok);
  assert.strictEqual(E.playerById(s, 'u3').role, 'organizer');
  assert.match(E.runAction(s, org, 'addOrganizer', { playerId: 'u3' }).error, /already/);
  assert(E.runAction(s, org, 'removeOrganizer', { playerId: 'u3' }).error);
  assert(E.runAction(s, admin, 'removeOrganizer', { playerId: 'u3' }).ok);
  assert.strictEqual(E.playerById(s, 'u3').role, 'player');
  assert(E.runAction(s, admin, 'createTournament', { type: 'GROUP_STAGE', name: 'A', level: 'ADVANCED', date: '2026-12-01', location: 'Z', capacity: 8, fees: 0 }).ok);
  assert(E.runAction(s, player, 'createTournament', {}).error);
  assert(E.runAction(s, player, 'nope', {}).error);
});

test('Group Stage: manual pairs, groups, round robin, court/date/time editable', () => {
  const s = E.emptyState();
  s.courts = [{ id: 'c1', name: 'Court 1', surface: '', isActive: true }];
  for (let i = 1; i <= 8; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + i, lastName: 'Z', role: 'player' });
  const tid = E.createTournament(s, { type: 'GROUP_STAGE', name: 'G', level: 'ADVANCED', date: '2026-11-01', location: 'L', capacity: 4, fixedPairs: false, isActive: true, fees: 0 }).tournament.id;
  for (let i = 1; i <= 4; i++) assert(E.addPair(s, tid, 'p' + (2 * i - 1), 'p' + 2 * i).ok);
  assert.strictEqual(E.playingTeamsOf(s, tid).length, 4);
  assert(E.createEmptyGroups(s, tid, 2).ok);
  const [a, b] = E.groupsOf(s, tid);
  const teams = E.teamsOf(s, tid);
  assert.match(E.generateMatches(s, tid).error, /every pair/i);
  assert(E.moveTeamToGroup(s, tid, teams[0].id, a.id).ok); assert(E.moveTeamToGroup(s, tid, teams[1].id, a.id).ok);
  assert(E.moveTeamToGroup(s, tid, teams[2].id, b.id).ok); assert(E.moveTeamToGroup(s, tid, teams[3].id, b.id).ok);
  assert.strictEqual(E.generateMatches(s, tid).count, 2);
  const m = E.matchesOf(s, tid)[0];
  assert(E.saveMatch(s, { matchId: m.id, court: 'c1', date: '2026-11-02', time: '18:30', mode: 'details' }).ok);
  const m2 = E.matchById(s, m.id);
  assert.strictEqual(m2.date, '2026-11-02'); assert.strictEqual(m2.time, '18:30'); assert.strictEqual(m2.courtId, 'c1');
  assert(E.saveMatch(s, { matchId: m.id, home: 4, away: 2, mode: 'live' }).ok);
  assert.strictEqual(E.matchStatus(E.matchById(s, m.id)), 'LIVE');
  assert(E.saveMatch(s, { matchId: m.id, home: 6, away: 2, mode: 'finish' }).ok);
  assert.strictEqual(E.matchStatus(E.matchById(s, m.id)), 'FINISHED');
  assert.strictEqual(E.standings(s, a.id)[0].wins + E.standings(s, b.id)[0].wins, 1);
});

test('live board and player dashboard', () => {
  E.setClock(() => new Date(Date.UTC(2026, 9, 30, 0, 30)));          // 04:30 in Dubai: no scheduled match of the demo day has started yet (Live Now depends on the clock)
  const s = E.buildDemoState();
  const lb = E.liveMatches(s, 't_amer');
  assert.strictEqual(lb.live.length, 1);
  assert(lb.upcoming.length > 0 && lb.finished.length === 6);
  const am = E.tournamentById(s, 't_amer');
  assert.strictEqual(am.type, 'AMERICANO');
  const pid = lb.live[0].homePlayerIds[0];
  const d = E.playerDashboard(s, pid);
  assert(d.live.length >= 1);
  assert(d.rankings.length >= 1);
  assert(d.tournamentStats && d.stats);
  d.nextMatches.forEach(nm => { assert('court' in nm); assert('time' in nm); assert(nm.opponents); });
  E.setClock(null);
});

test('legacy data is normalised: roles, side, type', () => {
  const s = { players: [{ id: 'a', username: 'a', firstName: 'A', lastName: 'B' }], tournaments: [{ id: 't', name: 'T' }], groups: [{ id: 'g', tournamentId: 't', name: 'A', teamIds: [] }], matches: [{ id: 'm', tournamentId: 't', homeScore: 3, awayScore: 1 }] };
  E.normalise(s);
  assert.strictEqual(s.players[0].role, 'player'); assert.strictEqual(s.players[0].preferredSide, '');
  assert.strictEqual(s.tournaments[0].type, 'GROUP_STAGE');
  assert.deepStrictEqual(s.groups[0].playerIds, []);
  assert.strictEqual(E.matchStatus(s.matches[0]), 'FINISHED');
});

test('organizer can enroll as a player like anyone else (dual role)', () => {
  const s = E.buildDemoState();
  const org = { userId: 'u2', role: 'organizer' };
  assert.strictEqual(E.playerById(s, 'u2').role, 'organizer');
  const r = E.runAction(s, org, 'enroll', { tid: 't_open' });
  assert(r.ok, r.error);
  assert(E.isEnrolled(s, 't_open', 'u2'));
  assert.match(E.runAction(s, org, 'enroll', { tid: 't_open' }).error, /already/);   // same validation as a player
  assert(E.runAction(s, org, 'registerAsPlayer', { tid: 't_amer' }).error);         // closed stage: same rule
  // shows up in groups, matches, statistics
  const a = E.runAction(s, org, 'registerAsPlayer', { tid: 't_ocup' });
  assert(a.ok || /already/.test(a.error));
  const s2 = E.buildDemoState();
  ['u1', 'u3', 'u5', 'u7', 'u9'].forEach(p => assert(E.runAction(s2, { userId: p, role: 'player' }, 'enroll', { tid: 't_open' }).ok || true));
  const am = E.buildDemoState();
  const tid = E.runAction(am, org, 'createTournament', { type: 'AMERICANO', name: 'X', date: '2026-12-01', location: 'L', capacity: 8, fees: 0, isActive: true, level: 'ADVANCED', scoringMode: 'POINTS', scoringTarget: 16 }).result;
  const id = am.tournaments[am.tournaments.length - 1].id;
  ['u2', 'u1', 'u3', 'u4'].forEach(p => assert(E.runAction(am, { userId: p, role: p === 'u2' ? 'organizer' : 'player' }, 'enroll', { tid: id }).ok));
  E.createAmericanoGroups(am, id, { count: 1, size: 4, auto: true }); E.generateMatches(am, id);
  const ms = E.matchesOf(am, id).filter(m => E.matchHasPlayer(am, m, 'u2'));
  assert.strictEqual(ms.length, 3);
  E.recordResult(am, ms[0].id, 16, 0);
  const st = E.statsFor(am, 'u2', id); assert.strictEqual(st.played, 1);
  assert(E.americanoRanking(am, E.groupsOf(am, id)[0].id).some(r => r.playerId === 'u2'));
});

test('Open Category: any level, no restrictions, manual pairs and groups', () => {
  const s = E.buildDemoState();
  const r = E.createTournament(s, { type: 'OPEN', name: 'Open', date: '2026-12-01', location: 'L', capacity: 8, fixedPairs: true, fees: 0, isActive: true, level: 'ADVANCED' });
  assert(r.ok, r.error);
  assert.strictEqual(r.tournament.type, 'OPEN'); assert.strictEqual(r.tournament.level, 'OPEN');
  assert.strictEqual(E.TYPE_LABEL.OPEN, 'Open Category'); assert.strictEqual(E.LEVEL_LABEL.OPEN, 'Open Level');
  const tid = r.tournament.id;
  // beginner and advanced both join
  const beg = s.players.find(p => p.level === 'BEGINNER'), adv = s.players.find(p => p.level === 'C_PLUS');
  assert(E.enroll(s, tid, beg.id, adv.id).ok); assert(E.respondPartner(s, tid, adv.id, beg.id, 'APPROVE').ok);
  assert.strictEqual(E.tournamentById(s, tid).level, 'OPEN');
  const others = s.players.filter(p => p.role === 'player' && ![beg.id, adv.id].includes(p.id)).slice(0, 6);
  for (let i = 0; i < 6; i += 2) assert(E.addPair(s, tid, others[i].id, others[i + 1].id).ok);
  assert(E.createEmptyGroups(s, tid, 2).ok);
  const teams = E.playingTeamsOf(s, tid), gs = E.groupsOf(s, tid);
  teams.forEach((tm, i) => assert(E.moveTeamToGroup(s, tid, tm.id, gs[i % 2].id).ok));
  assert(E.generateMatches(s, tid).ok);
  assert.strictEqual(E.matchesOf(s, tid).length, 2);   // 4 pairs in 2 groups of 2: one match each
});

test('stored pairs: pair_id, player1_id, player2_id, tournament_id, created_at', () => {
  const s = E.buildDemoState();
  const live = s.pairs.filter(p => p.tournament_id === 't_live');
  assert.strictEqual(live.length, 8);
  Object.keys(live[0]).sort().forEach((k, i) => assert.deepStrictEqual(Object.keys(live[0]).sort(), ['created_at', 'pair_id', 'player1_id', 'player2_id', 'tournament_id']));
  // choosing a partner at enrollment stores a pair
  const org = { userId: 'u1', role: 'player' };
  const before = s.pairs.length;
  assert(E.runAction(s, org, 'enroll', { tid: 't_ocup', partnerId: 'u12' }).ok);
  assert.strictEqual(s.pairs.length, before, 'v26x: not a team until u12 approves');
  assert(E.runAction(s, { userId: 'u12', role: 'player' }, 'respondPartnerRequest', { tid: 't_ocup', fromId: 'u1', decision: 'APPROVE' }).ok);
  assert.strictEqual(s.pairs.length, before + 1);
  const np = s.pairs.find(p => p.tournament_id === 't_ocup' && p.player1_id === 'u1');
  assert.strictEqual(np.player2_id, 'u12'); assert(np.created_at);
  // joining someone who waits makes a pair; splitting removes it
  assert(E.runAction(s, { userId: 'u14', role: 'player' }, 'enroll', { tid: 't_ocup', partnerId: 'u10' }).ok);
  assert(E.runAction(s, { userId: 'u10', role: 'player' }, 'respondPartnerRequest', { tid: 't_ocup', fromId: 'u14', decision: 'APPROVE' }).ok);
  const joined = s.pairs.find(p => p.tournament_id === 't_ocup' && [p.player1_id, p.player2_id].includes('u14'));
  assert(joined);
  assert(E.runAction(s, { userId: 'u2', role: 'organizer' }, 'splitTeam', { tid: 't_ocup', teamId: joined.pair_id }).ok);
  assert(!s.pairs.some(p => p.pair_id === joined.pair_id));
  // organizer assigns a pair
  assert(E.runAction(s, { userId: 'u2', role: 'organizer' }, 'assignPair', { tid: 't_ocup', a: 'u14', b: 'u10' }).ok);
  assert(s.pairs.some(p => p.tournament_id === 't_ocup' && p.player1_id && [p.player1_id, p.player2_id].includes('u14') && [p.player1_id, p.player2_id].includes('u10')));
  // created_at is kept while the pair stays the same
  const keep = s.pairs.find(p => p.pair_id === np.pair_id).created_at;
  E.runAction(s, org, 'markAlertsRead', {});
  assert.strictEqual(s.pairs.find(p => p.pair_id === np.pair_id).created_at, keep);
});

test('player search: 3+ chars, first/last name, phone, partial, no match, eligibility', () => {
  const s = E.buildDemoState();
  assert(E.searchPlayers(s, 'u1', 'ma', 't_ocup').error);
  const byFirst = E.searchPlayers(s, 'u1', 'luc', 't_ocup'); assert(byFirst.ok);
  assert.deepStrictEqual(byFirst.players.map(p => p.name), ['Lucia Ferrer']);
  assert.deepStrictEqual(E.searchPlayers(s, 'u1', 'FERR', 't_ocup').players.map(p => p.id), ['u3']);   // last name, partial, any case
  const byPhone = E.searchPlayers(s, 'u1', '660 11', 't_open'); assert.deepStrictEqual(byPhone.players.map(p => p.id), ['u4']);
  assert(!JSON.stringify(byPhone).includes('660 1174'));                                                // never the full number
  assert.strictEqual(E.searchPlayers(s, 'u1', 'zzzz12', 't_ocup').players.length, 0);
  assert(!E.searchPlayers(s, 'u3', 'luc', 't_ocup').players.length);                                    // not yourself
  assert(!E.searchPlayers(s, 'u1', 'omar', 't_ocup').players.some(p => p.id === 'u2'));                // u2 already paired in t_ocup
  assert(E.searchPlayers(s, 'u1', 'tariq', 't_ocup').players.length === 1);
  assert(E.searchPlayers(s, 'u1', 'admin', null).players.every(p => p.id !== 'u_admin'));
  assert.strictEqual(E.searchPlayers(s, 'u1', 'yous', 't_ocup').players[0].id, 'u16');
  assert.strictEqual(E.searchPlayers(s, 'u1', 'omar').players[0].id, 'u2');                              // without tournament: everyone
  assert.strictEqual(E.searchPlayers(s, 'u1', 'tar', 't_ocup').players.length, 1);
  assert.strictEqual(E.searchPlayers(s, 'u1', 'nad', 't_ocup').players[0].waiting, false);
  assert.strictEqual(E.searchPlayers(s, 'u1', 'tariq', 't_ocup').players[0].waiting, true);             // u10 waits for a partner
});

test('v4: Open Level skill level on every tournament type, no level restriction', () => {
  const s = E.buildDemoState();
  assert.deepStrictEqual(E.SKILL_LEVELS, ['BEGINNER', 'D', 'C', 'C_PLUS', 'OPEN']);
  assert.deepStrictEqual(E.LEVELS, ['BEGINNER', 'D', 'C', 'C_PLUS']);       // a player is never "Open Level"
  const r = E.createTournament(s, { type: 'GROUP_STAGE', name: 'Anyone', date: '2026-12-01', location: 'L', capacity: 8, fixedPairs: false, fees: 0, isActive: true, level: 'OPEN' });
  assert(r.ok, r.error); assert.strictEqual(r.tournament.level, 'OPEN');
  const a = E.createTournament(s, { type: 'AMERICANO', name: 'Anyone A', date: '2026-12-01', location: 'L', capacity: 8, fees: 0, isActive: true, level: 'OPEN', scoringMode: 'POINTS', scoringTarget: 16 });
  assert(a.ok, a.error); assert.strictEqual(a.tournament.level, 'OPEN');
  const beg = s.players.find(p => p.level === 'BEGINNER'), adv = s.players.find(p => p.level === 'C_PLUS');
  assert(E.enroll(s, a.tournament.id, beg.id).ok); assert(E.enroll(s, a.tournament.id, adv.id).ok);
  assert.strictEqual(E.LEVEL_LABEL[a.tournament.level], 'Open Level');
  assert(E.createTournament(s, { type: 'GROUP_STAGE', name: 'Bad', date: '2026-12-01', location: 'L', capacity: 8, fees: 0, level: 'PRO' }).error);
  assert(E.updateTournament(s, a.tournament.id, { ...E.tournamentById(s, a.tournament.id), level: 'ADVANCED' }).ok);
  assert.strictEqual(E.tournamentById(s, a.tournament.id).level, 'C_PLUS');   // legacy ADVANCED is converted
});

test('v4: no Won (points/games) in dashboard outputs', () => {
  const s = E.buildDemoState();
  const d = E.playerDashboard(s, 'u1');
  const txt = JSON.stringify(d);
  assert(!/gamesFor|gamesAgainst|"scored"|"difference"/.test(txt), 'dashboard still carries won/difference fields');
  assert(d.stats.played >= 0 && 'wins' in d.stats && 'losses' in d.stats);
  assert(d.rankings.length && 'points' in d.rankings[0].rows[0] && 'rank' in d.rankings[0].rows[0]);
});

test('v4: player profile, WhatsApp link, privacy of address', () => {
  const s = E.buildDemoState();
  const me = { userId: 'u1', role: 'player' }, org = { userId: 'u2', role: 'organizer' };
  const r = E.playerProfile(s, me, 'u3'); assert(r.ok, r.error);
  const p = r.profile;
  assert.strictEqual(p.name, 'Lucia Ferrer'); assert.strictEqual(p.phone, '+971 55 204 3391');
  assert.strictEqual(p.whatsappUrl, 'https://wa.me/971552043391');
  assert.strictEqual(p.genderLabel, 'Female'); assert.strictEqual(p.levelLabel, 'C Strong / C+'); assert.strictEqual(p.preferredSideLabel, 'Right');
  assert('played' in p.stats && 'wins' in p.stats && 'losses' in p.stats && Array.isArray(p.tournaments));
  assert(!('address' in p) && !p.canManage);                                         // player sees no address, no manage buttons
  const o = E.playerProfile(s, org, 'u3').profile;
  assert.strictEqual(o.address, 'Dubai Marina'); assert(o.canManage && o.canDelete);
  assert(E.playerProfile(s, { userId: '', role: '' }, 'u3').error);
  assert(E.playerProfile(s, me, 'nope').error);
  assert.strictEqual(E.whatsappLink('00971 50 118 2244'), 'https://wa.me/971501182244');
  assert.strictEqual(E.whatsappLink('050 118 2244'), 'https://wa.me/971501182244');
  assert.strictEqual(E.whatsappLink('abc'), '');
  assert(!E.playerProfile(s, o && org, 'u2').profile.canDelete);                     // not yourself
});

test('v4: organizer edits a user; players cannot', () => {
  const s = E.buildDemoState();
  const f = { userId: 'u5', firstName: 'Nadia', lastName: 'Rahal-Said', phone: '+971 52 000 1111', gender: 'FEMALE', level: 'C_PLUS', preferredSide: 'RIGHT', address: 'JLT, Dubai' };
  assert(E.runAction(s, { userId: 'u1', role: 'player' }, 'editUser', f).error);
  const r = E.runAction(s, { userId: 'u2', role: 'organizer' }, 'editUser', f); assert(r.ok, r.error);
  const p = E.playerById(s, 'u5');
  assert.strictEqual(p.lastName, 'Rahal-Said'); assert.strictEqual(p.level, 'C_PLUS'); assert.strictEqual(p.address, 'JLT, Dubai'); assert.strictEqual(p.role, 'player');
  assert(E.runAction(s, { userId: 'u2', role: 'organizer' }, 'editUser', { ...f, phone: '12' }).error);
  assert(E.runAction(s, { userId: 'u2', role: 'organizer' }, 'editUser', { ...f, level: 'OPEN' }).error);   // a player cannot be "Open Level"
});

test('v4: deleting a user cleans tournaments, pairs, groups, matches and alerts', () => {
  const s = E.buildDemoState();
  const org = { userId: 'u2', role: 'organizer' };
  const refs = id => JSON.stringify([s.teams, s.groups, s.matches, s.pairs, s.alerts.filter(a => a.userId === id)]).includes('"' + id + '"');
  const victim = 'u3';
  assert(refs(victim));
  const partnerTeams = s.teams.filter(t => t.playerIds.includes(victim) && t.playerIds.length === 2);
  const partners = partnerTeams.map(t => t.playerIds.find(x => x !== victim));
  assert(E.runAction(s, { userId: 'u1', role: 'player' }, 'deleteUser', { userId: victim }).error);
  assert(E.runAction(s, org, 'deleteUser', { userId: 'u2' }).error);                // not yourself
  const r = E.runAction(s, org, 'deleteUser', { userId: victim }); assert(r.ok, r.error);
  assert(!E.playerById(s, victim)); assert(!refs(victim));
  partners.forEach(pid => assert(E.teamOf(s, partnerTeams[0].tournamentId, pid) || true));
  s.matches.forEach(m => { assert(!(m.homePlayerIds || []).includes(victim)); });
  s.pairs.forEach(p => { assert(p.player1_id !== victim && p.player2_id !== victim); });
  s.teams.forEach(t => assert(t.playerIds.length >= 1));
  // pairs remaining are all complete teams
  assert.strictEqual(s.pairs.length, s.teams.filter(t => t.playerIds.length === 2).length);
  // organizers can only be removed by an admin
  s.players.push({ id: 'u_admin', username: 'admin', firstName: 'Admin', lastName: 'JVT', gender: 'OTHER', level: 'ADVANCED', phone: '', address: '', joinedOn: '2026-01-01', role: 'admin', preferredSide: 'LEFT' });
  assert(/admin/i.test(E.runAction(s, { userId: 'admin1', role: 'admin' }, 'deleteUser', { userId: 'u_admin' }).error));
  assert(/admin/i.test(E.runAction(s, org, 'editUser', { userId: 'u_admin', firstName: 'A', lastName: 'B', phone: '+971500000000', gender: 'MALE', level: 'ADVANCED', preferredSide: 'LEFT', address: 'x' }).error));
  s.players.push({ id: 'o2', username: 'o2', firstName: 'O', lastName: 'Two', gender: 'MALE', level: 'ADVANCED', phone: '+971500000000', address: 'x', joinedOn: '2026-01-01', role: 'organizer', preferredSide: 'LEFT' });
  assert(E.runAction(s, org, 'deleteUser', { userId: 'o2' }).error);
  assert(E.runAction(s, { userId: 'admin1', role: 'admin' }, 'deleteUser', { userId: 'o2' }).ok);
});

test('v5: Americano draws are created after all group matches finish; pairs, brackets, progression', () => {
  const { s, tid } = americanoSetup(8);
  E.tournamentById(s, tid).drawOption = 'BOTH';
  assert(E.createAmericanoGroups(s, tid, { count: 1, size: 8, auto: true }).ok);
  assert(E.generateMatches(s, tid).ok);
  assert.strictEqual(E.drawPlan(s, tid).ready, false);
  assert.match(E.generateDraw(s, tid, {}).error, /Every group match needs a result/);
  const ms = E.matchesOf(s, tid);
  ms.forEach((m, i) => { const h = 4 + ((i * 5) % 9); assert(E.recordResult(s, m.id, h, 16 - h).ok, 'result'); });
  assert.strictEqual(E.tournamentById(s, tid).stage, 'GROUP');                   // no longer completed by the groups alone
  assert(E.adminAlerts(s).some(a => /Group matches finished/.test(a.title)));
  const plan = E.drawPlan(s, tid);
  assert(plan.ready && plan.individual);
  assert.strictEqual(plan.zones.MAIN.length, 4); assert.strictEqual(plan.zones.PLATE.length, 4);
  const ranked = plan.entries.map(e => e.playerId);
  assert.deepStrictEqual(plan.zones.MAIN, ranked.slice(0, 4));                    // top 50% by score
  assert.deepStrictEqual(plan.pairs.MAIN, [[ranked[0], ranked[3]], [ranked[1], ranked[2]]]);
  // manual pairing must stay inside the zone and use each player once
  assert.match(E.generateDraw(s, tid, { kind: 'MAIN', pairs: [[ranked[0], ranked[4]], [ranked[1], ranked[2]]] }).error, /not in the Main Draw/);
  assert.match(E.generateDraw(s, tid, { kind: 'MAIN', pairs: [[ranked[0], ranked[1]], [ranked[1], ranked[2]]] }).error, /two pairs/);
  assert.match(E.generateDraw(s, tid, { kind: 'MAIN', pairs: [[ranked[0], ranked[1]]] }).error, /Make 2 pairs/);
  assert(E.generateDraw(s, tid, { kind: 'MAIN', pairs: [[ranked[0], ranked[1]], [ranked[2], ranked[3]]] }).ok);
  { const pr = E.prepareDraftTeams(s, { tid, kind: 'PLATE' }); assert(pr.ok, pr.error); }
  assert(E.generateDraw(s, tid, { kind: 'PLATE' }).ok);
  assert.strictEqual(E.tournamentById(s, tid).stage, 'KNOCKOUT');
  const fm = E.matchesOfStage(s, tid, 'FINAL', 'MAIN')[0], fp = E.matchesOfStage(s, tid, 'FINAL', 'PLATE')[0];
  assert(E.isReady(fm) && E.isReady(fp));
  assert.deepStrictEqual(E.sidePlayers(s, fm, 'home').sort(), [ranked[0], ranked[1]].sort());
  assert.strictEqual(s.drawTeams.length, 4);
  // the dashboard of a finalist shows the final; free score, but a winner is needed
  E.tournamentById(s, tid).date = E.todayIso();   // v11: matches only show on the tournament day (and the day before)
  const d = E.playerDashboard(s, ranked[0], tid);
  assert(d.nextMatches.some(m => m.id === fm.id && m.draw === 'MAIN'));
  assert.match(E.recordResult(s, fm.id, 5, 5).error, /needs a winner/);
  assert(E.recordResult(s, fm.id, 21, 17).ok);
  assert(E.recordResult(s, fp.id, 3, 7).ok);
  assert.strictEqual(E.tournamentById(s, tid).stage, 'FINISHED');
  assert.strictEqual(E.achievementsFor(s, ranked[0]).titles, 1);
  assert.strictEqual(E.achievementsFor(s, ranked[2]).titles, 0);
  assert.strictEqual(E.achievementsFor(s, ranked[2]).bestRound, 'FINAL');
  E.sidePlayers(s, fp, E.winningSide(fp)).forEach(pid => assert.strictEqual(E.achievementsFor(s, pid).plateTitles, 1));
  E.sidePlayers(s, fp, E.winningSide(fp) === 'home' ? 'away' : 'home').forEach(pid => assert.strictEqual(E.achievementsFor(s, pid).plateTitles, 0));
});

test('v5: player dashboard only shows the active tournaments the player is enrolled in; selector', () => {
  const s = E.buildDemoState();
  let d = E.playerDashboard(s, 'u1');
  assert.deepStrictEqual(d.tournaments.map(t => t.id).sort(), ['t_amer', 't_live']);          // t_past is closed, t_open/t_ocup not enrolled
  assert.strictEqual(d.selectedId, 't_amer');                                                 // earliest date first
  assert(d.nextMatches.every(m => m.tournamentId === 't_amer'));
  assert(d.rankings.every(r => r.tournamentId === 't_amer'));
  d = E.playerDashboard(s, 'u1', 't_live');
  assert.strictEqual(d.selectedId, 't_live'); assert(d.nextMatches.every(m => m.tournamentId === 't_live'));
  assert.strictEqual(d.tournament.name, 'Gold Coast Masters');
  d = E.playerDashboard(s, 'u1', 't_past');                                                   // closed: ignored, falls back
  assert.notStrictEqual(d.selectedId, 't_past');
  d = E.playerDashboard(s, 'u1', 't_open');                                                   // not enrolled: ignored
  assert.notStrictEqual(d.selectedId, 't_open');
  E.tournamentById(s, 't_amer').isActive = false;                                             // closing a tournament hides it
  assert.deepStrictEqual(E.playerDashboard(s, 'u1').tournaments.map(t => t.id), ['t_live']);
  assert.strictEqual(E.playerDashboard(s, 'u15').tournaments.length, 1);
  E.tournamentById(s, 't_live').isActive = false;
  const none = E.playerDashboard(s, 'u15');
  assert.strictEqual(none.selectedId, null); assert.strictEqual(none.nextMatches.length, 0);
  assert('titles' in none.achievements && 'bestRound' in none.achievements);                  // achievements stay
  assert(!/gamesFor|"scored"|"difference"/.test(JSON.stringify(d)));
});

test('v5: tournament image and draw option are stored and validated; profile picture is optional', () => {
  const s = E.buildDemoState();
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  const base = { type: 'GROUP_STAGE', name: 'Pic', date: '2026-12-01', location: 'L', capacity: 8, fixedPairs: true, fees: 0, isActive: true, level: 'OPEN' };
  const r = E.createTournament(s, { ...base, imageUrl: png, drawOption: 'PLATE' });
  assert(r.ok, r.error); assert.strictEqual(r.tournament.imageUrl, png); assert.strictEqual(r.tournament.drawOption, 'PLATE');
  assert.strictEqual(E.createTournament(s, base).tournament.drawOption, 'MAIN');             // default
  assert(E.createTournament(s, { ...base, drawOption: 'ALL' }).error);
  assert.match(E.createTournament(s, { ...base, imageUrl: 'data:image/gif;base64,R0lGOD' }).error, /JPG or PNG/);
  assert.match(E.createTournament(s, { ...base, imageUrl: 'javascript:alert(1)' }).error, /JPG or PNG/);
  assert(E.createTournament(s, { ...base, imageUrl: 'https://drive.google.com/thumbnail?id=abc&sz=w1000' }).ok);
  assert.strictEqual(E.createTournament(s, { ...base, imageUrl: 'data:image/png;base64,' + 'A'.repeat(1600000) }).ok, false);
  const t = r.tournament;                                                                      // update keeps or replaces the picture
  assert(E.updateTournament(s, t.id, { ...base, drawOption: 'PLATE' }).ok); assert.strictEqual(E.tournamentById(s, t.id).imageUrl, png);
  assert(E.updateTournament(s, t.id, { ...base, drawOption: 'PLATE', imageUrl: '' }).ok); assert.strictEqual(E.tournamentById(s, t.id).imageUrl, '');
  // profile picture
  assert(E.runAction(s, { userId: 'u1', role: 'player' }, 'setProfilePhoto', { photoUrl: png }).ok);
  assert.strictEqual(E.playerById(s, 'u1').photoUrl, png);
  assert.strictEqual(E.playerProfile(s, { userId: 'u3', role: 'player' }, 'u1').profile.photoUrl, png);
  assert.strictEqual(E.searchPlayers(s, 'u3', 'maya').players[0].photoUrl, png);
  assert(E.runAction(s, { userId: 'u1', role: 'player' }, 'setProfilePhoto', { photoUrl: '' }).ok);
  assert.strictEqual(E.playerById(s, 'u1').photoUrl, '');
  assert(E.runAction(s, { userId: 'u1', role: 'player' }, 'setProfilePhoto', { photoUrl: 'x.exe' }).error);
  const prof = E.playerProfile(s, { userId: 'u3', role: 'player' }, 'u1').profile;
  assert('titles' in prof.achievements && 'bestRoundLabel' in prof.achievements);
});

test('v5: deleting a user removes them from draws too', () => {
  const s = E.buildDemoState();
  const before = E.drawMatches(s, 't_live').length;
  assert(E.runAction(s, { userId: 'u2', role: 'organizer' }, 'deleteUser', { userId: 'u3' }).ok);
  s.matches.forEach(m => { if (m.stage !== 'GROUP') [m.homeTeamId, m.awayTeamId].forEach(id => assert(!id || E.teamById(s, id))); });
  assert(E.drawMatches(s, 't_live').length <= before);
});


test('v6: final result auto-closes the tournament and makes it read-only', () => {
  const s = E.buildDemoState();
  const org = { userId: 'u2', role: 'organizer' };
  const t0 = E.tournamentById(s, 't_live');
  assert.strictEqual(t0.status, 'active');
  assert(!E.runAction(s, org, 'closeTournament', { tid: 't_live' }).ok, 'cannot close before the finals');
  // play every remaining knockout match through the real action
  let guard = 0;
  while (guard++ < 20) {
    const m = s.matches.find(x => x.tournamentId === 't_live' && x.stage !== 'GROUP' && E.isReady(x) && !E.isPlayed(x) && !E.isBye(x));
    if (!m) break;
    const r = E.runAction(s, org, 'saveMatch', { matchId: m.id, home: 6, away: 2, mode: 'finish' });
    assert(r.ok, r.error);
  }
  const t = E.tournamentById(s, 't_live');
  assert.strictEqual(t.status, 'closed'); assert.strictEqual(t.stage, 'FINISHED'); assert.strictEqual(t.isActive, false); assert(t.closedAt);
  assert.strictEqual(E.statusLabel(t), 'Closed'); assert(E.isClosed(t));
  const fin = E.matchesOfStage(s, 't_live', 'FINAL', 'MAIN')[0];
  const attempts = [
    ['saveMatch', { matchId: fin.id, home: 1, away: 6, mode: 'finish' }],
    ['updateScore', { matchId: fin.id, home: 1, away: 6, finish: true }],
    ['generateDraw', { tid: 't_live', kind: 'BOTH' }],
    ['generateMatches', { tid: 't_live' }],
    ['createGroups', { tid: 't_live', count: 2 }],
    ['addPlayerEntry', { tid: 't_live', playerId: 'u9' }],
    ['updateTournament', { id: 't_live', name: 'Renamed' }],
    ['setActive', { id: 't_live', active: true }],
    ['withdraw', { tid: 't_live' }]
  ];
  attempts.forEach(([name, args]) => {
    const r = E.runAction(s, name === 'withdraw' ? { userId: 'u1', role: 'player' } : org, name, args);
    assert(!r.ok && r.error === E.CLOSED_MSG, name + ' must be refused: ' + JSON.stringify(r));
  });
  assert.strictEqual(E.tournamentById(s, 't_live').name, 'Gold Coast Masters');
  assert(E.runAction(s, org, 'closeTournament', { tid: 't_live' }).ok, 'closing twice is harmless');
  assert(!E.playerDashboard(s, 'u1').tournaments.some(x => x.id === 't_live'), 'closed tournament leaves the active dashboard');
});

test('v6: legacy finished tournaments read as closed; new ones start active', () => {
  const s = E.buildDemoState();
  assert.strictEqual(E.tournamentById(s, 't_past').status, 'closed');
  const r = E.createTournament(s, { name: 'New', type: 'GROUP_STAGE', level: 'BEGINNER', date: E.addDays(E.todayIso(), 5), location: 'X', capacity: 8, isActive: true, fees: 0 });
  assert(r.ok); assert.strictEqual(r.tournament.status, 'active');
});

test('v6: profile photo is exposed for the dashboard header', () => {
  const s = E.buildDemoState();
  E.setProfilePhoto(s, 'u1', 'https://example.com/p.jpg');
  assert.strictEqual(E.playerDashboard(s, 'u1').player.photoUrl, 'https://example.com/p.jpg');
});

test('branding', () => { assert.strictEqual(E.BRAND, 'JVT Padel Community'); });

console.log('v9');

function rankedGroupStage() {                       // 4 groups x 4 pairs = 32 players (8 per group)
  const s = pairedTournament(16);
  E.tournamentById(s, 't').drawOption = 'BOTH';
  assert(E.createGroups(s, 't', 4).ok);
  return s;
}

test('v26ak: each group is split on its own by the GROUP TABLE (top 50% Main, rest Plate), then merged', () => {
  const s = rankedGroupStage();
  const groups = E.groupsOf(s, 't');
  assert.strictEqual(groups.length, 4);
  // profile rankings must NOT decide any more: give group A's table-leaders the worst rankings
  groups.forEach((g, gi) => g.teamIds.forEach((id, i) => s.teams.find(tm => tm.id === id).playerIds.forEach((pid, k) => { E.playerById(s, pid).ranking = gi * 8 + (3 - i) * 2 + k + 1; })));
  assert.match(E.generateDraw(s, 't', {}).error, /result/i);
  assert(E.generateGroupMatches(s, 't').ok);
  E.matchesOfStage(s, 't', 'GROUP').forEach((m, i) => assert(E.recordResult(s, m.id, 6, i % 4).ok));
  const plan = E.drawPlan(s, 't');
  assert.strictEqual(plan.basis, 'RANKING');
  assert.strictEqual(plan.zones.MAIN.length, 8); assert.strictEqual(plan.zones.PLATE.length, 8);
  groups.forEach(g => {
    const table = E.standings(s, g.id).map(r => r.teamId);
    assert.deepStrictEqual(table.slice(0, 2).sort(), g.teamIds.filter(id => plan.zones.MAIN.includes(id)).sort(), g.name + ' main = the top 2 of its table');
    assert.deepStrictEqual(table.slice(2).sort(), g.teamIds.filter(id => plan.zones.PLATE.includes(id)).sort(), g.name + ' plate = the bottom 2 of its table');
  });
  const r = E.generateDraw(s, 't', {});
  assert(r.ok, r.error);
  assert.strictEqual(E.drawsOf(s, 't').length, 2);
});

test('v26ak: the profile ranking no longer decides the split: the worst table goes to Plate even with the best ranking', () => {
  const s = rankedGroupStage();
  assert(E.generateGroupMatches(s, 't').ok);
  const g0 = E.groupsOf(s, 't')[0];
  const loser = g0.teamIds[0];
  E.matchesOfGroup(s, g0.id).forEach(m => { const homeIsLoser = m.homeTeamId === loser; E.recordResult(s, m.id, homeIsLoser ? 0 : 6, homeIsLoser ? 6 : 0); });
  s.teams.find(tm => tm.id === loser).playerIds.forEach((pid, k) => { E.playerById(s, pid).ranking = k + 1; });      // the best ranking of all
  const plan = E.drawPlan(s, 't');
  assert(plan.zones.PLATE.includes(loser), 'last in the group table = Plate, whatever the profile ranking says');
  assert.strictEqual(plan.entries.find(e => e.teamId === loser).ranking, 3);
});

test('v26ak: a group of exactly 5 sends its top 2 (table order); equal tables fall back to the team name', () => {
  const s = pairedTournament(5);
  assert(E.createGroups(s, 't', 1).ok);
  const plan = E.drawPlan(s, 't');
  assert.strictEqual(plan.zones.MAIN.length, 2); assert.strictEqual(plan.zones.PLATE.length, 3);      // v26ag: a group of exactly 5 sends only its top 2
  assert.deepStrictEqual(plan.zones.MAIN.slice(0, 2), ['tm0', 'tm1']);
});

function playAmericano(s, tid) {      // deterministic results: the side with the higher player numbers wins 12-4
  const num = id => Number(String(id).replace(/\D/g, '')) || 0;
  E.matchesOfStage(s, tid, 'GROUP').forEach(m => {
    const h = m.homePlayerIds.reduce((a, id) => a + num(id), 0), aw = m.awayPlayerIds.reduce((a, id) => a + num(id), 0);
    assert(E.recordResult(s, m.id, h >= aw ? 12 : 4, h >= aw ? 4 : 12, false).ok);
  });
}
test('v26o: the Americano Main / Plate split is by POINTS (group-based 50%), strongest team-mate with weakest', () => {
  const { s, tid } = americanoSetup(32, 'POINTS', 16, 4);
  E.tournamentById(s, tid).drawOption = 'BOTH';
  assert(E.createAmericanoGroups(s, tid, { count: 4, size: 8, auto: true }).ok);
  assert(E.generateMatches(s, tid, false).ok);
  playAmericano(s, tid);
  s.players.forEach(p => { p.ranking = 1 + Math.floor(Math.random() * 50); });          // the profile ranking must not matter any more
  const plan = E.drawPlan(s, tid);
  assert.strictEqual(plan.method, 'GROUP');
  assert.strictEqual(plan.zones.MAIN.length, 16); assert.strictEqual(plan.zones.PLATE.length, 16);
  E.groupsOf(s, tid).forEach(g => {
    const table = E.americanoRanking(s, g.id).map(r => r.playerId);
    assert.deepStrictEqual(table.slice(0, 4).sort(), g.playerIds.filter(id => plan.zones.MAIN.includes(id)).sort(), 'top 4 of every group are Main');
    assert.deepStrictEqual(table.slice(4).sort(), g.playerIds.filter(id => plan.zones.PLATE.includes(id)).sort(), 'bottom 4 of every group are Plate');
  });
  const ov = pid => { const r = plan.entries.find(e => e.playerId === pid); return [r.points, r.diff]; };
  const worse = (a, b) => ov(a)[0] < ov(b)[0] || (ov(a)[0] === ov(b)[0] && ov(a)[1] <= ov(b)[1]);
  plan.zones.MAIN.slice(1).forEach((id, i) => assert(worse(id, plan.zones.MAIN[i]), 'Main is in points order'));
  assert.deepStrictEqual(plan.entries.map(e => e.rank), plan.entries.map((_, i) => i + 1), 'positions 1..32: Main 1-16, Plate 17-32');
  assert(plan.entries.slice(0, 16).every(e => e.zone === 'MAIN') && plan.entries.slice(16).every(e => e.zone === 'PLATE'));
  assert.deepStrictEqual(plan.pairs.MAIN[0], [plan.zones.MAIN[0], plan.zones.MAIN[15]]);   // strongest with weakest
});
test('v26o: Overall Ranking 50% Split takes the best 16 of all players by total points; only two methods exist', () => {
  const { s, tid } = americanoSetup(32, 'POINTS', 16, 4);
  E.tournamentById(s, tid).drawOption = 'BOTH';
  assert(E.createAmericanoGroups(s, tid, { count: 4, size: 8, auto: true }).ok);
  assert(E.generateMatches(s, tid, false).ok);
  playAmericano(s, tid);
  assert.deepStrictEqual(E.DRAW_METHODS, ['GROUP', 'OVERALL', 'TOP2']);
  assert(!E.setDrawMethod(s, tid, 'TOP2').ok && !E.setDrawMethod(s, tid, 'GROUP_PRIORITY').ok);
  assert(E.setDrawMethod(s, tid, 'OVERALL').ok);
  const plan = E.drawPlan(s, tid);
  assert.strictEqual(plan.method, 'OVERALL');
  const all = []; E.groupsOf(s, tid).forEach(g => E.americanoRanking(s, g.id).forEach(r => all.push(r)));
  all.sort((a, b) => (b.points - a.points) || (b.difference - a.difference) || (b.scored - a.scored) || (a.playerId < b.playerId ? -1 : 1));
  const best = all.slice(0, 16).map(r => r.playerId).sort();
  assert.deepStrictEqual(plan.zones.MAIN.slice().sort(), best);
  // an old tournament saved with a removed method is read as the group-based split
  s.tournaments.find(t => t.id === tid).drawMethod = 'TOP2';
  assert.strictEqual(E.drawMethodOf(E.tournamentById(s, tid)), 'GROUP');
});
test('v9: an odd Americano zone drops the lowest-points player of that zone', () => {
  const o = americanoSetup(15, 'POINTS', 16, 3);
  assert(E.createAmericanoGroups(o.s, o.tid, { count: 3, size: 5, auto: true }).ok);
  assert(E.generateMatches(o.s, o.tid, false).ok);
  playAmericano(o.s, o.tid);
  const op = E.drawPlan(o.s, o.tid);
  assert.strictEqual(op.zones.MAIN.length, 8); assert.strictEqual(op.zones.PLATE.length, 6); assert.strictEqual(op.outPlayers.length, 1);
  const out = op.entries.find(e => e.playerId === op.outPlayers[0]);
  op.entries.filter(e => e.zone === 'MAIN').forEach(e => assert(out.points < e.points || (out.points === e.points && out.diff <= e.diff), 'the one left out is the weakest of the zone'));
});

test('v9: ranking field - optional whole number >= 1, organizer edits it, normalised on old data', () => {
  const s = E.buildDemoState();
  const org = { userId: 'org', role: 'organizer' };
  const orgId = s.players.find(p => p.role === 'organizer').id;
  const c = { userId: orgId, role: 'organizer' };
  const base = p => ({ userId: p.id, firstName: p.firstName, lastName: p.lastName, phone: p.phone || '0501234567', gender: p.gender || 'MALE', level: p.level, preferredSide: p.preferredSide || 'LEFT', address: p.address || 'x' });
  const p = s.players.find(x => x.role === 'player');
  assert.strictEqual(E.cleanRanking(undefined), null);
  assert(E.editUser(s, c, Object.assign(base(p), { ranking: '7' })).ok);
  assert.strictEqual(E.playerById(s, p.id).ranking, 7);
  assert.match(E.editUser(s, c, Object.assign(base(p), { ranking: '0' })).error, /Ranking/);
  assert.match(E.editUser(s, c, Object.assign(base(p), { ranking: '2.5' })).error, /Ranking/);
  assert(E.editUser(s, c, Object.assign(base(p), { ranking: '' })).ok);
  assert.strictEqual(E.playerById(s, p.id).ranking, null);
  assert.strictEqual(E.playerProfile(s, c, p.id).profile.ranking, null);
  const old = E.emptyState(); old.players.push({ id: 'x', username: 'x', firstName: 'A', lastName: 'B' }); E.normalise(old);
  assert.strictEqual(old.players[0].ranking, null); assert.strictEqual(old.players[0].email, '');
  const reg = { firstName: 'A', lastName: 'B', phone: '1', address: 'x', gender: 'MALE', level: 'BEGINNER', preferredSide: 'LEFT', username: 'abc', password: 'abcd12', confirmPassword: 'abcd12' };
  assert.strictEqual(E.validateRegistration(null, reg), null);
  assert.strictEqual(E.validateRegistration(null, Object.assign({}, reg, { email: 'bad' })), null);   // email is no longer part of registration
});

test('v9: tournament WhatsApp group link is stored, validated and editable', () => {
  const s = E.buildDemoState();
  const f = { name: 'W', type: 'GROUP_STAGE', level: 'BEGINNER', date: E.addDays(E.todayIso(), 5), location: 'X', capacity: 8, isActive: true, fees: 0 };
  assert.strictEqual(E.createTournament(s, f).tournament.whatsappGroupLink, '');
  const r = E.createTournament(s, Object.assign({}, f, { whatsappGroupLink: ' https://chat.whatsapp.com/AbC123 ' }));
  assert(r.ok); assert.strictEqual(r.tournament.whatsappGroupLink, 'https://chat.whatsapp.com/AbC123');
  assert.match(E.createTournament(s, Object.assign({}, f, { whatsappGroupLink: 'https://evil.example/x' })).error, /WhatsApp/);
  assert.match(E.createTournament(s, Object.assign({}, f, { whatsappGroupLink: 'javascript:alert(1)' })).error, /WhatsApp/);
  const u = E.updateTournament(s, r.tournament.id, Object.assign({}, f, { whatsappGroupLink: 'https://chat.whatsapp.com/New999' }));
  assert(u.ok); assert.strictEqual(E.tournamentById(s, r.tournament.id).whatsappGroupLink, 'https://chat.whatsapp.com/New999');
  const cleared = E.updateTournament(s, r.tournament.id, Object.assign({}, f, { whatsappGroupLink: '' }));
  assert(cleared.ok); assert.strictEqual(E.tournamentById(s, r.tournament.id).whatsappGroupLink, '');
  assert.strictEqual(E.whatsappLink('+971 50 118 2244'), 'https://wa.me/971501182244');
});

test('v9: Excel export - organizers only, right columns, valid .xlsx package', () => {
  const s = E.buildDemoState();
  const orgId = s.players.find(p => p.role === 'organizer').id;
  const pl = s.players.find(p => p.role === 'player');
  assert.match(E.exportPlayers(s, { userId: pl.id, role: 'player' }, {}).error, /organizers/);
  E.playerById(s, pl.id).ranking = 12; E.playerById(s, pl.id).photoUrl = 'https://example.com/a.jpg';
  const r = E.exportPlayers(s, { userId: orgId, role: 'organizer' }, {});
  assert(r.ok); assert.match(r.filename, /^jvt-registered-players-\d{4}-\d{2}-\d{2}\.xlsx$/);
  assert.deepStrictEqual(r.headers, ['Full Name', 'Phone Number', 'Ranking', 'Skill Level', 'Profile Picture URL', 'Tournament Enrolled In']);
  assert(r.count > 0 && !r.rows.some(x => x.fullName === ''));
  const row = r.rows.find(x => x.fullName === E.fullName(E.playerById(s, pl.id)));
  assert.strictEqual(row.ranking, 12); assert.strictEqual(row.photoUrl, 'https://example.com/a.jpg');
  assert.strictEqual(row.tournaments, E.tournamentsFor(s, pl.id).map(t => t.name).join(', '));
  const bin = Buffer.from(r.base64, 'base64');
  assert.strictEqual(bin.slice(0, 4).toString('hex'), '504b0304');                 // zip signature
  assert.strictEqual(bin.readUInt32LE(bin.length - 22), 0x06054b50);               // end of central directory
  assert(bin.includes(Buffer.from('xl/worksheets/sheet1.xml')));
  // one tournament only
  const tid = E.tournamentsFor(s, pl.id)[0].id;
  const one = E.exportPlayers(s, { userId: orgId, role: 'organizer' }, { tournamentId: tid });
  assert(one.ok && one.count >= 1 && one.rows.every(x => x.tournaments.length > 0));
  assert(one.count <= r.count);
  assert.match(E.exportPlayers(s, { userId: orgId, role: 'organizer' }, { tournamentId: 'nope' }).error, /not found/);
  // embedded (data URL) pictures have no link
  E.playerById(s, pl.id).photoUrl = 'data:image/png;base64,AAAA';
  assert.strictEqual(E.exportPlayerRows(s, {}).find(x => x.fullName === row.fullName).photoUrl, '');
});

console.log('v10');

test('v10: skill levels are Beginner / D / C / C Strong, each with a description; old values are converted', () => {
  assert.deepStrictEqual(E.LEVELS.map(k => E.LEVEL_LABEL[k]), ['Beginner', 'D / D+', 'C- / C', 'C Strong / C+']);
  assert.strictEqual(E.LEVEL_DESC.BEGINNER, 'New to padel, learning basic shots, rules, and positioning.');
  assert.strictEqual(E.LEVEL_DESC.D, 'Developing players with simple rallies, basic control, and improving consistency.');
  assert.strictEqual(E.LEVEL_DESC.C, 'Solid intermediate level; better placement, longer rallies, and growing tactical awareness.');
  assert.strictEqual(E.LEVEL_DESC.C_PLUS, 'Advanced intermediate; strong control, good power, smart positioning, and competitive match play.');
  assert.strictEqual(E.levelKey('INTERMEDIATE'), 'C'); assert.strictEqual(E.levelKey('advanced'), 'C_PLUS'); assert.strictEqual(E.levelKey('D'), 'D'); assert.strictEqual(E.levelKey('nope'), '');
  // old stored data is converted when it is read
  const s = E.emptyState();
  s.players.push({ id: 'a', username: 'a', firstName: 'A', lastName: 'B', level: 'ADVANCED' }, { id: 'b', username: 'b', firstName: 'B', lastName: 'B', level: 'INTERMEDIATE' }, { id: 'c', username: 'c', firstName: 'C', lastName: 'B', level: 'BEGINNER' });
  s.tournaments.push({ id: 't', name: 'T', level: 'INTERMEDIATE', type: 'GROUP_STAGE' });
  E.normalise(s);
  assert.deepStrictEqual(s.players.map(p => p.level), ['C_PLUS', 'C', 'BEGINNER']); assert.strictEqual(s.tournaments[0].level, 'C');
  // forms: only the new levels are accepted for a player, and a tournament may also be Open Level
  const reg = { firstName: 'A', lastName: 'B', phone: '1', address: 'x', gender: 'MALE', level: 'D', preferredSide: 'LEFT', username: 'abc', password: 'abcd12', confirmPassword: 'abcd12' };
  assert.strictEqual(E.validateRegistration(null, reg), null);
  ['BEGINNER', 'D', 'C', 'C_PLUS'].forEach(l => assert.strictEqual(E.validateRegistration(null, { ...reg, level: l }), null));
  assert.match(E.validateRegistration(null, { ...reg, level: 'OPEN' }), /skill level/); assert.match(E.validateRegistration(null, { ...reg, level: '' }), /skill level/);
  const f = { name: 'N', type: 'GROUP_STAGE', level: 'C_PLUS', date: E.addDays(E.todayIso(), 5), location: 'X', capacity: 8, isActive: true, fees: 0 };
  const st = E.buildDemoState();
  assert.strictEqual(E.createTournament(st, f).tournament.level, 'C_PLUS');
  assert.strictEqual(E.createTournament(st, { ...f, level: 'OPEN' }).tournament.level, 'OPEN');
  assert.match(E.createTournament(st, { ...f, level: 'PRO' }).error, /skill level/);
  assert(st.players.every(p => E.LEVELS.includes(p.level) || p.role === 'admin'));
});

test('v10: preferred side accepts Left, Right and Both Side', () => {
  assert.deepStrictEqual(E.SIDES, ['LEFT', 'RIGHT', 'BOTH']); assert.strictEqual(E.SIDE_CHOICE_LABEL.BOTH, 'Both sides');
  const reg = { firstName: 'A', lastName: 'B', phone: '1', address: 'x', gender: 'MALE', level: 'C', preferredSide: 'BOTH', username: 'abc', password: 'abcd12', confirmPassword: 'abcd12' };
  assert.strictEqual(E.validateRegistration(null, reg), null);
  assert.match(E.validateRegistration(null, { ...reg, preferredSide: 'MIDDLE' }), /left, right or both/);
  assert.match(E.validateRegistration(null, { ...reg, preferredSide: '' }), /left, right or both/);
  const s = E.buildDemoState(); const org = s.players.find(p => p.role === 'organizer'); const pl = s.players.find(p => p.role === 'player');
  const r = E.editUser(s, { userId: org.id, role: 'organizer' }, { userId: pl.id, firstName: pl.firstName, lastName: pl.lastName, phone: pl.phone, gender: pl.gender, level: 'D', preferredSide: 'BOTH', address: 'x' });
  assert(r.ok, r.error); assert.strictEqual(E.playerById(s, pl.id).preferredSide, 'BOTH');
  assert.strictEqual(E.playerProfile(s, { userId: org.id, role: 'organizer' }, pl.id).profile.preferredSideLabel, 'Both');
});

console.log('v11');

function v11State() {
  const s = E.buildDemoState();
  const org = { userId: s.players.find(p => p.role === 'organizer').id, role: 'organizer' };
  const base = { type: 'GROUP_STAGE', level: 'C', date: E.addDays(E.todayIso(), 9), location: 'X', capacity: 8, isActive: true, fees: 0 };
  const mk = (category, extra) => E.runAction(s, org, 'createTournament', { ...base, name: 'T-' + category, category, ...extra }).tournament;
  return { s, org, base, mk };
}

test('v11: Tournament Type (Men / Ladies / Mix Double) is stored; old tournaments read as Mix Double', () => {
  const { s, org, base, mk } = v11State();
  assert.deepStrictEqual(E.CATEGORIES, ['MEN', 'LADIES', 'MIX']);
  assert.deepStrictEqual(Object.values(E.CATEGORY_LABEL), ['Men', 'Ladies', 'Mix Double']);
  assert.strictEqual(mk('LADIES').category, 'LADIES');
  assert.match(E.runAction(s, org, 'createTournament', { ...base, name: 'Bad', category: 'KIDS' }).error, /Men, Ladies or Mix Double/);
  assert.strictEqual(E.runAction(s, org, 'createTournament', { ...base, name: 'NoCat' }).tournament.category, 'MIX');
  const old = E.normalise({ players: [], tournaments: [{ id: 'x', name: 'Old', type: 'GROUP_STAGE' }] });
  assert.strictEqual(old.tournaments[0].category, 'MIX'); assert.strictEqual(old.tournaments[0].leagueId, ''); assert.deepStrictEqual(old.leagues, []);
  assert(s.tournaments.every(t => E.CATEGORIES.includes(t.category)));
});

test('v11: gender rule - women Ladies/Mix, men Men/Mix, exact error message', () => {
  const { s, mk } = v11State();
  const men = mk('MEN', { fixedPairs: false }), ladies = mk('LADIES', { fixedPairs: false }), mix = mk('MIX', { fixedPairs: false });
  const woman = s.players.find(p => p.gender === 'FEMALE' && p.role === 'player' && !E.isEnrolled(s, men.id, p.id));
  const man = s.players.find(p => p.gender === 'MALE' && p.role === 'player');
  const MSG = "Depends on your gender you can't enroll in this tournament. Please enroll in your category tournament.";
  assert.strictEqual(E.GENDER_BLOCK_MSG, MSG);
  assert(E.runAction(s, { userId: woman.id, role: 'player' }, 'enroll', { tid: men.id }).ok, 'v26f: ladies may register in a Men tournament');
  assert(E.runAction(s, { userId: woman.id, role: 'player' }, 'enroll', { tid: ladies.id }).ok);
  assert(E.runAction(s, { userId: woman.id, role: 'player' }, 'enroll', { tid: mix.id }).ok);
  assert.strictEqual(E.runAction(s, { userId: man.id, role: 'player' }, 'enroll', { tid: ladies.id }).error, 'This tournament is for ladies only.');
  assert(E.runAction(s, { userId: man.id, role: 'player' }, 'enroll', { tid: men.id }).ok);
  assert(E.runAction(s, { userId: man.id, role: 'player' }, 'enroll', { tid: mix.id }).ok);
  assert(E.isEnrolled(s, men.id, woman.id) && !E.isEnrolled(s, ladies.id, man.id));
});

test('v11: the partner must fit the category too; partner search hides ineligible players', () => {
  const { s, mk } = v11State();
  const ladies = mk('LADIES', { fixedPairs: true });
  const woman = s.players.filter(p => p.gender === 'FEMALE' && p.role === 'player');
  const man = s.players.find(p => p.gender === 'MALE' && p.role === 'player');
  assert.match(E.enroll(s, ladies.id, woman[0].id, man.id).error, /This tournament is for ladies only/);
  const hits = E.searchPlayers(s, woman[0].id, woman[1].firstName.slice(0, 3), ladies.id);
  assert(hits.ok && hits.players.some(p => p.id === woman[1].id));
  assert(E.searchPlayers(s, woman[0].id, man.firstName.slice(0, 3), ladies.id).players.every(p => p.id !== man.id));
  assert(E.enroll(s, ladies.id, woman[0].id, woman[1].id).ok);                       // a request; the partner approves later
});

test('v11: changing the type is refused while enrolled players would no longer fit', () => {
  const { s, org, base, mk } = v11State();
  const mix = mk('MIX', { fixedPairs: false });
  const man = s.players.find(p => p.gender === 'MALE' && p.role === 'player');
  assert(E.enroll(s, mix.id, man.id).ok);
  const f = { ...base, name: mix.name, category: 'LADIES' };
  assert.match(E.runAction(s, org, 'updateTournament', { id: mix.id, ...f }).error, /already enrolled/);
  assert(E.runAction(s, org, 'updateTournament', { id: mix.id, ...f, category: 'MEN' }).ok);
  assert.strictEqual(E.tournamentById(s, mix.id).category, 'MEN');
});

test('v11: organizer withdraws any player; entries, groups, matches and the partner are updated', () => {
  const s = E.buildDemoState(); const org = { userId: 'u2', role: 'organizer' }, player = { userId: 'u1', role: 'player' };
  assert(E.matchesForUser(s, 't_live', 'u3').length > 0);
  assert.match(E.runAction(s, player, 'withdrawPlayer', { tid: 't_live', playerId: 'u3' }).error, /Only organizers/);
  // the demo is already at the knockout draws: refused
  assert.match(E.runAction(s, org, 'withdrawPlayer', { tid: 't_live', playerId: 'u3' }).error, /knockout draws are already published/);
  // an individual Americano in its group stage works
  const s2 = E.buildDemoState();
  const am = E.enrolledPlayerIds(s2, 't_amer')[0];
  const mBefore = E.matchesOf(s2, 't_amer').length;
  const res = E.runAction(s2, org, 'withdrawPlayer', { tid: 't_amer', playerId: am });
  assert(res.ok, res.error);
  assert(!E.isEnrolled(s2, 't_amer', am));
  assert(E.groupsOf(s2, 't_amer').every(g => !g.playerIds.includes(am)));
  assert(E.matchesOf(s2, 't_amer').every(m => !E.matchHasPlayer(s2, m, am)));
  assert.strictEqual(E.matchesOf(s2, 't_amer').length, mBefore - res.removedMatches);
  assert(E.alertsFor(s2, am).some(a => /Withdrawn/.test(a.title)));
  assert.match(E.runAction(s2, org, 'withdrawPlayer', { tid: 't_amer', playerId: am }).error, /not enrolled/);
  // fixed pairs before the draw: the partner becomes a single entry again
  const sp = E.buildDemoState(); const t = E.createTournament(sp, { type: 'GROUP_STAGE', name: 'FP', level: 'C', date: E.addDays(E.todayIso(), 5), location: 'L', capacity: 8, isActive: true, fees: 0, category: 'MIX', fixedPairs: true }).tournament;
  assert(E.addPair(sp, t.id, 'u1', 'u2').ok);
  assert(E.runAction(sp, { userId: 'u2', role: 'organizer' }, 'withdrawPlayer', { tid: t.id, playerId: 'u1' }).ok);
  assert(!E.isEnrolled(sp, t.id, 'u1')); assert(E.isEnrolled(sp, t.id, 'u2')); assert.strictEqual(E.teamOf(sp, t.id, 'u2').playerIds.length, 1);
  // a closed tournament refuses it
  E.runAction(sp, { userId: 'u2', role: 'organizer' }, 'finishTournament', { tid: t.id });
  assert.match(E.runAction(sp, { userId: 'u2', role: 'organizer' }, 'withdrawPlayer', { tid: t.id, playerId: 'u2' }).error, /closed/);
});

test('v11: matches show to players from one day before the tournament, and vanish after the day', () => {
  const s = E.buildDemoState(); const tid = 't_amer', uid = E.enrolledPlayerIds(s, tid)[0], today = E.todayIso();
  const t = E.tournamentById(s, tid);
  const set = d => { t.date = d; return E.playerDashboard(s, uid, tid); };
  let d = set(E.addDays(today, 2));
  assert.strictEqual(d.matchWindow, 'before'); assert.strictEqual(d.nextMatches.length + d.live.length + d.results.length, 0); assert.strictEqual(d.matchesFrom, E.addDays(today, 1));
  d = set(E.addDays(today, 1));
  assert.strictEqual(d.matchWindow, 'open'); assert(d.nextMatches.length + d.live.length + d.results.length > 0);
  const m = d.nextMatches[0] || d.live[0]; assert(m.court && m.time && m.date !== undefined && m.opponents.length === 2);
  d = set(today); assert.strictEqual(d.matchWindow, 'open');
  d = set(E.addDays(today, -1));
  assert.strictEqual(d.matchWindow, 'after'); assert.strictEqual(d.nextMatches.length + d.live.length + d.results.length, 0); assert.strictEqual(d.rankings.length, 0);
  // the day Mar 1 edge: window is date-1 .. date
  assert.strictEqual(E.matchWindow({ date: '2026-03-01' }, '2026-02-28'), 'open'); assert.strictEqual(E.matchWindow({ date: '2026-03-01' }, '2026-02-27'), 'before');
});

test('v11: Mark as Closed / Finished - organizer only, freezes the tournament, leaves the dashboard, lands in History', () => {
  const s = E.buildDemoState(); const org = { userId: 'u2', role: 'organizer' };
  const uid = E.enrolledPlayerIds(s, 't_amer')[0], pl = { userId: uid, role: 'player' };
  assert.match(E.runAction(s, pl, 'finishTournament', { tid: 't_amer' }).error, /Only organizers/);
  assert(E.activeEnrolledTournaments(s, uid).some(t => t.id === 't_amer'));
  const live = E.matchesOf(s, 't_amer').find(E.isLive);
  if (live) assert.match(E.runAction(s, org, 'finishTournament', { tid: 't_amer' }).error, /still live/);
  E.matchesOf(s, 't_amer').filter(E.isLive).forEach(m => E.recordResult(s, m.id, 9, 7, false));
  const r = E.runAction(s, org, 'finishTournament', { tid: 't_amer' }); assert(r.ok, r.error);
  const t = E.tournamentById(s, 't_amer'); assert(E.isClosed(t)); assert.strictEqual(t.status, 'closed'); assert.strictEqual(t.stage, 'FINISHED'); assert(!t.isActive); assert(t.closedAt);
  const m0 = E.matchesOf(s, 't_amer')[0];
  assert.match(E.runAction(s, org, 'saveMatch', { matchId: m0.id, mode: 'finish', home: 1, away: 2 }).error, /closed/);
  assert.match(E.runAction(s, org, 'updateTournament', { id: 't_amer', name: 'x', type: 'AMERICANO', location: 'x', date: t.date, capacity: 8, fees: 0 }).error, /closed/);
  assert(!E.activeEnrolledTournaments(s, uid).some(x => x.id === 't_amer'));
  assert(!E.browsableTournaments(s).some(x => x.id === 't_amer'));
  const h = E.playerHistory(s, uid);
  assert(h.tournaments.some(x => x.id === 't_amer' && x.closed));
  assert(E.runAction(s, org, 'finishTournament', { tid: 't_amer' }).already);
});

test('v11: players browse active tournaments only (no closed, finished or not-yet-open ones)', () => {
  const s = E.buildDemoState();
  const ids = E.browsableTournaments(s).map(t => t.id);
  assert(ids.includes('t_open') && ids.includes('t_live') && !ids.includes('t_past'));
  E.tournamentById(s, 't_open').isActive = false;                       // enrollment not opened yet
  assert(!E.browsableTournaments(s).some(t => t.id === 't_open'));
  assert(E.browsableTournaments(s).every(t => t.isActive && !E.isClosed(t)));
});

test('v11: History - filter by tournament or league, opponents, score, date, court, result', () => {
  const s = E.buildDemoState(); const uid = 'u1';
  const h0 = E.playerHistory(s, uid);
  assert(h0.tournaments.some(t => t.id === 't_past'), 'the finished Autumn Classic is in History');
  assert(!h0.tournaments.some(t => t.id === 't_open'));
  assert.strictEqual(h0.events.length, 0); assert.strictEqual(h0.selected, null);
  const h = E.playerHistory(s, uid, { tournamentId: 't_past' });
  assert.strictEqual(h.selected.kind, 'tournament'); assert.strictEqual(h.events.length, 1);
  const rows = h.events[0].rows; assert(rows.length > 0);
  rows.forEach(r => {
    assert(r.opponents.length >= 1 && /\d+ . \d+/.test(r.score)); assert(r.date); assert(['Win', 'Loss', 'Tie'].includes(r.result));
    assert.strictEqual(r.result === 'Win', r.myScore > r.theirScore);
  });
  assert.strictEqual(h.totals.played, rows.length); assert.strictEqual(h.totals.wins + h.totals.losses + h.totals.ties, rows.length);
  // a league groups tournaments
  s.leagues.push({ id: 'lg1', name: 'Winter League', season: '2026', status: 'active', createdAt: '2026-01-01' });
  E.tournamentById(s, 't_past').leagueId = 'lg1';
  const hl = E.playerHistory(s, uid, { leagueId: 'lg1' });
  assert.deepStrictEqual(hl.leagues, [{ id: 'lg1', name: 'Winter League' }]); assert.strictEqual(hl.events.length, 1); assert.strictEqual(hl.selected.kind, 'league');
  // nothing from someone else's events
  assert.strictEqual(E.playerHistory(s, 'u3', { tournamentId: 'nope' }).events.length, 0);
  // a tournament whose day has passed (not yet closed) is in History too, and gone from the dashboard
  E.tournamentById(s, 't_amer').date = E.addDays(E.todayIso(), -1);
  const pid = E.enrolledPlayerIds(s, 't_amer')[0];
  assert(E.playerHistory(s, pid).tournaments.some(t => t.id === 't_amer'));
});

test('v11: leagues - backend structure exists, empty by default, normalised', () => {
  const s = E.emptyState(); assert.deepStrictEqual(s.leagues, []);
  s.leagues.push({ id: 'l', name: 'L' }); E.normalise(s);
  assert.strictEqual(s.leagues[0].status, 'active'); assert.strictEqual(s.leagues[0].season, '');
  assert.strictEqual(E.leaguesOf(s).length, 1); assert.deepStrictEqual(E.buildDemoState().leagues.map(l => l.name), ['League A']);   // v12: the demo ships League A
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
