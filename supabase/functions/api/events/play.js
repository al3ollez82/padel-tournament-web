// events/play.js - running an event since 26ca-1: its own groups, members, courts, schedule, pairs, results, group standings and
// championship final. Routes for events/service.js (listed in its ROUTES, which decides who may call them). Nothing here reads or
// writes a tournament table; every write goes through the SQL functions events_write or events_result (one transaction each).
//
//   events/groups/save   { id, version, groupId?, name, color }           add or rename a group                          manager
//   events/groups/delete { id, version, groupId }                          a group with no matches                        manager
//   events/members/add   { id, version, groupId, playerIds, move }         existing accounts only; one group per player   manager
//   events/members/remove { id, version, groupId, playerId }               not a player who has played                    manager
//   events/captain       { id, version, groupId, playerId }                a member of the group ('' = none)              manager
//   events/courts/set    { id, version, courtIds }                         the app courts the event uses                  manager
//   events/schedule/generate { id, version, perFixture, legs, autoPairs, gap, preview }   round robin of the groups  manager
//   events/match/save    { id, version, match: { id?, groupA, groupB, roundId, court, date, start, end, pairA, pairB, notes } }   manager
//   events/match/status  { id, version, matchId, status: SCHEDULED|LIVE|CANCELLED }                                    manager
//   events/match/delete  { id, version, matchId }                          an unplayed match                              manager
//   events/result        { id, matchId, version, action: ENTER|CONFIRM|EDIT|CLEAR, scoreA, scoreB, setScores, confirm, reason }   manager
//                        26ct: setScores "5-3 4-5 10-8" gives the games and sets; then the knockout pairs are filled (knockout.js)
//   events/knockout/fill { id }   fill the knockout matches' pairs again from the flights and winners                  manager
//                        (a completed event: admin only)
//   events/tie/set       { id, version, order: [groupId] }                 the organizer's order for groups level on everything   manager
//   events/final/open    { id, version }   1st against 2nd, once every group match has a confirmed result             manager
//   events/final/reset   { id, version }   before the final is played                                                 manager
//   events/final/pick    { id, side, playerIds }   the pair for the final: that group's captain, or a manager          signed in
//   events/view          { id }   a published event as players see it, with "me" (their group, matches, captain)       signed in
//   events/browse        the published events                                                                         signed in
//   events/history       { id }   every result entered, confirmed, edited or cleared                                  manager
// Players never write a result or a standing. There is no individual ranking anywhere.

import * as G from './groups.js';
import * as M from './model.js';
import * as P from './matching.js';
import * as K from './knockout.js';

export const MATCH_STATUS_LABEL = { SCHEDULED: 'Scheduled', LIVE: 'Live', PLAYED: 'Result entered', CONFIRMED: 'Confirmed', CANCELLED: 'Cancelled' };
export const RESULT_ACTION_LABEL = { ENTER: 'Result entered', CONFIRM: 'Result confirmed', EDIT: 'Result changed', CLEAR: 'Result removed' };
export const MEDALS = ['GOLD', 'SILVER', 'BRONZE'];
const SHOWN = ['PUBLISHED', 'ACTIVE', 'COMPLETED'];
const LEGACY_MSG = 'This event was made before Events became independent of tournaments (old format). It is read only; an admin can delete it.';

export function makePlay({ db, must, rpc, now, ok, fail, nameOf, playersByIds, loadEvent, staffOf, managesWith, accessOf, tell, notifyMatch }) {
  const clean = (v, n) => String(v == null ? '' : v).trim().slice(0, n || 80);
  const ids = (v, n) => [...new Set((Array.isArray(v) ? v : []).map((x) => clean(x, 60)).filter(Boolean))].slice(0, n || 2);

  /** Everything the event has, from its own tables. */
  async function loadModel(e) {
    const q = (t, cols) => db.from(t).select(cols || '*').eq('event_id', e.id).then(must);
    const [groups, members, courts, rounds, fixtures, matches, slots, table, finals] = await Promise.all([
      q('event_groups'), q('event_group_members'), q('event_courts'), q('event_rounds'), q('event_fixtures'), q('event_matches'),
      q('event_match_players'), q('event_group_standings'), q('event_finals')]);
    groups.sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name));
    for (const m of matches) m.players = slots.filter((s) => s.match_id === m.id).sort((a, b) => a.side.localeCompare(b.side) || a.slot - b.slot);
    matches.sort((a, b) => (a.stage === 'FINAL') - (b.stage === 'FINAL') || String(a.match_date).localeCompare(String(b.match_date)) || String(a.start_time).localeCompare(String(b.start_time)) || a.match_no - b.match_no);
    rounds.sort((a, b) => (a.stage === 'FINAL') - (b.stage === 'FINAL') || a.number - b.number);
    const appCourts = must(await db.from('courts').select('id,name,isActive'));
    return { e, groups, members, courts, rounds, fixtures, matches, table, final: finals[0] || null, appCourts };
  }
  const sco = (x) => ({ scoring: G.scoringOf(x.e), rounds: x.rounds });      // 26cw: how the groups score
  const membersOf = (x, gid) => x.members.filter((m) => m.group_id === gid).map((m) => m.player_id);
  const groupOfPlayer = (x, pid) => (x.members.find((m) => m.player_id === pid) || {}).group_id || '';

  /** The model as the browser gets it. viewer = playerId (for "me"). Names only, never contact details. */
  async function modelOut(x, viewer, opts) {
    // 26cb: a player of an event that hides rounds sees a group match (pairs, groups, result) only once its round is finished,
    // and standings counted from those rounds only. Managers always see everything.
    const hide = !!(opts && opts.forPlayer) && G.hidesRounds(x.e);
    const finished = hide ? G.finishedRounds(x.matches) : null;
    const shown = (m) => !hide || G.shownToPlayers(m, finished);
    const people = await playersByIds(x.members.map((m) => m.player_id).concat(x.groups.map((g) => g.captain_id)));
    const nm = (pid) => nameOf(people.get(pid)) || 'Player';
    const gname = new Map(x.groups.map((g) => [g.id, g.name]));
    const courtName = new Map(x.appCourts.map((c) => [c.id, c.name]));
    x.courts.forEach((c) => { if (!courtName.has(c.court_id)) courtName.set(c.court_id, c.name); });
    const roundName = new Map(x.rounds.map((r) => [r.id, r.name || 'Round ' + r.number]));
    const stored = new Map(hide
      ? G.standings(x.groups, x.matches.filter(shown), sco(x)).map((r) => [r.groupId, { rank: r.rank, played: r.played, won: r.won, tied: r.tied, lost: r.lost, points: r.points, games_won: r.gamesWon, games_lost: r.gamesLost, diff: r.diff, sets_won: r.setsWon, sets_lost: r.setsLost, tie_flag: r.tieFlag }])
      : x.table.map((r) => [r.group_id, r]));
    const standings = x.groups.map((g) => { const r = stored.get(g.id) || { rank: 0, played: 0, won: 0, tied: 0, lost: 0, points: 0, games_won: 0, games_lost: 0, diff: 0, tie_flag: false }; return { rank: r.rank, groupId: g.id, name: g.name, pool: g.pool || '', color: g.color || '', played: r.played, won: r.won, tied: r.tied, lost: r.lost, points: r.points, gamesWon: r.games_won, gamesLost: r.games_lost, diff: r.diff, setsWon: r.sets_won || 0, setsLost: r.sets_lost || 0, setDiff: (r.sets_won || 0) - (r.sets_lost || 0), tieFlag: !!r.tie_flag, medal: '' }; })
      .sort((a, b) => (a.rank || 999) - (b.rank || 999));
    standings.forEach((r, i) => { r.medal = r.played || x.matches.some((m) => shown(m) && m.status === 'CONFIRMED') ? MEDALS[i] || '' : ''; });
    const winSide = (m) => { const w = K.winnerOf(Object.assign({}, m, { status: 'CONFIRMED' })); return w ? w.side : m.score_a === m.score_b ? 'TIE' : m.score_a > m.score_b ? 'A' : 'B'; };
    const pair = (m, side) => m.players.filter((p) => p.side === side).map((p) => ({ playerId: p.player_id, name: nm(p.player_id) }));
    const matches = x.matches.map((m) => {
      if (!shown(m)) return { id: m.id, no: m.match_no, stage: m.stage, roundId: m.round_id, round: roundName.get(m.round_id) || '', fixtureId: '', courtId: m.court_id, court: courtName.get(m.court_id) || '',
        date: m.match_date, start: m.start_time, end: m.end_time, groupA: { id: '', name: '' }, groupB: { id: '', name: '' }, pairA: [], pairB: [], scoreA: null, scoreB: null,
        status: 'HIDDEN', statusLabel: 'Hidden until the round ends', winner: '', version: 0, notes: '', hidden: true };
      const done = G.DONE.includes(m.status);
      return { id: m.id, no: m.match_no, stage: m.stage, roundId: m.round_id, round: roundName.get(m.round_id) || (m.stage === 'FINAL' ? 'Final' : ''), fixtureId: m.fixture_id,
        courtId: m.court_id, court: courtName.get(m.court_id) || '', date: m.match_date, start: m.start_time, end: m.end_time,
        groupA: { id: m.group_a_id, name: gname.get(m.group_a_id) || '' }, groupB: { id: m.group_b_id, name: gname.get(m.group_b_id) || '' },
        pairA: pair(m, 'A'), pairB: pair(m, 'B'), scoreA: done ? m.score_a : null, scoreB: done ? m.score_b : null, status: m.status, statusLabel: MATCH_STATUS_LABEL[m.status] || m.status,
        winner: done ? winSide(m) : '', version: m.version, notes: m.notes || '',
        flight: m.flight || '', bracket: m.bracket || '', koRound: m.ko_round || '', slotA: K.slotLabel(m.slot_a, (id) => gname.get(id)), slotB: K.slotLabel(m.slot_b, (id) => gname.get(id)),
        setsA: done ? m.sets_a : null, setsB: done ? m.sets_b : null, setScores: done ? m.set_scores || '' : '' };
    });
    const groups = x.groups.map((g) => {
      const mine = matches.filter((m) => m.stage === 'GROUP' && (m.groupA.id === g.id || m.groupB.id === g.id));
      return { id: g.id, name: g.name, color: g.color || '', pool: g.pool || '', captainId: g.captain_id || '', captainName: g.captain_id ? nm(g.captain_id) : '', tieOrder: g.tie_order,
        members: membersOf(x, g.id).map((pid) => ({ playerId: pid, name: nm(pid), captain: pid === g.captain_id })).sort((a, b) => b.captain - a.captain || a.name.localeCompare(b.name)),
        matchIds: mine.map((m) => m.id), standing: standings.find((r) => r.groupId === g.id) || null };
    });
    const f = x.final;
    const final = f ? { groupA: { id: f.group_a_id, name: gname.get(f.group_a_id) || '' }, groupB: { id: f.group_b_id, name: gname.get(f.group_b_id) || '' },
      pairA: f.pair_a.map((pid) => ({ playerId: pid, name: nm(pid) })), pairB: f.pair_b.map((pid) => ({ playerId: pid, name: nm(pid) })),
      matchId: f.match_id, status: f.status, winnerGroupId: f.winner_group_id, winner: gname.get(f.winner_group_id) || '' } : null;
    const champion = x.e.champion_group_id ? { groupId: x.e.champion_group_id, name: gname.get(x.e.champion_group_id) || '', at: x.e.champion_at } : null;
    let me = null;
    if (viewer) {
      const gid = groupOfPlayer(x, viewer), g = x.groups.find((y) => y.id === gid);
      me = { playerId: viewer, groupId: gid, group: g ? g.name : '', pool: g ? g.pool || '' : '', captain: !!(g && g.captain_id === viewer),
        matchIds: matches.filter((m) => m.pairA.concat(m.pairB).some((p) => p.playerId === viewer)).map((m) => m.id),
        finalSide: f && g && f.status !== 'PLAYED' && g.captain_id === viewer ? (f.group_a_id === gid ? 'A' : f.group_b_id === gid ? 'B' : '') : '' };
    }
    const counts = { groups: groups.length, members: x.members.length, matches: matches.filter((m) => m.stage === 'GROUP' && m.status !== 'CANCELLED').length,
      confirmed: matches.filter((m) => m.stage === 'GROUP' && m.status === 'CONFIRMED').length, entered: matches.filter((m) => m.status === 'PLAYED').length,
      live: matches.filter((m) => m.status === 'LIVE').length, ties: standings.filter((r) => r.tieFlag).length };
    // 26ct: inside each flight, the pairs of each group ranked (set points first); hidden from players while rounds are hidden
    const flights = hide ? [] : K.flightTables(x.groups, x.matches).map((f) => Object.assign(f, { groups: f.groups.map((g) => Object.assign(g, {
      pairs: g.pairs.map((p) => ({ rank: p.rank, names: p.playerIds.map(nm), playerIds: p.playerIds, played: p.played, won: p.won, lost: p.lost, points: p.points, setsWon: p.setsWon, setsLost: p.setsLost, setDiff: p.setDiff, gamesWon: p.gamesWon, gamesLost: p.gamesLost, gameDiff: p.gameDiff, level: p.level })) })) }));
    counts.knockouts = matches.filter((m) => m.stage === K.KO_STAGE && m.status !== 'CANCELLED').length;
    return { groups, standings, matches, flights, hideRounds: G.hidesRounds(x.e), rounds: x.rounds.map((r) => ({ id: r.id, number: r.number, name: r.name || 'Round ' + r.number, date: r.round_date, stage: r.stage, hidden: hide && r.stage !== 'FINAL' && !finished.has(r.id) })),
      courts: x.courts.sort((a, b) => a.sort - b.sort).map((c) => ({ courtId: c.court_id, name: courtName.get(c.court_id) || c.name })), final, champion, me, counts,
      points: G.POINTS, matchStatusLabels: MATCH_STATUS_LABEL, scoring: scoringOut(x) };
  }
  /** 26cw: the squad scoring and the rounds it can weigh (every round label the event's matches use; '' = matches with no round). */
  function scoringOut(x) {
    const sc = G.scoringOf(x.e), seen = new Map();
    for (const r of x.rounds) if (r.stage !== 'FINAL') { const l = r.name || 'Round ' + r.number; if (!seen.has(G.roundKey(l))) seen.set(G.roundKey(l), l); }
    for (const m of x.matches) if (m.stage !== 'FINAL') { const l = G.roundLabelOf(m, x.rounds); if (!seen.has(G.roundKey(l))) seen.set(G.roundKey(l), l); }
    // 26cy: the next round (a match added in Match Schedule can start it), rounds already given points, and "no round" only when used
    const next = nextRoundName(x);
    if (!seen.has(G.roundKey(next))) seen.set(G.roundKey(next), next);
    for (const k of Object.keys(sc.perRound)) if (k && !seen.has(k)) seen.set(k, k.charAt(0).toUpperCase() + k.slice(1));
    if (seen.has('')) seen.delete('');
    if (x.matches.some((m) => m.stage !== 'FINAL' && !G.roundLabelOf(m, x.rounds))) seen.set('', '');
    const race = raceOf(x.e);      // 26cz: games to win a set in each round ("race to 5"), for the score entry
    return { mode: sc.mode, nextRound: next, rounds: [...seen].map(([key, label]) => ({ key, label, perSet: Object.prototype.hasOwnProperty.call(sc.perRound, key) ? sc.perRound[key] : 1, raceTo: race[key] || null })) };
  }
  function raceOf(e) {
    const out = {}, r = (e && e.settings && e.settings.raceTo) || {};
    for (const [k, v] of Object.entries(r)) { const n = Number(v); if (Number.isInteger(n) && n >= 1 && n <= 9) out[G.roundKey(k)] = n; }
    return out;
  }
  /** 26cy: "Round <n>" after the highest round number the event uses (its rounds and its knockout rounds named "Round <n>"). */
  function nextRoundName(x) {
    let n = 0;
    for (const r of x.rounds) if (r.stage !== 'FINAL') { n = Math.max(n, r.number || 0); const k = /^round\s+(\d{1,3})$/i.exec(String(r.name || '').trim()); if (k) n = Math.max(n, Number(k[1])); }
    for (const m of x.matches) { const k = /^round\s+(\d{1,3})$/i.exec(String(m.ko_round || '').trim()); if (k) n = Math.max(n, Number(k[1])); }
    return 'Round ' + (n + 1);
  }

  // ---- writing
  function playable(e) { return e.model === 'LEGACY' ? LEGACY_MSG : !M.editable(e) ? 'A ' + M.STATUS_LABEL[e.status].toLowerCase() + ' event cannot be changed.' : ''; }
  async function write(e, who, req, ops, audit, opts) {
    const p = { eventId: e.id, actorId: who.userId, actorRole: who.role, ops, audit: audit || [], bump: true };
    if (!(opts && opts.noVersion)) {
      const v = Number(req.version);
      if (!Number.isInteger(v)) return { error: fail('Reload the event and try again.') };
      p.version = v;
    }
    try { return { res: await rpc('events_write', { p }) }; }
    catch (err) {
      if (err.user) return { error: fail(/changed meanwhile/.test(err.message) ? 'Someone else changed this event a moment ago. Reload it and make your change again.' : err.message.charAt(0).toUpperCase() + err.message.slice(1) + '.', { conflict: /changed/.test(err.message) }) };
      const m = String(err.message || err);
      if (/event_group_members_pkey|duplicate key/.test(m)) return { error: fail('A player can be in only one group of an event.') };
      if (/event_groups_name_uq/.test(m)) return { error: fail('Another group already has this name.') };
      if (/event_match_players.*foreign key|violates foreign key constraint "event_match_players/.test(m)) return { error: fail('That player still plays for the group in a match. Change the match first.') };
      if (/foreign key/.test(m)) return { error: fail('This group still has matches. Delete or change them first.') };
      if (/events: /.test(m)) return { error: fail(m.replace(/^.*events: /, '').replace(/^./, (c) => c.toUpperCase()) + '.') };
      throw err;
    }
  }
  async function after(e, who, res, extra) {
    const e2 = await loadEvent(e.id);
    return ok(Object.assign({ event: M.eventOut(e2), version: e2.version, play: await modelOut(await loadModel(e2), who.userId) }, extra || {}));
  }
  async function eligibleIds(e) {
    const all = must(await db.from('players').select('id,firstName,lastName,username,level,gender,role,is_approved,approval_status,blocked,is_test_player'));
    return { all, ok: new Set(P.eligible(all, !!e.is_test).map((p) => p.id)) };
  }

  const R = {};
  R['events/groups/save'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const name = clean(req.name, 60), color = clean(req.color, 20), pool = clean(req.pool, 60);
    if (!name) return fail('Give the group a name.');
    const x = await loadModel(e);
    const gid = clean(req.groupId, 60);
    if (x.groups.some((g) => g.id !== gid && g.name.trim().toLowerCase() === name.toLowerCase())) return fail('Another group already has this name.');
    let ops, audit;
    if (gid) {
      const g = x.groups.find((y) => y.id === gid); if (!g) return fail('Group not found.', { notFound: true });
      ops = [{ op: 'update', table: 'event_groups', key: { id: gid }, row: { name, color, pool: req.pool === undefined ? (g.pool || '') : pool } }];
      audit = [{ action: 'GROUP_UPDATED', detail: { groupId: gid, from: g.name, to: name } }];
    } else {
      if (x.groups.length >= 60) return fail('An event can have up to 60 groups.');
      const id = 'eg_' + globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      ops = [{ op: 'insert', table: 'event_groups', row: { id, name, color, pool, sort: x.groups.length } }];
      audit = [{ action: 'GROUP_ADDED', detail: { groupId: id, name } }];
    }
    const w = await write(e, who, req, ops, audit); if (w.error) return w.error;
    return after(e, who, w.res);
  };
  R['events/groups/delete'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e), gid = clean(req.groupId, 60), g = x.groups.find((y) => y.id === gid);
    if (!g) return fail('Group not found.', { notFound: true });
    if (x.matches.some((m) => m.group_a_id === gid || m.group_b_id === gid) || x.fixtures.some((f) => f.group_a_id === gid || f.group_b_id === gid)) return fail(g.name + ' still has matches. Delete them or make a new schedule first.');
    if (x.final && (x.final.group_a_id === gid || x.final.group_b_id === gid)) return fail(g.name + ' plays the final.');
    const w = await write(e, who, req, [{ op: 'delete', table: 'event_groups', key: { id: gid } }], [{ action: 'GROUP_DELETED', detail: { groupId: gid, name: g.name, members: membersOf(x, gid).length } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  R['events/members/add'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e), gid = clean(req.groupId, 60), g = x.groups.find((y) => y.id === gid);
    if (!g) return fail('Group not found.', { notFound: true });
    const list = ids(req.playerIds, 60);
    if (!list.length) return fail('Choose at least one player.');
    const { all, ok: fine } = await eligibleIds(e);
    const bad = list.filter((pid) => !fine.has(pid));
    if (bad.length) return fail(bad.map((pid) => nameOf(all.find((p) => p.id === pid)) || 'An unknown account').join(', ') + (bad.length === 1 ? ' is' : ' are') + ' not an approved, active ' + (e.is_test ? 'test ' : '') + 'player.');
    const ops = [], moved = [], added = [];
    for (const pid of list) {
      const cur = groupOfPlayer(x, pid);
      if (cur === gid) continue;
      if (cur) {
        const from = x.groups.find((y) => y.id === cur);
        if (!(req.move === true || req.move === 'true')) return fail(nameOf(all.find((p) => p.id === pid)) + ' is already in ' + (from ? from.name : 'another group') + '. A player is in one group of an event.', { inGroup: cur });
        const busy = x.matches.find((m) => m.players.some((s) => s.player_id === pid));
        if (busy) return fail(nameOf(all.find((p) => p.id === pid)) + ' plays for ' + (from ? from.name : 'their group') + ' in match ' + busy.match_no + '. Change that match first.');
        ops.push({ op: 'update', table: 'event_group_members', key: { player_id: pid }, row: { group_id: gid, added_by: who.userId } });
        moved.push(pid);
      } else { ops.push({ op: 'insert', table: 'event_group_members', row: { group_id: gid, player_id: pid, added_by: who.userId } }); added.push(pid); }
    }
    if (!ops.length) return fail('Those players are already in ' + g.name + '.');
    // the event's players list follows (an account added by hand is enrolled, kind MANUAL)
    const eps = must(await db.from('event_players').select('id,player_id,status').eq('event_id', e.id));
    for (const pid of added.concat(moved)) {
      const ep = eps.find((r) => r.player_id === pid);
      if (!ep) ops.push({ op: 'insert', table: 'event_players', row: { id: 'ep_' + globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16), player_id: pid, source_name: nameOf(all.find((p) => p.id === pid)), status: 'ENROLLED', match_kind: 'MANUAL', group_name: g.name } });
      else ops.push({ op: 'update', table: 'event_players', key: { id: ep.id }, row: { status: 'ENROLLED', group_name: g.name } });
    }
    const w = await write(e, who, req, ops, [{ action: 'MEMBERS_ADDED', detail: { groupId: gid, group: g.name, added, moved } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  R['events/members/remove'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e), gid = clean(req.groupId, 60), pid = clean(req.playerId, 60), g = x.groups.find((y) => y.id === gid);
    if (!g || groupOfPlayer(x, pid) !== gid) return fail('That player is not in this group.');
    const played = x.matches.find((m) => G.DONE.includes(m.status) && m.players.some((s) => s.player_id === pid));
    if (played) return fail('This player has played match ' + played.match_no + ' for ' + g.name + ', so stays in the group. Their results count for the group.');
    const ops = [];
    for (const m of x.matches) for (const s of m.players) if (s.player_id === pid) ops.push({ op: 'delete', table: 'event_match_players', key: { match_id: m.id, side: s.side, slot: s.slot } });
    if (x.final && (x.final.pair_a.includes(pid) || x.final.pair_b.includes(pid))) return fail('This player is picked for the final. Change the final pair first.');
    ops.push({ op: 'delete', table: 'event_group_members', key: { player_id: pid } });
    const ep = must(await db.from('event_players').select('id').eq('event_id', e.id).eq('player_id', pid).maybeSingle());
    if (ep) ops.push({ op: 'update', table: 'event_players', key: { id: ep.id }, row: { status: 'REMOVED', group_name: '' } });
    const w = await write(e, who, req, ops, [{ action: 'MEMBER_REMOVED', detail: { groupId: gid, group: g.name, playerId: pid, unpaired: ops.filter((o) => o.table === 'event_match_players').length } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  R['events/captain'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e), gid = clean(req.groupId, 60), pid = clean(req.playerId, 60), g = x.groups.find((y) => y.id === gid);
    if (!g) return fail('Group not found.', { notFound: true });
    if (pid && groupOfPlayer(x, pid) !== gid) return fail('The captain must be a member of the group.');
    const w = await write(e, who, req, [{ op: 'update', table: 'event_groups', key: { id: gid }, row: { captain_id: pid } }], [{ action: 'CAPTAIN_SET', detail: { groupId: gid, group: g.name, from: g.captain_id, to: pid } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  R['events/courts/set'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const list = ids(req.courtIds, 40), x = await loadModel(e);
    const active = x.appCourts.filter((c) => c.isActive !== false);
    if (list.some((id) => !active.some((c) => c.id === id))) return fail('Choose active courts only.');
    const ops = x.courts.map((c) => ({ op: 'delete', table: 'event_courts', key: { court_id: c.court_id } }))
      .concat(list.map((id, i) => ({ op: 'insert', table: 'event_courts', row: { court_id: id, name: active.find((c) => c.id === id).name, sort: i } })),
        [{ op: 'update', table: 'events', row: { court_ids: list, courts_count: list.length } }]);
    const w = await write(e, who, req, ops, [{ action: 'COURTS_SET', detail: { from: x.courts.map((c) => c.court_id), to: list } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };

  // ---- the schedule
  const newId = (p) => p + '_' + globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  R['events/schedule/generate'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e);
    if (x.matches.some((m) => m.stage === 'GROUP' && (G.DONE.includes(m.status) || m.status === 'LIVE'))) return fail('Some matches are being played or have results. A new schedule would replace them; change single matches instead.');
    if (x.final) return fail('The final is set up. Reset it first.');
    const small = x.groups.filter((g) => membersOf(x, g.id).length < 2);
    if (x.groups.length < 2) return fail('Add at least two groups first.');
    const plan = G.generate({ groups: x.groups.map((g) => ({ id: g.id, members: membersOf(x, g.id) })), perFixture: req.perFixture, legs: req.legs, autoPairs: req.autoPairs !== false && req.autoPairs !== 'false',
      courts: x.courts.sort((a, b) => a.sort - b.sort).map((c) => c.court_id), date: M.validDate(req.date) ? req.date : e.event_date, start: M.validTime(req.start) ? req.start : e.start_time,
      minutes: req.minutes || e.match_minutes || 30, gap: req.gap, newId });
    if (small.length) plan.warnings.unshift(small.map((g) => g.name).join(', ') + (small.length === 1 ? ' has' : ' have') + ' fewer than two players.');
    const totals = { rounds: plan.rounds.length, fixtures: plan.fixtures.length, matches: plan.matches.length, paired: plan.matches.filter((m) => m.players.length === 4).length };
    if (req.preview === true || req.preview === 'true') {
      const gname = new Map(x.groups.map((g) => [g.id, g.name]));
      return ok({ preview: true, totals, warnings: plan.warnings, matches: plan.matches.slice(0, 200).map((m) => ({ no: m.match_no, round: (plan.rounds.find((r) => r.id === m.round_id) || {}).name, groupA: gname.get(m.group_a_id), groupB: gname.get(m.group_b_id), courtId: m.court_id, date: m.match_date, start: m.start_time, end: m.end_time, paired: m.players.length === 4 })) });
    }
    const ops = [];
    x.matches.filter((m) => m.stage === 'GROUP').forEach((m) => ops.push({ op: 'delete', table: 'event_matches', key: { id: m.id } }));
    x.fixtures.forEach((f) => ops.push({ op: 'delete', table: 'event_fixtures', key: { id: f.id } }));
    x.rounds.filter((r) => r.stage === 'GROUP').forEach((r) => ops.push({ op: 'delete', table: 'event_rounds', key: { id: r.id } }));
    plan.rounds.forEach((r) => ops.push({ op: 'insert', table: 'event_rounds', row: r }));
    plan.fixtures.forEach((f) => ops.push({ op: 'insert', table: 'event_fixtures', row: f }));
    plan.matches.forEach((m) => { const { players, ...row } = m; ops.push({ op: 'insert', table: 'event_matches', row }); players.forEach((p) => ops.push({ op: 'insert', table: 'event_match_players', row: Object.assign({ match_id: m.id }, p) })); });
    const w = await write(e, who, req, ops, [{ action: 'SCHEDULE_GENERATED', detail: Object.assign({ perFixture: Number(req.perFixture) || 1, legs: Number(req.legs) === 2 ? 2 : 1, replaced: x.matches.filter((m) => m.stage === 'GROUP').length }, totals) }]);
    if (w.error) return w.error;
    return after(e, who, w.res, { totals, warnings: plan.warnings });
  };

  async function checkMatch(x, e, m, pairA, pairB) {
    for (const [side, list] of [['A', pairA], ['B', pairB]]) {
      if (!list.length) continue;
      const why = G.pairProblem(m, side, list, (gid) => membersOf(x, gid));
      if (why) return 'Side ' + side + ': ' + why;
    }
    const all = pairA.concat(pairB);
    if (new Set(all).size !== all.length) return 'A player cannot be on both sides.';
    const others = x.matches.filter((y) => y.id !== m.id).map((y) => Object.assign({}, y, { players: y.players }));
    const mine = Object.assign({}, m, { players: all.map((pid) => ({ player_id: pid })) });
    const c = G.clashes(others.concat([mine]), e.match_minutes || 30).filter((k) => k.a === m.id || k.b === m.id);
    if (c.length) {
      const other = x.matches.find((y) => y.id === (c[0].a === m.id ? c[0].b : c[0].a));
      if (c[0].kind === 'COURT') return 'The court is already used by match ' + (other ? other.match_no : '') + ' at that time.';
      const people = await playersByIds([c[0].playerId]);
      return (nameOf(people.get(c[0].playerId)) || 'A player') + ' already plays match ' + (other ? other.match_no : '') + ' at that time.';
    }
    return '';
  }
  R['events/match/save'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e), inp = req.match && typeof req.match === 'object' ? req.match : {};
    const mid = clean(inp.id, 60), cur = mid ? x.matches.find((m) => m.id === mid) : null;
    if (mid && !cur) return fail('Match not found.', { notFound: true });
    if (cur && (G.DONE.includes(cur.status))) return fail('This match has a result. Remove the result first to change the match.');
    if (cur && cur.stage === K.KO_STAGE) return saveKnockout(x, e, who, req, cur, inp);
    const ga = cur && cur.stage === 'FINAL' ? cur.group_a_id : clean(inp.groupA, 60), gb = cur && cur.stage === 'FINAL' ? cur.group_b_id : clean(inp.groupB, 60);
    if (!x.groups.some((g) => g.id === ga) || !x.groups.some((g) => g.id === gb)) return fail('Choose the two groups that play.');
    if (ga === gb) return fail('A match is played between two different groups.');
    const date = clean(inp.date, 10), start = M.normTime(inp.start) || '', end = M.normTime(inp.end) || '', court = clean(inp.court, 60);
    if (date && !M.validDate(date)) return fail('The date is not valid.');
    if (inp.start && !start) return fail('The start time is not valid (HH:MM).');
    if (inp.end && !end) return fail('The end time is not valid (HH:MM).');
    if (start && end && G.toMin(end) <= G.toMin(start)) return fail('The match ends before it starts.');
    if (court && !x.appCourts.some((c) => c.id === court && c.isActive !== false)) return fail('Choose one of the active courts.');
    let roundId = clean(inp.roundId, 60), newRound = null;
    if (roundId === 'new') {      // 26cy: this match starts the next round ("Round 3")
      const name = nextRoundName(x), k = /(\d+)$/.exec(name);
      const same = x.rounds.find((r) => r.stage !== 'FINAL' && G.roundKey(r.name || 'Round ' + r.number) === G.roundKey(name));
      if (same) roundId = same.id;
      else { roundId = newId('er'); newRound = { id: roundId, number: k ? Number(k[1]) : x.rounds.length + 1, name, round_date: clean(inp.date, 10), stage: 'GROUP' }; }
    } else if (roundId && !x.rounds.some((r) => r.id === roundId)) return fail('Round not found.');
    const pairA = ids(inp.pairA), pairB = ids(inp.pairB);
    if (cur && cur.stage === 'FINAL' && (pairA.length || pairB.length) && (String(pairA) !== String(x.final ? x.final.pair_a : '') || String(pairB) !== String(x.final ? x.final.pair_b : ''))) return fail('The final\'s pairs are picked by the captains (Championship Final).');
    const id = cur ? cur.id : newId('em');
    const m = { id, stage: cur ? cur.stage : 'GROUP', group_a_id: ga, group_b_id: gb, match_date: date, start_time: start, end_time: end, court_id: court, status: cur ? cur.status : 'SCHEDULED' };
    const problem = await checkMatch(x, e, m, pairA, pairB);
    if (problem) return fail(problem);
    const row = { round_id: roundId || (cur ? cur.round_id : ''), group_a_id: ga, group_b_id: gb, match_date: date, start_time: start, end_time: end, court_id: court, notes: clean(inp.notes, 500) };
    const ops = newRound ? [{ op: 'insert', table: 'event_rounds', row: newRound }] : [];
    if (cur) {
      cur.players.forEach((s) => ops.push({ op: 'delete', table: 'event_match_players', key: { match_id: id, side: s.side, slot: s.slot } }));
      ops.push({ op: 'update', table: 'event_matches', key: { id }, row: Object.assign(row, { version: cur.version + 1, updated_at: now().toISOString() }) });
    } else {
      const fx = x.fixtures.find((f) => f.round_id === row.round_id && [f.group_a_id, f.group_b_id].sort().join() === [ga, gb].sort().join());
      let fid = fx ? fx.id : '';
      if (!fx) { fid = newId('ef'); ops.push({ op: 'insert', table: 'event_fixtures', row: { id: fid, round_id: row.round_id, group_a_id: ga, group_b_id: gb } }); }
      ops.push({ op: 'insert', table: 'event_matches', row: Object.assign(row, { id, fixture_id: fid, stage: 'GROUP', match_no: x.matches.reduce((n, y) => Math.max(n, y.match_no), 0) + 1 }) });
    }
    pairA.forEach((pid, i) => ops.push({ op: 'insert', table: 'event_match_players', row: { match_id: id, side: 'A', slot: i + 1, player_id: pid, group_id: ga } }));
    pairB.forEach((pid, i) => ops.push({ op: 'insert', table: 'event_match_players', row: { match_id: id, side: 'B', slot: i + 1, player_id: pid, group_id: gb } }));
    const before = cur ? { date: cur.match_date, start: cur.start_time, end: cur.end_time, court: cur.court_id, pairA: cur.players.filter((s) => s.side === 'A').map((s) => s.player_id), pairB: cur.players.filter((s) => s.side === 'B').map((s) => s.player_id) } : null;
    const afterRow = { date, start, end, court, pairA, pairB };
    const w = await write(e, who, req, ops, [{ action: cur ? 'MATCH_UPDATED' : 'MATCH_ADDED', detail: { matchId: id, before, after: afterRow } }]);
    if (w.error) return w.error;
    let notified = null;
    if (cur && notifyMatch) notified = await notifyMatch(e, x, cur, afterRow, who);
    return after(e, who, w.res, { matchId: id, notified });
  };
  // 26ct: a knockout match: its time, court and notes change here; its pairs come from the flights and winners (knockout.js)
  async function saveKnockout(x, e, who, req, cur, inp) {
    const date = clean(inp.date, 10), start = M.normTime(inp.start) || '', end = M.normTime(inp.end) || '', court = clean(inp.court, 60);
    if (date && !M.validDate(date)) return fail('The date is not valid.');
    if (inp.start && !start) return fail('The start time is not valid (HH:MM).');
    if (inp.end && !end) return fail('The end time is not valid (HH:MM).');
    if (start && end && G.toMin(end) <= G.toMin(start)) return fail('The match ends before it starts.');
    if (court && !x.appCourts.some((c) => c.id === court && c.isActive !== false)) return fail('Choose one of the active courts.');
    const row = { match_date: date, start_time: start, end_time: end, court_id: court, notes: clean(inp.notes, 500), version: cur.version + 1, updated_at: now().toISOString() };
    const w = await write(e, who, req, [{ op: 'update', table: 'event_matches', key: { id: cur.id }, row }], [{ action: 'MATCH_UPDATED', detail: { matchId: cur.id, before: { date: cur.match_date, start: cur.start_time, end: cur.end_time, court: cur.court_id }, after: { date, start, end, court } } }]);
    if (w.error) return w.error;
    return after(e, who, w.res, { matchId: cur.id });
  }
  /** 26ct: the knockout matches' pairs from the flights and winners, written when something changed. Returns the changes. */
  async function fillKnockouts(e, who) {
    const x = await loadModel(e);
    const f = K.fillOps(x.groups, x.matches, now().toISOString());
    if (!f.ops.length) return [];
    const w = await write(e, who, {}, f.ops, [{ action: 'KNOCKOUT_FILLED', detail: { changed: f.changed } }], { noVersion: true });
    if (w.error) { console.error('knockout fill failed', e.id); return []; }      // the result stands; "Fill the knockout pairs" retries
    return f.changed;
  }
  R['events/knockout/fill'] = async (req, who, access, e) => {
    if (e.model === 'LEGACY') return fail(LEGACY_MSG);
    if (['CANCELLED'].includes(e.status)) return fail('This event is cancelled.');
    const changed = await fillKnockouts(e, who);
    return after(e, who, null, { filled: new Set(changed.map((c) => c.matchNo)).size });
  };
  R['events/match/status'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e), m = x.matches.find((y) => y.id === clean(req.matchId, 60)), st = clean(req.status, 20);
    if (!m) return fail('Match not found.', { notFound: true });
    if (!['SCHEDULED', 'LIVE', 'CANCELLED'].includes(st)) return fail('Choose Scheduled, Live or Cancelled.');
    if (G.DONE.includes(m.status)) return fail('This match has a result. Remove the result first.');
    if (st === 'CANCELLED' && m.stage === 'FINAL') return fail('Reset the final instead.');
    const w = await write(e, who, req, [{ op: 'update', table: 'event_matches', key: { id: m.id }, row: { status: st, version: m.version + 1, updated_at: now().toISOString() } }], [{ action: 'MATCH_STATUS', detail: { matchId: m.id, matchNo: m.match_no, from: m.status, to: st } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  R['events/match/delete'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e), m = x.matches.find((y) => y.id === clean(req.matchId, 60));
    if (!m) return fail('Match not found.', { notFound: true });
    if (m.stage === 'FINAL') return fail('Reset the final instead.');
    if (G.DONE.includes(m.status)) return fail('A match with a result cannot be deleted.');
    const w = await write(e, who, req, [{ op: 'delete', table: 'event_matches', key: { id: m.id } }], [{ action: 'MATCH_DELETED', detail: { matchId: m.id, matchNo: m.match_no } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };

  // ---- results
  R['events/result'] = async (req, who, access, e) => {
    if (e.model === 'LEGACY') return fail(LEGACY_MSG);
    if (e.status === 'COMPLETED' && who.role !== 'admin') return fail('This event is completed. Only an admin can change its results.', { forbidden: true });
    if (!['PUBLISHED', 'ACTIVE', 'COMPLETED'].includes(e.status)) return fail(e.status === 'CANCELLED' ? 'This event is cancelled.' : 'Publish the event before entering results.');
    const action = clean(req.step, 10).toUpperCase();
    const num = (v) => (v === '' || v == null ? null : Number(v));
    let sa = num(req.scoreA), sb = num(req.scoreB), ta = null, tb = null, ss = '';
    if (['ENTER', 'EDIT'].includes(action) && String(req.setScores || '').trim()) {      // 26ct: set scores give the games and the sets
      const p = K.parseSets(req.setScores);
      if (p.error) return fail(p.error);
      sa = p.gamesA; sb = p.gamesB; ta = p.setsA; tb = p.setsB; ss = p.text;
    }
    if (['ENTER', 'EDIT'].includes(action) && !ss && G.scoringOf(e).mode === 'SETS') {      // 26cw: points come from sets
      const mm = must(await db.from('event_matches').select('stage').eq('event_id', e.id).eq('id', clean(req.matchId, 60)))[0];
      if (mm && mm.stage !== 'FINAL') return fail('This event counts points per set: enter the set scores, for example 5-3 4-5 10-8.');
    }
    if (['ENTER', 'EDIT'].includes(action) && (!Number.isInteger(sa) || !Number.isInteger(sb))) return fail('Enter the games each pair won (whole numbers).');
    try {
      await rpc('events_result', { p: { eventId: e.id, matchId: clean(req.matchId, 60), version: Number(req.version), action, scoreA: sa, scoreB: sb, setsA: ta, setsB: tb, setScores: ss, confirm: req.confirm === true || req.confirm === 'true', reason: clean(req.reason, 300), actorId: who.userId, actorRole: who.role } });
    } catch (err) {
      if (err.user) return fail(err.message.charAt(0).toUpperCase() + err.message.slice(1) + '.', { conflict: /changed meanwhile/.test(err.message) });
      throw err;
    }
    const filled = await fillKnockouts(await loadEvent(e.id), who);
    return after(e, who, null, { filled: new Set(filled.map((c) => c.matchNo)).size });
  };
  R['events/tie/set'] = async (req, who, access, e) => {
    if (e.model === 'LEGACY') return fail(LEGACY_MSG);
    if (e.status === 'CANCELLED' || (e.status === 'COMPLETED' && who.role !== 'admin')) return fail('This event cannot be changed.');
    const x = await loadModel(e), order = ids(req.order, 60);
    const table = G.standings(x.groups, x.matches, sco(x)), scoring = G.scoringOf(x.e);
    const rows = order.map((gid) => table.find((r) => r.groupId === gid));
    if (order.length < 2 || rows.some((r) => !r)) return fail('Put at least two groups in order.');
    if (rows.some((r) => !G.isLevel(r, rows[0], scoring))) return fail(scoring.mode === 'SETS' ? 'Only groups that are level on points, matches won, set difference, game difference and games conceded can be put in order by hand.' : 'Only groups that are level on points, games won and difference can be put in order by hand.');
    const ops = order.map((gid, i) => ({ op: 'update', table: 'event_groups', key: { id: gid }, row: { tie_order: i + 1 } }));
    const w = await write(e, who, req, ops, [{ action: 'TIE_DECIDED', detail: { order, names: order.map((gid) => x.groups.find((g) => g.id === gid).name), level: { points: rows[0].points, gamesWon: rows[0].gamesWon, diff: rows[0].diff } } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };

  // ---- the championship final
  R['events/final/open'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e);
    if (x.final) return fail('The final is already set up.');
    const f = G.finalists(G.standings(x.groups, x.matches, sco(x)), x.matches, G.scoringOf(x.e));
    if (f.error) return fail(f.error);
    const rid = newId('er'), mid = newId('em');
    const ops = [
      { op: 'insert', table: 'event_rounds', row: { id: rid, number: 1, name: 'Championship Final', round_date: e.end_date || e.event_date || '', stage: 'FINAL' } },
      { op: 'insert', table: 'event_matches', row: { id: mid, round_id: rid, stage: 'FINAL', match_no: x.matches.reduce((n, y) => Math.max(n, y.match_no), 0) + 1, group_a_id: f.a, group_b_id: f.b, match_date: e.end_date || e.event_date || '' } },
      { op: 'insert', table: 'event_finals', row: { group_a_id: f.a, group_b_id: f.b, match_id: mid, status: 'OPEN', created_by: who.userId } },
    ];
    const w = await write(e, who, req, ops, [{ action: 'FINAL_OPENED', detail: { groupA: f.a, groupB: f.b, names: [x.groups.find((g) => g.id === f.a).name, x.groups.find((g) => g.id === f.b).name] } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  R['events/final/reset'] = async (req, who, access, e) => {
    const why = playable(e); if (why) return fail(why);
    const x = await loadModel(e);
    if (!x.final) return fail('There is no final yet.');
    const fm = x.matches.find((m) => m.id === x.final.match_id);
    if (fm && G.DONE.includes(fm.status)) return fail('The final has a result. Remove it first.');
    const ops = [{ op: 'delete', table: 'event_finals', key: { group_a_id: x.final.group_a_id } }];
    if (fm) ops.push({ op: 'delete', table: 'event_matches', key: { id: fm.id } });
    x.rounds.filter((r) => r.stage === 'FINAL').forEach((r) => ops.push({ op: 'delete', table: 'event_rounds', key: { id: r.id } }));
    const w = await write(e, who, req, ops, [{ action: 'FINAL_RESET', detail: {} }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  // ANY: the captain of a finalist group picks its pair; a manager may pick for either side
  R['events/final/pick'] = async (req, who) => {
    const e = await loadEvent(req.id);
    if (!e) return fail('Event not found.', { notFound: true });
    if (e.model === 'LEGACY') return fail(LEGACY_MSG);
    const side = clean(req.side, 1).toUpperCase();
    if (!['A', 'B'].includes(side)) return fail('Choose a side.');
    const x = await loadModel(e);
    if (!x.final) return fail('There is no final yet.');
    const gid = side === 'A' ? x.final.group_a_id : x.final.group_b_id, g = x.groups.find((y) => y.id === gid);
    const access = await accessOf(who);
    const manager = M.canManage(who.role, access, managesWith(e, who, await staffOf(e.id)));
    const captain = g && g.captain_id === who.userId && (SHOWN.includes(e.status));
    if (!manager && !captain) return fail('Only ' + (g ? g.name : 'the group') + '\'s captain or an event manager can pick this pair.', { forbidden: true });
    if (!M.editable(e)) return fail('This event cannot be changed.');
    const fm = x.matches.find((m) => m.id === x.final.match_id);
    if (!fm || G.DONE.includes(fm.status)) return fail('The final has been played.');
    const pair = ids(req.playerIds);
    const why = G.pairProblem(fm, side, pair, (id) => membersOf(x, id));
    if (why) return fail(why);
    const other = side === 'A' ? x.final.pair_b : x.final.pair_a;
    const ops = fm.players.filter((s) => s.side === side).map((s) => ({ op: 'delete', table: 'event_match_players', key: { match_id: fm.id, side: s.side, slot: s.slot } }));
    pair.forEach((pid, i) => ops.push({ op: 'insert', table: 'event_match_players', row: { match_id: fm.id, side, slot: i + 1, player_id: pid, group_id: gid } }));
    ops.push({ op: 'update', table: 'event_finals', key: { group_a_id: x.final.group_a_id }, row: side === 'A' ? { pair_a: pair, picked_a_by: who.userId, status: other.length === 2 ? 'READY' : 'OPEN', updated_at: now().toISOString() } : { pair_b: pair, picked_b_by: who.userId, status: other.length === 2 ? 'READY' : 'OPEN', updated_at: now().toISOString() } });
    const w = await write(e, who, req, ops, [{ action: 'FINAL_PAIR_PICKED', detail: { side, groupId: gid, group: g ? g.name : '', pair, by: manager ? 'manager' : 'captain' } }], { noVersion: true });
    if (w.error) return w.error;
    const e2 = await loadEvent(e.id);
    return ok({ event: M.eventOut(e2), play: await modelOut(await loadModel(e2), who.userId, { forPlayer: !manager }) });
  };

  // ---- what players (and anyone signed in) see
  async function manages(e, who) { return M.canManage(who.role, await accessOf(who), managesWith(e, who, await staffOf(e.id))); }
  async function canSee(e, who) {
    if (!e) return false;
    if (e.model === 'LEGACY') return false;
    if (await manages(e, who)) return true;
    if (!(SHOWN.includes(e.status) || (e.status === 'CANCELLED' && e.published_at))) return false;
    if (e.is_test) { const me = must(await db.from('players').select('is_test_player').eq('id', who.userId).maybeSingle()); return !!(me && me.is_test_player); }
    return true;
  }
  async function viewOf(e, who) {
    const today = M.dubaiToday(now());
    const x = await loadModel(e);
    const updates = must(await db.from('event_updates').select('id,title,body,at,audience').eq('event_id', e.id).order('at', { ascending: false }).limit(30));
    const play = await modelOut(x, who.userId, { forPlayer: !(await manages(e, who)) });
    const gname = play.me ? play.me.group : '', gpool = play.me ? play.me.pool : '';
    return {
      event: { id: e.id, code: e.code, name: e.name, description: e.description, format: e.format, formatLabel: M.FORMAT_LABEL[e.format], category: e.category, categoryLabel: M.CATEGORY_LABEL[e.category],
        status: e.status, statusLabel: M.STATUS_LABEL[e.status], phase: M.phaseOf(e, today), eventDate: e.event_date, endDate: e.end_date, startTime: e.start_time, endTime: e.end_time, venue: e.venue,
        imageUrl: e.image_url, matchFormat: e.match_format, scoringRules: e.scoring_rules, rules: e.rules, specialInstructions: e.special_instructions, cancelReason: e.cancel_reason, isTest: !!e.is_test },
      play, me: play.me,
      updates: updates.filter((u) => !(u.audience || []).length || u.audience.includes(who.userId) || (gname && u.audience.includes(gname)) || (gpool && u.audience.includes(gpool))).map((u) => ({ id: u.id, title: u.title, body: u.body, at: u.at })),
    };
  }
  R['events/view'] = async (req, who) => {
    const e = await loadEvent(req.id);
    if (!(await canSee(e, who))) return fail('Event not found.', { notFound: true });
    return ok(await viewOf(e, who));
  };
  R['events/browse'] = async (req, who) => {
    const me = must(await db.from('players').select('is_test_player').eq('id', who.userId).maybeSingle());
    const rows = must(await db.from('events').select('*').in('status', SHOWN)).filter((e) => e.model !== 'LEGACY' && (!e.is_test || (me && me.is_test_player)));
    const mine = new Set(must(await db.from('event_group_members').select('event_id').eq('player_id', who.userId)).map((m) => m.event_id));
    const champs = rows.filter((e) => e.champion_group_id).map((e) => e.champion_group_id);
    const cg = champs.length ? must(await db.from('event_groups').select('id,name').in('id', champs)) : [];
    const today = M.dubaiToday(now());
    return ok({ events: rows.map((e) => ({ id: e.id, code: e.code, name: e.name, eventDate: e.event_date, startTime: e.start_time, venue: e.venue, imageUrl: e.image_url, status: e.status, statusLabel: M.STATUS_LABEL[e.status],
      phase: M.phaseOf(e, today), formatLabel: M.FORMAT_LABEL[e.format], mine: mine.has(e.id), champion: (cg.find((g) => g.id === e.champion_group_id) || {}).name || '' }))
      .sort((a, b) => (a.phase === 'completed') - (b.phase === 'completed') || String(a.eventDate).localeCompare(String(b.eventDate))) });
  };
  // ---- 26cb: hide each round's matches and results from players until the round is finished (managers)
  R['events/rounds/hide'] = async (req, who, access, e) => {
    if (e.model === 'LEGACY') return fail(LEGACY_MSG);
    if (['CANCELLED', 'COMPLETED'].includes(e.status)) return fail('This event cannot be changed.');
    const on = req.hide === true || req.hide === 'true' || req.hide === 'on';
    const settings = Object.assign({}, e.settings || {}, { hideRounds: on });
    const w = await write(e, who, req, [{ op: 'update', table: 'events', key: { id: e.id }, row: { settings } }], [{ action: 'ROUNDS_VISIBILITY', detail: { hideRounds: on } }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  // 26cw: how the groups score: 3 per match won (MATCHES) or points per set won, per round (SETS). Standings are counted again.
  R['events/scoring/save'] = async (req, who, access, e) => {
    if (e.model === 'LEGACY') return fail(LEGACY_MSG);
    if (e.status === 'CANCELLED' || (e.status === 'COMPLETED' && who.role !== 'admin')) return fail('This event cannot be changed.');
    const mode = clean(req.mode, 10).toUpperCase();
    if (!['MATCHES', 'SETS'].includes(mode)) return fail('Choose how the groups score.');
    const perRound = {};
    const inp = req.perRound && typeof req.perRound === 'object' && !Array.isArray(req.perRound) ? req.perRound : {};
    for (const [k, v] of Object.entries(inp).slice(0, 40)) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 9) return fail('Points per set are whole numbers from 0 to 9.');
      perRound[G.roundKey(clean(k, 60))] = n;
    }
    const scoring = mode === 'SETS' ? { mode, perRound } : { mode };
    const extra = { scoring };
    if (req.raceTo && typeof req.raceTo === 'object' && !Array.isArray(req.raceTo)) {      // 26cz: race to N games per round ('' / 0 = not set)
      const raceTo = {};
      for (const [k, v] of Object.entries(req.raceTo).slice(0, 40)) {
        if (v === '' || v == null || Number(v) === 0) continue;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 9) return fail('Race to is a whole number of games from 1 to 9.');
        raceTo[G.roundKey(clean(k, 60))] = n;
      }
      extra.raceTo = raceTo;
    }
    const settings = Object.assign({}, e.settings || {}, extra);
    const w = await write(e, who, req, [{ op: 'update', table: 'events', key: { id: e.id }, row: { settings } }], [{ action: 'SCORING_CHANGED', detail: scoring }]);
    if (w.error) return w.error;
    return after(e, who, w.res);
  };
  R['events/history'] = async (req, who, access, e) => {
    const rows = must(await db.from('event_match_results').select('*').eq('event_id', e.id).order('seq', { ascending: false }).limit(300));
    const x = await loadModel(e);
    const people = await playersByIds(rows.map((r) => r.by_id));
    return ok({ results: rows.map((r) => { const m = x.matches.find((y) => y.id === r.match_id); return { seq: r.seq, at: r.at, action: r.action, actionLabel: RESULT_ACTION_LABEL[r.action], matchId: r.match_id, matchNo: m ? m.match_no : '', stage: m ? m.stage : '', scoreA: r.score_a, scoreB: r.score_b, setScores: r.set_scores || '', status: r.status, reason: r.reason, by: nameOf(people.get(r.by_id)) || r.by_id }; }) });
  };

  return { R, loadModel, modelOut, viewOf, canSee, membersOf, groupOfPlayer, LEGACY_MSG };
}
