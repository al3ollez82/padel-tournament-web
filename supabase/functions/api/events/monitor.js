// events/monitor.js - watching an event after it was created (26by-1, phase 9 of the AI Events plan). Pure functions.
//
//   live(event, eventPlayers, meta, state)  the event as it stands: its tournament, groups, teams and matches with names, times,
//                                           courts and results (the engine's own records), and its players
//   monitor(liveEvent, { nowLocal })        the problems in it now: missing assignments, group problems, court and player clashes,
//                                           missing results, incomplete matches, ranking problems, matches running late
//   facts(liveEvent, issues)                the fact sheet the AI Assistant answers from (names, groups, matches, standings; never
//                                           contact details)
//
// Nothing here changes anything. Times are the app's local (Dubai) "YYYY-MM-DDTHH:MM".

import { norm } from './importer.js';

const key = (s) => norm(s).trim();
export const DEFAULT_MINUTES = 60;
export const LATE_MINUTES = 15;
const toMin = (t) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || '')) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
const hhmm = (n) => String(Math.floor(n / 60) % 24).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');

/** Dubai local time now, "YYYY-MM-DDTHH:MM". */
export function dubaiNow(now = new Date()) { return new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 16); }

export function live(e, eventPlayers, meta, s) {
  const E = { players: (s && s.players) || [] };
  const nameOf = (pid) => { const p = E.players.find((x) => x.id === pid); return p ? ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || p.username : ''; };
  const t = s && e.tournament_id ? (s.tournaments || []).find((x) => x.id === e.tournament_id) || null : null;
  const teams = t ? (s.teams || []).filter((x) => x.tournamentId === t.id) : [];
  const groups = t ? (s.groups || []).filter((x) => x.tournamentId === t.id) : [];
  const courts = (s && s.courts) || [];
  const metaOf = new Map((meta || []).map((m) => [m.match_id, m]));
  const teamById = new Map(teams.map((x) => [x.id, x]));
  const rotating = !!t && t.type === 'AMERICANO';
  const sideIds = (m, side) => (m[side + 'TeamId'] ? ((teamById.get(m[side + 'TeamId']) || {}).playerIds || []) : m[side + 'PlayerIds'] || []);
  const matches = t ? (s.matches || []).filter((m) => m.tournamentId === t.id).map((m) => {
    const mm = metaOf.get(m.id) || {};
    const c = courts.find((x) => x.id === m.courtId);
    const home = sideIds(m, 'home'), away = sideIds(m, 'away');
    const scored = m.homeScore !== null && m.homeScore !== undefined && m.homeScore !== '' && m.awayScore !== null && m.awayScore !== undefined && m.awayScore !== '';
    const status = ['LIVE', 'FINISHED', 'NOT_STARTED'].includes(m.status) ? m.status : scored ? 'FINISHED' : 'NOT_STARTED';
    return { id: m.id, number: mm.match_no || '', stage: m.stage || '', groupId: m.groupId || '', group: (groups.find((g) => g.id === m.groupId) || {}).name || '',
      date: m.date || '', time: m.time || '', endTime: mm.end_time || '', courtId: m.courtId || '', court: c ? c.name : '',
      homeTeamId: m.homeTeamId || '', awayTeamId: m.awayTeamId || '', home, away, homeNames: home.map(nameOf), awayNames: away.map(nameOf),
      status, homeScore: scored ? Number(m.homeScore) : null, awayScore: scored ? Number(m.awayScore) : null };
  }) : [];
  const players = (eventPlayers || []).filter((p) => p.status !== 'REMOVED').map((p) => ({ id: p.id, playerId: p.player_id || '', name: p.player_id ? nameOf(p.player_id) || p.source_name : p.source_name, sourceName: p.source_name,
    status: p.status, group: p.group_name || '', teamId: p.team_id || '', ranking: p.ranking || '', level: p.level || '' }));
  return { event: e, tournament: t, rotating, teams: teams.map((x) => ({ id: x.id, playerIds: x.playerIds || [], names: (x.playerIds || []).map(nameOf) })),
    groups: groups.map((g) => ({ id: g.id, name: g.name, teamIds: g.teamIds || [], playerIds: g.playerIds || [] })), matches, players, nameOf, minutes: Number(e.match_minutes) > 0 ? Number(e.match_minutes) : 0 };
}

/** Problems in the live event. nowLocal = "YYYY-MM-DDTHH:MM" (Dubai). */
export function monitor(L, { nowLocal = '' } = {}) {
  const issues = [];
  const add = (level, check, item, message) => { if (!issues.some((x) => x.check === check && x.item === item && x.message === message)) issues.push({ level, check, item, message }); };
  const e = L.event, t = L.tournament, today = nowLocal.slice(0, 10), nowMin = toMin(nowLocal.slice(11, 16));
  const label = (m) => 'Match ' + (m.number || (L.matches.indexOf(m) + 1));

  // ---- the event itself
  if (e.tournament_id && !t) add('error', 'event', 'Tournament', 'The event\'s tournament is missing.');
  if (t && ['PUBLISHED', 'ACTIVE', 'COMPLETED'].includes(e.status) && t.isDraft) add('error', 'event', 'Tournament', 'The event is published but its tournament is still hidden from players.');
  if (e.status === 'PUBLISHED' && e.event_date && (e.end_date || e.event_date) < today) add('info', 'event', 'Status', 'The event date has passed. Mark the event as completed when everything is in.');

  // ---- players: not resolved, not placed, not in the tournament
  const tPlayers = new Set(L.teams.flatMap((x) => x.playerIds));
  for (const p of L.players) {
    if (p.status === 'UNRESOLVED') { add('warning', 'players', p.sourceName, 'Has no account yet, so is not enrolled. Match the name on the Players tab.'); continue; }
    if (L.groups.length && !p.group) add('warning', 'players', p.name, 'Is enrolled but in no group.');
    if (t && p.playerId && !tPlayers.has(p.playerId)) add('warning', 'players', p.name, L.rotating ? 'Is enrolled in the event but not in its tournament.' : 'Is enrolled but in no team.');
  }
  const listed = new Set(L.players.filter((p) => p.playerId).map((p) => p.playerId));
  for (const pid of tPlayers) if (!listed.has(pid)) add('info', 'players', L.nameOf(pid) || pid, 'Plays in the tournament but is not on the event\'s player list.');

  // ---- groups
  const inGroups = new Map();
  for (const g of L.groups) {
    const ids = L.rotating ? g.playerIds : g.teamIds;
    if (!ids.length) add('warning', 'groups', g.name, 'Nobody is in this group.');
    for (const id of ids) { if (!inGroups.has(id)) inGroups.set(id, []); inGroups.get(id).push(g.name); }
  }
  for (const [id, gs] of inGroups) if (gs.length > 1) add('error', 'groups', L.rotating ? L.nameOf(id) : (L.teams.find((x) => x.id === id) || { names: [id] }).names.join(' & '), 'Is in more than one group (' + gs.join(', ') + ').');
  if (!L.rotating && L.groups.length) for (const tm of L.teams) if (!inGroups.has(tm.id)) add('warning', 'groups', tm.names.join(' & '), 'This team is in no group.');
  for (const p of L.players) if (p.group && p.playerId && L.groups.length) {
    const g = L.groups.find((x) => key(x.name) === key(p.group));
    const inIt = g && (L.rotating ? g.playerIds.includes(p.playerId) : g.teamIds.some((id) => (L.teams.find((x) => x.id === id) || { playerIds: [] }).playerIds.includes(p.playerId)));
    if (!g) add('warning', 'groups', p.name, 'Is listed in ' + p.group + ', which the tournament does not have.');
    else if (!inIt && (L.rotating || tPlayers.has(p.playerId))) add('warning', 'groups', p.name, 'Is listed in ' + p.group + ' but plays in another group.');
  }

  // ---- rankings
  const byGroup = new Map();
  for (const p of L.players.filter((x) => x.status === 'ENROLLED' && x.group)) { if (!byGroup.has(p.group)) byGroup.set(p.group, []); byGroup.get(p.group).push(p); }
  for (const [g, list] of byGroup) {
    const ranked = list.filter((p) => p.ranking), un = list.filter((p) => !p.ranking);
    if (ranked.length && un.length) add('info', 'rankings', g, 'No ranking for ' + un.map((p) => p.name).join(', ') + '.');
    if (!L.rotating) continue;
    const seen = new Map();
    for (const p of ranked) { const r = key(p.ranking); if (seen.has(r)) add('warning', 'rankings', g, seen.get(r) + ' and ' + p.name + ' have the same ranking (' + p.ranking + ').'); else seen.set(r, p.name); }
  }

  // ---- matches: incomplete, results due, running late, clashes
  const mins = L.minutes || DEFAULT_MINUTES, slots = [];
  for (const m of L.matches) {
    if (!m.home.length || !m.away.length) add('error', 'matches', label(m), 'A side has nobody in it.');
    const missing = [!m.date ? 'date' : '', !m.time ? 'time' : '', !m.courtId ? 'court' : ''].filter(Boolean);
    if (missing.length && m.status !== 'FINISHED') add('warning', 'matches', label(m), 'Has no ' + missing.join(', ') + ' yet.');
    const s = toMin(m.time), end = toMin(m.endTime);
    if (s == null || !m.date) continue;
    const e2 = end != null && end > s ? end : s + mins;
    slots.push({ m, s, e: e2, known: end != null || !!L.minutes });
    if (m.status === 'FINISHED') continue;
    const past = m.date < today || (m.date === today && nowMin != null && nowMin >= e2);
    if (past) add('warning', 'results', label(m), 'No result yet (it was due ' + (m.date === today ? 'at ' + hhmm(e2) : 'on ' + m.date) + ').');
    else if (m.status === 'NOT_STARTED' && m.date === today && nowMin != null && nowMin >= s + LATE_MINUTES) {
      const later = L.matches.filter((x) => x !== m && x.courtId && x.courtId === m.courtId && x.date === m.date && toMin(x.time) > s && x.status === 'NOT_STARTED').length;
      add('warning', 'delays', label(m), 'Was due at ' + m.time + (m.court ? ' on ' + m.court : '') + ' and has not started' + (later ? '; ' + later + ' later match' + (later === 1 ? '' : 'es') + ' on that court may run late' : '') + '.');
    }
  }
  const clash = (keysOf, nameOf, check) => {
    const by = new Map(), seen = new Set();
    for (const x of slots) for (const k of keysOf(x)) { if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
    for (const [k, list] of by) {
      list.sort((a, b) => a.s - b.s);
      for (let i = 1; i < list.length; i++) for (let j = 0; j < i; j++) {
        const a = list[j], b = list[i];
        if (a.e <= b.s || seen.has(check + a.m.id + b.m.id)) continue;
        seen.add(check + a.m.id + b.m.id);
        const sure = a.s === b.s || (a.known && b.known);
        add(sure ? 'error' : 'warning', check, label(b.m), nameOf(k) + ': overlaps ' + label(a.m) + ' (' + a.m.time + ' on ' + a.m.date + ')' + (sure ? '.' : '; the match length is not set, ' + DEFAULT_MINUTES + ' minutes was assumed.'));
      }
    }
  };
  clash((x) => (x.m.courtId ? [x.m.date + '|' + x.m.courtId] : []), (k) => (L.matches.find((m) => m.courtId === k.split('|')[1]) || {}).court || 'The court', 'courts');
  clash((x) => x.m.home.concat(x.m.away).map((p) => x.m.date + '|' + p), (k) => L.nameOf(k.split('|')[1]) || 'A player', 'clashes');

  const order = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.level] - order[b.level]);
  const counts = { error: 0, warning: 0, info: 0 };
  issues.forEach((x) => { counts[x.level]++; });
  return { issues, counts, checkedAt: nowLocal };
}

export const CHECK_LABEL = { event: 'Event', players: 'Missing player assignments', groups: 'Groups', rankings: 'Rankings', matches: 'Incomplete matches', results: 'Missing results',
  delays: 'Running late', courts: 'Court clashes', clashes: 'Player clashes' };

/** The fact sheet the AI Assistant answers from. Only the event's own records; names only. */
export function facts(L, mon, standings) {
  const e = L.event;
  return {
    event: { name: e.name, code: e.code, status: e.status, format: e.format, category: e.category, date: e.event_date, endDate: e.end_date || '', startTime: e.start_time, endTime: e.end_time, venue: e.venue,
      matchMinutes: e.match_minutes || null, scoringRules: e.scoring_rules || '', matchFormat: e.match_format || '', rules: e.rules || '' },
    tournament: L.tournament ? { type: L.tournament.type, stage: L.tournament.stage, hiddenFromPlayers: !!L.tournament.isDraft } : null,
    players: L.players.map((p) => ({ name: p.name, nameInDocument: p.sourceName !== p.name ? p.sourceName : undefined, status: p.status === 'ENROLLED' ? 'enrolled' : 'not found / unresolved',
      group: p.group || undefined, ranking: p.ranking || undefined, partner: (L.teams.find((x) => x.id === p.teamId) || { names: [] }).names.filter((n) => n !== p.name).join(' & ') || undefined })),
    groups: L.groups.map((g) => ({ name: g.name, members: L.rotating ? g.playerIds.map(L.nameOf) : g.teamIds.map((id) => (L.teams.find((x) => x.id === id) || { names: [] }).names.join(' & ')),
      standings: (standings && standings[g.id]) || [] })),
    matches: L.matches.map((m) => ({ number: m.number || undefined, group: m.group || undefined, date: m.date, time: m.time, endTime: m.endTime || undefined, court: m.court || 'not set',
      side1: m.homeNames.join(' & '), side2: m.awayNames.join(' & '), status: m.status, score: m.homeScore != null ? m.homeScore + '-' + m.awayScore : undefined })),
    problems: mon.issues.map((x) => x.level + ': ' + x.item + ': ' + x.message),
    checkedAt: mon.checkedAt,
  };
}

export const ASK_SCHEMA = { type: 'object', additionalProperties: false, required: ['answer', 'answered'],
  properties: { answer: { type: 'string' }, answered: { type: 'boolean' } } };
export const ASK_SYSTEM = [
  'You are the AI Assistant of one padel event in the JVT Padel Community app. You answer the organizer\'s question using ONLY the JSON facts about this event that come with the question.',
  'Rules:',
  '1. Use only the facts. Never guess, never invent a player, match, time, court, score or ranking. If the facts do not contain the answer, say so plainly and set "answered" to false.',
  '2. You cannot change anything. If you are asked to change, move, add or remove something, say that an organizer must do it in the app; never claim that something was changed.',
  '3. Times in the facts are 24-hour local times; write them as the app does, like 7:30 PM. Dates are YYYY-MM-DD; write them like Sat 6 Feb.',
  '4. Be short and exact. Use a short list when there are several items. Count carefully.',
  '5. "problems" lists what the app\'s own checks found (clashes, missing results, missing assignments, delays). Use it for questions about conflicts or problems.',
].join('\n');
export function askMessage(f, question) {
  return 'Event facts (JSON):\n' + JSON.stringify(f) + '\n\nQuestion: ' + question;
}
