// events.js - finds what happened in one server action by comparing the data before and after it, and hands each event
// to the NotificationService. Pure reading: it never changes the state. Works for every route that runs an engine action
// (tournaments, partners, draws, scores, leagues, approvals), so no business rule has to remember to "send a message".
//
//   detectEvents(E, before, after)                -> [{ method, recipient, data, key, related }]
//   dueReminders(E, state, nowMs, minutes, tz)    -> the same shape, for matches starting within `minutes`
//   queueEvents(service, list, opts)              -> batches them through the service
//
// Test tournaments, test players and guest names never get a message.

const KO_LABEL = { ROUND128: 'Round of 128', ROUND64: 'Round of 64', ROUND32: 'Round of 32', ROUND16: 'Round of 16', QUARTER: 'quarter final', SEMI: 'semi final', FINAL: 'final' };
const byId = (list) => new Map((list || []).map((r) => [r.id, r]));
// v26br: a tournament behind an unpublished event (isDraft) is as quiet as a test tournament: no message to anyone
const isTestT = (t) => !!t && (t.isTestTournament === true || String(t.isTestTournament).toLowerCase() === 'true' || t.isDraft === true || String(t.isDraft).toLowerCase() === 'true');
const scored = (m) => m.homeScore !== null && m.homeScore !== undefined && m.homeScore !== '' && m.awayScore !== null && m.awayScore !== undefined && m.awayScore !== '';
const timeOf = (m) => String(m.date || '') + ' ' + String(m.time || '') + ' ' + String(1e6 + (Number(m.slot) || 0));

export function detectEvents(E, before, after) {
  const out = [];
  const players = byId(after.players), tB = byId(before.tournaments), tA = byId(after.tournaments);
  const person = (id) => { const p = players.get(id); return p && !E.isGuestId(id) && !E.isTestPlayer(p) ? p : null; };
  const push = (method, pid, data, key, related) => { const p = person(pid); if (p) out.push({ method, recipient: p, data, key, related: related || '' }); };
  const realT = (id) => { const t = tA.get(id); return t && !isTestT(t) ? t : null; };
  const name = (id) => E.fullName(players.get(id)) || 'A player';
  const teamOf = (s, tid, pid) => (s.teams || []).find((x) => x.tournamentId === tid && (x.playerIds || []).includes(pid));
  const court = (id) => (id ? E.courtName(after, id) : '');

  // ---- registration: a new place in a tournament team, the waiting list or a league; an approved account
  const inTeamBefore = new Set((before.teams || []).flatMap((x) => (x.playerIds || []).map((p) => x.tournamentId + '|' + p)));
  for (const team of after.teams || []) {
    const t = realT(team.tournamentId); if (!t) continue;
    for (const pid of team.playerIds || []) {
      if (inTeamBefore.has(team.tournamentId + '|' + pid)) continue;
      const mate = (team.playerIds || []).find((x) => x !== pid);
      push('sendRegistrationConfirmation', pid, { kind: 'tournament', eventName: t.name, dateLabel: E.longDay(t.date), partner: mate ? name(mate) : '' }, `reg:t:${t.id}:${pid}`, t.id);
    }
  }
  const wlBefore = new Set((before.waitingList || []).flatMap((x) => (x.playerIds || []).map((p) => x.tournamentId + '|' + p)));
  for (const w of after.waitingList || []) {
    const t = realT(w.tournamentId); if (!t) continue;
    for (const pid of w.playerIds || []) if (!wlBefore.has(w.tournamentId + '|' + pid)) push('sendRegistrationConfirmation', pid, { kind: 'waiting', eventName: t.name, dateLabel: E.longDay(t.date) }, `reg:wl:${t.id}:${pid}:${w.id}`, t.id);
  }
  const memBefore = new Set((before.leagueMembers || []).map((m) => m.leagueId + '|' + m.playerId));
  const leagues = byId(after.leagues), divs = byId(after.leagueDivisions);
  for (const m of after.leagueMembers || []) {
    if (memBefore.has(m.leagueId + '|' + m.playerId)) continue;
    const l = leagues.get(m.leagueId); if (!l || l.status === 'cancelled') continue;
    push('sendRegistrationConfirmation', m.playerId, { kind: 'league', eventName: l.name, division: (divs.get(m.divisionId) || {}).name || '' }, `reg:l:${l.id}:${m.playerId}`, l.id);
  }
  const pB = byId(before.players);
  for (const p of after.players || []) {
    const old = pB.get(p.id);
    if (old && old.approval_status !== 'APPROVED' && p.approval_status === 'APPROVED') push('sendRegistrationConfirmation', p.id, { kind: 'account' }, `reg:account:${p.id}`);
  }

  // ---- partner requests: new PENDING -> the invited player; newly APPROVED -> the player who asked
  for (const t of after.tournaments || []) {
    if (isTestT(t)) continue;
    const old = tB.get(t.id), was = new Set(old ? E.partnerRequestsOf(old).map((r) => r.from + '>' + r.to + '>' + r.status) : []);
    for (const r of E.partnerRequestsOf(t)) {
      if (was.has(r.from + '>' + r.to + '>' + r.status)) continue;
      if (r.status === 'PENDING') push('sendPartnerInvitation', r.to, { fromName: name(r.from), eventName: t.name, dateLabel: E.longDay(t.date) }, `partner:inv:${t.id}:${r.from}:${r.to}:${r.at}`, t.id);
      if (r.status === 'APPROVED') push('sendPartnerAccepted', r.from, { partnerName: name(r.to), eventName: t.name }, `partner:ok:${t.id}:${r.from}:${r.to}`, t.id);
    }
  }

  // ---- draw released: group draw (REGISTRATION -> GROUP), knockout draw (-> KNOCKOUT), league day matches generated
  for (const t of after.tournaments || []) {
    const old = tB.get(t.id); if (!old || isTestT(t) || old.stage === t.stage) continue;
    const tm = (after.matches || []).filter((m) => m.tournamentId === t.id);
    const firstMatch = (pid, filter) => tm.filter(filter).filter((m) => E.sidePlayers(after, m, 'home').concat(E.sidePlayers(after, m, 'away')).includes(pid)).sort((a, b) => (timeOf(a) < timeOf(b) ? -1 : 1))[0];
    if (old.stage === 'REGISTRATION' && t.stage === 'GROUP') {
      const ids = new Set((after.teams || []).filter((x) => x.tournamentId === t.id).flatMap((x) => x.playerIds || []));
      (after.groups || []).filter((g) => g.tournamentId === t.id).forEach((g) => (g.playerIds || []).forEach((p) => ids.add(p)));
      for (const pid of ids) {
        const team = teamOf(after, t.id, pid);
        const g = (after.groups || []).find((x) => x.tournamentId === t.id && ((team && (x.teamIds || []).includes(team.id)) || (x.playerIds || []).includes(pid)));
        const m = firstMatch(pid, (x) => x.stage === 'GROUP');
        push('sendDrawReleased', pid, { kind: 'groups', eventName: t.name, group: g ? g.name : '', court: court((m && m.courtId) || (g && g.courtId)), dateLabel: E.longDay((m && m.date) || t.date), time: (m && m.time) || (g && g.startTime) || '' }, `draw:g:${t.id}:${pid}`, t.id);
      }
    }
    if (t.stage === 'KNOCKOUT' && old.stage !== 'FINISHED') {
      const ids = new Set(tm.filter((m) => m.stage !== 'GROUP' && m.draw !== 'PLATE').flatMap((m) => E.sidePlayers(after, m, 'home').concat(E.sidePlayers(after, m, 'away'))));
      for (const pid of ids) {
        const m = firstMatch(pid, (x) => x.stage !== 'GROUP' && E.matchStatus(x) === 'NOT_STARTED');
        push('sendDrawReleased', pid, { kind: 'knockout', eventName: t.name, round: m ? KO_LABEL[m.stage] || '' : '', dateLabel: m && m.date ? E.longDay(m.date) : '', time: (m && m.time) || '' }, `draw:ko:${t.id}:${pid}`, t.id);
      }
    }
  }
  const wB = byId(before.leagueWeeks);
  for (const w of after.leagueWeeks || []) {
    const old = wB.get(w.id); if (!old || old.status === w.status) continue;
    const l = leagues.get(w.leagueId), d = divs.get(w.divisionId) || {};
    if (!l || l.status === 'cancelled') continue;
    if (w.status === 'GENERATED' && old.status !== 'FINISHED') {
      const lm = (after.leagueMatches || []).filter((m) => m.weekId === w.id);
      const ids = new Set(lm.flatMap((m) => (m.homePlayerIds || []).concat(m.awayPlayerIds || [])));
      for (const pid of ids) {
        const m = lm.filter((x) => (x.homePlayerIds || []).concat(x.awayPlayerIds || []).includes(pid)).sort((a, b) => (timeOf(a) < timeOf(b) ? -1 : 1))[0];
        push('sendDrawReleased', pid, { kind: 'league', eventName: l.name + (w.weekNo ? ' week ' + w.weekNo : ''), division: d.name || '', dateLabel: E.longDay(w.date), time: (m && m.time) || d.startTime || '', court: court(m && m.courtId) }, `draw:lw:${w.id}:${pid}`, l.id);
      }
    }
    // ---- attendance: a league day opens -> each listed player is asked to confirm
    if (w.status === 'OPEN' && old.status === 'SCHEDULED') {
      for (const e of (after.leagueEntries || []).filter((x) => x.weekId === w.id)) {
        push('sendAttendanceConfirmation', e.playerId, { mode: 'request', eventName: l.name + (w.weekNo ? ' week ' + w.weekNo : ''), division: d.name || '', dateLabel: E.longDay(w.date) }, `att:req:${w.id}:${e.playerId}`, l.id);
      }
    }
  }
  // ---- attendance answered (yes / no), by the player or by an organizer for them
  const eB = byId(before.leagueEntries), weeks = byId(after.leagueWeeks);
  for (const e of after.leagueEntries || []) {
    const old = eB.get(e.id);
    if (!old || old.confirmed === e.confirmed || (e.confirmed !== 'YES' && e.confirmed !== 'NO')) continue;
    const l = leagues.get(e.leagueId), w = weeks.get(e.weekId) || {};
    if (!l || l.status === 'cancelled') continue;
    push('sendAttendanceConfirmation', e.playerId, { mode: 'answer', answer: e.confirmed, eventName: l.name + (w.weekNo ? ' week ' + w.weekNo : ''), dateLabel: E.longDay(w.date), replacement: e.replacementId ? name(e.replacementId) : '' }, `att:${e.id}:${e.confirmed}:${e.changedAt || ''}`, l.id);
  }

  // ---- results: a match that is now FINISHED with a score (new, or the score changed)
  const result = (m, old, eventName, related, s) => {
    if (E.matchStatus(m) !== 'FINISHED' || !scored(m)) return;
    if (old && E.matchStatus(old) === 'FINISHED' && String(old.homeScore) === String(m.homeScore) && String(old.awayScore) === String(m.awayScore)) return;
    for (const side of ['home', 'away']) {
      const other = side === 'home' ? 'away' : 'home';
      const us = Number(m[side + 'Score']), them = Number(m[other + 'Score']);
      for (const pid of E.sidePlayers(s, m, side)) {
        push('sendResultsNotification', pid, { eventName, us: E.sideName(s, m, side), them: E.sideName(s, m, other), scoreUs: m[side + 'Score'], scoreThem: m[other + 'Score'], won: us === them ? null : us > them }, `res:${m.id}:${m.homeScore}-${m.awayScore}:${pid}`, related);
      }
    }
  };
  const mB = byId(before.matches);
  for (const m of after.matches || []) { const t = realT(m.tournamentId); if (t) result(m, mB.get(m.id), t.name, t.id, after); }
  const lmB = byId(before.leagueMatches);
  for (const m of after.leagueMatches || []) { const l = leagues.get(m.leagueId); if (l) result(m, lmB.get(m.id), l.name + (m.weekNo ? ' week ' + m.weekNo : ''), l.id, after); }

  // ---- winners: a draw gets its champion; a league closes with its podium
  const dB = byId(before.draws);
  for (const d of after.draws || []) {
    const old = dB.get(d.id), t = realT(d.tournamentId);
    if (!t || !d.championId || (old && old.championId === d.championId)) continue;
    const team = E.teamById(after, d.championId);
    for (const pid of (team && team.playerIds) || []) push('sendWinnerNotification', pid, { kind: d.kind === 'PLATE' ? 'PLATE' : 'MAIN', place: 1, eventName: t.name }, `win:${d.id}:${pid}`, t.id);
  }
  const lB = byId(before.leagues);
  for (const l of after.leagues || []) {
    const old = lB.get(l.id);
    if (!old || !l.podium || old.podium === l.podium || l.status !== 'closed') continue;
    let pd = {}; try { pd = JSON.parse(l.podium); } catch (_e) { pd = {}; }
    [['gold', 1], ['silver', 2], ['bronze', 3]].forEach(([k, place]) => { if (pd[k]) push('sendWinnerNotification', pd[k], { kind: 'league', place, eventName: l.name }, `win:l:${l.id}:${pd[k]}`, l.id); });
  }
  return out;
}

/** "2027-01-10" + "18:30" in the club's time zone (+04:00 for the UAE) -> epoch ms, or NaN. */
export function startMs(date, time, tz = '+04:00') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !/^\d{1,2}:\d{2}/.test(String(time || ''))) return NaN;
  const [h, mi] = String(time).split(':');
  return Date.parse(`${date}T${h.padStart(2, '0')}:${mi.slice(0, 2)}:00${tz}`);
}

/** Matches (tournament and league) that start within the next `minutes` and are not played yet: one reminder per player. */
export function dueReminders(E, s, nowMs, minutes = 120, tz = '+04:00') {
  const out = [];
  const players = byId(s.players), tours = byId(s.tournaments), leagues = byId(s.leagues);
  const person = (id) => { const p = players.get(id); return p && !E.isGuestId(id) && !E.isTestPlayer(p) ? p : null; };
  const add = (m, eventName, related, s2) => {
    if (E.matchStatus(m) !== 'NOT_STARTED') return;
    const at = startMs(m.date, m.time, tz);
    if (!(at > nowMs && at - nowMs <= minutes * 60000)) return;
    for (const side of ['home', 'away']) {
      const other = side === 'home' ? 'away' : 'home';
      for (const pid of E.sidePlayers(s2, m, side)) {
        const p = person(pid); if (!p) continue;
        out.push({ method: 'sendMatchReminder', recipient: p, data: { eventName, dateLabel: E.longDay(m.date), time: m.time, court: m.courtId ? E.courtName(s2, m.courtId) : '', opponents: E.sideName(s2, m, other) }, key: `rem:${m.id}:${m.date}:${m.time}:${pid}`, related });
      }
    }
  };
  for (const m of s.matches || []) {
    const t = tours.get(m.tournamentId);
    if (!t || isTestT(t) || t.status === 'cancelled' || t.status === 'closed' || !E.isReady(m)) continue;
    add(m, t.name, t.id, s);
  }
  for (const m of s.leagueMatches || []) {
    const l = leagues.get(m.leagueId);
    if (!l || l.status === 'cancelled' || l.status === 'closed') continue;
    add(m, l.name + (m.weekNo ? ' week ' + m.weekNo : ''), l.id, s);
  }
  return out;
}

/** Queues a list of detected events through the service in one batch. */
export async function queueEvents(service, list, opts = {}) {
  if (!list.length) return { queued: [], skipped: 0, duplicates: 0, ignored: 0 };
  const b = service.batch(opts);
  for (const ev of list) b[ev.method](ev.recipient, ev.data, { key: ev.key, related: ev.related });
  return b.flush();
}
