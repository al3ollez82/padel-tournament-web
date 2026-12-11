// events/matching.js - matching the names in an event document with existing player accounts (26bt-1, phase 4 of the AI Events plan).
// Pure functions, used by events/service.js and by the Node tests. Code does all of this; the AI never sees the player list.
//
// Every name the document uses (the player list, team members, squad members and captains, match sides) becomes one
// reference. Each reference gets one of the four statuses of the spec:
//   MATCHED     one account, found by its exact full name or username (preselected), or confirmed / picked by the admin
//   POSSIBLE    close hits only (accents, order, a small spelling difference, a first name alone) or several equal hits:
//               the admin confirms one, picks another account, or leaves the name unassigned
//   NOT_FOUND   no account; the original name is kept on the unresolved list and is never enrolled
//   DUPLICATE   the same account as an earlier reference (two spellings, or listed twice); it is enrolled once
// No account is ever created here.

import { norm } from './importer.js';

export const STATUSES = ['MATCHED', 'POSSIBLE', 'NOT_FOUND', 'DUPLICATE'];
export const STATUS_LABEL = { MATCHED: 'Matched', POSSIBLE: 'Possible Match', NOT_FOUND: 'Not Found', DUPLICATE: 'Duplicate Reference' };
const LEVEL_ORDER = ['EXACT', 'USERNAME', 'LOOSE', 'CLOSE', 'PARTIAL'];
export const LEVEL_LABEL = { EXACT: 'exact full name', USERNAME: 'username', LOOSE: 'same name, other order or accents', CLOSE: 'small spelling difference', PARTIAL: 'first or last name only' };
const MAX_CANDIDATES = 8;

/** Accounts that may be enrolled: approved, not blocked; test players only for a test event (and only they for one). */
export function eligible(accounts, isTest) {
  return (accounts || []).filter((p) => p && p.id && !p.blocked && (p.is_approved === true || p.approval_status === 'APPROVED') && !!p.is_test_player === !!isTest
    && ['player', 'organizer', 'admin'].includes(p.role || 'player'));
}
export const fullName = (p) => (String(p.firstName || '') + ' ' + String(p.lastName || '')).replace(/\s+/g, ' ').trim();
/** Case and spacing only (accents and spelling must match). */
const caseKey = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const loose = (s) => norm(s).trim();
const tokens = (s) => loose(s).split(' ').filter(Boolean);

/** Optimal string alignment distance (Damerau-Levenshtein with adjacent swaps), capped for speed. */
export function editDistance(a, b, cap = 3) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const d = [];
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > cap) return cap + 1;
  }
  return d[a.length][b.length];
}
const allowed = (len) => (len <= 4 ? 0 : len <= 9 ? 1 : 2);

/** How well a written name fits one account: the best level, or '' when it does not. */
export function matchLevel(written, p) {
  const full = fullName(p);
  if (!full && !p.username) return '';
  if (full && caseKey(written) === caseKey(full)) return 'EXACT';
  const w = String(written || '').trim().replace(/^@/, '').toLowerCase();
  if (p.username && w === String(p.username).toLowerCase()) return 'USERNAME';
  const wt = tokens(written), pt = tokens(full);
  if (!wt.length || !pt.length) return '';
  if (wt.slice().sort().join(' ') === pt.slice().sort().join(' ') || wt.join('') === pt.join('')) return 'LOOSE';
  if (wt.length >= 2 && pt.length >= 2) {
    const a = wt.join(' '), b = pt.join(' ');
    if (editDistance(a, b, 2) <= allowed(b.length)) return 'CLOSE';
    // same number of words, each word close (one typo per word at most), in either order
    if (wt.length === pt.length) {
      const fits = (xs, ys) => xs.every((x, i) => editDistance(x, ys[i], 1) <= (ys[i].length >= 4 ? 1 : 0));
      if (fits(wt, pt) || fits(wt.slice().reverse(), pt)) return 'CLOSE';
    }
    // first name and last initial ("Sara A.") or first initial and last name ("S. Ali")
    if (wt.length === 2 && pt.length >= 2) {
      const [f, l] = wt;
      if ((l.length === 1 && f === pt[0] && pt[pt.length - 1][0] === l) || (f.length === 1 && l === pt[pt.length - 1] && pt[0][0] === f)) return 'PARTIAL';
    }
    return '';
  }
  if (wt.length === 1) {      // one word: a first or last name
    const x = wt[0];
    if (x.length >= 3 && pt.includes(x)) return 'PARTIAL';
  }
  return '';
}

/** Every distinct name the draft uses, with where it is used. The player list comes first, in its order. */
export function collectRefs(draft) {
  const refs = [], byKey = new Map();
  const teamKeys = new Set((draft.teams || []).map((t) => loose(t.name)).filter(Boolean));
  const add = (name, where, extra) => {
    const key = loose(name);
    if (!key) return;
    let r = byKey.get(key);
    if (r && extra && extra.listed && r.listed) r = null;      // the same name twice in the player list: two references (the second becomes DUPLICATE)
    if (!r) {
      r = { id: 'r' + (refs.length + 1), name: String(name), spellings: [], where: [], listed: false, group: '', team: '', ranking: '', level: '' };
      refs.push(r);
      if (!byKey.has(key)) byKey.set(key, r);
    }
    if (!r.spellings.includes(String(name))) r.spellings.push(String(name));
    if (where && !r.where.includes(where)) r.where.push(where);
    if (extra) for (const k of ['group', 'team', 'ranking', 'level']) if (extra[k] && !r[k]) r[k] = extra[k];
    if (extra && extra.listed) r.listed = true;
  };
  (draft.players || []).forEach((p) => add(p.name, p.group ? 'Player list, ' + p.group : 'Player list', Object.assign({ listed: true }, p)));
  (draft.teams || []).forEach((t) => t.players.forEach((n) => add(n, t.name || 'Team', { team: t.name, group: t.group })));
  (draft.squads || []).forEach((q) => { if (q.captain) add(q.captain, q.name + ' (captain)'); q.players.forEach((n) => add(n, q.name)); });
  (draft.matches || []).forEach((m, i) => {
    const label = 'Match ' + (m.number || i + 1);
    for (const side of [m.side1, m.side2]) {
      if (side.length === 1 && teamKeys.has(loose(side[0]))) continue;      // a team name, not a player
      side.forEach((n) => add(n, label));
    }
  });
  return refs;
}

/** The automatic result for one written name: { state, playerId, how, candidates }. */
export function autoMatch(name, accounts) {
  const hits = [];
  for (const p of accounts) { const lv = matchLevel(name, p); if (lv) hits.push({ p, lv }); }
  if (!hits.length) return { state: 'NOT_FOUND', playerId: '', how: '', candidates: [] };
  const best = LEVEL_ORDER.find((lv) => hits.some((h) => h.lv === lv));
  const top = hits.filter((h) => h.lv === best);
  const cands = hits.sort((a, b) => LEVEL_ORDER.indexOf(a.lv) - LEVEL_ORDER.indexOf(b.lv) || fullName(a.p).localeCompare(fullName(b.p))).slice(0, MAX_CANDIDATES).map((h) => candidate(h.p, h.lv));
  if ((best === 'EXACT' || best === 'USERNAME') && top.length === 1) return { state: 'MATCHED', playerId: top[0].p.id, how: best, candidates: cands };
  return { state: 'POSSIBLE', playerId: '', how: best, candidates: cands };
}
export function candidate(p, lv) {
  return { id: p.id, name: fullName(p) || p.username, username: p.username || '', level: p.level || '', gender: p.gender || '', role: p.role || 'player', how: lv || '' };
}

/** Marks every later reference to an account that an earlier one already uses as DUPLICATE; the rest keep their state. */
export function finalize(people) {
  const first = new Map();
  for (const r of people) {
    r.status = r.state;
    r.duplicateOf = '';
    if (r.playerId && r.state === 'MATCHED') {
      if (first.has(r.playerId)) { r.status = 'DUPLICATE'; r.duplicateOf = first.get(r.playerId); }
      else first.set(r.playerId, r.id);
    }
  }
  return people;
}

/** Matches every reference of a draft. Keeps an admin's earlier decisions (by name) when they are still possible. */
export function matchDraft(draft, accounts, { isTest = false, previous = [] } = {}) {
  const pool = eligible(accounts, isTest), ids = new Set(pool.map((p) => p.id));
  const prev = new Map((previous || []).filter((r) => r.decided === 'ADMIN').map((r) => [r.id + '|' + loose(r.name), r]));
  const people = collectRefs(draft).map((r) => {
    const a = autoMatch(r.name, pool);
    const out = Object.assign(r, a, { decided: 'AUTO' });
    const p = prev.get(r.id + '|' + loose(r.name));
    if (p && (!p.playerId || ids.has(p.playerId))) Object.assign(out, { state: p.state, playerId: p.playerId, decided: 'ADMIN', kind: p.kind || '' });
    return out;
  });
  return finalize(people);
}

/**
 * An admin's decision on one reference. choice: { playerId } to use an account (it must be eligible), { unassign: true } to keep
 * the name unassigned, { reset: true } to go back to the automatic result. Returns { people } or { error }.
 */
export function resolve(people, refId, choice, accounts, isTest) {
  const pool = eligible(accounts, isTest);
  const r = people.find((x) => x.id === refId);
  if (!r) return { error: 'That name is not in this import.' };
  const c = choice || {};
  if (c.reset) Object.assign(r, autoMatch(r.name, pool), { decided: 'AUTO', kind: '' });
  else if (c.unassign) Object.assign(r, { state: 'NOT_FOUND', playerId: '', decided: 'ADMIN', kind: 'UNASSIGNED' });
  else {
    const p = pool.find((x) => x.id === String(c.playerId || ''));
    if (!p) return { error: 'Choose an approved, active ' + (isTest ? 'test ' : '') + 'player account.' };
    const offered = (r.candidates || []).some((x) => x.id === p.id);
    Object.assign(r, { state: 'MATCHED', playerId: p.id, decided: 'ADMIN', kind: offered ? 'CONFIRMED' : 'MANUAL' });
    if (!offered) r.candidates = [candidate(p, '')].concat(r.candidates || []).slice(0, MAX_CANDIDATES);
  }
  return { people: finalize(people) };
}

/** Counts per status, and whether every name has been dealt with (nothing left POSSIBLE). */
export function summary(people) {
  const c = { MATCHED: 0, POSSIBLE: 0, NOT_FOUND: 0, DUPLICATE: 0 };
  for (const r of people || []) c[r.status] = (c[r.status] || 0) + 1;
  return { counts: c, total: (people || []).length, needsYou: c.POSSIBLE, unresolved: c.POSSIBLE + c.NOT_FOUND, done: c.POSSIBLE === 0 };
}

/** Accounts for the "pick an account" search: by name or username, eligible only, a few fields only. */
export function search(accounts, q, isTest, limit = 15) {
  const key = loose(q);
  if (key.length < 2) return [];
  const words = key.split(' ');
  return eligible(accounts, isTest).filter((p) => { const hay = loose(fullName(p) + ' ' + (p.username || '')); return words.every((w) => hay.indexOf(w) >= 0); })
    .sort((a, b) => fullName(a).localeCompare(fullName(b))).slice(0, limit).map((p) => candidate(p, ''));
}
