/* Organizer screens: dashboard, create/edit, Americano and Group Stage setup, matches and live scores,
 * organizers, players, gallery, alerts, connection. (Route prefix #/coach is kept for the organizer area.) */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;
  var alertsUnreadSeen = null;

  function done(r, okMsg, rerender) {
    if (!r.ok) { UI.toast(r.error, true); return false; }
    if (okMsg) UI.toast(okMsg);
    if (rerender !== false) UI.render(true);
    return true;
  }
  function rankPill(p) { return p && p.ranking ? '<span class="rank-pill" title="Player ranking, 1 is best">Rank ' + esc(p.ranking) + '</span>' : ''; }
  function exportButton(t) {
    return '<div class="row wrap" style="margin-bottom:10px"><button class="btn ghost small" data-act="export-players" data-tid="' + esc(t ? t.id : '') + '">Export players (Excel)</button></div>';
  }
  function tile(label, value) { return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>'; }
  function byName(a, b) { var x = E.fullName(a), y = E.fullName(b); return x < y ? -1 : x > y ? 1 : 0; }
  function amPerGroup(n) {      // matches in one Americano group of n players: rounds x matches per round
    var rounds = n % 2 ? n : n - 1;
    return rounds * Math.floor(Math.floor(n / 2) / 2);
  }

  var CLOSED_BADGE = '<span class="pill closed">Tournament Closed</span>';
  function closedBanner() { return '<p class="banner closed-note">This tournament is closed. Everything is read-only: you can view the bracket, results, statistics and players, but nothing can be changed.</p>'; }
  /** Read-only list of groups and who is in them (closed tournaments). */
  function roGroups(s, t) {
    var groups = E.groupsOf(s, t.id);
    if (!groups.length) return UI.banner('No groups were created.');
    return '<div class="grid">' + groups.map(function (g) {
      var names = E.isAmericano(t) ? g.playerIds.map(function (id) { return E.fullName(E.playerById(s, id)); }) : g.teamIds.map(function (id) { return E.teamName(s, id); });
      return '<div class="card"><div class="row between"><h3>' + esc(g.name) + '</h3>' + UI.pill(names.length + (E.isAmericano(t) ? ' players' : ' pairs')) + '</div>' + names.map(function (n) { return '<div class="small">' + esc(n) + '</div>'; }).join('') + '</div>';
    }).join('') + '</div>';
  }

  // ------------------------------------------------------ organizer dashboard
  function nextStep(s, t) {
    var tid = t.id;
    if (E.isMini(t)) return E.isBracketConfirmed(t, 'MAIN') ? 'The bracket is confirmed. Play the matches.' : 'Next: enter the teams, place them in the Bracket tab, then Confirm Bracket.';
    if (E.isAmericano(t)) {
      if (!E.enrolledPlayerIds(s, tid).length) return 'Next: players enroll, or add them yourself.';
      if (!E.groupsOf(s, tid).length) return 'Next: create the groups.';
      if (E.unassignedPlayers(s, tid).length && !E.matchesOf(s, tid).length) return 'Next: place every player in a group.';
      if (!E.matchesOf(s, tid).length) return 'Next: generate the matches.';
      return drawStep(s, t, 'Next: run the matches and enter live scores.');
    }
    if (E.unpairedEntriesOf(s, tid).length && t.stage === 'REGISTRATION') return 'Next: make the pairs.';
    if (!E.groupsOf(s, tid).length) return 'Next: create the groups.';
    if (E.unassignedTeams(s, tid).length && !E.matchesOf(s, tid).length) return 'Next: place every pair in a group.';
    if (!E.matchesOf(s, tid).length) return 'Next: generate the round-robin matches.';
    return drawStep(s, t, 'Next: enter the group results.');
  }
  /** What comes after the group matches: create the draws, play them, done. */
  function drawStep(s, t, groupMsg) {
    var tid = t.id;
    if (t.stage === 'FINISHED') return 'Completed.';
    if (E.isSpecialFormat(t)) return E.POOL_KINDS.some(function (k) { return E.drawMatches(s, tid, k).length; }) ? 'Next: enter the pool and final results. Pool winners go to the CUP / MAIN FINAL, runners-up to the PLATE FINAL.' : (E.isGroupStageComplete(s, tid) ? 'Next: build the pool brackets (Draws tab).' : groupMsg);
    if (!E.isGroupStageComplete(s, tid) && !E.drawKindsFor(t).some(function (k) { return E.hasDraw(s, tid, k); })) return groupMsg;
    var missing = E.drawKindsFor(t).filter(function (k) { return !E.hasDraw(s, tid, k); });
    if (missing.length) return 'Next: create the ' + missing.map(function (k) { return E.DRAW_LABEL[k]; }).join(' and the ') + ' (Draws tab).';
    return 'Next: enter the knockout results. Winners move to the next round automatically.';
  }
  function entryCount(s, t) { return E.isAmericano(t) ? E.enrolledPlayerIds(s, t.id).length : E.completeTeamsOf(s, t.id).length; }
  function adminCard(s, t) {
    var live = E.matchesOf(s, t.id).filter(E.isLive).length;
    return '<article class="card tcard">' + UI.tournamentImage(t, 'tcard-img') + '<div class="row between"><h3>' + esc(t.name) + '</h3>' + (E.isClosed(t) ? CLOSED_BADGE : UI.pill(E.statusLabel(t), t.isActive ? 'gold' : '')) + '</div>' +
      '<div class="meta"><span>' + UI.pill(E.typeLabel(t), 'gold') + (live ? ' ' + UI.statusPill({ status: 'LIVE' }) : '') + '</span><span>' + esc(E.LEVEL_LABEL[t.level]) + '</span><span>' + esc(E.longDay(t.date)) + ', ' + esc(t.location) + '</span><span>' + entryCount(s, t) + ' of ' + t.capacity + ' entries</span></div>' +
      '<p class="small muted">' + esc(nextStep(s, t)) + '</p><a class="btn ghost" href="#/coach/t/' + esc(t.id) + '">' + (E.isClosed(t) ? 'View' : 'Manage') + '</a></article>';
  }
  /** Horizontal bar chart (pure CSS): items = [{ label, value }]. */
  function barList(title, items) {
    var max = items.reduce(function (m, x) { return Math.max(m, x.value); }, 0) || 1;
    return '<div class="card chart-card"><h3>' + esc(title) + '</h3>' + (items.length ? '<ul class="bars">' + items.map(function (x) {
      return '<li><span class="bar-l">' + esc(x.label) + '</span><span class="bar-t"><i style="width:' + Math.max(4, Math.round(x.value * 100 / max)) + '%"></i></span><b>' + x.value + '</b></li>';
    }).join('') + '</ul>' : '<p class="muted small">No data yet.</p>') + '</div>';
  }
  /** Vertical stacked columns for the last months: tournament and league matches played. */
  function monthChart(months, only) {
    var max = months.reduce(function (m, x) { return Math.max(m, x.tournament + x.league); }, 0) || 1;
    return '<div class="card chart-card"><div class="row between wrap"><h3>Matches played per month</h3>' + (only ? '' : '<span class="legend"><i class="lg-t"></i>Tournaments <i class="lg-l"></i>Leagues</span>') + '</div><div class="cols" role="img" aria-label="Matches played in the last six months">' + months.map(function (m) {
      var t = m.tournament + m.league;
      return '<div class="col"><b>' + t + '</b><span class="stack-bar" style="height:' + Math.round(t * 100 / max) + '%"><i class="seg-l" style="flex:' + m.league + '"></i><i class="seg-t" style="flex:' + m.tournament + '"></i></span><small>' + esc(m.label) + '</small></div>';
    }).join('') + '</div></div>';
  }
  function orgStatsHtml(s) {
    var st = E.organizerStats(s);
    return '<div class="stats org-stats">' + [tile('Tournaments', st.tournaments), tile('Active', st.activeTournaments), tile('Live matches', st.live), tile('Matches played', st.matchesPlayed), tile('Leagues', st.leagues), tile('League players', st.leaguePlayers),
      tile('Registered players', st.players), tile('Organizers', st.organizers)].concat(E.registrationStats(s).pending ? [tile('Pending registrations', E.registrationStats(s).pending)] : []).join('') + '</div>' +
      '<div class="chart-grid">' + monthChart(st.perMonth) + barList('Tournaments by format', st.byFormat) + barList('Players by level', st.byLevel) + barList('Players by gender', st.byGender) + '</div>' +
      '<div class="card"><div class="row between wrap"><span class="muted small">League: ' + st.waiting + ' on waiting lists · ' + st.subs + ' sub players · ' + st.leagueMatches + ' league matches and ' + st.tournamentMatches + ' tournament matches played</span></div></div>';
  }
  /** The organizer is also a player: the same statistics as every player. */
  function myStatsHtml(s) {
    var id = S.session && S.session.userId;
    if (!id || !E.playerById(s, id)) return '';
    var d = E.playerDashboard(s, id, ''), lg = E.leagueStatsFor(s, id, {});
    return UI.sectionHead('My matches', UI.createMatchButton()) + (UI.matchDashboardSection ? UI.matchDashboardSection(id) : '') + UI.sectionHead('My statistics (as a player)', '<span class="row"><a class="btn ghost small" href="#/home">My dashboard</a><a class="btn ghost small" href="#/history?scope=mine">My history</a></span>') + UI.statTiles(E.careerStatsFor(s, id)) +
      '<div class="stats">' + [tile('League matches', lg.played), tile('League W / L / T', lg.wins + ' / ' + lg.losses + ' / ' + lg.ties), tile('League points', lg.leaguePoints || 0), tile('Tournament matches', d.stats.tournamentMatches === undefined ? '' : d.stats.tournamentMatches)].filter(function (x) { return x.indexOf('<b></b>') < 0; }).join('') + '</div>';
  }
  function leagueAdminCard(s, l) {
    var members = s.leagueMembers.filter(function (m) { return m.leagueId === l.id && m.kind === 'MEMBER'; }).length;
    var wk = s.leagueWeeks.filter(function (w) { return w.leagueId === l.id && w.status !== 'SCHEDULED'; }).reduce(function (m, w) { return Math.max(m, w.weekNo); }, 0);
    return '<a class="card admin-card" href="#/league/' + esc(l.id) + '"><div class="row between wrap"><span class="row">' + UI.circleImg(l.imageUrl, l.name, 'md') + '<h3>' + esc(l.name) + '</h3></span>' + UI.pill(E.PHASE_LABEL[E.leaguePhase(s, l)], l.status === 'closed' ? '' : 'gold') + '</div>' +
      '<p class="muted small">' + esc(E.weekdayLabel(l.weekday)) + 's · ' + esc(E.timeLabel(l.startTime)) + ' – ' + esc(E.timeLabel(l.endTime)) + ' · ' + (l.gender === 'FEMALE' ? 'Ladies' : 'Mixed') + '</p>' +
      '<div class="stats mini">' + tile('Players', members) + tile('Week', (wk || 0) + ' / ' + l.weeks) + '</div></a>';
  }
  /** Statistics, in three views: All (leagues and tournaments together), Leagues, Tournaments. Each has summary cards, charts and quick access. */
  function statsTabs(view) {
    return '<div class="st-tabs" role="tablist" aria-label="Statistics view">' + [['all', 'All'], ['leagues', 'Leagues'], ['tournaments', 'Tournaments']].map(function (x) {
      return '<a role="tab" href="#/coach' + (x[0] === 'all' ? '' : '?stats=' + x[0]) + '" aria-selected="' + (x[0] === view) + '">' + x[1] + '</a>';
    }).join('') + '</div>';
  }
  function kpis(list) { return '<div class="stats org-stats">' + list.map(function (x) { return tile(x[0], x[1]); }).join('') + '</div>'; }
  /** v26ab: the organizer dashboard lists only Active and Coming events. Closed ones are in History. */
  function tournamentCards(s, cat) {
    var list = s.tournaments.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (cat) list = list.filter(function (t) { return t.type === cat; });
    var open = list.filter(function (t) { return !E.isClosed(t); });
    var active = open.filter(function (t) { return E.tournamentPhase(t, undefined, s) === 'active'; }), coming = open.filter(function (t) { return E.tournamentPhase(t, undefined, s) === 'coming'; });
    var hist = '<p class="muted small">Finished tournaments are in <a href="#/history?k=tournament">History</a>.</p>';
    if (!open.length) return (s.tournaments.length ? UI.banner(cat ? 'No active or coming tournament in this category.' : 'No active or coming tournaments.') : UI.empty('No tournaments yet', 'Create one and every player gets an alert that enrollment is open.', S.isRemote() ? '<a class="btn ghost" href="#/connect">Load sample data</a>' : '')) + hist;
    return (active.length ? UI.sectionHead('Active tournaments', UI.pill(String(active.length))) + '<div class="grid">' + active.map(function (t) { return adminCard(s, t); }).join('') + '</div>' : '') +
      (coming.length ? UI.sectionHead('Coming tournaments', UI.pill(String(coming.length))) + '<div class="grid">' + coming.map(function (t) { return adminCard(s, t); }).join('') + '</div>' : '') + hist;
  }
  function leagueCards(s) {
    var leagues = E.leaguesOf(s);
    if (!leagues.length) return UI.empty('No leagues yet', 'Create the leagues from the League menu.', '<a class="btn ghost" href="#/league">Open League</a>');
    var act = leagues.filter(function (l) { return E.leaguePhase(s, l) === 'active'; }), com = leagues.filter(function (l) { return E.leaguePhase(s, l) === 'coming'; });
    return (act.length ? UI.sectionHead('Active leagues', UI.pill(String(act.length))) + '<div class="grid">' + act.map(function (l) { return leagueAdminCard(s, l); }).join('') + '</div>' : '') +
      (com.length ? UI.sectionHead('Coming leagues', UI.pill(String(com.length))) + '<div class="grid">' + com.map(function (l) { return leagueAdminCard(s, l); }).join('') + '</div>' : '') +
      (!act.length && !com.length ? UI.banner('No active or coming leagues.') : '') + '<p class="muted small">Finished leagues are in <a href="#/history?k=league">History</a>.</p>';
  }
  function statisticsHtml(s, view, cat) {
    var head = UI.sectionHead('Statistics') + statsTabs(view), body;
    if (view === 'leagues') {
      var L = E.leagueStats(s);
      body = kpis([['Leagues', L.total], ['Active', L.active], ['Closed', L.closed], ['League players', L.players], ['On waiting lists', L.waiting], ['Sub players', L.subs], ['Divisions', L.divisions], ['League days played', L.weeksPlayed],
        ['Matches played', L.matchesPlayed], ['Live now', L.live], ['Avg players / league', L.avgPlayers], ['Avg matches / league day', L.avgMatchesPerWeek], ['Confirmed attendance', L.attendance + '%']]) +
        '<div class="chart-grid">' + monthChart(L.perMonth, true) + barList('Players per league', L.playersPerLeague) + barList('Matches played per league', L.matchesPerLeague) + '</div>' +
        '<div class="row between wrap"><span class="kpi-note">Quick access to each league:</span><a class="btn ghost small" href="#/league">Open League menu</a></div>' + leagueCards(s);
    } else if (view === 'tournaments') {
      var T = E.tournamentStats(s);
      body = kpis([['Tournaments', T.total], ['Active', T.active], ['Closed', T.closed], ['Live matches', T.live], ['Matches played', T.matchesPlayed], ['Entries', T.entries], ['Avg entries / tournament', T.avgEntries],
        ['Places filled', T.fillRate + '%'], ['Avg matches / tournament', T.avgMatches]]) +
        '<div class="chart-grid">' + monthChart(T.perMonth, true) + barList('Tournaments by format', T.byFormat) + barList('Tournaments by type', T.byCategory) + barList('Entries per tournament', T.entriesPerTournament) + barList('Matches played per tournament', T.matchesPerTournament) + '</div>' +
        '<div class="row between wrap"><span class="kpi-note">Quick access to each tournament:</span><a class="btn" href="#/coach/new">Create tournament</a></div>' + UI.categoryFilter('#/coach?stats=tournaments', cat, false) + tournamentCards(s, cat);
    } else {
      body = orgStatsHtml(s) +
        UI.sectionHead('Tournaments', '<a class="btn ghost small" href="#/coach?stats=tournaments">Tournament statistics</a>') + tournamentCards(s, '') +
        UI.sectionHead('Leagues', '<a class="btn ghost small" href="#/coach?stats=leagues">League statistics</a>') + leagueCards(s);
    }
    return head + '<div class="st-sub">' + body + '</div>';
  }
  /** v26ay: matches that need a result now: live, or past their start time without a result (open tournaments only). */
  function resultsDue(s) {
    var now = Date.now(), live = [], due = [], next = [];
    s.tournaments.forEach(function (t) {
      if (E.isClosed(t) || t.stage === 'REGISTRATION') return;
      E.matchesOf(s, t.id).forEach(function (m) {
        if (!E.isReady(m) || E.isPlayed(m) || E.isBye(m)) return;
        if (E.isLive(m)) { live.push(m); return; }
        var at = m.date ? new Date(m.date + 'T' + (m.time || '00:00')).getTime() : NaN;
        (at <= now ? due : next).push(m);
      });
    });
    var byTime = function (a, b) { return String(a.date || '9').localeCompare(String(b.date || '9')) || String(a.time || '').localeCompare(String(b.time || '')); };
    return { live: live.sort(byTime), due: due.sort(byTime), next: next.sort(byTime) };
  }
  UI.resultsDueCount = function () { if (!S.state || !S.isOrganizer()) return 0; var r = resultsDue(S.state); return r.live.length + r.due.length; };
  /** v26ay design D: the organizer's Results section. Scores are entered right here with the same score editor as the tournament page. */
  V.results = function () {
    var s = S.state, r = resultsDue(s);
    var block = function (list) {
      var by = {};
      list.forEach(function (m) { (by[m.tournamentId] = by[m.tournamentId] || []).push(m); });
      return Object.keys(by).map(function (tid) {
        var t = E.tournamentById(s, tid);
        return '<section class="card flat res-block"><div class="row between wrap pad"><h3>' + esc(t.name) + '</h3><a class="btn ghost small" href="#/coach/t/' + esc(tid) + '?tab=matches">All matches</a></div>' +
          by[tid].map(function (m) { return UI.matchRow(s, m, { editable: true }); }).join('') + '</section>';
      }).join('');
    };
    var n = r.live.length + r.due.length;
    return '<div class="stack"><div class="page-head"><h1>Results</h1><p class="muted">' + (n ? n + ' match' + (n === 1 ? ' needs' : 'es need') + ' a score. Enter it here; players see it within seconds.' : 'Every match that has started has a score.') + '</p></div>' +
      (r.live.length ? UI.sectionHead('Live now', '<span class="pill live"><i class="blink"></i>' + r.live.length + ' live</span>') + '<div class="stack-s">' + block(r.live) + '</div>' : '') +
      UI.sectionHead('Waiting for a score', UI.pill(String(r.due.length), r.due.length ? 'gold' : '')) +
      (r.due.length ? '<div class="stack-s">' + block(r.due) + '</div>' : UI.banner('Nothing is waiting for a score.')) +
      (r.next.length ? UI.sectionHead('Coming up', UI.pill(String(r.next.length))) + '<div class="stack-s">' + block(r.next.slice(0, 12)) + '</div>' : '') + '</div>';
  };

  /** v26ax design D: what needs the organizer now, each with one button. Counts only; nothing is changed here. */
  function actionCards(s, nLive) {
    var pend = E.registrationStats(s).pending, al = E.unreadAdminCount(s);
    var card = function (n, title, sub, href, btn, dark) {
      return '<a class="card act-card' + (dark ? ' dark' : '') + '" href="' + href + '"><span class="ac-top"><span class="ac-k">' + esc(title) + '</span><b class="ac-n">' + esc(String(n)) + '</b></span><span class="ac-sub">' + esc(sub) + '</span><span class="btn' + (dark ? ' gold' : ' ghost') + ' block">' + esc(btn) + '</span></a>';
    };
    return '<section class="act-grid" aria-label="Needs you">' +
      card(UI.resultsDueCount(), 'Results to enter', UI.resultsDueCount() ? 'Live or finished matches without a score.' : 'Every started match has a score.', '#/results', 'Enter results', true) +
      card(nLive, 'Live now', nLive ? 'Matches on court right now.' : 'No match on court right now.', '#/live', 'Follow live', false) +
      card(pend, 'New members', pend ? 'Accounts waiting for your approval.' : 'Nobody is waiting for approval.', '#/coach/registrations', 'Review', false) +
      card(al, 'Organizer alerts', al ? 'Unread alerts for organizers.' : 'You are all caught up.', '#/coach/alerts', 'Open alerts', false) + '</section>';
  }
  V.coach = function () {
    var s = S.state, q = UI.route.query;
    var cat = q.cat === 'LEAGUE' ? '' : (q.cat || '');
    var view = q.cat === 'LEAGUE' ? 'leagues' : ['leagues', 'tournaments'].indexOf(q.stats) >= 0 ? q.stats : (cat ? 'tournaments' : 'all');
    var liveNow = s.matches.filter(function (m) { return E.isLive(m); });
    return '<div class="stack"><div class="row between wrap"><h1>Organizer dashboard</h1><div class="row wrap"><a class="btn ghost" href="#/history">History</a><a class="btn ghost" href="#/coach/register">Register as Player</a><a class="btn ghost" href="#/coach/organizers">Add organizer</a><a class="btn" href="#/coach/new">Create tournament</a></div></div>' +
      actionCards(s, liveNow.length) +
      (liveNow.length ? UI.sectionHead('Live now') + '<div class="card flat">' + liveNow.map(function (m) { return UI.matchRow(s, m, {}); }).join('') + '</div>' : '') +
      statisticsHtml(s, view, cat) + myStatsHtml(s) + '</div>';
  };

  // ------------------------------------------------------- create / edit
  function tournamentForm(t) {
    var isNew = !t, s = S.state;
    t = t || { name: '', type: '', level: 'C', date: E.addDays(E.todayIso(), 14), location: '', fixedPairs: true, enrollmentType: 'TEAM', rankingType: 'STANDARD', capacity: 8, isActive: true, fees: 0, scoringMode: 'POINTS', scoringTarget: 16, drawOption: 'MAIN', imageUrl: '', whatsappGroupLink: '', category: '' };
    var drawLocked = !isNew && E.drawKindsFor(t).concat(['MAIN', 'PLATE']).some(function (k) { return E.hasDraw(s, t.id, k); });
    var locked = !isNew && (E.groupsOf(s, t.id).length > 0 || E.matchesOf(s, t.id).length > 0);
    var typeNow = t.type || '';
    var typeField = locked
      ? '<div class="field full"><span>Tournament format</span><input type="hidden" name="type" value="' + esc(t.type) + '"><div class="input ro">' + esc(E.typeLabel(t)) + ' (locked once groups exist)</div></div>'
      : '<fieldset class="field full type-pick"><legend>Tournament format</legend>' +
        ['AMERICANO', 'GROUP_STAGE', 'OPEN', 'MINI'].map(function (k) {
          return '<label class="choice big"><input type="radio" name="type" value="' + k + '" data-change="type-switch"' + (typeNow === k ? ' checked' : '') + ' required><span><b>' + E.TYPE_LABEL[k] + '</b><small>' +
            (k === 'AMERICANO' ? 'Individual players change partner every round. Ranked per group.'
              : k === 'GROUP_STAGE' ? 'Fixed pairs in groups, round robin, then a knockout bracket.'
              : k === 'MINI' ? 'Based on the number of teams. The knockout bracket is built at once (Semi Final up to Round of 128) and you place the teams in it, byes included.'
              : 'Any level can join. No divisions, no promotion or relegation. You place pairs and groups by hand.') + '</small></span></label>';
        }).join('') + '</fieldset>';
    var scoreLocked = locked && E.isAmericano(t);
    return '<div class="narrow stack">' + UI.back(isNew ? '#/coach' : '#/coach/t/' + t.id, isNew ? 'Tournaments' : t.name) + '<h1>' + (isNew ? 'Create tournament' : 'Edit tournament') + '</h1>' +
      '<form class="card" data-form="tournament" data-type="' + esc(typeNow) + '"><input type="hidden" name="id" value="' + esc(t.id || '') + '"><div class="form-grid">' +
      '<label class="field full"><span>Name</span><input class="input" name="name" required value="' + esc(t.name) + '"></label>' + typeField +
      '<fieldset class="field full category-pick"><legend>Tournament Type</legend><div class="row wrap">' +
      E.CATEGORIES.map(function (k) {
        return '<label class="choice"><input type="radio" name="category" value="' + k + '"' + (t.category === k ? ' checked' : '') + ' required><span>' + E.CATEGORY_LABEL[k] + '</span></label>';
      }).join('') + '</div><p class="muted small">Men: men and ladies can register. Ladies: ladies only (men see "This tournament is for ladies only."). Mix Double: both. </p></fieldset>' +
      '<label class="field not-open"><span>Skill level</span>' + UI.levelSelect('level', E.levelKey(t.level) || 'C', { tournament: true }) + '</label>' +
      '<div class="field only-open"><span>Skill level</span><div class="input ro">Open Level · any player can join</div></div>' +
      '<label class="field"><span>Date</span><input class="input" type="date" name="date" required value="' + esc(t.date) + '"></label>' +
      '<label class="field full"><span>Location</span><input class="input" name="location" required value="' + esc(t.location) + '"></label>' +
      '<fieldset class="field full only-gs enroll-pick"><legend>Group Stage Enrollment Type</legend>' + E.ENROLLMENT_TYPES.map(function (k) {
        return '<label class="choice big"><input type="radio" name="enrollmentType" value="' + k + '"' + (E.enrollmentTypeOf(t) === k ? ' checked' : '') + (locked ? ' disabled' : '') + '><span><b>' + esc(E.ENROLLMENT_LABEL[k]) + '</b><small>' + esc(E.ENROLLMENT_HELP[k]) + '</small></span></label>';
      }).join('') + (locked ? '<input type="hidden" name="enrollmentType" value="' + esc(E.enrollmentTypeOf(t)) + '"><p class="muted small">Locked because the groups exist.</p>' : '') + '</fieldset>' +
      UI.rankingTypePicker(E.rankingTypeOf(t)) + UI.qualSeedingPicker(t) + UI.koFormatPicker(t) +
      '<label class="field"><span><span class="only-gs">Capacity (pairs, or players if individual)</span><span class="only-am">Capacity (players)</span><span class="only-mini">Number of teams</span></span><input class="input" type="number" min="2" step="1" name="capacity" required value="' + esc(t.capacity) + '"></label>' +
      '<div class="field full only-am"><span>Test Tournament (Organizer Only)</span><label class="row"><span class="switch"><input type="checkbox" name="isTestTournament"' + (t.isTestTournament ? ' checked' : '') + '><i></i></span><span class="muted small">Americano (Test Mode). Enrollment is locked: only you add the players. The tournament is hidden from public lists and from every player you did not enter. It plays exactly like a normal Americano. Deleting it removes everything it created.</span></label></div>' +
      '<div class="field"><span>Waiting List Enabled</span><label class="row"><span class="switch"><input type="checkbox" name="waitingList"' + (t.waitingList ? ' checked' : '') + '><i></i></span><span class="muted small">When the tournament is full, more players can still enroll. They wait in the order they enrolled and move in automatically when a player withdraws.</span></label></div>' +
      '<label class="field"><span>Entry fee (AED)</span><input class="input" type="number" min="0" step="1" name="fees" value="' + esc(t.fees) + '"></label>' +
      '<fieldset class="field full only-am"><legend>Americano scoring</legend>' +
      '<div class="row wrap">' + ['POINTS', 'GAMES'].map(function (m) {
        return '<label class="choice"><input type="radio" name="scoringMode" value="' + m + '"' + (t.scoringMode === m ? ' checked' : '') + (scoreLocked ? ' disabled' : '') + '><span>' + (m === 'POINTS' ? 'Points mode' : 'Games mode') + '</span></label>';
      }).join('') + (scoreLocked ? '<input type="hidden" name="scoringMode" value="' + esc(t.scoringMode) + '">' : '') + '</div>' +
      '<label class="field"><span>Total per match (points: 16 or 21 · games: 5, 7 …)</span><input class="input" type="number" min="1" max="99" step="1" name="scoringTarget" value="' + esc(t.scoringTarget || 16) + '"' + (scoreLocked ? ' readonly' : '') + ' list="targets"></label>' +
      '<datalist id="targets"><option value="16"><option value="21"><option value="24"><option value="32"><option value="5"><option value="7"><option value="9"></datalist>' +
      '<p class="muted small">Every match is played to a fixed total. In points mode a match ends when the two scores add up to the total (for example 16: 10–6). In games mode the same applies to games (for example 7: 4–3).</p></fieldset>' +
      '<fieldset class="field full draw-pick not-mini"><legend>Knockout draws after the group matches</legend>' +
      E.DRAW_OPTIONS.map(function (k) {
        return '<label class="choice big"><input type="radio" name="drawOption" value="' + k + '"' + (E.drawOptionOf(t) === k ? ' checked' : '') + (drawLocked ? ' disabled' : '') + ' required><span><b>' + E.DRAW_OPTION_LABEL[k] + '</b><small>' +
          (k === 'MAIN' ? 'The top 50% of each group, by ranking, go to a Main Draw bracket.' : k === 'PLATE' ? 'The lower 50% of each group, by ranking, go to a Plate Draw bracket.' : 'Top 50% of each group (by ranking) play the Main Draw, the lower 50% the Plate Draw.') + '</small></span></label>';
      }).join('') + (drawLocked ? '<input type="hidden" name="drawOption" value="' + esc(E.drawOptionOf(t)) + '"><p class="muted small">Locked because a draw already exists.</p>' : '') +
      '<p class="muted small full">The knockout size comes from the bracket map (Bracket tab): an 8-team bracket starts at the Quarter Finals, 16 at the Round of 16, 32 at the Round of 32.</p>' +
      '<p class="muted small">The draws are created from the Draws tab once every group match is finished. Brackets run Round of 16 / Quarter-final / Semi-final to the Final, Champion. Confirm the bracket to lock it before matches start.</p></fieldset>' +
      '<p class="banner full only-mini">The bracket is generated as soon as you save: 2-4 teams start at the Semi Final, 5-8 at the Quarter Final, 9-16 at the Round of 16, 17-32 at the Round of 32 and so on. Empty places become byes. Teams are placed by hand or automatically before you confirm the bracket.</p>' +
      '<label class="field full only-am"><span>Americano draw method</span><select class="input" name="drawMethod">' + E.DRAW_METHODS.map(function (k) { return '<option value="' + k + '"' + (E.drawMethodOf(t) === k ? ' selected' : '') + '>' + esc(E.DRAW_METHOD_LABEL[k]) + '</option>'; }).join('') + '</select><small class="muted">Group-Based 50% Split: the top half of every group goes to the Main Draw, the bottom half to the Plate Draw. Overall Ranking 50% Split: the best half of all players by total points goes to Main, the rest to Plate. Top 2 + Partner Selection (Men and Ladies only): the top 2 of every group are ranked 1-8 and choose their partners; they form the Main Draw and everyone else the Plate Draw. You can still change it on the Draws tab before the bracket is created.</small></label>' +
      '<label class="field full"><span>Tournament WhatsApp Group Link</span><input class="input" name="whatsappGroupLink" type="url" inputmode="url" autocomplete="off" placeholder="https://chat.whatsapp.com/..." value="' + esc(t.whatsappGroupLink || '') + '"><small class="muted">Optional. Players see a Join WhatsApp Group button on the tournament page.</small></label>' +
      UI.imagePicker('imageUrl', t.imageUrl || '', 'Tournament picture', 'JPG or PNG. Shown in the tournament list and on the tournament page.', 'wide') +
      '<div class="field"><span>Active</span><label class="row"><span class="switch"><input type="checkbox" name="isActive"' + (t.isActive ? ' checked' : '') + '><i></i></span><span class="muted small">Active tournaments appear on player dashboards.</span></label></div>' +
      '<button class="btn block full" type="submit">' + (isNew ? 'Create tournament' : 'Save changes') + '</button></div></form></div>';
  }
  V.coach_new = function () { return tournamentForm(null); };
  V.coach_edit = function () {
    var t = E.tournamentById(S.state, UI.route.parts[2]);
    if (t && E.isClosed(t)) return UI.back('#/coach/t/' + t.id, t.name) + '<h1>' + esc(t.name) + '</h1>' + CLOSED_BADGE + closedBanner();
    return t ? tournamentForm(t) : UI.back('#/coach', 'Tournaments') + UI.empty('Tournament not found', 'It may have been removed.');
  };
  C['type-switch'] = function (el) {
    var form = el.closest('form');
    if (form) form.dataset.type = el.value;
  };
  F.tournament = function (form, d) {
    var f = { name: d.name, type: d.type, category: d.category || '', level: d.level, date: d.date, location: d.location, fixedPairs: d.enrollmentType !== 'INDIVIDUAL', enrollmentType: d.enrollmentType || (d.format === 'single' ? 'INDIVIDUAL' : 'TEAM'), rankingType: d.rankingType || 'STANDARD', qualSeeding: d.qualSeeding || 'OVERALL', capacity: d.capacity, fees: d.fees || 0, isActive: d.isActive === 'on', waitingList: d.waitingList === 'on', isTestTournament: d.type === 'AMERICANO' && d.isTestTournament === 'on', drawOption: d.drawOption || 'MAIN', drawMethod: d.type === 'AMERICANO' ? (d.drawMethod || 'GROUP') : undefined, whatsappGroupLink: (d.whatsappGroupLink || '').trim() };
    var kf = {};      // v26ap: knockout stage formats
    ['ROUND32', 'ROUND16', 'QUARTER', 'SEMI', 'FINAL'].forEach(function (st) { if (d['kf_' + st + '_sets'] !== undefined) kf[st] = { sets: Number(d['kf_' + st + '_sets']), tiebreak: !!d['kf_' + st + '_tb'], target: Number(d['kf_' + st + '_target']) || 10 }; });
    f.koFormats = JSON.stringify(kf);
    var pic = UI.pickedImage(d, 'imageUrl');
    if (pic !== undefined) f.imageUrl = pic;
    if (d.type === 'AMERICANO') { f.scoringMode = d.scoringMode; f.scoringTarget = d.scoringTarget; }
    if (!E.CATEGORIES.includes(f.category)) { UI.toast('Choose the Tournament Type: Men, Ladies or Mix Double.', true); return; }
    var args = d.id ? Object.assign({ id: d.id }, f) : f;
    return S.act(d.id ? 'updateTournament' : 'createTournament', args).then(function (r) {
      if (!r.ok) { UI.toast(r.error, true); return; }
      UI.toast(d.id ? 'Changes saved.' : 'Tournament created.');
      UI.go('#/coach/t/' + (d.id || r.result.tournamentId));
    });
  };
  /** Export Registered Players: asks the server (or the demo engine) for the .xlsx and saves it on this device. */
  A['export-players'] = function (el) {
    var label = el.textContent;
    el.disabled = true; el.textContent = 'Preparing file…';
    S.exportPlayers({ tournamentId: el.dataset.tid || '' }).then(function (r) {
      el.disabled = false; el.textContent = label;
      if (!r.ok) { UI.toast(r.error || 'The export failed.', true); return; }
      UI.downloadBase64(r.filename, r.mime, r.base64);
      UI.toast(r.count + (r.count === 1 ? ' player' : ' players') + ' exported to ' + r.filename);
    });
  };
  A['delete-tournament'] = function (el) {
    var t = E.tournamentById(S.state, el.dataset.id);
    if (!t || !window.confirm(t.isTestTournament ? 'Delete the test tournament "' + t.name + '"? Its players, groups, matches, draws, results, statistics, rankings, photos and picture are removed for good, as if it never existed.' : 'Delete "' + t.name + '" with all its entries, matches and photos? This cannot be undone.')) return;
    S.act('deleteTournament', { id: t.id }).then(function (r) { if (done(r, 'Tournament deleted.', false)) UI.go('#/coach'); });
  };

  // ------------------------------------------------------- tournament admin
  V.coach_t = function () {
    var s = S.state, tid = UI.route.parts[2], t = E.tournamentById(s, tid);
    if (!t) return UI.back('#/coach', 'Tournaments') + UI.empty('Tournament not found', 'It may have been removed.');
    var am = E.isAmericano(t), mini = E.isMini(t);
    var tab = UI.route.query.tab || (am ? 'players' : 'pairs');
    if (tab === 'bracket') tab = 'draws';
    if (mini && (tab === 'groups' || tab === 'standings')) tab = 'draws';
    var body;
    if (tab === 'draws' || tab === 'bracket') body = drawsTab(s, t);
    else if (am) body = tab === 'groups' ? amGroupsTab(s, t) : tab === 'matches' ? matchesTab(s, t) : tab === 'ranking' ? rankingTab(s, t) : amPlayersTab(s, t);
    else body = tab === 'groups' ? gsGroupsTab(s, t) : tab === 'matches' ? matchesTab(s, t) : tab === 'standings' ? rankingTab(s, t) : tab === 'overall' ? UI.sectionHead('Overall Ranking') + '<div class="row wrap" style="margin-bottom:10px"><button class="btn small" data-act="regen-overall" data-tid="' + esc(t.id) + '" title="Recalculates the table from the current results and rules. The same data always gives the same table.">Refresh Overall Ranking</button></div>' + rankOverrideForm(s, t) + UI.overallTable(s, t.id, null) : pairsTab(s, t);
    var waitN = E.waitlistOf(s, tid).length, hasWait = !!t.waitingList || waitN > 0;
    if (tab === 'waiting') body = waitingTab(s, t);
    if (tab === 'stats') body = UI.factsForTournament(s, t.id, []);      // v26ba: Statistics / Facts
    var tabs = am ? [['players', 'Players'], ['groups', 'Groups'], ['matches', 'Matches'], ['ranking', 'Ranking'], ['draws', 'Draws']]
      : [['pairs', 'Pairs'], ['groups', 'Groups'], ['matches', 'Matches'], ['standings', 'Standings'], ['overall', 'Overall Ranking'], ['draws', 'Draws']];
    if (mini) tabs = [['pairs', 'Teams'], ['draws', 'Bracket'], ['matches', 'Matches']];
    if (hasWait) tabs.splice(1, 0, ['waiting', 'Waiting List' + (waitN ? ' (' + waitN + ')' : '')]);
    tabs.push(['stats', 'Statistics / Facts']);
    return '<div class="stack">' + UI.back('#/coach', 'Tournaments') + UI.tournamentImage(t, 'detail-img', (E.isClosed(t) ? CLOSED_BADGE : '') + '<h1>' + esc(t.name) + '</h1>') +
      '<div class="row wrap"><a class="btn ghost small" href="#/t/' + esc(t.id) + '?tab=live">Player view</a>' + (E.isClosed(t) ? '' : '<a class="btn ghost small" href="#/coach/edit/' + esc(t.id) + '">Edit</a>') + '<a class="btn ghost small" href="#/coach/gallery/' + esc(t.id) + '">Gallery</a><button class="btn danger small" data-act="delete-tournament" data-id="' + esc(t.id) + '">Delete</button></div>' +
      '<div class="card">' + UI.kv('Tournament Type', UI.pill(E.categoryLabel(t), 'gold')) + UI.kv('Format', UI.pill(E.typeLabel(t), '')) + UI.kv('Date', esc(E.longDay(t.date))) + UI.kv('Location', esc(t.location)) + UI.kv('Entry fee', esc(E.money(t.fees))) +
      (am ? UI.kv('Scoring', esc(E.scoringLabel(t))) : '') + UI.kv('Knockout draws', esc(E.DRAW_OPTION_LABEL[E.drawOptionOf(t)])) +
      UI.kv('Entries', entryCount(s, t) + ' of ' + t.capacity) + (t.waitingList || waitN ? UI.kv('Waiting list', (t.waitingList ? 'On' : 'Off') + ' · ' + waitN + ' waiting') : '') + UI.kv('Stage', esc(E.STAGE_LABEL[t.stage])) +
      (E.isClosed(t) ? UI.kv('Status', CLOSED_BADGE) + (t.closedAt ? UI.kv('Closed on', esc(E.shortDay(t.closedAt.slice(0, 10)))) : '') : '<div class="kv"><span>Active</span><span><label class="switch"><input type="checkbox" data-change="toggle-active" data-id="' + esc(t.id) + '"' + (t.isActive ? ' checked' : '') + ' aria-label="Active"><i></i></label></span></div>') + '</div>' + (E.isClosed(t) ? closedBanner() : '') +
      (E.isOpenCategory(t) ? '<p class="banner">Open Category: any level can join, there are no divisions and no promotion or relegation. Place the pairs and groups yourself.</p>' : '') +
      (!E.isClosed(t) && E.isOpenForEnrollment(t) && !E.isEnrolled(s, t.id, S.session.userId) ? '<div><a class="btn ghost small" href="#/enroll/' + esc(t.id) + '">Register as Player</a></div>' : (E.isEnrolled(s, t.id, S.session.userId) ? '<div>' + UI.pill('You are entered as a player', 'ok') + '</div>' : '')) +
      '<p class="muted">' + esc(nextStep(s, t)) + '</p>' + UI.champion(s, t.id) + organizerActions(s, t) +
      UI.tabs('#/coach/t/' + tid, tabs, tab) + body + '</div>';
  };
  /** Organizer-only controls: withdraw any player, and close the tournament (it then becomes read-only and moves to History). */
  function organizerActions(s, t) {
    if (E.isClosed(t) || !S.isOrganizer()) return '';
    var ids = E.enrolledPlayerIds(s, t.id).map(function (id) { return E.playerById(s, id); }).filter(Boolean).sort(byName);
    var knockout = t.stage === 'KNOCKOUT';
    return UI.sectionHead('Organizer actions') + '<div class="card stack-s">' +
      '<form class="row wrap" data-form="withdraw-player"><input type="hidden" name="tid" value="' + esc(t.id) + '">' +
      '<label class="field grow"><span>Withdraw Player</span><select class="input" name="playerId"' + (ids.length && !knockout ? '' : ' disabled') + '>' +
      playerOptions(ids, ids.length ? 'Choose a player to remove' : 'No players entered') + '</select></label>' +
      '<button class="btn danger" type="submit"' + (ids.length && !knockout ? '' : ' disabled') + '>Withdraw Player</button></form>' +
      '<p class="muted small">' + (knockout ? 'The knockout draws are published, so players can no longer be withdrawn here.' : 'Removes the player from this tournament: their entry, group place and matches. A partner becomes a single entry again.') + '</p>' +
      '<hr class="sep"><div class="row wrap between"><div><b>Finish this tournament</b><p class="muted small">Makes it read-only, freezes every match, removes it from player dashboards and moves it to History.</p></div>' +
      '<button class="btn" data-act="finish-tournament" data-id="' + esc(t.id) + '">Mark as Closed / Finished</button></div>' +
      '<div class="row wrap between"><div><b>Cancel this tournament</b><p class="muted small">Use this if the event will not take place. It leaves the dashboards at once and stays in History as Cancelled. Nothing is deleted.</p></div>' +
      '<button class="btn danger" data-act="cancel-tournament" data-id="' + esc(t.id) + '">Cancel tournament</button></div></div>';
  }
  /** The waiting list of a tournament, in the order the players enrolled. A place that frees up goes to the first one automatically. */
  function waitingTab(s, t) {
    var list = E.waitlistOf(s, t.id);
    return UI.sectionHead('Waiting list (' + list.length + ')') +
      '<p class="muted small">' + (t.waitingList ? 'The tournament is ' + (E.tournamentFull(s, t) ? 'full' : 'not full') + ' (' + entryCount(s, t) + ' of ' + t.capacity + '). ' : 'The waiting list is switched off, no new players are added. ') +
      'When a player withdraws, the first player below moves to the main list by themselves and you are notified.</p>' +
      (list.length ? '<div class="card flat">' + list.map(function (w, i) {
        return '<div class="pick" style="cursor:default"><span class="rank-pill">#' + (i + 1) + '</span><span class="grow">' + w.playerIds.map(function (pid) {
          var p = E.playerById(s, pid); return p ? '<b>' + UI.profileLink(p) + '</b> ' + UI.phoneWa(p.phone, E.fullName(p)) : '';
        }).join(' &amp; ') + '<br><span class="muted small">Enrolled ' + esc(String(w.at || '').replace('T', ' ').slice(0, 16)) + '</span></span>' +
          (E.isClosed(t) ? '' : w.playerIds.map(function (pid) { return '<button class="btn danger small" data-act="wl-remove" data-tid="' + esc(t.id) + '" data-player="' + esc(pid) + '">Remove' + (w.playerIds.length > 1 ? ' ' + esc(E.playerById(s, pid) ? E.playerById(s, pid).firstName : '') : '') + '</button>'; }).join('')) + '</div>';
      }).join('') + '</div>' : UI.banner('Nobody is waiting.'));
  }
  A['wl-remove'] = function (el) {
    var p = E.playerById(S.state, el.dataset.player);
    if (!p || !window.confirm('Remove ' + E.fullName(p) + ' from the waiting list?')) return;
    S.act('withdrawPlayer', { tid: el.dataset.tid, playerId: p.id }).then(function (r) { done(r, E.fullName(p) + ' was removed from the waiting list.'); });
  };
  F['withdraw-player'] = function (form, d) {
    var s = S.state, t = E.tournamentById(s, d.tid), p = E.playerById(s, d.playerId);
    if (!p) { UI.toast('Choose a player to withdraw.', true); return; }
    var n = E.matchesOf(s, d.tid).filter(function (m) { return E.matchHasPlayer(s, m, p.id) || E.teamOf(s, d.tid, p.id) && E.matchInvolves(m, E.teamOf(s, d.tid, p.id).id); }).length;
    if (!window.confirm('Withdraw ' + E.fullName(p) + ' from "' + t.name + '"?' + (n ? '\n\n' + n + ' match' + (n === 1 ? '' : 'es') + ' of theirs will be removed.' : '') + '\n\nThis cannot be undone.')) return;
    return S.act('withdrawPlayer', { tid: d.tid, playerId: d.playerId }).then(function (r) { done(r, E.fullName(p) + ' was withdrawn.' + (r.ok && r.result && r.result.promoted ? ' The first player on the waiting list moved up.' : '')); });
  };
  A['finish-tournament'] = function (el) {
    var t = E.tournamentById(S.state, el.dataset.id);
    if (!t || !window.confirm('Mark "' + t.name + '" as Closed / Finished?\n\nIt becomes read-only, all matches freeze, and it moves from player dashboards to History. This cannot be undone.')) return;
    S.act('finishTournament', { tid: t.id }).then(function (r) { done(r, 'Tournament closed. It now lives in History.'); });
  };
  A['cancel-tournament'] = function (el) {
    var t = E.tournamentById(S.state, el.dataset.id);
    if (!t || !window.confirm('Cancel "' + t.name + '"?\n\nIt becomes read-only and moves from the dashboards to History, labelled Cancelled. Pending partner requests are closed. This cannot be undone.')) return;
    S.act('cancelTournament', { tid: t.id }).then(function (r) { done(r, 'Tournament cancelled. It now lives in History.'); });
  };
  C['toggle-active'] = function (el) {
    S.act('setActive', { id: el.dataset.id, active: el.checked }).then(function (r) { done(r, el.checked ? 'Tournament is active.' : 'Tournament closed.'); });
  };

  function candidates(s, t) {
    var taken = {};
    E.teamsOf(s, t.id).forEach(function (tm) { tm.playerIds.forEach(function (p) { taken[p] = true; }); });
    return s.players.filter(function (p) { return !taken[p.id] && p.role !== 'admin' && E.playerListable(p, 'organizer', pickSource); }).sort(byName);      // v26av: Player Source
  }
  function playerOptions(list, blank) {
    return UI.options((blank ? [['', blank]] : []).concat(list.map(function (p) { return [p.id, E.fullName(p) + (p.preferredSide ? ' (' + E.SIDE_LABEL[p.preferredSide] + ')' : '')]; })), '');
  }
  F['add-entry'] = function (form, d) {
    if (!d.playerId) { UI.toast('Choose a registered player.', true); return; }
    return S.act('addPlayerEntry', { tid: d.tid, playerId: d.playerId }).then(function (r) { done(r, 'Player entered.'); });
  };
  function addEntryForm(s, t) {
    var list = candidates(s, t);
    return list.length ? '<form class="card row wrap" data-form="add-entry"><input type="hidden" name="tid" value="' + esc(t.id) + '"><label class="field grow"><span>Add a registered player</span><select class="input" name="playerId">' + playerOptions(list, 'Choose a player') + '</select></label><button class="btn" type="submit">Add player</button></form>'
      : UI.banner(pickSource === 'TEST' ? 'Every test player is already entered.' : 'Every registered player is already entered.');
  }

  // ------------------------------------------- organizer as a player
  V.coach_register = function () {
    var s = S.state, id = S.session.userId;
    var list = s.tournaments.filter(function (t) { return t.isActive; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var cat = UI.route.query.cat || '';
    if (cat) list = list.filter(function (t) { return t.type === cat; });
    return '<div class="stack">' + UI.back('#/coach', 'Dashboard') + '<h1>Register as Player</h1>' +
      '<p class="muted">Organizers can play too. You enroll exactly like any other player: same checks, same partner rules, and you appear in the player list, groups, matches, draws and statistics.</p>' +
      UI.categoryFilter('#/coach/register', cat) +
      (list.length ? '<div class="card flat">' + list.map(function (t) {
        var mine = E.isEnrolled(s, t.id, id), open = E.isOpenForEnrollment(t);
        return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(t.name) + '</b><br><span class="muted small">' + esc(E.typeLabel(t)) + ', ' + esc(E.LEVEL_LABEL[t.level]) + ', ' + esc(E.longDay(t.date)) + '</span></span>' +
          (mine ? UI.pill('You are in', 'ok') + '<a class="btn ghost small" href="#/t/' + esc(t.id) + '">Open</a>' : open ? '<a class="btn small" href="#/enroll/' + esc(t.id) + '">Enroll</a>' : UI.pill('Enrollment closed')) + '</div>';
      }).join('') + '</div>' : UI.banner('No active tournaments in this category.')) + '</div>';
  };

  // ---------------------------------------------- Americano: players, groups
  function amPlayersTab(s, t) {
    var ids = E.enrolledPlayerIds(s, t.id).map(function (id) { return E.playerById(s, id); }).filter(Boolean).sort(byName);
    return UI.sectionHead('Entered players (' + ids.length + ')') + exportButton(t) +
      (ids.length ? '<div class="card flat">' + ids.map(function (p) {
        var g = E.groupOfPlayer(s, t.id, p.id);
        return '<div class="pick" style="cursor:default">' + UI.avatar(p, 'sm') + '<span class="grow"><b>' + UI.profileLink(p) + '</b> ' + rankPill(p) + '<br><span class="muted small">' + esc(E.LEVEL_LABEL[p.level]) + (p.preferredSide ? ', ' + esc(E.SIDE_LABEL[p.preferredSide]) + ' side' : '') + '</span> ' + UI.phoneWa(p.phone, E.fullName(p)) + '</span>' + (g ? UI.pill(g.name, 'gold') : UI.pill('No group')) + '</div>';
      }).join('') + '</div>' : UI.banner('No players yet. Players can enroll themselves, or you can add them below.')) +
      (t.stage === 'REGISTRATION' ? UI.sectionHead('Add players') + addEntryForm(s, t) : '');
  }
  function amGroupsTab(s, t) {
    if (E.isClosed(t)) return UI.sectionHead('Groups') + roGroups(s, t);
    var groups = E.groupsOf(s, t.id), n = E.enrolledPlayerIds(s, t.id).length;
    var hasMatches = E.matchesOf(s, t.id).length > 0;
    var sugCount = groups.length || Math.max(1, Math.round(n / 8));
    var sugSize = groups.length ? groups[0].capacity : Math.min(E.MAX_AMERICANO_GROUP, Math.max(E.MIN_AMERICANO_GROUP, Math.ceil(n / sugCount)));
    var html = UI.sectionHead('1. Create the groups') +
      '<form class="card stack" data-form="am-groups" data-confirm="' + (groups.length ? 'Creating the groups again clears the current groups and every match. Continue?' : '') + '"><input type="hidden" name="tid" value="' + esc(t.id) + '">' +
      '<div class="row wrap"><label class="field"><span>How many groups</span><input class="input" style="width:120px" type="number" min="1" max="12" name="count" value="' + sugCount + '"></label>' +
      '<label class="field"><span>Players per group</span><input class="input" style="width:140px" type="number" min="' + E.MIN_AMERICANO_GROUP + '" max="' + E.MAX_AMERICANO_GROUP + '" name="size" value="' + sugSize + '"></label></div>' +
      '<label class="row"><span class="switch"><input type="checkbox" name="auto" checked><i></i></span><span class="muted small">Fill the groups with the entered players at random (' + n + ' entered). Untick to place players yourself.</span></label>' +
      '<button class="btn" type="submit">' + (groups.length ? 'Create the groups again' : 'Create groups') + '</button></form>';
    if (!groups.length) return html + '<p class="muted small">A group needs between ' + E.MIN_AMERICANO_GROUP + ' and ' + E.MAX_AMERICANO_GROUP + ' players. With 8 players each player partners each of the other 7 once: 14 matches.</p>';
    html += UI.sectionHead('2. Place the players') +
      (hasMatches ? UI.banner('Matches exist, so the groups are locked. Create the groups again to change them.') : '<p class="muted small">Pick a group for each player. A group cannot go over its size.</p>');
    html += '<div class="grid">' + groups.map(function (g) {
      return '<div class="card"><div class="row between"><h3>' + esc(g.name) + '</h3>' + UI.pill(g.playerIds.length + ' / ' + (g.capacity || '–'), g.playerIds.length >= (g.capacity || 99) ? 'ok' : '') + '</div>' +
        (g.playerIds.length ? g.playerIds.map(function (pid) { return '<div class="small">' + (hasMatches ? UI.playerStar(s, g.id, pid) + ' ' : '') + esc(E.fullName(E.playerById(s, pid))) + '</div>'; }).join('') + (hasMatches ? UI.starLegend(t) : '') : '<p class="muted small">Empty</p>') + '</div>';
    }).join('') + '</div>';
    var ids = E.enrolledPlayerIds(s, t.id).map(function (id) { return E.playerById(s, id); }).filter(Boolean).sort(byName);
    html += '<div class="card flat mt">' + ids.map(function (p) {
      var g = E.groupOfPlayer(s, t.id, p.id);
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + UI.profileLink(p) + '</b> ' + rankPill(p) + UI.waIcon(p.phone, E.fullName(p)) + '</span><select class="input" style="width:150px" data-change="assign-player" data-tid="' + esc(t.id) + '" data-player="' + esc(p.id) + '"' + (hasMatches ? ' disabled' : '') + ' aria-label="Group for ' + esc(E.fullName(p)) + '">' +
        UI.options([['', 'Not placed']].concat(groups.map(function (x) { return [x.id, x.name]; })), g ? g.id : '') + '</select></div>';
    }).join('') + '</div>';
    html += groupSetupSection(s, t);
    html += '<p class="mt">' + (hasMatches ? 'Matches are generated.' : 'Next, open the <a href="#/coach/t/' + esc(t.id) + '?tab=matches">Matches</a> tab to generate them.') + '</p>';
    return html;
  }
  F['am-groups'] = function (form, d) {
    if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) return;
    return S.act('createAmericanoGroups', { tid: d.tid, count: Number(d.count), size: Number(d.size), auto: d.auto === 'on' }).then(function (r) {
      if (done(r) && r.result.unassigned) UI.toast(r.result.unassigned + ' player' + (r.result.unassigned === 1 ? '' : 's') + ' still need a group.');
      else if (r.ok) UI.toast('Groups created.');
    });
  };
  C['assign-player'] = function (el) {
    var p = el.value ? S.act('assignPlayerToGroup', { tid: el.dataset.tid, playerId: el.dataset.player, groupId: el.value })
      : S.act('unassignPlayer', { tid: el.dataset.tid, playerId: el.dataset.player });
    p.then(function (r) { done(r, 'Saved.'); });
  };

  /* ---------------------------------------------------------- v26w: partner assignment (Individual Enrollment) */
  function partnerAssignCard(s, t) {
    var v = E.partnerAssignmentView(s, t.id);
    if (!v.ok) return '';
    var tid = esc(t.id);
    var head = UI.sectionHead('Enrollment type', UI.pill(v.enrollmentType === 'TEAM' ? 'Team enrollment' : 'Individual enrollment', 'gold'));
    if (!v.allowed) return head + '<div class="card"><p class="muted small">' + esc(E.ENROLLMENT_HELP[v.enrollmentType]) + ' Use the list below to edit a team.</p></div>';
    var html = head + '<div class="card stack-s"><p class="muted small">' + esc(E.ENROLLMENT_HELP.INDIVIDUAL) + '</p>';
    if (v.errors.length) html += UI.banner(v.errors[0]);
    else if (v.complete) html += '<div class="banner ok">Every player has a partner. Create the groups next.</div>';
    if (v.waiting.length) {
      html += '<h3>Partner assignment</h3><div class="stack-s">' + v.waiting.map(function (x) {
        var opts = v.waiting.filter(function (y) { return y.playerId !== x.playerId; });
        return '<div class="row between wrap" style="gap:8px"><div><b>' + esc(x.name) + '</b><div class="muted small">no partner yet</div></div>' +
          '<select class="input" style="max-width:250px" data-change="assign-partner" data-tid="' + tid + '" data-player="' + esc(x.playerId) + '" aria-label="Select partner for ' + esc(x.name) + '"><option value="">Select Partner</option>' +
          opts.map(function (y) { return '<option value="' + esc(y.playerId) + '">' + esc(y.name) + '</option>'; }).join('') + '</select></div>';
      }).join('') + '</div>';
      if (v.waiting.length >= 2) html += '<button class="btn ghost" data-act="generate-teams" data-tid="' + tid + '">Generate teams for the rest automatically</button><p class="muted small">Strongest with weakest by player ranking. You can still change any team afterwards.</p>';
    }
    if (v.teams.length) html += '<h3>Teams (' + v.teams.length + ')</h3><div class="card flat">' + v.teams.map(function (tm) {
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(tm.name) + '</b></span>' + UI.pill('Team', 'ok') +
        (v.locked ? '' : '<button class="btn ghost small" data-act="unassign-partner" data-tid="' + tid + '" data-player="' + esc(tm.playerIds[0]) + '">Remove team</button>') + '</div>';
    }).join('') + '</div>';
    return html + '</div>';
  }
  C['assign-partner'] = function (el) {
    S.act('assignPartner', { tid: el.dataset.tid, playerId: el.dataset.player, partnerId: el.value }).then(function (r) { done(r, 'Team created.'); });
  };
  A['unassign-partner'] = function (el) {
    S.act('assignPartner', { tid: el.dataset.tid, playerId: el.dataset.player, partnerId: '' }).then(function (r) { done(r, 'Team removed. Both players wait for a partner.'); });
  };
  A['generate-teams'] = function (el) {
    el.disabled = true;
    S.act('generateTeams', { tid: el.dataset.tid }).then(function (r) { el.disabled = false; done(r, 'Teams generated.'); });
  };
  // ----------------------------------------------- Group Stage: pairs, groups
  /** v26x: requests waiting for the chosen player's answer. The organizer can cancel one or pair the players directly with "Make a pair" below (that overrides every request). */
  function partnerRequestsCard(s, t) {
    var list = E.pendingRequestsOf(t).filter(function (r) { return E.teamOf(s, t.id, r.from); });
    if (!t.fixedPairs || !list.length) return '';
    return UI.sectionHead('Partner requests (' + list.length + ')') + '<div class="card flat">' + list.map(function (r) {
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(E.fullName(E.playerById(s, r.from))) + '</b> chose <b>' + esc(E.fullName(E.playerById(s, r.to))) + '</b> <span class="muted small">waiting for approval; until then No Partner</span></span>' +
        '<button class="btn ghost small" data-act="cancel-request" data-tid="' + esc(t.id) + '" data-from="' + esc(r.from) + '" data-to="' + esc(r.to) + '">Cancel request</button></div>';
    }).join('') + '</div>';
  }
  A['cancel-request'] = function (el) {
    S.act('cancelPartnerRequest', { tid: el.dataset.tid, fromId: el.dataset.from, toId: el.dataset.to }).then(function (r) { done(r, 'Request cancelled.', true); });
  };
  /** v26y: organizer view of the Looking for a partner list, with Assign Partner. Pairing here overrides every open request. */
  function lookingCard(s, t) {
    if (!t.fixedPairs || E.isAmericano(t) || t.stage !== 'REGISTRATION') return '';
    var v = E.availablePartners(s, t.id, ''); if (!v.ok || !v.enabled) return '';
    var list = v.players, tid = esc(t.id), confirmed = E.teamsOf(s, t.id).filter(E.isPlayingTeam).length;
    return UI.sectionHead('Looking for a partner (' + list.length + ')', UI.pill(confirmed + ' confirmed team' + (confirmed === 1 ? '' : 's'), 'ok')) +
      (list.length ? '<div class="card flat">' + list.map(function (x) {
        var st = E.partnerStatusOf(s, t.id, x.id), open = asgOpen[t.id] === x.id;
        return '<div class="pick" style="cursor:default;flex-wrap:wrap"><span class="grow"><b>' + esc(x.name) + '</b><br><span class="muted small">No Partner · sent ' + st.pendingOut.length + ', received ' + st.incoming.length + '</span></span>' +
          '<button class="btn ghost small" data-act="assign-open" data-tid="' + tid + '" data-player="' + esc(x.id) + '" aria-expanded="' + open + '">' + (open ? 'Close' : 'Assign Partner') + '</button>' +
          (open ? '<div style="flex-basis:100%;margin-top:8px"><input class="input" id="assign-find" type="search" autocomplete="off" placeholder="Search any player by name" aria-label="Search any player of the platform" data-input="assign-find" data-tid="' + tid + '" data-player="' + esc(x.id) + '" value="' + esc(asgQ) + '">' +
            '<div id="assign-results" class="card flat" style="margin-top:6px">' + assignResultsHtml(t.id, x.id, asgQ) + '</div></div>' : '') + '</div>';
      }).join('') + '</div>' : '<div class="card"><p class="muted small">Nobody is waiting for a partner.</p></div>');
  }
  /** v26ae: the organizer can pick ANY platform player (enrolled here or not) who has no confirmed partner in THIS tournament; the backend checks it again. */
  var asgOpen = {}, asgQ = '';
  function assignResultsHtml(tid, playerId, q) {
    var r = E.assignablePartners(S.state, tid, playerId, q, S.role(), pickSource);
    if (!r.ok) return '<p class="muted small" style="padding:12px">' + esc(r.error) + '</p>';
    if (!r.players.length) return '<p class="muted small" style="padding:12px">No eligible player' + (q ? ' matches \u201c' + esc(q) + '\u201d' : '') + '.</p>';
    return r.players.map(function (y) {
      var note = y.enrolled ? (y.waiting ? 'Waiting for a partner' : 'Enrolled') : (y.onWaitlist ? 'On the waiting list: joins the tournament' : 'Not enrolled yet: joins the tournament') + (y.pending ? ' · ' + y.pending + ' pending request' + (y.pending === 1 ? '' : 's') + ' will be cancelled' : '');
      if (y.enrolled && y.pending) note += ' · ' + y.pending + ' pending request' + (y.pending === 1 ? '' : 's') + ' will be cancelled';
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(y.name) + '</b><br><span class="muted small">' + esc(E.LEVEL_LABEL[y.level] || '') + ' · ' + esc(note) + '</span></span>' +
        '<button class="btn small" data-act="assign-pick" data-tid="' + esc(tid) + '" data-player="' + esc(playerId) + '" data-partner="' + esc(y.id) + '">Assign</button></div>';
    }).join('') + (r.count > r.players.length ? '<p class="muted small" style="padding:8px 12px">Showing ' + r.players.length + ' of ' + r.count + '. Type to narrow the list.</p>' : '');
  }
  A['assign-open'] = function (el) { var tid = el.dataset.tid; asgOpen[tid] = asgOpen[tid] === el.dataset.player ? '' : el.dataset.player; asgQ = ''; UI.render(true); };
  UI.inputs['assign-find'] = function (el) { asgQ = el.value; var box = document.getElementById('assign-results'); if (box) box.innerHTML = assignResultsHtml(el.dataset.tid, el.dataset.player, el.value); };
  A['assign-pick'] = function (el) {
    el.disabled = true;
    S.act('addPair', { tid: el.dataset.tid, a: el.dataset.player, b: el.dataset.partner, strict: true }).then(function (r) {
      el.disabled = false; if (r.ok) { asgOpen[el.dataset.tid] = ''; asgQ = ''; }
      done(r, 'Team confirmed.' + (r.ok && r.result && r.result.autoEnrolled && r.result.autoEnrolled.length ? ' The new player was enrolled automatically.' : ''));
    });
  };

  A['reset-partner'] = function (el) {
    S.act('resetPartner', { tid: el.dataset.tid, playerId: el.dataset.player }).then(function (r) { done(r, 'Reset to No Partner.'); });
  };
  function pairsTab(s, t) {
    if (E.isClosed(t)) {
      var done = E.teamsOf(s, t.id).filter(E.isPlayingTeam);
      return UI.sectionHead('Pairs (' + done.length + ')') + (done.length ? '<div class="card flat">' + done.map(function (tm) { var g = E.groupOfTeam(s, t.id, tm.id); return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(E.teamName(s, tm.id)) + '</b><br><span class="muted small">' + (g ? esc(g.name) : 'No group') + '</span></span></div>'; }).join('') + '</div>' : UI.banner('No pairs.'));
    }
    var teams = E.teamsOf(s, t.id).slice().sort(function (a, b) { return a.enrolledOn < b.enrolledOn ? -1 : 1; });
    var pairs = teams.filter(E.isPlayingTeam), singles = teams.filter(function (x) { return !E.isPlayingTeam(x); });
    var free = candidates(s, t).concat(singles.map(function (x) { return E.playerById(s, x.playerIds[0]); }).filter(Boolean)).sort(byName);
    var html = partnerAssignCard(s, t) + lookingCard(s, t) + partnerRequestsCard(s, t) + UI.sectionHead('Confirmed teams (' + pairs.length + ')') + exportButton(t) +
      (pairs.length ? '<div class="card flat">' + pairs.map(function (tm) {
        var g = E.groupOfTeam(s, t.id, tm.id);
        return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(E.teamName(s, tm.id)) + '</b> ' + UI.waIconsFor(s, tm.playerIds) + '<br><span class="muted small">' + (g ? esc(g.name) : 'Not in a group') + '</span></span>' + UI.pill('Pair', 'ok') +
          '<button class="btn ghost small" data-act="reset-partner" data-tid="' + esc(t.id) + '" data-player="' + esc(tm.playerIds[0]) + '" title="Dissolves the team: both players go back to No Partner">Reset to No Partner</button></div>' + replaceMemberForm(s, t, tm);
      }).join('') + '</div>' : UI.banner('No pairs yet. Choose two players below to make the first pair.'));
    html += UI.sectionHead('Make a pair') + sourceBar();
    if (free.length >= 2) {
      html += '<form class="card row wrap" data-form="pair"><input type="hidden" name="tid" value="' + esc(t.id) + '">' +
        '<label class="field grow"><span>First player</span><select class="input" name="a">' + playerOptions(free, 'Choose a player') + '</select></label>' +
        '<label class="field grow"><span>Second player</span><select class="input" name="b">' + playerOptions(free, 'Choose a player') + '</select></label>' +
        '<button class="btn" type="submit">Save pair</button></form><p class="muted small">Only registered players can be paired. The pair is stored and used for the groups and the round-robin.</p>';
    } else html += UI.banner(free.length ? 'Only one player is free. Register or enroll another player to make a pair.' : 'Every registered player is in a pair.');
    if (singles.length) html += UI.sectionHead('Waiting for a partner') + '<div class="card flat">' + singles.map(function (tm) { return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(E.teamName(s, tm.id)) + '</b> ' + UI.waIconsFor(s, tm.playerIds) + '</span>' + UI.pill('Single', 'gold') + '</div>'; }).join('') + '</div>';
    return html;
  }
  /** v26an: replace one player of a team, also after the groups are made (fixtures, scores and standings stay). */
  function replaceMemberForm(s, t, tm) {
    var cands = E.replacementCandidates(s, t.id).map(function (id) { return E.playerById(s, id); }).filter(Boolean).sort(byName);
    if (!cands.length) return '<p class="muted small" style="margin:0 0 8px 12px">Replace a player: no free enrolled player is available (a replacement must be enrolled in this tournament and without a partner).</p>';
    return '<details style="margin:0 0 8px 12px"><summary class="muted small" style="cursor:pointer">Replace a player</summary>' +
      '<form class="row wrap" data-form="replace-member"><input type="hidden" name="tid" value="' + esc(t.id) + '"><input type="hidden" name="teamId" value="' + esc(tm.id) + '">' +
      '<label class="field grow"><span>Player to replace</span><select class="input" name="oldPlayerId">' + playerOptions(tm.playerIds.map(function (id) { return E.playerById(s, id); }).filter(Boolean), '') + '</select></label>' +
      '<label class="field grow"><span>New player</span><select class="input" name="newPlayerId">' + playerOptions(cands, 'Choose a player') + '</select></label>' +
      '<button class="btn small" type="submit">Replace</button></form></details>';
  }
  F['replace-member'] = function (form, d) {
    if (!d.newPlayerId) { UI.toast('Choose the new player.', true); return; }
    return S.act('replaceTeamMember', { tid: d.tid, teamId: d.teamId, oldPlayerId: d.oldPlayerId, newPlayerId: d.newPlayerId }).then(function (r) { done(r, 'Player replaced. Fixtures, scores and standings are unchanged.'); });
  };
  /** v26at: fix a team at a rank of the Overall Ranking (special exception); the bracket drafts follow it. */
  function rankOverrideForm(s, t) {
    var rows = E.overallRanking(s, t.id); if (!rows.length) return '';
    var fixed = rows.filter(function (r) { return r.rankOverride; });
    return '<details style="margin:0 0 10px"><summary class="muted small" style="cursor:pointer">Fix a team at a rank (special exception)</summary>' +
      '<p class="muted small">The team gets exactly this rank whatever its results; everybody else keeps the normal order. Brackets built from the Overall Ranking use it. Leave the rank empty to go back to the calculated rank.</p>' +
      (fixed.length ? '<div class="row wrap" style="gap:6px;margin-bottom:6px">' + fixed.map(function (r) { return '<span class="pill gold">' + esc(E.teamShortName(s, r.teamId)) + ' &rarr; ' + r.rank + '</span> <button class="btn small ghost" data-act="rank-override-clear" data-tid="' + esc(t.id) + '" data-id="' + esc(r.teamId) + '">Clear</button>'; }).join('') + '</div>' : '') +
      '<form class="row wrap" data-form="rank-override"><input type="hidden" name="tid" value="' + esc(t.id) + '">' +
      '<label class="field grow"><span>Team</span><select class="input" name="teamId">' + rows.map(function (r) { return '<option value="' + esc(r.teamId) + '">' + esc(E.teamShortName(s, r.teamId)) + ' (now ' + r.rank + ')</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Rank</span><input class="input num" type="number" min="1" max="' + rows.length + '" name="rank"></label>' +
      '<button class="btn small" type="submit">Apply</button></form></details>';
  }
  F['rank-override'] = function (form, d) {
    return S.act('setRankOverride', { tid: d.tid, teamId: d.teamId, rank: d.rank }).then(function (r) { done(r, 'Overall Ranking updated. The bracket drafts follow it.'); });
  };
  A['rank-override-clear'] = function (el) {
    S.act('setRankOverride', { tid: el.dataset.tid, teamId: el.dataset.id, rank: '' }).then(function (r) { done(r, 'Fixed rank removed.'); });
  };
  A['regen-overall'] = function (el) {
    S.act('regenerateOverallRanking', { tid: el.dataset.tid }).then(function (r) { done(r, 'Overall Ranking refreshed. The standings, qualification zones and draft brackets follow it.'); });
  };
  F.pair = function (form, d) {
    if (!d.a || !d.b) { UI.toast('Choose both players.', true); return; }
    return S.act('addPair', { tid: d.tid, a: d.a, b: d.b }).then(function (r) { done(r, 'Pair saved.'); });
  };
  A.split = function (el) {
    if (!window.confirm('Split this pair back into two single players? Their matches will be removed.')) return;
    S.act('splitTeam', { tid: el.dataset.tid, teamId: el.dataset.id }).then(function (r) { done(r, 'Pair split.'); });
  };

  /* ---------------------------------------------------------- v26r: court, start time and organizer of each group */
  function roundTimesText(s, g) {
    var ms = E.matchesOfGroup(s, g.id), seen = {}, out = [];
    ms.forEach(function (m, i) {
      var key = m.round > 0 ? 'R' + m.round : 'M' + (i + 1);
      if (!seen[key]) { seen[key] = 1; out.push((m.round > 0 ? 'Round ' + m.round : 'Match ' + (i + 1)) + ' ' + (m.time ? E.timeLabel(m.time) : '–')); }
    });
    return out.join(' · ');
  }
  /** The line under the form: how long a round is for the courts and window shown (the engine calculates it, so the number is the one that will be saved). */
  function planText(s, g, courtIds, from, to) {
    var r = E.previewGroupSchedule(s, { groupId: g.id, courtIds: courtIds, fromTime: from, toTime: to });
    if (!r.ok) return '';
    if (!r.matches) return from && to ? 'Round length is calculated once the matches are generated.' : '';
    if (!from || !to) return r.rounds + ' rounds · ' + r.matches + ' matches · ' + Math.max(r.courts, 1) + ' court' + (r.courts > 1 ? 's' : '') + '. Enter a From and a To time to calculate the round length.';
    return r.tooShort ? 'The window is too short: ' + r.slots + ' rounds would be under ' + E.MIN_ROUND_MIN + ' minutes each. Add courts or lengthen the window.'
      : 'About ' + r.roundMinutes + ' minutes per round · ' + r.rounds + ' rounds · ' + r.matches + ' matches · ' + Math.max(r.courts, 1) + ' court' + (r.courts > 1 ? 's' : '') + ' (' + r.slots + ' time slots in ' + Math.floor(r.windowMinutes / 60) + 'h ' + (r.windowMinutes % 60) + 'm).';
  }
  function groupSetupSection(s, t) {
    var groups = E.groupsOf(s, t.id);
    if (!groups.length) return '';
    var courts = s.courts.filter(function (c) { return c.isActive; }), ro = E.isClosed(t);
    var people = s.players.filter(function (p) { return !p.deleted && E.playerListable(p, 'organizer', 'REAL'); }).slice().sort(function (a, b) { return E.fullName(a).localeCompare(E.fullName(b)); });
    var conflicts = E.courtConflicts(s, t.id);
    var html = UI.sectionHead('Assign courts, time window and group organizer') +
      '<p class="muted small">Tick one or more courts for each group and give it a From and a To time. The round length is calculated from the window, the number of matches and the number of courts (2 courts = 2 matches at the same time), and the matches rotate across the ticked courts. You can still change the court of one match in its round. The group organizer can be any registered user: he enters and saves the scores of his group only, while it runs and for ' + E.GROUP_ORG_GRACE_MIN + ' minutes after it finished.</p>' +
      (conflicts.length ? UI.banner(conflicts.length + ' court clash' + (conflicts.length === 1 ? '' : 'es') + ': two matches share a court at the same time (' + conflicts.slice(0, 3).map(function (c) { return E.courtName(s, c.courtId) + ' at ' + E.timeLabel(c.time); }).join(', ') + (conflicts.length > 3 ? ', …' : '') + '). Change a group window or its courts.') : '');
    html += '<div class="grid">' + groups.map(function (g) {
      var rt = roundTimesText(s, g), picked = E.groupCourts(g), from = g.fromTime || g.startTime || '';
      var org = g.organizerId ? (E.groupOrganizerActive(g) ? UI.pill('Organizer: ' + E.fullName(E.playerById(s, g.organizerId)), 'gold') + (g.organizerExpiresAt ? ' ' + UI.pill('View only after ' + E.timeLabel(g.organizerExpiresAt.slice(11)), 'gold') : '') : UI.pill('Organizer: ' + E.fullName(E.playerById(s, g.organizerId)) + ' (view only)', 'bad')) : UI.pill('No group organizer');
      return '<form class="card stack-s group-setup" data-form="group-setup" autocomplete="off"><input type="hidden" name="tid" value="' + esc(t.id) + '"><input type="hidden" name="groupId" value="' + esc(g.id) + '">' +
        '<div class="row between wrap"><h3>' + esc(g.name) + '</h3><span>' + org + '</span></div>' +
        '<fieldset class="court-checks"><legend class="small muted">Courts (tick one or more)</legend>' + (courts.length ? courts.map(function (c) {
          return '<label class="check"><input type="checkbox" name="courtIds" value="' + esc(c.id) + '" data-change="group-preview"' + (picked.indexOf(c.id) >= 0 ? ' checked' : '') + (ro ? ' disabled' : '') + '> ' + esc(c.name) + '</label>';
        }).join('') : '<span class="muted small">No active courts. Add courts in the Courts tab.</span>') + '</fieldset>' +
        '<div class="form-grid">' +
        '<label class="field"><span>From time</span><input class="input" type="time" name="fromTime" value="' + esc(from) + '" data-change="group-preview"' + (ro ? ' disabled' : '') + '></label>' +
        '<label class="field"><span>To time</span><input class="input" type="time" name="toTime" value="' + esc(g.toTime || '') + '" data-change="group-preview"' + (ro ? ' disabled' : '') + '></label>' +
        '<label class="field"><span>Group organizer</span><select class="input" name="organizerId"' + (ro ? ' disabled' : '') + '>' + UI.options([['', 'No group organizer']].concat(people.map(function (p) { return [p.id, E.fullName(p)]; })), g.organizerId) + '</select></label></div>' +
        '<p class="small gp-out"><b>Round length:</b> <span data-role="gp-text">' + esc(planText(s, g, picked, from, g.toTime || '') || 'Choose courts and a From and To time.') + '</span></p>' +
        (rt ? '<p class="small"><b>Times:</b> ' + esc(rt) + '</p>' : '<p class="muted small">Round times show here once the matches are generated.</p>') +
        (ro ? '' : '<button class="btn" type="submit">Save ' + esc(g.name) + '</button>') + '</form>';
    }).join('') + '</div>';
    return html;
  }
  /** Shows the calculated round length while the organizer ticks courts or types times (nothing is saved here). */
  C['group-preview'] = function (el) {
    var form = el.closest('form'), out = form && form.querySelector('[data-role="gp-text"]'), g = E.groupById(S.state, form.elements.groupId.value);
    if (!out || !g) return;
    var ids = Array.prototype.map.call(form.querySelectorAll('[name="courtIds"]:checked'), function (x) { return x.value; });
    out.textContent = planText(S.state, g, ids, form.elements.fromTime.value, form.elements.toTime.value) || 'Choose courts and a From and To time.';
  };
  F['group-setup'] = function (form, d) {
    var ids = Array.prototype.map.call(form.querySelectorAll('[name="courtIds"]:checked'), function (x) { return x.value; });
    return S.act('setGroupSchedule', { tid: d.tid, groupId: d.groupId, courtIds: ids, fromTime: d.fromTime, toTime: d.toTime }).then(function (r) {
      if (!r.ok) return done(r);
      var g = E.groupById(S.state, d.groupId), msg = 'Saved. ' + (r.result && r.result.roundMinutes && d.toTime ? 'About ' + r.result.roundMinutes + ' minutes per round. ' : '') + (r.result && r.result.matchesChanged ? r.result.matchesChanged + ' matches were rescheduled.' : '') + (r.result && r.result.conflicts ? ' Warning: ' + r.result.conflicts + ' court clash(es).' : '');
      if ((g && g.organizerId || '') === (d.organizerId || '')) return done(r, msg);
      return S.act('setGroupOrganizer', { tid: d.tid, groupId: d.groupId, playerId: d.organizerId }).then(function (r2) { done(r2, msg + ' The group organizer was notified.'); });
    });
  };

  function gsGroupsTab(s, t) {
    if (E.isClosed(t)) return UI.sectionHead('Groups') + roGroups(s, t);
    var groups = E.groupsOf(s, t.id), pairs = E.playingTeamsOf(s, t.id).length;
    var suggested = groups.length || Math.max(1, Math.min(pairs, Math.ceil(pairs / 4)));
    var hasMatches = E.matchesOf(s, t.id).length > 0;
    var html = UI.sectionHead('1. Create the groups') +
      '<form class="card stack" data-form="gs-groups" data-confirm="' + (groups.length ? 'Creating the groups again clears the existing matches and results. Continue?' : '') + '"><input type="hidden" name="tid" value="' + esc(t.id) + '">' +
      '<label class="field"><span>How many groups</span><input class="input" style="width:120px" type="number" min="1" max="26" name="count" value="' + suggested + '"></label>' +
      '<div class="row wrap">' + (E.isOpenCategory(t) ? '' : '<button class="btn" type="submit" name="mode" value="auto">Seed the pairs automatically</button>') + '<button class="btn' + (E.isOpenCategory(t) ? '' : ' ghost') + '" type="submit" name="mode" value="manual">I will place the pairs myself</button></div>' +
      '<p class="muted small">Automatic seeding spreads the pairs across the groups in a snake order. Either way you can move any pair afterwards. ' + pairs + ' pair' + (pairs === 1 ? '' : 's') + ' ready.</p></form>';
    if (!groups.length) return html;
    html += UI.sectionHead('2. Place the pairs') + (hasMatches ? '<p class="muted small">Moving a pair after the matches exist means you must generate the matches again.</p>' : '');
    var pairList = E.playingTeamsOf(s, t.id);
    html += '<div class="grid">' + groups.map(function (g) {
      return '<div class="card"><div class="row between"><h3>' + esc(g.name) + '</h3>' + UI.pill(g.teamIds.length + ' pairs') + '</div>' +
        (g.teamIds.length ? g.teamIds.map(function (id) { return '<div class="small">' + esc(E.teamName(s, id)) + '</div>'; }).join('') : '<p class="muted small">Empty</p>') + '</div>';
    }).join('') + '</div>';
    html += '<div class="card flat mt">' + (pairList.length ? pairList.map(function (tm) {
      var g = E.groupOfTeam(s, t.id, tm.id);
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(E.teamName(s, tm.id)) + '</b></span><select class="input" style="width:150px" data-change="move-team" data-tid="' + esc(t.id) + '" data-team="' + esc(tm.id) + '" aria-label="Group for ' + esc(E.teamShortName(s, tm.id)) + '">' +
        UI.options([['', 'Not placed']].concat(groups.map(function (x) { return [x.id, x.name]; })), g ? g.id : '') + '</select></div>';
    }).join('') : '<div class="banner">Make the pairs first.</div>') + '</div>';
    html += groupSetupSection(s, t);
    return html;
  }
  F['gs-groups'] = function (form, d) {
    if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) return;
    var manual = d._submitter === 'manual';
    return S.act(manual ? 'createEmptyGroups' : 'createGroups', { tid: d.tid, count: Number(d.count) }).then(function (r) {
      done(r, manual ? 'Groups created. Place each pair.' : 'Groups drawn and players notified.');
    });
  };
  C['move-team'] = function (el) {
    var p = el.value ? S.act('moveTeamToGroup', { tid: el.dataset.tid, teamId: el.dataset.team, groupId: el.value })
      : S.act('removeTeamFromGroup', { tid: el.dataset.tid, teamId: el.dataset.team });
    p.then(function (r) { done(r, 'Saved. Generate the matches again if they already exist.'); });
  };

  // ---------------------------------------------------------- v26au: AI prompt file (schedule + draw)
  var aiDraft = {};           // 'tid|SCHEDULE' / 'tid|DRAW' -> { text, plan, preview, previewed, busy, fileName }
  var aiMode = {};            // tid -> 'SETTINGS' | 'AI'  (Draw Creation Mode)
  function aiD(tid, kind) { var k = tid + '|' + kind; return aiDraft[k] || (aiDraft[k] = { text: '', plan: null, preview: null, previewed: false, busy: false, fileName: '' }); }
  function aiList(title, items, cls) {
    return items && items.length ? '<div class="stack-s"><b class="small">' + esc(title) + '</b><ul class="small' + (cls ? ' ' + cls : '') + '">' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '';
  }
  function aiPreviewHtml(s, t, kind, d) {
    var p = d.preview, h = '';
    if (!p) return '';
    var info = p.info || {};
    h += '<div class="stack-s">' + (info.summary ? '<p class="small"><b>AI understood:</b> ' + esc(info.summary) + '</p>' : '') + aiList('Rules found', info.rules) +
      (p.mapped && p.mapped.length ? aiList('Names matched to enrolled teams', p.mapped.map(function (m) { return m.from + ' → ' + m.to; })) : '') + '</div>';
    h += aiList('Problems: fix the instructions and analyze again', p.errors, 'error-text') + aiList('Check these', p.warnings);
    if (!d.previewed) return h;
    var money = p.matches || [];
    if (kind === 'SCHEDULE') {
      h += '<div class="table-wrap"><table class="table"><thead><tr><th>Time</th><th>Court</th><th>Group</th><th>Match</th></tr></thead><tbody>' +
        money.map(function (m) { return '<tr><td>' + esc((m.date !== t.date ? m.date + ' ' : '') + m.time) + '</td><td>' + esc(m.court) + '</td><td>' + esc(m.groupName) + '</td><td>' + esc(m.home) + ' <span class="muted">vs</span> ' + esc(m.away) + '</td></tr>'; }).join('') +
        '</tbody></table></div><p class="muted small">' + money.length + ' matches. Nothing is saved until you press Generate Schedule.</p>';
    } else {
      ['MAIN', 'PLATE'].forEach(function (k) {
        var rows = money.filter(function (m) { return m.draw === k; });
        if (!rows.length) return;
        h += '<h4>' + esc(E.DRAW_LABEL[k]) + '</h4><div class="table-wrap"><table class="table"><thead><tr><th>Round</th><th>Match</th><th>Time</th><th>Court</th></tr></thead><tbody>' +
          rows.map(function (m) {
            function side(n, r, g) { return n ? esc(n) + (r ? ' <span class="muted small">#' + r + (g ? ' · ' + esc(g) : '') + '</span>' : '') : '<span class="muted">Winner of the previous round</span>'; }
            return '<tr><td>' + esc(m.stageLabel) + (m.stage === 'FINAL' ? '' : ' ' + m.no) + '</td><td>' + (m.bye ? 'Bye · ' + side(m.home || m.away, m.homeRank || m.awayRank, m.homeGroup || m.awayGroup) : side(m.home, m.homeRank, m.homeGroup) + ' <span class="muted">vs</span> ' + side(m.away, m.awayRank, m.awayGroup)) + '</td><td>' + esc(m.time) + '</td><td>' + esc(m.court) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      });
      h += '<p class="muted small">Draft bracket from the AI plan. Nothing is saved until you press Generate Draw; after that you still confirm it with Confirm Bracket.</p>';
    }
    return h;
  }
  function aiPanel(s, t, kind) {
    var d = aiD(t.id, kind), sched = kind === 'SCHEDULE', ready = d.plan && d.preview;
    var html = '<div class="card stack ai-panel"><h3>' + (sched ? 'Generate Matches Using AI Prompt File' : 'AI Prompt File draw') + '</h3>' +
      '<p class="muted small">' + (sched
        ? 'Describe how the matches, order, courts and times should work (for example: “Group A starts first. Minimum 20 minutes rest between matches. Court 1 for the top seeds.”). The AI only uses your enrolled teams and courts. You see a preview first and nothing is saved until you approve it.'
        : 'Describe the bracket and the schedule (for example: “Top 4 teams in separate quarters. Group winners get byes. Semi finals on Court 1 and Court 2 together. Final at 20:00 on Court 1.”). The AI uses the final ranking and only your enrolled teams. You see a preview first and nothing is saved until you approve it.') + '</p>' +
      '<label class="field"><span>Upload MD File</span><input class="input" type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" data-change="ai-file" data-tid="' + esc(t.id) + '" data-kind="' + kind + '" aria-label="Upload a Markdown prompt file"></label>' +
      (d.fileName ? '<p class="muted small">Loaded: ' + esc(d.fileName) + '</p>' : '') +
      '<label class="field"><span>Prompt text</span><textarea class="input" rows="10" maxlength="' + E.AI_MAX_PROMPT + '" id="ai-text-' + kind + '" data-input="ai-text" data-tid="' + esc(t.id) + '" data-kind="' + kind + '" placeholder="Paste or type your instructions here">' + esc(d.text) + '</textarea></label>' +
      '<div class="row wrap gap-s">' +
      '<button class="btn gold" data-act="ai-analyze" data-tid="' + esc(t.id) + '" data-kind="' + kind + '"' + (d.busy ? ' disabled' : '') + '>' + (d.busy ? 'Analyzing…' : sched ? 'Analyze with AI' : 'Analyze Draw Logic') + '</button>' +
      '<button class="btn ghost" data-act="ai-preview" data-tid="' + esc(t.id) + '" data-kind="' + kind + '"' + (ready ? '' : ' disabled') + '>' + (sched ? 'Preview Generated Schedule' : 'Preview Bracket') + '</button>' +
      '<button class="btn" data-act="ai-apply" data-tid="' + esc(t.id) + '" data-kind="' + kind + '"' + (ready && d.previewed && d.preview.ok ? '' : ' disabled') + '>' + (sched ? 'Generate Schedule' : 'Generate Draw') + '</button></div>' +
      aiPreviewHtml(s, t, kind, d) + '</div>';
    return html;
  }
  function aiDrawSection(s, t) {
    var mode = aiMode[t.id] || 'SETTINGS';
    var html = '<div class="card stack-s"><h3>Draw Creation Mode</h3><div class="row wrap gap-s">' +
      '<button class="btn ' + (mode === 'SETTINGS' ? 'gold' : 'ghost') + '" data-act="ai-mode" data-tid="' + esc(t.id) + '" data-mode="SETTINGS">Follow Tournament Settings</button>' +
      '<button class="btn ' + (mode === 'AI' ? 'gold' : 'ghost') + '" data-act="ai-mode" data-tid="' + esc(t.id) + '" data-mode="AI">Follow AI Prompt File</button></div>' +
      '<p class="muted small">' + (mode === 'AI' ? 'The AI builds the Main and Plate brackets and their schedule from your instructions instead of the tournament settings.' : 'The brackets follow the tournament settings and ranking rules.') + '</p></div>';
    return html + (mode === 'AI' ? aiPanel(s, t, 'DRAW') : '');
  }
  A['ai-mode'] = function (el) { aiMode[el.dataset.tid] = el.dataset.mode === 'AI' ? 'AI' : 'SETTINGS'; UI.render(true); };
  UI.inputs['ai-text'] = function (el) { aiD(el.dataset.tid, el.dataset.kind).text = el.value; };
  C['ai-file'] = function (el) {
    var f = el.files && el.files[0], d = aiD(el.dataset.tid, el.dataset.kind);
    if (!f) return;
    if (f.size > E.AI_MAX_PROMPT * 4) { UI.toast('That file is too large for a prompt file.', true); el.value = ''; return; }
    var rd = new FileReader();
    rd.onload = function () {
      var txt = String(rd.result || '');
      if (txt.length > E.AI_MAX_PROMPT) { UI.toast('The file is longer than ' + E.AI_MAX_PROMPT + ' characters. Shorten it.', true); return; }
      d.text = txt; d.fileName = f.name; d.plan = null; d.preview = null; d.previewed = false; UI.render(true);
    };
    rd.onerror = function () { UI.toast('The file could not be read.', true); };
    rd.readAsText(f);
  };
  function aiRecheck(t, kind, d) {
    d.preview = kind === 'DRAW' ? E.aiDrawCheck(S.state, t.id, d.plan) : E.aiScheduleCheck(S.state, t.id, d.plan);
    d.preview.info = d.preview.info || {};
  }
  A['ai-analyze'] = function (el) {
    var tid = el.dataset.tid, kind = el.dataset.kind, d = aiD(tid, kind), ta = document.getElementById('ai-text-' + kind);
    if (ta) d.text = ta.value;
    if (!String(d.text || '').trim()) { UI.toast('Upload a .md file or type the instructions first.', true); return; }
    d.busy = true; d.plan = null; d.preview = null; d.previewed = false; UI.render(true);
    S.aiPlan(tid, kind, d.text).then(function (r) {
      d.busy = false;
      if (!r.ok) { UI.toast(r.error || 'The AI could not analyze this.', true); UI.render(true); return; }
      d.plan = r.plan; d.preview = r.preview; d.previewed = false;
      UI.toast('Analysis ready. Check what the AI understood, then preview it.');
      UI.render(true);
    });
  };
  A['ai-preview'] = function (el) {
    var t = E.tournamentById(S.state, el.dataset.tid), d = aiD(el.dataset.tid, el.dataset.kind);
    if (!t || !d.plan) return;
    aiRecheck(t, el.dataset.kind, d); d.previewed = true; UI.render(true);
  };
  A['ai-apply'] = function (el) {
    var tid = el.dataset.tid, kind = el.dataset.kind, d = aiD(tid, kind), sched = kind === 'SCHEDULE';
    if (!d.plan || !d.preview || !d.preview.ok) return;
    if (!window.confirm(sched ? 'Save this schedule? It replaces the current group matches and publishes the schedule to the players.' : 'Save this bracket and schedule as a draft? It replaces the current draft brackets.')) return;
    el.disabled = true;
    S.act(sched ? 'applyAiSchedule' : 'applyAiDraw', { tid: tid, plan: d.plan }).then(function (r) {
      el.disabled = false;
      if (r.ok) { delete aiDraft[tid + '|' + kind]; }
      done(r, sched ? 'AI schedule saved and published.' : 'AI bracket saved as a draft. Check it, then Confirm Bracket.');
    });
  };

  // ---------------------------------------------------- matches, live scores
  function matchesTab(s, t) {
    var am = E.isAmericano(t);
    var groups = E.groupsOf(s, t.id), ms = E.matchesOf(s, t.id).filter(function (m) { return m.stage === 'GROUP'; });
    var expected = am ? groups.reduce(function (n, g) { return n + amPerGroup(g.playerIds.length); }, 0) : 0;
    var ro = E.isClosed(t);
    var html = UI.sectionHead(am ? 'Americano matches' : 'Group matches') + (ro ? '' : '<div class="card stack-s"><button class="btn" data-act="gen-matches" data-id="' + esc(t.id) + '" data-has="' + (ms.length ? '1' : '') + '"' + (groups.length ? '' : ' disabled') + '>' + (ms.length ? 'Generate the matches again' : am ? 'Generate Americano matches' : 'Generate round-robin matches') + '</button>' +
      '<p class="muted small">' + (am
        ? 'Every player partners every other player in the group once. The order of the matches is random.' + (expected ? ' Expect ' + expected + ' matches.' : '')
        : 'Every pair plays every other pair in its group once. Set the court, date and time of each match below.') + '</p></div>' + (!am && groups.length && !ms.some(function (m) { return E.isPlayed(m) || E.isLive(m); }) ? aiPanel(s, t, 'SCHEDULE') : ''));
    if (!groups.length) return html + UI.banner(am ? 'Create the groups first.' : 'Create the groups first.');
    if (!ms.length) return html + UI.banner('No matches yet.');
    if (!ro) html += '<p class="muted small live-note"><i class="blink"></i> Scores you save appear on the players’ screens within seconds.</p>';
    if (am) return html + roundsHtml(s, t, ro);
    // v26aj: one group at a time, chosen with the buttons at the top; the matches run in start-time order
    var q = UI.route.query, cur = groups.filter(function (g) { return g.id === q.group; })[0] || groups[0];
    var tabs = amTabs(groups.map(function (g) {
      var l = E.matchesOfGroup(s, g.id), done = l.filter(E.isPlayed).length;
      return { value: g.id, label: g.name, sub: l.length ? done + '/' + l.length : 'no matches', cls: l.length && done === l.length ? 'done' : '', href: amHref({ group: g.id }) };
    }), cur.id, 'Groups', ' am-groupbar');
    var list = E.matchesOfGroup(s, cur.id);
    return html + tabs + UI.sectionHead(cur.name) + '<div class="card flat">' + (list.length ? list.map(function (m) { return UI.matchRow(s, m, { editable: !ro }); }).join('') : '<div class="banner">No matches in this group.</div>') + '</div>';
  }
  /* ---------------------------------------------------------- v26o: Americano rounds, one Save per round */
  /** Same structure as a league day: group buttons at the top, the round buttons of the chosen group, then only the matches of the chosen round and its ONE Save button. */
  function amHref(patch) {
    var cur = Object.assign({}, UI.route.query), k;
    for (k in patch) { if (patch[k] === '' || patch[k] == null) delete cur[k]; else cur[k] = patch[k]; }
    return '#/' + UI.route.parts.join('/') + '?' + Object.keys(cur).map(function (x) { return encodeURIComponent(x) + '=' + encodeURIComponent(cur[x]); }).join('&');
  }
  function amTabs(items, current, label, extra) {
    return '<nav class="lg-tabs' + (extra || '') + '" role="tablist" aria-label="' + esc(label) + '">' + items.map(function (it) {
      var on = String(it.value) === String(current);
      return '<a role="tab" class="lg-tab' + (on ? ' on' : '') + (it.cls ? ' ' + it.cls : '') + '" aria-selected="' + on + '" href="' + esc(it.href) + '">' + esc(it.label) + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</a>';
    }).join('') + '</nav>';
  }
  function roundsHtml(s, t, ro, onlyGroupIds) {
    var all = E.americanoRounds(s, t.id), groups = E.groupsOf(s, t.id).filter(function (g) { return !onlyGroupIds || onlyGroupIds.indexOf(g.id) >= 0; });
    if (!groups.length) return UI.banner('No group to show.');
    var stateOf = function (g) { var rs = all.filter(function (r) { return r.groupId === g.id; }); return { rs: rs, saved: rs.filter(function (r) { return r.saved; }).length }; };
    var q = UI.route.query, cur = groups.filter(function (g) { return g.id === q.group; })[0] ||
      groups.filter(function (g) { var x = stateOf(g); return x.rs.length && x.saved < x.rs.length; })[0] || groups[0];
    var html = amTabs(groups.map(function (g) {
      var x = stateOf(g);
      return { value: g.id, label: g.name, sub: x.rs.length ? x.saved + '/' + x.rs.length + ' rounds' : 'no matches', cls: x.rs.length && x.saved === x.rs.length ? 'done' : x.saved ? 'live' : '', href: amHref({ group: g.id, round: '' }) };
    }), cur.id, 'Groups', ' am-groupbar');
    var st = stateOf(cur), rs = st.rs;
    if (!rs.length) return html + UI.sectionHead(cur.name) + '<div class="card flat"><div class="banner">No matches in this group.</div></div>';
    var sel = rs.filter(function (r) { return String(r.round) === String(q.round); })[0] || rs.filter(function (r) { return !r.saved; })[0] || rs[rs.length - 1];
    var last = rs.filter(function (r) { return r.saved; }).pop();
    html += UI.sectionHead(cur.name, UI.pill(st.saved + ' of ' + rs.length + ' rounds saved', st.saved === rs.length ? 'ok' : '')) +
      amTabs(rs.map(function (r) {
        return { value: r.round, label: 'Round ' + r.round, sub: r.saved ? 'Saved' : r.open ? 'Open' : 'Waiting', cls: r.saved ? 'done' : r.open ? 'live' : '', href: amHref({ group: cur.id, round: r.round }) };
      }), sel.round, 'Rounds of ' + cur.name, ' lg-roundbar');
    return html + '<p class="muted small">Enter every score of the round, then press Save Round. A saved round is locked and the next one opens.</p>' + roundCard(s, t, sel, ro, !!last && last.round === sel.round);
  }
  UI.amRoundsHtml = roundsHtml;      // v26r: the group organizer enters his group's rounds on the player tournament page
  /** A finished match shown in the same layout as the entry form (read only). */
  function roStack(s, m, i) {
    var sc = function (v) { return '<span class="ss-score">' + (v == null ? '\u2013' : esc(v)) + '</span>'; };
    return '<div class="round-match done" data-mid="' + esc(m.id) + '"><div class="meta"><b>Match ' + (i + 1) + '</b>' + (m.time ? '<span>' + esc(m.time) + '</span>' : '') + '<span>' + esc(E.courtName(s, m.courtId)) + '</span></div>' +
      UI.scoreStack(E.sideName(s, m, 'home'), sc(m.homeScore), sc(m.awayScore), E.sideName(s, m, 'away')) + '</div>';
  }
  function roundCard(s, t, r, ro, canUnlock) {
    var ms = r.matchIds.map(function (id) { return E.matchById(s, id); });
    var head = '<div class="row between wrap"><h3 class="round-name">Round ' + r.round + '</h3>' + (r.saved ? UI.pill('Saved \u00b7 locked', 'ok') : r.open ? UI.pill('Open', 'gold') : UI.pill('Waiting')) + '</div>';
    if (r.waiting) {
      return '<div class="card round-card waiting">' + head + '<p class="muted small">This round opens when Round ' + (r.round - 1) + ' is saved. Its matches are shown so players can prepare.</p>' + ms.map(function (m, i) { return roStack(s, m, i); }).join('') + '</div>';
    }
    if (r.saved || ro) {
      return '<div class="card round-card saved">' + head + ms.map(function (m, i) { return roStack(s, m, i); }).join('') +
        (!ro && canUnlock ? '<div class="round-save"><button class="btn small ghost" data-act="am-unlock" data-tid="' + esc(t.id) + '" data-group="' + esc(r.groupId) + '" data-round="' + r.round + '">Unlock to correct a score</button></div>' : '') + '</div>';
    }
    var prefilled = ms.every(function (m) { return m.homeScore != null && m.awayScore != null && m.homeScore + m.awayScore === t.scoringTarget; });
    return '<form class="card round-card open" data-form="am-round" data-tid="' + esc(t.id) + '" data-group="' + esc(r.groupId) + '" data-round="' + r.round + '" data-target="' + t.scoringTarget + '" autocomplete="off">' + head +
      '<p class="muted small">' + esc(E.scoringLabel(t)) + '. The two scores of a match add up to exactly ' + t.scoringTarget + ' (type one, the other fills in).</p>' +
      ms.map(function (m, i) {
        var id = esc(m.id);
        return '<div class="round-match" data-mid="' + id + '"><div class="meta"><b>Match ' + (i + 1) + '</b>' + (m.time ? '<span>' + esc(m.time) + '</span>' : '') + '<select class="input" name="c_' + id + '" aria-label="Court of match ' + (i + 1) + '">' + UI.courtOptions(s, m.courtId, 'Court to be set') + '</select></div>' +
          UI.scoreStack(E.sideName(s, m, 'home'),
            '<input class="input num" type="number" min="0" max="' + t.scoringTarget + '" step="1" inputmode="numeric" name="h_' + id + '" value="' + (m.homeScore == null ? '' : m.homeScore) + '" data-input="am-score" data-side="h" aria-label="' + esc(E.sideName(s, m, 'home')) + ' score">',
            '<input class="input num" type="number" min="0" max="' + t.scoringTarget + '" step="1" inputmode="numeric" name="a_' + id + '" value="' + (m.awayScore == null ? '' : m.awayScore) + '" data-input="am-score" data-side="a" aria-label="' + esc(E.sideName(s, m, 'away')) + ' score">',
            E.sideName(s, m, 'away')) + '<span class="sum-note"></span></div>';
      }).join('') +
      '<div class="round-save"><button class="btn gold" type="submit"' + (prefilled ? '' : ' disabled') + ' data-role="am-save">Save Round ' + r.round + '</button><span class="muted small" data-role="am-count">' + (prefilled ? ms.length + ' of ' + ms.length + ' scores entered \u00b7 ready to save' : '0 of ' + ms.length + ' scores entered') + '</span></div></form>';
  }
  /** Live check while typing: fill the other side, show the running total, and enable Save only when every match has a valid score. */
  function amRoundCheck(form) {
    var target = Number(form.dataset.target), ok = true, entered = 0, rows = form.querySelectorAll('.round-match');
    Array.prototype.forEach.call(rows, function (row) {
      var h = row.querySelector('[data-side="h"]'), a = row.querySelector('[data-side="a"]'), note = row.querySelector('.sum-note');
      var hv = h.value === '' ? null : Number(h.value), av = a.value === '' ? null : Number(a.value);
      var valid = hv !== null && av !== null && Number.isInteger(hv) && Number.isInteger(av) && hv >= 0 && av >= 0 && hv + av === target;
      if (hv !== null && av !== null) entered++;
      if (!valid) ok = false;
      row.classList.toggle('bad', hv !== null && av !== null && !valid);
      note.textContent = hv !== null && av !== null && !valid ? 'adds up to ' + (hv + av) + ', needs ' + target : '';
    });
    var btn = form.querySelector('[data-role="am-save"]'), cnt = form.querySelector('[data-role="am-count"]');
    if (btn) btn.disabled = !ok || !rows.length;
    if (cnt) cnt.textContent = entered + ' of ' + rows.length + ' scores entered' + (ok ? ' \u00b7 ready to save' : '');
  }
  UI.inputs['am-score'] = function (el) {
    var form = el.closest('form'), target = Number(form.dataset.target), row = el.closest('.round-match');
    var other = row.querySelector('[data-side="' + (el.dataset.side === 'h' ? 'a' : 'h') + '"]');
    el.dataset.auto = '';
    var v = el.value === '' ? null : Number(el.value);
    if (v !== null && Number.isInteger(v) && v >= 0 && v <= target && (other.value === '' || other.dataset.auto === '1')) { other.value = String(target - v); other.dataset.auto = '1'; }
    else if (v === null && other.dataset.auto === '1') { other.value = ''; other.dataset.auto = ''; }
    amRoundCheck(form);
  };
  F['am-round'] = function (form, d) {
    var rd = E.americanoRoundOf(S.state, form.dataset.tid, form.dataset.group, form.dataset.round);
    if (!rd) { UI.toast('Round not found.', true); return; }
    var scores = [], courts = [];
    rd.matchIds.forEach(function (id) {
      scores.push({ matchId: id, home: d['h_' + id], away: d['a_' + id] });
      var m = E.matchById(S.state, id);
      if (d['c_' + id] !== undefined && d['c_' + id] !== (m.courtId || '')) courts.push({ matchId: id, court: d['c_' + id] });
    });
    var chain = courts.reduce(function (p, c) { return p.then(function (r) { return r && r.ok === false ? r : S.act('saveMatch', { matchId: c.matchId, court: c.court, mode: 'details' }); }); }, Promise.resolve(null));
    return chain.then(function (r) {
      if (r && r.ok === false) return done(r);
      return S.act('saveAmericanoRound', { tid: form.dataset.tid, groupId: form.dataset.group, round: Number(form.dataset.round), scores: scores }).then(function (x) {
        if (x.ok && x.result && x.result.nextRound) { var nx = amHref({ group: form.dataset.group, round: x.result.nextRound }); setTimeout(function () { UI.go(nx); }, 0); }
        done(x, x.ok && x.result && x.result.nextRound ? 'Round ' + form.dataset.round + ' saved. Round ' + x.result.nextRound + ' is open.' : 'Round ' + form.dataset.round + ' saved.' + (x.ok && x.result && x.result.stageComplete ? ' The group stage is complete: make the teams in the Draws tab.' : ''));
      });
    });
  };
  A['am-unlock'] = function (el) {
    if (!window.confirm('Unlock Round ' + el.dataset.round + ' to correct a score? Its results leave the table until you save it again.')) return;
    el.disabled = true;
    S.act('unlockAmericanoRound', { tid: el.dataset.tid, groupId: el.dataset.group, round: Number(el.dataset.round) }).then(function (r) { el.disabled = false; done(r, 'Round unlocked. Correct the score and save the round again.'); });
  };
  A['gen-matches'] = function (el) {
    if (el.dataset.has && !window.confirm('Generating again clears every group match and result. Continue?')) return;
    el.disabled = true;
    S.act('generateMatches', { tid: el.dataset.id }).then(function (r) {
      el.disabled = false;
      done(r, (r.result && r.result.count ? r.result.count + ' matches generated and published.' : 'Matches generated.'));
    });
  };
  function setsOf(d) {      // v26ap: set inputs s1h/s1a, s2h/s2a ... of a knockout match played in sets
    var out = [];
    for (var i = 1; i <= 5 && d['s' + i + 'h'] !== undefined; i++) { if (d['s' + i + 'h'] === '' && d['s' + i + 'a'] === '') continue; out.push([d['s' + i + 'h'], d['s' + i + 'a']]); }
    return out.length || d.s1h !== undefined ? out : undefined;
  }
  F.match = function (form, d) {
    return S.act('saveMatch', { matchId: d.matchId, court: d.court, date: d.date, time: d.time, home: d.home, away: d.away, sets: setsOf(d), tb: d.tbh !== undefined ? [d.tbh, d.tba] : undefined, mode: d._submitter || 'details' }).then(function (r) {
      var msg = d._submitter === 'finish' ? 'Match finished.' : d._submitter === 'live' ? 'Live score sent to players.' : 'Match saved.';
      done(r, msg);
    });
  };
  A.bump = function (el) {
    var m = E.matchById(S.state, el.dataset.id);
    if (!m) return;
    var h = Number(m.homeScore || 0), a = Number(m.awayScore || 0);
    if (el.dataset.side === 'home') h++; else a++;
    el.disabled = true;
    S.act('updateScore', { matchId: m.id, home: h, away: a }).then(function (r) { el.disabled = false; done(r, null); });
  };

  function rankingTab(s, t) {
    var groups = E.groupsOf(s, t.id);
    if (!groups.length) return UI.banner('Create the groups first.');
    var complete = !E.isAmericano(t) && E.isGroupStageComplete(s, t.id);
    return groups.map(function (g) { return UI.sectionHead(g.name) + '<div class="card flat">' + UI.groupTable(s, g, null, null, complete) + '</div>'; }).join('');
  }

  // ------------------------------------------------------------ draws
  /** Select options for manual placement. */
  function entryName(s, plan, id) { return plan.individual ? E.fullName(E.playerById(s, id)) : E.teamShortName(s, id); }
  function slotRows(s, plan, kind, count) {
    var zone = plan.zones[kind], size = E.bracketSlots(count), byes = size - count, html = '', i;
    var opts = function (cur) { return UI.options([['', 'Choose…']].concat(zone.map(function (id) { return [id, entryName(s, plan, id)]; })), cur || ''); };
    if (plan.individual) {
      for (i = 0; i < count; i++) {
        html += '<div class="row wrap"><span class="slot-label">' + (i < byes ? 'Pair ' + (i + 1) + ' · bye' : 'Pair ' + (i + 1)) + '</span>' +
          '<select class="input grow" name="p' + i + 'a" aria-label="Pair ' + (i + 1) + ', player 1">' + opts(plan.pairs[kind][i] && plan.pairs[kind][i][0]) + '</select>' +
          '<select class="input grow" name="p' + i + 'b" aria-label="Pair ' + (i + 1) + ', player 2">' + opts(plan.pairs[kind][i] && plan.pairs[kind][i][1]) + '</select></div>';
      }
    } else {
      for (i = 0; i < count; i++) {
        html += '<label class="field"><span>' + (i < byes ? 'Seed ' + (i + 1) + ' · bye (goes straight through)' : 'Match ' + (Math.floor((i - byes) / 2) + 1) + ', ' + ((i - byes) % 2 ? 'away' : 'home')) + '</span>' +
          '<select class="input" name="s' + i + '">' + opts(zone[i]) + '</select></label>';
      }
    }
    return html;
  }
  function drawCard(s, t, plan, kind) {
    var tid = t.id, zone = plan.zones[kind], exists = E.hasDraw(s, tid, kind);
    var count = plan.individual ? Math.min(Math.floor(zone.length / 2), E.maxBracketFor(t)) : Math.min(zone.length, E.maxBracketFor(t));
    var played = E.drawMatches(s, tid, kind).some(function (m) { return (E.isPlayed(m) && !E.isBye(m)) || E.isLive(m); });
    var what = plan.individual ? 'pairs' : 'teams';
    var champ = E.drawChampionId(s, tid, kind);
    var html = '<div class="card stack draw-block"><div class="row between wrap"><h3>' + esc(E.DRAW_LABEL[kind]) + '</h3>' +
      (champ ? UI.pill('Champion: ' + E.teamShortName(s, champ), 'gold') : exists ? UI.pill('In progress') : UI.pill(count + ' ' + what)) + '</div>' +
      '<p class="muted small">' + (plan.individual ? esc(kind === 'MAIN' ? 'Main: ' + E.DRAW_METHOD_HELP[plan.method].split('. ')[0] + '.' : 'Plate: the remaining players, best first.') : (kind === 'MAIN' ? 'Top 50% of every group, by group table.' : 'Lower 50% of every group, by group table.')) + (plan.individual ? ' Players are paired (strongest with weakest) and each pair is one bracket entry.' : '') + '</p>';
    html += '<ol class="zone">' + zone.map(function (id) {
      var r = plan.entries.filter(function (x) { return (plan.individual ? x.playerId : x.teamId) === id; })[0] || {};
      var pids = plan.individual ? [id] : ((E.teamById(s, id) || {}).playerIds || []);
      var rk = r.ranking ? '<span class="rank-pill" title="' + (plan.individual ? 'Player ranking' : 'Pair ranking = sum of both players') + '">Rank ' + esc(r.ranking) + '</span> ' : '<span class="rank-pill">Unranked</span> ';
      return '<li><b>' + esc(entryName(s, plan, id)) + '</b> ' + rk + '<span class="muted small">' + esc(r.group || '') + ' #' + esc(r.groupPlace || '') + (plan.individual && r.overallRank ? ' · overall #' + esc(r.overallRank) : '') + '</span>' + UI.waIconsFor(s, pids) + '</li>';
    }).join('') + '</ol>';
    if (count < 2) return html + UI.banner('At least two ' + what + ' are needed for the ' + E.DRAW_LABEL[kind] + '.') + '</div>';
    if ((plan.individual ? Math.floor(zone.length / 2) : zone.length) > E.maxBracketFor(t)) html += '<p class="banner">A bracket holds up to ' + E.maxBracketFor(t) + ' ' + what + '. The ' + E.maxBracketFor(t) + ' best are drawn.</p>';
    if (zone.length % 2 && plan.individual) html += '<p class="muted small">One player is left over and sits out.</p>';
    if (played) return html + UI.banner('Matches are in progress, so this draw cannot be redrawn.') + '</div>';
    html += '<form class="stack" data-form="draw" data-kind="' + kind + '" data-count="' + count + '" data-exists="' + (exists ? '1' : '') + '"><input type="hidden" name="tid" value="' + esc(tid) + '">' +
      '<button class="btn" type="submit" name="mode" value="auto">' + (exists ? 'Redraw ' : 'Create ') + esc(E.DRAW_LABEL[kind]) + ' automatically</button>' +
      '<details><summary class="muted" style="cursor:pointer">Set the ' + (plan.individual ? 'pairing' : 'bracket') + ' by hand instead</summary><div class="stack" style="margin-top:12px">' + slotRows(s, plan, kind, count) +
      '<button class="btn ghost" type="submit" name="mode" value="manual">Create with my placement</button></div></details></form></div>';
    return html;
  }

  /* ---------------------------------------------------------- v26g: draw method, re-pairing and bracket reassignment */
  var methodPick = {};     // tournamentId -> the Americano draw method chosen on the Draws tab
  function methodOf(t) { return methodPick[t.id] || E.drawMethodOf(t); }
  function methodSelect(s, t, plan, locked) {
    var m = methodOf(t);
    return '<div class="card stack-s method-card"><label class="field"><span>Draw method</span><select class="input" data-change="draw-method" data-id="' + esc(t.id) + '"' + (locked ? ' disabled' : '') + ' aria-label="Draw method">' +
      E.drawMethodsFor(t).map(function (k) { return '<option value="' + k + '"' + (k === m ? ' selected' : '') + '>' + esc(E.DRAW_METHOD_LABEL[k]) + '</option>'; }).join('') + '</select></label>' +
      '<p class="muted small">' + esc(E.DRAW_METHOD_HELP[m]) + '</p>' +
      (locked ? '<p class="muted small">The method is locked because a bracket exists. Use Regenerate bracket to redraw it.</p>' : '<p class="muted small">Changing the method throws away teams that were made but not confirmed.</p>') + '</div>';
  }
  UI.changes['draw-method'] = function (el) {
    var tid = el.dataset.id, t = E.tournamentById(S.state, tid);
    if (t && E.hasDraw(S.state, tid, 'MAIN') || t && E.hasDraw(S.state, tid, 'PLATE')) { methodPick[tid] = el.value; UI.render(true); return; }      // draws exist: only a preview, applied when both are redrawn
    delete methodPick[tid];
    S.act('setDrawMethod', { tid: tid, method: el.value }).then(function (r) { done(r, E.DRAW_METHOD_LABEL[el.value] + ' is selected.'); });
  };

  function drawRow(s, tid, kind) { return (s.draws || []).filter(function (d) { return d.tournamentId === tid && d.kind === kind; })[0] || null; }
  function drawTeamsOf(s, tid, kind) {
    var d = drawRow(s, tid, kind);
    return d ? (s.drawTeams || []).filter(function (x) { return x.drawId === d.id; }).sort(function (a, b) { return a.seed - b.seed; }) : [];
  }
  /** Americano: edit the pairs of a published draw. One select per player; the engine checks the rest. */
  function repairCard(s, t, kind) {
    var dts = drawTeamsOf(s, t.id, kind);
    if (!dts.length) return '';
    var all = []; dts.forEach(function (x) { all = all.concat(x.playerIds); });
    var opts = function (cur) { return all.map(function (id) { return '<option value="' + esc(id) + '"' + (id === cur ? ' selected' : '') + '>' + esc(E.fullName(E.playerById(s, id))) + '</option>'; }).join(''); };
    return '<details class="card stack-s repair"><summary><b>Re-pair teams · ' + esc(E.DRAW_LABEL[kind]) + '</b></summary>' +
      '<p class="muted small">Change who plays with whom. Every player must stay in exactly one pair. Pairs that already played cannot change.</p>' +
      '<form class="stack-s" data-form="repair" data-kind="' + kind + '" data-count="' + dts.length + '"><input type="hidden" name="tid" value="' + esc(t.id) + '">' +
      dts.map(function (x, i) { return '<div class="pair-edit"><span class="pair-no">Team ' + (i + 1) + '</span><select class="input" name="a' + i + '" aria-label="Team ' + (i + 1) + ', first player">' + opts(x.playerIds[0]) + '</select><select class="input" name="b' + i + '" aria-label="Team ' + (i + 1) + ', second player">' + opts(x.playerIds[1]) + '</select></div>'; }).join('') +
      '<button class="btn" type="submit">Save pairs</button></form></details>';
  }
  F.repair = function (form, d) {
    var kind = form.dataset.kind, n = Number(form.dataset.count), pairs = [], i;
    for (i = 0; i < n; i++) pairs.push([d['a' + i], d['b' + i]]);
    return S.act('repairDraw', { tid: d.tid, kind: kind, pairs: pairs }).then(function (r) { done(r, r.ok && r.changed === 0 ? 'No pair was changed.' : 'Teams updated. The bracket shows the new pairs.'); });
  };
  /** The first round of a draw: the earliest knockout stage that has matches. */
  function firstRound(s, tid, kind) {
    var st = E.KO_STAGES, i, ms;
    for (i = 0; i < st.length; i++) { ms = E.matchesOfStage(s, tid, st[i], kind); if (ms.length) return ms; }
    return [];
  }
  var STAGE_SHORT = { ROUND128: 'R128', ROUND64: 'R64', ROUND32: 'R32', ROUND16: 'R16', QUARTER: 'QF', SEMI: 'SF', FINAL: 'Final' };
  function matchTag(m) { return STAGE_SHORT[m.stage] + (m.stage === 'FINAL' ? '' : (m.slot + 1)); }
  /** Stages whose teams can still be moved: the first round, and a later round once the round before it is finished. */
  function editableStages(s, tid, kind) {
    var order = E.KO_STAGES, out = [], first = true, prevDone = true;
    order.forEach(function (st) {
      var ms = E.matchesOfStage(s, tid, st, kind);
      if (!ms.length) return;
      var ok = first || prevDone;
      var free = ms.filter(function (m) { return !E.isBye(m) && !(E.isPlayed(m) || E.isLive(m)); });
      if (ok && free.length) out.push({ stage: st, all: ms, free: free });
      first = false;
      prevDone = ms.every(function (m) { return E.isPlayed(m); });
    });
    return out;
  }
  /** Bracket editor: pick the two teams of a match (QF1: T1 vs T8), swap two whole matches, or draw a round again. */
  /** v26ag: Confirm Bracket. Until confirmed the organizer can move or swap teams; afterwards the bracket is locked and the matches can begin. */
  function confirmBar(s, t, kind) {
    var started = E.drawMatches(s, t.id, kind).some(function (m) { return !E.isBye(m) && (E.isPlayed(m) || E.isLive(m)); });
    var on = E.isBracketConfirmed(t, kind);
    if (started) return '';
    return '<div class="card stack-s confirm-bar' + (on ? ' locked' : '') + '"><div class="row between wrap"><b>' + esc(E.DRAW_LABEL[kind]) + '</b>' + (on ? UI.pill('Locked', 'gold') : UI.pill('Draft')) + '</div>' +
      (on ? '<p class="muted small">The bracket is confirmed and locked. Matches can begin. You can unlock it until the first match starts.</p><button class="btn small ghost" data-act="unlock-bracket" data-tid="' + esc(t.id) + '" data-kind="' + kind + '">Unlock bracket</button>'
          : '<p class="muted small">Seeded automatically: group winners get the byes and teams from the same group sit in opposite halves. Move or swap teams below if you want, then confirm. Matches cannot start until the bracket is confirmed.</p><button class="btn gold" data-act="confirm-bracket" data-tid="' + esc(t.id) + '" data-kind="' + kind + '">Confirm Bracket</button>') + '</div>';
  }
  A['confirm-bracket'] = function (el) {
    el.disabled = true;
    S.act('confirmBracket', { tid: el.dataset.tid, kind: el.dataset.kind }).then(function (r) { el.disabled = false; done(r, 'Bracket confirmed and locked. Matches can begin.'); });
  };
  A['unlock-bracket'] = function (el) {
    el.disabled = true;
    S.act('unlockBracket', { tid: el.dataset.tid, kind: el.dataset.kind }).then(function (r) { el.disabled = false; done(r, 'Bracket unlocked. You can edit it again.'); });
  };
  function reassignCard(s, t, kind) {
    var bar = confirmBar(s, t, kind);
    if (E.isBracketConfirmed(t, kind)) return bar;
    var stages = editableStages(s, t.id, kind), nm = function (id) { return E.teamShortName(s, id); };
    if (!stages.length) return bar;
    var html = '<details class="card stack-s reassign bracket-edit"><summary><b>Edit bracket \u00b7 ' + esc(E.DRAW_LABEL[kind]) + '</b></summary>' +
      '<p class="muted small">Change a pairing (for example QF1: Team 1 vs Team 8 instead of Team 1 vs Team 4). The team that was there swaps into the place you free. Later rounds follow by themselves.</p>';
    stages.forEach(function (g) {
      var teams = [];
      g.all.forEach(function (m) { if (m.homeTeamId) teams.push(m.homeTeamId); if (m.awayTeamId) teams.push(m.awayTeamId); });
      var opts = function (cur) { return teams.map(function (id) { return '<option value="' + esc(id) + '"' + (id === cur ? ' selected' : '') + '>' + esc(nm(id)) + '</option>'; }).join(''); };
      html += '<h4 style="margin:10px 0 6px">' + esc(E.MATCH_STAGE_LABEL[g.stage]) + 's</h4>';
      if (teams.length >= 3) html += g.free.map(function (m) {
        return '<form class="pair-edit" data-form="reassign"><input type="hidden" name="tid" value="' + esc(t.id) + '"><input type="hidden" name="matchId" value="' + esc(m.id) + '">' +
          '<span class="pair-no">' + esc(matchTag(m)) + '</span><select class="input" name="home" aria-label="' + esc(matchTag(m)) + ' home team">' + opts(m.homeTeamId) + '</select><span class="vs">vs</span><select class="input" name="away" aria-label="' + esc(matchTag(m)) + ' away team">' + opts(m.awayTeamId) + '</select>' +
          '<button class="btn small" type="submit">Save</button></form>';
      }).join('');
      if (g.free.length >= 2) {
        var mo = function (cur) { return g.free.map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === cur ? ' selected' : '') + '>' + esc(matchTag(m) + ': ' + nm(m.homeTeamId) + ' vs ' + nm(m.awayTeamId)) + '</option>'; }).join(''); };
        html += '<form class="pair-edit" data-form="swap-matches"><input type="hidden" name="tid" value="' + esc(t.id) + '"><span class="pair-no">Move</span><select class="input" name="a" aria-label="First match">' + mo(g.free[0].id) + '</select><span class="vs">\u21c4</span><select class="input" name="b" aria-label="Second match">' + mo(g.free[1].id) + '</select><button class="btn small" type="submit">Swap matches</button></form>';
      }
      if (g.stage !== stages[0].stage || g.all === stages[0].all) html += '<button class="btn small ghost" data-act="regen-round" data-tid="' + esc(t.id) + '" data-kind="' + kind + '" data-stage="' + g.stage + '">Regenerate the ' + esc(E.MATCH_STAGE_LABEL[g.stage].toLowerCase()) + 's</button>';
    });
    return bar + html + '</details>';
  }
  F.reassign = function (form, d) {
    if (d.home === d.away) { UI.toast('Choose two different teams.', true); return; }
    return S.act('reassignMatch', { tid: d.tid, matchId: d.matchId, homeTeamId: d.home, awayTeamId: d.away }).then(function (r) { done(r, 'Match updated. The bracket was refreshed.'); });
  };
  F['swap-matches'] = function (form, d) {
    if (d.a === d.b) { UI.toast('Choose two different matches.', true); return; }
    return S.act('swapBracketMatches', { tid: d.tid, matchA: d.a, matchB: d.b }).then(function (r) { done(r, 'Matches swapped. The bracket was refreshed.'); });
  };
  A['regen-round'] = function (el) {
    if (!window.confirm('Regenerate this round? Manual pairings in it are replaced.')) return;
    el.disabled = true;
    S.act('regenerateRound', { tid: el.dataset.tid, kind: el.dataset.kind, stage: el.dataset.stage }).then(function (r) { el.disabled = false; done(r, 'Round regenerated.'); });
  };
  A['regen-bracket'] = function (el) {
    if (!window.confirm('Regenerate the whole bracket from the confirmed teams (quarter-finals, semi-finals and final)? Manual pairings are replaced.')) return;
    el.disabled = true;
    S.act('regenerateBracket', { tid: el.dataset.tid, kind: el.dataset.kind }).then(function (r) { el.disabled = false; done(r, 'Bracket regenerated.'); });
  };

  /** Court and time of every knockout match that has not been played. */
  function scheduleCard(s, t, kinds) {
    var rows = [];
    kinds.forEach(function (k) {
      E.KO_STAGES.forEach(function (st) {
        E.matchesOfStage(s, t.id, st, k).filter(function (m) { return !E.isBye(m) && !(E.isPlayed(m) || E.isLive(m)); }).forEach(function (m) { rows.push([k, st, m]); });
      });
    });
    if (!rows.length) return '';
    var courts = s.courts.filter(function (c) { return c.isActive; });
    return '<details class="card stack-s schedule"><summary><b>Court and time</b></summary><p class="muted small">Set the court and start time of each knockout match.</p>' +
      rows.map(function (x) {
        var m = x[2];
        return '<form class="sched-row" data-form="sched"><input type="hidden" name="matchId" value="' + esc(m.id) + '"><input type="hidden" name="date" value="' + esc(m.date) + '">' +
          '<span class="sched-name"><b>' + esc(E.DRAW_LABEL[x[0]] + ' · ' + E.MATCH_STAGE_LABEL[x[1]]) + '</b><small class="muted">' + esc(E.teamShortName(s, m.homeTeamId) + ' vs ' + E.teamShortName(s, m.awayTeamId)) + '</small></span>' +
          '<select class="input" name="court" aria-label="Court">' + courts.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === m.courtId ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select>' +
          '<input class="input" type="time" name="time" value="' + esc(m.time || '') + '" aria-label="Start time"><button class="btn small" type="submit">Save</button></form>';
      }).join('') + '</details>';
  }
  F.sched = function (form, d) {
    return S.act('saveMatch', { matchId: d.matchId, court: d.court, date: d.date, time: d.time }).then(function (r) { done(r, 'Court and time saved.'); });
  };
  /* ---------------------------------------------------------- v26o: Americano draws, step by step */
  function starFor(s, groupId, pid) { return UI.playerStar(s, groupId, pid); }
  /** Step 1: the organizer summary: the overall ranking with the Main / Plate positions and the group stars. */
  function summaryCard(s, t) {
    var sum = E.groupStageSummary(s, t.id);
    if (!sum) return '';
    var rows = sum.overall.slice().sort(function (a, b) { return (a.position || 999) - (b.position || 999); });
    var html = '<div class="card stack-s"><div class="row between wrap"><h3>Group stage result</h3>' + (sum.complete ? UI.pill('Complete', 'ok') : UI.pill('Provisional', 'gold')) + '</div>' +
      '<p class="muted small">' + sum.groups.map(function (g) { return esc(g.name) + ': ' + g.roundsSaved + '/' + g.rounds + ' rounds'; }).join(' \u00b7 ') + '</p>';
    if (!sum.complete) return html + UI.banner('Save every round of every group to complete the group stage. The stars and positions below are provisional.') + '</div>';
    html += '<div class="table-wrap"><table class="table summary-table"><thead><tr><th>#</th><th>Player</th><th>Group</th><th>Place</th><th>Pts</th><th>Goes to</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td>' + esc(r.position || '') + '</td><td>' + starFor(s, r.groupId, r.playerId) + ' ' + esc(E.fullName(E.playerById(s, r.playerId))) + '</td><td>' + esc(r.group) + '</td><td>' + esc(r.groupPlace) + '</td><td>' + esc(r.points) + '</td><td>' + (r.zone ? UI.pill(r.zone === 'MAIN' ? 'Main' : 'Plate', r.zone === 'MAIN' ? 'gold' : '') : UI.pill('Out')) + '</td></tr>';
      }).join('') + '</tbody></table></div>' + UI.starLegend(t) + '</div>';
    return html;
  }
  /** Step 3: one draft: a select per player slot (changing it swaps the two players), the players who are in no team, and the confirm button. */
  function draftCard(s, t, kind, dv) {
    var opts = function (cur) { return dv.zone.map(function (id) { return '<option value="' + esc(id) + '"' + (id === cur ? ' selected' : '') + '>' + esc(E.fullName(E.playerById(s, id))) + (id === cur ? '' : (dv.bench.indexOf(id) >= 0 ? ' (bench)' : '')) + '</option>'; }).join(''); };
    return '<div class="card stack team-draft"><div class="row between wrap"><h3>' + esc(E.DRAW_LABEL[kind]) + ' \u00b7 teams</h3>' + UI.pill(dv.edited ? 'Edited by you' : 'Made automatically', dv.edited ? 'gold' : '') + '</div>' +
      '<p class="muted small">Choose another player in a box to swap the two players, which changes partners. Teams are listed in seed order: Team 1 plays the weakest team.</p>' +
      dv.pairs.map(function (pr, i) {
        return '<div class="pair-edit"><span class="pair-no">Team ' + (i + 1) + '</span>' + pr.map(function (pid, j) {
          return '<select class="input" data-change="draft-swap" data-tid="' + esc(t.id) + '" data-kind="' + kind + '" data-cur="' + esc(pid) + '" aria-label="Team ' + (i + 1) + ', player ' + (j + 1) + '">' + opts(pid) + '</select>';
        }).join('') + '</div>';
      }).join('') +
      (dv.bench.length ? '<p class="small"><b>Not in a team:</b> ' + dv.bench.map(function (id) { return esc(E.fullName(E.playerById(s, id))); }).join(', ') + '</p>' : '') +
      '<div class="row wrap"><button class="btn gold" data-act="confirm-teams" data-tid="' + esc(t.id) + '" data-kind="' + kind + '">Confirm ' + esc(E.DRAW_LABEL[kind]) + ' teams &amp; create bracket</button>' +
      '<button class="btn ghost" data-act="make-teams" data-tid="' + esc(t.id) + '" data-kind="' + kind + '">Make the teams again</button></div></div>';
  }
  UI.changes['draft-swap'] = function (el) {
    if (el.value === el.dataset.cur) return;
    S.act('swapDraftPlayers', { tid: el.dataset.tid, kind: el.dataset.kind, a: el.dataset.cur, b: el.value }).then(function (r) { done(r, 'Partners changed.'); });
  };
  A['make-teams'] = function (el) {
    el.disabled = true;
    S.act('prepareDraftTeams', { tid: el.dataset.tid, kind: el.dataset.kind || 'BOTH', method: methodOf(E.tournamentById(S.state, el.dataset.tid)) }).then(function (r) { el.disabled = false; done(r, 'Teams made. Check them, change partners if you like, then confirm.'); });
  };
  A['discard-teams'] = function (el) {
    el.disabled = true;
    S.act('discardDraftTeams', { tid: el.dataset.tid }).then(function (r) { el.disabled = false; done(r, 'Teams cleared.'); });
  };
  A['confirm-teams'] = function (el) {
    el.disabled = true;
    S.act('generateDraw', { tid: el.dataset.tid, kind: el.dataset.kind }).then(function (r) { el.disabled = false; done(r, 'Teams confirmed. The bracket is published.'); });
  };

  /* ---------------------------------------------------------- v26t: Top 8 ranking + partner selection (method TOP2) */
  function top8Card(s, t, locked) {
    var r = E.topSeeds(s, t.id);
    if (!r.ok || !r.selected) return '';
    var html = UI.sectionHead('Top 8 ranking', UI.pill(r.picksDone ? 'All partners chosen' : (r.seeds.filter(function (x) { return x.partnerId; }).length + ' / ' + r.seeds.length + ' partners'), r.picksDone ? 'ok' : 'gold'));
    if (!r.ready) return html + '<div class="card"><p class="muted">The Top 8 is final once every group match has a result.</p></div>';
    html += '<p class="muted small">The top 2 of every group, ranked 1 to ' + r.seeds.length + ' by their group points. Seed 1 picks first. Each seed chooses any partner who is not in the Top ' + r.seeds.length + '; each player can be chosen once.</p>';
    html += '<div class="card flat stack-s">' + r.seeds.map(function (x) {
      var opts = '<option value="">- Choose a partner -</option>' + (x.partnerId ? '<option value="' + esc(x.partnerId) + '" selected>' + esc(x.partnerName) + '</option>' : '') +
        r.available.map(function (a) { return '<option value="' + esc(a.playerId) + '">' + esc(a.name) + ' (' + esc(a.group) + ', ' + a.points + ' pts)</option>'; }).join('');
      return '<div class="row between wrap" style="gap:8px"><div><b>#' + x.seedRank + ' ' + esc(x.name) + '</b><div class="muted small">' + esc(x.group) + ' · rank ' + x.groupRank + ' · ' + x.points + ' pts · diff ' + (x.difference > 0 ? '+' : '') + x.difference + '</div></div>' +
        (locked ? '<span>' + esc(x.partnerName || '-') + '</span>' : '<select class="input" style="max-width:260px" data-change="partner-pick" data-tid="' + esc(t.id) + '" data-seed="' + esc(x.playerId) + '" aria-label="Partner of ' + esc(x.name) + '">' + opts + '</select>') + '</div>';
    }).join('') + '</div>';
    if (!locked) html += '<div class="card row wrap" style="gap:8px"><button class="btn ghost" data-act="partner-auto" data-tid="' + esc(t.id) + '" data-mode="fill">Fill the rest automatically</button><button class="btn ghost" data-act="partner-auto" data-tid="' + esc(t.id) + '" data-mode="clear">Clear partners</button></div>';
    html += '<div class="card stack-s"><b>Main Draw: ' + r.mainTeams + ' teams</b><p class="muted small">The ' + r.seeds.length + ' seeds with their partners.</p>' +
      '<b>Plate Draw: ' + r.platePlayers + ' players' + (r.picksDone ? ' · ' + r.plateTeams + ' teams' : '') + '</b><p class="muted small">Everyone who is neither a seed nor a chosen partner' + (r.outPlayers && r.outPlayers.length ? '. Left out (odd number): ' + r.outPlayers.map(function (o) { return esc(o.name || o); }).join(', ') : '') + '.</p>' +
      '<details><summary class="muted small">Players still available (' + r.available.length + ')</summary><p class="small">' + r.available.map(function (a) { return esc(a.name) + ' <span class="muted">(' + esc(a.group) + ', ' + a.points + ')</span>'; }).join(' · ') + '</p></details></div>';
    return html;
  }
  UI.changes['partner-pick'] = function (el) {
    S.act('setPartnerPick', { tid: el.dataset.tid, seedId: el.dataset.seed, partnerId: el.value }).then(function (r) { done(r, el.value ? 'Partner saved.' : 'Partner cleared.'); });
  };
  A['partner-auto'] = function (el) {
    el.disabled = true;
    S.act('autoPartnerPicks', { tid: el.dataset.tid, mode: el.dataset.mode }).then(function (r) { el.disabled = false; done(r, el.dataset.mode === 'clear' ? 'Partners cleared.' : 'Partners filled in.'); });
  };

  /* ---------------------------------------------------------- v26v: Plate Draw "Select Partner" (manual partner assignment) */
  function plateCard(s, t) {
    if (!E.platePartnerAllowed(t)) return '';
    var v = E.plateView(s, t.id);
    if (!v.ok || v.hasBracket || (v.players.length === 0 && !v.ready)) return '';
    var manual = v.mode === 'MANUAL', tid = esc(t.id);
    var html = UI.sectionHead('Plate Draw teams', manual ? UI.pill(v.complete ? 'All partners selected' : (v.players.length - v.missing.length) + ' / ' + v.players.length + ' paired', v.complete ? 'ok' : 'gold') : '');
    html += '<div class="card stack-s"><label class="field"><span>How are the Plate Draw teams made?</span><select class="input" data-change="plate-mode" data-id="' + tid + '"' + (v.locked ? ' disabled' : '') + ' aria-label="Plate Draw partner mode">' +
      v.modes.map(function (k) { return '<option value="' + k + '"' + (k === v.mode ? ' selected' : '') + '>' + esc(v.modeLabel[k]) + '</option>'; }).join('') + '</select></label>';
    if (!manual) return html + '<p class="muted small">The strongest player is paired with the weakest, and so on. Choose Select Partner to design the teams yourself.</p></div>';
    if (!v.ready || v.players.length < 2) return html + v.errors.map(function (e) { return UI.banner(e); }).join('') + '</div>';
    html += '<p class="muted small">Choose a partner for every player. When you pick a partner for one player, that player is also the partner of the other. A player can be chosen once.' + (v.locked ? ' The selections are locked because the teams were made; clear the made teams below to change them.' : '') + '</p>';
    html += '<div class="stack-s">' + v.players.map(function (x) {
      var free = v.players.filter(function (y) { return y.playerId !== x.playerId && (!y.partnerId || y.partnerId === x.playerId); });
      var sel = v.locked ? '<b>' + esc(x.partnerName || '-') + '</b>' :
        '<select class="input" style="max-width:250px" data-change="plate-partner" data-tid="' + tid + '" data-player="' + esc(x.playerId) + '" aria-label="Select partner for ' + esc(x.name) + '"><option value="">Select Partner</option>' +
        free.map(function (y) { return '<option value="' + esc(y.playerId) + '"' + (y.playerId === x.partnerId ? ' selected' : '') + '>' + esc(y.name) + (y.group ? ' (' + esc(y.group) + ')' : '') + '</option>'; }).join('') + '</select>';
      return '<div class="row between wrap" style="gap:8px' + (!x.partnerId && !v.locked ? ';border-left:3px solid var(--warn,#d9a400);padding-left:8px' : '') + '"><div><b>' + esc(x.name) + '</b><div class="muted small">' + esc(x.group) + ' · ' + x.points + ' pts</div></div>' + sel + '</div>';
    }).join('') + '</div>';
    if (v.errors.length && !v.locked) html += UI.banner(v.errors[0]);
    if (v.complete) html += '<div class="card flat"><b>Teams</b>' + v.teams.map(function (pr, i) { return '<div class="small">' + (i + 1) + '. ' + esc(E.fullName(E.playerById(s, pr[0]))) + ' &amp; ' + esc(E.fullName(E.playerById(s, pr[1]))) + '</div>'; }).join('') + '</div>';
    html += '<div class="row wrap" style="gap:8px">' + (v.locked ? '' : '<button class="btn ghost" data-act="plate-clear" data-tid="' + tid + '">Clear all partners</button>') +
      '<button class="btn gold" data-act="plate-generate" data-tid="' + tid + '"' + (v.canGenerate && !v.locked ? '' : ' disabled') + '>Generate Plate Draw</button></div>';
    return html + '</div>';
  }
  UI.changes['plate-mode'] = function (el) {
    S.act('setPlateMode', { tid: el.dataset.id, mode: el.value }).then(function (r) { done(r, el.value === 'MANUAL' ? 'Select Partner is on. Choose the partners.' : 'Automatic teams.'); });
  };
  UI.changes['plate-partner'] = function (el) {
    S.act('setPlatePartner', { tid: el.dataset.tid, playerId: el.dataset.player, partnerId: el.value }).then(function (r) { done(r, el.value ? 'Partner saved.' : 'Partner cleared.'); });
  };
  A['plate-clear'] = function (el) {
    el.disabled = true;
    S.act('clearPlatePartners', { tid: el.dataset.tid }).then(function (r) { el.disabled = false; done(r, 'Partners cleared.'); });
  };
  A['plate-generate'] = function (el) {
    el.disabled = true;
    S.act('generatePlateDraw', { tid: el.dataset.tid }).then(function (r) { el.disabled = false; done(r, 'Plate Draw teams made and the bracket is published.'); });
  };
  function amDrawsTab(s, t) {
    var tid = t.id, ro = E.isClosed(t), plan = E.drawPlan(s, tid, methodOf(t)), dv = E.draftView(s, tid);
    var bracketKinds = plan.kinds.filter(function (k) { return E.drawMatches(s, tid, k).length; });
    var draftKinds = plan.kinds.filter(function (k) { return dv[k]; });
    var html = UI.sectionHead('Knockout draws') + '<p class="muted">Set at creation: <b>' + esc(E.DRAW_OPTION_LABEL[E.drawOptionOf(t)]) + '</b>. Steps: 1 check the group result \u00b7 2 choose the draw method \u00b7 3 make and edit the teams \u00b7 4 confirm to create the bracket \u00b7 5 edit or regenerate the bracket if needed.</p>';
    html += summaryCard(s, t);
    if (!ro) html += methodSelect(s, t, plan, bracketKinds.length > 0);
    if (!plan.ready && !ro && !bracketKinds.length) return html + (plan.method === 'TOP2' ? top8Card(s, t, false) : '');
    if (plan.method === 'TOP2') html += top8Card(s, t, ro || bracketKinds.length > 0);
    if (!ro && plan.ready && bracketKinds.indexOf('PLATE') < 0) html += plateCard(s, t);
    var pending = plan.kinds.filter(function (k) { return !bracketKinds.length || bracketKinds.indexOf(k) < 0; });
    if (!ro && pending.length) {
      html += UI.sectionHead('Teams');
      var undrafted = pending.filter(function (k) { return !dv[k] && !(k === 'PLATE' && plan.plateMode === 'MANUAL' && !plan.plateComplete); });      // Select Partner: the Plate teams come from the partner list above
      if (undrafted.length && plan.method === 'TOP2' && !plan.picksDone) html += '<div class="card"><p class="muted">Choose a partner for every one of the Top 8 above (or fill the rest automatically), then make the teams.</p></div>';
      else if (undrafted.length) html += '<div class="card"><button class="btn block" data-act="make-teams" data-tid="' + esc(tid) + '" data-kind="' + (undrafted.length > 1 ? 'BOTH' : undrafted[0]) + '">Make ' + (undrafted.length > 1 ? 'Main &amp; Plate teams' : esc(E.DRAW_LABEL[undrafted[0]] + ' teams')) + ' with the ' + esc(E.DRAW_METHOD_LABEL[plan.method]) + '</button><p class="muted small" style="margin-top:8px">Strongest with weakest by points. Nothing is published yet: you can still swap players and change partners.</p></div>';
      html += '<div class="grid">' + draftKinds.filter(function (k) { return pending.indexOf(k) >= 0; }).map(function (k) { return draftCard(s, t, k, dv[k]); }).join('') + '</div>';
      if (draftKinds.length > 1) html += '<div class="card"><button class="btn block gold" data-act="confirm-teams" data-tid="' + esc(tid) + '" data-kind="BOTH">Confirm both and create the brackets</button></div>';
      if (draftKinds.length) html += '<p><button class="btn ghost small" data-act="discard-teams" data-tid="' + esc(tid) + '">Clear the made teams</button></p>';
    }
    if (bracketKinds.length) {
      if (!ro) {
        html += UI.sectionHead('Edit the bracket');
        bracketKinds.forEach(function (k) {
          var played = E.drawMatches(s, tid, k).some(function (m) { return (E.isPlayed(m) && !E.isBye(m)) || E.isLive(m); });
          html += '<div class="card stack-s"><div class="row between wrap"><b>' + esc(E.DRAW_LABEL[k]) + '</b>' + (played ? UI.pill('In progress') : '<button class="btn small ghost" data-act="regen-bracket" data-tid="' + esc(tid) + '" data-kind="' + k + '">Regenerate bracket</button>') + '</div>' +
            (played ? '<p class="muted small">Matches have been played, so the whole bracket cannot be regenerated. Rounds that have not started can still be changed below.</p>' : '<p class="muted small">Draws the quarter-finals, semi-finals and final again from the confirmed teams.</p>') + '</div>' + repairCard(s, t, k) + reassignCard(s, t, k);
        });
        html += scheduleCard(s, t, bracketKinds);
      }
      html += UI.sectionHead('Brackets') + UI.brackets(s, tid, null) + UI.sectionHead('Knockout matches');
      bracketKinds.forEach(function (k) {
        E.KO_STAGES.forEach(function (st) {
          var ms = E.matchesOfStage(s, tid, st, k).filter(function (m) { return !E.isBye(m); });
          if (ms.length) html += '<h3 style="margin:14px 0 8px">' + esc(E.DRAW_LABEL[k] + ' \u00b7 ' + E.MATCH_STAGE_LABEL[st]) + '</h3><div class="card flat">' + ms.map(function (m) { return UI.matchRow(s, m, { editable: !ro && E.isReady(m) }); }).join('') + '</div>';
        });
      });
      if (!ro) html += '<p class="muted small">Enter a result and the winner moves to the next round automatically. A knockout match needs a winner.</p>';
    }
    return html;
  }
  /** v26ah: Mini Tournament bracket. Built when the tournament is created; the organizer drops teams into any slot of any round, then confirms. */
  function miniBracketTab(s, t) {
    var tid = t.id, d = E.drawsOf(s, tid)[0], ro = E.isClosed(t), on = E.isBracketConfirmed(t, 'MAIN');
    var teams = E.completeTeamsOf(s, tid), placed = E.placedMiniTeams(s, t), started = E.drawMatches(s, tid, 'MAIN').some(function (m) { return !E.isBye(m) && (E.isPlayed(m) || E.isLive(m)); });
    var html = UI.sectionHead('Bracket') + '<div class="card stack-s"><div class="row between wrap"><b>' + (d ? d.size : 0) + '-team bracket · starts at the ' + esc(E.MATCH_STAGE_LABEL[E.firstStageFor(d ? d.size : 2)]) + '</b>' + (on ? UI.pill('Locked', 'gold') : UI.pill('Draft')) + '</div>' +
      '<p class="muted small">' + teams.length + ' of ' + t.capacity + ' teams entered · ' + placed.length + ' placed. Empty places in the first round become byes, so a team can also be put straight into a later round (for example a quarter final) when nothing feeds that place.</p>';
    if (!ro && !started) {
      html += '<div class="row wrap">' +
        (on ? '<button class="btn small ghost" data-act="unlock-bracket" data-tid="' + esc(tid) + '" data-kind="MAIN">Unlock bracket</button>'
            : '<button class="btn small" data-act="mini-auto" data-tid="' + esc(tid) + '">Auto place (by entry order)</button><button class="btn small ghost" data-act="mini-auto" data-random="1" data-tid="' + esc(tid) + '">Auto place (random)</button><button class="btn small ghost" data-act="mini-clear" data-tid="' + esc(tid) + '">Clear</button><button class="btn gold small" data-act="confirm-bracket" data-tid="' + esc(tid) + '" data-kind="MAIN">Confirm Bracket</button>') + '</div>';
    }
    html += '</div>';
    if (!on && !ro && !started) {
      var slots = E.miniSlots(s, tid), byStage = {};
      var advanced = {};
      slots.forEach(function (x) { (byStage[x.match.stage] = byStage[x.match.stage] || []).push(x); if (E.isBye(x.match) && x.match.nextMatchId) advanced[x.match.nextMatchId + '|' + x.match.nextSide] = 1; });
      var opts = function (cur, disabled) {
        return '<option value="">' + (disabled ? (cur ? '' : 'Winner of the previous round') : 'Empty') + '</option>' + teams.map(function (tm) {
          return '<option value="' + esc(tm.id) + '"' + (tm.id === cur ? ' selected' : '') + '>' + esc(E.teamName(s, tm.id)) + (tm.id !== cur && placed.indexOf(tm.id) >= 0 ? ' (placed, will move)' : '') + '</option>';
        }).join('');
      };
      html += E.KO_STAGES.filter(function (st) { return byStage[st]; }).map(function (st) {
        return UI.sectionHead(E.MATCH_STAGE_LABEL[st]) + '<div class="grid">' + byStage[st].map(function (x) {
          var m = x.match;
          function sel(side) {
            var state = side === 'home' ? x.home : x.away, cur = side === 'home' ? m.homeTeamId : m.awayTeamId, through = advanced[m.id + '|' + side];
            return '<select class="input" data-change="mini-place" data-tid="' + esc(tid) + '" data-match="' + esc(m.id) + '" data-side="' + side + '"' + (state === 'pending' || through ? ' disabled' : '') + '>' + opts(cur, state === 'pending' || through) + '</select>';
          }
          return '<div class="mini-match' + (E.isBye(m) ? ' bye' : '') + '"><div class="mini-slot"><div class="row"><span class="muted small">#' + (m.slot + 1) + '</span>' + sel('home') + '</div><div class="row"><span class="muted small">vs</span>' + sel('away') + '</div>' +
            (E.isBye(m) ? '<span class="muted small">Bye: ' + esc(E.teamName(s, m.homeTeamId || m.awayTeamId)) + ' goes through</span>' : '') + '</div></div>';
        }).join('') + '</div>';
      }).join('');
    } else html += UI.bracket(s, tid, '', 'MAIN');
    return html;
  }
  C['mini-place'] = function (el) {
    S.act('miniPlaceTeam', { tid: el.dataset.tid, matchId: el.dataset.match, side: el.dataset.side, teamId: el.value }).then(function (r) { done(r, 'Saved.'); });
  };
  A['mini-auto'] = function (el) {
    S.act('miniAutoPlace', { tid: el.dataset.tid, random: !!el.dataset.random }).then(function (r) { done(r, 'Teams placed. The top seeds rest when places are empty.'); });
  };
  A['mini-clear'] = function (el) {
    if (!window.confirm('Take every team out of the bracket?')) return;
    S.act('miniClear', { tid: el.dataset.tid }).then(function (r) { done(r, 'Bracket cleared.'); });
  };
  // ---------------------------------------------------------- v26ak: predefined Main / Plate bracket map
  var mapDraft = {};          // tournamentId -> the map being edited { MAIN: { size, slots }, PLATE: { ... } }
  function mapState(t) { if (!mapDraft[t.id]) mapDraft[t.id] = JSON.parse(JSON.stringify(E.bracketMapOf(t))); return mapDraft[t.id]; }
  var MAP_SIZE_LABEL = { 2: 'Final (2 teams)', 4: 'Semi finals (4 teams)', 8: 'Quarter finals (8 teams)', 16: 'Round of 16 (16 teams)', 32: 'Round of 32 (32 teams)', 64: 'Round of 64 (64 teams)', 128: 'Round of 128 (128 teams)' };
  function mapMatchLabel(size, i) { var st = E.firstStageFor(size); return E.MATCH_STAGE_LABEL[st] + (st === 'FINAL' ? '' : ' ' + (i + 1)); }
  function bracketMapEditor(s, t) {
    var v = E.bracketMapView(s, t.id), st = mapState(t);
    if (!v.teamCount) return '<div class="card stack-s"><h3>Bracket map</h3><p class="muted small">Enter the teams first. Then choose, slot by slot, which Overall Ranking place plays where, for the Main and the Plate Draw.</p></div>';
    var html = '<div class="card stack bracket-map"><div class="row between wrap"><h3>Bracket map</h3>' + UI.pill(v.ready ? 'Groups complete' : 'Before the groups') + '</div>' +
      '<p class="muted small">Build the brackets in advance: pick ' + (E.qualSeedingOf(t) === 'GROUP' ? 'a group place (1st Group A, 2nd Group A, 1st Group B ...)' : 'an Overall Ranking place (Ranked 1, Ranked 2 ...)') + ' for every slot, in any order. The bracket size sets the first round: 8 = Quarter Finals, 16 = Round of 16, 32 = Round of 32. When the last group match is finished the placeholders are replaced by the real teams (ranked by the tournament ranking rules) and the bracket is made as a draft. You can still swap or replace teams until you confirm it.</p>';
    ['MAIN', 'PLATE'].forEach(function (k) {
      var cur = st[k], saved = v.kinds.filter(function (x) { return x.kind === k; })[0], locked = !!saved && (saved.confirmed || v.started);
      html += '<div class="stack-s map-kind"><div class="row between wrap"><b>' + esc(E.DRAW_LABEL[k]) + '</b>' + (saved && saved.hasDraw ? (saved.confirmed ? UI.pill('Locked', 'gold') : UI.pill('Draft')) : '') + '</div>' +
        '<label class="field"><span>' + esc(E.DRAW_LABEL[k]) + ' size</span><select class="input" data-change="map-size" data-tid="' + esc(t.id) + '" data-kind="' + k + '"' + (locked ? ' disabled' : '') + ' aria-label="' + esc(E.DRAW_LABEL[k]) + ' size">' +
        '<option value="0"' + (cur ? '' : ' selected') + '>Automatic (no map)</option>' + E.bracketMapSizes().map(function (n) { return '<option value="' + n + '"' + (cur && cur.size === n ? ' selected' : '') + '>' + MAP_SIZE_LABEL[n] + '</option>'; }).join('') + '</select></label>';
      if (cur) {
        html += '<div class="map-grid">';
        for (var i = 0; i < cur.size; i += 2) {
          html += '<div class="map-match"><b>' + esc(mapMatchLabel(cur.size, i / 2)) + '</b>' + [i, i + 1].map(function (j) {
            return '<select class="input" data-change="map-slot" data-tid="' + esc(t.id) + '" data-kind="' + k + '" data-i="' + j + '"' + (locked ? ' disabled' : '') + ' aria-label="' + esc(mapMatchLabel(cur.size, i / 2) + (j % 2 ? ' bottom' : ' top')) + '">' +
              v.options.map(function (o) { return '<option value="' + esc(o.value) + '"' + ((cur.slots[j] || '') === o.value ? ' selected' : '') + '>' + esc((j % 2 ? 'vs ' : '') + o.label) + '</option>'; }).join('') + '</select>';
          }).join('') + '</div>';
        }
        html += '</div>';
      }
      if (saved && saved.problems.length) html += UI.banner(saved.problems.join(' '));
      if (locked) html += '<p class="muted small">This bracket is locked. Unlock it (or wait for no match to have started) to change its map.</p>';
      html += '</div>';
    });
    html += '<div class="row wrap"><button class="btn gold" data-act="map-save" data-tid="' + esc(t.id) + '">Save bracket map</button><button class="btn ghost" data-act="map-reset" data-tid="' + esc(t.id) + '">Undo changes</button></div></div>';
    return html;
  }
  /** The mapped bracket before it exists (placeholders), or its first round once the real teams are in. */
  function mappedCard(s, t, kind) {
    var v = E.bracketMapView(s, t.id), k = v.kinds.filter(function (x) { return x.kind === kind; })[0];
    if (!k) return '';
    var champ = E.drawChampionId(s, t.id, kind);
    var html = '<div class="card stack draw-block"><div class="row between wrap"><h3>' + esc(E.DRAW_LABEL[kind]) + '</h3>' +
      (champ ? UI.pill('Champion: ' + E.teamShortName(s, champ), 'gold') : k.hasDraw ? (k.confirmed ? UI.pill('Locked', 'gold') : UI.pill('Draft')) : UI.pill(k.size + '-team map')) + '</div>' +
      '<p class="muted small">' + esc(k.stageLabel) + (k.stage === 'FINAL' ? '' : 's') + ' first, from the bracket map.' + (v.ready ? '' : ' The teams appear here when every group match is finished.') + '</p><ol class="zone">';
    k.matches.forEach(function (m) {
      function side(x) { return '<b>' + esc(x.teamId ? E.teamShortName(s, x.teamId) : x.label) + '</b>' + (x.teamId ? ' <span class="muted small">' + esc(x.label) + '</span>' : ''); }
      html += '<li>' + side(m.home) + ' <span class="muted">vs</span> ' + (m.bye ? '<span class="muted">BYE</span>' : side(m.away)) + '</li>';
    });
    html += '</ol>';
    if (k.problems.length) html += UI.banner(k.problems.join(' '));
    if (v.ready && !k.hasDraw && !k.problems.length) html += '<button class="btn" data-act="map-generate" data-tid="' + esc(t.id) + '" data-kind="' + kind + '">Create ' + esc(E.DRAW_LABEL[kind]) + ' from the map</button>';
    return html + '</div>';
  }
  UI.changes['map-size'] = function (el) {
    var t = E.tournamentById(S.state, el.dataset.tid), st = t && mapState(t), k = el.dataset.kind, n = Number(el.value);
    if (!st) return;
    if (!n) delete st[k]; else { var old = st[k] ? st[k].slots : [], slots = []; for (var i = 0; i < n; i++) slots.push(old[i] || ''); st[k] = { size: n, slots: slots }; }
    UI.render(true);
  };
  UI.changes['map-slot'] = function (el) {
    var t = E.tournamentById(S.state, el.dataset.tid), st = t && mapState(t), k = el.dataset.kind;
    if (st && st[k]) st[k].slots[Number(el.dataset.i)] = el.value;
  };
  A['map-save'] = function (el) {
    var t = E.tournamentById(S.state, el.dataset.tid); if (!t) return;
    el.disabled = true;
    S.act('saveBracketMap', { tid: t.id, map: mapState(t) }).then(function (r) {
      el.disabled = false;
      if (r.ok) delete mapDraft[t.id];
      done(r, r.ok && r.made && r.made.length ? 'Bracket map saved. The bracket is made from it as a draft.' : 'Bracket map saved.');
      if (r.ok && r.warnings && r.warnings.length) UI.toast(r.warnings[0], true);
    });
  };
  A['map-reset'] = function (el) { delete mapDraft[el.dataset.tid]; UI.render(true); };
  A['map-generate'] = function (el) {
    el.disabled = true;
    S.act('generateDraw', { tid: el.dataset.tid, kind: el.dataset.kind }).then(function (r) { el.disabled = false; done(r, E.DRAW_LABEL[el.dataset.kind] + ' is made from the map. Check it, then Confirm Bracket.'); });
  };
  /** v26am: the recorder of the knockout qualification round of one draw (same idea as the group organizer). */
  function recorderCard(s, t, kind) {
    var people = s.players.filter(function (p) { return !p.deleted && E.playerListable(p, 'organizer', 'REAL'); }).slice().sort(function (a, b) { return E.fullName(a).localeCompare(E.fullName(b)); });
    var cur = E.koRecorderOf(t, kind), st = E.qualificationStage(s, t.id, kind);
    return '<form class="card stack-s" data-form="ko-recorder" autocomplete="off"><input type="hidden" name="tid" value="' + esc(t.id) + '"><input type="hidden" name="kind" value="' + kind + '">' +
      '<div class="row between wrap"><b>' + esc(E.drawLabelT(t, kind)) + ' · Recorder</b>' + (cur ? UI.pill('Recorder: ' + E.fullName(E.playerById(s, cur)), 'gold') : UI.pill('No recorder')) + '</div>' +
      '<p class="muted small">The recorder enters the results of every knockout round of this draw (' + (st ? 'from the ' + esc(E.MATCH_STAGE_LABEL[st]) + ' to the Final' : 'qualification round to the Final') + ') without being assigned again at each stage. A submitted result is locked; only an organizer can correct it.</p>' +
      '<label class="field"><span>Recorder</span><select class="input" name="playerId">' + UI.options([['', 'No recorder']].concat(people.map(function (p) { return [p.id, E.fullName(p)]; })), cur) + '</select></label>' +
      '<button class="btn small" type="submit">Save recorder</button></form>';
  }
  F['ko-recorder'] = function (form, d) {
    return S.act('setKnockoutRecorder', { tid: d.tid, kind: d.kind, playerId: d.playerId }).then(function (r) { done(r, d.playerId ? 'Recorder saved and notified.' : 'Recorder removed.'); });
  };
  /** v26aq: Special Tournament Format (seeding method None): Pool 1 and Pool 2 brackets, the CUP / MAIN FINAL and the PLATE FINAL. */
  function specialTab(s, t) {
    var tid = t.id, ro = E.isClosed(t), setup = E.poolSetup(s, t), groups = E.groupsOf(s, tid).slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    var html = UI.sectionHead('Knockout · Special Tournament Format') +
      '<p class="muted">Seeding method <b>None</b>: no automatic qualification. Each pool sends its group winners and the best runner-up to the semi finals (you choose who plays whom). The pool winners meet in the <b>' + esc(setup.cup) + '</b>, the pool runners-up in the <b>' + esc(setup.plate) + '</b>.</p>';
    var exist = E.POOL_KINDS.some(function (k) { return E.drawMatches(s, tid, k).length; });
    if (!ro) {
      html += '<details class="card stack-s"' + (exist ? '' : ' open') + '><summary><b>Pools and bracket names</b></summary><form class="stack-s" data-form="pool-config"><input type="hidden" name="tid" value="' + esc(tid) + '">' +
        '<div class="grid">' + setup.pools.map(function (p) { return '<label class="field"><span>Pool ' + (p.index + 1) + ' name</span><input class="input" name="pn' + p.index + '" maxlength="40" value="' + esc(p.name) + '"></label>'; }).join('') +
        '<label class="field"><span>Final of the pool winners</span><input class="input" name="cup" maxlength="40" value="' + esc(setup.cup) + '"></label>' +
        '<label class="field"><span>Final of the pool runners-up</span><input class="input" name="plate" maxlength="40" value="' + esc(setup.plate) + '"></label></div>' +
        (groups.length ? '<div class="grid">' + groups.map(function (g) {
          var cur = setup.pools[0].groupIds.indexOf(g.id) >= 0 ? 0 : setup.pools[1].groupIds.indexOf(g.id) >= 0 ? 1 : '';
          return '<label class="field"><span>' + esc(g.name) + '</span><select class="input" name="pg_' + esc(g.id) + '"' + (exist ? ' disabled' : '') + '>' + setup.pools.map(function (p) { return '<option value="' + p.index + '"' + (cur === p.index ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label>';
        }).join('') + '</div>' : UI.banner('Create the groups first.')) +
        '<button class="btn small" type="submit">Save</button></form></details>';
    }
    html += setup.pools.map(function (p) {
      var q = E.poolQualifiers(s, tid, p.index), played = E.drawMatches(s, tid, p.key).some(function (m) { return E.isPlayed(m) || E.isLive(m); });
      var gnames = p.groupIds.map(function (id) { var g = E.groupById(s, id); return g ? g.name : ''; }).join(', ');
      var pick = q.chosen || q.suggested;
      function sel(name, val) { return '<select class="input" name="' + name + '" required><option value="">Choose a team</option>' + q.teams.map(function (r) { return '<option value="' + esc(r.teamId) + '"' + (r.teamId === val ? ' selected' : '') + '>' + esc(r.name) + ' (' + (r.groupPosition === 1 ? '1st' : r.groupPosition === 2 ? '2nd' : r.groupPosition + 'th') + ' ' + esc(r.group) + ')</option>'; }).join('') + '</select>'; }
      return '<div class="card stack-s"><div class="row between wrap"><h3>' + esc(p.name) + '</h3>' + (q.generated ? UI.pill('Bracket created', 'gold') : q.ready ? UI.pill('Groups finished') : UI.pill('Groups in progress')) + '</div>' +
        '<p class="muted small">Groups: ' + esc(gnames) + '. Qualified: the winner of every group and the best runner-up.</p>' +
        (q.teams.length ? '<ol class="muted small">' + q.teams.map(function (r) { return '<li>' + esc(r.name) + ' · ' + esc(r.group) + ' · ' + (r.groupPosition === 1 ? '1st' : '2nd') + ' · ' + r.matchPoints + ' pts</li>'; }).join('') + '</ol>' : '') +
        (ro ? '' : q.teams.length === 4 ? '<form class="stack-s" data-form="pool-gen"><input type="hidden" name="tid" value="' + esc(tid) + '"><input type="hidden" name="pool" value="' + p.index + '">' +
          '<div class="grid"><div class="field"><span>Semi Final 1</span>' + sel('a1', pick && pick[0] && pick[0][0]) + sel('a2', pick && pick[0] && pick[0][1]) + '</div>' +
          '<div class="field"><span>Semi Final 2</span>' + sel('b1', pick && pick[1] && pick[1][0]) + sel('b2', pick && pick[1] && pick[1][1]) + '</div></div>' +
          '<p class="muted small">No automatic pairing is enforced; the first choice is only a suggestion (1st vs 4th, 2nd vs 3rd).</p>' +
          '<button class="btn" type="submit"' + (!q.ready || played ? ' disabled' : '') + '>' + (q.generated ? 'Re-create ' : 'Create ') + esc(p.name) + ' bracket</button>' + (!q.ready ? '<span class="muted small"> Available when every match of its groups has a result.</span>' : '') + '</form>' : UI.banner(p.name + ' needs four qualified teams.')) + '</div>';
    }).join('');
    var kinds = ['POOL1', 'POOL2', 'MAIN', 'PLATE'].filter(function (k) { return E.drawMatches(s, tid, k).length; });
    if (kinds.length) {
      var dsel = UI.drawSelector(s, tid, kinds);
      html += dsel.html + UI.brackets(s, tid, null, '', dsel.kind) + UI.koFixtures(s, tid, dsel.kind, { editable: function (m) { return !ro && E.isReady(m); } }) + (ro ? '' : recorderCard(s, t, dsel.kind));
    }
    return html;
  }
  F['pool-config'] = function (form, d) {
    var gs = E.groupsOf(s_(), d.tid), pools = [0, 1].map(function (i) { return { name: d['pn' + i], groupIds: [] }; });
    gs.forEach(function (g) { var v = d['pg_' + g.id]; if (v === '0' || v === '1') pools[Number(v)].groupIds.push(g.id); });
    var args = { tid: d.tid, cup: d.cup, plate: d.plate, pools: pools };
    if (E.drawMatches(S.state, d.tid, 'POOL1').length || E.drawMatches(S.state, d.tid, 'POOL2').length) args.pools = [{ name: d.pn0 }, { name: d.pn1 }];
    return S.act('savePoolConfig', args).then(function (r) { done(r, 'Saved.'); });
  };
  F['pool-gen'] = function (form, d) {
    return S.act('generatePool', { tid: d.tid, pool: Number(d.pool), pairs: [[d.a1, d.a2], [d.b1, d.b2]] }).then(function (r) { done(r, 'Bracket created. The pool winner goes to the CUP / MAIN FINAL, the runner-up to the PLATE FINAL.'); });
  };
  function s_() { return S.state; }
  function drawsTab(s, t) {
    if (E.isMini(t)) return miniBracketTab(s, t);
    if (E.isAmericano(t)) return amDrawsTab(s, t);
    if (E.isSpecialFormat(t)) return specialTab(s, t);
    var tid = t.id, am = false, plan = E.drawPlan(s, tid, am ? methodOf(t) : undefined);
    var ro = E.isClosed(t), started = E.drawStarted ? E.drawStarted(s, tid) : false;
    var html = UI.sectionHead('Knockout draws') + '<p class="muted">Set at creation: <b>' + esc(E.DRAW_OPTION_LABEL[E.drawOptionOf(t)]) + '</b>. ' + (am ? esc(E.DRAW_METHOD_HELP[plan.method]) + ' Players are listed best first.' : 'Each group is ranked by its table: Points (win 3, draw 1, loss 0), then Games Per Match, then total games won, then the head-to-head result. The top 50% of every group go to the Main Draw and the rest to the Plate Draw, unless you set a bracket map below.') + '</p>' +
      (am && !ro ? methodSelect(s, t, plan, started) : '');
    var mapHtml = !am && !ro ? aiDrawSection(s, t) + ((aiMode[t.id] || 'SETTINGS') === 'AI' ? '' : bracketMapEditor(s, t)) : '';
    if (!plan.ready && !ro) return html + mapHtml + (plan.mapped && plan.kinds.some(function (k) { return plan.mapped[k]; }) ? '<div class="grid">' + plan.kinds.filter(function (k) { return plan.mapped[k]; }).map(function (k) { return mappedCard(s, t, k); }).join('') + '</div>' : '') + UI.banner('Every group match needs a result before the draws can be created.');
    html += mapHtml;
    var blocked = false;
    var dsel = UI.drawSelector(s, tid, plan.kinds), kinds = plan.kinds.length > 1 ? [dsel.kind] : plan.kinds;      // v26am: Main / Plate knockout selector
    html += dsel.html;
    if (plan.kinds.length > 1 && !ro && !blocked) {
      var anyPlayed = plan.kinds.some(function (k) { return E.drawMatches(s, tid, k).some(function (m) { return (E.isPlayed(m) && !E.isBye(m)) || E.isLive(m); }); });
      if (!anyPlayed) html += '<div class="card"><button class="btn block" data-act="draw-both" data-id="' + esc(tid) + '" data-has="' + (plan.kinds.some(function (k) { return plan.existing[k]; }) ? '1' : '') + '">' + (plan.kinds.some(function (k) { return plan.existing[k]; }) ? 'Redraw both automatically' : 'Create Main &amp; Plate draws automatically') + '</button></div>';
    }
    if (!ro && !blocked) html += '<div class="grid">' + kinds.map(function (k) { return plan.mapped && plan.mapped[k] ? mappedCard(s, t, k) : drawCard(s, t, plan, k); }).join('') + '</div>';
    var shown = kinds.filter(function (k) { return E.drawMatches(s, tid, k).length; });
    if (shown.length && !ro) {
      html += UI.sectionHead('Adjust the draw');
      shown.forEach(function (k) { html += (am ? repairCard(s, t, k) : '') + reassignCard(s, t, k); });
      html += scheduleCard(s, t, shown);
      shown.forEach(function (k) { html += recorderCard(s, t, k); });
    }
    if (shown.length) {
      html += UI.sectionHead('Brackets') + UI.brackets(s, tid, null, '', kinds.length === 1 ? kinds[0] : '') + UI.sectionHead('Knockout matches');
      shown.forEach(function (k) {
        E.KO_STAGES.forEach(function (st) {
          var ms = E.matchesOfStage(s, tid, st, k).filter(function (m) { return !E.isBye(m); });
          if (ms.length) html += '<h3 style="margin:14px 0 8px">' + esc(E.DRAW_LABEL[k] + ' · ' + E.MATCH_STAGE_LABEL[st]) + '</h3><div class="card flat">' + ms.map(function (m) { return UI.matchRow(s, m, { editable: !ro && E.isReady(m) }); }).join('') + '</div>';
        });
      });
      if (!ro) html += '<p class="muted small">Enter a result and the winner moves to the next round automatically. A knockout match needs a winner.</p>';
    }
    return html;
  }
  F.draw = function (form, d) {
    var kind = form.dataset.kind, count = Number(form.dataset.count), manual = d._submitter === 'manual', plan = E.drawPlan(S.state, d.tid);
    var args = { tid: d.tid, kind: kind }, i, tt = E.tournamentById(S.state, d.tid);
    if (tt && E.isAmericano(tt)) args.method = methodOf(tt);
    if (manual) {
      if (plan.individual) {
        args.pairs = [];
        for (i = 0; i < count; i++) {
          if (!d['p' + i + 'a'] || !d['p' + i + 'b']) { UI.toast('Choose both players of every pair.', true); return; }
          args.pairs.push([d['p' + i + 'a'], d['p' + i + 'b']]);
        }
      } else {
        args.order = [];
        for (i = 0; i < count; i++) {
          if (!d['s' + i]) { UI.toast('Place all ' + count + ' teams first.', true); return; }
          args.order.push(d['s' + i]);
        }
      }
    }
    if (form.dataset.exists && !window.confirm('Redrawing replaces this bracket. Continue?')) return;
    return S.act('generateDraw', args).then(function (r) { done(r, E.DRAW_LABEL[kind] + ' is published.'); });
  };
  A['draw-both'] = function (el) {
    if (el.dataset.has && !window.confirm('Redrawing replaces the brackets. Continue?')) return;
    el.disabled = true;
    S.act('generateDraw', { tid: el.dataset.id, kind: 'BOTH', method: (function () { var tt = E.tournamentById(S.state, el.dataset.id); return tt && E.isAmericano(tt) ? methodOf(tt) : undefined; })() }).then(function (r) { el.disabled = false; done(r, 'Main and Plate draws are published.'); });
  };

  // ---------------------------------------------------------- gallery admin
  /* v25: the upload form has only the pictures (one album per tournament). Supabase: the server stores them in the
   * "tournament-gallery" bucket, folder = tournament name. Google Sheet mode cannot hold files, so it still takes links. */
  var pendingPhotos = [];
  function uploadPreview() {
    var host = document.getElementById('gal-preview'), btn = document.getElementById('gal-submit');
    if (host) host.innerHTML = pendingPhotos.map(function (u, i) { return '<span class="gal-thumb"><img src="' + esc(UI.safeImg(u)) + '" alt="Selected photo ' + (i + 1) + '"><button type="button" data-act="gal-unpick" data-i="' + i + '" aria-label="Remove photo ' + (i + 1) + '">&times;</button></span>'; }).join('');
    if (btn) { btn.disabled = !pendingPhotos.length; btn.textContent = pendingPhotos.length ? 'Upload ' + pendingPhotos.length + (pendingPhotos.length === 1 ? ' photo' : ' photos') : 'Upload photos'; }
  }
  C['gal-pick'] = function (el) {
    var files = Array.prototype.slice.call(el.files || []), max = S.mode === 'demo' ? 900 : 1600, q = S.mode === 'demo' ? 0.7 : 0.85;
    if (!files.length) return;
    if (pendingPhotos.length + files.length > 30) { UI.toast('Upload up to 30 photos at a time.', true); el.value = ''; return; }
    el.disabled = true;
    files.reduce(function (chain, f) {
      return chain.then(function () { return UI.readImage(f, max, q).then(function (u) { pendingPhotos.push(u); uploadPreview(); }, function (e) { UI.toast(f.name + ': ' + e.message, true); }); });
    }, Promise.resolve()).then(function () { el.disabled = false; el.value = ''; });
  };
  A['gal-unpick'] = function (el) { pendingPhotos.splice(Number(el.dataset.i), 1); uploadPreview(); };
  V.coach_gallery = function () {
    var s = S.state, tid = UI.route.parts[2], t = E.tournamentById(s, tid);
    if (!t) return UI.back('#/coach', 'Tournaments') + UI.empty('Tournament not found', 'It may have been removed.');
    var sheets = S.mode === 'sheets';
    setTimeout(uploadPreview, 0);
    return '<div class="stack">' + UI.back('#/coach/t/' + tid, t.name) + '<h1>Gallery</h1>' +
      (sheets
        ? '<form class="card" data-form="media-add"><input type="hidden" name="tid" value="' + esc(tid) + '"><div class="form-grid"><label class="field full"><span>Image link</span><input class="input" name="uri" type="url" placeholder="https://" required></label><button class="btn block full" type="submit">Add photo</button></div></form>'
        : '<form class="card stack-s" data-form="media-upload"><input type="hidden" name="tid" value="' + esc(tid) + '">' +
          '<label class="field"><span>Photos</span><input class="input" type="file" accept="image/jpeg,image/png,image/webp" multiple data-change="gal-pick" aria-label="Choose photos to upload"></label>' +
          '<div class="gal-preview" id="gal-preview"></div>' +
          '<button class="btn block" id="gal-submit" type="submit" disabled>Upload photos</button></form>') +
      UI.galleryHtml(s, tid, true) + '</div>';
  };
  F['media-add'] = function (form, d) {
    return S.act('addMedia', { tid: d.tid, uri: d.uri }).then(function (r) { done(r, 'Photo added.'); });
  };
  F['media-upload'] = function (form, d) {
    var list = pendingPhotos.slice(), ok = 0, btn = document.getElementById('gal-submit');
    if (!list.length) { UI.toast('Choose at least one photo.', true); return; }
    if (btn) btn.disabled = true;
    return list.reduce(function (chain, u, i) {
      return chain.then(function (stop) {
        if (stop) return stop;
        if (btn) btn.textContent = 'Uploading ' + (i + 1) + ' of ' + list.length + '…';
        return S.act('addMedia', { tid: d.tid, uri: u }).then(function (r) {
          if (r.ok) { ok++; pendingPhotos.splice(pendingPhotos.indexOf(u), 1); return false; }
          UI.toast(r.error, true); return true;
        });
      });
    }, Promise.resolve(false)).then(function () {
      if (ok) UI.toast(ok === 1 ? 'Photo uploaded.' : ok + ' photos uploaded.');
      UI.render(true);
    });
  };
  A['delete-media'] = function (el) {
    if (!window.confirm('Delete this photo?')) return;
    S.act('deleteMedia', { id: el.dataset.id }).then(function (r) { done(r, 'Photo deleted.'); });
  };

  // ------------------------------------------------ v26av: registration approval, test players
  var regTab = 'PENDING', playerView = 'REAL', pickSource = 'REAL';
  function statusPill(p) {
    if (E.isTestPlayer(p)) return UI.pill('Test player', 'gold');
    var st = E.approvalOf(p);
    return st === 'PENDING' ? UI.pill('Pending', 'warn') : st === 'REJECTED' ? UI.pill('Rejected', 'bad') : '';
  }
  function viewBar(cur, act, labels) {
    return '<div class="row wrap gap-s" role="group" aria-label="Filter">' + labels.map(function (x) {
      return '<button type="button" class="btn small ' + (cur === x[0] ? 'gold' : 'ghost') + '" data-act="' + act + '" data-v="' + x[0] + '" aria-pressed="' + (cur === x[0]) + '">' + esc(x[1]) + '</button>';
    }).join('') + '</div>';
  }
  /** Player Source for adding teams: registered players (default) or the hidden test players. Normal users never get this switch, and the server ignores it for them. */
  function sourceBar() {
    return viewBar(pickSource, 'pick-source', [['REAL', 'Search Registered Players'], ['TEST', 'Search Test Players']]);
  }
  A['pick-source'] = function (el) { pickSource = el.dataset.v === 'TEST' ? 'TEST' : 'REAL'; UI.render(true); };
  A['player-view'] = function (el) { playerView = ['REAL', 'TEST', 'ALL'].indexOf(el.dataset.v) >= 0 ? el.dataset.v : 'REAL'; UI.render(true); };
  A['reg-tab'] = function (el) { regTab = ['PENDING', 'APPROVED', 'REJECTED'].indexOf(el.dataset.v) >= 0 ? el.dataset.v : 'PENDING'; UI.render(true); };
  A['reg-approve'] = function (el) {
    var p = E.playerById(S.state, el.dataset.id); el.disabled = true;
    S.act('approveRegistration', { playerId: el.dataset.id }).then(function (r) { el.disabled = false; done(r, (p ? E.fullName(p) : 'The player') + ' is approved and can log in now.'); });
  };
  A['reg-reject'] = function (el) {
    var p = E.playerById(S.state, el.dataset.id);
    if (!p || !window.confirm('Reject the registration of ' + E.fullName(p) + '? They will not be able to log in. You can still approve them later.')) return;
    el.disabled = true;
    S.act('rejectRegistration', { playerId: p.id }).then(function (r) { el.disabled = false; done(r, E.fullName(p) + ' was rejected.'); });
  };
  function regActions(p) {
    var st = E.approvalOf(p), id = esc(p.id);
    return (st !== 'APPROVED' ? '<button class="btn small" data-act="reg-approve" data-id="' + id + '">Approve</button>' : '') +
      (st === 'PENDING' ? '<button class="btn danger small" data-act="reg-reject" data-id="' + id + '">Reject</button>' : '');
  }
  UI.registrationButtons = function (p) {      // used by the organizer alert for a new registration
    return p ? regActions(p) + '<button class="btn ghost small" data-act="profile" data-id="' + esc(p.id) + '">Open Profile</button>' : '';
  };
  V.coach_registrations = function () {
    var s = S.state, st = E.registrationStats(s);
    var list = E.registrationRequests(s, regTab); if (regTab === 'APPROVED') list = list.slice().reverse(); list = list.slice(0, 100);
    var log = (s.approvalLog || []).slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; }).slice(0, 30);
    return '<div class="stack"><h1>Registration requests</h1>' +
      '<div class="stats">' + tile('Pending Requests', st.pending) + tile('Approved Players', st.approved) + tile('Rejected Players', st.rejected) + '</div>' +
      viewBar(regTab, 'reg-tab', [['PENDING', 'Pending (' + st.pending + ')'], ['APPROVED', 'Approved (' + st.approved + ')'], ['REJECTED', 'Rejected (' + st.rejected + ')']]) +
      (list.length ? '<div class="card flat">' + list.map(function (p) {
        return '<div class="pick" style="cursor:default;flex-wrap:wrap"><span class="grow"><b>' + esc(E.fullName(p)) + '</b> ' + statusPill(p) +
          '<br><span class="muted small">' + esc(p.email || 'No email') + ' · ' + esc(p.phone || 'No phone') + ' · registered ' + esc(p.joinedOn || '') + '</span></span>' + regActions(p) +
          '<details style="flex-basis:100%"><summary class="muted small" style="cursor:pointer">View Details</summary><p class="small">' +
          'Username: @' + esc(p.username) + '<br>Gender: ' + esc(E.GENDER_LABEL[p.gender] || p.gender || '') + ' · Level: ' + esc(E.LEVEL_LABEL[p.level] || p.level || '') + ' · Side: ' + esc(E.SIDE_LABEL[p.preferredSide] || '') +
          '<br>Address: ' + esc(p.address || '') + (p.approved_at ? '<br>Approved: ' + esc(p.approved_at.replace('T', ' ').slice(0, 16)) : '') + '</p></details></div>';
      }).join('') + '</div>' : UI.empty(regTab === 'PENDING' ? 'No pending requests' : 'Nobody here', regTab === 'PENDING' ? 'New registrations wait here until you approve them.' : '')) +
      UI.sectionHead('Approval history') + (log.length ? '<div class="card flat">' + log.map(function (x) {
        return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(x.playerName) + '</b> ' + UI.pill(x.action === 'APPROVED' ? 'Approved' : 'Rejected', x.action === 'APPROVED' ? 'ok' : 'bad') +
          '<br><span class="muted small">by ' + esc(x.organizerName || 'organizer') + ' · ' + esc(String(x.at).replace('T', ' ').slice(0, 16)) + ' UTC</span></span></div>';
      }).join('') + '</div>' : '<p class="muted small">No approvals or rejections yet.</p>') + '</div>';
  };

  // ---------------------------------------------------------------- alerts
  V.coach_alerts = function () {
    var s = S.state, list = E.adminAlerts(s);
    if (alertsUnreadSeen === null) {
      alertsUnreadSeen = {}; list.forEach(function (a) { if (!a.isRead) alertsUnreadSeen[a.id] = true; });
      if (Object.keys(alertsUnreadSeen).length) setTimeout(function () { S.act('markAdminAlertsRead', {}); }, 600);
    }
    return '<div class="stack"><h1>Tournament alerts</h1>' + UI.alertList(list, alertsUnreadSeen, true) + '</div>';
  };
  UI.resetCoachAlertsSeen = function () { alertsUnreadSeen = null; };

  // ------------------------------------------------------------ organizers
  function roleLabel(r) { return r === 'admin' ? 'Admin' : r === 'organizer' ? 'Organizer' : 'Player'; }
  V.coach_organizers = function () {
    var s = S.state, isAdmin = S.role() === 'admin';
    var orgs = s.players.filter(function (p) { return E.isOrganizerRole(p.role); }).sort(byName);
    var regular = s.players.filter(function (p) { return p.role === 'player' && E.playerListable(p, 'organizer', 'REAL'); }).sort(byName);
    return '<div class="stack"><div class="row between wrap"><h1>Organizers</h1><span class="muted">' + orgs.length + ' with organizer access</span></div>' +
      UI.sectionHead('Add organizer') +
      '<p class="muted small">Search the registered players and promote one to organizer. Only people who already have an account can be added.</p>' +
      '<label class="field"><span class="sr">Search registered players</span><input class="input" type="search" placeholder="Search by name or username" data-input="filter-players" autocomplete="off"></label>' + UI.playerFilterBar() +
      '<div class="card flat" id="player-list">' + (regular.length ? regular.map(function (p) {
        return '<div class="pick" style="cursor:default" data-search="' + esc((E.fullName(p) + ' ' + p.username).toLowerCase()) + '"' + UI.playerAttrs(p) + '>'+UI.avatar(p,'sm')+'<span class="grow"><b>' + UI.profileLink(p) + '</b> <span class="muted small">@' + esc(p.username) + '</span><br><span class="muted small">' + esc(E.LEVEL_LABEL[p.level]) + (p.address ? ', ' + esc(p.address) : '') + '</span></span><button class="btn small" data-act="make-organizer" data-id="' + esc(p.id) + '">Make organizer</button></div>';
      }).join('') + '<p class="banner" id="no-match" style="display:none">No registered player matches that search.</p>' : '<div class="banner">Every registered player is already an organizer.</div>') + '</div>' +
      UI.sectionHead('Current organizers') +
      '<div class="card flat">' + orgs.map(function (p) {
        var me = S.session && p.id === S.session.userId;
        return '<div class="pick" style="cursor:default"><span class="grow"><b>' + UI.profileLink(p) + '</b> <span class="muted small">@' + esc(p.username) + '</span></span>' + UI.pill(roleLabel(p.role), p.role === 'admin' ? 'gold' : '') +
          (isAdmin && p.role === 'organizer' ? '<button class="btn danger small" data-act="remove-organizer" data-id="' + esc(p.id) + '">Remove</button>' : '') + (me ? UI.pill('You') : '') + '</div>';
      }).join('') + '</div>' + (isAdmin ? '' : '<p class="muted small">Only an admin can remove an organizer.</p>') + '</div>';
  };
  A['make-organizer'] = function (el) {
    var p = E.playerById(S.state, el.dataset.id);
    if (!p || !window.confirm('Give ' + E.fullName(p) + ' organizer access? They will be able to create tournaments, generate matches and enter scores.')) return;
    el.disabled = true;
    S.act('addOrganizer', { playerId: p.id }).then(function (r) { el.disabled = false; done(r, E.fullName(p) + ' is now an organizer.'); });
  };
  A['remove-organizer'] = function (el) {
    var p = E.playerById(S.state, el.dataset.id);
    if (!p || !window.confirm('Remove organizer access from ' + E.fullName(p) + '?')) return;
    S.act('removeOrganizer', { playerId: p.id }).then(function (r) { done(r, E.fullName(p) + ' is a player again.'); });
  };

  // --------------------------------------------------------------- players
  function resPill(p) { return p.role === 'player' ? ' ' + UI.residencyTag(p) : ''; }
  C['residency'] = function (el) {
    var on = el.checked, p = E.playerById(S.state, el.dataset.id);
    S.act('setResidency', { playerId: el.dataset.id, value: on }).then(function (r) {
      if (!r.ok) { el.checked = !on; UI.toast(r.error, true); return; }
      UI.toast((p ? E.fullName(p) : 'The player') + (on ? ' is now a JVT resident.' : ' is now Non JVT (limited access).')); UI.render(true);
    });
  };
  V.coach_players = function () {
    var s = S.state, list = s.players.filter(function (p) { return playerView === 'ALL' || (playerView === 'TEST') === E.isTestPlayer(p); }).sort(byName);      // v26av: Show Real / Test / All Players
    return '<div class="stack"><div class="row between wrap"><h1>Players</h1><span class="muted">' + list.length + ' accounts</span></div>' + viewBar(playerView, 'player-view', [['REAL', 'Show Real Players'], ['TEST', 'Show Test Players'], ['ALL', 'Show All Players']]) +
      '<div class="row wrap"><button class="btn" data-act="export-players" data-tid="">Export Registered Players</button><span class="muted small">Excel (.xlsx): name, phone, ranking, level, picture link, tournaments.</span></div>' +
      '<label class="field"><span class="sr">Search players</span><input class="input" type="search" placeholder="Search by name or username" data-input="filter-players"></label>' + UI.playerFilterBar() +
      '<div class="card flat" id="player-list">' + (list.length ? list.map(function (p) {
        return '<form class="pick" style="cursor:default;flex-wrap:wrap" data-form="reset-pw" data-search="' + esc((E.fullName(p) + ' ' + p.username).toLowerCase()) + '"' + UI.playerAttrs(p) + '><input type="hidden" name="id" value="' + esc(p.id) + '">' +
          UI.avatar(p, 'sm') + '<span class="grow"><b>' + UI.profileLink(p) + '</b> <span class="muted small">@' + esc(p.username) + '</span> ' + (p.role !== 'player' ? UI.pill(roleLabel(p.role), 'gold') : '') + ' ' + statusPill(p) + (E.approvalOf(p) !== 'APPROVED' && !E.isTestPlayer(p) ? ' ' + regActions(p) : '') + ' ' + rankPill(p) + resPill(p) + UI.waIcon(p.phone, E.fullName(p)) + '<br><span class="muted small">' + esc(E.LEVEL_LABEL[p.level]) + (p.preferredSide ? ', ' + esc(E.SIDE_LABEL[p.preferredSide]) + ' side' : '') + (p.phone ? ', ' + esc(p.phone) : '') + (p.address ? ', ' + esc(p.address) : '') + '</span></span>' +
          (p.role === 'player' ? '<button class="btn ' + (p.blocked ? '' : 'ghost ') + 'small" type="button" data-act="block-player" data-id="' + esc(p.id) + '" aria-label="' + (p.blocked ? 'Unblock ' : 'Block ') + esc(E.fullName(p)) + '">' + (p.blocked ? 'Unblock' : 'Block Player') + '</button>' : '') +
          (p.role === 'player' ? '<label class="res-switch" title="JVT resident: full access. Off = limited access (Dashboard, History, own tournaments, My Games, Settings)."><span class="switch"><input type="checkbox" data-change="residency" data-id="' + esc(p.id) + '"' + (E.isJvtResident(p) ? ' checked' : '') + ' aria-label="Residency of ' + esc(E.fullName(p)) + ': JVT Resident or Non-JVT"><i></i></span><span class="small res-label">' + (E.isJvtResident(p) ? 'JVT Resident' : 'Non-JVT Resident') + '</span></label>' : '') +
          '<input class="input" style="width:150px" name="password" type="text" placeholder="New password" aria-label="New password for ' + esc(E.fullName(p)) + '" minlength="6" required autocomplete="off"><button class="btn ghost small" type="submit">Reset</button><button class="btn ghost small" type="button" data-act="email-pw" data-id="' + esc(p.id) + '" title="Email a new temporary password to the address on the profile">Email new password</button></form>';
      }).join('') : '<div class="banner">' + (playerView === 'TEST' ? 'No test players. Run supabase/38_seed_test_players.sql.' : 'No players have registered yet.') + '</div>') + '</div></div>';
  };
  A['block-player'] = function (el) {
    var p = E.playerById(S.state, el.dataset.id); if (!p) return;
    var block = !p.blocked;
    if (block && !window.confirm('Block ' + E.fullName(p) + '? They will not be able to log in, register for anything or be chosen as a partner until you unblock them.')) return;
    el.disabled = true;
    S.act('setPlayerBlocked', { playerId: p.id, blocked: block }).then(function (r) { el.disabled = false; done(r, E.fullName(p) + (block ? ' is blocked.' : ' is unblocked.')); });
  };
  A['email-pw'] = function (el) {
    el.disabled = true;
    S.sendPasswordEmail(el.dataset.id).then(function (r) {
      el.disabled = false;
      if (!r.ok) { UI.toast(r.error, true); return; }
      UI.toast(r.demoPassword ? 'Demo mode: no email is sent. New password: ' + r.demoPassword : 'New password emailed to ' + r.sentTo + '.');
    });
  };
  F['reset-pw'] = function (form, d) {
    return S.resetPassword(d.id, d.password).then(function (r) { if (done(r, 'Password reset. Share it with the player.', false)) form.reset(); });
  };

  // ------------------------------------------------------------ connection
  V.connect = function () {
    var sheets = S.mode === 'sheets', sb = S.mode === 'supabase', remote = sheets || sb, org = S.session && S.isOrganizer();
    return '<div class="narrow stack">' + UI.back(S.session ? '#/coach' : '#/login', S.session ? 'Back' : 'Sign in') + '<h1>Connection</h1>' +
      '<div class="card">' + UI.kv('Data is stored in', sb ? 'Your Supabase project' : sheets ? 'Your Google Sheet' : 'This browser (demo)') +
      (sb ? UI.kv('Project', '<code>' + esc(S.supabaseUrl) + '</code>') : '') +
      (sheets ? UI.kv('Web app link', '<code>' + esc(S.sheetsUrl.length > 48 ? S.sheetsUrl.slice(0, 45) + '...' : S.sheetsUrl) + '</code>') : '') +
      (S.lastSync && remote ? UI.kv('Last sync', esc(S.lastSync.toLocaleTimeString())) : '') + '</div>' +
      (sb ? '' : '<form class="card stack" data-form="connect"><label class="field"><span>Google Apps Script web app link</span><input class="input" name="url" type="url" required placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(S.sheetsUrl) + '"></label>' +
      '<button class="btn" type="submit">Test and connect</button></form>') +
      (remote ? '<div class="row wrap">' + (sb ? '' : '<button class="btn ghost" data-act="use-demo">Switch to demo mode</button>') + (org ? '<button class="btn ghost" data-act="seed-sheet">Load sample data into the sheet</button>' : '') + '</div>' +
        (org ? '<p class="muted small">Loading sample data replaces the tournaments in the sheet with the demo ones and adds the demo players. Admins stay.</p>' : '') :
        '<div class="row wrap"><button class="btn ghost" data-act="reset-demo">Reset demo data</button></div>') +
      (sb ? '<p class="muted small">The Supabase project is set in <code>js/config.js</code>. See MIGRATION.md for setup.</p>' : UI.sectionHead('Set up the Google Sheet') +
      '<ol class="steps"><li><span>Create a new Google Sheet. Open <b>Extensions</b>, then <b>Apps Script</b>.</span></li>' +
      '<li><span>Replace the editor contents with the file <code>apps-script/Code.gs</code> from this project. Set <code>ADMIN_USERNAME</code> and <code>ADMIN_PASSWORD</code> at the top.</span></li>' +
      '<li><span>Choose the function <code>setup</code> and press <b>Run</b>. Accept the permissions.</span></li>' +
      '<li><span>Press <b>Deploy</b>, then <b>New deployment</b>, type <b>Web app</b>. Execute as <b>Me</b>, access <b>Anyone</b>. Copy the link that ends in <code>/exec</code>.</span></li>' +
      '<li><span>Paste the link above, sign in as the admin, then choose <b>Load sample data</b> or start creating tournaments.</span></li></ol>') + '</div>';
  };
  F.connect = function (form, d) {
    return S.ping(d.url).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'The link did not respond as expected.', true); return; }
      S.useSheets(d.url);
      UI.toast(r.seeded ? 'Connected. Sign in to continue.' : 'Connected. The sheet is empty: sign in as admin to load sample data or add tournaments.');
      UI.go('#/login');
    });
  };
  A['use-demo'] = function () { S.useDemo(); UI.toast('Demo mode is on.'); UI.go('#/login'); };
  A['reset-demo'] = function () { if (window.confirm('Reset the demo data in this browser?')) { S.resetDemo(); UI.toast('Demo data reset.'); UI.render(true); } };
  A['seed-sheet'] = function (el) {
    if (!window.confirm('This replaces the tournaments in the sheet with the sample ones and adds the sample players. Continue?')) return;
    el.disabled = true;
    S.seedSheet().then(function (r) { el.disabled = false; done(r, 'Sample data loaded. Demo players use the password "' + (S.mode === 'supabase' ? 'padel123' : 'padel') + '".'); });
  };
})();
