// Run with: node tests/v26bd.test.js   (v26bd: Total Games takes effect at once, divisions ordered by start time, Matches & Groups tab, organizer diamond)
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
const root = path.join(__dirname, '..');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } finally { E.setClock(null); } }
const ORG = { userId: 'org1', role: 'organizer' };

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
function openAndGenerate(w, d) {
  const wk = E.weeksOf(w.s, d.id)[0];
  assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  E.entriesOfWeek(w.s, wk.id).forEach(e => assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  return wk;
}
const roundOf = (w, wk, n) => E.leagueMatchesOfWeek(w.s, wk.id).filter(m => m.round === n);

function loadUi(state, userId, query) {
  const el = () => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {} });
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: el() };
  const me = () => E.playerById(state, userId);
  const store = { state, mode: 'demo', session: { userId, token: 'demo' }, me, role: () => (me() || {}).role || 'player', isOrganizer: () => E.isOrganizerRole((me() || {}).role), isRemote: () => false, act: () => Promise.resolve({ ok: true }), subscribe() {} };
  const win = { PadelEngine: E, PadelStore: store, PADEL_CONFIG: { leagueForPlayers: true }, addEventListener() {}, location: { hash: '' },
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
  win.window = win; win.document = doc;
  const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
  ['ui.js', 'profile.js', 'league.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f }));
  return win.PadelUI;
}
function leaguePage(w, query) { const UI = loadUi(w.s, 'org1'); UI.route = { path: '/league/' + w.L.id, parts: ['league', w.L.id], query: query || {} }; return UI.views.league(); }

// ---------------------------------------------------------------- 1. Total Games
test('Total Games changed after the day started: score entry and Save Round use the new value at once', () => {
  const w = world(), wk = openAndGenerate(w, w.div(3));
  assert.strictEqual(E.weekTotalGames(w.s, wk), 5);
  assert(w.act(ORG, 'updateLeague', { id: w.L.id, totalGames: 4 }).ok);
  assert.strictEqual(E.weekTotalGames(w.s, wk), 4, 'the generated day follows the league setting');
  const r1 = roundOf(w, wk, 1);
  let res = w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: r1.map(m => ({ matchId: m.id, home: 3, away: 2 })) });
  assert(!res.ok && /4 games in total/.test(res.error), 'the old total of 5 is refused: ' + res.error);
  res = w.act(ORG, 'saveLeagueRound', { weekId: wk.id, round: 1, scores: r1.map(m => ({ matchId: m.id, home: 3, away: 1 })) });
  assert(res.ok, res.error);
  const m2 = roundOf(w, wk, 2)[0];
  assert(/more than 4 games/.test(w.act(ORG, 'saveLeagueMatch', { matchId: m2.id, home: 5 }).error));
  const one = w.act(ORG, 'saveLeagueMatch', { matchId: m2.id, home: 1 }); assert(one.ok, one.error);
  assert.deepStrictEqual([one.home, one.away], [1, 3], 'race to 4 fills the other side with 4 - 1');
});
test('Total Games: open days follow the change, finished days keep their total, later days use the new one', () => {
  const w = world(), d1 = w.div(1), wk = openAndGenerate(w, d1);
  E.leagueMatchesOfWeek(w.s, wk.id).forEach(m => assert(w.act(ORG, 'saveLeagueMatch', { matchId: m.id, home: 3 }).ok));
  assert.strictEqual(wk.status, 'FINISHED');
  const open3 = E.weeksOf(w.s, w.div(3).id)[0];
  assert(w.act(ORG, 'openLeagueWeek', { weekId: open3.id }).ok);
  assert.strictEqual(open3.status, 'OPEN');
  assert(w.act(ORG, 'updateLeague', { id: w.L.id, totalGames: 7 }).ok);
  assert.strictEqual(E.weekTotalGames(w.s, wk), 5, 'a finished day keeps the 5 its scores add up to');
  assert.strictEqual(E.weekTotalGames(w.s, open3), 7, 'an open day uses the new total');
  assert.strictEqual(E.weekTotalGames(w.s, E.weeksOf(w.s, d1.id)[1]), 7, 'a day not opened yet uses the league total');
  assert(w.act(ORG, 'updateLeague', { id: w.L.id, name: w.L.name }).ok);
  assert.strictEqual(E.weekTotalGames(w.s, wk), 5, 'saving other settings changes no total');
});
test('Total Games: the settings page no longer says "from the next league day" and the score boxes use the new total', () => {
  const w = world(), wk = openAndGenerate(w, w.div(3));
  assert(w.act(ORG, 'updateLeague', { id: w.L.id, totalGames: 4 }).ok);
  assert(!/from the next league day/.test(leaguePage(w, { tab: 'settings' })));
  const html = leaguePage(w, { tab: 'weekly', div: w.div(3).id, week: String(wk.weekNo) });
  assert(/data-total="4"/.test(html) && !/data-total="5"/.test(html), 'score boxes race to 4');
});

// ---------------------------------------------------------------- 2. divisions by start time
test('divisions are listed by start time, earliest first; the rules keep the level order', () => {
  const w = world();
  assert.deepStrictEqual(E.divisionsByStartTime(w.s, w.L.id).map(d => d.name.replace('Ladies ', '')), ['Div 3', 'Div 2', 'Div 1']);
  assert.deepStrictEqual(E.divisionsOfLeague(w.s, w.L.id).map(d => d.name.replace('Ladies ', '')), ['Div 1', 'Div 2', 'Div 3'], 'promotion / points order unchanged');
  const d2 = w.div(2); assert(w.act(ORG, 'updateLeagueDivision', { id: d2.id, startTime: '06:00', endTime: '07:00' }).ok);
  assert.deepStrictEqual(E.divisionsByStartTime(w.s, w.L.id).map(d => d.name.replace('Ladies ', '')), ['Div 2', 'Div 3', 'Div 1']);
});
test('league screens show the earliest division first and open it by default', () => {
  const w = world(), order = (html, re) => [...html.matchAll(re)].map(m => m[1].replace('Ladies ', ''));
  const mg = leaguePage(w, {});
  assert.deepStrictEqual(order(mg, /class="acc-h acc-div"[^>]*>.*?<b>((?:Ladies )?Div \d)<\/b>/g), ['Div 3', 'Div 2', 'Div 1']);
  assert(/class="acc-h acc-div" href="[^"]*div=none[^"]*" aria-expanded="true"[^>]*>.*?<b>Ladies Div 3<\/b>/.test(mg), 'Div 3 is open');
  const rk = leaguePage(w, { tab: 'rankings' });
  assert.deepStrictEqual(order(rk, /role="tab" class="lg-tab[^"]*"[^>]*>((?:Ladies )?Div \d)/g), ['Div 3', 'Div 2', 'Div 1']);
  assert(/Ladies Div 3 ranking/.test(rk), 'rankings open on Div 3');
  const dv = leaguePage(w, { tab: 'divisions' });
  assert.deepStrictEqual(order(dv, /role="tab" class="lg-tab[^"]*"[^>]*>((?:Ladies )?Div \d)/g), ['Div 3', 'Div 2', 'Div 1']);
  const st = leaguePage(w, { tab: 'settings' });
  assert.deepStrictEqual(order(st, /<h3>((?:Ladies )?Div \d)<\/h3>/g), ['Div 3', 'Div 2', 'Div 1']);
});
test('player dashboard lists divisions by start time', () => {
  const w = world(), d = E.leagueDashboard(w.s, 'p1', { leagueId: w.L.id });
  assert.deepStrictEqual(d.divisions.map(x => x.name.replace('Ladies ', '')), ['Div 3', 'Div 2', 'Div 1']);
  assert.strictEqual(d.week.division.name, 'Ladies Div 1', 'a member still opens on their own division');
});

// ---------------------------------------------------------------- 3. Matches & Groups tab
test('Matches & Groups: one tab replaces Weekly; Division > Week > Round, all folding', () => {
  const w = world(), wk = openAndGenerate(w, w.div(3));
  const html = leaguePage(w, {});
  assert(/>Matches &amp; Groups</.test(html) && !/>Weekly</.test(html));
  ['Divisions', 'Rankings', 'Statistics / Facts', 'Settings'].forEach(t => assert(html.indexOf('>' + t + '</a>') >= 0, t + ' tab kept'));
  assert.strictEqual((html.match(/class="acc-h acc-week"/g) || []).length, 4, 'the open division lists its 4 weeks');
  assert(/aria-expanded="true"[^>]*>.*?<b>Week 1<\/b>/.test(html), 'week 1 is open');
  const rounds = (html.match(/<details class="acc lg-round-acc/g) || []).length;
  assert.strictEqual(rounds, new Set(E.leagueMatchesOfWeek(w.s, wk.id).map(m => m.time)).size, 'one folding section per round');
  assert.strictEqual((html.match(/<details class="acc lg-round-acc[^"]*"[^>]*\sopen>/g) || []).length, 1, 'only the round in play starts open');
  assert(/data-form="lg-round"/.test(html) && /Save Round 1/.test(html));
  const closed = leaguePage(w, { div: 'none' });
  assert(!/acc-week/.test(closed) && (closed.match(/aria-expanded="false"/g) || []).length === 3, 'every division can be folded');
  const weekClosed = leaguePage(w, { div: w.div(3).id, week: 'none' });
  assert(!/lg-round-acc/.test(weekClosed) && /acc-week/.test(weekClosed), 'weeks fold too');
  assert(/Open Week 2/.test(leaguePage(w, { div: w.div(3).id, week: '2' })), 'league-wide Open Week sits in the open week');
  assert(/>Matches &amp; Groups</.test(leaguePage(w, { tab: 'matches' })), 'tab=matches works as an alias');
});

// ---------------------------------------------------------------- 4. organizer diamond
test('organizer diamond: shown before organizer names, never before players', () => {
  const w = world(); w.s.players.find(p => p.id === 'p17').role = 'organizer';
  const UI = loadUi(w.s, 'org1');
  assert(/^<span class="org-mark"[^>]*>💎<\/span> Olga Org$/.test(UI.pnId('org1')));
  assert.strictEqual(UI.pnId('p1'), 'P01 Z');
  assert.strictEqual(UI.pt(E.playerById(w.s, 'org1')), '💎 Olga Org');
  assert(/org-mark[\s\S]*data-act="profile"/.test(UI.profileLink(E.playerById(w.s, 'org1'))));
  assert(!/org-mark/.test(UI.profileLink(E.playerById(w.s, 'p2'))));
  const html = leaguePage(w, { tab: 'divisions', div: w.div(3).id });
  assert(/org-mark[^]*?P17 Z/.test(html), 'league player list marks the organizer');
  const wk = openAndGenerate(w, w.div(3));
  const mg = leaguePage(w, { div: w.div(3).id, week: String(wk.weekNo) });
  assert(/💎 P17 Z/.test(mg), 'match assignments show the diamond');
  assert(/<b><span class="org-mark"[^>]*>💎<\/span> P17 Z<\/b>/.test(mg), 'attendance card shows the diamond');
  w.s.players.find(p => p.id === 'p17').role = 'admin';
  assert(/org-mark/.test(loadUi(w.s, 'org1').pnId('p17')), 'admins count as organizers');
});
test('organizer diamond: tournament team names and match sides', () => {
  const w = world(), UI = loadUi(w.s, 'org1');
  w.s.teams = [{ id: 't1', tournamentId: 'x', playerIds: ['org1', 'p1'] }, { id: 't2', tournamentId: 'x', playerIds: ['p2', 'p3'] }];
  assert(/^<span class="org-mark"[^>]*>💎<\/span> Olga Org &amp; P01 Z$/.test(UI.teamName(w.s, 't1')));
  assert.strictEqual(UI.teamName(w.s, 't2'), 'P02 Z &amp; P03 Z');
  assert.strictEqual(UI.teamShort(w.s, 't1'), '💎 Olga O. / P01 Z.');
  assert.strictEqual(UI.sideName(w.s, { homeTeamId: 't1', awayTeamId: 't2' }, 'home'), '💎 Olga Org & P01 Z');
});

console.log(passed + ' passed');
