// Run with: node tests/v26m.test.js   (v26m: confirmation edits after the matches exist, regeneration before the start, organizer-only)
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } finally { E.setClock(null); } }
const ORG = { userId: 'org1', role: 'organizer' }, PL = { userId: 'p1', role: 'player' };

// A Ladies league starting well in the future: Ladies Div 1 = p1..p8, p9 and p10 are sub players, p11 plays in Div 2.
function world() {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C', preferredSide: 'LEFT' });
  for (let i = 1; i <= 30; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', gender: 'FEMALE', role: 'player', level: 'C', preferredSide: 'LEFT' });
  const act = (ctx, name, args) => E.runAction(s, ctx, name, args || {});
  assert(act(ORG, 'setupLeagues', { startDate: '2027-03-01', weeks: 4, totalGames: 5 }).ok);
  const L = s.leagues.find(l => l.code === 'LADIES');
  const d1 = s.leagueDivisions.find(d => d.leagueId === L.id && d.number === 1), d2 = s.leagueDivisions.find(d => d.leagueId === L.id && d.number === 2);
  for (let i = 1; i <= 8; i++) assert(act(ORG, 'addLeagueMember', { leagueId: L.id, divisionId: d1.id, playerId: 'p' + i }).ok);
  assert(act(ORG, 'addLeagueMember', { leagueId: L.id, divisionId: d2.id, playerId: 'p11' }).ok);
  assert(act(ORG, 'addLeagueReplacement', { leagueId: L.id, playerId: 'p9' }).ok);
  assert(act(ORG, 'addLeagueReplacement', { leagueId: L.id, playerId: 'p10' }).ok);
  const wk = E.weeksOf(s, d1.id)[0];
  assert(act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  E.entriesOfWeek(s, wk.id).forEach(e => assert(act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok));
  assert(act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  return { s, act, L, d1, wk, entry: pid => E.entriesOfWeek(s, wk.id).find(e => e.playerId === pid) };
}
const ids = (s, wk) => E.leagueMatchesOfWeek(s, wk.id).flatMap(m => m.homePlayerIds.concat(m.awayPlayerIds));
const startMs = (wk, d) => new Date(wk.date + 'T' + d.startTime + ':00+04:00').getTime();   // Dubai wall clock

test('organizer changes Yes to No after the matches exist: the replacement inherits every slot', () => {
  const w = world(), before = E.leagueMatchesOfWeek(w.s, w.wk.id).map(m => [m.id, m.time, m.courtId, m.round].join('|'));
  const slots = ids(w.s, w.wk).filter(x => x === 'p1').length; assert(slots > 0);
  const r = w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p1').id, confirmed: 'NO', replacementId: 'p9' });
  assert(r.ok, r.error); assert.strictEqual(r.swapped, slots); assert.strictEqual(r.matchesStale, false);
  const after = ids(w.s, w.wk);
  assert(!after.includes('p1')); assert.strictEqual(after.filter(x => x === 'p9').length, slots);
  assert.deepStrictEqual(E.leagueMatchesOfWeek(w.s, w.wk.id).map(m => [m.id, m.time, m.courtId, m.round].join('|')), before);   // same matches, courts, times
  const e = w.entry('p1'); assert.strictEqual(e.confirmed, 'NO'); assert.strictEqual(e.replacementId, 'p9'); assert.strictEqual(e.changedBy, 'org1'); assert(e.changedAt);
  const row = w.s.leagueRankings.find(x => x.weekId === w.wk.id && x.playerId === 'p9'); assert(row && row.forId === 'p1');     // replacement_for
  // change the replacement, then bring the player back
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, replacementId: 'p10' }).ok); assert(ids(w.s, w.wk).includes('p10') && !ids(w.s, w.wk).includes('p9'));
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok); assert(ids(w.s, w.wk).includes('p1') && !ids(w.s, w.wk).includes('p10'));
  assert.strictEqual(w.entry('p1').replacementId, '');
});

test('replacement validation: not already confirmed, not busy, not the same player', () => {
  const w = world();
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p1').id, replacementId: 'p2' }).error, /belongs to this division|already plays/);
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p1').id, replacementId: 'p1' }).error, /cannot replace themselves/);
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p1').id, replacementId: 'p9' }).ok);
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p2').id, replacementId: 'p9' }).error, /already plays in this division/);   // p9 is taken
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p2').id, replacementId: 'nobody' }).error, /not found/);
  assert(!ids(w.s, w.wk).includes('p9') === false);                                    // the failed calls changed nothing
});

test('players cannot edit confirmations, assign replacements or regenerate', () => {
  const w = world();
  assert.match(w.act(PL, 'setLeagueAttendance', { entryId: w.entry('p1').id, confirmed: 'NO' }).error, /already generated/);
  assert.match(w.act(PL, 'setLeagueAttendance', { entryId: w.entry('p2').id, confirmed: 'NO' }).error, /already generated|only answer for yourself/);
  assert.match(w.act(PL, 'regenerateLeagueMatches', { weekId: w.wk.id }).error, /Only organizers/);
  assert.match(w.act(PL, 'generateLeagueMatches', { weekId: w.wk.id }).error, /Only organizers/);
  assert.strictEqual(w.entry('p1').confirmed, 'YES');
});

test('dropping out without a replacement marks the matches stale; Regenerate redraws them for the players left', () => {
  const w = world(), oldIds = E.leagueMatchesOfWeek(w.s, w.wk.id).map(m => m.id);
  const r = w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p1').id, confirmed: 'NO' }); assert(r.ok, r.error); assert.strictEqual(r.matchesStale, true);
  assert.strictEqual(E.weekReadiness(w.s, w.wk.id).matchesStale, true);
  assert.match(w.act(ORG, 'regenerateLeagueMatches', { weekId: w.wk.id }).error, /out without a replacement/);        // needs the explicit "fewer players"
  const g = w.act(ORG, 'regenerateLeagueMatches', { weekId: w.wk.id, allowShort: true }); assert(g.ok, g.error);
  assert.strictEqual(g.players, 7);
  const ms = E.leagueMatchesOfWeek(w.s, w.wk.id); assert(ms.length > 0); assert(ms.every(m => !oldIds.includes(m.id)));       // old matches deleted
  assert(!ids(w.s, w.wk).includes('p1')); assert(ms.every(m => m.homeScore === null && m.status === 'NOT_STARTED'));       // live-score placeholders
  assert.strictEqual(E.weekReadiness(w.s, w.wk.id).matchesStale, false);
  assert(w.wk.regeneratedAt && w.wk.regeneratedBy === 'org1');
  const courts = new Set(ms.map(m => m.courtId)); assert([...courts].every(c => E.leagueCourts(w.s, w.L, w.d1, w.wk).includes(c)));      // same courts
  const key = new Set(); ms.forEach(m => { const k = m.time + m.courtId; assert(!key.has(k)); key.add(k); });                // no court clash
  const by = {}; ms.forEach(m => m.homePlayerIds.concat(m.awayPlayerIds).forEach(p => { const k = p + m.time; assert(!by[k]); by[k] = 1; }));
  const rows = w.s.leagueRankings.filter(x => x.weekId === w.wk.id && x.kind === 'MEMBER'); assert.strictEqual(rows.length, 8);   // the day's table is rebuilt
  assert(rows.find(x => x.playerId === 'p1').out);
});

test('same number of matches per player after a replacement and a regeneration', () => {
  const w = world();
  const per = () => { const c = {}; ids(w.s, w.wk).forEach(p => c[p] = (c[p] || 0) + 1); return Object.values(c); };
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p3').id, confirmed: 'NO', replacementId: 'p10' }).ok);
  const a = per(); assert(a.every(n => n === a[0]));
  assert(w.act(ORG, 'regenerateLeagueMatches', { weekId: w.wk.id }).ok);
  const b = per(); assert(b.every(n => n === b[0])); assert.strictEqual(b.length, 8); assert.strictEqual(b[0], a[0]);
});

test('v26n: confirmations and regeneration stay open after the start and lock when the division ENDS (Dubai time)', () => {
  const w = world(), start = startMs(w.wk, w.d1), end = new Date(w.wk.date + 'T' + w.d1.endTime + ':00+04:00').getTime();
  E.setClock(() => new Date(start - 30 * 60000));
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p1').id, confirmed: 'NO', replacementId: 'p9' }).ok);
  E.setClock(() => new Date(start + 60000));                                        // one minute after the START: still editable
  assert.strictEqual(E.leagueWeekLock(w.s, w.wk), '');
  assert(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p2').id, confirmed: 'NO', replacementId: 'p10' }).ok);
  assert(w.act(ORG, 'regenerateLeagueMatches', { weekId: w.wk.id }).ok);
  E.setClock(() => new Date(end - 60000)); assert.strictEqual(E.leagueWeekLock(w.s, w.wk), '');
  assert(w.act(ORG, 'regenerateLeagueMatches', { weekId: w.wk.id }).ok);
  E.setClock(() => new Date(end));                                                  // the division ends: read-only
  assert.match(E.leagueWeekLock(w.s, w.wk), /ended/);
  assert.match(w.act(ORG, 'regenerateLeagueMatches', { weekId: w.wk.id }).error, /Regeneration only allowed before the division end time/);
  assert.match(w.act(ORG, 'setLeagueAttendance', { entryId: w.entry('p3').id, confirmed: 'NO', replacementId: 'p11' }).error, /can no longer be changed/);
  assert.match(w.act(ORG, 'generateLeagueMatches', { weekId: w.wk.id }).error, /Regeneration only allowed before the division end time/);
  assert.match(w.act(PL, 'setLeagueAttendance', { entryId: w.entry('p3').id, confirmed: 'NO' }).error, /already generated|answer for yourself/);
});

test('v26n: a live or played match blocks regeneration but not a replacement (it plays the matches still to come)', () => {
  const w = world(), start = startMs(w.wk, w.d1);
  E.setClock(() => new Date(start + 5 * 60000));
  const ms = E.leagueMatchesOfWeek(w.s, w.wk.id), m = ms[0], keep = m.homePlayerIds.concat(m.awayPlayerIds);
  assert(w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: 2, finish: false }).ok);
  assert.match(w.act(ORG, 'regenerateLeagueMatches', { weekId: w.wk.id }).error, /already have results/);
  const who = ms.slice(1).flatMap(x => x.homePlayerIds.concat(x.awayPlayerIds)).find(id => !keep.includes(id)) || ms.slice(1).flatMap(x => x.homePlayerIds).find(id => !keep.includes(id));
  const target = ['p1','p2','p3','p4','p5','p6','p7','p8'].find(id => !keep.includes(id));
  const r = w.act(ORG, 'setLeagueAttendance', { entryId: w.entry(target).id, confirmed: 'NO', replacementId: 'p9' }); assert(r.ok, r.error);
  const later = E.leagueMatchesOfWeek(w.s, w.wk.id).slice(1); assert(!later.some(x => x.homePlayerIds.concat(x.awayPlayerIds).includes(target)));
  assert(E.leagueMatchesOfWeek(w.s, w.wk.id)[0].homePlayerIds.concat(E.leagueMatchesOfWeek(w.s, w.wk.id)[0].awayPlayerIds).every((id, i) => id === keep[i]));   // the live match is untouched
});

test('the end time is Dubai time even when the server runs in UTC', () => {
  const w = world(), end = new Date(w.wk.date + 'T' + w.d1.endTime + ':00+04:00').getTime();   // e.g. 22:00 Dubai = 18:00 UTC
  E.setClock(() => new Date(end - 1000)); assert.strictEqual(E.leagueWeekLock(w.s, w.wk), '');
  E.setClock(() => new Date(end)); assert.match(E.leagueWeekLock(w.s, w.wk), /ended/);
  assert.strictEqual(E.leagueNowIso(), w.wk.date + 'T' + w.d1.endTime);
});

test('regenerate needs matches first, and only an open day can be generated the first time', () => {
  const w = world(), d2 = w.s.leagueDivisions.find(d => d.leagueId === w.L.id && d.number === 2), wk2 = E.weeksOf(w.s, d2.id)[0];
  assert.match(w.act(ORG, 'regenerateLeagueMatches', { weekId: wk2.id }).error, /No matches exist yet/);
  assert.match(w.act(ORG, 'regenerateLeagueMatches', { weekId: 'nope' }).error, /not found/);
});

test('the new fields exist on every row and survive normalise', () => {
  const w = world(); const copy = JSON.parse(JSON.stringify(w.s)); copy.leagueEntries.forEach(e => { delete e.changedBy; delete e.changedAt; }); copy.leagueWeeks.forEach(x => { delete x.regeneratedAt; delete x.regeneratedBy; });
  E.normalise(copy);
  assert(copy.leagueEntries.every(e => e.changedBy === '' && e.changedAt === '')); assert(copy.leagueWeeks.every(x => x.regeneratedAt === '' && x.regeneratedBy === ''));
});

test('with more courts than matches in a round nobody is booked twice at the same time', () => {
  const w = world(); assert(w.act(ORG, 'setLeagueWeekCourts', { weekId: w.wk.id, courtIds: ['c1', 'c2', 'c3', 'c4'] }).ok);
  assert(w.act(ORG, 'regenerateLeagueMatches', { weekId: w.wk.id }).ok);
  const ms = E.leagueMatchesOfWeek(w.s, w.wk.id), by = {}, key = new Set();
  ms.forEach(m => { const k = m.time + m.courtId; assert(!key.has(k)); key.add(k); m.homePlayerIds.concat(m.awayPlayerIds).forEach(p => { const k2 = p + m.time; assert(!by[k2]); by[k2] = 1; }); });
  assert.strictEqual(ms.length, 14); assert(new Set(ms.map(m => m.courtId)).size >= 2);
});

console.log(passed + ' passed' + (process.exitCode ? ', with failures' : ''));
