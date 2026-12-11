// events/changes.js - a revised document against the event as it stands (26by-1, phase 9 of the AI Events plan). Pure functions.
//
//   diff(current, draft, plan)                  every difference, one change each: event information, players added or removed,
//                                               accounts found, groups, rankings, partnerships (teams), matches added or removed,
//                                               match times, courts, players and groups. A change that would touch a match that
//                                               has been played (or is being played) is "locked": it cannot be accepted.
//   simulate(current, changes, accepted, ids)   the accepted changes applied to a copy of the event; returns the rows to write
//                                               (ops for the SQL function events_apply) and the problems the result would have
//                                               (for example a new match whose new team was rejected)
//
// Nothing is changed silently: the admin accepts or rejects every change, and only the accepted ones are written, in one
// transaction (supabase/52_events_apply.sql). current = { event, players (event_players rows), tournament, teams, groups,
// matches, meta (event_match_meta rows) } as stored; only group-stage matches are compared (a knockout is never in the document).

import { norm, AI_FIELDS } from './importer.js';
import { FIELDS, FIELD_LABEL, cleanEventFields } from './model.js';

const key = (s) => norm(s).trim();
const pairKey = (ids) => (ids || []).filter(Boolean).slice().sort().join('+');
export const played = (m) => ['FINISHED', 'LIVE'].includes(m.status) || (m.homeScore !== null && m.homeScore !== undefined) || (m.awayScore !== null && m.awayScore !== undefined);

export const KIND_LABEL = {
  EVENT_FIELD: 'Event information', PLAYER_ADDED: 'New player', PLAYER_REMOVED: 'Player removed', PLAYER_ACCOUNT: 'Player account found',
  GROUP_ADDED: 'New group', GROUP_REMOVED: 'Group removed', PLAYER_GROUP: 'Group changed', TEAM_GROUP: 'Group changed', RANKING: 'Ranking changed',
  TEAM_ADDED: 'New partnership', TEAM_REMOVED: 'Partnership removed', MATCH_ADDED: 'New match', MATCH_REMOVED: 'Match removed',
  MATCH_TIME: 'Match time changed', MATCH_COURT: 'Match court changed', MATCH_PLAYERS: 'Match players changed', MATCH_GROUP: 'Match group changed',
};
export const SECTION = { EVENT_FIELD: 'event', PLAYER_ADDED: 'players', PLAYER_REMOVED: 'players', PLAYER_ACCOUNT: 'players', GROUP_ADDED: 'groups', GROUP_REMOVED: 'groups',
  PLAYER_GROUP: 'groups', TEAM_GROUP: 'groups', RANKING: 'rankings', TEAM_ADDED: 'teams', TEAM_REMOVED: 'teams', MATCH_ADDED: 'matches', MATCH_REMOVED: 'matches',
  MATCH_TIME: 'schedule', MATCH_COURT: 'schedule', MATCH_PLAYERS: 'matches', MATCH_GROUP: 'matches' };
export const SECTION_LABEL = { event: 'Event information', players: 'Players', groups: 'Groups', rankings: 'Rankings', teams: 'Partnerships', matches: 'Matches', schedule: 'Times and courts' };

/** Every difference between the event (current, with names = Map playerId -> name and courts) and the revised document's plan. */
export function diff(C, draft, plan) {
  const nm = (pid) => (C.names && C.names.get(pid)) || pid;
  const changes = [], blocked = [];
  const add = (kind, k, item, from, to, data, locked) => changes.push({ key: kind + ':' + k, kind, label: KIND_LABEL[kind], section: SECTION[kind], item, from, to, data: data || {}, locked: locked || '' });
  const e = C.event, t = C.tournament, rotating = !!t && t.type === 'AMERICANO';

  // ---- the shape of the event must stay the same
  if (!t && plan.kind !== 'NONE') blocked.push('This event has no matches, but the revised document has groups or matches. Create a new event for it instead.');
  if (t && plan.kind === 'NONE' && C.matches.length) blocked.push('The revised document has no groups or matches. Removing every match is not done from a document; cancel or edit the event instead.');
  if (t && plan.kind !== 'NONE' && (plan.kind === 'ROTATING') !== rotating) blocked.push('The revised document plays ' + (plan.kind === 'ROTATING' ? 'with changing partners (Americano)' : 'in fixed pairs') + ', but the event ' + (rotating ? 'has changing partners' : 'has fixed pairs') + '. Create a new event for it instead.');

  // ---- event information: only the fields the revised document states
  const stated = Object.fromEntries(Object.entries((draft && draft.event) || {}).filter(([f]) => AI_FIELDS.includes(f) && FIELDS[f]));
  const { row } = cleanEventFields(stated, { partial: true, current: e });
  for (const [col, to] of Object.entries(row)) {
    const f = Object.keys(FIELDS).find((x) => FIELDS[x][0] === col);
    const from = e[col] == null ? (FIELDS[f][1] === 'int' ? null : '') : e[col];
    if (JSON.stringify(from) === JSON.stringify(to == null ? (FIELDS[f][1] === 'int' ? null : '') : to)) continue;
    add('EVENT_FIELD', f, FIELD_LABEL[f] || f, from, to, { col, value: to });
  }
  if (blocked.length) return { changes, blocked, rotating };

  // ---- players: the same account, or the same name for someone without an account
  const cur = C.players.filter((p) => p.status !== 'REMOVED');
  const used = new Set();
  const pairs = [];
  for (const p of plan.players) {
    let c = p.playerId ? cur.find((x) => !used.has(x.id) && x.player_id === p.playerId) : null;
    if (!c) c = cur.find((x) => !used.has(x.id) && !x.player_id && key(x.source_name) === key(p.name));
    if (c) used.add(c.id);
    pairs.push({ p, c });
  }
  const teamOfPlan = new Map(plan.teams.map((x) => [x.key, x]));
  const groupOfPlayer = (p) => (rotating ? (plan.groups.find((g) => g.entries.some((x) => x.refId === p.refId)) || {}).name || p.group : p.group);
  for (const { p, c } of pairs) {
    const who = p.playerId ? nm(p.playerId) : p.name;
    const g = groupOfPlayer(p) || '';
    if (!c) {
      add('PLAYER_ADDED', p.playerId ? 'a:' + p.playerId : 's:' + key(p.name), who, '', p.playerId ? 'Enrolled' + (g ? ' in ' + g : '') : 'No account yet (stays on the unresolved list)',
        { playerId: p.playerId, name: p.name, status: p.status, kind: p.kind, group: g, ranking: p.ranking, level: p.level });
      continue;
    }
    const id = c.player_id ? 'a:' + c.player_id : 's:' + key(c.source_name);
    if (!c.player_id && p.playerId) add('PLAYER_ACCOUNT', id, p.name, 'No account', nm(p.playerId), { epId: c.id, playerId: p.playerId, kind: p.kind, group: g });
    if (key(c.group_name) !== key(g) && (rotating || !t)) add('PLAYER_GROUP', id, who, c.group_name || 'No group', g || 'No group', { epId: c.id, playerId: c.player_id || p.playerId, from: c.group_name, to: g });
    if (String(c.ranking || '') !== String(p.ranking || '') && p.ranking) add('RANKING', id, who, c.ranking || 'None', p.ranking, { epId: c.id, to: p.ranking });
  }
  for (const c of cur) if (!used.has(c.id)) {
    const who = c.player_id ? nm(c.player_id) : c.source_name;
    const busy = c.player_id && C.matches.some((m) => played(m) && sidesOf(C, m).flat().includes(c.player_id));
    add('PLAYER_REMOVED', c.player_id ? 'a:' + c.player_id : 's:' + key(c.source_name), who, c.status === 'ENROLLED' ? 'Enrolled' : 'No account', 'Removed from the event',
      { epId: c.id, playerId: c.player_id || '' }, busy ? 'Has played in this event; the results stay, so the player stays too.' : '');
  }
  if (!t) return { changes, blocked, rotating };

  // ---- groups, by name
  for (const g of plan.groups) if (!C.groups.some((x) => key(x.name) === key(g.name))) add('GROUP_ADDED', key(g.name), g.name, '', 'New group', { name: g.name });
  const planGroupNames = plan.groups.length ? plan.groups.map((g) => key(g.name)) : (plan.matches.length ? ['matches'] : []);
  for (const g of C.groups) if (!planGroupNames.includes(key(g.name))) {
    const lock = C.matches.some((m) => m.groupId === g.id && played(m)) ? 'Matches in this group have been played.' : '';
    add('GROUP_REMOVED', key(g.name), g.name, 'Group', 'Removed', { groupId: g.id }, lock);
  }

  // ---- partnerships (fixed pairs): a team is its two accounts
  if (!rotating) {
    const curTeams = new Map(C.teams.map((x) => [pairKey(x.playerIds), x]));
    const groupOfTeam = (tm) => (C.groups.find((g) => (g.teamIds || []).includes(tm.id)) || {}).name || '';
    const seen = new Set();
    for (const tm of plan.teams) {
      const k = pairKey(tm.playerIds), complete = tm.playerIds.length && tm.playerIds.every(Boolean);
      const label = tm.names.join(' & ');
      if (complete && curTeams.has(k)) {
        seen.add(k);
        const ct = curTeams.get(k), from = groupOfTeam(ct);
        if (tm.group && key(from) !== key(tm.group)) add('TEAM_GROUP', k, label, from || 'No group', tm.group, { teamId: ct.id, to: tm.group });
        continue;
      }
      add('TEAM_ADDED', complete ? k : 'r:' + tm.names.map(key).sort().join('+'), label, '', 'New pair' + (tm.group ? ' in ' + tm.group : ''), { playerIds: tm.playerIds, group: tm.group, names: tm.names },
        complete ? '' : 'A member has no account yet. Match the player in step 4 first.');
    }
    for (const [k, ct] of curTeams) if (!seen.has(k)) {
      const lock = C.matches.some((m) => played(m) && (m.homeTeamId === ct.id || m.awayTeamId === ct.id)) ? 'This pair has played; its results stay.' : '';
      add('TEAM_REMOVED', k, ct.playerIds.map(nm).join(' & '), 'Pair' + (groupOfTeam(ct) ? ' in ' + groupOfTeam(ct) : ''), 'Removed', { teamId: ct.id }, lock);
    }
  }

  // ---- matches: by number when both have one, otherwise by who plays
  const pid = (ref) => (plan.players.find((p) => p.refId === ref) || {}).playerId || '';
  const planSides = (m) => (rotating ? [m.home.refs.map(pid), m.away.refs.map(pid)] : [m.home.team ? m.home.team.playerIds : [], m.away.team ? m.away.team.playerIds : []]);
  const sidesKey = (a, b) => [pairKey(a), pairKey(b)].sort().join(' v ');
  const curMeta = new Map((C.meta || []).map((x) => [x.match_id, x]));
  const curList = C.matches.map((m) => ({ m, no: (curMeta.get(m.id) || {}).match_no || '', sides: sidesOf(C, m) }));
  const takenM = new Set();
  const courtName = (cid) => (C.courts.find((x) => x.id === cid) || {}).name || (cid ? cid : 'No court');
  const groupName = (gid) => (C.groups.find((x) => x.id === gid) || {}).name || '';
  const sidesText = (s) => s.map((x) => x.map(nm).join(' & ') || '?').join(' v ');
  for (const pm of plan.matches) {
    const ps = planSides(pm), complete = ps.every((s) => s.length && s.every(Boolean));
    let c = pm.number ? curList.find((x) => !takenM.has(x.m.id) && x.no && key(x.no) === key(pm.number)) : null;
    if (!c && complete) c = curList.find((x) => !takenM.has(x.m.id) && (!x.no || !pm.number) && sidesKey(x.sides[0], x.sides[1]) === sidesKey(ps[0], ps[1]));
    const label = 'Match ' + (pm.number || pm.index + 1);
    if (!c) {
      const why = !complete ? 'A player in this match has no account yet. Match the player in step 4 first.' : pm.court && !pm.courtId ? 'Pick the app court for "' + pm.court + '" in step 5 first.' : '';
      add('MATCH_ADDED', pm.number ? 'n:' + key(pm.number) : 's:' + sidesKey(ps[0], ps[1]), label, '', sidesText(ps) + (pm.date ? ', ' + pm.date : '') + (pm.time ? ' ' + pm.time : '') + (pm.court ? ', ' + pm.court : ''),
        { number: pm.number, group: pm.group, date: pm.date, time: pm.time, endTime: pm.endTime, courtId: pm.courtId, home: ps[0], away: ps[1], round: parseInt(pm.round, 10) || 0, format: pm.format, notes: pm.notes, quote: pm.quote }, why);
      continue;
    }
    takenM.add(c.m.id);
    const id = c.m.id, mk = c.no ? 'n:' + key(c.no) : 'id:' + id, lock = played(c.m) ? 'This match has been played; it is not changed.' : '';
    const endNow = (curMeta.get(id) || {}).end_time || '';
    const nd = pm.date || c.m.date, nt = pm.time || c.m.time, ne = pm.endTime || endNow;      // only what the document states replaces a value
    if (nd !== c.m.date || nt !== c.m.time || ne !== endNow)
      add('MATCH_TIME', mk, label, [c.m.date, c.m.time + (endNow ? '-' + endNow : '')].filter(Boolean).join(' ') || 'Not set', [nd, nt + (ne ? '-' + ne : '')].filter(Boolean).join(' ') || 'Not set',
        { matchId: id, date: nd, time: nt, endTime: ne }, lock);
    if (pm.court && c.m.courtId !== pm.courtId) add('MATCH_COURT', mk, label, courtName(c.m.courtId), pm.courtId ? courtName(pm.courtId) : pm.court, { matchId: id, courtId: pm.courtId },
      lock || (!pm.courtId ? 'Pick the app court for "' + pm.court + '" in step 5 first.' : ''));
    if (complete && sidesKey(c.sides[0], c.sides[1]) !== sidesKey(ps[0], ps[1])) add('MATCH_PLAYERS', mk, label, sidesText(c.sides), sidesText(ps), { matchId: id, home: ps[0], away: ps[1] }, lock);
    if (pm.group && key(groupName(c.m.groupId)) !== key(pm.group)) add('MATCH_GROUP', mk, label, groupName(c.m.groupId) || 'No group', pm.group, { matchId: id, group: pm.group }, lock);
  }
  for (const c of curList) if (!takenM.has(c.m.id)) {
    add('MATCH_REMOVED', c.no ? 'n:' + key(c.no) : 'id:' + c.m.id, 'Match ' + (c.no || C.matches.indexOf(c.m) + 1), sidesText(c.sides) + (c.m.date ? ', ' + c.m.date : '') + (c.m.time ? ' ' + c.m.time : ''), 'Removed',
      { matchId: c.m.id }, played(c.m) ? 'This match has been played; its result stays.' : '');
  }
  return { changes, blocked, rotating };
}

/** The accounts on each side of a stored match. */
export function sidesOf(C, m) {
  const team = (id) => (C.teams.find((x) => x.id === id) || {}).playerIds || [];
  return [m.homeTeamId ? team(m.homeTeamId) : m.homePlayerIds || [], m.awayTeamId ? team(m.awayTeamId) : m.awayPlayerIds || []];
}

const ORDER = ['EVENT_FIELD', 'GROUP_ADDED', 'PLAYER_ACCOUNT', 'PLAYER_ADDED', 'TEAM_ADDED', 'PLAYER_GROUP', 'TEAM_GROUP', 'RANKING', 'MATCH_ADDED', 'MATCH_PLAYERS', 'MATCH_GROUP', 'MATCH_TIME', 'MATCH_COURT',
  'MATCH_REMOVED', 'TEAM_REMOVED', 'PLAYER_REMOVED', 'GROUP_REMOVED'];

/**
 * The accepted changes applied to a copy of the event. ids = { newId(prefix), today }.
 * Returns { ops: [{ op: insert|update|delete, table, id, row }], errors: [message], applied: [keys] }.
 */
export function simulate(C, changes, accepted, { newId, today = '' }) {
  const acc = new Set(accepted || []);
  const S = {
    event: Object.assign({}, C.event),
    event_players: new Map(C.players.map((x) => [x.id, clone(x)])),
    teams: new Map(C.teams.map((x) => [x.id, clone(x)])),
    groups: new Map(C.groups.map((x) => [x.id, clone(x)])),
    matches: new Map(C.matches.map((x) => [x.id, clone(x)])),
    event_match_meta: new Map((C.meta || []).map((x) => [x.match_id, clone(x)])),
  };
  const errors = [];
  const t = C.tournament, rotating = !!t && t.type === 'AMERICANO';
  const groupByName = (n) => [...S.groups.values()].find((g) => key(g.name) === key(n)) || (!n && S.groups.size === 1 ? [...S.groups.values()][0] : null);
  const removeFromGroups = (col, id) => { for (const g of S.groups.values()) if ((g[col] || []).includes(id)) g[col] = g[col].filter((x) => x !== id); };
  const soloTeam = (pid) => [...S.teams.values()].find((x) => x.playerIds.length === 1 && x.playerIds[0] === pid);
  const joinTournament = (pid, gname, label) => {      // an Americano: the player's own one-player entry, and their group
    if (!t || !rotating || !pid) return;
    if (!soloTeam(pid)) { const id = newId('tm'); S.teams.set(id, { id, tournamentId: t.id, playerIds: [pid], enrolledOn: today }); }
    removeFromGroups('playerIds', pid);
    if (gname) { const g = groupByName(gname); if (g) g.playerIds = g.playerIds.concat(pid); else errors.push(label + ': the group ' + gname + ' does not exist. Accept the new group too.'); }
  };
  const teamFor = (ids, label) => {
    const k = pairKey(ids), tm = [...S.teams.values()].find((x) => pairKey(x.playerIds) === k);
    if (!tm) errors.push(label + ' needs the pair ' + ids.map((x) => (C.names && C.names.get(x)) || x).join(' & ') + ', which is not in the event. Accept that new pair too.');
    return tm ? tm.id : '';
  };
  const byKey = new Map(changes.map((c) => [c.key, c]));
  const list = [...acc].map((k) => byKey.get(k)).filter(Boolean).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  for (const c of list) {
    if (c.locked) { errors.push(c.item + ': ' + c.locked); continue; }
    const d = c.data;
    switch (c.kind) {
      case 'EVENT_FIELD': S.event[d.col] = d.value; break;
      case 'GROUP_ADDED': { const id = newId('g'); S.groups.set(id, { id, tournamentId: t.id, name: d.name, teamIds: [], playerIds: [] }); break; }
      case 'GROUP_REMOVED': S.groups.delete(d.groupId); break;
      case 'PLAYER_ADDED': {
        const old = d.playerId ? [...S.event_players.values()].find((x) => x.player_id === d.playerId) : null;      // removed earlier: comes back
        const row = { player_id: d.playerId || null, source_name: d.name, status: d.playerId ? 'ENROLLED' : 'UNRESOLVED', match_kind: d.kind || 'MATCHED', group_name: d.group || '', ranking: d.ranking || '', level: d.level || '' };
        if (old) Object.assign(old, row); else { const id = newId('ep'); S.event_players.set(id, Object.assign({ id, event_id: S.event.id, team_id: '', squad_id: '' }, row)); }
        joinTournament(d.playerId, d.group, c.item);
        break;
      }
      case 'PLAYER_ACCOUNT': {
        const ep = S.event_players.get(d.epId);
        if ([...S.event_players.values()].some((x) => x !== ep && x.player_id === d.playerId)) { errors.push(c.item + ': that account is already in the event.'); break; }
        Object.assign(ep, { player_id: d.playerId, status: 'ENROLLED', match_kind: d.kind || 'CONFIRMED' });
        joinTournament(d.playerId, d.group || ep.group_name, c.item);
        break;
      }
      case 'PLAYER_GROUP': { const ep = S.event_players.get(d.epId); ep.group_name = d.to || ''; if (rotating && ep.player_id && ep.status === 'ENROLLED') joinTournament(ep.player_id, d.to, c.item); break; }
      case 'RANKING': S.event_players.get(d.epId).ranking = d.to; break;
      case 'PLAYER_REMOVED': {
        const ep = S.event_players.get(d.epId); ep.status = 'REMOVED';
        if (rotating && ep.player_id) { removeFromGroups('playerIds', ep.player_id); const st = soloTeam(ep.player_id); if (st) S.teams.delete(st.id); }
        break;
      }
      case 'TEAM_ADDED': {
        const id = newId('tm'); S.teams.set(id, { id, tournamentId: t.id, playerIds: d.playerIds.slice(), enrolledOn: today });
        if (d.group) { const g = groupByName(d.group); if (g) g.teamIds = g.teamIds.concat(id); else errors.push(c.item + ': the group ' + d.group + ' does not exist. Accept the new group too.'); }
        break;
      }
      case 'TEAM_GROUP': { removeFromGroups('teamIds', d.teamId); const g = groupByName(d.to); if (g) g.teamIds = g.teamIds.concat(d.teamId); else errors.push(c.item + ': the group ' + d.to + ' does not exist. Accept the new group too.'); break; }
      case 'TEAM_REMOVED': S.teams.delete(d.teamId); removeFromGroups('teamIds', d.teamId); break;
      case 'MATCH_ADDED': {
        const g = groupByName(d.group);
        if (!g) { errors.push(c.item + ': the group ' + (d.group || '') + ' does not exist. Accept the new group too.'); break; }
        const id = newId('m'), slot = [...S.matches.values()].reduce((n, m) => Math.max(n, Number(m.slot) || 0), -1) + 1;
        S.matches.set(id, { id, tournamentId: t.id, stage: 'GROUP', groupId: g.id, slot, round: d.round || 0,
          homeTeamId: rotating ? '' : teamFor(d.home, c.item), awayTeamId: rotating ? '' : teamFor(d.away, c.item),
          homePlayerIds: rotating ? d.home.slice() : [], awayPlayerIds: rotating ? d.away.slice() : [],
          date: d.date || '', time: d.time || '', courtId: d.courtId || '', homeScore: null, awayScore: null, status: 'NOT_STARTED' });
        S.event_match_meta.set(id, { match_id: id, event_id: S.event.id, match_no: d.number || '', end_time: d.endTime || '', format: d.format || '', notes: d.notes || '', source_line: d.quote || '' });
        break;
      }
      case 'MATCH_TIME': {
        const m = S.matches.get(d.matchId); m.date = d.date; m.time = d.time;
        const mm = S.event_match_meta.get(d.matchId);
        if (mm) mm.end_time = d.endTime || ''; else if (d.endTime) S.event_match_meta.set(d.matchId, { match_id: d.matchId, event_id: S.event.id, match_no: '', end_time: d.endTime, format: '', notes: '', source_line: '' });
        break;
      }
      case 'MATCH_COURT': S.matches.get(d.matchId).courtId = d.courtId; break;
      case 'MATCH_PLAYERS': {
        const m = S.matches.get(d.matchId);
        if (rotating) { m.homePlayerIds = d.home.slice(); m.awayPlayerIds = d.away.slice(); }
        else { m.homeTeamId = teamFor(d.home, c.item); m.awayTeamId = teamFor(d.away, c.item); }
        break;
      }
      case 'MATCH_GROUP': { const g = groupByName(d.group); if (g) S.matches.get(d.matchId).groupId = g.id; else errors.push(c.item + ': the group ' + d.group + ' does not exist. Accept the new group too.'); break; }
      case 'MATCH_REMOVED': S.matches.delete(d.matchId); S.event_match_meta.delete(d.matchId); break;
    }
  }

  // ---- the result must hold together
  const enrolled = new Set([...S.event_players.values()].filter((x) => x.status === 'ENROLLED').map((x) => x.player_id));
  const gone = new Set(C.players.filter((x) => x.status === 'ENROLLED' && x.player_id && !enrolled.has(x.player_id)).map((x) => x.player_id));
  const mLabel = (m) => 'Match ' + ((S.event_match_meta.get(m.id) || {}).match_no || '');
  for (const m of S.matches.values()) {
    if (played(m)) continue;
    if (m.groupId && !S.groups.has(m.groupId)) errors.push(mLabel(m) + ' is in a group that would be removed. Remove or move the match too.');
    if (!rotating) for (const side of ['homeTeamId', 'awayTeamId']) if (m[side] && !S.teams.has(m[side])) errors.push(mLabel(m) + ' is played by a pair that would be removed. Remove or change the match too.');
    if (rotating) for (const p of m.homePlayerIds.concat(m.awayPlayerIds)) if (gone.has(p)) errors.push(mLabel(m) + ': ' + ((C.names && C.names.get(p)) || p) + ' would no longer be in the event. Remove or change the match too.');
  }
  if (!rotating) for (const tm of S.teams.values()) if (tm.playerIds.some((p) => gone.has(p))) errors.push('The pair ' + tm.playerIds.map((x) => (C.names && C.names.get(x)) || x).join(' & ') + ' has a player who would no longer be in the event. Remove the pair too.');
  const inGroup = new Map();
  for (const g of S.groups.values()) for (const id of (rotating ? g.playerIds : g.teamIds)) { if (inGroup.has(id)) errors.push(((C.names && C.names.get(id)) || 'A pair') + ' would be in two groups.'); inGroup.set(id, g.id); }
  cleanEventFields({}, { partial: true, current: S.event }).errors.forEach((x) => errors.push(x.message));      // the event's dates and times still fit together

  // ---- fixed pairs: each player's team on the event's list follows the teams
  if (!rotating && t) for (const ep of S.event_players.values()) {
    if (!ep.player_id) continue;
    const tm = [...S.teams.values()].find((x) => x.playerIds.includes(ep.player_id));
    ep.team_id = tm ? tm.id : '';
    if (tm) { const g = [...S.groups.values()].find((x) => x.teamIds.includes(tm.id)); if (g && ep.status === 'ENROLLED') ep.group_name = g.name; }
  }

  // ---- rows to write: compare the copy with what is stored
  const ops = [];
  const before = { event_players: new Map(C.players.map((x) => [x.id, x])), teams: new Map(C.teams.map((x) => [x.id, x])), groups: new Map(C.groups.map((x) => [x.id, x])),
    matches: new Map(C.matches.map((x) => [x.id, x])), event_match_meta: new Map((C.meta || []).map((x) => [x.match_id, x])) };
  for (const table of ['event_match_meta', 'matches', 'teams', 'groups']) for (const [id] of before[table]) if (!S[table].has(id)) ops.push({ op: 'delete', table, id });
  for (const table of ['groups', 'teams', 'matches', 'event_match_meta', 'event_players']) for (const [id, row] of S[table]) {
    const old = before[table].get(id);
    if (!old) { ops.push({ op: 'insert', table, id, row }); continue; }
    const set = {};
    for (const [k, v] of Object.entries(row)) if (JSON.stringify(v) !== JSON.stringify(old[k])) set[k] = v;
    if (Object.keys(set).length) ops.push({ op: 'update', table, id, row: set });
  }
  const evSet = {};
  for (const [k, v] of Object.entries(S.event)) if (JSON.stringify(v) !== JSON.stringify(C.event[k])) evSet[k] = v;
  if (Object.keys(evSet).length) ops.push({ op: 'update', table: 'events', id: C.event.id, row: evSet });
  return { ops, errors: [...new Set(errors)], applied: list.map((c) => c.key) };
}

function clone(x) { return JSON.parse(JSON.stringify(x)); }

/** Short totals for the screen and the audit log. */
export function summary(changes) {
  const bySection = {};
  for (const c of changes) bySection[c.section] = (bySection[c.section] || 0) + 1;
  return { total: changes.length, locked: changes.filter((c) => c.locked).length, bySection };
}
