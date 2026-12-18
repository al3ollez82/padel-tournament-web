// events/structure.js - the event's structure from an import (26bu-1, phase 5 of the AI Events plan).
// Pure functions, used by events/service.js and by the Node tests.
//
//   buildPlan(draft, courts, courtMap)   the document's groups, rankings, teams, squads, matches, times and courts, tied to the
//                                        matched accounts (draft.people) and the app's courts; with the problems it finds
//   toCommit(plan, ids)                  the same plan as operations of events_write (26ca): the event's own groups, members,
//                                        courts, rounds, fixtures, matches, pairs and players
//
// It only arranges what the document states. It never adds a group, team, match, time or court: a gap stays a gap and is
// reported. 26ca: an event never uses a tournament. Its groups are the document's squads or groups (a "team" of more than two
// is a group too); every match is between two groups, each side a pair from its group. When the document's groups are pools of
// pairs (both sides of a match in one group), each pair becomes its own group (kind PAIRS). Ranking is by group only.

import { norm } from './importer.js';
import * as K from './knockout.js';

const key = (s) => norm(s).trim();
export const KINDS = { GROUPS: 'Groups play each other (pairs represent their group)', PAIRS: 'Each pair is its own group', NONE: 'No matches (social event)' };

/** Links a court name from the document with one of the app's active courts: exact, same words, or the same court number. */
export function matchCourt(name, courts) {
  const list = (courts || []).filter((c) => c.isActive !== false), k = key(name);
  if (!k) return null;
  let hit = list.filter((c) => key(c.name) === k);
  if (hit.length === 1) return { court: hit[0], how: 'NAME' };
  const num = (s) => { const m = key(s).match(/\d+/g); return m && m.length === 1 ? m[0] : ''; };
  const n = num(name);
  if (n && ['', 'court', 'c', 'ct', 'crt', 'padel court'].includes(k.replace(/\d+/, '').replace(/\s+/g, ' ').trim())) {
    hit = list.filter((c) => num(c.name) === n);
    if (hit.length === 1) return { court: hit[0], how: 'NUMBER' };
  }
  return null;
}

/**
 * The plan. people = draft.people (phase 4); courtMap = { '<court name key>': courtId | '' } chosen by the admin.
 * Returns { kind, courts, groups, teams, matches, players, issues, counts } (tournament is always null, squads always empty).
 */
export function buildPlan(draft, courts, courtMap) {
  const d = draft || {}, ev = d.event || {}, people = Array.isArray(d.people) ? d.people : [];
  const issues = [];
  const issue = (level, item, message) => issues.push({ level, item, message });
  const refOf = new Map();
  for (const p of people) for (const sp of (p.spellings && p.spellings.length ? p.spellings : [p.name])) if (!refOf.has(key(sp))) refOf.set(key(sp), p);
  const personOf = (name) => refOf.get(key(name)) || null;
  // the account a reference stands for: a duplicate counts as the account it repeats
  const accountOf = (p) => (p && (p.status === 'MATCHED' || p.status === 'DUPLICATE') ? p.playerId : '');
  const refKey = (p) => (accountOf(p) ? 'a:' + accountOf(p) : p ? 'r:' + p.id : '');

  // ---- courts named in the document (and in matches)
  const courtNames = [];
  const addCourt = (n) => { if (n && !courtNames.some((x) => key(x) === key(n))) courtNames.push(n); };
  (d.courts || []).forEach((c) => addCourt(c.name));
  const live = (d.matches || []).map((m, i) => ({ m, i })).filter((x) => !x.m.removed);      // 26bv: a match the admin removed is left out
  live.forEach((x) => addCourt(x.m.court));
  (d.knockouts || []).forEach((m) => addCourt(m.court));      // 26ct
  const map = courtMap || {};
  const planCourts = courtNames.map((n) => {
    const k = key(n);
    if (Object.prototype.hasOwnProperty.call(map, k)) {
      const c = (courts || []).find((x) => x.id === map[k] && x.isActive !== false);
      return { name: n, key: k, courtId: c ? c.id : '', courtName: c ? c.name : '', how: c ? 'ADMIN' : map[k] === '' ? 'NONE' : 'GONE' };
    }
    const hit = matchCourt(n, courts);
    return { name: n, key: k, courtId: hit ? hit.court.id : '', courtName: hit ? hit.court.name : '', how: hit ? hit.how : '' };
  });
  for (const c of planCourts) {
    if (c.how === 'GONE') issue('error', c.name, 'The court picked for "' + c.name + '" is no longer active. Pick another.');
    else if (!c.courtId && c.how !== 'NONE') issue('error', c.name, '"' + c.name + '" is not one of the app\'s courts. Pick the court it means.');
  }
  const courtIdOf = (n) => { const c = planCourts.find((x) => x.key === key(n)); return c ? c.courtId : ''; };

  // ---- pairs the document names (teams), then the groups: squads, groups, and the groups players and teams are listed in
  const teams = [];
  const teamByKey = new Map(), teamByName = new Map();
  const addTeam = (name, names, group, source) => {
    const refs = names.map((n) => personOf(n));
    const k = refs.every(Boolean) && refs.length ? refs.map(refKey).sort().join('+') : '';
    if (k && teamByKey.has(k)) { const t = teamByKey.get(k); if (name && !t.name) t.name = name; if (group && !t.group) t.group = group; return t; }
    const t = { key: 'tm' + (teams.length + 1), name: name || '', group: group || '', names: names.slice(), refIds: refs.map((r) => (r ? r.id : '')), playerIds: refs.map(accountOf), source };
    teams.push(t); if (k) teamByKey.set(k, t); if (name) teamByName.set(key(name), t);
    return t;
  };
  (d.teams || []).filter((t) => (t.players || []).length <= 2).forEach((t) => addTeam(t.name, t.players, t.group, 'document'));

  const docGroups = [], gByKey = new Map();
  const addG = (name, source) => {
    const k = key(name); if (!k) return null;
    if (!gByKey.has(k)) { const g = { key: 'gr' + (docGroups.length + 1), name, source, refIds: [], captainRef: '' }; docGroups.push(g); gByKey.set(k, g); }
    return gByKey.get(k);
  };
  const addMember = (g, ref) => { if (g && ref && !g.refIds.includes(ref.id)) g.refIds.push(ref.id); };
  (d.squads || []).forEach((q) => {
    const g = addG(q.name, 'squad');
    const cap = q.captain ? personOf(q.captain) : null;
    if (cap) { g.captainRef = cap.id; addMember(g, cap); }
    (q.players || []).forEach((n) => addMember(g, personOf(n)));
  });
  (d.groups || []).forEach((x) => addG(x.name, 'group'));
  (d.players || []).forEach((p) => { if (p.group) addMember(addG(p.group, 'group'), personOf(p.name)); });
  (d.teams || []).forEach((t) => {
    if (t.group) (t.players || []).forEach((n) => addMember(addG(t.group, 'group'), personOf(n)));
    else if ((t.players || []).length > 2 && t.name) (t.players || []).forEach((n) => addMember(addG(t.name, 'team'), personOf(n)));      // a "team" of more than two is a group
  });
  const groupsOfRef = (refId) => docGroups.filter((g) => g.refIds.includes(refId));

  // ---- the matches' sides as references (a side can be a team name)
  const sideRefs = (side) => {
    if (side.length === 1 && teamByName.has(key(side[0]))) { const t = teamByName.get(key(side[0])); return { team: t, refs: t.refIds, names: t.names }; }
    return { team: null, refs: side.map((n) => { const r = personOf(n); return r ? r.id : ''; }), names: side.slice() };
  };
  const raw = live.map(({ m, i }) => ({ m, i, a: sideRefs(m.side1), b: sideRefs(m.side2) }));
  const commonGroup = (refs) => {
    const sets = refs.filter(Boolean).map((r) => groupsOfRef(r));
    if (!sets.length || sets.some((s) => !s.length)) return null;
    return sets[0].find((g) => sets.every((s) => s.includes(g))) || null;
  };
  // the document's groups are pools of pairs (both sides of a match in one group, or matches without groups): each pair is its own group
  const pairsMode = raw.length > 0 && (raw.some((x) => { const ga = commonGroup(x.a.refs), gb = commonGroup(x.b.refs); return ga && ga === gb; })
    || (!docGroups.length && raw.every((x) => x.a.refs.length === 2 && x.b.refs.length === 2)));
  const hasPlay = raw.length > 0 || docGroups.length > 0;
  const kind = !hasPlay ? 'NONE' : pairsMode ? 'PAIRS' : 'GROUPS';

  let groups;
  if (pairsMode) {
    raw.forEach((x) => { for (const s of [x.a, x.b]) if (!s.team && s.refs.length === 2 && s.refs.every(Boolean)) s.team = addTeam('', s.names, (commonGroup(s.refs) || {}).name || '', 'match'); });
    groups = teams.filter((t) => t.refIds.length === 2).map((t, i) => ({ key: 'gr' + (i + 1), name: t.name || t.names.join(' & '), pool: t.group || '', source: 'pair', refIds: t.refIds.filter(Boolean), captainRef: '', teamKey: t.key }));
    // a player in two pairs (changing partners, as in an Americano) would be in two groups: one group per player per event
    const pairsOf = new Map();
    groups.forEach((g) => g.refIds.forEach((r) => pairsOf.set(r, (pairsOf.get(r) || []).concat(g.name))));
    for (const [r, names] of pairsOf) if (names.length > 1) issue('error', (people.find((p) => p.id === r) || {}).name || 'Player', 'Plays in more than one pair (' + names.join(', ') + '). In an event every player belongs to one group, so partners cannot change. Put the players in groups (squads) and keep each pair inside its group.');
    issue('warning', 'Groups', 'Each pair is ranked as its own group' + (docGroups.length ? ' (the document\'s groups ' + docGroups.map((g) => g.name).join(', ') + ' are kept as labels only)' : '') + '. Events rank groups, never single players.');
  } else groups = docGroups.map((g) => Object.assign({ pool: '' }, g));
  const groupOf = (refId) => groups.filter((g) => g.refIds.includes(refId));

  // ---- matches: each side is a pair from one group, and the two sides are two different groups
  const matches = raw.map(({ m, i, a, b }) => {
    const label = 'Match ' + (m.number || i + 1);
    const sideGroup = (s) => {
      if (s.refs.some((r) => !r)) { issue('error', label, 'A name in this match was not found in the player list: ' + s.names.filter((n, k) => !s.refs[k]).join(', ') + '.'); return null; }
      if (s.refs.length !== 2) issue('warning', label, 'A side has ' + s.refs.length + ' player' + (s.refs.length === 1 ? '' : 's') + '; a padel pair has 2. Set the pair after the event is created.');
      if (pairsMode) { const t = s.team; return t ? groups.find((g) => g.teamKey === t.key) || null : null; }
      const g = commonGroup(s.refs);
      if (!g && s.refs.length) {
        const none = s.refs.filter((r) => !groupOf(r).length).map((r) => (people.find((p) => p.id === r) || {}).name);
        issue('error', label, none.length ? none.join(', ') + (none.length === 1 ? ' is' : ' are') + ' in no group. Every player of a match must be in a group.' : 'The two players of a pair are in different groups. A pair plays for one group.');
      }
      return g;
    };
    const ga = sideGroup(a), gb = sideGroup(b);
    if (ga && gb && ga === gb) issue('error', label, 'Both sides are from ' + ga.name + '. A match is played between two groups.');
    const date = m.date || ev.eventDate || '';
    if (!m.start) issue('warning', label, 'The document gives no start time for this match.');
    if (!date) issue('warning', label, 'No date: neither the match nor the event has one.');
    if (!m.court) issue('warning', label, 'The document gives no court for this match.');
    return { key: 'mt' + (i + 1), index: i, edited: !!m.edited, label, number: m.number || '', round: m.round || '', group: m.group || '', date, time: m.start || '', endTime: m.end || '',
      court: m.court || '', courtId: m.court ? courtIdOf(m.court) : '', home: { team: a.team, refs: a.refs }, away: { team: b.team, refs: b.refs },
      groupA: ga ? ga.key : '', groupB: gb ? gb.key : '', groupAName: ga ? ga.name : '', groupBName: gb ? gb.name : '', format: m.format || '', notes: m.notes || '', quote: m.quote || '' };
  });

  // ---- 26ct: knockout matches. Each side is a position: a place in a flight ("Men's C Grinch 1") or the winner of a match.
  const flights = [...new Set(matches.map((m) => m.group).filter(Boolean))];
  const pairsIn = new Map();      // flight|groupKey -> Set of pair keys
  for (const m of matches) {
    if (!m.group) continue;
    for (const [gk, refs] of [[m.groupA, m.home.refs], [m.groupB, m.away.refs]]) {
      if (!gk || refs.length !== 2) continue;
      for (const k of [m.group + '|' + gk, m.group + '|']) {      // a group's pairs in the flight, and all the flight's pairs
        if (!pairsIn.has(k)) pairsIn.set(k, new Set());
        pairsIn.get(k).add(refs.slice().sort().join('+'));
      }
    }
  }
  const glist = groups.map((g) => ({ key: g.key, name: g.name }));
  const numbers = new Set(matches.map((m) => parseInt(m.number, 10)).filter(Boolean));
  const koNumbers = new Set();
  const knockouts = (d.knockouts || []).map((m, i) => {
    const label = 'Knockout ' + (m.number || i + 1), no = parseInt(m.number, 10) || 0;
    if (!no) issue('error', label, 'A knockout match needs a match number, so that later matches can name its winner.');
    else if (numbers.has(no) || koNumbers.has(no)) issue('error', label, 'Match number ' + no + ' is used twice.');
    if (no) koNumbers.add(no);
    const side = (text) => {
      const sl = K.parseSlot(text, flights, glist);
      if (!sl) { issue('error', label, '"' + text + '" is not a position the app can fill. Write a place in a flight or group such as "' + (flights[0] || 'Group A') + ' 1"' + (kind === 'GROUPS' ? ' or "' + (flights[0] || 'Group A') + ' ' + ((glist[1] || glist[0] || {}).name || 'Team') + ' 1"' : '') + ', or "Winner Match 25" / "Loser Match 25".'); return null; }
      if (sl.kind === 'F') {
        if (sl.groupKey && kind !== 'GROUPS') { issue('error', label, 'A place of a squad needs squads (groups) that play each other.'); return null; }
        const n = (pairsIn.get(sl.flight + '|' + sl.groupKey) || new Set()).size;
        if (sl.rank > n) issue('error', label, '"' + text + '": ' + ((groups.find((g) => g.key === sl.groupKey) || {}).name || 'that group') + ' has ' + n + ' pair' + (n === 1 ? '' : 's') + ' in ' + sl.flight + '.');
      }
      return sl;
    };
    const a = side(m.side1[0] || ''), b = side(m.side2[0] || '');
    if (!m.start) issue('warning', label, 'The document gives no start time for this match.');
    if (!m.court) issue('warning', label, 'The document gives no court for this match.');
    return { key: 'ko' + (i + 1), index: i, label, number: no ? String(no) : '', bracket: m.bracket || '', round: m.round || '', date: m.date || ev.eventDate || '', time: m.start || '', endTime: m.end || '',
      court: m.court || '', courtId: m.court ? courtIdOf(m.court) : '', slotA: a, slotB: b, textA: m.side1[0] || '', textB: m.side2[0] || '', quote: m.quote || '' };
  });
  for (const k of knockouts) for (const s of [k.slotA, k.slotB]) if (s && s.kind !== 'F' && !numbers.has(s.matchNo) && !koNumbers.has(s.matchNo)) issue('error', k.label, 'There is no match ' + s.matchNo + ' whose ' + (s.kind === 'L' ? 'loser' : 'winner') + ' it could be.');

  // ---- the groups as the screen and validation see them: members are players (refs), never ranked
  const outGroups = groups.map((g) => {
    const entries = g.refIds.map((r) => { const p = people.find((x) => x.id === r) || {}; return { refId: r, name: p.name || '?', playerId: accountOf(p), ranking: '' }; });
    if (!entries.length) issue('warning', g.name, 'The document names this group but puts nobody in it.');
    const missing = entries.filter((e) => !e.playerId).map((e) => e.name);
    if (missing.length) issue('warning', g.name, missing.join(', ') + (missing.length === 1 ? ' has' : ' have') + ' no account yet, so ' + (missing.length === 1 ? 'is' : 'are') + ' not a member until matched.');
    const cap = g.captainRef ? people.find((x) => x.id === g.captainRef) : null;
    if (cap && !accountOf(cap)) issue('warning', g.name, 'The captain ' + cap.name + ' has no account yet. Choose a captain after the event is created.');
    return { key: g.key, name: g.name, pool: g.pool || '', source: g.source, entries, captainRef: g.captainRef || '', captainId: cap ? accountOf(cap) : '', captainName: cap ? cap.name : '' };
  });
  if (kind === 'GROUPS' && outGroups.length === 1) issue('error', 'Groups', 'Only one group: an event needs at least two groups to play each other.');
  for (const mt of matches) for (const r of mt.home.refs.concat(mt.away.refs)) { const p = people.find((x) => x.id === r); if (p && !accountOf(p)) issue('error', mt.label, p.name + ' has no account yet. Match the player first.'); }
  const ranked = (d.players || []).filter((p) => p.ranking);
  if (ranked.length) issue('warning', 'Rankings', 'The document gives individual rankings (' + ranked.length + '). Events rank groups only, so they are not used.');

  // ---- the event's players (event_players): every reference that is not a duplicate
  const players = people.filter((p) => p.status !== 'DUPLICATE').map((p) => {
    const g = groupOf(p.id)[0];
    return { refId: p.id, name: p.name, playerId: accountOf(p), status: accountOf(p) ? 'ENROLLED' : 'UNRESOLVED', kind: p.decided === 'ADMIN' ? (p.kind === 'MANUAL' ? 'MANUAL' : 'CONFIRMED') : 'MATCHED',
      group: g ? g.name : '', groupKey: g ? g.key : '', teamKey: '', squadKey: '', ranking: '', level: p.level || '' };
  });
  const counts = { courts: planCourts.length, groups: outGroups.length, teams: teams.length, squads: 0, matches: matches.length, knockouts: knockouts.length, players: players.length,
    errors: issues.filter((x) => x.level === 'error').length, warnings: issues.filter((x) => x.level === 'warning').length };
  const removed = (d.matches || []).map((m, i) => ({ m, i })).filter((x) => x.m.removed).map(({ m, i }) => ({ index: i, label: 'Match ' + (m.number || i + 1), side1: m.side1, side2: m.side2, date: m.date || '', time: m.start || '' }));
  return { kind, kindLabel: KINDS[kind], tournament: null, courts: planCourts, groups: outGroups, teams, squads: [], matches, knockouts, removed, players, issues, counts };
}

/**
 * The plan as the operations of events_write (26ca): the event's own groups, members, courts, rounds, fixtures, matches, pairs
 * and players. Nothing goes to a tournament. Only accounts become members; a match side gets its pair only when both players
 * have accounts (buildPlan reports the rest as errors, so validation blocks creation until it is solved).
 */
export function toCommit(plan, { newId }) {
  const ops = [], ins = (table, row) => ops.push({ op: 'insert', table, row });
  const gid = new Map(), member = new Map(), rounds = new Map(), fixtures = new Map(), courts = [];
  const pidOf = (refId) => (plan.players.find((p) => p.refId === refId) || {}).playerId || '';
  plan.groups.forEach((g, i) => {
    const id = newId('eg'); gid.set(g.key, id);
    ins('event_groups', { id, name: g.name.slice(0, 60), pool: String(g.pool || '').slice(0, 60), sort: i });
    for (const e of g.entries) if (e.playerId && !member.has(e.playerId)) { member.set(e.playerId, id); ins('event_group_members', { group_id: id, player_id: e.playerId }); }
  });
  plan.groups.forEach((g) => { if (g.captainId && member.get(g.captainId) === gid.get(g.key)) ops.push({ op: 'update', table: 'event_groups', key: { id: gid.get(g.key) }, row: { captain_id: g.captainId } }); });
  plan.courts.forEach((c, i) => { if (c.courtId && !courts.includes(c.courtId)) { courts.push(c.courtId); ins('event_courts', { court_id: c.courtId, name: c.courtName || c.name, sort: i }); } });
  let nRound = 0, nMatch = 0, pairs = 0;
  for (const m of plan.matches) {
    const a = gid.get(m.groupA), b = gid.get(m.groupB);
    if (!a || !b || a === b) continue;
    let rid = '';
    if (m.round) { const k = key(m.round); if (!rounds.has(k)) { rounds.set(k, newId('er')); nRound++; ins('event_rounds', { id: rounds.get(k), number: nRound, name: m.round.slice(0, 60), round_date: m.date || '', stage: 'GROUP' }); } rid = rounds.get(k); }
    const fk = rid + '|' + [a, b].sort().join('|');
    if (!fixtures.has(fk)) { fixtures.set(fk, newId('ef')); ins('event_fixtures', { id: fixtures.get(fk), round_id: rid, group_a_id: a, group_b_id: b }); }
    const id = newId('em'); nMatch++;
    ins('event_matches', { id, round_id: rid, fixture_id: fixtures.get(fk), stage: 'GROUP', match_no: parseInt(m.number, 10) || nMatch, court_id: m.courtId || '', match_date: m.date || '',
      start_time: m.time || '', end_time: m.endTime || '', group_a_id: a, group_b_id: b, flight: (m.group || '').slice(0, 60), notes: (m.notes || '').slice(0, 500), source_line: (m.quote || '').slice(0, 300) });
    for (const [side, refs, g] of [['A', m.home.refs, a], ['B', m.away.refs, b]]) {
      const ids = refs.map(pidOf);
      if (ids.length === 2 && ids.every((x) => x && member.get(x) === g) && ids[0] !== ids[1]) { pairs++; ids.forEach((pid, k) => ins('event_match_players', { match_id: id, side, slot: k + 1, player_id: pid, group_id: g })); }
    }
  }
  // 26ct: knockout matches: sides are slots ('F|flight|groupId|rank' or 'W|matchNo'); a flight slot already knows its group
  let nKo = 0;
  for (const k of plan.knockouts || []) {
    const code = (sl) => K.slotCode(sl, (gk) => gid.get(gk) || '');
    const g = (sl) => (sl && sl.kind === 'F' && sl.groupKey ? gid.get(sl.groupKey) || null : null);
    nKo++; nMatch++;
    ins('event_matches', { id: newId('em'), round_id: '', fixture_id: '', stage: K.KO_STAGE, match_no: parseInt(k.number, 10) || 900 + nKo, court_id: k.courtId || '', match_date: k.date || '',
      start_time: k.time || '', end_time: k.endTime || '', group_a_id: g(k.slotA), group_b_id: g(k.slotB), bracket: k.bracket.slice(0, 60), ko_round: k.round.slice(0, 40),
      slot_a: code(k.slotA), slot_b: code(k.slotB), notes: '', source_line: (k.quote || '').slice(0, 300) });
  }
  const players = plan.players.map((p) => ({ id: newId('ep'), player_id: p.playerId || null, source_name: p.name, status: p.status, match_kind: p.kind, group_name: p.group, team_id: '', squad_id: '', ranking: '', level: p.level }));
  players.forEach((r) => ins('event_players', r));
  return { ops, courtIds: courts, totals: { groups: gid.size, members: member.size, matches: nMatch, knockouts: nKo, pairs, rounds: nRound, courts: courts.length, players: players.length,
    enrolled: players.filter((p) => p.status === 'ENROLLED').length, unresolved: players.filter((p) => p.status !== 'ENROLLED').length } };
}

/** Labels for the screen. */
export const COURT_HOW = { NAME: 'same name', NUMBER: 'same court number', ADMIN: 'picked by you', NONE: 'left without a court', GONE: 'no longer active', '': 'not found' };
