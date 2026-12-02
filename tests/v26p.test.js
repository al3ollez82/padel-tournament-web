// Run with: node tests/v26p.test.js   (v26p: league Save Round (all or nothing), unlock, stacked score layout, round structure)
const assert = require('assert');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } finally { E.setClock(null); } }
const ORG = { userId: 'org1', role: 'organizer' }, PL = { userId: 'p1', role: 'player' };

function world() {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C', preferredSide: 'LEFT' });
  for (let i = 1; i <= 30; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', gender: 'FEMALE', role: 'player', level: 'C', preferredSide: 'LEFT' });
  const act = (ctx, name, args) => E.runAction(s, ctx, name, args || {});
  assert(act(ORG, 'setupLeagues', { startDate: '2027-03-01', weeks: 4, totalGames: 5 }).ok);
  const L = s.leagues.find(l => l.code === 'LADIES'), div = n => s.leagueDivisions.find(d => d.leagueId === L.id && d.number === n);
  [[1, 1], [2, 9], [3, 17]].forEach(([n, from]) => { for (let i = 0; i < 8; i++) assert(act(ORG, 'addLeagueMember', { leagueId: L.id, divisionId: div(n).id, playerId: 'p' + (from + i) }).ok); });
  return { s, act, L, div };
}
function playDay(w, d) {                       // open, confirm everybody, generate, enter every score
  const wk = E.weeksOf(w.s, d.id)[0];
  assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  E.entriesOfWeek(w.s, wk.id).forEach(e => assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  return wk;
}
function finish(w, wk) { E.leagueMatchesOfWeek(w.s, wk.id).forEach((m, i) => { const r = w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: i % 6 }); assert(r.ok, r.error); }); }
const row = (s, wk, pid, kind) => s.leagueRankings.find(r => r.weekId === wk.id && r.playerId === pid && (!kind || r.kind === kind));


const fs = require('fs'), read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const rounds = (w, wk) => { const by = {}; E.leagueMatchesOfWeek(w.s, wk.id).forEach(m => (by[m.round] = by[m.round] || []).push(m)); return by; };
const full = (ms, T) => ms.map((m, i) => ({ matchId: m.id, home: i % (T + 1), away: T - (i % (T + 1)) }));

test('league Save Round: needs every score, checks all before saving anything, then saves all at once and locks the round', () => {
  const w = world(), d = w.div(3), wk = playDay(w, d), T = E.weekTotalGames(w.s, wk), r = rounds(w, wk), n1 = r[1];
  assert(n1.length >= 2);
  const sc = full(n1, T);
  let res = w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc.slice(1) });
  assert(!res.ok && /every match first/.test(res.error), res.error);
  res = w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc.map((x, i) => i === 1 ? { ...x, away: x.away + 1 } : x) });
  assert(!res.ok && /Match 2/.test(res.error) && /games in total/.test(res.error), res.error);
  assert(n1.every(m => m.status === 'NOT_STARTED' && m.homeScore == null), 'a failed save changes nothing');
  assert(!w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc.map((x, i) => i === 0 ? { ...x, home: '' } : x) }).ok);
  assert(!w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc.map((x, i) => i === 0 ? { ...x, home: -1, away: T + 1 } : x) }).ok);
  assert(!w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc.map((x, i) => i === 0 ? { ...x, home: 1.5, away: T - 1.5 } : x) }).ok);
  res = w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc });
  assert(res.ok, res.error); assert.strictEqual(res.saved, n1.length);
  assert(n1.every(m => m.status === 'FINISHED' && m.homeScore + m.awayScore === T));
  assert(/locked/.test(w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc }).error));
  assert(!w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 99, scores: [] }).ok);
});

test('league rounds: the day finishes with its last round and the ranking is built once from all rounds', () => {
  const w = world(), d = w.div(3), wk = playDay(w, d), T = E.weekTotalGames(w.s, wk), r = rounds(w, wk);
  Object.keys(r).forEach(k => { const x = w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: Number(k), scores: full(r[k], T) }); assert(x.ok, x.error); });
  assert.strictEqual(wk.status, 'FINISHED');
  assert.deepStrictEqual(E.divisionRanking(w.s, d.id, 1).map(x => x.awardPoints), [8, 7, 6, 5, 4, 3, 2, 1]);
});

test('league unlock: organizer only, rebuilds the ranking without the round, scores stay for the correction', () => {
  const w = world(), d = w.div(3), wk = playDay(w, d), T = E.weekTotalGames(w.s, wk), r = rounds(w, wk);
  Object.keys(r).forEach(k => assert(w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: Number(k), scores: full(r[k], T) }).ok));
  assert(!w.act(PL, 'unlockLeagueRound', { weekId: wk.id, round: 1 }).ok, 'a player cannot unlock');
  const u = w.act(ORG, 'unlockLeagueRound', { weekId: wk.id, round: 1 }); assert(u.ok, u.error);
  assert(r[1].every(m => m.status === 'NOT_STARTED' && m.homeScore != null));
  assert.strictEqual(wk.status, 'GENERATED');
  const fix = r[1].map((m, i) => ({ matchId: m.id, home: T - (i % (T + 1)), away: i % (T + 1) }));
  assert(w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: fix }).ok);
  assert.strictEqual(wk.status, 'FINISHED');
  assert(!w.act(ORG, 'unlockLeagueRound', { weekId: wk.id, round: 99 }).ok);
});

test('league Save Round: the Div Organizer of that day may save it, another player may not', () => {
  const w = world(), d = w.div(3), wk = playDay(w, d), T = E.weekTotalGames(w.s, wk), r = rounds(w, wk);
  const memberId = E.leagueMatchesOfWeek(w.s, wk.id)[0].homePlayerIds[0];
  const other = E.leagueMatchesOfWeek(w.s, wk.id)[0].awayPlayerIds[0];
  assert(w.act(ORG, 'setDivOrganizer', { weekId: wk.id, playerId: memberId }).ok);
  const sc = full(r[1], T);
  assert(!w.act({ userId: other, role: 'player' }, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc }).ok);
  assert(w.act({ userId: memberId, role: 'player' }, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: sc }).ok);
  assert(!w.act({ userId: memberId, role: 'player' }, 'unlockLeagueRound', { weekId: wk.id, round: 1 }).ok, 'only the organizer unlocks');
});

test('UI structure: one stacked score layout everywhere, one Save per round, no per-match save buttons', () => {
  const lg = read('js/league.js'), ui = read('js/ui.js'), co = read('js/coach.js'), css = read('css/styles.css');
  assert(/UI\.scoreStack = function/.test(ui));
  assert(/UI\.scoreStack\(/.test(lg) && /UI\.scoreStack\(/.test(co) && /UI\.scoreStack\(/.test(ui.slice(ui.indexOf('UI.matchEditor'))), 'league, Americano and knockout use it');
  assert(!/lg-save-match|lg-live-match|Set live|Save result/.test(lg), 'no per-match buttons in the league');
  assert(/data-form="lg-round"/.test(lg) && /data-form="am-round"/.test(co));
  assert(/@media \(max-width: 640px\)[\s\S]*\.score-stack \{ flex-direction: column/.test(css), 'stacked only on a phone');
  assert(/\.score-stack \{ display: flex; align-items: center/.test(css), 'single line on wide screens');
  assert(/ss-sep/.test(ui) && /Match ' \+ \(i \+ 1\)/.test(co));
});

test('actions registered and exported; a failed round never reaches the ranking', () => {
  ['saveLeagueRound', 'unlockLeagueRound'].forEach(n => { assert(E.ACTIONS[n], n); assert.strictEqual(typeof E[n], 'function'); });
  const w = world(), d = w.div(3), wk = playDay(w, d), T = E.weekTotalGames(w.s, wk), r = rounds(w, wk);
  const before = JSON.stringify(w.s.leagueRankings);
  assert(!w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: full(r[1], T).slice(0, 1) }).ok);
  assert.strictEqual(JSON.stringify(w.s.leagueRankings), before);
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
