// events/changes.js - a revised document against the event as it stands (26by-1; 26ca-1: on the event's own tables). Pure functions.
//
//   diff(current, draft, plan)                  every difference, one change each: event information, players added or removed,
//                                               accounts found, groups added or removed, group members and captains, matches added
//                                               or removed, match times, courts and pairs. A change that would touch a match that
//                                               has been played (or is being played) is "locked": it cannot be accepted.
//   simulate(current, changes, accepted, ids)   the accepted changes applied to a copy of the event; returns the operations for
//                                               the SQL function events_write and the problems the result would have
//
// Nothing is changed silently: the admin accepts or rejects every change, and only the accepted ones are written, in one
// transaction. current = { event, players (event_players), groups (event_groups), members (event_group_members),
// matches (event_matches with players), courts (app courts), names (Map playerId -> name) }. Only group matches are compared.

import { norm, AI_FIELDS } from './importer.js';
import { FIELDS, FIELD_LABEL, cleanEventFields } from './model.js';

const key = (s) => norm(s).trim();
const pairKey = (ids) => (ids || []).filter(Boolean).slice().sort().join('+');
export const played = (m) => ['PLAYED', 'CONFIRMED', 'LIVE'].includes(m.status) || m.score_a != null;
export const sidesOf = (m) => [(m.players || []).filter((s) => s.side === 'A').map((s) => s.player_id), (m.players || []).filter((s) => s.side === 'B').map((s) => s.player_id)];

export const KIND_LABEL = {
  EVENT_FIELD: 'Event information', PLAYER_ADDED: 'New player', PLAYER_REMOVED: 'Player removed', PLAYER_ACCOUNT: 'Player account found',
  GROUP_ADDED: 'New group', GROUP_REMOVED: 'Group removed', MEMBER_GROUP: 'Group changed', CAPTAIN: 'Captain changed',
  MATCH_ADDED: 'New match', MATCH_REMOVED: 'Match removed', MATCH_TIME: 'Match time changed', MATCH_COURT: 'Match court changed', MATCH_PLAYERS: 'Match pairs changed',
};
export const SECTION = { EVENT_FIELD: 'event', PLAYER_ADDED: 'players', PLAYER_REMOVED: 'players', PLAYER_ACCOUNT: 'players', GROUP_ADDED: 'groups', GROUP_REMOVED: 'groups',
  MEMBER_GROUP: 'groups', CAPTAIN: 'groups', MATCH_ADDED: 'matches', MATCH_REMOVED: 'matches', MATCH_TIME: 'schedule', MATCH_COURT: 'schedule', MATCH_PLAYERS: 'matches' };
export const SECTION_LABEL = { event: 'Event information', players: 'Players', groups: 'Groups and members', matches: 'Matches', schedule: 'Times and courts' };

/** Every difference between the event (C) and the revised document's plan. */
export function diff(C, draft, plan) {
  const nm = (pid) => (C.names && C.names.get(pid)) || pid;
  const changes = [], blocked = [];
  const add = (kind, k, item, from, to, data, locked) => changes.push({ key: kind + ':' + k, kind, label: KIND_LABEL[kind], section: SECTION[kind], item, from, to, data: data || {}, locked: locked || '' });
  const e = C.event;
  const groupMatches = (C.matches || []).filter((m) => m.stage !== 'FINAL');
  if (plan.kind === 'NONE' && groupMatches.length) blocked.push('The revised document has no groups or matches. Removing every match is not done from a document; cancel or edit the event instead.');

  // ---- event information: only the fields the revised document states
  const stated = Object.fromEntries(Object.entries((draft && draft.event) || {}).filter(([f]) => AI_FIELDS.includes(f) && FIELDS[f]));
  const { row } = cleanEventFields(stated, { partial: true, current: e });
  for (const [col, to] of Object.entries(row)) {
    const f = Object.keys(FIELDS).find((x) => FIELDS[x][0] === col);
    const from = e[col] == null ? (FIELDS[f][1] === 'int' ? null : '') : e[col];
    if (JSON.stringify(from) === JSON.stringify(to == null ? (FIELDS[f][1] === 'int' ? null : '') : to)) continue;
    add('EVENT_FIELD', f, FIELD_LABEL[f] || f, from, to, { col, value: to });
  }
  // 26cb: a revised document that hides rounds from players turns the event's setting on (it never turns it off)
  if (draft && draft.event && draft.event.hideRounds === 'YES' && !(e.settings && e.settings.hideRounds === true))
    add('EVENT_FIELD', 'hideRounds', FIELD_LABEL.hideRounds, 'Off', 'On', { col: 'settings', value: Object.assign({}, e.settings || {}, { hideRounds: true }) });
  if (blocked.length) return { changes, blocked };

  const playedFor = (pid) => groupMatches.filter((m) => played(m) && sidesOf(m).flat().includes(pid));
  // ---- players (event_players): the same account, or the same name for someone without an account
  const cur = C.players.filter((p) => p.status !== 'REMOVED');
  const used = new Set(), pairs = [];
  for (const p of plan.players) {
    let c = p.playerId ? cur.find((x) => !used.has(x.id) && x.player_id === p.playerId) : null;
    if (!c) c = cur.find((x) => !used.has(x.id) && !x.player_id && key(x.source_name) === key(p.name));
    if (c) used.add(c.id);
    pairs.push({ p, c });
  }
  for (const { p, c } of pairs) {
    const who = p.playerId ? nm(p.playerId) : p.name;
    if (!c) { add('PLAYER_ADDED', p.playerId ? 'a:' + p.playerId : 's:' + key(p.name), who, '', p.playerId ? 'Enrolled' + (p.group ? ' in ' + p.group : '') : 'No account yet (stays on the unresolved list)', { playerId: p.playerId, name: p.name, status: p.status, kind: p.kind, group: p.group, level: p.level }); continue; }
    if (!c.player_id && p.playerId) add('PLAYER_ACCOUNT', 's:' + key(c.source_name), p.name, 'No account', nm(p.playerId), { epId: c.id, playerId: p.playerId, kind: p.kind, group: p.group });
  }
  for (const c of cur) if (!used.has(c.id)) {
    const who = c.player_id ? nm(c.player_id) : c.source_name;
    add('PLAYER_REMOVED', c.player_id ? 'a:' + c.player_id : 's:' + key(c.source_name), who, c.status === 'ENROLLED' ? 'Enrolled' : 'No account', 'Removed from the event',
      { epId: c.id, playerId: c.player_id || '' }, c.player_id && playedFor(c.player_id).length ? 'Has played in this event; the results stay, so the player stays too.' : '');
  }

  // ---- groups, by name
  const gname = new Map(C.groups.map((g) => [g.id, g.name]));
  const curGroupByKey = new Map(C.groups.map((g) => [key(g.name), g]));
  for (const g of plan.groups) if (!curGroupByKey.has(key(g.name))) add('GROUP_ADDED', key(g.name), g.name, '', 'New group', { name: g.name });
  for (const g of C.groups) if (!plan.groups.some((x) => key(x.name) === key(g.name))) {
    add('GROUP_REMOVED', key(g.name), g.name, 'Group', 'Removed', { groupId: g.id }, groupMatches.some((m) => played(m) && (m.group_a_id === g.id || m.group_b_id === g.id)) ? 'Matches of this group have been played.' : '');
  }

  // ---- members: which group each account is in, and the captains
  const curGroupOf = new Map(C.members.map((m) => [m.player_id, m.group_id]));
  const planGroupOf = new Map();
  for (const g of plan.groups) for (const x of g.entries) if (x.playerId && !planGroupOf.has(x.playerId)) planGroupOf.set(x.playerId, g.name);
  for (const pid of new Set([...curGroupOf.keys(), ...planGroupOf.keys()])) {
    const from = curGroupOf.has(pid) ? gname.get(curGroupOf.get(pid)) : '', to = planGroupOf.get(pid) || '';
    if (key(from) === key(to)) continue;
    const lock = from && playedFor(pid).length ? nm(pid) + ' has played for ' + from + '; the results stay with the group, so the player stays too.' : '';
    add('MEMBER_GROUP', 'a:' + pid, nm(pid), from || 'No group', to || 'No group', { playerId: pid, from, to }, lock);
  }
  for (const g of plan.groups) {
    const c = curGroupByKey.get(key(g.name));
    if (c && g.captainId && g.captainId !== c.captain_id) add('CAPTAIN', key(g.name), g.name, c.captain_id ? nm(c.captain_id) : 'None', nm(g.captainId), { group: g.name, playerId: g.captainId });
  }

  // ---- matches: by number, then by the same groups and pairs, then by the same groups and time
  const pidOf = (refId) => (plan.players.find((p) => p.refId === refId) || {}).playerId || '';
  const gnameOfKey = new Map(plan.groups.map((g) => [g.key, g.name]));
  const planM = plan.matches.map((m) => ({ m, ga: gnameOfKey.get(m.groupA) || '', gb: gnameOfKey.get(m.groupB) || '', a: m.home.refs.map(pidOf), b: m.away.refs.map(pidOf), no: parseInt(m.number, 10) || 0 }));
  const curM = groupMatches.filter((m) => m.stage === 'GROUP' && m.status !== 'CANCELLED');      // 26ct: knockout matches are not in a document's match list
  const sameGroups = (x, m) => [key(x.ga), key(x.gb)].sort().join('|') === [key(gname.get(m.group_a_id)), key(gname.get(m.group_b_id))].sort().join('|');
  const taken = new Set(), link = new Map();
  const tryLink = (test) => planM.forEach((x, i) => { if (link.has(i)) return; const m = curM.find((y) => !taken.has(y.id) && test(x, y)); if (m) { taken.add(m.id); link.set(i, m); } });
  tryLink((x, m) => x.no && x.no === m.match_no && sameGroups(x, m));
  tryLink((x, m) => sameGroups(x, m) && pairKey(x.a.concat(x.b)) && pairKey(x.a.concat(x.b)) === pairKey(sidesOf(m).flat()));
  tryLink((x, m) => sameGroups(x, m) && x.m.date === m.match_date && x.m.time === m.start_time && !!x.m.time);
  const label = (m) => 'Match ' + m.match_no + ' (' + (gname.get(m.group_a_id) || '?') + ' v ' + (gname.get(m.group_b_id) || '?') + ')';
  const courtName = (id) => ((C.courts || []).find((c) => c.id === id) || {}).name || '';
  planM.forEach((x, i) => {
    const m = link.get(i);
    if (!m) {
      add('MATCH_ADDED', 'p' + x.m.index, x.m.label + ' (' + x.ga + ' v ' + x.gb + ')', '', [x.m.date, x.m.time, courtName(x.m.courtId) || x.m.court].filter(Boolean).join(' ') || 'No time yet',
        { index: x.m.index, number: x.no, groupA: x.ga, groupB: x.gb, date: x.m.date, time: x.m.time, endTime: x.m.endTime, courtId: x.m.courtId, home: x.a, away: x.b, round: x.m.round, notes: x.m.notes, quote: x.m.quote });
      return;
    }
    const lock = played(m) ? 'This match has been played.' : '';
    // the document's side A may be the event's side B
    const flip = key(x.ga) !== key(gname.get(m.group_a_id));
    const pa = flip ? x.b : x.a, pb = flip ? x.a : x.b;
    if (x.m.date !== m.match_date || x.m.time !== m.start_time || (x.m.endTime || '') !== (m.end_time || '')) add('MATCH_TIME', m.id, label(m), [m.match_date, m.start_time].filter(Boolean).join(' ') || 'Not set', [x.m.date, x.m.time].filter(Boolean).join(' ') || 'Not set', { matchId: m.id, date: x.m.date, time: x.m.time, endTime: x.m.endTime || '' }, lock);
    if (x.m.courtId && x.m.courtId !== m.court_id) add('MATCH_COURT', m.id, label(m), courtName(m.court_id) || 'No court', courtName(x.m.courtId), { matchId: m.id, courtId: x.m.courtId }, lock);
    const [ca, cb] = sidesOf(m);
    const full = (p) => p.length === 2 && p.every(Boolean);
    if ((full(pa) && pairKey(pa) !== pairKey(ca)) || (full(pb) && pairKey(pb) !== pairKey(cb))) {
      add('MATCH_PLAYERS', m.id, label(m), ca.map(nm).join(' & ') + ' v ' + cb.map(nm).join(' & '), (full(pa) ? pa : ca).map(nm).join(' & ') + ' v ' + (full(pb) ? pb : cb).map(nm).join(' & '),
        { matchId: m.id, home: full(pa) ? pa : ca, away: full(pb) ? pb : cb }, lock);
    }
  });
  for (const m of curM) if (!taken.has(m.id)) add('MATCH_REMOVED', m.id, label(m), 'Scheduled', 'Removed', { matchId: m.id }, played(m) ? 'This match has been played.' : '');
  return { changes, blocked };
}

/**
 * The accepted changes applied to a copy. ids = { newId(prefix) }. Returns { ops, errors, applied } where ops are events_write
 * operations in an order the database accepts (new groups first, removed groups last) and errors are what the result would
 * break (a pair that is not in its group, a match of a removed group, ...). Locked changes are never applied.
 */
export function simulate(C, changes, accepted, { newId }) {
  const acc = new Set(accepted || []), errors = [], applied = [];
  const groups = new Map(C.groups.map((g) => [g.id, Object.assign({}, g)]));
  const byName = (n) => [...groups.values()].find((g) => key(g.name) === key(n));
  const members = new Map(C.members.map((m) => [m.player_id, m.group_id]));
  const matches = new Map(C.matches.filter((m) => m.stage !== 'FINAL').map((m) => [m.id, Object.assign({}, m, { players: (m.players || []).slice() })]));
  const nm = (pid) => (C.names && C.names.get(pid)) || pid;
  const head = [], groupAdds = [], playerOps = [], memberOps = [], matchDel = [], matchUpd = [], matchAdd = [], memberDel = [], groupDel = [], captainOps = [];
  let nextNo = Math.max(0, ...C.matches.map((m) => m.match_no || 0));
  const fixtures = (C.fixtures || []).slice();
  for (const c of changes) if (acc.has(c.key) && c.locked) errors.push(c.item + ': ' + c.locked);      // a played match never changes
  const ordered = changes.filter((c) => acc.has(c.key) && !c.locked);
  const kindOrder = ['EVENT_FIELD', 'GROUP_ADDED', 'PLAYER_ADDED', 'PLAYER_ACCOUNT', 'MEMBER_GROUP', 'CAPTAIN', 'MATCH_REMOVED', 'MATCH_TIME', 'MATCH_COURT', 'MATCH_PLAYERS', 'MATCH_ADDED', 'PLAYER_REMOVED', 'GROUP_REMOVED'];
  ordered.sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind));
  for (const c of ordered) {
    const d = c.data || {};
    switch (c.kind) {
      case 'EVENT_FIELD': head.push({ op: 'update', table: 'events', row: { [d.col]: d.value } }); break;
      case 'GROUP_ADDED': { const id = newId('eg'); groups.set(id, { id, name: d.name, captain_id: '' }); groupAdds.push({ op: 'insert', table: 'event_groups', row: { id, name: String(d.name).slice(0, 60), sort: groups.size } }); break; }
      case 'PLAYER_ADDED': playerOps.push({ op: 'insert', table: 'event_players', row: { id: newId('ep'), player_id: d.playerId || null, source_name: d.name, status: d.playerId ? 'ENROLLED' : 'UNRESOLVED', match_kind: d.kind || 'MATCHED', group_name: d.group || '', level: d.level || '' } }); break;
      case 'PLAYER_ACCOUNT': playerOps.push({ op: 'update', table: 'event_players', key: { id: d.epId }, row: { player_id: d.playerId, status: 'ENROLLED', match_kind: d.kind || 'MATCHED', group_name: d.group || '' } }); break;
      case 'PLAYER_REMOVED':
        playerOps.push({ op: 'update', table: 'event_players', key: { id: d.epId }, row: { status: 'REMOVED', group_name: '' } });
        if (d.playerId && members.has(d.playerId)) errors.push(nm(d.playerId) + ' would leave the event but stay in ' + ((groups.get(members.get(d.playerId)) || {}).name || 'a group') + '. Accept the group change too.');
        break;
      case 'MEMBER_GROUP': {
        const to = d.to ? byName(d.to) : null;
        if (d.to && !to) { errors.push(nm(d.playerId) + ' would join ' + d.to + ', but that group is not accepted.'); break; }
        if (members.has(d.playerId) && to) { memberOps.push({ op: 'update', table: 'event_group_members', key: { player_id: d.playerId }, row: { group_id: to.id } }); members.set(d.playerId, to.id); }
        else if (to) { memberOps.push({ op: 'insert', table: 'event_group_members', row: { group_id: to.id, player_id: d.playerId } }); members.set(d.playerId, to.id); }
        else if (members.has(d.playerId)) { memberDel.push({ op: 'delete', table: 'event_group_members', key: { player_id: d.playerId } }); members.delete(d.playerId); }
        break;
      }
      case 'CAPTAIN': { const g = byName(d.group); if (g) { captainOps.push({ op: 'update', table: 'event_groups', key: { id: g.id }, row: { captain_id: d.playerId } }); g.captain_id = d.playerId; } break; }
      case 'MATCH_REMOVED': matchDel.push({ op: 'delete', table: 'event_matches', key: { id: d.matchId } }); matches.delete(d.matchId); break;
      case 'MATCH_TIME': { const m = matches.get(d.matchId); if (m) { m.match_date = d.date; m.start_time = d.time; m.end_time = d.endTime; matchUpd.push({ op: 'update', table: 'event_matches', key: { id: m.id }, row: { match_date: d.date || '', start_time: d.time || '', end_time: d.endTime || '', version: (m.version || 1) + 1 } }); } break; }
      case 'MATCH_COURT': { const m = matches.get(d.matchId); if (m) { m.court_id = d.courtId; matchUpd.push({ op: 'update', table: 'event_matches', key: { id: m.id }, row: { court_id: d.courtId || '' } }); } break; }
      case 'MATCH_PLAYERS': {
        const m = matches.get(d.matchId); if (!m) break;
        m.players.forEach((s) => matchUpd.push({ op: 'delete', table: 'event_match_players', key: { match_id: m.id, side: s.side, slot: s.slot } }));
        m.players = [];
        (d.home || []).forEach((pid, i) => m.players.push({ side: 'A', slot: i + 1, player_id: pid, group_id: m.group_a_id }));
        (d.away || []).forEach((pid, i) => m.players.push({ side: 'B', slot: i + 1, player_id: pid, group_id: m.group_b_id }));
        m.players.forEach((s) => matchUpd.push({ op: 'insert', table: 'event_match_players', row: Object.assign({ match_id: m.id }, s) }));
        break;
      }
      case 'MATCH_ADDED': {
        const ga = byName(d.groupA), gb = byName(d.groupB);
        if (!ga || !gb) { errors.push(c.item + ' is played by a group that is not in the event (accept the new group too).'); break; }
        const id = newId('em'); nextNo++;
        let fx = fixtures.find((f) => [f.group_a_id, f.group_b_id].sort().join() === [ga.id, gb.id].sort().join() && !f.round_id);
        if (!fx) { fx = { id: newId('ef'), round_id: '', group_a_id: ga.id, group_b_id: gb.id }; fixtures.push(fx); matchAdd.push({ op: 'insert', table: 'event_fixtures', row: fx }); }
        const m = { id, stage: 'GROUP', match_no: d.number || nextNo, group_a_id: ga.id, group_b_id: gb.id, match_date: d.date || '', start_time: d.time || '', end_time: d.endTime || '', court_id: d.courtId || '', status: 'SCHEDULED', players: [] };
        const full = (p) => p && p.length === 2 && p.every(Boolean);
        if (full(d.home)) d.home.forEach((pid, i) => m.players.push({ side: 'A', slot: i + 1, player_id: pid, group_id: ga.id }));
        if (full(d.away)) d.away.forEach((pid, i) => m.players.push({ side: 'B', slot: i + 1, player_id: pid, group_id: gb.id }));
        matches.set(id, m);
        const { players, status, ...row } = m;
        matchAdd.push({ op: 'insert', table: 'event_matches', row: Object.assign(row, { fixture_id: fx.id, notes: String(d.notes || '').slice(0, 500), source_line: String(d.quote || '').slice(0, 300) }) });
        players.forEach((s) => matchAdd.push({ op: 'insert', table: 'event_match_players', row: Object.assign({ match_id: id }, s) }));
        break;
      }
      case 'GROUP_REMOVED': {
        const g = groups.get(d.groupId); if (!g) break;
        groups.delete(g.id);
        for (const [pid, gid] of [...members]) if (gid === g.id) members.delete(pid);
        groupDel.push({ op: 'delete', table: 'event_groups', key: { id: g.id } });
        break;
      }
      default: break;
    }
    applied.push(c.key);
  }
  // ---- what the result would break
  for (const m of matches.values()) {
    const lbl = 'Match ' + m.match_no;
    if (!groups.has(m.group_a_id) || !groups.has(m.group_b_id)) { errors.push(lbl + ' is played by a group that would be removed. Remove or change the match too.'); continue; }
    for (const s of m.players) if (members.get(s.player_id) !== s.group_id) errors.push(lbl + ': ' + nm(s.player_id) + ' would no longer be a member of ' + groups.get(s.group_id).name + '. Change the match too.');
  }
  for (const g of groups.values()) if (g.captain_id && members.get(g.captain_id) !== g.id) captainOps.push({ op: 'update', table: 'event_groups', key: { id: g.id }, row: { captain_id: '' } });
  // a member who moves away from a group stops being its captain (the database does it too); member deletes go after match changes
  const ops = head.concat(groupAdds, playerOps, matchDel, matchUpd.filter((o) => o.op === 'delete'), memberOps, captainOps.filter((o) => o.row.captain_id), matchUpd.filter((o) => o.op !== 'delete'), matchAdd, memberDel, captainOps.filter((o) => !o.row.captain_id), groupDel);
  return { ops, errors: [...new Set(errors)], applied };
}

export function summary(changes) {
  const out = {};
  for (const c of changes) { out[c.section] = out[c.section] || { total: 0, locked: 0 }; out[c.section].total++; if (c.locked) out[c.section].locked++; }
  return out;
}
