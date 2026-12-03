'use strict';
// v26ba: Statistics / Facts tab (tournaments and leagues). The numbers come from js/stats.js (pure), the page from js/facts.js.
// Read only: no business rule, ranking, draw or stored data changes.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const E = require('../js/engine.js');
const P = require('../js/stats.js');
function test(name, fn) { try { fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
console.log('v26ba');

/* A small hand-made event: 4 teams in 2 groups, then a knockout. Seeds: A=2 (best), B=4, C=6, D=8 (lower = better). */
let n = 0;
function M(stage, groupId, h, a, hs, as, extra) {
  n++;
  return Object.assign({ id: 'm' + n, stage: stage, stageLabel: stage, round: stage === 'GROUP' ? 'GROUP' : 'FINAL', roundLabel: stage, isFinal: false, groupId: groupId, groupName: groupId,
    date: '2026-12-0' + (stage === 'GROUP' ? 1 : 2), time: ('0' + (8 + n)).slice(-2) + ':00', order: '2026-12-0' + (stage === 'GROUP' ? 1 : 2) + '|' + ('0' + (8 + n)).slice(-2) + ':00',
    home: [h], away: [a], hs: hs, as: as, gh: hs, ga: as, sets: null, tb: null, unitScore: 'games' }, extra || {});
}
function event() {
  n = 0;
  const ms = [
    M('GROUP', 'g1', 'A', 'B', 6, 2),
    M('GROUP', 'g2', 'C', 'D', 6, 5),
    M('GROUP', 'g1', 'B', 'A', 6, 4),
    M('GROUP', 'g2', 'D', 'C', 1, 6),
    M('MAIN', '', 'C', 'A', 2, 1, { round: 'SEMI', sets: [[3, 6], [6, 4], [6, 2]], tb: null, gh: 15, ga: 12 }),
    M('MAIN', '', 'C', 'B', 2, 0, { round: 'FINAL', isFinal: true, sets: [[6, 0], [6, 1]], gh: 12, ga: 1 })
  ];
  const ent = (id, seed, g) => ({ id: id, name: 'Team ' + id, seed: seed, groupId: g });
  return {
    kind: 'tournament', id: 't1', name: 'Test Cup', unit: 'team', unitLabel: 'Team', unitPlural: 'Teams',
    entities: { A: ent('A', 2, 'g1'), B: ent('B', 4, 'g1'), C: ent('C', 6, 'g2'), D: ent('D', 8, 'g2') },
    groups: [{ id: 'g1', name: 'Group A' }, { id: 'g2', name: 'Group B' }], groupLabel: 'Group', matches: ms, scheduled: 6,
    stages: [{ id: 'GROUP', label: 'Group Stage' }, { id: 'MAIN', label: 'Main Draw' }], hasKnockout: true,
    qualified: ['A', 'B', 'C'], groupPos: { A: 2, B: 1, C: 1, D: 2 },
    groupRows: { g1: [{ id: 'B', pts: 3, diff: -2 }, { id: 'A', pts: 3, diff: 2 }], g2: [{ id: 'C', pts: 6, diff: 6 }, { id: 'D', pts: 0, diff: -6 }] },
    champion: { ids: ['C'], name: 'Team C' }, runnerUp: { ids: ['B'], name: 'Team B' }, championLabel: 'Champion', finalRank: null, groupFinishedAt: { g1: '2026-12-01T10:00', g2: '2026-12-01T12:00' }
  };
}
const byKey = (sec, k) => sec.filter((r) => r.key === k)[0];

test('version is 26ba-1 or later', () => assert.ok(/^26b[a-z]-1$/.test(E.APP_VERSION)));

test('performance records: champion, wins, win %, game difference, games won and conceded, undefeated', () => {
  const r = P.compute(event()), s = r.sections.performance;
  assert.strictEqual(byKey(s, 'champion').holder, 'Team C'); assert.strictEqual(byKey(s, 'champion').value, '4-0');
  assert.strictEqual(byKey(s, 'runnerUp').holder, 'Team B');
  assert.strictEqual(byKey(s, 'mostWins').holder, 'Team C'); assert.strictEqual(byKey(s, 'mostWins').value, '4 wins');
  assert.strictEqual(byKey(s, 'winPct').value, '100%');
  // C: games 6-5, 6-1, 15-12 (sets summed), 12-1 => 39 for, 19 against
  assert.strictEqual(byKey(s, 'bestDiff').value, '+20');
  assert.strictEqual(byKey(s, 'mostGames').value, '39 games');
  assert.strictEqual(byKey(s, 'undefeated').holder, 'Team C');
  assert.deepStrictEqual(byKey(s, 'mostWins').podium.map((p) => p.id), ['C', 'A', 'B']);
});

test('streaks: longest winning run and still-running streak; game-by-game streak falls back', () => {
  const r = P.compute(event()), s = r.sections.streaks;
  assert.strictEqual(byKey(s, 'longestWin').holder, 'Team C'); assert.strictEqual(byKey(s, 'longestWin').value, '4 in a row');
  assert.strictEqual(byKey(s, 'currentWin').value, '4 straight wins');
  assert.ok(byKey(s, 'consecutiveGames').empty, 'no game-by-game data');
});

test('match records: closest, biggest margin, highest scoring, most games; durations fall back', () => {
  const s = P.compute(event()).sections.matches;
  assert.strictEqual(byKey(s, 'closest').match.score, '6-5'); assert.strictEqual(byKey(s, 'closest').value, 'Won by 1');
  assert.strictEqual(byKey(s, 'biggestWin').value, '+11 games');            // final 12-1 in games
  assert.strictEqual(byKey(s, 'biggestWin').match.score, '6-0 6-1');
  assert.strictEqual(byKey(s, 'mostGames').value, '27 games');              // semi 15-12
  assert.strictEqual(byKey(s, 'highestScoring').value, '15 games by one side');
  assert.ok(byKey(s, 'longest').empty && byKey(s, 'fastest').empty);
});

test('milestones: first / last match and winners by schedule; result entry time falls back', () => {
  const s = P.compute(event()).sections.milestones;
  assert.strictEqual(byKey(s, 'firstMatch').match.id, 'm1'); assert.strictEqual(byKey(s, 'lastMatch').match.id, 'm6');
  assert.strictEqual(byKey(s, 'firstWinner').holder, 'Team A'); assert.strictEqual(byKey(s, 'lastWinner').holder, 'Team C');
  assert.strictEqual(byKey(s, 'firstQualified').holder, 'Team B');           // group A finished first, its winner first
  assert.strictEqual(byKey(s, 'lastQualified').holder, 'Team C');
  assert.ok(byKey(s, 'firstEntered').empty && byKey(s, 'lastEntered').empty);
});

test('special awards: giant killer, comeback, silent assassin, lucky escape, iron', () => {
  const s = P.compute(event()).sections.awards;
  assert.strictEqual(byKey(s, 'giantKiller').holder, 'Team C');
  assert.strictEqual(byKey(s, 'giantKiller').value, 'Ranking 6 beat 2');     // C (6) beat A (2) in the semi
  assert.strictEqual(byKey(s, 'comeback').holder, 'Team C');                // lost the first set 3-6 in the semi, won
  assert.strictEqual(byKey(s, 'silentAssassin').holder, 'Team A');          // 2nd in its group, in the Main Draw
  assert.strictEqual(byKey(s, 'luckyEscape').holder, 'Team C'); assert.strictEqual(byKey(s, 'luckyEscape').value, 'by 6 points');      // group B: C in, D out
  assert.strictEqual(byKey(s, 'iron').holder, 'Team C');
});

test('seeds missing: seed based cards fall back with a reason, nothing invented', () => {
  const ev = event(); Object.keys(ev.entities).forEach((k) => { ev.entities[k].seed = null; });
  const r = P.compute(ev);
  ['giantKiller'].forEach((k) => assert.ok(byKey(r.sections.awards, k).empty));
  ['expected', 'relSeed', 'over', 'under'].forEach((k) => assert.strictEqual(byKey(r.sections.insights, k).empty, P.WHY.seeds));
  assert.ok(r.fallbacks.some((f) => f.key === 'giantKiller'));
});

test('filters: group, stage and team', () => {
  const g = P.compute(event(), { group: 'g2' });
  assert.strictEqual(g.matchesFinished, 2);
  assert.strictEqual(byKey(g.sections.performance, 'champion').empty !== undefined, true, 'no champion inside one group');
  const st = P.compute(event(), { stage: 'MAIN' });
  assert.strictEqual(st.matchesFinished, 2);
  const ko = P.compute(event(), { stage: 'KO' });
  assert.strictEqual(ko.matchesFinished, 2);
  const t = P.compute(event(), { entity: 'A' });
  assert.ok(t.spotlight && t.spotlight.name === 'Team A' && t.spotlight.played === 3 && t.spotlight.wins === 1);
  assert.ok(t.sections.matches.filter((r) => r.match).every((r) => r.holders.some((h) => h.id === 'A')), 'match records only from Team A matches');
  assert.ok(t.facts.every((f) => f.ids.indexOf('A') >= 0));
  const bad = P.compute(event(), { group: 'nope', entity: 'nope' });
  assert.strictEqual(bad.matchesFinished, 6, 'unknown filter values are ignored');
});

test('analytics, groups and fun facts', () => {
  const r = P.compute(event()), a = {}; r.analytics.forEach((x) => { a[x.key] = x; });
  assert.strictEqual(a.teams.value, 4); assert.strictEqual(a.matches.value, '6 / 6');
  assert.strictEqual(a.games.value, 8 + 11 + 10 + 7 + 27 + 13);
  assert.ok(a.avgDuration.empty);
  assert.strictEqual(byKey(r.sections.groups, 'competitiveGroup').holder, 'Group A');      // margins 4 and 2 vs 1 and 5: 3 vs 3, then name
  assert.ok(r.facts.some((f) => /longest winning streak/.test(f.text)));
  assert.ok(r.facts.some((f) => /games were played across 6 finished matches/.test(f.text)));
  assert.ok(byKey(r.sections.hallOfFame, 'legend').holder === 'Team C');
});

test('no results: every section is an empty state, no numbers made up', () => {
  const ev = event(); ev.matches = [];
  const r = P.compute(ev);
  assert.strictEqual(r.hasData, false);
  ['mostWins', 'winPct', 'bestDiff'].forEach((k) => assert.strictEqual(byKey(r.sections.performance, k).empty, P.WHY.none));
});

test('a result change updates the facts at once (nothing is stored)', () => {
  const ev = event(), before = byKey(P.compute(ev).sections.matches, 'closest').match.score;
  ev.matches[1].hs = 6; ev.matches[1].as = 0; ev.matches[1].gh = 6; ev.matches[1].ga = 0;
  const after = byKey(P.compute(ev).sections.matches, 'closest').match.score;
  assert.strictEqual(before, '6-5'); assert.notStrictEqual(after, '6-5');
});

test('works on the demo tournaments (group stage, Americano) and the demo league', () => {
  const s = E.buildDemoState();
  s.tournaments.forEach((t) => {
    const r = P.forTournament(E, s, t.id, {});
    assert.ok(r && r.event.name === t.name);
    assert.strictEqual(r.event.unit, E.isAmericano(t) ? 'player' : 'team');
    const finished = E.matchesOf(s, t.id).filter((m) => E.isPlayed(m) && E.hasScore(m) && !E.isBye(m)).length;
    assert.strictEqual(r.matchesFinished, finished);
  });
  const live = P.forTournament(E, s, 't_live', {});
  assert.ok(live.hasData && byKey(live.sections.performance, 'mostWins').holder);
  const l = s.leagues[0], lr = P.forLeague(E, s, l.id, {});
  assert.strictEqual(lr.event.kind, 'league'); assert.strictEqual(lr.event.groupLabel, 'Division');
  assert.strictEqual(lr.matchesFinished, s.leagueMatches.filter((m) => m.leagueId === l.id && E.isPlayed(m) && E.hasScore(m)).length);
  assert.ok(lr.options.stages.every((x) => /^W\d+$/.test(x.id)), 'league filter by league day');
  assert.strictEqual(P.forTournament(E, s, 'nope'), null);
});

test('the stats module does not change the state', () => {
  const s = E.buildDemoState(), before = JSON.stringify(s);
  s.tournaments.forEach((t) => P.forTournament(E, s, t.id, {}));
  s.leagues.forEach((l) => P.forLeague(E, s, l.id, {}));
  assert.strictEqual(JSON.stringify(s), before);
});

test('UI wiring: the tab on player and organizer tournament pages and on both league pages', () => {
  assert.ok(/\['stats', 'Statistics \/ Facts'\]/.test(rd('js/player.js')) && /UI\.factsForTournament\(s, tid/.test(rd('js/player.js')));
  const c = rd('js/coach.js'); assert.ok(/tabs\.push\(\['stats', 'Statistics \/ Facts'\]\)/.test(c) && /UI\.factsForTournament\(s, t\.id/.test(c));
  const l = rd('js/league.js'); assert.ok(/\['stats', 'Statistics \/ Facts'\]/.test(l) && (l.match(/UI\.factsForLeague\(/g) || []).length === 2);
  const html = rd('index.html'), sw = rd('service-worker.js');
  ['js/stats.js', 'js/facts.js'].forEach((f) => { assert.ok(html.indexOf('src="' + f + '"') >= 0, f); assert.ok(sw.indexOf("'" + f + "'") >= 0, f); });
  assert.ok(html.indexOf('js/stats.js') < html.indexOf('js/facts.js') && html.indexOf('js/facts.js') < html.indexOf('js/player.js'));
});

test('page: filters, export to PDF and image, sharing, gold records, podiums, empty states, reduced motion', () => {
  const f = rd('js/facts.js'), css = rd('css/styles.css');
  ['fx-filter', 'fx-reset', 'fx-pdf', 'fx-image', 'fx-share', 'fx-share-all'].forEach((k) => assert.ok(f.indexOf("'" + k + "'") >= 0, k));
  assert.ok(/data-key="' \+ key/.test(f) && /'fg'/.test(f) && /'fe'/.test(f) && /'fs'/.test(f));
  assert.ok(/Hall of Fame/.test(f) && /fx-podium/.test(f) && /is-empty/.test(f) && /fx-court/.test(f));
  assert.ok(/Update 26ba/.test(css) && /\.fx-card\.gold/.test(css) && /prefers-reduced-motion: no-preference/.test(css) && /body\.print-facts/.test(css));
  assert.ok(!/\bnew Function\b|\beval\(/.test(f + rd('js/stats.js')));
  assert.ok(/esc\(r\.holder\)/.test(f) && /esc\(x\.text\)/.test(f), 'names are escaped');
});
