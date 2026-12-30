/*
 * v26ba: Statistics / Facts. Records, streaks, milestones, awards, insights and fun facts of one tournament or league,
 * worked out live from the finished results (nothing is stored, so every new or corrected score changes them at once).
 * Pure functions, no DOM: the browser and the Node tests use the same file. ES5 only, like the engine.
 *
 *   PadelStats.forTournament(E, s, tournamentId, filter)  -> report
 *   PadelStats.forLeague(E, s, leagueId, filter)          -> report
 *   PadelStats.forEventPlay(play, info, filter)           -> report   (26cs: an independent event, from the `play` the events API sends)
 *   PadelStats.compute(event, filter)                     -> report   (event = the normalised shape below; used by the tests)
 *
 * filter: { group: groupId | divisionId, entity: teamId | playerId, stage: 'GROUP' | 'QUAL' | 'MAIN' | 'PLATE' | 'KO' | 'W<n>' }
 *
 * The data has no match start/finish times, no time a result was entered and no game-by-game order, so the records
 * that need them come back as { empty: '<why>' } and the page shows a quiet empty state instead of made-up numbers.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PadelStats = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var WHY = {
    duration: 'Match start and finish times are not recorded yet, so durations cannot be measured.',
    entered: 'The moment a result is entered is not stored yet, so this cannot be shown.',
    gameOrder: 'Scores are stored per match (and per set in knockouts), not game by game.',
    sets: 'Needs matches played in sets. Only knockout stages set to 2 or more sets record the first set.',
    seeds: 'Needs a player ranking for the players (set on their profile by the organizer), so seeds can be compared.',
    knockout: 'Shown once the knockout draw has been played.',
    groupsDone: 'Shown once a group has finished all its matches.',
    few: 'Not enough finished matches yet.',
    none: 'No finished matches yet.'
  };
  var KO_ORDER = { GROUP: 0, ROUND128: 1, ROUND64: 2, ROUND32: 3, ROUND16: 4, QUARTER: 5, SEMI: 6, FINAL: 7 };

  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function round1(n) { return Math.round(n * 10) / 10; }
  function pct(n) { return Math.round(n * 100); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function cmpStr(a, b) { a = String(a || ''); b = String(b || ''); return a < b ? -1 : a > b ? 1 : 0; }
  function uniq(a) { var o = [], seen = {}; a.forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; o.push(x); } }); return o; }
  function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }
  function listNames(names) { return names.length <= 1 ? (names[0] || '') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]; }

  /* ------------------------------------------------------------------ normalise a tournament */
  function forTournament(E, s, tid, filter) { return compute(tournamentEvent(E, s, tid), filter); }
  function tournamentEvent(E, s, tid) {
    var t = E.tournamentById(s, tid);
    if (!t) return null;
    var am = E.isAmericano(t), unit = am ? 'player' : 'team';
    var groups = E.groupsOf(s, tid).map(function (g) { return { id: g.id, name: g.name }; }), gName = {};
    groups.forEach(function (g) { gName[g.id] = g.name; });
    var ents = {};
    function seedOfPlayer(pid) { var p = E.playerById(s, pid); return p ? E.cleanRanking(p.ranking) : null; }
    function addEnt(id) {
      if (!id || ents[id]) return ents[id];
      var seed = null, name;
      if (am) { var p = E.playerById(s, id); name = p ? E.fullName(p) : 'Player'; seed = seedOfPlayer(id); }
      else {
        name = E.teamName(s, id);
        var tm = E.teamById(s, id), ids = tm ? tm.playerIds || [] : [], seeds = ids.map(seedOfPlayer);
        seed = ids.length && seeds.every(function (x) { return x != null; }) ? sum(seeds) : null;
      }
      ents[id] = { id: id, name: name, seed: seed, groupId: '' };
      return ents[id];
    }
    if (am) E.enrolledPlayerIds(s, tid).forEach(addEnt);
    else E.teamsOf(s, tid).filter(function (x) { return (x.playerIds || []).length >= 2; }).forEach(function (x) { addEnt(x.id); });
    E.groupsOf(s, tid).forEach(function (g) { (am ? g.playerIds : g.teamIds).forEach(function (id) { var e = addEnt(id); if (e) e.groupId = g.id; }); });

    function sideIds(m, side) {
      if (am) return (E.sidePlayers(s, m, side) || []).slice();
      var id = side === 'home' ? m.homeTeamId : m.awayTeamId;
      return id ? [id] : [];
    }
    var pools = (E.POOL_KINDS || ['POOL1', 'POOL2']);
    function stageOf(m) { return m.stage === 'GROUP' ? 'GROUP' : pools.indexOf(m.draw) >= 0 ? 'QUAL' : (m.draw || 'MAIN'); }
    var stageLabel = { GROUP: am ? 'Group Stage (Americano rounds)' : 'Group Stage', QUAL: 'Qualification', MAIN: E.drawLabelT(t, 'MAIN') || 'Main Draw', PLATE: E.drawLabelT(t, 'PLATE') || 'Plate Draw' };
    var all = E.matchesOf(s, tid), matches = [], qualified = [], koAny = [];
    all.forEach(function (m) {
      var st = stageOf(m);
      if (st !== 'GROUP' && E.isReady(m)) {
        var ids = sideIds(m, 'home').concat(sideIds(m, 'away'));
        koAny = koAny.concat(ids);
        if (st === 'MAIN') qualified = qualified.concat(ids);
      }
      if (!E.isPlayed(m) || !E.hasScore(m) || E.isBye(m)) return;
      var home = sideIds(m, 'home'), away = sideIds(m, 'away');
      if (!home.length || !away.length) return;
      home.concat(away).forEach(addEnt);
      var sc = E.setScoresOf(m), gh = num(m.homeScore), ga = num(m.awayScore);
      if (sc && sc.sets && sc.sets.length) {
        gh = sum(sc.sets.map(function (z) { return num(z[0]); })); ga = sum(sc.sets.map(function (z) { return num(z[1]); }));
        if (sc.tb) { if (num(sc.tb[0]) > num(sc.tb[1])) gh++; else if (num(sc.tb[1]) > num(sc.tb[0])) ga++; }
      }
      matches.push({
        id: m.id, stage: st, stageLabel: stageLabel[st] || st, round: m.stage, roundLabel: m.stage === 'GROUP' ? (am ? 'Round ' + m.round : (gName[m.groupId] || 'Group')) : (stageLabel[st] + ' · ' + (E.MATCH_STAGE_LABEL[m.stage] || m.stage)),
        isFinal: m.stage === 'FINAL', groupId: m.stage === 'GROUP' ? m.groupId || '' : '', groupName: m.stage === 'GROUP' ? gName[m.groupId] || '' : '',
        date: m.date || '', time: m.time || '', order: [m.date || '9999', m.time || '99:99', String(KO_ORDER[m.stage] == null ? 0 : KO_ORDER[m.stage]), ('000' + num(m.round)).slice(-3), ('0000' + num(m.slot)).slice(-4)].join('|'),
        home: home, away: away, hs: num(m.homeScore), as: num(m.awayScore), gh: gh, ga: ga, sets: sc ? sc.sets : null, tb: sc ? sc.tb : null,
        unitScore: am && m.stage === 'GROUP' && t.scoringMode !== 'GAMES' ? 'points' : 'games'
      });
    });
    // group positions, only for groups that finished every match (otherwise "position" is not final)
    var groupPos = {}, groupRows = {};
    E.groupsOf(s, tid).forEach(function (g) {
      var gm = all.filter(function (m) { return m.groupId === g.id && m.stage === 'GROUP' && !E.isBye(m); });
      if (!gm.length || !gm.every(E.isPlayed)) return;
      var rows = am ? E.americanoRanking(s, g.id).map(function (r) { return { id: r.playerId, pts: num(r.points), diff: num(r.scored) - num(r.conceded) }; })
        : E.standings(s, g.id).map(function (r) { return { id: r.teamId, pts: num(E.standingPoints(r)), diff: num(r.gamesFor) - num(r.gamesAgainst) }; });
      groupRows[g.id] = rows;
      rows.forEach(function (r, i) { groupPos[r.id] = i + 1; });
    });
    var champion = null, runnerUp = null, o = E.bracketOutcome(s, t, 'MAIN');
    function idsOfTeam(teamId) { if (!teamId) return []; if (!am) return [teamId]; var tm = E.teamById(s, teamId); return tm ? (tm.playerIds || []).slice() : []; }
    if (o && o.winnerTeamId) {
      champion = { ids: idsOfTeam(o.winnerTeamId), name: E.teamName(s, o.winnerTeamId) };
      if (o.runnerUpTeamId) runnerUp = { ids: idsOfTeam(o.runnerUpTeamId), name: E.teamName(s, o.runnerUpTeamId) };
    }
    var finalRank = null;
    if (!am && !E.isMini(t)) { var ov = E.overallRanking(s, tid); if (ov.length) { finalRank = {}; ov.forEach(function (r) { finalRank[r.teamId] = r.rank; }); } }
    return {
      kind: 'tournament', id: t.id, name: t.name, date: t.date || '', unit: unit, unitLabel: am ? 'Player' : 'Team', unitPlural: am ? 'Players' : 'Teams',
      entities: ents, groups: groups, groupLabel: 'Group', matches: matches, scheduled: all.filter(function (m) { return !E.isBye(m); }).length,
      stages: ['GROUP', 'QUAL', 'MAIN', 'PLATE'].filter(function (k) { return matches.some(function (m) { return m.stage === k; }) || all.some(function (m) { return stageOf(m) === k; }); }).map(function (k) { return { id: k, label: stageLabel[k] }; }),
      hasKnockout: all.some(function (m) { return m.stage !== 'GROUP'; }),
      qualified: uniq(qualified.length ? qualified : koAny), groupPos: groupPos, groupRows: groupRows, groupFinished: {},
      champion: champion, runnerUp: runnerUp, championLabel: 'Champion', finalRank: finalRank,
      groupFinishedAt: (function () { var o2 = {}; E.groupsOf(s, tid).forEach(function (g) { if (g.finishedAt) o2[g.id] = g.finishedAt; }); return o2; })()
    };
  }

  /* ------------------------------------------------------------------ normalise a league */
  function forLeague(E, s, lid, filter) { return compute(leagueEvent(E, s, lid), filter); }
  function leagueEvent(E, s, lid) {
    var l = E.leagueById(s, lid);
    if (!l) return null;
    var divs = E.divisionsOfLeague(s, lid).map(function (d) { return { id: d.id, name: d.name }; }), dName = {};
    divs.forEach(function (d) { dName[d.id] = d.name; });
    var ents = {}, memberSeed = {};
    (s.leagueMembers || []).forEach(function (m) { if (m.leagueId === lid && num(m.seed) > 0) memberSeed[m.playerId] = num(m.seed); });
    function addEnt(pid, divId) {
      if (!pid) return null;
      if (!ents[pid]) {
        var p = E.playerById(s, pid), r = p ? E.cleanRanking(p.ranking) : null;
        ents[pid] = { id: pid, name: p ? E.fullName(p) : 'Player', seed: r != null ? r : (memberSeed[pid] || null), groupId: divId || '' };
      }
      if (divId && !ents[pid].groupId) ents[pid].groupId = divId;
      return ents[pid];
    }
    (s.leagueMembers || []).forEach(function (m) { if (m.leagueId === lid && m.kind === 'MEMBER') addEnt(m.playerId, m.divisionId); });
    var all = (s.leagueMatches || []).filter(function (m) { return m.leagueId === lid; }), matches = [], weeks = {};
    all.forEach(function (m) {
      weeks[num(m.weekNo)] = true;
      if (!E.isPlayed(m) || !E.hasScore(m)) return;
      var home = (m.homePlayerIds || []).slice(), away = (m.awayPlayerIds || []).slice();
      if (!home.length || !away.length) return;
      home.concat(away).forEach(function (pid) { addEnt(pid, m.divisionId); });
      matches.push({
        id: m.id, stage: 'W' + num(m.weekNo), stageLabel: 'Week ' + num(m.weekNo), round: 'GROUP', roundLabel: (dName[m.divisionId] || 'Division') + ' · Week ' + num(m.weekNo) + ' · Round ' + num(m.round),
        isFinal: false, groupId: m.divisionId || '', groupName: dName[m.divisionId] || '', date: m.date || '', time: m.time || '',
        order: [m.date || '9999', m.time || '99:99', ('000' + num(m.round)).slice(-3), ('0000' + num(m.slot)).slice(-4)].join('|'),
        home: home, away: away, hs: num(m.homeScore), as: num(m.awayScore), gh: num(m.homeScore), ga: num(m.awayScore), sets: null, tb: null, unitScore: E.isPointsMatch(s, m) ? 'points' : 'games'
      });
    });
    var res = E.leagueResult(s, l), finalRank = null, champion = null, runnerUp = null, closed = l.status === 'closed';
    if (res.rows.length) { finalRank = {}; res.rows.forEach(function (r, i) { if (r.playerId) finalRank[r.playerId] = i + 1; }); }
    if (res.championIds && res.championIds.length) champion = { ids: res.championIds.slice(), name: res.champion };
    if (res.runnerUpIds && res.runnerUpIds.length) runnerUp = { ids: res.runnerUpIds.slice(), name: res.runnerUp };
    return {
      kind: 'league', id: l.id, name: l.name, date: l.startDate || '', unit: 'player', unitLabel: 'Player', unitPlural: 'Players',
      entities: ents, groups: divs, groupLabel: 'Division', matches: matches, scheduled: all.length,
      stages: Object.keys(weeks).map(Number).sort(function (a, b) { return a - b; }).map(function (n) { return { id: 'W' + n, label: 'Week ' + n }; }),
      hasKnockout: false, qualified: [], groupPos: {}, groupRows: {}, champion: champion, runnerUp: runnerUp,
      championLabel: closed ? 'League Champion' : 'League leader', runnerUpLabel: closed ? 'Runner-up' : '2nd place', finalRank: finalRank, groupFinishedAt: {}
    };
  }

  /* ------------------------------------------------------------------ normalise an independent event (26cs) */
  /**
   * An event (js/eventplay.js, events/play.js) is ranked by GROUP only, so the "sides" here are the event's groups (squads), never
   * players: a match adds to the two groups whose pairs played. Only CONFIRMED results count, like the group standings, and a
   * match the viewer may not see yet (hidden round) has no score, so it is left out. No tournament code or data is read.
   * play = the API's `play` object; info = { id, name, date } of the event.
   */
  function forEventPlay(play, info, filter) { return compute(eventPlayEvent(play, info), filter); }
  function eventPlayEvent(play, info) {
    if (!play) return null;
    info = info || {};
    var groups = play.groups || [], ents = {};
    var pools = uniq(groups.map(function (g) { return g.pool || ''; }));
    var byPool = pools.length >= 2 && groups.every(function (g) { return g.pool; });      // pools are the "groups" of the stats when every group has one
    var poolList = byPool ? pools.map(function (p) { return { id: 'P:' + p, name: p }; }) : [];
    var poolOf = {};
    groups.forEach(function (g) { poolOf[g.id] = byPool ? 'P:' + g.pool : ''; ents[g.id] = { id: g.id, name: g.name || 'Group', seed: null, groupId: poolOf[g.id] }; });
    var roundName = {}, roundNo = {};
    (play.rounds || []).forEach(function (r) { roundName[r.id] = r.name || ('Round ' + r.number); roundNo[r.id] = num(r.number); });
    function stageOf(m) { return m.stage === 'FINAL' ? 'FINAL' : 'R:' + (m.roundId || ''); }
    var all = (play.matches || []).filter(function (m) { return m.status !== 'CANCELLED'; }), matches = [], stageSeen = {};
    all.forEach(function (m) {
      var st = stageOf(m);
      if (!stageSeen[st]) stageSeen[st] = { id: st, label: m.stage === 'FINAL' ? 'Championship Final' : roundName[m.roundId] || m.round || 'Matches', no: m.stage === 'FINAL' ? 9999 : m.roundId ? roundNo[m.roundId] || 0 : 9998 };
      if (m.hidden || m.status !== 'CONFIRMED' || m.scoreA == null || m.scoreB == null) return;
      var a = m.groupA && m.groupA.id, b = m.groupB && m.groupB.id;
      if (!a || !b || a === b || !ents[a] || !ents[b]) return;      // 26ct: a knockout match between two pairs of one group is not a group result
      var same = poolOf[a] && poolOf[a] === poolOf[b] ? poolOf[a] : '';
      matches.push({
        id: m.id, stage: st, stageLabel: stageSeen[st].label, round: m.stage === 'FINAL' ? 'FINAL' : 'GROUP',
        roundLabel: (m.stage === 'FINAL' ? 'Championship Final' : (m.round || 'Match ' + m.no)) + (m.court ? ' · ' + m.court : ''),
        isFinal: m.stage === 'FINAL', groupId: same, groupName: same ? same.slice(2) : '', date: m.date || '', time: m.start || '',
        order: [m.date || '9999', m.start || '99:99', m.stage === 'FINAL' ? '1' : '0', ('0000' + num(m.no)).slice(-4)].join('|'),
        home: [a], away: [b], hs: num(m.scoreA), as: num(m.scoreB), gh: num(m.scoreA), ga: num(m.scoreB), sets: null, tb: null, unitScore: 'games'
      });
    });
    var champion = null, runnerUp = null, f = play.final;
    if (play.champion && play.champion.groupId && ents[play.champion.groupId]) {
      champion = { ids: [play.champion.groupId], name: ents[play.champion.groupId].name };
      var other = f && f.groupA && f.groupB ? (f.groupA.id === play.champion.groupId ? f.groupB.id : f.groupB.id === play.champion.groupId ? f.groupA.id : '') : '';
      if (other && ents[other]) runnerUp = { ids: [other], name: ents[other].name };
    }
    var finalRank = null;
    (play.standings || []).forEach(function (r) { if (r.played && r.rank && ents[r.groupId]) { finalRank = finalRank || {}; finalRank[r.groupId] = r.rank; } });
    return {
      kind: 'event', id: info.id || '', name: info.name || 'Event', date: info.date || '', unit: 'group', unitLabel: 'Group', unitPlural: 'Groups',
      entities: ents, groups: poolList, groupLabel: 'Pool', matches: matches, scheduled: all.filter(function (m) { return m.stage !== 'FINAL' || (f && f.matchId === m.id); }).length,
      stages: Object.keys(stageSeen).map(function (k) { return stageSeen[k]; }).sort(function (a, b) { return (a.no - b.no) || cmpStr(a.label, b.label); }).map(function (x) { return { id: x.id, label: x.label }; }),
      hasKnockout: false, qualified: [], groupPos: {}, groupRows: {}, champion: champion, runnerUp: runnerUp,
      championLabel: 'Event Champion', runnerUpLabel: 'Runner-up', championWhy: 'Shown once the Championship Final has been played.', finalRank: finalRank, groupFinishedAt: {}
    };
  }

  /* ------------------------------------------------------------------ the numbers */
  function emptyEnt(e) {
    return { id: e.id, name: e.name, seed: e.seed, groupId: e.groupId, played: 0, wins: 0, losses: 0, ties: 0, gf: 0, ga: 0, seq: [], margins: [], sp: 0, opps: [], beat: [], closeWins: 0, closePlayed: 0, matches: [] };
  }
  function sideOf(m, id) { return m.home.indexOf(id) >= 0 ? 'home' : m.away.indexOf(id) >= 0 ? 'away' : ''; }
  function involves(m, ids) { for (var i = 0; i < ids.length; i++) if (sideOf(m, ids[i])) return true; return false; }
  function total(m) { return m.gh + m.ga; }
  function margin(m) { return Math.abs(m.gh - m.ga); }
  function winnerSide(m) { return m.hs > m.as ? 'home' : m.as > m.hs ? 'away' : ''; }
  function sideSeed(ev, ids) {
    var x = ids.map(function (id) { return ev.entities[id] ? ev.entities[id].seed : null; });
    return x.length && x.every(function (v) { return v != null; }) ? sum(x) : null;
  }

  /** 26dh: sized(m) = the match counts for score-size numbers. In a view that mixes games and points only the games matches do; wins and streaks count every match. */
  function entityStats(ev, ms, sized) {
    sized = sized || function () { return true; };
    var by = {};
    function get(id) { if (!by[id]) by[id] = emptyEnt(ev.entities[id] || { id: id, name: 'Player', seed: null, groupId: '' }); return by[id]; }
    ms.forEach(function (m) {
      ['home', 'away'].forEach(function (side) {
        var mine = side === 'home' ? m.home : m.away, opp = side === 'home' ? m.away : m.home;
        var gf = side === 'home' ? m.gh : m.ga, ga = side === 'home' ? m.ga : m.gh, ws = winnerSide(m), r = !ws ? 'T' : ws === side ? 'W' : 'L';
        mine.forEach(function (id) {
          var e = get(id);
          e.played++; e.seq.push(r); if (sized(m)) { e.sp++; e.gf += gf; e.ga += ga; e.margins.push(gf - ga); } e.opps.push(opp); e.matches.push(m);
          if (r === 'W') { e.wins++; e.beat.push(opp); } else if (r === 'L') e.losses++; else e.ties++;
          if (sized(m) && margin(m) <= 2) { e.closePlayed++; if (r === 'W') e.closeWins++; }
        });
      });
    });
    var list = Object.keys(by).map(function (k) { return by[k]; });
    list.forEach(function (e) {
      e.diff = e.gf - e.ga; e.winPct = e.played ? (e.wins + e.ties * 0.5) / e.played : 0;
      e.avgMargin = e.sp ? e.diff / e.sp : 0; e.avgFor = e.sp ? e.gf / e.sp : 0; e.avgAgainst = e.sp ? e.ga / e.sp : 0;
      e.share = e.gf + e.ga ? e.gf / (e.gf + e.ga) : 0;
      e.longestWin = run(e.seq, function (r) { return r === 'W'; }); e.longestUnbeaten = run(e.seq, function (r) { return r !== 'L'; });
      var cur = 0; for (var i = e.seq.length - 1; i >= 0 && e.seq[i] === 'W'; i--) cur++; e.currentWin = cur;
      var mean = e.avgMargin; e.spread = e.sp ? Math.sqrt(sum(e.margins.map(function (x) { return (x - mean) * (x - mean); })) / e.sp) : 0;
    });
    var strength = {};      // an opponent's strength is its share of points (win 1, tie 0.5) in this view
    list.forEach(function (e) { strength[e.id] = e.winPct; });
    function sideStrength(ids) { var v = ids.map(function (id) { return strength[id] || 0; }); return v.length ? sum(v) / v.length : 0; }
    list.forEach(function (e) {
      e.sos = e.opps.length ? sum(e.opps.map(sideStrength)) / e.opps.length : 0;
      e.beatStrength = e.beat.length ? sum(e.beat.map(sideStrength)) / e.beat.length : 0;
      var half = Math.floor(e.margins.length / 2);
      e.halfDelta = half >= 2 ? sum(e.margins.slice(e.margins.length - half)) / half - sum(e.margins.slice(0, half)) / half : null;
    });
    return list;
  }
  /** v26be: the positions of the longest run (the first one when two are as long). */
  function runIdx(seq, ok) { var best = [], cur = []; seq.forEach(function (r, i) { if (ok(r)) { cur.push(i); if (cur.length > best.length) best = cur.slice(); } else cur = []; }); return best; }
  function run(seq, ok) { var best = 0, cur = 0; seq.forEach(function (r) { if (ok(r)) { cur++; if (cur > best) best = cur; } else cur = 0; }); return best; }
  function perfSort(list, ev) {
    var champ = ev.champion ? ev.champion.ids : [], ru = ev.runnerUp ? ev.runnerUp.ids : [];
    return list.slice().sort(function (a, b) {
      var ca = champ.indexOf(a.id) >= 0 ? 2 : ru.indexOf(a.id) >= 0 ? 1 : 0, cb = champ.indexOf(b.id) >= 0 ? 2 : ru.indexOf(b.id) >= 0 ? 1 : 0;
      return (cb - ca) || (b.winPct - a.winPct) || (b.diff - a.diff) || (b.gf - a.gf) || cmpStr(a.name, b.name);
    });
  }
  /** Leaders of a measure: every entity sharing the best value (joint holders), plus the top 3 for a podium. */
  function lead(list, val, dir, okFn) {
    var xs = list.filter(function (e) { return (!okFn || okFn(e)) && val(e) != null; });
    if (!xs.length) return null;
    xs.sort(function (a, b) { return dir * (val(b) - val(a)) || cmpStr(a.name, b.name); });
    var best = val(xs[0]), top = xs.filter(function (e) { return val(e) === best; });
    return { best: best, holders: top, podium: xs.slice(0, 3), _val: val };
  }

  /* ------------------------------------------------------------------ the report */
  function compute(ev, filter) {
    filter = filter || {};
    if (!ev) return null;
    var seedsWhy = ev.kind === 'event' ? 'Event groups have no ranking before the event, so there is nothing to compare them with.' : WHY.seeds;
    var groupF = filter.group && ev.groups.some(function (g) { return g.id === filter.group; }) ? filter.group : '';
    var stageF = filter.stage || '';
    var entF = filter.entity && ev.entities[filter.entity] ? filter.entity : '';
    var all = ev.matches.slice().sort(function (a, b) { return cmpStr(a.order, b.order) || cmpStr(a.id, b.id); });
    var ms = all.filter(function (m) {
      if (groupF && m.groupId !== groupF) return false;
      if (!stageF) return true;
      if (stageF === 'KO') return m.stage !== 'GROUP' && m.stage.charAt(0) !== 'W';
      return m.stage === stageF;
    });
    var focusMs = entF ? ms.filter(function (m) { return sideOf(m, entF); }) : ms;
    var units = uniq(ms.map(function (m) { return m.unitScore; })), mixed = units.length > 1, isLgPoints = ev.kind === 'league' && units[0] === 'points' && !mixed;
    function sized(m) { return !mixed || m.unitScore === 'games'; }
    var list = entityStats(ev, ms, sized), byId = {};
    list.forEach(function (e) { byId[e.id] = e; });
    var U = ev.unitLabel, Us = ev.unitPlural, scope = groupF || stageF || entF;
    function nm(e) { return e.name; }
    function rec(key, title, icon, l, fmt, extra) {
      var o = { key: key, title: title, icon: icon };
      if (!l) { o.empty = ms.length ? WHY.few : WHY.none; return o; }
      o.holders = l.holders.map(function (e) { return { id: e.id, name: e.name }; });
      o.holder = listNames(l.holders.slice(0, 3).map(nm)) + (l.holders.length > 3 ? ' +' + (l.holders.length - 3) : '');
      o.value = fmt(l.best, l.holders[0]);
      o.podium = l.podium.map(function (e) { return { id: e.id, name: e.name, value: fmt(lastVal(l, e), e) }; });
      o.detail = l.holders.map(function (e) { return detailOf(e, key, fmt(lastVal(l, e), e)); });      // v26be: the breakdown behind "+N"
      if (extra) for (var k in extra) o[k] = extra[k];
      return o;
    }
    var lastVal = function (l, e) { return l._val(e); };
    /**
     * v26be: one holder of a record with the matches behind it, for the drill-down popup. Streak records list only the matches of
     * the streak; every other record lists all of the holder's matches in this view. result: W, L or T for the holder.
     */
    function detailOf(e, key, value) {
      var idx = e.matches.map(function (m, i) { return i; });
      if (key === 'longestWin' || key === 'longestUnbeaten') idx = runIdx(e.seq, key === 'longestWin' ? function (r) { return r === 'W'; } : function (r) { return r !== 'L'; });
      else if (key === 'currentWin') idx = idx.slice(idx.length - e.currentWin);
      return { id: e.id, name: e.name, value: value, played: e.played, wins: e.wins, losses: e.losses, ties: e.ties, gf: e.gf, ga: e.ga,
        matches: idx.map(function (i) { var m = e.matches[i], d = describe(m); return { id: m.id, line: d.line, home: d.home, away: d.away, score: d.score, where: d.where, result: e.seq[i] }; }) };
    }
    function L(val, dir, okFn) { return lead(list, val, dir, okFn); }
    var played1 = function (e) { return e.played >= 1; }, played2 = function (e) { return e.played >= 2; }, played3 = function (e) { return e.played >= 3; };
    var minMs = Math.max(2, Math.ceil(median(list.map(function (e) { return e.played; })) / 2));
    var regular = function (e) { return e.played >= minMs; };
    var sreg = function (e) { return regular(e) && (!mixed || e.sp >= minMs); }, sized1 = function (e) { return e.sp >= 1; };
    function emptyRec(key, title, icon, why) { return { key: key, title: title, icon: icon, empty: why }; }
    function matchRec(key, title, icon, m, value, note) {
      if (!m) return emptyRec(key, title, icon, ms.length ? WHY.few : WHY.none);
      return { key: key, title: title, icon: icon, match: describe(m), holder: describe(m).line, holders: uniq(m.home.concat(m.away)).map(function (id) { return { id: id, name: (ev.entities[id] || {}).name || '' }; }), value: value, note: note || describe(m).where };
    }
    function describe(m) {
      var hn = m.home.map(function (id) { return (ev.entities[id] || {}).name || ''; }).join(' & '), an = m.away.map(function (id) { return (ev.entities[id] || {}).name || ''; }).join(' & ');
      var score = m.sets ? m.sets.map(function (z) { return z[0] + '-' + z[1]; }).join(' ') + (m.tb ? ' [' + m.tb[0] + '-' + m.tb[1] + ']' : '') : m.hs + '-' + m.as;
      return { id: m.id, home: hn, away: an, score: score, line: hn + ' ' + score + ' ' + an, where: m.roundLabel + (m.date ? ' · ' + m.date + (m.time ? ' ' + m.time : '') : ''), date: m.date, time: m.time, isFinal: m.isFinal };
    }
    function pickMatch(arr, val, dir) {
      var best = null, bv = null;
      arr.forEach(function (m) { var v = val(m); if (v == null) return; if (best === null || dir * (v - bv) > 0) { best = m; bv = v; } });
      return best;
    }

    // ---- 🏆 performance records
    var perf = [];
    var champ = ev.champion, ru = ev.runnerUp;
    var showChamp = ev.kind === 'event' ? !stageF || stageF === 'FINAL' : !stageF || stageF === 'MAIN' || stageF === 'KO' || ev.kind === 'league';
    var champWhy = ev.championWhy || (ev.kind === 'league' ? WHY.none : WHY.knockout);
    perf.push(champ && showChamp && !groupF ? { key: 'champion', title: ev.championLabel || 'Champion', icon: 'trophy', holder: champ.name, holders: champ.ids.map(function (id) { return { id: id, name: (ev.entities[id] || {}).name || champ.name }; }), value: byId[champ.ids[0]] ? byId[champ.ids[0]].wins + '-' + byId[champ.ids[0]].losses + (byId[champ.ids[0]].ties ? '-' + byId[champ.ids[0]].ties : '') : '', note: byId[champ.ids[0]] ? 'Win-loss record' : '', gold: true, hero: true }
      : emptyRec('champion', ev.championLabel || 'Champion', 'trophy', champWhy));
    perf.push(ru && showChamp && !groupF ? { key: 'runnerUp', title: ev.runnerUpLabel || 'Runner-up', icon: 'medal', holder: ru.name, holders: ru.ids.map(function (id) { return { id: id, name: (ev.entities[id] || {}).name || ru.name }; }), value: '', note: '' }
      : emptyRec('runnerUp', ev.runnerUpLabel || 'Runner-up', 'medal', champWhy));
    perf.push(rec('mostWins', 'Most Match Wins', 'trophy', L(function (e) { return e.wins; }, 1, played1), function (v) { return plural(v, 'win'); }, { gold: true }));
    perf.push(rec('fewestLosses', 'Fewest Match Losses', 'shield', L(function (e) { return e.losses; }, -1, regular), function (v, e) { return plural(v, 'loss', 'losses') + ' in ' + e.played; }));
    perf.push(rec('winPct', 'Highest Winning Percentage', 'chart', L(function (e) { return pct(e.winPct); }, 1, regular), function (v) { return v + '%'; }));
    perf.push(rec('bestDiff', 'Best Game Difference', 'bolt', L(function (e) { return e.diff; }, 1, sized1), function (v) { return (v > 0 ? '+' : '') + v; }));
    perf.push(rec('avgMargin', 'Best Average Margin per Match', 'target', L(function (e) { return round1(e.avgMargin); }, 1, sreg), function (v) { return (v > 0 ? '+' : '') + v + ' per match'; }));
    perf.push(rec('mostGames', 'Most Games Won', 'ball', L(function (e) { return e.gf; }, 1, sized1), function (v) { return plural(v, 'game'); }));
    perf.push(rec('fewestConceded', 'Fewest Games Conceded', 'shield', L(function (e) { return e.ga; }, -1, sreg), function (v, e) { return v + ' in ' + plural(e.sp, 'match', 'matches'); }));
    var unbeaten = list.filter(function (e) { return e.played >= 2 && e.losses === 0; });
    perf.push(unbeaten.length ? { key: 'undefeated', title: 'Undefeated ' + U, icon: 'star', holder: listNames(unbeaten.slice(0, 3).map(nm)) + (unbeaten.length > 3 ? ' +' + (unbeaten.length - 3) : ''), holders: unbeaten.map(function (e) { return { id: e.id, name: e.name }; }), detail: unbeaten.map(function (e) { return detailOf(e, 'undefeated', e.wins + '-0' + (e.ties ? '-' + e.ties : '')); }), value: unbeaten.length === 1 ? unbeaten[0].wins + '-0' + (unbeaten[0].ties ? '-' + unbeaten[0].ties : '') : unbeaten.length + ' unbeaten', note: 'No match lost', gold: true }
      : emptyRec('undefeated', 'Undefeated ' + U, 'star', ms.length ? 'Every ' + U.toLowerCase() + ' has lost at least one match.' : WHY.none));

    // ---- 🔥 streaks
    var streaks = [];
    streaks.push(rec('longestWin', 'Longest Winning Streak', 'fire', L(function (e) { return e.longestWin; }, 1, function (e) { return e.longestWin >= 2; }), function (v) { return v + ' in a row'; }, { gold: true }));
    streaks.push(rec('longestUnbeaten', 'Longest Unbeaten Run', 'shield', L(function (e) { return e.longestUnbeaten; }, 1, function (e) { return e.longestUnbeaten >= 2; }), function (v) { return plural(v, 'match', 'matches'); }));
    streaks.push(rec('currentWin', 'Most Consecutive Match Victories (still running)', 'bolt', L(function (e) { return e.currentWin; }, 1, function (e) { return e.currentWin >= 2; }), function (v) { return v + ' straight wins'; }));
    streaks.push(emptyRec('consecutiveGames', 'Most Consecutive Games Won', 'ball', WHY.gameOrder));
    streaks.push(rec('improvement', 'Biggest Improvement During the Event', 'rocket', L(function (e) { return e.halfDelta == null ? null : round1(e.halfDelta); }, 1, function (e) { return e.halfDelta != null && e.halfDelta > 0; }),
      function (v) { return '+' + v + ' games per match'; }, { note: 'Average margin, second half of their matches vs the first half' }));

    // ---- 🎯 match records
    var decided = focusMs.filter(function (m) { return winnerSide(m); });
    var mrec = [], sizedFocus = focusMs.filter(sized), sizedDec = decided.filter(sized);
    var hi = pickMatch(sizedFocus, function (m) { return Math.max(m.gh, m.ga) * 1000 + total(m); }, 1);
    mrec.push(matchRec('highestScoring', 'Highest Scoring Match', 'fire', hi, hi ? Math.max(hi.gh, hi.ga) + ' ' + (hi.unitScore === 'points' ? 'points' : 'games') + ' by one side' : '', hi ? 'Highest score reached by one side · ' + describe(hi).where : ''));
    var close = pickMatch(sizedDec, function (m) { return -(margin(m) * 1000 - total(m)); }, 1);
    mrec.push(matchRec('closest', 'Closest Match', 'target', close, close ? 'Won by ' + margin(close) : ''));
    var big = pickMatch(sizedDec, function (m) { return margin(m) * 1000 + total(m); }, 1);
    mrec.push(matchRec('biggestWin', 'Biggest Victory Margin', 'bolt', big, big ? '+' + margin(big) + ' ' + (big.unitScore === 'points' ? 'points' : 'games') : ''));
    var comp = pickMatch(sizedDec.filter(function (m) { return total(m) > 0; }), function (m) { return -(margin(m) / total(m)) * 1000 + total(m) / 1000; }, 1);
    mrec.push(matchRec('mostCompetitive', 'Most Competitive Match', 'scale', comp, comp ? pct(Math.min(comp.gh, comp.ga) / Math.max(comp.gh, comp.ga) || 0) + '% balance' : '', comp ? 'Smallest margin for the number of games played · ' + describe(comp).where : ''));
    mrec.push(emptyRec('longest', 'Longest Match Duration', 'clock', WHY.duration));
    mrec.push(emptyRec('fastest', 'Fastest Match Duration', 'clock', WHY.duration));
    var most = pickMatch(sizedFocus, function (m) { return total(m) * 10 + (m.sets ? m.sets.length : 0); }, 1);
    mrec.push(matchRec('mostGames', 'Match With Most Total Games', 'ball', most, most ? total(most) + ' ' + (most.unitScore === 'points' ? 'points' : 'games') : ''));

    // ---- ⏱️ milestones (match order = the schedule: date, time, round)
    var mil = [], first = focusMs[0], last = focusMs[focusMs.length - 1];
    var dated = focusMs.filter(function (m) { return m.date; });
    mil.push(matchRec('firstMatch', 'First Match Played', 'flag', first, first ? when(first) : '', 'By the schedule · ' + (first ? first.roundLabel : '')));
    mil.push(matchRec('lastMatch', 'Last Match Played', 'flag', last, last ? when(last) : '', 'By the schedule · ' + (last ? last.roundLabel : '')));
    mil.push(emptyRec('firstEntered', 'First Result Entered', 'clock', WHY.entered));
    mil.push(emptyRec('lastEntered', 'Last Result Entered', 'clock', WHY.entered));
    var firstW = focusMs.filter(function (m) { return winnerSide(m); })[0], lastW = focusMs.filter(function (m) { return winnerSide(m); }).slice(-1)[0];
    function winRec(key, title, m) {
      if (!m) return emptyRec(key, title, 'medal', ms.length ? 'Every match so far ended level.' : WHY.none);
      var w = winnerSide(m) === 'home' ? m.home : m.away;
      return { key: key, title: title, icon: 'medal', holder: w.map(function (id) { return (ev.entities[id] || {}).name || ''; }).join(' & '), holders: w.map(function (id) { return { id: id, name: (ev.entities[id] || {}).name || '' }; }), value: describe(m).score, note: describe(m).where };
    }
    mil.push(winRec('firstWinner', 'First Winning ' + U, firstW));
    mil.push(winRec('lastWinner', 'Last Winning ' + U, lastW));
    var qual = qualOrder(ev, all);
    var noQual = ev.kind === 'league' ? 'Leagues have no knockout qualification.' : ev.kind === 'event' ? 'Events have no knockout qualification: the top two groups play the final.' : '';
    if (noQual) {
      mil.push(emptyRec('firstQualified', 'First Qualification ' + U, 'ticket', noQual));
      mil.push(emptyRec('lastQualified', 'Last Qualification ' + U, 'ticket', noQual));
    } else if (!qual.length) {
      mil.push(emptyRec('firstQualified', 'First Qualification ' + U, 'ticket', WHY.knockout));
      mil.push(emptyRec('lastQualified', 'Last Qualification ' + U, 'ticket', WHY.knockout));
    } else {
      var qf = qual[0], ql = qual[qual.length - 1];
      mil.push({ key: 'firstQualified', title: 'First Qualification ' + U, icon: 'ticket', holder: qf.name, holders: [{ id: qf.id, name: qf.name }], value: qf.when, note: 'Their group was the first to finish' });
      mil.push({ key: 'lastQualified', title: 'Last Qualification ' + U, icon: 'ticket', holder: ql.name, holders: [{ id: ql.id, name: ql.name }], value: ql.when, note: 'Their group finished last' });
    }
    function when(m) { return m.date ? m.date + (m.time ? ' ' + m.time : '') : 'Date not set'; }

    // ---- 💎 special awards
    var seeded = list.filter(function (e) { return e.seed != null; }), hasSeeds = seeded.length >= 2;
    var seedRank = {};
    seeded.slice().sort(function (a, b) { return (a.seed - b.seed) || cmpStr(a.name, b.name); }).forEach(function (e, i) { seedRank[e.id] = i + 1; });
    var aw = [];
    var gk = null, gkGap = 0, upsets = {};
    if (hasSeeds) decided.forEach(function (m) {
      var ws = winnerSide(m), w = ws === 'home' ? m.home : m.away, lo = ws === 'home' ? m.away : m.home, sw = sideSeed(ev, w), sl = sideSeed(ev, lo);
      if (sw == null || sl == null || sw <= sl) return;
      w.forEach(function (id) { upsets[id] = (upsets[id] || 0) + 1; });
      if (sw - sl > gkGap) { gkGap = sw - sl; gk = { m: m, w: w, sw: sw, sl: sl }; }
    });
    aw.push(!hasSeeds ? emptyRec('giantKiller', 'Giant Killer', 'bolt', seedsWhy) : !gk ? emptyRec('giantKiller', 'Giant Killer', 'bolt', 'No lower ranked ' + U.toLowerCase() + ' has beaten a higher ranked one yet.')
      : { key: 'giantKiller', title: 'Giant Killer', icon: 'bolt', holder: gk.w.map(function (id) { return ev.entities[id].name; }).join(' & '), holders: gk.w.map(function (id) { return { id: id, name: ev.entities[id].name }; }), value: 'Ranking ' + gk.sw + ' beat ' + gk.sl, note: describe(gk.m).line, gold: true, desc: 'Lowest ranked side beating the highest ranked one' });
    var setMs = decided.filter(function (m) { return m.sets && m.sets.length >= 2; }), comeback = {};
    setMs.forEach(function (m) {
      var ws = winnerSide(m), s1 = m.sets[0], lostFirst = ws === 'home' ? num(s1[0]) < num(s1[1]) : num(s1[1]) < num(s1[0]);
      if (lostFirst) (ws === 'home' ? m.home : m.away).forEach(function (id) { comeback[id] = (comeback[id] || 0) + 1; });
    });
    var cbList = list.filter(function (e) { return comeback[e.id]; });
    aw.push(!setMs.length ? emptyRec('comeback', 'Comeback Kings / Queens', 'rocket', WHY.sets) : rec('comeback', 'Comeback Kings / Queens', 'rocket', cbList.length ? lead(cbList, function (e) { return comeback[e.id]; }, 1) : null, function (v) { return plural(v, 'comeback'); }, { desc: 'Won after losing the first set' }));
    if (!cbList.length && setMs.length) aw[aw.length - 1] = emptyRec('comeback', 'Comeback Kings / Queens', 'rocket', 'No match has been won after losing the first set yet.');
    var silent = ev.qualified.filter(function (id) { return ev.groupPos[id] > 1 && byId[id]; }).map(function (id) { return byId[id]; });
    aw.push(ev.kind === 'league' || ev.kind === 'event' ? emptyRec('silentAssassin', 'Silent Assassin', 'target', ev.kind === 'event' ? 'Events have no knockout stage.' : 'Leagues have no knockout stage.') : !ev.qualified.length ? emptyRec('silentAssassin', 'Silent Assassin', 'target', WHY.knockout)
      : !silent.length ? emptyRec('silentAssassin', 'Silent Assassin', 'target', 'Every knockout ' + U.toLowerCase() + ' won its group.')
      : rec('silentAssassin', 'Silent Assassin', 'target', lead(silent, function (e) { return e.wins; }, 1), function (v, e) { return 'Group #' + ev.groupPos[e.id] + ', ' + plural(v, 'win') + ' in all'; }, { desc: 'Reached the knockout stage without winning the group' }));
    var lucky = luckyEscape(ev);
    aw.push(noQual ? emptyRec('luckyEscape', 'Lucky Escape', 'clover', noQual) : !lucky ? emptyRec('luckyEscape', 'Lucky Escape', 'clover', ev.qualified.length ? 'No close qualification yet.' : WHY.knockout)
      : { key: 'luckyEscape', title: 'Lucky Escape', icon: 'clover', holder: lucky.name, holders: [{ id: lucky.id, name: lucky.name }], value: lucky.text, note: 'Ahead of ' + lucky.over, desc: 'Qualified by the smallest margin' });
    aw.push(rec('iron', 'Iron ' + U, 'racket', L(function (e) { return e.played; }, 1, played1), function (v) { return plural(v, 'match', 'matches') + ' played'; }, { desc: 'Played the most matches' }));
    aw.push(rec('roadWarrior', 'Road Warrior', 'shield', L(function (e) { return pct(e.beatStrength); }, 1, function (e) { return e.beat.length >= 1 && regular(e); }), function (v) { return 'beaten opponents won ' + v + '% of their matches'; }, { desc: 'Beat the strongest opponents on average' }));
    var mid = midpointRanks(ev, ms), finalPerf = {};
    perfSort(list, ev).forEach(function (e, i) { finalPerf[e.id] = i + 1; });
    var imp = list.filter(function (e) { return mid[e.id] && mid[e.id] - finalPerf[e.id] > 0; });
    aw.push(imp.length ? rec('mostImproved', 'Most Improved ' + U, 'rocket', lead(imp, function (e) { return mid[e.id] - finalPerf[e.id]; }, 1), function (v, e) { return 'Up ' + v + ' places (#' + mid[e.id] + ' → #' + finalPerf[e.id] + ')'; }, { desc: 'Biggest climb from halfway to the end' })
      : emptyRec('mostImproved', 'Most Improved ' + U, 'rocket', ms.length >= 4 ? 'Nobody has climbed the table since halfway.' : WHY.few));
    aw.push(rec('consistency', 'Consistency Award', 'scale', L(function (e) { return round1(e.spread); }, -1, function (e) { return e.sp >= 3; }), function (v) { return '±' + v + ' games'; }, { desc: 'Smallest score variation across matches' }));

    // ---- 🚀 advanced insights
    var adv = [];
    adv.push(rec('sos', 'Strength of Schedule', 'chart', L(function (e) { return pct(e.sos); }, 1, regular), function (v) { return 'opponents won ' + v + '%'; }, { desc: 'Toughest opponents faced', ranking: true }));
    var bySeed = seeded.slice().sort(function (a, b) { return a.seed - b.seed; })[0];
    var actual = champ && champ.ids.length ? champ.name : (perfSort(list, ev)[0] || {}).name;
    adv.push(!hasSeeds ? emptyRec('expected', 'Expected vs Actual Champion', 'crystal', seedsWhy) : !actual ? emptyRec('expected', 'Expected vs Actual Champion', 'crystal', WHY.none)
      : { key: 'expected', title: 'Expected vs Actual Champion', icon: 'crystal', holder: actual, holders: [], value: 'Expected: ' + expectedName(ev, bySeed), note: (champ ? 'Champion' : 'Leader') + ' vs the best ranking before the event', gold: expectedName(ev, bySeed) !== actual });
    var rel = hasSeeds ? list.filter(function (e) { return seedRank[e.id] && regular(e); }) : [];
    adv.push(!hasSeeds ? emptyRec('relSeed', 'Best Performance Relative to Seed', 'star', seedsWhy) : rec('relSeed', 'Best Performance Relative to Seed', 'star', rel.length ? lead(rel, function (e) { return seedRank[e.id] - finalPerf[e.id]; }, 1, function (e) { return seedRank[e.id] - finalPerf[e.id] > 0; }) : null, function (v, e) { return 'Seed #' + seedRank[e.id] + ', finished #' + finalPerf[e.id]; }));
    var expW = {};
    if (hasSeeds) decided.concat(focusMs.filter(function (m) { return !winnerSide(m); })).forEach(function (m) {
      var hs = sideSeed(ev, m.home), as = sideSeed(ev, m.away);
      if (hs == null || as == null) return;
      var ws = winnerSide(m);
      [['home', m.home, hs, as], ['away', m.away, as, hs]].forEach(function (x) {
        var exp = x[2] < x[3] ? 1 : x[2] > x[3] ? 0 : 0.5, got = !ws ? 0.5 : ws === x[0] ? 1 : 0;
        x[1].forEach(function (id) { expW[id] = (expW[id] || 0) + got - exp; });
      });
    });
    var expList = list.filter(function (e) { return expW[e.id] != null; });
    adv.push(!hasSeeds ? emptyRec('over', 'Most Overperforming ' + U, 'rocket', seedsWhy) : rec('over', 'Most Overperforming ' + U, 'rocket', expList.length ? lead(expList, function (e) { return expW[e.id]; }, 1, function (e) { return expW[e.id] > 0; }) : null, function (v) { return '+' + v + ' wins over the ranking'; }));
    adv.push(!hasSeeds ? emptyRec('under', 'Most Underperforming ' + U, 'down', seedsWhy) : rec('under', 'Most Underperforming ' + U, 'down', expList.length ? lead(expList, function (e) { return expW[e.id]; }, -1, function (e) { return expW[e.id] < 0; }) : null, function (v) { return v + ' wins under the ranking'; }));
    adv.push(rec('efficient', 'Most Efficient ' + U, 'bolt', L(function (e) { return pct(e.share); }, 1, sreg), function (v) { return v + '% of all games won'; }));
    var gamesPerSide = sum(list.map(function (e) { return e.gf; })), sidesPlayed = sum(list.map(function (e) { return e.sp; }));
    adv.push({ key: 'avgGamesWon', title: 'Average Games Won per Match', icon: 'ball', value: sidesPlayed ? String(round1(gamesPerSide / sidesPlayed)) : '–', holder: '', note: 'Per ' + U.toLowerCase() + ' per match', stat: true, empty: sidesPlayed ? undefined : WHY.none });
    adv.push({ key: 'avgDiff', title: 'Average Game Difference per Match', icon: 'scale', value: sizedDec.length ? String(round1(sum(sizedDec.map(margin)) / sizedDec.length)) : '–', holder: '', note: 'Between winner and loser', stat: true, empty: sizedDec.length ? undefined : WHY.none });

    // ---- 📈 event analytics
    var groupsStats = ev.groups.map(function (g) {
      var gm = ms.filter(function (m) { return m.groupId === g.id; }), gs = gm.filter(sized), gd = gs.filter(function (m) { return winnerSide(m); });
      var mem = list.filter(function (e) { return e.groupId === g.id; }), seeds = mem.map(function (e) { return e.seed; }).filter(function (x) { return x != null; });
      var koWins = sum(list.filter(function (e) { return e.groupId === g.id; }).map(function (e) { return e.matches.filter(function (m) { return m.stage !== 'GROUP' && m.stage.charAt(0) !== 'W' && winnerSide(m) === sideOf(m, e.id); }).length; }));
      return { id: g.id, name: g.name, matches: gm.length, avgMargin: gd.length ? sum(gd.map(margin)) / gd.length : null, avgTotal: gs.length ? sum(gs.map(total)) / gs.length : null, avgSeed: seeds.length >= 2 ? sum(seeds) / seeds.length : null, koWins: koWins };
    }).filter(function (g) { return g.matches > 0; });
    var played = ms.length, games = sum(ms.filter(sized).map(total)), nSized = ms.filter(sized).length, wonByWinners = sum(sizedDec.map(function (m) { return Math.max(m.gh, m.ga); }));
    var nEnt = scope ? list.length : Object.keys(ev.entities).length;
    var tiles = [
      { key: 'teams', label: 'Total ' + Us, value: nEnt, icon: 'users' },
      { key: 'matches', label: 'Matches finished', value: played + (scope ? '' : ' / ' + ev.scheduled), icon: 'court' },
      { key: 'games', label: 'Total games played', value: games, icon: 'ball' },
      { key: 'gamesWon', label: 'Games won by match winners', value: wonByWinners, icon: 'trophy' },
      { key: 'avgDuration', label: 'Average match duration', value: '–', icon: 'clock', empty: WHY.duration },
      { key: 'avgGames', label: 'Average games per match', value: nSized ? round1(games / nSized) : '–', icon: 'chart' },
      { key: 'avgMargin', label: 'Average margin of victory', value: sizedDec.length ? round1(sum(sizedDec.map(margin)) / sizedDec.length) : '–', icon: 'target' }
    ];
    var gl = ev.groupLabel;
    function groupRec(key, title, icon, arr, val, dir, fmt, why) {
      var xs = arr.filter(function (g) { return val(g) != null; });
      if (xs.length < 2) return emptyRec(key, title, icon, why || (ev.groups.length < 2 ? 'Needs two or more ' + gl.toLowerCase() + 's.' : WHY.few));
      xs.sort(function (a, b) { return dir * (val(b) - val(a)) || cmpStr(a.name, b.name); });
      return { key: key, title: title, icon: icon, holder: xs[0].name, holders: [], value: fmt(val(xs[0])), podium: xs.slice(0, 3).map(function (g) { return { name: g.name, value: fmt(val(g)) }; }) };
    }
    var groupRecs = [
      groupRec('competitiveGroup', 'Most Competitive ' + gl, 'scale', groupsStats, function (g) { return g.avgMargin == null ? null : round1(g.avgMargin); }, -1, function (v) { return 'average margin ' + v; }),
      hasSeeds ? groupRec('strongestGroup', 'Strongest ' + gl, 'shield', groupsStats, function (g) { return g.avgSeed == null ? null : round1(g.avgSeed); }, -1, function (v) { return 'average ranking ' + v; })
        : ev.hasKnockout ? groupRec('strongestGroup', 'Strongest ' + gl, 'shield', groupsStats, function (g) { return g.koWins || null; }, 1, function (v) { return plural(v, 'knockout win'); }, WHY.knockout)
        : emptyRec('strongestGroup', 'Strongest ' + gl, 'shield', seedsWhy),
      groupRec('highestGroup', 'Highest Scoring ' + gl, 'fire', groupsStats, function (g) { return g.avgTotal == null ? null : round1(g.avgTotal); }, 1, function (v) { return v + ' games per match'; })
    ];

    // ---- charts
    var chartDiff = list.filter(played1).sort(function (a, b) { return (b.diff - a.diff) || cmpStr(a.name, b.name); }).slice(0, 8).map(function (e) { return { id: e.id, name: e.name, value: e.diff }; });
    var buckets = [0, 0, 0, 0, 0];
    sizedDec.forEach(function (m) { buckets[Math.min(margin(m), 5) - 1]++; });
    var chartMargins = ['1', '2', '3', '4', '5+'].map(function (k, i) { return { name: k, value: buckets[i] }; });
    var chartGroups = groupsStats.map(function (g) { return { name: g.name, value: g.avgTotal == null ? 0 : round1(g.avgTotal) }; });

    // ---- ⭐ hall of fame
    var hof = [];
    var ordered = perfSort(list.filter(played1), ev), champE = champ && byId[champ.ids[0]];
    var legend = champE ? champ : ordered[0] ? { name: ordered[0].name, ids: [ordered[0].id] } : null;
    var legendE = legend ? byId[legend.ids[0]] : null;
    hof.push(legend ? { key: 'legend', title: 'Event Legend', icon: 'crown', holder: legend.name, holders: legend.ids.map(function (id) { return { id: id, name: (ev.entities[id] || {}).name || legend.name }; }), value: legendE ? legendE.wins + '-' + legendE.losses + (legendE.ties ? '-' + legendE.ties : '') : '', note: champE && !scope ? ev.championLabel || 'Champion' : 'Top of the table', gold: true } : emptyRec('legend', 'Event Legend', 'crown', WHY.none));
    var tot = lead(list, function (e) { return Math.round(e.winPct * 1000) * 1000 + e.diff; }, 1, regular);
    hof.push(tot ? { key: 'teamOfEvent', title: U + ' of the ' + (ev.kind === 'league' ? 'League' : ev.kind === 'event' ? 'Event' : 'Tournament'), icon: 'star', holder: tot.holders[0].name, holders: [{ id: tot.holders[0].id, name: tot.holders[0].name }], value: pct(tot.holders[0].winPct) + '% wins, ' + (tot.holders[0].diff > 0 ? '+' : '') + tot.holders[0].diff, note: 'Best record over the whole event', gold: true } : emptyRec('teamOfEvent', U + ' of the Event', 'star', WHY.few));
    hof.push(rec('dominant', 'Most Dominant ' + U, 'bolt', L(function (e) { return round1(e.avgMargin); }, 1, sreg), function (v) { return (v > 0 ? '+' : '') + v + ' games per match'; }));
    var surprise = hasSeeds && expList.length ? lead(expList, function (e) { return expW[e.id]; }, 1, function (e) { return expW[e.id] > 0; }) : null;
    if (!surprise && imp.length) surprise = lead(imp, function (e) { return mid[e.id] - finalPerf[e.id]; }, 1);
    hof.push(surprise ? { key: 'surprise', title: 'Surprise Package', icon: 'gift', holder: surprise.holders[0].name, holders: [{ id: surprise.holders[0].id, name: surprise.holders[0].name }], value: hasSeeds && expW[surprise.holders[0].id] != null ? '+' + surprise.best + ' wins over the ranking' : 'Up ' + surprise.best + ' places', note: 'Did better than expected' } : emptyRec('surprise', 'Surprise Package', 'gift', hasSeeds ? 'Nobody has beaten the expectations yet.' : WHY.few));
    hof.push(rec('offense', 'Best Offensive ' + U, 'fire', L(function (e) { return round1(e.avgFor); }, 1, sreg), function (v) { return v + ' games won per match'; }));
    hof.push(rec('defense', 'Best Defensive ' + U, 'shield', L(function (e) { return round1(e.avgAgainst); }, -1, sreg), function (v) { return v + ' games conceded per match'; }));
    hof.push(rec('clutch', 'Clutch Performance Award', 'target', L(function (e) { return e.closeWins; }, 1, function (e) { return e.closeWins >= 1; }), function (v, e) { return plural(v, 'win') + ' by 2 games or fewer (of ' + e.closePlayed + ')'; }));
    var recordSections = [perf, streaks, aw, adv, hof];
    var counts = {};
    [perf, streaks, aw].forEach(function (sec) { sec.forEach(function (r) { if (!r.empty && r.holders && r.key !== 'champion' && r.key !== 'runnerUp') r.holders.forEach(function (h) { counts[h.id] = (counts[h.id] || 0) + 1; }); }); });
    var rb = Object.keys(counts).filter(function (id) { return byId[id]; }).map(function (id) { return byId[id]; });
    hof.push(rb.length ? rec('recordBreaker', 'Record Breaker Award', 'medal', lead(rb, function (e) { return counts[e.id]; }, 1), function (v) { return plural(v, 'record'); }, { gold: true }) : emptyRec('recordBreaker', 'Record Breaker Award', 'medal', WHY.none));

    // ---- 🎉 fun facts
    var facts = funFacts(ev, { list: list, ms: ms, decided: sizedDec, perf: perf, streaks: streaks, aw: aw, groupRecs: groupRecs, hi: hi, close: close, lucky: lucky, upsets: upsets, byId: byId, games: games, played: nSized, U: U, entF: entF });

    var podiums = [
      { key: 'wins', title: 'Most wins', icon: 'trophy', rows: (lead(list, function (e) { return e.wins; }, 1, played1) || { podium: [] }).podium.map(function (e) { return { id: e.id, name: e.name, value: plural(e.wins, 'win') }; }) },
      { key: 'diff', title: 'Game difference', icon: 'bolt', rows: (lead(list, function (e) { return e.diff; }, 1, sized1) || { podium: [] }).podium.map(function (e) { return { id: e.id, name: e.name, value: (e.diff > 0 ? '+' : '') + e.diff }; }) },
      { key: 'winPct', title: 'Win percentage', icon: 'chart', rows: (lead(list, function (e) { return pct(e.winPct); }, 1, regular) || { podium: [] }).podium.map(function (e) { return { id: e.id, name: e.name, value: pct(e.winPct) + '%' }; }) }
    ];
    var spotlight = null;
    if (entF) {
      var me = byId[entF] || emptyEnt(ev.entities[entF]), held = [];
      recordSections.concat([mrec, mil, groupRecs]).forEach(function (sec) { sec.forEach(function (r) { if (!r.empty && r.holders && r.holders.some(function (h) { return h.id === entF; })) held.push(r.title); }); });
      spotlight = { id: entF, name: me.name, played: me.played, wins: me.wins, losses: me.losses, ties: me.ties, gf: me.gf, ga: me.ga, diff: me.gf - me.ga, winPct: me.played ? pct(me.winPct) : 0, longestWin: me.longestWin || 0, seed: me.seed, rank: finalPerf[entF] || null, of: list.length, held: uniq(held), form: (me.seq || []).slice(-5) };
    }
    if (isLgPoints) [perf, streaks, mrec, aw, adv, groupRecs, hof, tiles, facts].concat(podiums.map(function (p) { return [p]; })).forEach(function (sec) { sec.forEach(toPoints); });
    return {
      unitNote: mixed ? 'These divisions do not all count the same way. Wins, losses and streaks use every match; the numbers about games use only the matches played in games. Choose one division to see its points.' : '',
      event: { kind: ev.kind, id: ev.id, name: ev.name, unit: ev.unit, unitLabel: U, unitPlural: Us, groupLabel: gl },
      filter: { group: groupF, stage: stageF, entity: entF },
      options: {
        groups: ev.groups.slice(), stages: ev.stages.concat(ev.hasKnockout ? [{ id: 'KO', label: 'Knockout (all draws)' }] : []),
        entities: Object.keys(ev.entities).map(function (k) { return { id: k, name: ev.entities[k].name }; }).sort(function (a, b) { return cmpStr(a.name, b.name); })
      },
      matchesFinished: played, hasData: played > 0, hasSeeds: hasSeeds,
      sections: { performance: perf, streaks: streaks, matches: mrec, milestones: mil, awards: aw, insights: adv, groups: groupRecs, hallOfFame: hof },
      analytics: tiles, charts: { diff: chartDiff, margins: chartMargins, groups: chartGroups }, podiums: podiums, facts: facts, spotlight: spotlight,
      fallbacks: fallbackList([perf, streaks, mrec, mil, aw, adv, groupRecs, hof, tiles])
    };
  }
  /** 26dh: a league view in which every match counts points says points, not games. */
  function toPoints(r) {
    ['title', 'label', 'value', 'note', 'desc', 'text'].forEach(function (k) {
      if (typeof r[k] === 'string') r[k] = r[k].replace(/\b(g|G)ame(s?)\b/g, function (x, g, pl) { return (g === 'G' ? 'P' : 'p') + 'oint' + pl; });
    });
    (r.podium || r.rows || []).concat(r.detail || []).forEach(function (x) { if (typeof x.value === 'string') x.value = x.value.replace(/\bgame(s?)\b/g, 'point$1'); });
  }
  function median(a) { if (!a.length) return 0; var b = a.slice().sort(function (x, y) { return x - y; }); return b[Math.floor((b.length - 1) / 2)]; }
  function expectedName(ev, e) { return e ? e.name : ''; }
  /** Which records fell back to an empty state, with the reason (one line each, for the page footnote and the tests). */
  function fallbackList(secs) {
    var out = [], seen = {};
    secs.forEach(function (sec) { sec.forEach(function (r) { if (r.empty && !seen[r.key + (r.title || r.label)]) { seen[r.key + (r.title || r.label)] = 1; out.push({ key: r.key, title: r.title || r.label, why: r.empty }); } }); });
    return out;
  }
  /** Qualified entities in the order their group finished (group finish time when known, else the last scheduled group match). */
  function qualOrder(ev, all) {
    if (!ev.qualified.length) return [];
    var groupEnd = {};
    all.forEach(function (m) { if (m.stage === 'GROUP' && m.groupId) { var k = m.date + ' ' + m.time; if (!groupEnd[m.groupId] || k > groupEnd[m.groupId]) groupEnd[m.groupId] = k; } });
    return ev.qualified.filter(function (id) { return ev.entities[id]; }).map(function (id) {
      var g = ev.entities[id].groupId, at = ev.groupFinishedAt[g] || groupEnd[g] || '9999';
      return { id: id, name: ev.entities[id].name, at: at, pos: ev.groupPos[id] || 99, when: at === '9999' ? 'Group not scheduled' : String(at).replace('T', ' ').slice(0, 16).trim() };
    }).sort(function (a, b) { return cmpStr(a.at, b.at) || (a.pos - b.pos) || cmpStr(a.name, b.name); });
  }
  /** Lucky Escape: in every finished group, the last qualifier against the best one who missed out. Smallest gap (points, then games) wins. */
  function luckyEscape(ev) {
    if (!ev.qualified.length) return null;
    var best = null;
    Object.keys(ev.groupRows).forEach(function (gid) {
      var rows = ev.groupRows[gid], q = rows.filter(function (r) { return ev.qualified.indexOf(r.id) >= 0; }), out = rows.filter(function (r) { return ev.qualified.indexOf(r.id) < 0; });
      if (!q.length || !out.length) return;
      var lastQ = q[q.length - 1], firstOut = out[0], dp = lastQ.pts - firstOut.pts, dd = lastQ.diff - firstOut.diff;
      if (dp < 0 || (dp === 0 && dd < 0)) return;      // qualified on ranking or a fixed rank: not a margin
      var key = dp * 1000 + dd;
      if (!best || key < best.key) best = { key: key, id: lastQ.id, name: (ev.entities[lastQ.id] || {}).name || '', over: (ev.entities[firstOut.id] || {}).name || '', text: dp > 0 ? 'by ' + plural(dp, 'point') : 'by ' + plural(dd, 'game') + ' difference' + (dd === 0 ? ' (tie-break)' : '') };
    });
    return best;
  }
  /** The ranking each entity had when half of the matches (in schedule order) were played. */
  function midpointRanks(ev, ms) {
    if (ms.length < 4) return {};
    var half = ms.slice(0, Math.floor(ms.length / 2)), out = {};
    perfSort(entityStats(ev, half), { champion: null, runnerUp: null }).forEach(function (e, i) { out[e.id] = i + 1; });
    return out;
  }
  function holderOf(sec, key) { for (var i = 0; i < sec.length; i++) if (sec[i].key === key && !sec[i].empty) return sec[i]; return null; }
  function funFacts(ev, x) {
    var F = [], U = x.U.toLowerCase(), list = x.list;
    function add(icon, text, ids, gold) { F.push({ icon: icon, text: text, ids: ids || [], gold: !!gold }); }
    var lw = holderOf(x.streaks, 'longestWin');
    if (lw) add('fire', lw.holder + (lw.holders.length > 1 ? ' share' : ' has') + ' the longest winning streak of the event: ' + lw.value + '.', lw.holders.map(function (h) { return h.id; }), true);
    var unb = list.filter(function (e) { return e.longestUnbeaten >= 3; }).sort(function (a, b) { return b.longestUnbeaten - a.longestUnbeaten; })[0];
    if (unb && (!lw || lw.holders[0].id !== unb.id || unb.longestUnbeaten > unb.longestWin)) add('shield', unb.name + ' remained unbeaten for ' + unb.longestUnbeaten + ' consecutive matches.', [unb.id]);
    var undefeated = list.filter(function (e) { return e.played >= 3 && e.losses === 0; });
    undefeated.slice(0, 2).forEach(function (e) { add('star', e.name + ' went through all ' + e.played + ' matches without a defeat.', [e.id], true); });
    var oneLoss = list.filter(function (e) { return e.played >= 4 && e.losses === 1; }).sort(function (a, b) { return b.wins - a.wins; })[0];
    if (oneLoss) add('shield', oneLoss.name + ' lost only 1 match during the entire ' + ev.kind + '.', [oneLoss.id]);
    var share = list.filter(function (e) { return e.sp >= 2 && e.gf + e.ga > 0; }).sort(function (a, b) { return b.share - a.share; })[0];
    if (share && share.share >= 0.55) add('chart', share.name + ' won ' + pct(share.share) + '% of all the games they played.', [share.id]);
    var cg = holderOf(x.groupRecs, 'competitiveGroup');
    if (cg) add('scale', cg.holder + ' produced the most competitive matches (' + cg.value + ' games).');
    var hg = holderOf(x.groupRecs, 'highestGroup');
    if (hg && (!cg || hg.holder !== cg.holder)) add('fire', hg.holder + ' was the highest scoring ' + ev.groupLabel.toLowerCase() + ', with ' + hg.value + '.');
    if (x.hi) {
      var fin = x.ms.filter(function (m) { return m.isFinal; })[0];
      if (fin && fin.id === x.hi.id) add('trophy', 'The final was the highest scoring match of the ' + ev.kind + '.', [], true);
      else add('ball', 'The highest scoring match reached ' + Math.max(x.hi.gh, x.hi.ga) + ' ' + (x.hi.unitScore === 'points' ? 'points' : 'games') + ': ' + x.hi.home.map(function (id) { return ev.entities[id].name; }).join(' & ') + ' vs ' + x.hi.away.map(function (id) { return ev.entities[id].name; }).join(' & ') + '.');
    }
    var oneGame = x.decided.filter(function (m) { return margin(m) === 1; }).length;
    if (oneGame >= 2) add('target', oneGame + ' matches were decided by a single game.');
    if (x.lucky) add('clover', x.lucky.name + ' qualified ' + x.lucky.text + '.', [x.lucky.id]);
    var gk = Object.keys(x.upsets).filter(function (id) { return x.upsets[id] >= 2 && x.byId[id]; }).sort(function (a, b) { return x.upsets[b] - x.upsets[a]; })[0];
    if (gk) add('bolt', x.byId[gk].name + ' defeated ' + x.upsets[gk] + ' higher-ranked opponents.', [gk], true);
    var iron = holderOf(x.aw, 'iron');
    if (iron && iron.holders.length === 1) add('racket', iron.holder + ' played the most matches: ' + iron.value + '.', [iron.holders[0].id]);
    var bw = list.filter(function (e) { return e.sp >= 1; }).sort(function (a, b) { return b.gf - a.gf; })[0];
    if (bw) add('ball', bw.name + ' won ' + plural(bw.gf, 'game') + ', more than anyone else.', [bw.id]);
    if (x.played) add('court', x.games + ' games were played across ' + plural(x.played, 'finished match', 'finished matches') + '.');
    if (x.entF) return F.filter(function (f) { return f.ids.indexOf(x.entF) >= 0; }).concat(entityFacts(ev, x.byId[x.entF]));
    return F;
  }
  function entityFacts(ev, e) {
    if (!e || !e.played) return [];
    var out = [{ icon: 'court', text: e.name + ' has played ' + plural(e.played, 'match', 'matches') + ': ' + e.wins + ' won, ' + e.losses + ' lost' + (e.ties ? ', ' + e.ties + ' level' : '') + '.', ids: [e.id] }];
    if (e.gf + e.ga) out.push({ icon: 'chart', text: e.name + ' won ' + pct(e.share) + '% of the games they played (' + e.gf + ' of ' + (e.gf + e.ga) + ').', ids: [e.id] });
    if (e.longestWin >= 2) out.push({ icon: 'fire', text: 'Best run: ' + e.longestWin + ' wins in a row.', ids: [e.id] });
    return out;
  }

  /**
   * 26dd: the last results of one player over everything that counts in the career statistics (tournaments, leagues, created matches),
   * oldest first, and the run of equal results that ends with the newest one. { list: [{ outcome, date, name }], run: { outcome, count } }
   */
  function recentForm(E, s, userId, limit) {
    var all = [];
    function add(outcome, date, time, order, name) { if (outcome) all.push({ outcome: outcome, date: date || '', time: time || '', order: order || 0, i: all.length, name: name || '' }); }
    if (userId) {
      (s.matches || []).forEach(function (m) { var o = E.outcomeForPlayer(s, m, userId), t = o && E.tournamentById(s, m.tournamentId); if (o) add(o, m.date || (t && t.date), m.time, (KO_ORDER[m.stage] || 0) * 100 + num(m.round), t && t.name); });
      (s.leagueMatches || []).forEach(function (m) {
        var o = E.outcomeForPlayer(s, m, userId); if (!o) return;
        var w = E.weekById(s, m.weekId), l = (s.leagues || []).filter(function (x) { return x.id === m.leagueId; })[0];
        add(o, m.date || (w && w.date), m.time, num(m.round), l && l.name);
      });
      E.playerMatchHistory(s, userId, null).forEach(function (m) { add(m.outcome, m.date, m.time, 0, 'Match'); });
    }
    all.sort(function (a, b) { return cmpStr(a.date, b.date) || cmpStr(a.time, b.time) || a.order - b.order || a.i - b.i; });
    var last = all[all.length - 1], k = 0;
    if (last) while (k < all.length && all[all.length - 1 - k].outcome === last.outcome) k++;
    return { list: all.slice(-(limit || 10)).map(function (x) { return { outcome: x.outcome, date: x.date, name: x.name }; }), run: { outcome: last ? last.outcome : '', count: k } };
  }

  return { recentForm: recentForm, compute: compute, forTournament: forTournament, forLeague: forLeague, forEventPlay: forEventPlay, tournamentEvent: tournamentEvent, leagueEvent: leagueEvent, eventPlayEvent: eventPlayEvent, WHY: WHY };
});
