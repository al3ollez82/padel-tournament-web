// Run with: node tests/v26cs.test.js   (v26cs: Statistics & Facts for independent events, ranked by group only)
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const P = require('../js/stats.js');
const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

function loadUi(state, userId, files) {
  const el = () => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {} });
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: el() };
  const me = () => E.playerById(state, userId);
  const store = { state, mode: 'demo', session: { userId, token: 'demo' }, me, role: () => (me() || {}).role || 'player', isOrganizer: () => E.isOrganizerRole((me() || {}).role), isRemote: () => false, act: () => Promise.resolve({ ok: true }), subscribe() {} };
  const win = { PadelEngine: E, PadelStore: store, PadelStats: P, PADEL_CONFIG: {}, addEventListener() {}, location: { hash: '' },
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
  win.window = win; win.document = doc;
  const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
  files.forEach((f) => vm.runInContext(rd('js/' + f), ctx, { filename: f }));
  return win.PadelUI;
}

// A `play` object shaped like the events API's (events/play.js modelOut): 3 groups, 2 rounds, a final.
function play(opts) {
  opts = opts || {};
  const g = (id, name) => ({ id, name, pool: '', color: '', members: [{ playerId: id + 'p1', name: name + ' One' }, { playerId: id + 'p2', name: name + ' Two' }] });
  const groups = [g('gS', 'Team Santa'), g('gG', 'Team Grinch'), g('gE', 'Team Elf')];
  const nm = { gS: 'Team Santa', gG: 'Team Grinch', gE: 'Team Elf' };
  let no = 0;
  const M = (round, a, b, sa, sb, status, extra) => Object.assign({ id: 'm' + (++no), no, stage: 'GROUP', roundId: round, round: round === 'r1' ? 'Round 1' : 'Round 2', court: 'Court 1', date: '2026-12-19', start: '18:' + String(no * 5).padStart(2, '0'),
    groupA: { id: a, name: nm[a] }, groupB: { id: b, name: nm[b] }, pairA: [{ playerId: a + 'p1', name: 'x' }, { playerId: a + 'p2', name: 'y' }], pairB: [{ playerId: b + 'p1', name: 'z' }, { playerId: b + 'p2', name: 'w' }],
    scoreA: sa, scoreB: sb, status: status || 'CONFIRMED' }, extra || {});
  const matches = [
    M('r1', 'gS', 'gG', 6, 3), M('r1', 'gS', 'gE', 6, 5), M('r1', 'gG', 'gE', 4, 6),
    M('r2', 'gS', 'gG', 2, 6), M('r2', 'gG', 'gE', 6, 1), M('r2', 'gS', 'gE', 5, 5, 'PLAYED'),       // PLAYED = entered, not confirmed: does not count
    M('r2', 'gE', 'gG', 0, 0, 'CANCELLED'),
  ];
  if (opts.hidden) matches.push({ id: 'mh', no: 99, stage: 'GROUP', roundId: 'r3', round: 'Round 3', groupA: { id: '', name: '' }, groupB: { id: '', name: '' }, pairA: [], pairB: [], scoreA: null, scoreB: null, status: 'HIDDEN', hidden: true });
  const fin = M('rf', 'gS', 'gG', 7, 5, opts.finalDone ? 'CONFIRMED' : 'SCHEDULED', { stage: 'FINAL', round: 'Final', start: '21:45' });
  if (!opts.finalDone) { fin.scoreA = null; fin.scoreB = null; }
  matches.push(fin);
  return {
    groups, matches,
    rounds: [{ id: 'r1', number: 1, name: 'Round 1', stage: 'GROUP' }, { id: 'r2', number: 2, name: 'Round 2', stage: 'GROUP' }, { id: 'rf', number: 3, name: 'Final', stage: 'FINAL' }],
    standings: [{ rank: 1, groupId: 'gG', name: 'Team Grinch', played: 4, points: 6 }, { rank: 2, groupId: 'gS', name: 'Team Santa', played: 4, points: 9 }, { rank: 3, groupId: 'gE', name: 'Team Elf', played: 4, points: 3 }],
    final: { groupA: { id: 'gS', name: 'Team Santa' }, groupB: { id: 'gG', name: 'Team Grinch' }, matchId: fin.id, status: opts.finalDone ? 'PLAYED' : 'OPEN' },
    champion: opts.finalDone ? { groupId: 'gS', name: 'Team Santa' } : null,
  };
}
const INFO = { id: 'ev1', name: 'Christmas Squad Battle', date: '2026-12-19' };
const all = r => Object.keys(r.sections).map(x => r.sections[x]).reduce((a, b) => a.concat(b), []);
const rec = (r, k) => all(r).filter(x => x.key === k && !x.match)[0];

test('the sides are the groups, never players; only confirmed results count', () => {
  const ev = P.eventPlayEvent(play(), INFO);
  assert.deepStrictEqual(Object.keys(ev.entities).sort(), ['gE', 'gG', 'gS']);
  assert.strictEqual(ev.kind, 'event'); assert.strictEqual(ev.unitLabel, 'Group');
  assert.strictEqual(ev.matches.length, 5, 'PLAYED, CANCELLED and unplayed final left out');
  assert(ev.matches.every(m => m.home.length === 1 && m.away.length === 1 && ev.entities[m.home[0]] && ev.entities[m.away[0]]), 'a match adds to the two groups');
  assert.strictEqual(ev.scheduled, 7, 'cancelled matches are not scheduled');
});
test('records and wins per group', () => {
  const r = P.forEventPlay(play(), INFO);
  assert(r.hasData);
  const mw = rec(r, 'mostWins');
  assert.deepStrictEqual(mw.holders.map(h => h.id).sort(), ['gG', 'gS'], 'Santa and Grinch both won 2');
  assert.strictEqual(rec(r, 'mostGames').holders[0].id, 'gG', 'Grinch won 3+4+6+6 = 19 games');
  assert(r.event.kind === 'event' && /Event/.test(rec(r, 'teamOfEvent').title), 'Group of the Event');
});
test('champion only from the Championship Final', () => {
  let r = P.forEventPlay(play(), INFO);
  assert(rec(r, 'champion').empty && /Championship Final/.test(rec(r, 'champion').empty));
  r = P.forEventPlay(play({ finalDone: true }), INFO);
  assert.strictEqual(rec(r, 'champion').holder, 'Team Santa'); assert.strictEqual(rec(r, 'runnerUp').holder, 'Team Grinch');
  assert.strictEqual(rec(r, 'champion').title, 'Event Champion');
  assert(r.event && r.options.stages.some(s => s.id === 'FINAL'));
});
test('knockout and ranking cards say why they are empty for events', () => {
  const r = P.forEventPlay(play(), INFO);
  ['firstQualified', 'silentAssassin', 'luckyEscape'].forEach(k => assert(/Events have no knockout/.test(rec(r, k).empty), k));
  assert(/Event groups have no ranking/.test(rec(r, 'giantKiller').empty));
});
test('round filter and group spotlight', () => {
  const r = P.forEventPlay(play(), INFO, { stage: 'R:r1', entity: 'gE' });
  assert.strictEqual(r.filter.stage, 'R:r1');
  assert.deepStrictEqual(r.options.stages.map(s => s.label), ['Round 1', 'Round 2', 'Championship Final']);
  assert(r.spotlight && r.spotlight.name === 'Team Elf' && r.spotlight.played === 2 && r.spotlight.wins === 1);
});
test('a hidden round (players) adds nothing', () => {
  const a = P.eventPlayEvent(play(), INFO), b = P.eventPlayEvent(play({ hidden: true }), INFO);
  assert.strictEqual(b.matches.length, a.matches.length);
});
test('the page draws the event with a Round filter', () => {
  const s = E.emptyState(); s.players.push({ id: 'org1', firstName: 'O', lastName: 'O', role: 'organizer' });
  const UI = loadUi(s, 'org1', ['ui.js', 'profile.js', 'facts.js']);
  UI.route = { path: '/coach/events/ev1', parts: ['coach', 'events', 'ev1'], query: { tab: 'stats' } };
  const html = UI.factsForEventPlay(play({ finalDone: true }), INFO, ['gS']);
  assert(/Christmas Squad Battle/.test(html) && /Hall of Fame/.test(html) && /Team Santa/.test(html));
  assert(/<span>Round<\/span>/.test(html) || /Round<\/span>/.test(html), 'stage filter is called Round');
  assert(!/Team Santa One/.test(html), 'no player names: the event ranks groups only');
});
test('wired into the event dashboard and My Events', () => {
  const ev = rd('js/events.js');
  assert(/'standings', 'stats', 'final'/.test(ev) && /stats: 'Statistics & Facts'/.test(ev));
  assert(/UI\.factsForEventPlay\(d\.play/.test(ev) && /UI\.factsForEventPlay\(r\.play/.test(ev));
  assert(/\['stats', 'Statistics & Facts'\]/.test(ev));
});

console.log(passed + ' passed');
