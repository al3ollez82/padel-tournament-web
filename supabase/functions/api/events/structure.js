// events/structure.js - the event's structure from an import (26bu-1, phase 5 of the AI Events plan).
// Pure functions, used by events/service.js and by the Node tests.
//
//   buildPlan(draft, courts, courtMap)   the document's groups, rankings, teams, squads, matches, times and courts, tied to the
//                                        matched accounts (draft.people) and the app's courts; with the problems it finds
//   toCommit(plan, ids)                  the same plan as rows of the real tables (tournaments, teams, groups, matches,
//                                        event_match_meta, event_squads, event_players) for events_commit (phase 7)
//
// It only arranges what the document states. It never adds a group, team, match, time or court: a gap stays a gap and is
// reported. An event with matches is backed by a normal tournament (decision 1): fixed pairs -> Group Stage with teams;
// partners that change from match to match -> Americano with players in groups. League-format events are multi-date group
// stages (decision 6); the Leagues module is not used.

import { norm } from './importer.js';

const key = (s) => norm(s).trim();
const CATEGORY = { LADIES: 'LADIES', MEN: 'MEN', MIXED: 'MIX', OPEN: 'MIX' };
export const KINDS = { FIXED: 'Fixed pairs (Group Stage)', ROTATING: 'Changing partners (Americano)', NONE: 'No matches (social event)' };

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
 * Returns { kind, tournament, courts, groups, teams, squads, matches, players, issues, counts }.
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

  // ---- teams the document names, then pairs that play together in its matches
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
  (d.teams || []).forEach((t) => addTeam(t.name, t.players, t.group, 'document'));
  const namedTeams = teams.length;

  // fixed pairs or changing partners? the same player with two different partners means changing partners
  const partners = new Map();
  let rotating = false;
  for (const { m } of live) for (const side of [m.side1, m.side2]) {
    if (side.length !== 2) continue;
    const [a, b] = side.map((n) => refKey(personOf(n)) || 'x:' + key(n));
    for (const [x, y] of [[a, b], [b, a]]) { if (partners.has(x) && partners.get(x) !== y) rotating = true; partners.set(x, y); }
  }
  const americanoWords = /americano|mexicano|rotating partners|changing partners/.test(key((ev.matchFormat || '') + ' ' + (ev.name || '') + ' ' + (ev.description || '') + ' ' + (ev.rules || '')));
  const hasPlay = live.length > 0 || (d.groups || []).length > 0 || namedTeams > 0;
  const kind = !hasPlay ? 'NONE' : namedTeams ? 'FIXED' : rotating || americanoWords ? 'ROTATING' : 'FIXED';
  if (namedTeams && rotating) issue('warning', 'Teams', 'The document names fixed teams, but some players play with different partners in its matches. Check the matches.');

  // ---- matches
  const sideOf = (side, label) => {
    if (side.length === 1 && teamByName.has(key(side[0]))) return { team: teamByName.get(key(side[0])), refs: teamByName.get(key(side[0])).refIds };
    const refs = side.map((n) => personOf(n));
    if (refs.some((r) => !r)) issue('error', label, 'A name in this match was not found in the player list: ' + side.filter((n, i) => !refs[i]).join(', ') + '.');
    if (kind === 'FIXED') {
      if (side.length !== 2) issue('warning', label, 'A side has ' + side.length + ' player' + (side.length === 1 ? '' : 's') + '; a padel pair has 2.');
      return { team: addTeam('', side, '', 'match'), refs: refs.map((r) => (r ? r.id : '')) };
    }
    return { team: null, refs: refs.map((r) => (r ? r.id : '')) };
  };
  const matches = live.map(({ m, i }) => {
    const label = 'Match ' + (m.number || i + 1);
    const s1 = sideOf(m.side1, label), s2 = sideOf(m.side2, label);
    const date = m.date || ev.eventDate || '';
    if (!m.start) issue('warning', label, 'The document gives no start time for this match.');
    if (!date) issue('warning', label, 'No date: neither the match nor the event has one.');
    if (m.court && !courtIdOf(m.court)) { /* reported with the courts */ } else if (!m.court) issue('warning', label, 'The document gives no court for this match.');
    return { key: 'mt' + (i + 1), index: i, edited: !!m.edited, label, number: m.number || '', round: m.round || '', group: m.group || '', date, time: m.start || '', endTime: m.end || '',
      court: m.court || '', courtId: m.court ? courtIdOf(m.court) : '', home: s1, away: s2, format: m.format || '', notes: m.notes || '', quote: m.quote || '' };
  });
  // a team the matches use gets the group of its matches when the document gave it none
  for (const mt of matches) for (const s of [mt.home, mt.away]) if (s.team && !s.team.group && mt.group) s.team.group = mt.group;

  // ---- groups: the document's groups, in its order, with their teams (fixed pairs) or players (changing partners)
  const groupNames = [];
  const addGroup = (n) => { if (n && !groupNames.some((x) => key(x) === key(n))) groupNames.push(n); };
  (d.groups || []).forEach((g) => addGroup(g.name));
  (d.players || []).forEach((p) => addGroup(p.group));
  teams.forEach((t) => addGroup(t.group));
  matches.forEach((m) => addGroup(m.group));
  const rankNum = (r) => { const n = parseInt(String(r || '').replace(/[^\d]/g, ''), 10); return Number.isFinite(n) ? n : 9999; };
  const groups = groupNames.map((gname, gi) => {
    const gk = key(gname);
    const entries = [];
    if (kind === 'ROTATING') {
      const seen = new Set();
      const addP = (ref, ranking) => { if (ref && !seen.has(ref.id)) { seen.add(ref.id); entries.push({ refId: ref.id, name: ref.name, playerId: accountOf(ref), ranking: ranking || ref.ranking || '' }); } };
      (d.players || []).filter((p) => key(p.group) === gk).forEach((p) => addP(personOf(p.name), p.ranking));
      matches.filter((m) => key(m.group) === gk).forEach((m) => m.home.refs.concat(m.away.refs).forEach((id) => addP(people.find((x) => x.id === id))));
    } else {
      teams.filter((t) => key(t.group) === gk).forEach((t) => {
        const ranks = t.refIds.map((id) => (people.find((x) => x.id === id) || {}).ranking).filter(Boolean);
        entries.push({ teamKey: t.key, name: t.name || t.names.join(' & '), ranking: ranks.length ? ranks.sort((a, b) => rankNum(a) - rankNum(b))[0] : '' });
      });
    }
    if (entries.some((e) => e.ranking)) entries.sort((a, b) => rankNum(a.ranking) - rankNum(b.ranking));      // the document's ranking (seed) order
    if (!entries.length) issue('warning', gname, 'The document names this group but puts nobody in it.');
    return { key: 'gr' + (gi + 1), name: gname, entries };
  });
  if (kind !== 'NONE' && !groups.length && matches.length) issue('warning', 'Groups', 'The document lists matches but no groups. The matches are kept in one group, "Matches".');
  if (kind === 'ROTATING' && people.some((p) => p.listed && !p.group && !groups.some((g) => g.entries.some((e) => e.refId === p.id))) && groups.length) issue('warning', 'Groups', 'Some players are in no group.');
  if (kind === 'FIXED') teams.filter((t) => !t.group && groups.length).forEach((t) => issue('warning', t.name || t.names.join(' & '), 'This team is in no group.'));

  // ---- team and squad members who have no account yet
  for (const t of teams) {
    const label = t.name || t.names.join(' & ');
    const open = t.refIds.filter((id, i) => !t.playerIds[i]);
    if (open.length) issue('error', label, 'A member has no account yet (' + t.names.filter((n, i) => !t.playerIds[i]).join(', ') + '). Match the player first.');
    if (t.playerIds.filter(Boolean).length === 2 && t.playerIds[0] === t.playerIds[1]) issue('error', label, 'Both members are the same account.');
  }
  if (kind === 'ROTATING') {
    const open = new Set();
    groups.forEach((g) => g.entries.forEach((e) => { if (!e.playerId) open.add(e.name); }));
    matches.forEach((m) => m.home.refs.concat(m.away.refs).forEach((id) => { const p = people.find((x) => x.id === id); if (p && !accountOf(p)) open.add(p.name); }));
    if (open.size) issue('error', 'Players', [...open].join(', ') + (open.size === 1 ? ' has' : ' have') + ' no account yet. Match the players first.');
  }
  const squads = (d.squads || []).map((q, i) => {
    const cap = q.captain ? personOf(q.captain) : null, mem = q.players.map((n) => personOf(n));
    if (mem.some((r) => !r || !accountOf(r)) || (cap && !accountOf(cap))) issue('warning', q.name, 'Some squad members have no account yet.');
    return { key: 'sq' + (i + 1), name: q.name, captainRef: cap ? cap.id : '', captainId: accountOf(cap), refIds: mem.map((r) => (r ? r.id : '')), playerIds: mem.map(accountOf).filter(Boolean), sort: i };
  });

  // ---- one tournament behind the event when it has groups or matches
  const tournament = kind === 'NONE' ? null : {
    name: ev.name || '', type: kind === 'ROTATING' ? 'AMERICANO' : 'GROUP_STAGE', date: ev.eventDate || '', location: ev.venue || '',
    category: CATEGORY[ev.category] || 'MIX', enrollmentType: kind === 'ROTATING' ? 'INDIVIDUAL' : 'TEAM', fixedPairs: kind === 'FIXED',
    capacity: Math.max(2, kind === 'ROTATING' ? new Set(groups.flatMap((g) => g.entries.map((e) => e.playerId || e.refId))).size : teams.length),
    stage: matches.length ? 'GROUP' : 'REGISTRATION', multiDate: new Set(matches.map((m) => m.date).filter(Boolean)).size > 1,
  };
  if (tournament && !tournament.name) issue('error', 'Event name', 'The tournament needs the event name.');
  if (tournament && !tournament.date) issue('error', 'Event date', 'The tournament needs the event date.');
  if (tournament && kind === 'ROTATING') issue('warning', 'Scoring', 'An Americano needs its scoring (points or games per match). Set it on the tournament after it is created if the document does not say it.');

  // ---- the event's players (event_players): every reference that is not a duplicate
  const players = people.filter((p) => p.status !== 'DUPLICATE').map((p) => {
    const t = teams.find((x) => x.refIds.includes(p.id));
    return { refId: p.id, name: p.name, playerId: accountOf(p), status: accountOf(p) ? 'ENROLLED' : 'UNRESOLVED', kind: p.decided === 'ADMIN' ? (p.kind === 'MANUAL' ? 'MANUAL' : 'CONFIRMED') : 'MATCHED',
      group: p.group || (t ? t.group : ''), teamKey: t ? t.key : '', squadKey: (squads.find((q) => q.refIds.includes(p.id) || q.captainRef === p.id) || {}).key || '', ranking: p.ranking || '', level: p.level || '' };
  });

  const counts = { courts: planCourts.length, groups: groups.length, teams: teams.length, squads: squads.length, matches: matches.length, players: players.length,
    errors: issues.filter((x) => x.level === 'error').length, warnings: issues.filter((x) => x.level === 'warning').length };
  const removed = (d.matches || []).map((m, i) => ({ m, i })).filter((x) => x.m.removed).map(({ m, i }) => ({ index: i, label: 'Match ' + (m.number || i + 1), side1: m.side1, side2: m.side2, date: m.date || '', time: m.start || '' }));
  return { kind, kindLabel: KINDS[kind], tournament, courts: planCourts, groups, teams, squads, matches, removed, players, issues, counts };
}

/**
 * The plan as rows of the real tables, for events_commit. ids = { eventId, tournamentId, newId(prefix) }.
 * Only what has an account goes in: a team with a member who has no account is left out (buildPlan reports it as an error,
 * so phase 6 blocks creation until it is solved). ids.today = YYYY-MM-DD for the teams' enrolledOn (26bw).
 */
export function toCommit(plan, { tournamentId, newId, today = '' }) {
  const out = { tournament: null, teams: [], groups: [], matches: [], matchMeta: [], squads: [], players: [] };
  const teamId = new Map(), squadId = new Map();
  if (plan.tournament) {
    const t = plan.tournament;
    out.tournament = { id: tournamentId, name: t.name, type: t.type, level: 'C', date: t.date, location: t.location, fixedPairs: t.fixedPairs, capacity: t.capacity,
      isActive: true, fees: 0, stage: t.stage, scoringMode: '', scoringTarget: 0, status: 'active', category: t.category, enrollmentType: t.enrollmentType,
      drawOption: 'MAIN', drawMethod: 'GROUP', rankingType: 'STANDARD' };
    for (const tm of plan.teams) {
      if (tm.playerIds.filter(Boolean).length !== tm.playerIds.length || !tm.playerIds.length) continue;
      const id = newId('tm'); teamId.set(tm.key, id);
      out.teams.push({ id, playerIds: tm.playerIds, enrolledOn: today });
    }
    // 26bw: an Americano enrols players one by one, as one-player entries (the engine's own enrolment), so every matched player
    // in its groups or matches is enrolled in the tournament and sees it as theirs
    if (plan.kind === 'ROTATING') {
      const pidOf = (refId) => (plan.players.find((p) => p.refId === refId) || {}).playerId || '';
      const ids = [];
      const addP = (pid) => { if (pid && !ids.includes(pid)) ids.push(pid); };
      plan.groups.forEach((g) => g.entries.forEach((e) => addP(e.playerId)));
      plan.matches.forEach((m) => m.home.refs.concat(m.away.refs).forEach((r) => addP(pidOf(r))));
      ids.forEach((pid) => out.teams.push({ id: newId('tm'), playerIds: [pid], enrolledOn: today }));
    }
    const groups = plan.groups.length || !plan.matches.length ? plan.groups : [{ key: 'gr0', name: 'Matches', entries: [] }];
    const groupId = new Map();
    for (const g of groups) {
      const id = newId('g'); groupId.set(key(g.name), id);
      out.groups.push(plan.kind === 'ROTATING'
        ? { id, name: g.name, teamIds: [], playerIds: g.entries.map((e) => e.playerId).filter(Boolean) }
        : { id, name: g.name, teamIds: g.entries.map((e) => teamId.get(e.teamKey)).filter(Boolean), playerIds: [] });
    }
    const pidOf = (refId) => (plan.players.find((p) => p.refId === refId) || {}).playerId || '';
    plan.matches.forEach((m, i) => {
      const id = newId('m');
      const gid = groupId.get(key(m.group)) || (groups.length === 1 ? out.groups[0].id : '');
      const fixed = plan.kind === 'FIXED';
      out.matches.push({ id, stage: 'GROUP', groupId: gid, slot: i, round: parseInt(m.round, 10) || 0,
        homeTeamId: fixed && m.home.team ? teamId.get(m.home.team.key) || '' : '', awayTeamId: fixed && m.away.team ? teamId.get(m.away.team.key) || '' : '',
        homePlayerIds: fixed ? [] : m.home.refs.map(pidOf).filter(Boolean), awayPlayerIds: fixed ? [] : m.away.refs.map(pidOf).filter(Boolean),
        date: m.date, time: m.time, courtId: m.courtId, homeScore: null, awayScore: null, status: 'NOT_STARTED' });
      out.matchMeta.push({ match_id: id, match_no: m.number, end_time: m.endTime, format: m.format, notes: m.notes, source_line: m.quote });
    });
  }
  for (const q of plan.squads) { const id = newId('sq'); squadId.set(q.key, id); out.squads.push({ id, name: q.name, captain_id: q.captainId, player_ids: q.playerIds, sort: q.sort }); }
  for (const p of plan.players) {
    out.players.push({ id: newId('ep'), player_id: p.playerId || null, source_name: p.name, status: p.status, match_kind: p.kind, group_name: p.group,
      team_id: teamId.get(p.teamKey) || '', squad_id: squadId.get(p.squadKey) || '', ranking: p.ranking, level: p.level });
  }
  return out;
}

/** Labels for the screen. */
export const COURT_HOW = { NAME: 'same name', NUMBER: 'same court number', ADMIN: 'picked by you', NONE: 'left without a court', GONE: 'no longer active', '': 'not found' };
