'use strict';
// Snapshot tests: lock in today's group tables, Overall Rankings, draw plans and brackets so a refactor of js/engine.js
// cannot change a result without someone noticing. Nothing here judges whether a result is RIGHT; it only records what the
// engine produces today (26av-1) and fails when that changes.
//
//   node tests/snapshot.test.js                       check against tests/snapshots/*.json
//   UPDATE_SNAPSHOTS=1 node tests/snapshot.test.js    rewrite the snapshots (only after an approved rule change)
//
// Every run is deterministic: the clock is fixed, the random source is seeded, and generated ids (g_..., m_..., dr_...)
// are replaced by stable aliases in order of first appearance, so the files compare cleanly between runs.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');

const DIR = path.join(__dirname, 'snapshots');
const UPDATE = !!process.env.UPDATE_SNAPSHOTS;
const NOW = '2026-12-02T09:00:00Z';

function deterministic() {
  E.setClock(() => new Date(NOW));
  let x = 20261202;
  E.setRandom(() => { x = (x * 16807) % 2147483647; return x / 2147483647; });
}
function must(r, what) { if (r && r.ok === false) throw new Error(what + ': ' + r.error); return r; }
// small stable hash, used to make "realistic" but fixed results
function h(str) { let v = 2166136261; for (const c of String(str)) { v ^= c.charCodeAt(0); v = Math.imul(v, 16777619); } return v >>> 0; }

// ------------------------------------------------------------------ readable summary of one tournament
function summarise(s, tid) {
  const t = E.tournamentById(s, tid);
  const pname = (id) => E.fullName(E.playerById(s, id)) || id;
  const tname = (id) => (id ? E.teamName(s, id) : '');
  const side = (m, k) => {
    const team = m[k + 'TeamId'];
    if (team) return tname(team);
    const ids = m[k + 'PlayerIds'] || [];
    return ids.length ? ids.map(pname).join(' & ') : '';
  };
  const americano = E.isAmericano(t);
  const out = { tournament: { name: t.name, type: t.type, stage: t.stage, rankingType: E.rankingTypeOf(t) }, groups: [] };

  E.groupsOf(s, tid).slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((g) => {
    const rows = americano ? E.americanoRanking(s, g.id) : E.standings(s, g.id);
    out.groups.push({
      name: g.name,
      table: rows.map((r, i) => americano
        ? { pos: i + 1, player: pname(r.playerId), P: r.played, W: r.wins, T: r.ties, L: r.losses, scored: r.scored, conceded: r.conceded, diff: r.difference, pts: r.points }
        : { pos: i + 1, team: tname(r.teamId), P: r.played, W: r.wins, T: r.ties, L: r.losses, GF: r.gamesFor, GA: r.gamesAgainst, diff: r.gamesDifference, pts: r.matchPoints })
    });
  });

  if (!americano && E.groupsOf(s, tid).length) {
    out.overallRanking = E.overallRanking(s, tid).map((r) => ({ rank: r.rank, team: tname(r.teamId), group: r.group, groupPos: r.groupPosition, fixed: !!r.rankOverride }));
  }

  const plan = E.drawPlan(s, tid);
  out.drawPlan = plan && plan.ready !== undefined
    ? { ready: !!plan.ready, basis: plan.basis, kinds: plan.kinds, entries: (plan.entries || []).map((e) => ({ rank: e.rank, entry: e.teamId ? tname(e.teamId) : pname(e.playerId), group: e.group, groupPlace: e.groupPlace, zone: e.zone })) }
    : null;

  out.draws = E.drawsOf(s, tid).slice().sort((a, b) => a.kind.localeCompare(b.kind)).map((d) => ({
    kind: d.kind, size: d.size, entries: d.entries, status: d.status,
    champion: tname(E.drawChampionId(s, tid, d.kind)),
    matches: E.sortedMatches(s, tid).filter((m) => m.stage !== 'GROUP' && m.draw === d.kind).map((m) => ({
      stage: m.stage, round: m.round, slot: m.slot, home: side(m, 'home'), away: side(m, 'away'),
      score: E.hasScore(m) ? m.homeScore + '-' + m.awayScore : '', status: m.status, next: m.nextMatchId ? m.nextMatchId + ':' + m.nextSide : ''
    }))
  }));
  if (!out.draws.length) delete out.draws;
  return out;
}

// replaces every generated id ("g_mx5won0a61e") by a stable alias ("g#1") in order of first appearance
function stableIds(obj) {
  const seen = new Map(), count = {};
  const json = JSON.stringify(obj, null, 2).replace(/\b([a-z]{1,3})_([0-9a-z]{9,})\b/g, (all, pre) => {
    if (!seen.has(all)) { count[pre] = (count[pre] || 0) + 1; seen.set(all, pre + '#' + count[pre]); }
    return seen.get(all);
  });
  return JSON.parse(json);
}

let n = 0, failed = 0;
function snapshot(name, build) {
  deterministic();
  const actual = stableIds(build());
  const file = path.join(DIR, name + '.json');
  if (UPDATE || !fs.existsSync(file)) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(actual, null, 2) + '\n');
    console.log('  wrote snapshot ' + name);
    n++; return;
  }
  try {
    assert.deepStrictEqual(actual, JSON.parse(fs.readFileSync(file, 'utf8')));
    n++;
  } catch (e) {
    failed++;
    console.error('SNAPSHOT CHANGED: ' + name + '\n' + e.message.split('\n').slice(0, 60).join('\n'));
  }
}

// ------------------------------------------------------------------ scenario helpers
function courts(s, k) { for (let i = 1; i <= k; i++) s.courts.push({ id: 'c' + i, name: 'Court ' + i, surface: '', isActive: true }); }
function addPlayers(s, names, gender) {
  return names.map((nm, i) => {
    const [first, ...rest] = nm.split(' ');
    const id = 'p' + (s.players.length + 1);
    s.players.push({ id, username: nm.toLowerCase().replace(/\W+/g, '.'), firstName: first, lastName: rest.join(' '), gender: gender || 'MALE', level: 'C', role: 'player', joinedOn: '2026-01-01' });
    return id;
  });
}
function tour(s, id, extra) {
  s.tournaments.push(Object.assign({ id, name: id, type: 'GROUP_STAGE', level: 'C', date: '2026-11-28', location: 'JVT', fixedPairs: true, capacity: 32, isActive: true, fees: 0, stage: 'REGISTRATION', scoringMode: '', scoringTarget: 0, category: 'MEN', leagueId: '', drawOption: 'BOTH' }, extra || {}));
}
// fixed-pair group stage: teams[i] goes to group groupOf(i); results follow a strength order with a few upsets and draws
function groupStage(s, tid, pairs, groupCount, groupOf) {
  pairs.forEach((pr, i) => s.teams.push({ id: tid + '_t' + (i + 1), tournamentId: tid, playerIds: pr, enrolledOn: '2026-11-01' }));
  must(E.createEmptyGroups(s, tid, groupCount), 'createEmptyGroups');
  const groups = E.groupsOf(s, tid).slice().sort((a, b) => a.name.localeCompare(b.name));
  pairs.forEach((pr, i) => must(E.moveTeamToGroup(s, tid, tid + '_t' + (i + 1), groups[groupOf(i)].id), 'moveTeamToGroup'));
  must(E.generateGroupMatches(s, tid, false), 'generateGroupMatches');
  const strength = (teamId) => 100 - Number(teamId.split('_t')[1]);       // lower team number = stronger
  E.sortedMatches(s, tid).filter((m) => m.stage === 'GROUP').forEach((m) => {
    const r = h(m.homeTeamId + '|' + m.awayTeamId) % 10;
    if (r === 0) { must(E.recordResult(s, m.id, 5, 5, false), 'tie'); return; }
    let homeWins = strength(m.homeTeamId) > strength(m.awayTeamId);
    if (r === 1) homeWins = !homeWins;                                     // upset
    const lose = r % 5;                                                    // loser games 0-4
    must(E.recordResult(s, m.id, homeWins ? 6 : lose, homeWins ? lose : 6, false), 'group result');
  });
}
// plays every ready knockout match (higher seed / lower team number usually wins), round by round, until nothing is left
function playKnockout(s, tid) {
  for (let guard = 0; guard < 50; guard++) {
    const ready = E.sortedMatches(s, tid).filter((m) => m.stage !== 'GROUP' && E.isReady(m) && !E.isPlayed(m));
    if (!ready.length) return;
    ready.forEach((m) => {
      const a = Number(String(m.homeTeamId).split('_t')[1]), b = Number(String(m.awayTeamId).split('_t')[1]);
      let homeWins = a < b;
      if (h(m.id.length + m.homeTeamId + m.awayTeamId) % 4 === 0) homeWins = !homeWins;
      must(E.recordResult(s, m.id, homeWins ? 6 : 3, homeWins ? 3 : 6, false), 'knockout result');
    });
  }
}

const MEN = ['Quentin Dutartre', 'Farid Khalife', 'Patrick Saba', 'Tony Saade', 'Aneesh Bagga', 'Abdallah Alghifari', 'Mohamad Nsouli', 'Graham Hodgson'];

// ------------------------------------------------------------------ 1. the built-in demo (Gold Coast Masters, Autumn Classic, Sunset Americano, ...)
snapshot('demo-tournaments', () => {
  const s = E.buildDemoState();
  const out = {};
  s.tournaments.forEach((t) => { out[t.id] = summarise(s, t.id); });
  out.champions = { t_past: E.teamName(s, E.championTeamId(s, 't_past')) };
  return out;
});

// ------------------------------------------------------------------ 2. real results: Men tournament 31 October 2026, Group D (from supabase/16b_men_31oct_group_d.sql)
snapshot('men-31oct-group-d', () => {
  const s = E.emptyState(); courts(s, 4);
  const ids = addPlayers(s, MEN);
  tour(s, 'men31', { name: 'Men Tournament 31 October', type: 'AMERICANO', fixedPairs: false, capacity: 8, scoringMode: 'POINTS', scoringTarget: 16, date: '2026-10-31' });
  ids.forEach((p, i) => s.teams.push({ id: 'm31_' + (i + 1), tournamentId: 'men31', playerIds: [p], enrolledOn: '2026-10-20' }));
  E.normalise(s);
  must(E.createAmericanoGroups(s, 'men31', { count: 1, size: 8, auto: true }), 'createAmericanoGroups');
  must(E.generateAmericanoMatches(s, 'men31', false), 'generateAmericanoMatches');
  const pid = (nm) => ids[MEN.indexOf(nm)];
  const real = [
    [1, 'Quentin Dutartre', 'Farid Khalife', 'Patrick Saba', 'Tony Saade', 2, 14], [1, 'Aneesh Bagga', 'Abdallah Alghifari', 'Mohamad Nsouli', 'Graham Hodgson', 8, 8],
    [2, 'Graham Hodgson', 'Aneesh Bagga', 'Tony Saade', 'Quentin Dutartre', 7, 9], [2, 'Farid Khalife', 'Patrick Saba', 'Abdallah Alghifari', 'Mohamad Nsouli', 13, 3],
    [3, 'Graham Hodgson', 'Patrick Saba', 'Abdallah Alghifari', 'Quentin Dutartre', 14, 2], [3, 'Mohamad Nsouli', 'Tony Saade', 'Aneesh Bagga', 'Farid Khalife', 4, 12],
    [4, 'Tony Saade', 'Graham Hodgson', 'Patrick Saba', 'Mohamad Nsouli', 12, 4], [4, 'Farid Khalife', 'Abdallah Alghifari', 'Quentin Dutartre', 'Aneesh Bagga', 14, 2],
    [5, 'Abdallah Alghifari', 'Patrick Saba', 'Aneesh Bagga', 'Tony Saade', 12, 4], [5, 'Graham Hodgson', 'Quentin Dutartre', 'Farid Khalife', 'Mohamad Nsouli', 5, 11],
    [6, 'Quentin Dutartre', 'Mohamad Nsouli', 'Tony Saade', 'Abdallah Alghifari', 2, 14], [6, 'Patrick Saba', 'Aneesh Bagga', 'Farid Khalife', 'Graham Hodgson', 9, 7],
    [7, 'Aneesh Bagga', 'Mohamad Nsouli', 'Quentin Dutartre', 'Patrick Saba', 5, 11], [7, 'Farid Khalife', 'Tony Saade', 'Graham Hodgson', 'Abdallah Alghifari', 9, 7]
  ];
  const ms = E.sortedMatches(s, 'men31').filter((m) => m.stage === 'GROUP');
  assert.strictEqual(ms.length, real.length, 'an 8-player Americano group has 14 matches');
  // put the real pairings on the generated fixtures, then record the real scores through the engine
  ms.forEach((m, i) => { const r = real[i]; m.round = r[0]; m.homePlayerIds = [pid(r[1]), pid(r[2])]; m.awayPlayerIds = [pid(r[3]), pid(r[4])]; });
  ms.forEach((m, i) => must(E.recordResult(s, m.id, real[i][5], real[i][6], false), 'real result ' + i));
  return summarise(s, 'men31');
});

// ------------------------------------------------------------------ 3. 16 teams, 4 groups of 4, Main + Plate, played to a champion
snapshot('group-stage-16-teams', () => {
  const s = E.emptyState(); courts(s, 6);
  const ids = addPlayers(s, E.TEST_PLAYER_NAMES.slice(0, 32));
  tour(s, 'gs16', { name: 'Men Group Stage 16' });
  const pairs = []; for (let i = 0; i < 16; i++) pairs.push([ids[2 * i], ids[2 * i + 1]]);
  E.normalise(s);
  groupStage(s, 'gs16', pairs, 4, (i) => [0, 1, 2, 3, 3, 2, 1, 0][i % 8]);   // snake seeding
  const beforeDraw = summarise(s, 'gs16');
  must(E.generateDraw(s, 'gs16', { kind: 'BOTH' }, false), 'generateDraw');
  must(E.confirmBracket(s, 'gs16', 'BOTH'), 'confirmBracket');
  const drawn = summarise(s, 'gs16').draws;
  playKnockout(s, 'gs16');
  return { beforeDraw, drawnBrackets: drawn, final: summarise(s, 'gs16') };
});

// ------------------------------------------------------------------ 4. 12 teams, 3 groups, POINTS_MARGIN_AVG ranking, a fixed rank (like 36_fixed_ranks), Main draw only
snapshot('group-stage-12-teams-override', () => {
  const s = E.emptyState(); courts(s, 4);
  const ids = addPlayers(s, E.TEST_PLAYER_NAMES.slice(0, 24));
  tour(s, 'gs12', { name: 'Mixed Group Stage 12', category: 'MIX', rankingType: 'POINTS_MARGIN_AVG', drawOption: 'MAIN' });
  const pairs = []; for (let i = 0; i < 12; i++) pairs.push([ids[2 * i], ids[2 * i + 1]]);
  E.normalise(s);
  groupStage(s, 'gs12', pairs, 3, (i) => i % 3);
  const calculated = summarise(s, 'gs12');
  const ranking = E.overallRanking(s, 'gs12');
  must(E.setRankOverride(s, { tid: 'gs12', overrides: { [ranking[ranking.length - 1].teamId]: 4, [ranking[0].teamId]: 9 } }), 'setRankOverride');
  const overridden = summarise(s, 'gs12');
  must(E.generateDraw(s, 'gs12', { kind: 'MAIN' }, false), 'generateDraw');
  must(E.confirmBracket(s, 'gs12', 'MAIN'), 'confirmBracket');
  playKnockout(s, 'gs12');
  return { calculated, withFixedRanks: overridden.overallRanking, final: summarise(s, 'gs12') };
});

// ------------------------------------------------------------------ 5. same engine, other ranking types: one group table per type
snapshot('ranking-types', () => {
  const out = {};
  ['STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3', 'POINTS_MARGIN_AVG'].forEach((type) => {
    deterministic();
    const s = E.emptyState(); courts(s, 3);
    const ids = addPlayers(s, E.TEST_PLAYER_NAMES.slice(0, 12));
    tour(s, 'rt', { name: 'Ranking ' + type, rankingType: type, drawOption: 'MAIN' });
    const pairs = []; for (let i = 0; i < 6; i++) pairs.push([ids[2 * i], ids[2 * i + 1]]);
    E.normalise(s);
    groupStage(s, 'rt', pairs, 1, () => 0);
    const sum = summarise(s, 'rt');
    out[type] = { table: sum.groups[0].table, overall: sum.overallRanking };
  });
  return out;
});

if (failed) { console.error(failed + ' snapshot(s) changed, ' + n + ' unchanged. If the change is an approved rule change, run: UPDATE_SNAPSHOTS=1 node tests/snapshot.test.js'); process.exit(1); }
console.log('snapshot tests: ' + n + ' passed');
