// Run with: node tests/v26be.test.js   (v26be: admins play in tournaments, Matches & Groups steps, statistics drill-down and ℹ, no Share, red admin diamond)
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
const P = require('../js/stats.js');
const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } finally { E.setClock(null); } }
const U = id => ({ userId: id, role: 'player' }), ADM = { userId: 'adm', role: 'admin' }, ORG = { userId: 'org1', role: 'organizer' };

function loadUi(state, userId, files) {
  const el = () => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {} });
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: el() };
  const me = () => E.playerById(state, userId);
  const store = { state, mode: 'demo', session: { userId, token: 'demo' }, me, role: () => (me() || {}).role || 'player', isOrganizer: () => E.isOrganizerRole((me() || {}).role), isRemote: () => false, act: () => Promise.resolve({ ok: true }), subscribe() {} };
  const win = { PadelEngine: E, PadelStore: store, PadelStats: P, PADEL_CONFIG: { leagueForPlayers: true }, addEventListener() {}, location: { hash: '' },
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
  win.window = win; win.document = doc;
  const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
  (files || ['ui.js', 'profile.js', 'league.js']).forEach((f) => vm.runInContext(rd('js/' + f), ctx, { filename: f }));
  return win.PadelUI;
}

test('version is 26be-1 or later', () => assert.ok(/^26b[e-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

// ---------------------------------------------------------------- 1. admins in tournaments
function tWorld() {
  const s = E.emptyState();
  s.players.push({ id: 'adm', username: 'adm', firstName: 'Ali', lastName: 'Admin', gender: 'MALE', level: 'ADVANCED', role: 'admin', is_jvt_resident: true });
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'MALE', level: 'ADVANCED', role: 'organizer', is_jvt_resident: true });
  ['Ahmed', 'Bilal', 'Carlos', 'Dan'].forEach((nm, i) => s.players.push({ id: 'p' + (i + 1), username: 'p' + (i + 1), firstName: nm, lastName: 'Zed', gender: 'MALE', level: 'ADVANCED', role: 'player', is_jvt_resident: true }));
  const t = E.createTournament(s, { type: 'GROUP_STAGE', name: 'Cup', category: 'MEN', level: 'ADVANCED', date: '2027-01-10', location: 'L', capacity: 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  return { s, t };
}
test('admins are found in player and partner searches like any player', () => {
  const { s, t } = tWorld();
  assert.deepStrictEqual(E.searchAllPartners(s, t.id, 'p1', 'admin').players.map(x => x.id), ['adm'], 'search all players');
  assert(E.searchPlayers(s, 'p1', 'Admin', t.id).players.some(x => x.id === 'adm'), 'partner dropdown search');
  assert(E.searchMatchPlayers(s, 'p1', 'Admin').players.some(x => x.id === 'adm'), 'player-match search');
  assert(E.matchPlayerSearch(s, 'admin').some(x => x.id === 'adm'), 'match list search');
  assert(E.searchAllPartners(s, t.id, 'p1', 'olga').players.length === 0, 'organizers are still not offered as partners (unchanged)');
  const prof = E.playerProfile(s, U('p1'), 'adm');
  assert(prof.ok && prof.profile.name === 'Ali Admin', 'a player can open the admin\'s card');
  assert(!prof.profile.canManage && prof.profile.username === undefined, 'nothing private is shown to a player');
});
test('a player can pick an admin as partner; the admin enrolls and keeps admin rights', () => {
  const { s, t } = tWorld();
  assert(E.runAction(s, ADM, 'registerAsPlayer', { tid: t.id }).ok, 'the admin joins as a player');
  assert(E.searchPartners(s, t.id, 'p1', 'admin').players.some(x => x.id === 'adm'), 'enrolled admin shows in the enrolled-player search');
  const r = E.runAction(s, U('p1'), 'enroll', { tid: t.id, partnerId: 'adm' }); assert(r.ok, r.error);
  const a = E.runAction(s, ADM, 'respondPartnerRequest', { tid: t.id, fromId: 'p1', decision: 'APPROVE' }); assert(a.ok, a.error);
  const tm = E.teamOf(s, t.id, 'adm'); assert(tm && tm.playerIds.indexOf('p1') >= 0, 'admin and player form a team');
  assert.strictEqual(E.playerById(s, 'adm').role, 'admin');
});
test('the Players page lists admins for players too', () => {
  const { s } = tWorld(), UI = loadUi(s, 'p1');
  UI.route = { path: '/players', parts: ['players'], query: {} };
  assert(/Ali Admin/.test(UI.views.players()));
});

// ---------------------------------------------------------------- 2. Matches & Groups steps
function lWorld() {
  const s = E.emptyState();
  s.courts = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, name: 'Court ' + (i + 1), surface: '', isActive: true }));
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'FEMALE', role: 'organizer', level: 'C' });
  for (let i = 1; i <= 24; i++) s.players.push({ id: 'p' + i, username: 'p' + i, firstName: 'P' + String(i).padStart(2, '0'), lastName: 'Z', gender: 'FEMALE', role: 'player', level: 'C' });
  const act = (ctx, name, args) => E.runAction(s, ctx, name, args || {});
  assert(act(ORG, 'setupLeagues', { startDate: '2027-03-01', weeks: 4, totalGames: 5 }).ok);
  const L = s.leagues.find(l => l.code === 'LADIES'), div = n => s.leagueDivisions.find(d => d.leagueId === L.id && d.number === n);
  [[1, 1], [2, 9], [3, 17]].forEach(([n, from]) => { for (let i = 0; i < 8; i++) assert(act(ORG, 'addLeagueMember', { leagueId: L.id, divisionId: div(n).id, playerId: 'p' + (from + i) }).ok); });
  const page = (query) => { const UI = loadUi(s, 'org1'); UI.route = { path: '/league/' + L.id, parts: ['league', L.id], query: query || {} }; return UI.views.league(); };
  return { s, act, L, div, page };
}
test('step 1 and 2: division buttons by start time (earliest selected), then week buttons', () => {
  const w = lWorld(), html = w.page({});
  const tabs = [...html.matchAll(/role="tab" class="lg-tab([^"]*)"[^>]*>([^<]+)<small>/g)].map(m => [m[2], /\bon\b/.test(m[1])]);
  assert.deepStrictEqual(tabs.slice(0, 3), [['Ladies Div 3', true], ['Ladies Div 2', false], ['Ladies Div 1', false]]);
  assert.deepStrictEqual(tabs.slice(3).map(x => x[0]), ['Week 1', 'Week 2', 'Week 3', 'Week 4']);
  assert(tabs[3][1], 'week 1 selected');
});
test('step 3: two big buttons, Matches and Player Confirmations', () => {
  const w = lWorld(), html = w.page({});
  assert.strictEqual((html.match(/class="lg-big-btn/g) || []).length, 2);
  assert(/<b>Matches<\/b>/.test(html) && /<b>Player Confirmations<\/b>/.test(html));
  assert(/class="lg-big-btn on"[^>]*>.*?<b>Player Confirmations/.test(html), 'before matches exist, confirmations open first');
});
test('step 4: Matches shows the rounds side by side; the chosen round shows its matches with court, time, teams and score entry', () => {
  const w = lWorld(), d = w.div(3), wk = E.weeksOf(w.s, d.id)[0];
  assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  E.entriesOfWeek(w.s, wk.id).forEach(e => assert(w.act(ORG, 'setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }).ok));
  assert(w.act(ORG, 'generateLeagueMatches', { weekId: wk.id }).ok);
  const html = w.page({});
  assert(/class="lg-big-btn on"[^>]*>.*?<b>Matches/.test(html), 'matches open first once generated');
  const rounds = new Set(E.leagueMatchesOfWeek(w.s, wk.id).map(m => m.round)).size;
  assert(/lg-roundbar/.test(html));
  assert.strictEqual((html.match(/data-act="lg-round-pick"/g) || []).length, rounds, 'one button per round');
  const r1 = E.leagueMatchesOfWeek(w.s, wk.id).filter(m => m.round === 1);
  assert.strictEqual((html.match(/class="card lg-match"/g) || []).length, r1.length, 'only round 1 matches are drawn');
  assert(/name="h_/.test(html) && /name="c_/.test(html) && /Save Round 1/.test(html), 'score boxes and court picker');
  assert(!/data-act="lg-confirm"/.test(html), 'confirmations are not on the Matches view');
});
test('step 5: Player Confirmations: all divisions of the week, the missing answers, a filter', () => {
  const w = lWorld(), d = w.div(3), wk = E.weeksOf(w.s, d.id)[0];
  assert(w.act(ORG, 'openLeagueWeek', { weekId: wk.id }).ok);
  const es = E.entriesOfWeek(w.s, wk.id); assert(w.act(ORG, 'setLeagueAttendance', { entryId: es[0].id, confirmed: 'YES' }).ok);
  const html = w.page({ sec: 'confirm' });
  assert(/Week 1 confirmations, all divisions/.test(html));
  const rows = [...html.matchAll(/<tr[^>]*><td><a [^>]*><b>([^<]+)<\/b>/g)].map(m => m[1]);
  assert.deepStrictEqual(rows, ['Ladies Div 3', 'Ladies Div 2', 'Ladies Div 1']);
  assert(/Not answered yet \(7\):/.test(html), 'missing confirmations listed');
  assert.strictEqual((html.match(/data-act="lg-confirm"[^>]*data-value="YES"/g) || []).length, 8);
  const only = w.page({ sec: 'confirm', only: 'pending' });
  assert.strictEqual((only.match(/data-act="lg-confirm"[^>]*data-value="YES"/g) || []).length, 7, 'filter shows only who has not answered');
});

// ---------------------------------------------------------------- 3. statistics
let n = 0;
function M(h, a, hs, as) { n++; return { id: 'm' + n, stage: 'GROUP', stageLabel: 'GROUP', round: 'GROUP', roundLabel: 'Round ' + n, isFinal: false, groupId: 'g1', groupName: 'g1', date: '2026-12-01', time: ('0' + n).slice(-2) + ':00', order: '2026-12-01|' + ('0' + n).slice(-2), home: [h], away: [a], hs, as, gh: hs, ga: as, sets: null, tb: null, unitScore: 'games' }; }
function ev() {
  n = 0;
  const ids = ['A', 'B', 'C', 'D', 'E', 'F'], ms = [M('A', 'B', 5, 0), M('C', 'D', 5, 0), M('E', 'F', 5, 0), M('B', 'A', 5, 0), M('D', 'C', 5, 0), M('F', 'E', 5, 0), M('A', 'C', 3, 2), M('A', 'E', 4, 1)];
  const entities = {}; ids.forEach(id => { entities[id] = { id, name: 'Player ' + id, seed: null, groupId: 'g1' }; });
  return { kind: 'tournament', id: 't', name: 'Cup', unit: 'player', unitLabel: 'Player', unitPlural: 'Players', entities, groups: [{ id: 'g1', name: 'Group A' }], groupLabel: 'Group', matches: ms, scheduled: ms.length,
    stages: [{ id: 'GROUP', label: 'Group Stage' }], hasKnockout: false, qualified: [], groupPos: {}, groupRows: {}, champion: null, runnerUp: null, championLabel: 'Champion', finalRank: null, groupFinishedAt: {} };
}
const byKey = (r, k) => Object.keys(r.sections).map(x => r.sections[x]).reduce((a, b) => a.concat(b), []).filter(x => x.key === k && !x.match)[0];
test('drill-down: every holder of a record comes with its value and matches; streaks list only the streak', () => {
  const r = P.compute(ev()), mg = byKey(r, 'mostGames');
  assert.strictEqual(mg.detail.length, mg.holders.length);
  const mw = byKey(r, 'mostWins'); assert.strictEqual(mw.holders[0].id, 'A'); assert.strictEqual(mw.detail[0].matches.length, 4);
  const lw = byKey(r, 'longestWin'); const a = lw.detail.filter(x => x.id === 'A')[0];
  assert.strictEqual(a.matches.length, 2, 'A won its last 2 in a row: only those are listed');
  assert(a.matches.every(m => m.result === 'W') && /Player A/.test(a.matches[0].line));
});
test('+N opens the full list; ℹ sits beside every statistic; no Share button', () => {
  const r = P.compute(ev()), s = E.emptyState(); s.players.push({ id: 'org1', firstName: 'O', lastName: 'O', role: 'organizer' });
  const UI = loadUi(s, 'org1', ['ui.js', 'profile.js', 'facts.js']);
  UI.route = { path: '/t/t', parts: ['t', 't'], query: {} };
  const html = UI.factsView(r, { me: [] });
  const crowded = Object.keys(r.sections).map(x => r.sections[x]).reduce((a, b) => a.concat(b), []).filter(x => x.detail && x.detail.length > 3);
  assert(crowded.length >= 1, 'the fixture has a record shared by more than 3');
  crowded.forEach(x => assert(html.indexOf('data-act="fx-more" data-key="' + x.key + '"') >= 0, x.key + ' has a +N button'));
  assert(/>\+\d+<\/button>/.test(html));
  const detail = UI.factsDetailHtml(crowded[0]);
  assert.strictEqual((detail.match(/<details/g) || []).length, crowded[0].detail.length, 'every holder in the popup');
  // every card, tile and podium has its ℹ (empty cards too)
  const cards = (html.match(/class="fx-card/g) || []).length, tiles = (html.match(/class="fx-tile/g) || []).length;
  const infos = (html.match(/data-act="fx-info"/g) || []).length;
  assert(infos >= cards + r.analytics.length, 'ℹ count ' + infos + ' covers ' + cards + ' cards and ' + r.analytics.length + ' tiles');
  [...html.matchAll(/data-act="fx-info" data-key="([^"]+)" data-title="([^"]*)"/g)].forEach(m => assert(/What it means/.test(UI.factsInfoHtml(m[1], m[2])), m[1] + ' has an explanation'));
  assert(/Longest Winning Streak/.test(UI.factsInfoHtml('longestWin', 'Longest Winning Streak')) && /consecutive|one after another/.test(UI.factsInfoHtml('longestWin', 'x')));
  assert(!/fx-share|> Share</.test(html) && !/fx-share/.test(rd('js/facts.js')), 'Share is gone');
  assert(/fx-image/.test(html) && /fx-pdf/.test(html), 'PDF and image export stay');
});
test('every statistic key the report can produce has an explanation', () => {
  const src = rd('js/stats.js'), f = rd('js/facts.js');
  const keys = new Set([...src.matchAll(/(?:rec|emptyRec|groupRec|winRec)\('([a-zA-Z]+)'/g)].map(m => m[1]).concat([...src.matchAll(/key: '([a-zA-Z]+)', title:/g)].map(m => m[1])));
  const mkeys = new Set([...src.matchAll(/matchRec\('([a-zA-Z]+)'/g)].map(m => m[1]));
  ['longest', 'fastest'].forEach(k => { keys.delete(k); mkeys.add(k); });
  ['wins', 'diff', 'winPct'].forEach(k => assert(f.indexOf("'pod:" + k + "': [") >= 0, 'INFO for pod:' + k));
  keys.delete('wins'); keys.delete('diff');      // podium keys (winPct is also a record)
  keys.forEach(k => assert(new RegExp("\\n    '?" + k + "'?: \\[").test(f), 'INFO for ' + k));
  mkeys.forEach(k => assert(f.indexOf("'match:" + k + "': [") >= 0, 'INFO for match:' + k));
  [...src.matchAll(/\{ key: '([a-zA-Z]+)', label:/g)].forEach(m => assert(f.indexOf("'tile:" + m[1] + "': [") >= 0, 'INFO for tile:' + m[1]));
});

// ---------------------------------------------------------------- 4. red admin diamond
test('admin badge: a large red shining diamond, different from the organizer diamond', () => {
  const { s } = tWorld(), UI = loadUi(s, 'p1');
  const a = UI.pnId('adm'), o = UI.pnId('org1');
  assert(/class="admin-mark"[^>]*aria-label="Admin"/.test(a) && /<svg/.test(a) && !/org-mark/.test(a));
  assert(/org-mark/.test(o) && !/admin-mark/.test(o));
  assert.strictEqual(UI.pt(E.playerById(s, 'adm')), '🔴💎 Ali Admin');
  assert.strictEqual(UI.pt(E.playerById(s, 'org1')), '💎 Olga Org');
  assert.strictEqual(UI.pnId('p1'), 'Ahmed Zed');
  assert(/admin-mark/.test(UI.profileLink(E.playerById(s, 'adm'))));
  const css = rd('css/styles.css'); assert(/\.admin-mark/.test(css) && /prefers-reduced-motion: no-preference\) \{ \.admin-mark/.test(css));
});

console.log(passed + ' passed');
