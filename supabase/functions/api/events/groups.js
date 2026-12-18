// events/groups.js - the rules of an event since 26ca-1 (Events independent of Tournaments, ranking by group). Pure functions,
// used by events/service.js and by the Node tests. Nothing here reads or writes a tournament.
//
//   standings(groups, matches)        the ranking table: ONE ROW PER GROUP. Win 3, tie 1, loss 0 for the group; games of every pair
//                                     that represented the group add up under the group. Order: points, games won, game difference;
//                                     groups still level are flagged (tieFlag) until the organizer sets their order (tie_order).
//                                     Kept identical to evg_recalc in supabase/53_event_groups.sql (a test compares them).
//   roundRobin(ids, legs)             which group meets which, round by round (circle method)
//   generate(input)                   rounds, fixtures and matches with courts and times, and optional default pairs
//   clashes(matches, minutes)         a court or a player in two matches at the same time
//   finalists(table, matches)         the two groups that play the final, or why not yet
//   pairProblem(match, side, ids, membersOf)  why a pair cannot play for that side ('' = it can)
// There is no individual ranking: no function here returns a player's position, points or record.

export const POINTS = Object.freeze({ WIN: 3, TIE: 1, LOSS: 0 });
export const MATCH_STATUS = ['SCHEDULED', 'LIVE', 'PLAYED', 'CONFIRMED', 'CANCELLED'];
export const DONE = ['PLAYED', 'CONFIRMED'];

const cmpText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const level = (a, b) => a.points === b.points && a.gamesWon === b.gamesWon && a.diff === b.diff;
const levelSets = (a, b) => a.points === b.points && a.won === b.won && a.setDiff === b.setDiff && a.diff === b.diff && a.gamesLost === b.gamesLost;

// 26cw: squad points per set won. events.settings.scoring = { mode: 'SETS', perRound: { 'round 1': 1, 'round 2': 2, '': 3 } }.
// A match's round is its knockout round ("Round 2") or its round's name ("Round 1"); '' = a match with no round. A round
// not in the list counts 1 point per set. Group and knockout matches count (the Championship Final does not). Order: points,
// matches won, set difference, game difference, fewest games conceded, then the organizer's order. Mirrored in SQL evg_recalc.
export const roundKey = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
export function scoringOf(e) {
  const sc = (e && e.settings && e.settings.scoring) || {};
  if (sc.mode !== 'SETS') return { mode: 'MATCHES', perRound: {} };
  const perRound = {};
  for (const [k, v] of Object.entries(sc.perRound || {})) { const n = Number(v); if (Number.isInteger(n) && n >= 0 && n <= 9) perRound[roundKey(k)] = n; }
  return { mode: 'SETS', perRound };
}
/** The round label of a match (as written), from its knockout round or its round. */
export function roundLabelOf(m, rounds) {
  if (m.ko_round) return String(m.ko_round);
  const r = (rounds || []).find((x) => x.id === m.round_id);
  return r ? (r.name || 'Round ' + r.number) : '';
}
export function setWeight(m, scoring, rounds) {
  const k = roundKey(roundLabelOf(m, rounds));
  return Object.prototype.hasOwnProperty.call(scoring.perRound, k) ? scoring.perRound[k] : 1;
}

/** groups: [{ id, name, sort, tie_order }], matches: [{ stage, status, group_a_id, group_b_id, score_a, score_b }]; opts = { scoring, rounds } (26cw) */
export function standings(groups, matches, opts) {
  const scoring = (opts && opts.scoring) || { mode: 'MATCHES', perRound: {} }, sets = scoring.mode === 'SETS';
  const rows = (groups || []).map((g) => ({ groupId: g.id, name: g.name, sort: g.sort || 0, tieOrder: g.tie_order == null ? null : Number(g.tie_order),
    played: 0, won: 0, tied: 0, lost: 0, points: 0, gamesWon: 0, gamesLost: 0, diff: 0, setsWon: 0, setsLost: 0, setDiff: 0, rank: 0, tieFlag: false }));
  const by = new Map(rows.map((r) => [r.groupId, r]));
  for (const m of matches || []) {
    if (m.stage === 'FINAL' || m.status !== 'CONFIRMED' || m.score_a == null || m.score_b == null) continue;
    if (!sets && m.stage !== 'GROUP') continue;
    const w = sets ? setWeight(m, scoring, opts && opts.rounds) : 0;
    for (const [gid, gf, ga, sf, sa] of [[m.group_a_id, m.score_a, m.score_b, m.sets_a, m.sets_b], [m.group_b_id, m.score_b, m.score_a, m.sets_b, m.sets_a]]) {
      const r = by.get(gid);
      if (!r) continue;
      r.played++; r.gamesWon += gf; r.gamesLost += ga;
      if (sets) {
        const f = sf == null ? 0 : sf, a = sa == null ? 0 : sa, res = f !== a ? f - a : gf - ga;
        r.setsWon += f; r.setsLost += a; r.points += f * w;
        if (res > 0) r.won++; else if (res === 0) r.tied++; else r.lost++;
      } else if (gf > ga) r.won++; else if (gf === ga) r.tied++; else r.lost++;
    }
  }
  for (const r of rows) { if (!sets) r.points = r.won * POINTS.WIN + r.tied * POINTS.TIE + r.lost * POINTS.LOSS; r.diff = r.gamesWon - r.gamesLost; r.setDiff = r.setsWon - r.setsLost; }
  const byOrg = (a, b) => (a.tieOrder == null) - (b.tieOrder == null) || (a.tieOrder || 0) - (b.tieOrder || 0) || a.sort - b.sort || cmpText(a.name, b.name) || cmpText(a.groupId, b.groupId);
  rows.sort(sets ? (a, b) => b.points - a.points || b.won - a.won || b.setDiff - a.setDiff || b.diff - a.diff || a.gamesLost - b.gamesLost || byOrg(a, b)
    : (a, b) => b.points - a.points || b.gamesWon - a.gamesWon || b.diff - a.diff || byOrg(a, b));
  const same = sets ? levelSets : level;
  rows.forEach((r, i) => {
    r.rank = i + 1;
    r.tieFlag = r.played > 0 && rows.some((o) => o !== r && same(o, r) && (r.tieOrder == null || o.tieOrder == null || r.tieOrder === o.tieOrder));
  });
  return rows;
}
/** 26cw: two rows are level for the organizer's order (the same test as the tie flag). */
export function isLevel(a, b, scoring) { return (scoring && scoring.mode === 'SETS' ? levelSets : level)(a, b); }

/** Round robin by the circle method. legs = 2 plays every meeting twice (sides swapped). Returns [[ [a, b], ... ], ...] */
export function roundRobin(ids, legs) {
  const list = (ids || []).slice();
  if (list.length < 2) return [];
  if (list.length % 2) list.push(null);
  const n = list.length, rounds = [];
  let ring = list.slice(1);
  for (let r = 0; r < n - 1; r++) {
    const all = [list[0]].concat(ring), pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = all[i], b = all[n - 1 - i];
      if (a != null && b != null) pairs.push(r % 2 && i === 0 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    ring = [ring[ring.length - 1]].concat(ring.slice(0, -1));
  }
  if (legs === 2) return rounds.concat(rounds.map((pairs) => pairs.map(([a, b]) => [b, a])));
  return rounds;
}

export const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
export const toTime = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');

/**
 * The schedule. input = { groups: [{ id, members: [playerId] }], perFixture, legs, courts: [courtId], date, start, minutes, gap,
 *   autoPairs, newId(prefix) }. Every pair of groups meets once (twice with legs 2) in a fixture of perFixture matches. Matches are
 * laid out round by round on the courts; a slot never holds a player twice. Returns { rounds, fixtures, matches, warnings }.
 * With autoPairs, match k of a fixture gets the group's k-th pair (members 1 & 2, 3 & 4, ...), which the organizer can change.
 */
export function generate(input) {
  const groups = (input.groups || []).filter((g) => g && g.id);
  const per = Math.max(1, Math.min(12, Number(input.perFixture) || 1));
  const legs = Number(input.legs) === 2 ? 2 : 1;
  const courts = (input.courts || []).filter(Boolean);
  const minutes = Math.max(5, Math.min(240, Number(input.minutes) || 30));
  const gap = Math.max(0, Math.min(120, Number(input.gap) || 0));
  const start = toMin(input.start);
  const newId = input.newId;
  const warnings = [];
  if (groups.length < 2) return { rounds: [], fixtures: [], matches: [], warnings: ['An event needs at least two groups to play.'] };
  const pairsOf = new Map(groups.map((g) => {
    const m = (g.members || []).slice(), out = [];
    for (let i = 0; i + 1 < m.length; i += 2) out.push([m[i], m[i + 1]]);
    return [g.id, out];
  }));
  if (input.autoPairs) for (const g of groups) if (pairsOf.get(g.id).length < per) warnings.push('A group has ' + pairsOf.get(g.id).length + ' full pair(s) for ' + per + ' matches per fixture: some matches have no pair yet.');
  const rounds = [], fixtures = [], matches = [];
  let slot = 0, no = 0;
  roundRobin(groups.map((g) => g.id), legs).forEach((pairs, ri) => {
    const round = { id: newId('er'), number: ri + 1, name: 'Round ' + (ri + 1), round_date: input.date || '', stage: 'GROUP' };
    rounds.push(round);
    const queue = [];
    for (const [a, b] of pairs) {
      const fx = { id: newId('ef'), round_id: round.id, group_a_id: a, group_b_id: b };
      fixtures.push(fx);
      for (let k = 0; k < per; k++) {
        const pa = input.autoPairs ? pairsOf.get(a)[k] || null : null, pb = input.autoPairs ? pairsOf.get(b)[k] || null : null;
        queue.push({ fx, a, b, players: [].concat(pa ? pa.map((id, i) => ({ side: 'A', slot: i + 1, player_id: id, group_id: a })) : [], pb ? pb.map((id, i) => ({ side: 'B', slot: i + 1, player_id: id, group_id: b })) : []) });
      }
    }
    // lay the round out: fill each slot with as many matches as there are courts, never a player twice in a slot
    const cap = courts.length || queue.length || 1;
    let open = queue.slice(), first = true;
    while (open.length) {
      if (!first) slot++;
      first = false;
      const used = new Set(), here = [];
      open = open.filter((q) => {
        if (here.length >= cap) return true;
        const ids = q.players.map((p) => p.player_id);
        if (ids.some((id) => used.has(id))) return true;
        ids.forEach((id) => used.add(id)); here.push(q);
        return false;
      });
      here.forEach((q, i) => {
        no++;
        const t = start == null ? null : start + slot * (minutes + gap);
        if (t != null && t + minutes > 24 * 60) warnings.push('Match ' + no + ' would end after midnight. Add courts or start earlier.');
        matches.push({ id: newId('em'), round_id: round.id, fixture_id: q.fx.id, stage: 'GROUP', match_no: no, court_id: courts.length ? courts[i % courts.length] : '',
          match_date: input.date || '', start_time: t == null ? '' : toTime(t % (24 * 60)), end_time: t == null ? '' : toTime((t + minutes) % (24 * 60)),
          group_a_id: q.a, group_b_id: q.b, status: 'SCHEDULED', players: q.players });
      });
    }
    slot++;
  });
  if (!courts.length) warnings.push('No courts are set for this event, so matches have no court yet.');
  if (start == null) warnings.push('No start time is set, so matches have no time yet.');
  return { rounds, fixtures, matches, warnings: [...new Set(warnings)] };
}

/** Two matches overlap: same date, and their times overlap (a match with no end lasts `minutes`). */
function span(m, minutes) {
  const s = toMin(m.start_time); if (s == null || !m.match_date) return null;
  const e = toMin(m.end_time); return [s, e != null && e > s ? e : s + (minutes || 30)];
}
/** A court or a player booked twice at the same time. matches carry players: [{ player_id }]. */
export function clashes(matches, minutes) {
  const live = (matches || []).filter((m) => m.status !== 'CANCELLED');
  const out = [];
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    if (a.match_date !== b.match_date) continue;
    const x = span(a, minutes), y = span(b, minutes);
    if (!x || !y || !(x[0] < y[1] && y[0] < x[1])) continue;
    if (a.court_id && a.court_id === b.court_id) out.push({ kind: 'COURT', a: a.id, b: b.id, courtId: a.court_id });
    const pa = new Set((a.players || []).map((p) => p.player_id));
    for (const p of b.players || []) if (pa.has(p.player_id)) out.push({ kind: 'PLAYER', a: a.id, b: b.id, playerId: p.player_id });
  }
  return out;
}

/** Why `ids` cannot be the pair of `side` in match m ('' = fine). membersOf(groupId) = [playerId]. */
export function pairProblem(m, side, ids, membersOf) {
  const list = (ids || []).filter(Boolean);
  if (list.length !== 2) return 'A pair has two players.';
  if (list[0] === list[1]) return 'The two players of a pair must be different.';
  const gid = side === 'A' ? m.group_a_id : m.group_b_id;
  const mem = new Set(membersOf(gid));
  if (!list.every((id) => mem.has(id))) return 'Both players must be members of the group they play for.';
  return '';
}

/** The final: 1st against 2nd, once every group match has a confirmed result (or is cancelled) and 2nd and 3rd are not level. */
export function finalists(table, matches, scoring) {
  const lv = (x, y) => isLevel(x, y, scoring);
  const open = (matches || []).filter((m) => m.stage !== 'FINAL' && m.status !== 'CONFIRMED' && m.status !== 'CANCELLED');
  if ((table || []).length < 2) return { error: 'A final needs at least two groups.' };
  if (!(matches || []).some((m) => m.stage !== 'FINAL' && m.status === 'CONFIRMED')) return { error: 'No group match has a confirmed result yet.' };
  if (open.length) return { error: open.length + ' group match' + (open.length === 1 ? ' has' : 'es have') + ' no confirmed result yet.' };
  const [a, b, c] = table;
  if (a.tieFlag && lv(a, b) && c && lv(b, c)) return { error: 'The top groups are level on everything. Set their order first.' };
  if (c && b.tieFlag && lv(b, c)) return { error: b.name + ' and ' + c.name + ' are level on everything. Set their order first.' };
  return { a: a.groupId, b: b.groupId };
}

/**
 * 26cb: rounds players may see when the event hides rounds until they finish (events.settings.hideRounds). A round of the group
 * stage is finished when it has a match and every match of it that is not cancelled is CONFIRMED. Matches without a round count
 * as one round of their own (key ''). The final is never hidden. matches: [{ stage, status, round_id }]. Returns a Set of keys.
 */
export function finishedRounds(matches) {
  const by = new Map();
  for (const m of matches || []) {
    if (m.stage === 'FINAL') continue;
    const k = m.round_id || '';
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(m);
  }
  const out = new Set();
  for (const [k, list] of by) {
    const live = list.filter((m) => m.status !== 'CANCELLED');
    if (live.length && live.every((m) => m.status === 'CONFIRMED')) out.add(k);
  }
  return out;
}
/** 26cb: does a player see this match? (the final always; a group match once its round is finished) */
export function shownToPlayers(m, finished) { return m.stage === 'FINAL' || finished.has(m.round_id || ''); }
/** 26cb: the event hides rounds from players until they finish. */
export const hidesRounds = (e) => !!(e && e.settings && e.settings.hideRounds === true);
