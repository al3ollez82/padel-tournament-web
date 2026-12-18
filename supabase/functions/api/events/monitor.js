// events/monitor.js - watching an event after it was created (26by-1, phase 9 of the AI Events plan). Pure functions.
//
//   live(event, play, eventPlayers)         the event as it stands (26ca: its own groups, members, matches, results and group
//                                           standings, as play.modelOut gives them), and its players
//   monitor(liveEvent, { nowLocal })        the problems in it now: missing assignments, group problems, court and player clashes,
//                                           missing results, incomplete matches, ranking problems, matches running late
//   facts(liveEvent, issues)                the fact sheet the AI Assistant answers from (names, groups, matches, the group
//                                           standings; never contact details, never an individual ranking)
//
// Nothing here changes anything. Times are the app's local (Dubai) "YYYY-MM-DDTHH:MM".

import * as G from './groups.js';

export const DEFAULT_MINUTES = 60;
export const LATE_MINUTES = 15;
const toMin = (t) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || '')) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
const hhmm = (n) => String(Math.floor(n / 60) % 24).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');

/** Dubai local time now, "YYYY-MM-DDTHH:MM". */
export function dubaiNow(now = new Date()) { return new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 16); }

/** The event as it stands (26ca: from its own tables). play = play.modelOut(...); eventPlayers = event_players rows with names. */
export function live(e, play, eventPlayers) {
  const names = new Map();
  play.groups.forEach((g) => g.members.forEach((m) => names.set(m.playerId, m.name)));
  (eventPlayers || []).forEach((p) => { if (p.player_id && p.name && !names.has(p.player_id)) names.set(p.player_id, p.name); });
  return { event: e, play, groups: play.groups, matches: play.matches, standings: play.standings, final: play.final, champion: play.champion,
    players: (eventPlayers || []).map((p) => ({ playerId: p.player_id || '', name: p.name || p.source_name, sourceName: p.source_name, status: p.status })),
    minutes: Number(e.match_minutes) || 0, nameOf: (pid) => names.get(pid) || '' };
}

export function monitor(L, { nowLocal }) {
  const issues = [];
  const add = (level, check, item, message) => issues.push({ level, check, item, message });
  const today = String(nowLocal || '').slice(0, 10), nowMin = toMin(String(nowLocal || '').slice(11, 16));
  const label = (m) => (m.stage === 'FINAL' ? 'Final' : 'Match ' + m.no) + ' (' + m.groupA.name + ' v ' + m.groupB.name + ')';
  const memberOf = new Map();
  L.groups.forEach((g) => g.members.forEach((m) => memberOf.set(m.playerId, g.name)));

  // ---- players and groups
  for (const p of L.players) {
    if (p.status === 'UNRESOLVED') add('warning', 'players', p.name, 'Has no account yet, so is not a member of any group.');
    else if (p.status === 'ENROLLED' && p.playerId && !memberOf.has(p.playerId)) add('warning', 'players', p.name, 'Is enrolled but in no group.');
  }
  const live = L.matches.filter((m) => m.status !== 'CANCELLED');
  if (L.groups.length < 2 && live.length) add('error', 'groups', 'Groups', 'An event needs at least two groups to play each other.');
  for (const g of L.groups) {
    if (g.members.length < 2) add('warning', 'groups', g.name, 'Has ' + g.members.length + ' player' + (g.members.length === 1 ? '' : 's') + '; a pair needs two.');
    if (!g.captainId && g.members.length) add('info', 'groups', g.name, 'Has no captain (the captain picks the pair for the final).');
  }
  for (const r of L.standings) if (r.tieFlag) {
    const level = L.standings.filter((o) => o !== r && o.tieFlag && o.points === r.points && o.gamesWon === r.gamesWon && o.diff === r.diff).map((o) => o.name);
    if (level.length) add('warning', 'standings', r.name, 'Level with ' + level.join(', ') + ' on points, games won and difference. The organizer decides their order.');
  }

  // ---- matches: pairs, times, results due, running late
  const mins = L.minutes || DEFAULT_MINUTES;
  for (const m of live) {
    if (m.stage !== 'KNOCKOUT' && (m.pairA.length !== 2 || m.pairB.length !== 2)) add('warning', 'matches', label(m), 'No pair yet for ' + [m.pairA.length !== 2 ? m.groupA.name : '', m.pairB.length !== 2 ? m.groupB.name : ''].filter(Boolean).join(' and ') + '.');
    const missing = [!m.date ? 'date' : '', !m.start ? 'time' : '', !m.courtId ? 'court' : ''].filter(Boolean);
    if (missing.length && !['PLAYED', 'CONFIRMED'].includes(m.status)) add('warning', 'matches', label(m), 'Has no ' + missing.join(', ') + ' yet.');
    if (m.status === 'PLAYED') add('info', 'results', label(m), 'Result entered (' + m.scoreA + '-' + m.scoreB + ') but not confirmed yet; it counts once confirmed.');
    const st = toMin(m.start), end = toMin(m.end);
    if (st == null || !m.date || ['PLAYED', 'CONFIRMED'].includes(m.status)) continue;
    const e2 = end != null && end > st ? end : st + mins;
    const past = m.date < today || (m.date === today && nowMin != null && nowMin >= e2);
    if (past) add('warning', 'results', label(m), 'No result yet (it was due ' + (m.date === today ? 'at ' + hhmm(e2) : 'on ' + m.date) + ').');
    else if (m.status === 'SCHEDULED' && m.date === today && nowMin != null && nowMin >= st + LATE_MINUTES) add('warning', 'delays', label(m), 'Was due at ' + m.start + (m.court ? ' on ' + m.court : '') + ' and has not started.');
  }
  const asRows = live.map((m) => ({ id: m.id, status: m.status, match_date: m.date, start_time: m.start, end_time: m.end, court_id: m.courtId, players: m.pairA.concat(m.pairB).map((p) => ({ player_id: p.playerId })) }));
  const byId = new Map(live.map((m) => [m.id, m]));
  for (const c of G.clashes(asRows, mins)) {
    const a = byId.get(c.a), b = byId.get(c.b);
    if (c.kind === 'COURT') add('error', 'courts', label(b), (b.court || 'The court') + ': overlaps ' + label(a) + ' (' + a.start + ' on ' + a.date + ').');
    else add('error', 'clashes', label(b), (L.nameOf(c.playerId) || 'A player') + ': also plays ' + label(a) + ' (' + a.start + ' on ' + a.date + ').');
  }
  const groupLeft = live.filter((m) => m.stage === 'GROUP' && m.status !== 'CONFIRMED').length;
  if (live.some((m) => m.stage === 'GROUP') && !groupLeft && !L.final && L.groups.length >= 2) add('info', 'final', 'Championship Final', 'Every group match is confirmed. The final can be set up.');
  if (L.final && L.final.status === 'OPEN') add('info', 'final', 'Championship Final', 'Waiting for ' + [L.final.pairA.length !== 2 ? L.final.groupA.name : '', L.final.pairB.length !== 2 ? L.final.groupB.name : ''].filter(Boolean).join(' and ') + ' to pick their pair.');

  const order = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.level] - order[b.level]);
  const counts = { error: 0, warning: 0, info: 0 };
  issues.forEach((x) => { counts[x.level]++; });
  return { issues, counts, checkedAt: nowLocal };
}

export const CHECK_LABEL = { event: 'Event', players: 'Missing player assignments', groups: 'Groups', standings: 'Group standings', matches: 'Incomplete matches', results: 'Missing results',
  delays: 'Running late', courts: 'Court clashes', clashes: 'Player clashes', final: 'Championship final' };

/** The fact sheet the AI Assistant answers from. Only the event's own records; names only; groups are ranked, players never. */
export function facts(L, mon) {
  const e = L.event;
  return {
    event: { name: e.name, code: e.code, status: e.status, format: e.format, category: e.category, date: e.event_date, endDate: e.end_date || '', startTime: e.start_time, endTime: e.end_time, venue: e.venue,
      matchMinutes: e.match_minutes || null, scoringRules: e.scoring_rules || '', matchFormat: e.match_format || '', rules: e.rules || '' },
    rankingRules: 'Groups are ranked, never players. Win 3 points, tie 1, loss 0, for the group whose pair played. Order: points, then games won, then game difference; groups still level are decided by the organizer. Only confirmed results count.',
    groups: L.groups.map((g) => ({ name: g.name, captain: g.captainName || undefined, members: g.members.map((m) => m.name) })),
    standings: L.standings.map((r) => ({ rank: r.rank, group: r.name, played: r.played, won: r.won, tied: r.tied, lost: r.lost, points: r.points, gamesWon: r.gamesWon, gamesLost: r.gamesLost, difference: r.diff, levelWithAnother: r.tieFlag || undefined })),
    matches: L.matches.map((m) => ({ number: m.no, stage: m.stage, round: m.round || undefined, date: m.date, time: m.start, endTime: m.end || undefined, court: m.court || 'not set',
      groupA: m.groupA.name, pairA: m.pairA.map((p) => p.name).join(' & ') || 'not set', groupB: m.groupB.name, pairB: m.pairB.map((p) => p.name).join(' & ') || 'not set',
      status: m.statusLabel, score: m.scoreA != null ? m.scoreA + '-' + m.scoreB : undefined })),
    final: L.final ? { groupA: L.final.groupA.name, groupB: L.final.groupB.name, pairA: L.final.pairA.map((p) => p.name).join(' & ') || 'not picked', pairB: L.final.pairB.map((p) => p.name).join(' & ') || 'not picked', winner: L.final.winner || undefined } : null,
    champion: L.champion ? L.champion.name : null,
    unresolvedNames: L.players.filter((p) => p.status === 'UNRESOLVED').map((p) => p.sourceName),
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
  '5. Events rank GROUPS only (see rankingRules). Never rank, score or compare individual players, even if asked; explain that events have no individual ranking.',
  '6. "problems" lists what the app\'s own checks found (clashes, missing results, missing assignments, delays). Use it for questions about conflicts or problems.',
].join('\n');
export function askMessage(f, question) {
  return 'Event facts (JSON):\n' + JSON.stringify(f) + '\n\nQuestion: ' + question;
}
