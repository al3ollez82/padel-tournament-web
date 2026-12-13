// events/notify.js - who hears what from the Events module (26bz-1; 26ca-1: from the event's own groups and matches). Pure functions.
// The messages go through the app's existing NotificationService (WhatsApp, notifications/service.js, event "event_update"),
// which applies the admin's switches, each player's own on/off choice, the test-player rule and the dedupe keys.
//
//   published(play, event, fmt)                          one message per group member when an event is published
//   changed(C, changes, acceptedKeys, after, fmt)         one message per affected player when a revised document is applied
//   matchChanged(match, before, after, ctx, fmt)          the players of one match an organizer moved, re-courted or re-paired
//   announced(update, members)                           the members an announcement is for (everyone, players, or groups)
//
// Keys make every message once-only: ev:pub:<event>:<player>, ev:chg:<import>:<player>, ev:mt:<match>:<version>:<player>,
// ev:ann:<update>:<player>. A test event, a draft and a pending event never message anyone (the service checks the event first).
// Messages name the player's GROUP; they never mention an individual ranking.

const TIME_COLS = { event_date: 'Date', end_date: 'End date', start_time: 'Start time', end_time: 'End time', venue: 'Location' };      // these reach every player
const when = (fmt, date, time) => [date ? fmt.day(date) : '', time ? fmt.time(time) : ''].filter(Boolean).join(' at ');

/** Messages when an event is published. play = play.modelOut(...) of the published event. */
export function published(play, e, fmt) {
  const out = [];
  for (const g of play.groups) for (const mem of g.members) {
    const pid = mem.playerId;
    const mine = play.matches.filter((m) => m.status !== 'CANCELLED' && m.pairA.concat(m.pairB).some((p) => p.playerId === pid)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const m = mine[0];
    let partner = '', first = '';
    if (m) {
      const mySide = m.pairA.some((p) => p.playerId === pid) ? 'A' : 'B';
      partner = (mySide === 'A' ? m.pairA : m.pairB).filter((p) => p.playerId !== pid).map((p) => p.name).join(' & ');
      first = [when(fmt, m.date, m.start), m.court ? 'on ' + m.court : '', 'v ' + (mySide === 'A' ? m.groupB.name : m.groupA.name)].filter(Boolean).join(' ');
    }
    out.push({ playerId: pid, key: 'ev:pub:' + e.id + ':' + pid,
      data: { kind: 'published', eventName: e.name, dateLabel: e.event_date ? fmt.day(e.event_date) : '', venue: e.venue || '', group: g.name + (g.pool ? ', ' + g.pool : '') + (mem.captain ? ' (captain)' : ''), partner, first } });
  }
  return out;
}

/**
 * Messages when the accepted changes of a revised document are applied. C = the event before (changes.js), after = { importId,
 * membersAfter: [playerId] } (a new member hears about the event). Only changes that concern a player reach them; a change to
 * the date, times or place reaches every member.
 */
export function changed(C, changes, acceptedKeys, { importId, membersAfter }, fmt) {
  const acc = new Set(acceptedKeys || []);
  const lines = new Map();
  const say = (pids, line) => { for (const pid of pids) if (pid) { if (!lines.has(pid)) lines.set(pid, []); if (!lines.get(pid).includes(line)) lines.get(pid).push(line); } };
  const nm = (pid) => (C.names && C.names.get(pid)) || '';
  const playersOf = (id) => { const m = C.matches.find((x) => x.id === id); return m ? (m.players || []).map((s) => s.player_id) : []; };
  const everyone = [...new Set(C.members.map((m) => m.player_id).concat(membersAfter || []))];
  const courtName = (id) => ((C.courts || []).find((x) => x.id === id) || {}).name || '';
  for (const c of changes) {
    if (!acc.has(c.key) || c.locked) continue;
    const d = c.data || {};
    switch (c.kind) {
      case 'EVENT_FIELD': if (TIME_COLS[d.col]) {
        const v = !d.value ? 'not set' : /date/.test(d.col) ? fmt.day(d.value) : /time/.test(d.col) ? fmt.time(d.value) : d.value;
        say(everyone, TIME_COLS[d.col] + ': now ' + v);
      } break;
      case 'MATCH_TIME': say(playersOf(d.matchId), c.item + ' is now ' + when(fmt, d.date, d.time)); break;
      case 'MATCH_COURT': say(playersOf(d.matchId), c.item + ' is now on ' + (courtName(d.courtId) || 'another court')); break;
      case 'MATCH_PLAYERS': say(playersOf(d.matchId).concat(d.home || [], d.away || []), c.item + ': the pairs changed (' + (d.home || []).map(nm).join(' & ') + ' v ' + (d.away || []).map(nm).join(' & ') + ')'); break;
      case 'MATCH_ADDED': say((d.home || []).concat(d.away || []), 'New match: ' + d.groupA + ' v ' + d.groupB + ' ' + [when(fmt, d.date, d.time), courtName(d.courtId) ? 'on ' + courtName(d.courtId) : ''].filter(Boolean).join(' ')); break;
      case 'MATCH_REMOVED': say(playersOf(d.matchId), c.item + ' was removed from the schedule'); break;
      case 'MEMBER_GROUP': say([d.playerId], d.to ? 'Your group is now ' + d.to : 'You are no longer in a group of this event'); break;
      case 'CAPTAIN': say([d.playerId], 'You are now the captain of ' + d.group); break;
      case 'PLAYER_ADDED': if (d.playerId) say([d.playerId], 'You were added to the event' + (d.group ? ', in ' + d.group : '')); break;
      case 'PLAYER_ACCOUNT': say([d.playerId], 'You were added to the event' + (d.group ? ', in ' + d.group : '')); break;
      case 'PLAYER_REMOVED': if (d.playerId) say([d.playerId], 'You are no longer in this event'); break;
      default: break;
    }
  }
  return [...lines].map(([pid, l]) => ({ playerId: pid, key: 'ev:chg:' + importId + ':' + pid, data: { kind: 'changed', eventName: C.event.name, lines: l } }));
}

/** One match changed by hand. before/after = { date, start, court, pairA, pairB }; ctx = { eventName, label, version, courtName(id), nameOf(id) }. */
export function matchChanged(matchId, before, after, ctx, fmt) {
  const lines = [];
  if (before.date !== after.date || before.start !== after.start) lines.push(ctx.label + ' is now ' + (when(fmt, after.date, after.start) || 'without a time'));
  if (before.court !== after.court) lines.push(ctx.label + ' is now on ' + (ctx.courtName(after.court) || 'no court yet'));
  const pk = (a) => (a || []).slice().sort().join('+');
  const pairsChanged = pk(before.pairA) !== pk(after.pairA) || pk(before.pairB) !== pk(after.pairB);
  if (pairsChanged) lines.push(ctx.label + ': ' + ((after.pairA || []).map(ctx.nameOf).join(' & ') || 'pair to be set') + ' v ' + ((after.pairB || []).map(ctx.nameOf).join(' & ') || 'pair to be set'));
  if (!lines.length) return [];
  const now = new Set((after.pairA || []).concat(after.pairB || []));
  const who = [...new Set((before.pairA || []).concat(before.pairB || [], after.pairA || [], after.pairB || []))];
  return who.map((pid) => ({ playerId: pid, key: 'ev:mt:' + matchId + ':' + ctx.version + ':' + pid,
    data: { kind: 'changed', eventName: ctx.eventName, lines: now.has(pid) ? lines : [ctx.label + ': you are no longer in this match'] } }));
}

/** The members an announcement is for: everyone, or the players (ids) and groups (names) in its audience. members = [{ playerId, group, pool }] */
export function announced(update, members) {
  const aud = update.audience || [];
  return (members || []).filter((m) => m.playerId && (!aud.length || aud.includes(m.playerId) || aud.includes(m.group) || (m.pool && aud.includes(m.pool))))
    .map((m) => ({ playerId: m.playerId, key: 'ev:ann:' + update.id + ':' + m.playerId, data: { kind: 'announcement', eventName: update.eventName, title: update.title, body: update.body } }));
}
