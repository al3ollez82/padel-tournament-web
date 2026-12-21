'use strict';
// v26dd: the colourful player dashboard: recent form (js/stats.js) and what the dashboard pieces (js/dash.js) draw.
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js'), P = require('../js/stats.js');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let passed = 0; const test = (name, fn) => { fn(); passed++; console.log('  ok  ' + name); };
const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function dash(state) {
  const UI = { E, S: { state }, esc, avatar: () => '', navIcon: () => '<svg></svg>', sectionHead: (t) => '<h2>' + esc(t) + '</h2>' };
  vm.runInNewContext(rd('js/dash.js'), { window: { PadelUI: UI, PadelStats: P } });
  return UI;
}
const m = (id, date, h, a, extra) => Object.assign({ id, tournamentId: 't1', stage: 'GROUP', groupId: 'g', round: 1, homeTeamId: 'A', awayTeamId: 'B', homeScore: h, awayScore: a, status: h == null ? 'SCHEDULED' : 'FINISHED', date, time: '10:00' }, extra);
function world() {
  const s = E.normalizeState ? E.normalizeState({}) : {};
  return Object.assign(s, {
    players: ['a', 'b', 'c', 'd'].map((id) => ({ id, firstName: id, lastName: 'x', role: 'PLAYER' })), playerMatches: [], leagues: [], leagueMatches: [], leagueWeeks: [], leagueRankings: [], leagueMembers: [], leagueEntries: [], leagueDivisions: [], groups: [], draws: [], courts: [],
    tournaments: [{ id: 't1', name: '<b>Cup</b>', type: 'GROUP_STAGE', date: '2026-01-01' }],
    teams: [{ id: 'A', tournamentId: 't1', playerIds: ['a', 'b'] }, { id: 'B', tournamentId: 't1', playerIds: ['c', 'd'] }],
    matches: [m('3', '2026-01-03', 6, 2), m('1', '2026-01-01', 2, 6), m('2', '2026-01-02', 6, 1), m('4', '2026-01-04', null, null)]
  });
}
test('recent form: oldest first, unplayed matches left out, the run ends with the newest result', () => {
  const s = world(), f = P.recentForm(E, s, 'a', 10);
  assert.deepStrictEqual(f.list.map((x) => x.outcome), ['LOSS', 'WIN', 'WIN']);
  assert.deepStrictEqual(f.run, { outcome: 'WIN', count: 2 });
  assert.deepStrictEqual(P.recentForm(E, s, 'c', 2).list.map((x) => x.outcome), ['LOSS', 'LOSS']);
  assert.deepStrictEqual(P.recentForm(E, s, 'zz'), { list: [], run: { outcome: '', count: 0 } });
});
test('recent form counts the same matches as the career statistics', () => {
  const s = E.buildDemoState(), id = s.players.filter((p) => E.careerStatsFor(s, p.id).played)[0].id;
  const c = E.careerStatsFor(s, id), l = P.recentForm(E, s, id, 9999).list, n = (o) => l.filter((x) => x.outcome === o).length;
  assert.deepStrictEqual([n('WIN'), n('LOSS'), n('TIE')], [c.wins, c.losses, c.ties]);
});
test('numbers panel shows the engine figures and escapes names', () => {
  const s = world(), h = dash(s).dashNumbers(E.careerStatsFor(s, 'a'), 'a');
  assert.match(h, /<b>66%<\/b>/); assert.match(h, /<b>2<\/b> Wins/); assert.match(h, /<b>1<\/b> Losses/); assert.match(h, /2 wins<\/b>|2 wins in a row/);
  assert(!/<b>Cup/.test(h)); assert(!/NaN|undefined/.test(h));
});
test('nothing played: a friendly start card, no wall of zeros', () => {
  const s = world(), UI = dash(s), st = E.careerStatsFor(s, 'zz');
  assert.match(UI.dashNumbers(st, 'zz'), /Nothing played yet/);
  assert.match(UI.dashHero({ me: { firstName: '<i>' }, career: st }), /Hello, &lt;i&gt;\./);
  assert.match(UI.dashTrophies(E.achievementsFor(s, 'zz')), /Not yet/);
});
test('files are wired in: page, service worker, Marketplace tile in the shortcuts', () => {
  const html = rd('index.html'), sw = rd('service-worker.js');
  ['css/dash.css', 'js/dash.js'].forEach((f) => { assert(html.includes(f), f); assert(sw.includes("'" + f + "'"), f); });
  assert(html.indexOf('js/dash.js') < html.indexOf('js/player.js') && html.indexOf('js/stats.js') < html.indexOf('js/dash.js'));
  const UI = dash(world()); UI.marketHomeTile = () => '<a>market</a>'; assert.match(UI.dashShortcuts(), /has-market.*market<\/a>/);
});
console.log(passed + ' tests passed');
