// events/notify.js - who hears what from the Events module (26bz-1, phase 10 of the AI Events plan). Pure functions.
// The messages go through the app's existing NotificationService (WhatsApp, notifications/service.js, event "event_update"),
// which applies the admin's switches, each player's own on/off choice, the test-player rule and the dedupe keys.
//
//   published(L, eventPlayers, fmt)                       one message per enrolled player when an event is published
//   changed(C, changes, acceptedKeys, after, fmt)          one message per affected player when a revised document is applied
//   announced(update, eventPlayers)                       the players an announcement is for
//
// Keys make every message once-only: ev:pub:<event>:<player>, ev:chg:<import>:<player>, ev:ann:<update>:<player>.
// A test event, a draft and a pending event never message anyone (the service checks the event first).

const TIME_COLS = { event_date: 'Date', end_date: 'End date', start_time: 'Start time', end_time: 'End time', venue: 'Location' };      // these reach every player

/** Messages when an event is published. L = monitor.live(...) of the published event. */
export function published(L, eventPlayers, fmt) {
  const out = [];
  for (const p of (eventPlayers || []).filter((x) => x.status === 'ENROLLED' && x.player_id)) {
    const pid = p.player_id;
    const team = L.rotating ? null : L.teams.find((x) => x.playerIds.includes(pid));
    const partner = team ? team.playerIds.filter((x) => x !== pid).map(L.nameOf).filter(Boolean).join(' & ') : '';
    const mine = L.matches.filter((m) => m.home.includes(pid) || m.away.includes(pid)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const m = mine[0];
    const first = m ? [m.date ? fmt.day(m.date) : '', m.time ? fmt.time(m.time) : '', m.court ? 'on ' + m.court : ''].filter(Boolean).join(' ') : '';
    out.push({ playerId: pid, key: 'ev:pub:' + L.event.id + ':' + pid,
      data: { kind: 'published', eventName: L.event.name, dateLabel: L.event.event_date ? fmt.day(L.event.event_date) : '', venue: L.event.venue || '', group: p.group_name || '', partner, first } });
  }
  return out;
}

/**
 * Messages when the accepted changes of a revised document are applied. C = the event before (changes.js), after = the
 * enrolled player ids after the change (a new player hears about the event, a removed one hears that they were removed).
 * Only changes that concern a player reach them; a change to the date, times or place reaches everyone.
 */
export function changed(C, changes, acceptedKeys, { importId, enrolledAfter }, fmt) {
  const acc = new Set(acceptedKeys || []);
  const lines = new Map();
  const say = (pids, line) => { for (const pid of pids) if (pid) { if (!lines.has(pid)) lines.set(pid, []); if (!lines.get(pid).includes(line)) lines.get(pid).push(line); } };
  const nm = (pid) => (C.names && C.names.get(pid)) || '';
  const sides = (m) => { const team = (id) => (C.teams.find((x) => x.id === id) || {}).playerIds || []; return (m.homeTeamId ? team(m.homeTeamId) : m.homePlayerIds || []).concat(m.awayTeamId ? team(m.awayTeamId) : m.awayPlayerIds || []); };
  const matchPlayers = (id) => { const m = C.matches.find((x) => x.id === id); return m ? sides(m) : []; };
  const enrolledBefore = C.players.filter((p) => p.status === 'ENROLLED' && p.player_id).map((p) => p.player_id);
  const everyone = [...new Set(enrolledBefore.concat(enrolledAfter || []))];
  const courtName = (id) => (C.courts.find((x) => x.id === id) || {}).name || '';
  for (const c of changes) {
    if (!acc.has(c.key) || c.locked) continue;
    const d = c.data || {};
    switch (c.kind) {
      case 'EVENT_FIELD': if (TIME_COLS[d.col]) {
        const v = !d.value ? 'not set' : /date/.test(d.col) ? fmt.day(d.value) : /time/.test(d.col) ? fmt.time(d.value) : d.value;
        say(everyone, TIME_COLS[d.col] + ': now ' + v);
      } break;
      case 'MATCH_TIME': say(matchPlayers(d.matchId), c.item + ' is now ' + [d.date ? fmt.day(d.date) : '', d.time ? fmt.time(d.time) : ''].filter(Boolean).join(' at ')); break;
      case 'MATCH_COURT': say(matchPlayers(d.matchId), c.item + ' is now on ' + (courtName(d.courtId) || 'another court')); break;
      case 'MATCH_PLAYERS': say(matchPlayers(d.matchId).concat(d.home || [], d.away || []), c.item + ': the players changed (' + (d.home || []).map(nm).join(' & ') + ' v ' + (d.away || []).map(nm).join(' & ') + ')'); break;
      case 'MATCH_GROUP': say(matchPlayers(d.matchId), c.item + ' moved to ' + d.group); break;
      case 'MATCH_ADDED': say((d.home || []).concat(d.away || []), 'New match' + (d.number ? ' ' + d.number : '') + ': ' + [d.date ? fmt.day(d.date) : '', d.time ? fmt.time(d.time) : '', courtName(d.courtId) ? 'on ' + courtName(d.courtId) : ''].filter(Boolean).join(' ')); break;
      case 'MATCH_REMOVED': say(matchPlayers(d.matchId), c.item + ' was removed from the schedule'); break;
      case 'PLAYER_GROUP': say([d.playerId], 'Your group is now ' + (d.to || 'none')); break;
      case 'TEAM_GROUP': say((C.teams.find((x) => x.id === d.teamId) || {}).playerIds || [], 'Your group is now ' + d.to); break;
      case 'TEAM_ADDED': for (const pid of d.playerIds || []) say([pid], 'Your partner is now ' + (d.playerIds || []).filter((x) => x !== pid).map(nm).join(' & ')); break;
      case 'TEAM_REMOVED': { const ids = (C.teams.find((x) => x.id === d.teamId) || {}).playerIds || []; for (const pid of ids) say([pid], 'Your pair with ' + ids.filter((x) => x !== pid).map(nm).join(' & ') + ' was removed'); break; }
      case 'RANKING': { const ep = C.players.find((x) => x.id === d.epId); if (ep && ep.player_id) say([ep.player_id], 'Your ranking is now ' + d.to); break; }
      case 'PLAYER_ADDED': if (d.playerId) say([d.playerId], 'You were added to the event' + (d.group ? ', in ' + d.group : '')); break;
      case 'PLAYER_ACCOUNT': say([d.playerId], 'You were added to the event' + (d.group ? ', in ' + d.group : '')); break;
      case 'PLAYER_REMOVED': if (d.playerId) say([d.playerId], 'You are no longer in this event'); break;
      default: break;
    }
  }
  return [...lines].map(([pid, l]) => ({ playerId: pid, key: 'ev:chg:' + importId + ':' + pid, data: { kind: 'changed', eventName: C.event.name, lines: l } }));
}

/** The enrolled players an announcement is for: everyone, or the players (ids) and groups (names) in its audience. */
export function announced(update, eventPlayers) {
  const aud = update.audience || [];
  return (eventPlayers || []).filter((p) => p.status === 'ENROLLED' && p.player_id && (!aud.length || aud.includes(p.player_id) || aud.includes(p.group_name)))
    .map((p) => ({ playerId: p.player_id, key: 'ev:ann:' + update.id + ':' + p.player_id, data: { kind: 'announcement', eventName: update.eventName, title: update.title, body: update.body } }));
}
