// events/knockout.js - knockout matches for an event (26ct-1). Pure functions, used by structure.js (import), play.js (results)
// and the Node tests. Nothing here reads or writes the database.
//
//   parseSets(text)                    "5-3 4-5 10-8" -> { sets: [[5,3],[4,5],[10,8]], setsA, setsB, gamesA, gamesB } or { error }
//                                      A third (or later) set that reaches 10 is a match tie-break: it counts as a set and as ONE game.
//   parseSlot(text, flights, groups)   a knockout side as the document writes it:
//                                        "Men's C Grinch 1"  -> { kind: 'F', flight, groupKey, rank }   a place of that group (squad) in the flight
//                                        "Group A 1", "Group B 2nd", "Winner Group A", "Runner-up Group B"
//                                                            -> { kind: 'F', flight, groupKey: '', rank }  a place among all pairs of the flight
//                                        "Winner Match 25"   -> { kind: 'W', matchNo }   "Loser Match 29" -> { kind: 'L', matchNo }
//                                      A flight is the label of the group-stage matches (event_matches.flight): a flight, pool or group.
//   slotCode / slotOf / slotLabel      the slot as stored in event_matches.slot_a / slot_b ('F|<flight>|<groupId or empty>|<rank>', 'W|n', 'L|n')
//   flightTables(groups, matches)      inside each flight, the pairs of each group (squad) ranked, and all its pairs together ('all'):
//                                      set points (1 per set won), then matches won, set difference, game difference, fewest games
//                                      conceded. Only CONFIRMED results.
//   fillPlan(groups, matches)          for every knockout match not yet played: the pair (and its group) each side should have now
//   fillOps(groups, matches, now)      the events_write operations that bring the knockout matches to that plan
// A flight is "done" when every one of its group-stage matches is confirmed (or cancelled). Its positions fill then, never before.
// A knockout side that waits for a winner gets the winning pair once that match is confirmed. Pairs of the same group may meet.

import { norm } from './importer.js';

const key = (s) => norm(s).trim();
export const KO_STAGE = 'KNOCKOUT';
const DONE = ['PLAYED', 'CONFIRMED'];

/** Set scores as typed by the organizer. */
export function parseSets(text) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return { error: 'Enter the set scores, for example 5-3 4-5 10-8.' };
  const parts = raw.split(/[\s,;/]+/).filter(Boolean);
  if (parts.length > 5) return { error: 'At most 5 sets.' };
  const sets = [];
  for (const p of parts) {
    const m = /^(\d{1,2})[-–:](\d{1,2})$/.exec(p);
    if (!m) return { error: '"' + p + '" is not a set score. Write each set as games-games, for example 5-3.' };
    const a = Number(m[1]), b = Number(m[2]);
    if (a === b) return { error: 'A set cannot end level (' + p + ').' };
    sets.push([a, b]);
  }
  let setsA = 0, setsB = 0, gamesA = 0, gamesB = 0;
  sets.forEach(([a, b], i) => {
    if (a > b) setsA++; else setsB++;
    const tieBreak = i >= 2 && Math.max(a, b) >= 10;      // match tie-break: one game to its winner
    if (tieBreak) { if (a > b) gamesA++; else gamesB++; } else { gamesA += a; gamesB += b; }
  });
  if (gamesA > 99 || gamesB > 99) return { error: 'Too many games.' };
  return { sets, setsA, setsB, gamesA, gamesB, text: sets.map((s) => s.join('-')).join(' ') };
}

/**
 * A knockout side as the document writes it. flights: the flight names of the group matches ("Men's A"); groups: [{ key, name }]
 * (a group "Team Grinch" is also found as "Grinch"). Returns { kind: 'F', flight, groupKey, rank } | { kind: 'W', matchNo } | null.
 */
export function parseSlot(text, flights, groups) {
  const t = key(text);
  if (!t) return null;
  let m = /^(winner|won|w|loser|lost|l)\s+(of\s+)?(the\s+)?(match\s+|game\s+|m\s*)?(no\s+)?(\d{1,3})$/.exec(t);
  if (m) return { kind: /^l/.test(m[1]) ? 'L' : 'W', matchNo: Number(m[6]) };
  const flightIn = (h) => (flights || []).filter(Boolean).map((f) => ({ f, k: key(f) })).filter((x) => x.k && (h === x.k || h.startsWith(x.k + ' '))).sort((a, b) => b.k.length - a.k.length)[0];
  m = /^(winner|winners|runner up|runners up|second|third|fourth)\s+(of\s+)?(.+)$/.exec(t);      // "Winner Group A", "Runner-up Group B"
  if (m) { const fl = flightIn(m[3]); if (fl && m[3] === fl.k) return { kind: 'F', flight: fl.f, groupKey: '', rank: { winner: 1, winners: 1, 'runner up': 2, 'runners up': 2, second: 2, third: 3, fourth: 4 }[m[1]] }; }
  m = /^(.*\S)\s+(\d{1,2})(st|nd|rd|th)?$/.exec(t) || /^(.*\S)\s+(first|second|third|fourth)$/.exec(t);
  if (!m) return null;
  const rank = /^\d/.test(m[2]) ? Number(m[2]) : { first: 1, second: 2, third: 3, fourth: 4 }[m[2]];
  if (!(rank >= 1)) return null;
  const head = m[1];
  const fl = flightIn(head);
  if (!fl) return null;
  const rest = head.slice(fl.k.length).trim().replace(/^(of|from)\s+/, '');
  if (!rest) return { kind: 'F', flight: fl.f, groupKey: '', rank };
  const short = (n) => key(n).replace(/^(team|squad|the)\s+/, '');
  const g = (groups || []).find((x) => key(x.name) === rest || short(x.name) === rest.replace(/^(team|squad|the)\s+/, ''));
  if (!g) return null;
  return { kind: 'F', flight: fl.f, groupKey: g.key, rank };
}

export const slotCode = (s, groupIdOf) => (!s ? '' : s.kind !== 'F' ? s.kind + '|' + s.matchNo : 'F|' + s.flight + '|' + (s.groupKey ? (groupIdOf ? groupIdOf(s.groupKey) : s.groupKey) : '') + '|' + s.rank);
export function slotOf(code) {
  const p = String(code || '').split('|');
  if ((p[0] === 'W' || p[0] === 'L') && p.length === 2) return { kind: p[0], matchNo: Number(p[1]) };
  if (p[0] === 'F' && p.length === 4) return { kind: 'F', flight: p[1], groupId: p[2], rank: Number(p[3]) };
  return null;
}
const ORD = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
/** "Men's C · Team Grinch 1", "Group A · 1st", "Winner of match 25", "Loser of match 29" */
export function slotLabel(code, groupName) {
  const s = slotOf(code);
  if (!s) return '';
  if (s.kind === 'W') return 'Winner of match ' + s.matchNo;
  if (s.kind === 'L') return 'Loser of match ' + s.matchNo;
  if (!s.groupId) return s.flight + ' · ' + ORD(s.rank);
  return s.flight + ' · ' + ((groupName && groupName(s.groupId)) || 'Group') + ' ' + s.rank;
}

const pairKey = (ids) => ids.slice().sort().join('+');
const sideIds = (m, side) => (m.players || []).filter((p) => p.side === side).sort((a, b) => a.slot - b.slot).map((p) => p.player_id);
const cmpText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * groups: [{ id, name }], matches: event_matches rows with players and flight. Returns
 * [{ flight, done, matches, confirmed, groups: [{ groupId, name, pairs: [{ rank, key, playerIds, played, won, lost, points, setsWon, setsLost,
 *   setDiff, gamesWon, gamesLost, gameDiff, level }] }] }] in the order the flights first appear.
 */
export function flightTables(groups, matches) {
  const flights = [], byName = new Map();
  const gm = (matches || []).filter((m) => m.stage === 'GROUP' && m.flight);
  for (const m of gm) {
    if (!byName.has(m.flight)) { const f = { flight: m.flight, matches: 0, confirmed: 0, open: 0, pairs: new Map() }; byName.set(m.flight, f); flights.push(f); }
    const f = byName.get(m.flight);
    if (m.status === 'CANCELLED') continue;
    f.matches++;
    if (m.status === 'CONFIRMED') f.confirmed++; else f.open++;
    for (const [side, gid] of [['A', m.group_a_id], ['B', m.group_b_id]]) {
      const ids = sideIds(m, side);
      if (ids.length !== 2) continue;
      const k = gid + ':' + pairKey(ids);
      if (!f.pairs.has(k)) f.pairs.set(k, { key: pairKey(ids), groupId: gid, playerIds: ids, played: 0, won: 0, lost: 0, setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, first: f.pairs.size });
      if (m.status !== 'CONFIRMED' || m.score_a == null) continue;
      const r = f.pairs.get(k), mine = side === 'A';
      const sw = mine ? m.sets_a : m.sets_b, sl = mine ? m.sets_b : m.sets_a, gw = mine ? m.score_a : m.score_b, gl = mine ? m.score_b : m.score_a;
      r.played++; r.gamesWon += gw; r.gamesLost += gl;
      if (sw != null && sl != null) { r.setsWon += sw; r.setsLost += sl; }
      const win = sw != null && sl != null && sw !== sl ? sw > sl : gw > gl;
      if (win) r.won++; else if (sw != null ? sw !== sl : gw !== gl) r.lost++;
    }
  }
  const gname = new Map((groups || []).map((g) => [g.id, g.name]));
  const same = (a, b) => a.points === b.points && a.won === b.won && a.setDiff === b.setDiff && a.gameDiff === b.gameDiff && a.gamesLost === b.gamesLost;
  return flights.map((f) => {
    const per = new Map();
    for (const p of f.pairs.values()) {
      Object.assign(p, { points: p.setsWon, setDiff: p.setsWon - p.setsLost, gameDiff: p.gamesWon - p.gamesLost });
      if (!per.has(p.groupId)) per.set(p.groupId, []);
      per.get(p.groupId).push(p);
    }
    const order2 = (a, b) => b.points - a.points || b.won - a.won || b.setDiff - a.setDiff || b.gameDiff - a.gameDiff || a.gamesLost - b.gamesLost || a.first - b.first;
    const all = [...f.pairs.values()].sort(order2).map((p, i, list) => ({ rank: i + 1, groupId: p.groupId, key: p.key, playerIds: p.playerIds, played: p.played, won: p.won, lost: p.lost, points: p.points,
      setsWon: p.setsWon, setsLost: p.setsLost, setDiff: p.setDiff, gamesWon: p.gamesWon, gamesLost: p.gamesLost, gameDiff: p.gameDiff, level: p.played > 0 && list.some((o) => o !== p && same(o, p)) }));
    const out = [...per.entries()].map(([gid, list]) => {
      list.sort(order2);
      list.forEach((p, i) => { p.rank = i + 1; p.level = p.played > 0 && list.some((o) => o !== p && same(o, p)); });
      return { groupId: gid, name: gname.get(gid) || '', pairs: list };
    });
    for (const list of per.values()) list.forEach((p) => delete p.first);
    const order = new Map((groups || []).map((g, i) => [g.id, i]));
    out.sort((a, b) => (order.get(a.groupId) ?? 99) - (order.get(b.groupId) ?? 99) || cmpText(a.name, b.name));
    return { flight: f.flight, matches: f.matches, confirmed: f.confirmed, done: f.matches > 0 && f.open === 0, groups: out, all };
  });
}

/** The winner of a played knockout (or group) match: { side, groupId, playerIds } or null. Sets decide when they are recorded. */
export function winnerOf(m, loser) {
  if (!m || m.status !== 'CONFIRMED' || m.score_a == null) return null;
  const a = m.sets_a != null && m.sets_b != null && m.sets_a !== m.sets_b ? m.sets_a > m.sets_b : m.score_a !== m.score_b ? m.score_a > m.score_b : null;
  if (a == null) return null;
  const side = a === !loser ? 'A' : 'B';
  const ids = sideIds(m, side);
  return ids.length === 2 ? { side, groupId: side === 'A' ? m.group_a_id : m.group_b_id, playerIds: ids } : null;
}

/**
 * For each knockout match that has not been played: { id, A: { groupId, playerIds } | null, B: ... , why: { A, B } } where
 * null means "not known yet" (the flight is not done, or the match it waits for has no confirmed result). groupId of a flight
 * slot is known before its pair is.
 */
export function fillPlan(groups, matches) {
  const tables = flightTables(groups, matches);
  const byNo = new Map((matches || []).map((m) => [Number(m.match_no), m]));
  const out = [];
  for (const m of matches || []) {
    if (m.stage !== KO_STAGE || DONE.includes(m.status) || m.status === 'CANCELLED') continue;
    const r = { id: m.id, match: m, A: null, B: null, groupA: null, groupB: null, why: {} };
    for (const side of ['A', 'B']) {
      const s = slotOf(side === 'A' ? m.slot_a : m.slot_b);
      if (!s) { r.why[side] = 'set by hand'; r['group' + side] = side === 'A' ? m.group_a_id : m.group_b_id; continue; }
      if (s.kind === 'F') {
        r['group' + side] = s.groupId || null;
        const t = tables.find((x) => x.flight === s.flight);
        if (!t) { r.why[side] = 'flight ' + s.flight + ' has no matches'; continue; }
        if (!t.done) { r.why[side] = s.flight + ' is not finished'; continue; }
        const g = s.groupId ? t.groups.find((x) => x.groupId === s.groupId) : { pairs: t.all }, p = g && g.pairs.find((x) => x.rank === s.rank);
        if (!p) { r.why[side] = 'no pair at position ' + s.rank; continue; }
        r['group' + side] = p.groupId;
        r[side] = { groupId: p.groupId, playerIds: p.playerIds.slice() };
      } else {
        const src = byNo.get(s.matchNo), w = winnerOf(src, s.kind === 'L');
        if (!w) { r.why[side] = 'match ' + s.matchNo + ' has no confirmed result'; r['group' + side] = null; continue; }
        r['group' + side] = w.groupId;
        r[side] = { groupId: w.groupId, playerIds: w.playerIds.slice() };
      }
    }
    out.push(r);
  }
  return out;
}

/**
 * The operations that bring every unplayed knockout match to fillPlan: its groups (a side with no known group keeps null) and pairs.
 * A side set by hand (no slot) is left alone. A match that is LIVE is left alone. Returns { ops, changed: [{ matchNo, side, from, to }] }.
 */
export function fillOps(groups, matches, nowIso) {
  const ops = [], changed = [];
  for (const r of fillPlan(groups, matches)) {
    const m = r.match;
    if (m.status === 'LIVE') continue;
    const want = { A: r.A ? r.A.playerIds : [], B: r.B ? r.B.playerIds : [] };
    const have = { A: sideIds(m, 'A'), B: sideIds(m, 'B') };
    const handA = !slotOf(m.slot_a), handB = !slotOf(m.slot_b);
    const ga = handA ? m.group_a_id : r.groupA, gb = handB ? m.group_b_id : r.groupB;
    const sameA = handA || (pairKey(want.A) === pairKey(have.A) && (ga || null) === (m.group_a_id || null));
    const sameB = handB || (pairKey(want.B) === pairKey(have.B) && (gb || null) === (m.group_b_id || null));
    if (sameA && sameB) continue;
    for (const side of ['A', 'B']) {
      if (side === 'A' ? sameA : sameB) continue;
      (m.players || []).filter((p) => p.side === side).forEach((p) => ops.push({ op: 'delete', table: 'event_match_players', key: { match_id: m.id, side, slot: p.slot } }));
      changed.push({ matchNo: m.match_no, side, from: have[side], to: want[side] });
    }
    ops.push({ op: 'update', table: 'event_matches', key: { id: m.id }, row: { group_a_id: ga || null, group_b_id: gb || null, version: (m.version || 1) + 1, updated_at: nowIso } });
    for (const side of ['A', 'B']) {
      if (side === 'A' ? sameA : sameB) continue;
      const gid = side === 'A' ? ga : gb;
      if (want[side].length === 2 && gid) want[side].forEach((pid, i) => ops.push({ op: 'insert', table: 'event_match_players', row: { match_id: m.id, side, slot: i + 1, player_id: pid, group_id: gid } }));
    }
  }
  return { ops, changed };
}
