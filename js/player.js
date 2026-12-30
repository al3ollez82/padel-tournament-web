/* Player-facing screens: sign in, register, dashboard, tournament (live, groups, matches, stats), enrol, gallery, alerts, profile. */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms;

  /** v26g: a non-JVT player can look at tournaments but cannot enroll; the organizer enrolls them. */
  function cannotEnroll() { return !!S.session && E.accessFor(S.state, S.session.userId).canEnroll === false; }
  var enrollPick = {};     // tournamentId -> partner player id
  var enrollDone = {};     // tournamentId -> true once enrolled in this visit
  var enrollError = {};    // tournamentId -> last enrolment error, shown on the page (e.g. wrong gender for the category)
  var alertsUnreadSeen = null;

  function uid() { return S.session && S.session.userId; }
  function tile(label, value) { return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>'; }
  function tiles(st) {
    // career: Matches, Wins, Losses, Sets won, Sets lost, Win rate first (every match counts: Create Match, tournaments, leagues)
    var list = st.setsWon !== undefined ?
      [tile('Matches', st.played), tile('Wins', st.wins), tile('Losses', st.losses), tile('Sets won', st.setsWon), tile('Sets lost', st.setsLost), tile('Win rate', st.winRate + '%'), tile('Ties', st.ties), tile('Titles', st.titles)] :
      [tile('Matches played', st.played), tile('Wins', st.wins), tile('Losses', st.losses), tile('Ties', st.ties), tile('Win rate', st.winRate + '%'), tile('Titles', st.titles)];
    if (st.gamesPlayed !== undefined) list = list.concat([tile('Games played', st.gamesPlayed), tile('Games won', st.gamesWon), tile('Games lost', st.gamesLost), tile('Leagues played', st.leagueParticipation || 0)]);
    return '<div class="stats">' + list.join('') + '</div>';
  }

  UI.statTiles = tiles;

  // ------------------------------------------------------------- sign in
  /** 26db (Ali's choice): upcoming tournaments for visitors, tournament facts only (no players). Read once per visit, then the page redraws. */
  var upcomingList = null, upcomingAsked = false;
  function upcoming() {
    if (!upcomingAsked && S.publicUpcoming) {
      upcomingAsked = true;
      S.publicUpcoming().then(function (r) { upcomingList = r && r.ok && Array.isArray(r.tournaments) ? r.tournaments : []; if (!S.session) UI.render(); });
    }
    if (!upcomingList || !upcomingList.length) return '';
    return '<section class="upcoming card" aria-labelledby="up-h"><h2 id="up-h">Upcoming tournaments</h2><ul>' + upcomingList.map(function (t) {
      var d = t.date ? new Date(t.date + 'T12:00:00') : null;
      var day = d && !isNaN(d) ? '<b>' + d.getDate() + '</b><span>' + d.toLocaleString('en', { month: 'short' }) + '</span>' : '<b>?</b><span>TBC</span>';
      var spots = !t.open ? 'Coming soon' : t.spotsLeft > 0 ? t.spotsLeft + (t.spotsLeft === 1 ? ' spot' : ' spots') + ' left' : t.waitingList ? 'Full · waiting list' : 'Full';
      var meta = [t.categoryLabel, t.typeLabel, t.levelLabel].filter(Boolean).join(' · ');
      return '<li><div class="up-date">' + day + '</div><div class="up-main"><b>' + esc(t.name) + '</b><span>' + esc(meta) + '</span>' +
        (t.location ? '<span>' + esc(t.location) + '</span>' : '') + '</div><span class="up-spots' + (t.open && t.spotsLeft > 0 ? ' is-open' : '') + '">' + esc(spots) + '</span></li>';
    }).join('') + '</ul><p class="small muted">Sign in or <a href="#/register">create an account</a> to enroll.</p></section>';
  }
  /** 26db: what the community offers, for visitors who are not signed in yet (no player data, the same for everyone). */
  function welcome() {
    var ic = UI.navIcon || function () { return ''; };
    var list = [['cup', 'Tournaments & leagues', 'Americano, group stage and season leagues'], ['live', 'Live scores', 'Follow every court as it is played'],
      ['podium', 'Rankings & stats', 'Your record, titles and win rate'], ['events', 'Events & marketplace', 'Team nights, and kit to buy, sell or give away']];
    return '<ul class="hero-feats" aria-label="What you get">' + list.map(function (x) {
      return '<li>' + ic(x[0]) + '<div><b>' + esc(x[1]) + '</b><span>' + esc(x[2]) + '</span></div></li>';
    }).join('') + '</ul>';
  }
  V.login = function () {
    var demo = S.mode === 'demo';
    var prefill = UI.route.query.username || '';
    return '<div class="hero">' + UI.courtSvg() + '<div class="inner"><div class="wordmark">' + esc(E.BRAND.toUpperCase()) + '</div>' +
      '<h1>Tournaments</h1><p class="muted">Enroll, follow your group, watch the scores live.</p>' + welcome() + '</div></div>' +
      '<div class="auth stack">' +
      '<form class="card stack" data-form="login" autocomplete="on"><h2>Sign in</h2>' + (UI.inviteBanner ? UI.inviteBanner('login') : '') +
      '<label class="field"><span>Username</span><input class="input" name="username" autocomplete="username" autocapitalize="none" required value="' + esc(prefill || (demo ? 'maya' : '')) + '"></label>' +
      '<label class="field"><span>Password</span><input class="input" name="password" type="password" autocomplete="current-password" required value="' + (demo && !prefill ? 'padel' : '') + '"></label>' +
      '<button class="btn block" type="submit">Sign in</button>' +
      '<div class="row between small"><a href="#/forgot">Forgot password?</a><a href="#/register">Create an account</a></div></form>' +
      upcoming() + UI.legalLinks() +
      (demo ? '<div class="card flat demo-note"><p class="muted small"><b>Demo mode.</b> Sample data stays in this browser. Try <code>maya</code> (player), <code>omark</code> (organizer) or <code>admin</code>. Players and the organizer use the password <code>padel</code>; the admin uses <code>admin</code>. Organizers and admins are taken to the organizer dashboard automatically.</p></div>' : '') +
      '</div>';
  };
  F.login = function (form, d) {
    return S.login(d.username, d.password).then(function (r) {
      if (!r.ok) { UI.toast(r.error, true); return; }
      var back = ''; try { back = sessionStorage.getItem('padel_return') || ''; sessionStorage.removeItem('padel_return'); } catch (e) { /* ignore */ }
      UI.go(/^#\/match\/[\w-]+$/.test(back) ? back : S.isOrganizer() ? '#/coach' : '#/home');
    });
  };

  V.forgot = function () {
    return '<div class="auth stack">' + UI.back('#/login', 'Sign in') + '<h1>Forgot password</h1>' +
      '<form class="card stack" data-form="forgot" autocomplete="on"><p>Enter your username. We email a <b>new temporary password</b> to the address saved in your profile.</p>' +
      '<label class="field"><span>Username</span><input class="input" name="username" autocomplete="username" autocapitalize="none" required></label>' +
      '<button class="btn block" type="submit">Email me a new password</button>' +
      '<p class="muted small">Passwords are stored scrambled, so we cannot read your old one back. After signing in, change the new one in Profile. No email address on your profile? Send your username to an organizer.</p></form></div>';
  };
  F.forgot = function (form, d) {
    return S.forgotPassword(d.username).then(function (r) {
      if (!r.ok) { UI.toast(r.error, true); return; }
      form.reset(); UI.toast(r.message || 'If that username has an email address on file, a new password was sent.');
    });
  };

  V.register = function () {
    return '<div class="auth stack">' + UI.back('#/login', 'Sign in') + '<h1>Create your account</h1>' + (UI.inviteBanner ? UI.inviteBanner('register') : '') +
      '<form class="card" data-form="register" autocomplete="on"><div class="form-grid">' +
      '<label class="field"><span>First name</span><input class="input" name="firstName" autocomplete="given-name" required></label>' +
      '<label class="field"><span>Last name</span><input class="input" name="lastName" autocomplete="family-name" required></label>' +
      '<label class="field"><span>Gender</span><select class="input" name="gender" required><option value="">Choose…</option>' + UI.options(E.GENDERS.map(function (g) { return [g, E.GENDER_LABEL[g]]; }), '') + '</select></label>' +
      '<label class="field"><span>Skill level</span>' + UI.levelSelect('level', '', { required: true, blank: true }) + '</label>' +
      '<label class="field"><span>Phone</span><input class="input" name="phone" type="tel" autocomplete="tel" required placeholder="e.g. +971 50 123 4567"></label>' +
      '<label class="field"><span>Address</span><input class="input" name="address" autocomplete="street-address" required placeholder="Area, city"></label>' +
      '<fieldset class="field full side-pick"><legend>Preferred side</legend>' +
      UI.sideChoices('preferredSide', '') + '</fieldset>' +
      '<label class="field full"><span>Username</span><input class="input" name="username" autocomplete="username" autocapitalize="none" required minlength="3"><small class="muted">At least 3 characters, no spaces</small></label>' +
      '<label class="field"><span>Password</span><input class="input" name="password" type="password" autocomplete="new-password" required minlength="6"><small class="hint-pw muted">At least 6 characters</small></label>' +
      '<label class="field"><span>Confirm password</span><input class="input" name="confirmPassword" type="password" autocomplete="new-password" required></label>' +
      UI.imagePicker('photoUrl', '', 'Profile picture (optional)', 'JPG or PNG. You can add or change it later from your profile.', 'round') +
      '<p class="small full muted">All fields are required except the profile picture.</p>' +
      UI.registerPrivacyFields() +
      '<button class="btn block full" type="submit">Create account</button></div></form>' + UI.legalLinks() + '</div>';
  };
  F.register = function (form, d) {
    return S.register(d).then(function (r) {
      if (!r.ok) { UI.toast(r.error, true); return; }
      UI.toast('Account created. Sign in to continue.');
      UI.go('#/login?username=' + encodeURIComponent(r.username || d.username));
    });
  };

  // ------------------------------------------------------ dashboard (home)
  function tournamentCard(s, t, userId) {
    var enrolled = E.isEnrolled(s, t.id, userId);
    var entries = E.isAmericano(t) ? E.enrolledPlayerIds(s, t.id).length : E.completeTeamsOf(s, t.id).length;
    var pct = Math.min(100, Math.round(entries * 100 / Math.max(t.capacity, 1)));
    var full = E.tournamentFull(s, t), waiting = E.isOnWaitlist(s, t.id, userId), canWait = !!t.waitingList && full;
    var noEnroll = cannotEnroll(), label = enrolled || waiting || noEnroll ? 'View tournament' : E.isOpenForEnrollment(t) ? (canWait ? 'Join waiting list' : 'Enroll') : 'View tournament';
    var href = !enrolled && !waiting && !noEnroll && E.isOpenForEnrollment(t) ? '#/enroll/' + t.id : '#/t/' + t.id;
    return '<article class="card tcard">' + UI.tournamentImage(t, 'tcard-img') + '<div class="row between"><h3>' + esc(t.name) + '</h3>' + (E.isClosed(t) ? '<span class="pill closed">Closed</span>' : UI.pill(E.statusLabel(t), E.isOpenForEnrollment(t) ? 'gold' : '')) + '</div>' +
      '<div class="meta"><span>' + UI.pill(E.categoryLabel(t), 'gold') + '</span><span>' + UI.pill(E.typeLabel(t)) + '</span><span>' + esc(E.LEVEL_LABEL[t.level]) + '</span><span>' + esc(E.longDay(t.date)) + '</span><span>' + esc(t.location) + '</span><span>Entry fee ' + esc(E.money(t.fees)) + '</span></div>' +
      '<div><div class="row between small muted"><span>Entries</span><span>' + entries + ' of ' + t.capacity + '</span></div><div class="meter" role="img" aria-label="' + entries + ' of ' + t.capacity + ' entries"><i style="width:' + pct + '%"></i></div></div>' +
      (enrolled ? '<div>' + UI.pill('You are in', 'ok') + '</div>' : waiting ? '<div>' + UI.pill('Waiting list #' + E.waitlistPosition(s, t.id, userId), 'gold') + '</div>' : (full && t.waitingList ? '<div>' + UI.pill('Full · waiting list open') + (E.waitlistOf(s, t.id).length ? ' <span class="muted small">' + E.waitlistOf(s, t.id).length + ' waiting</span>' : '') + '</div>' : '')) +
      '<a class="btn' + (label === 'Enroll' || label === 'Join waiting list' ? '' : ' ghost') + '" href="' + href + '">' + label + '</a></article>';
  }
  function dashMatch(d, withLive) {
    var when = d.date ? E.longDay(d.date) + (d.time ? ' at ' + d.time : '') : 'Time to be set';
    var score = d.homeScore != null && d.awayScore != null ? d.homeScore + ' – ' + d.awayScore : 'vs';
    return '<a class="card dmatch' + (d.status === 'LIVE' ? ' is-live' : '') + '" href="#/t/' + esc(d.tournamentId) + '?tab=live">' +
      '<div class="row between wrap"><span class="muted small">' + esc(d.tournamentName) + (d.groupName ? ' · ' + esc(d.groupName) : '') + (d.round ? ' · Round ' + d.round : '') + '</span>' + UI.statusPill({ status: d.status }) + '</div>' +
      '<div class="dm-score"><span>' + esc(d.partner ? 'You & ' + d.partner : 'You') + '</span><b>' + esc(score) + '</b><span>' + esc(d.opponents.join(' & ')) + '</span></div>' +
      '<div class="dm-meta"><span><b>Court</b> ' + esc(d.courtId ? d.court : 'to be set') + '</span><span><b>Time</b> ' + esc(when) + '</span><span><b>Opponents</b> ' + esc(d.opponents.join(', ') || 'TBD') + '</span></div></a>';
  }
  function achievementTiles(a) {
    return '<div class="stats ach">' + [
      tile('Times champion', a.titles),
      tile('Plate champion', a.plateTitles),
      tile('Best round reached', a.bestRoundLabel || 'Not yet')
    ].join('') + '</div>';
  }
  /** League matches of the running league day (generated): round, time slot, court, opponents and status, as cards. */
  function leagueMatchCards(s, id) {
    if (!UI.leagueForPlayers()) return '';
    var ok = S.isOrganizer() || E.leagueOpenForPlayer(s, id);
    if (!ok) return '';
    var list = E.leagueUpcomingMatches(s, id).filter(function (m) { return S.isOrganizer() || E.leagueCardsFor(s, id).some(function (c) { return c.id === m.leagueId && E.isPlayerLeague(c); }); });
    if (!list.length) return '';
    return UI.sectionHead('League matches', UI.pill(list[0].leagueName + ' · Week ' + list[0].weekNo, 'gold')) + '<div class="lm-grid">' + list.map(function (m) {
      var cls = m.status === 'FINISHED' ? 'ok' : m.status === 'LIVE' ? 'gold' : '';
      return '<article class="card lm-card' + (m.outcome === 'WIN' ? ' win' : m.outcome === 'LOSS' ? ' loss' : '') + '"><div class="row between wrap"><span class="rank-pill">Round ' + m.round + '</span>' + UI.pill(m.statusLabel, cls) + '</div>' +
        '<div class="lm-when"><b>' + esc(E.timeLabel(m.time)) + '</b><span class="muted small">' + esc(E.longDay(m.date)) + '</span></div>' +
        '<div class="lm-vs"><span>' + esc(m.partner ? 'You & ' + m.partner : 'You') + '</span><i>vs</i><span>' + esc(m.opponents.join(' & ')) + '</span></div>' +
        '<div class="row between wrap small muted"><span>' + esc(m.court) + ' · ' + esc(m.divisionName) + '</span>' + (m.score ? '<b class="lm-score">' + esc(m.score) + '</b>' : '') + '</div></article>';
    }).join('') + '</div>';
  }
  /** Small cards at the top of the dashboard: the active tournaments the player is in and the active leagues he plays in. Hidden when there are none. */
  function involvementCards(s, d, id, t) {
    var cards = (d.tournaments || []).map(function (x) {
      return '<a class="inv-card' + (t && x.id === t.id ? ' current' : '') + '" href="#/t/' + esc(x.id) + '">' + UI.tournamentImage(E.tournamentById(s, x.id), 'inv-img') + '<div class="inv-body"><span class="inv-kind">Tournament</span><b class="inv-name">' + esc(x.name) + '</b>' +
        '<span class="inv-line">' + esc(E.longDay(x.date)) + '</span><span class="inv-line">' + esc(x.categoryLabel) + '</span><span class="inv-state">' + UI.pill(x.status, 'gold') + '</span></div></a>';
    });
    if (UI.leagueForPlayers()) {
      E.leagueCardsFor(s, id).filter(function (l) { return S.isOrganizer() || E.isPlayerLeague(l); }).forEach(function (l) {
        cards.push('<a class="inv-card league" href="#/league?me=1&league=' + esc(l.id) + '">' + UI.tournamentImage({ name: l.name, imageUrl: l.imageUrl }, 'inv-img') + '<div class="inv-body"><span class="inv-kind">League</span><b class="inv-name">' + esc(l.name) + '</b>' +
          '<span class="inv-line">' + esc(l.date ? E.longDay(l.date) : '') + '</span><span class="inv-line">' + esc(l.categoryLabel) + ' · ' + esc(l.divisionName) + '</span><span class="inv-state">' + UI.pill(l.status, 'gold') + '</span></div></a>');
      });
    }
    // league cards open the player's own league view (organizers who play included)
    var upcoming = leagueMatchCards(s, id);
    return (cards.length ? '<section aria-label="My tournaments and leagues"><div class="inv-grid">' + cards.join('') + '</div></section>' : '') + upcoming;
  }
  /** v26r: every active (not closed) tournament, whether or not the player is enrolled or in a group. Closed ones never show here. */
  function activeTournamentsSection(s, id) {
    var ev = E.activeTournaments(s, { userId: id, role: S.role() }), out = '';
    [['active', 'Active tournaments'], ['coming', 'Coming tournaments']].forEach(function (x) {
      var list = ev[x[0]];
      if (list.length) out += UI.sectionHead(x[1], UI.pill(String(list.length))) + '<div class="grid">' + list.map(function (r) { return tournamentCard(s, E.tournamentById(s, r.id), id); }).join('') + '</div>';
    });
    return out + phaseLeagues(s, id, 'Active leagues', 'Coming leagues');
  }
  /** v26ab: leagues on the dashboard: only the active and the coming ones. Closed leagues are in History. */
  function phaseLeagues(s, id, activeTitle, comingTitle) {
    var lg = E.activeLeagues(s), mine = E.leagueCardsFor(s, id).map(function (l) { return l.id; }), out = '';
    [[lg.active, activeTitle], [lg.coming, comingTitle]].forEach(function (x) {
      if (x[0].length) out += UI.sectionHead(x[1], UI.pill(String(x[0].length))) + '<div class="grid lgrid">' + x[0].map(function (l) { return leagueTile(l, mine); }).join('') + '</div>';
    });
    return out;
  }
  /** v26r: the groups this user organizes (he enters their scores), in tournaments that are still open. */
  function organizerGroupCards(s, id) {
    var gs = E.groupOrganizerGroups(s, id), ks = E.koRecorderDraws(s, id);
    var koCards = ks.map(function (d) { return '<a class="inv-card current" href="#/t/' + esc(d.tournamentId) + '?tab=score"><div class="inv-body"><span class="inv-kind">Recorder</span><b class="inv-name">' + esc(d.label) + ' qualification round</b><span class="muted small">' + esc(d.tournamentName) + '</span></div></a>'; }).join('');
    if (!gs.length) return koCards ? '<section aria-label="Knockout rounds you record">' + UI.sectionHead('Knockout rounds you record') + '<div class="inv-grid">' + koCards + '</div></section>' : '';
    return '<section aria-label="Groups you organize">' + UI.sectionHead('Groups you organize') + '<div class="inv-grid">' + gs.map(function (g) {
      return '<a class="inv-card current" href="#/t/' + esc(g.tournamentId) + '?tab=score"><div class="inv-body"><span class="inv-kind">Group organizer</span><b class="inv-name">' + esc(g.groupName) + '</b><span class="inv-line">' + esc(g.tournamentName) + '</span><span class="inv-state">' + (g.canEdit ? UI.pill('Enter scores', 'gold') : UI.pill('View only', 'bad')) + '</span></div></a>';
    }).join('') + koCards + '</div></section>';
  }
  /** v26ay design D: the "Enter result" task card on Home for a group organizer or a knockout recorder:
   *  how many of their matches are waiting for a score, with one button to the score tab. Links only, no new rights. */
  function enterResultCard(s, id) {
    var gs = E.groupOrganizerGroups(s, id).filter(function (g) { return g.canEdit; }), ks = E.koRecorderDraws(s, id);
    if (!gs.length && !ks.length) return '';
    var waiting = 0, first = '';
    gs.forEach(function (g) {
      s.matches.forEach(function (m) { if (m.groupId === g.groupId && E.isReady(m) && !E.isPlayed(m) && !E.isBye(m)) { waiting++; if (!first) first = g.tournamentId; } });
    });
    var tid = first || (gs[0] && gs[0].tournamentId) || (ks[0] && ks[0].tournamentId);
    var what = gs.length ? gs.map(function (g) { return g.groupName; }).join(', ') : ks.map(function (k) { return k.label; }).join(', ');
    return '<a class="card act-card dark task-card" href="#/t/' + esc(tid) + '?tab=score"><span class="ac-top"><span class="ac-k">Enter result</span>' + (waiting ? '<span class="ac-n">' + waiting + '</span>' : '') + '</span>' +
      '<span class="ac-sub">' + esc((gs.length ? 'You organize ' : 'You record ') + what) + (waiting ? ' · ' + waiting + ' match' + (waiting === 1 ? '' : 'es') + ' waiting for a score' : '') + '</span><span class="btn gold block">Enter a score</span></a>';
  }
  /** v26ax design D: the "next match" card at the top of Home: the live match, else the next one, with one big button.
   *  v26az: drawn as a padel court, your side and the opponents either side of the net, the score on the net. */
  function nextUpCard(d) {
    var m = (d.live && d.live[0]) || (d.nextMatches && d.nextMatches[0]);
    if (!m) return '';
    var live = m.status === 'LIVE', when = m.date ? E.longDay(m.date) + (m.time ? ' · ' + m.time : '') : 'Time to be set';
    var score = live && m.homeScore != null && m.awayScore != null ? '<b class="nu-score">' + esc(m.homeScore + ' – ' + m.awayScore) + '</b>' : '';
    return '<section class="card next-up" aria-label="Your next match"><div class="row between wrap"><span class="nu-k">' + (live ? '<i class="blink"></i> Live now' : 'Your next match') + '</span><span class="nu-when">' + esc(when) + (m.courtId ? ' · ' + esc(m.court) : '') + '</span></div>' +
      '<div class="nu-court" aria-label="' + esc((m.partner ? 'You and ' + m.partner : 'You') + ' against ' + (m.opponents.join(' and ') || 'opponents to be set')) + '"><span class="nu-side mine">' + esc(m.partner ? 'You & ' + m.partner : 'You') + '</span><span class="nu-net">' + (score || '<b class="nu-score">vs</b>') + '</span><span class="nu-side">' + esc(m.opponents.join(' & ') || 'Opponents to be set') + '</span></div>' +
      '<p class="nu-meta">' + esc(m.tournamentName + (m.groupName ? ' · ' + m.groupName : '')) + '</p>' +
      '<a class="btn gold block" href="#/t/' + esc(m.tournamentId) + '?tab=live">Open match</a></section>';
  }
  /** The player dashboard: only the active tournament the player is enrolled in (a dropdown when there are several). */
  V.home = function () {
    var s = S.state, me = S.me(), id = uid();
    var d = S.dashboard(UI.route.query.tid || '');
    var t = d.tournament;
    var chips = (me && E.LEVEL_LABEL[me.level] ? ['Level ' + E.LEVEL_LABEL[me.level]] : []).concat(d.rankings.filter(function (r) { return r.myRank; }).map(function (r) { return '#' + r.myRank + ' in ' + r.groupName; }));
    var head = UI.dashHero({ player: d.player, me: me, career: d.stats, chips: chips, actions: UI.createMatchButton() });
    // 26dd: the numbers panel, then this tournament and the created matches side by side, then the trophies (js/dash.js)
    var ach = UI.dashNumbers(d.stats, id) + UI.dashTrophies(d.achievements) +
      (me && UI.matchDashboardSection ? UI.matchDashboardSection(me.id, d.tournamentStats ? UI.dashScope('This tournament', t.name, d.tournamentStats, 'Your results in ' + t.name + ' show here.') : '') : '');
    var inv = enterResultCard(s, id) + (UI.partnerRequestCards ? UI.partnerRequestCards() : '') + involvementCards(s, d, id, t) + organizerGroupCards(s, id);
    var active = activeTournamentsSection(s, id);
    var quick = UI.dashShortcuts();      // 26dd: shortcuts; the Marketplace tile (UI.marketHomeTile, JVT residents) is one of them
    var myEvents = UI.myEventsSection ? UI.myEventsSection() : '';      // v26bx: published events the player is enrolled in
    if (!t) {
      return '<div class="stack dash">' + head + quick + inv + myEvents + active +
        (active ? '' : UI.empty('No active tournament', 'There is no active tournament right now. New tournaments appear here as soon as an organizer publishes them.', '<a class="btn" href="#/tournaments">Browse tournaments</a>')) + ach + '</div>';
    }
    var upcoming = d.nextMatches.filter(function (m) { return m.status !== 'LIVE'; });
    var picker = d.tournaments.length > 1 ?
      '<label class="field"><span>Active tournament</span><select class="input" data-change="dash-tournament" aria-label="Choose tournament">' +
      d.tournaments.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === t.id ? ' selected' : '') + '>' + esc(x.name + ' · ' + x.typeLabel) + '</option>'; }).join('') + '</select></label>' : '';
    var full = E.tournamentById(s, t.id);
    var team = E.teamOf(s, t.id, id);
    var brackets = UI.brackets(s, t.id, team && team.id);
    return '<div class="stack dash">' + head + (d.matchWindow === 'open' ? nextUpCard(d) : '') + quick + inv + picker +
      (d.matchWindow === 'open' ? matchSections(s, d, id, upcoming, team, brackets) : windowNotice(d, t)) +
      myEvents + active + ach + '</div>';
  };
  /** v26t: "7 matches: 3 played, 4 to play" so the player sees every match of the group (an 8-player Americano group = 7). */
  function matchCountLine(d) {
    var c = d.matchCounts;
    if (!c || !c.total) return '';
    return '<p class="muted small match-count"><b>' + c.total + ' match' + (c.total === 1 ? '' : 'es') + '</b> in this tournament: ' + c.played + ' played' + (c.live ? ', ' + c.live + ' live' : '') + ', ' + c.upcoming + ' to play.' +
      (c.expected && c.total !== c.expected ? ' (A group of ' + (c.expected + 1) + ' players should have ' + c.expected + ' each: ask the organizer to generate the matches again.)' : '') + '</p>';
  }
  /** Live, Upcoming Matches (opponents, court, time), results, ranking and bracket: shown from one day before the tournament until the end of its day. */
  function matchSections(s, d, id, upcoming, team, brackets) {
    return (d.live.length ? UI.sectionHead('Live now') + '<div class="stack-s">' + d.live.map(function (m) { return dashMatch(m); }).join('') + '</div>' : '') +
      matchCountLine(d) +
      UI.sectionHead('Upcoming Matches', d.matchCounts ? UI.pill(String(d.matchCounts.upcoming)) : '') +
      (upcoming.length ? '<div class="dm-grid">' + upcoming.map(function (m) { return dashMatch(m); }).join('') + '</div>' :
        UI.banner(d.nextMatches.length ? 'Your next match is live now.' : 'No scheduled matches yet. Matches appear here as soon as the organizer publishes them.')) +
      '<div class="dash-two">' + (d.results.length ? '<div class="stack">' + UI.sectionHead('Your results', UI.pill(String(d.results.length))) + '<div class="card flat">' + d.results.map(function (m) { return UI.matchRow(s, E.matchById(s, m.id), { myId: id }); }).join('') + '</div></div>' : '') +
      '<div class="stack">' + UI.sectionHead('Group ranking') +
      (d.rankings.length ? d.rankings.map(function (r) {
        return '<div class="card flat"><div class="row between wrap pad"><h3>' + esc(r.groupName) + '</h3>' + (r.myRank ? UI.pill('You are #' + r.myRank, 'gold') : '') + '</div>' + UI.rankingRows(r.rows) + '</div>';
      }).join('') : UI.banner('Your group ranking shows here once the organizer has placed you in a group.')) + '</div></div>' +
      (brackets ? UI.sectionHead('Draw and bracket') + brackets : '');
  }
  function windowNotice(d, t) {
    if (d.matchWindow === 'before') {
      return UI.sectionHead('Upcoming Matches') + UI.banner('Your matches, opponents, courts and times appear here one day before the tournament, on ' + E.longDay(d.matchesFrom) + '.');
    }
    return UI.sectionHead('Matches') + UI.banner('This tournament day is over, so its matches are no longer shown here. Everything you played is saved in History.') +
      '<div><a class="btn ghost" href="#/history?t=' + esc(t.id) + '">Open in History</a></div>';
  }
  UI.changes['dash-tournament'] = function (el) { UI.go('#/home?tid=' + encodeURIComponent(el.value)); };

  /** Tournaments: two tabs. Active (default) = active now + coming, Leagues = the active and coming leagues. Closed events are in History. */
  function tabsBar(tab) {
    return '<div class="st-tabs" role="tablist" aria-label="Tournaments">' + [['active', 'Active'], ['leagues', 'Leagues']].map(function (x) {
      return '<a role="tab" href="#/tournaments' + (x[0] === 'active' ? '' : '?tab=' + x[0]) + '" aria-selected="' + (x[0] === tab) + '">' + x[1] + '</a>';
    }).join('') + '<a role="tab" href="#/history" aria-selected="false">History</a></div>';
  }
  function leagueTile(l, myIds) {
    var staff = S.isOrganizer(), mine = myIds.indexOf(l.id) >= 0;
    var href = staff ? '#/league/' + l.id : mine ? '#/league?me=1&league=' + l.id : '#/league';
    return '<a class="card tcard lcard" href="' + esc(href) + '">' + UI.circleImg(l.imageUrl, l.name, 'xl') + '<h3>' + esc(l.name) + '</h3>' +
      '<div class="meta"><span>' + UI.pill(l.gender === 'FEMALE' ? 'Ladies' : 'Mixed', 'gold') + '</span><span>' + UI.pill(l.status === 'closed' ? 'Finished' : l.status === 'coming' ? 'Coming' : 'Active') + '</span>' + (mine ? '<span>' + UI.pill('You play here', 'ok') + '</span>' : '') + '</div>' +
      '<p class="muted small">Every ' + esc(E.weekdayLabel(l.weekday)) + ', ' + esc(E.timeLabel(l.startTime)) + ' – ' + esc(E.timeLabel(l.endTime)) + ' · ' + l.weeks + ' weeks</p></a>';
  }
  V.tournaments = function () {
    var s = S.state, id = uid(), q = UI.route.query;
    if (q.tab === 'closed') { UI.go('#/history'); return ''; }       // v26ab: closed events live in History
    var tab = q.tab === 'leagues' ? 'leagues' : 'active', cat = q.cat || '';
    var head = '<div><h1>Tournaments</h1><p class="muted">Active and coming tournaments and leagues at ' + esc(E.BRAND) + '. Finished events are in <a href="#/history">History</a>.</p></div>' + tabsBar(tab);
    if (tab === 'leagues') {
      var lg = E.activeLeagues(s), mine = E.leagueCardsFor(s, id).map(function (l) { return l.id; });
      var body = [[lg.active, 'Active leagues'], [lg.coming, 'Coming leagues']].map(function (x) {
        return x[0].length ? UI.sectionHead(x[1], UI.pill(String(x[0].length))) + '<div class="grid lgrid mt-s">' + x[0].map(function (l) { return leagueTile(l, mine); }).join('') + '</div>' : '';
      }).join('');
      return '<div class="stack">' + head + (body || UI.empty('No active leagues', 'Leagues appear here while they run or before they start. Finished leagues are in History.', '<a class="btn ghost" href="#/history?k=league">Open History</a>')) + '</div>';
    }
    var ev = E.activeTournaments(s, { userId: id, role: S.role() }), sections = [['active', 'Active tournaments'], ['coming', 'Coming tournaments']].map(function (x) {
      var list = ev[x[0]]; if (cat) list = list.filter(function (r) { return r.type === cat; });
      return list.length ? UI.sectionHead(x[1], UI.pill(String(list.length))) + '<div class="grid mt-s">' + list.map(function (r) { return tournamentCard(s, E.tournamentById(s, r.id), id); }).join('') + '</div>' : '';
    }).join('');
    return '<div class="stack">' + head + UI.categoryFilter('#/tournaments', cat) +
      (sections || UI.empty(cat ? 'No ' + E.TYPE_LABEL[cat] + ' tournaments' : 'No active or coming tournaments', 'New tournaments appear here as soon as an organizer publishes them. Finished ones are in History.', '<a class="btn ghost" href="#/history">Open History</a>')) + '</div>';
  };

  // ------------------------------------------------------------- My Games
  /* The screen lists the tournaments and leagues the player is in (picture + name). Tapping one shows only that group's matches. */
  function leagueGameCard(m) {
    var cls = m.status === 'FINISHED' ? 'ok' : m.status === 'LIVE' ? 'gold' : '';
    return '<article class="card lm-card' + (m.outcome === 'WIN' ? ' win' : m.outcome === 'LOSS' ? ' loss' : '') + '"><div class="row between wrap"><span class="rank-pill">Week ' + m.weekNo + ' · Round ' + m.round + '</span>' + UI.pill(m.statusLabel, cls) + '</div>' +
      '<div class="lm-when"><b>' + esc(E.timeLabel(m.time)) + '</b><span class="muted small">' + esc(E.longDay(m.date)) + '</span></div>' +
      '<div class="lm-vs"><span>' + esc(m.partner ? 'You & ' + m.partner : 'You') + '</span><i>vs</i><span>' + esc(m.opponents.join(' & ')) + '</span></div>' +
      '<div class="row between wrap small muted"><span>' + esc(m.court) + ' · ' + esc(m.divisionName) + '</span>' + (m.score ? '<b class="lm-score">' + esc(m.score) + '</b>' : '') + '</div></article>';
  }
  function gameSection(title, list, render, empty) {
    return UI.sectionHead(title, list.length ? UI.pill(String(list.length)) : '') + (list.length ? render(list) : UI.banner(empty));
  }
  /** v26ax design D: the Live section of the bottom bar. Every live match of the tournaments this person can see, grouped by tournament,
   *  plus their own next matches. Read only: it shows what the tournament pages already show. */
  V.live = function () {
    var s = S.state, id = uid(), org = S.isOrganizer();
    var ts = s.tournaments.filter(function (t) { return !E.isClosed(t) && t.stage !== 'REGISTRATION' && (org || t.isActive) && E.tournamentVisible(s, t, id, S.role()); });
    var href = function (t) { return org ? '#/coach/t/' + encodeURIComponent(t.id) : '#/t/' + encodeURIComponent(t.id) + '?tab=live'; };
    var liveHtml = '', nLive = 0;
    ts.forEach(function (t) {
      var lv = E.liveMatches(s, t.id).live;
      if (!lv.length) return;
      nLive += lv.length;
      liveHtml += '<section class="card flat live-block"><div class="row between wrap pad"><h3>' + esc(t.name) + '</h3><a class="btn ghost small" href="' + href(t) + '">Open</a></div>' +
        lv.map(function (m) { return UI.matchRow(s, E.matchById(s, m.id), { myId: id }); }).join('') + '</section>';
    });
    var mine = [];
    ts.forEach(function (t) { E.matchesForUser(s, t.id, id).forEach(function (m) { if (E.isReady(m) && !E.isPlayed(m) && !E.isLive(m)) mine.push(m); }); });
    mine = mine.slice(0, 4);
    return '<div class="stack"><div class="page-head"><h1>Live</h1><p class="muted">' + (nLive ? nLive + ' match' + (nLive === 1 ? '' : 'es') + ' on court now.' : 'Scores update here while matches are played.') + '</p></div>' +
      (mine.length ? UI.sectionHead('Your next matches') + '<div class="card flat">' + mine.map(function (m) { return UI.matchRow(s, m, { myId: id }); }).join('') + '</div>' : '') +
      UI.sectionHead('Live now', nLive ? '<span class="pill live"><i class="blink"></i>' + nLive + ' live</span>' : '') +
      (liveHtml ? '<div class="stack-s">' + liveHtml + '</div>' : UI.empty('Nothing live right now', ts.length ? 'Live scores show here as soon as a match starts.' : 'There is no tournament in play at the moment.', '<a class="btn ghost" href="#/tournaments">See events</a>')) + '</div>';
  };

  /** v26ay design D: the Rankings section of the bottom bar. Pick a tournament in play and see its ranking:
   *  the Overall Ranking for group-stage events, the group tables for Americano and Mini. Read only: the same tables as the tournament page. */
  V.rankings = function () {
    var s = S.state, id = uid(), org = S.isOrganizer(), q = UI.route.query;
    var ts = s.tournaments.filter(function (t) { return !E.isClosed(t) && t.stage !== 'REGISTRATION' && (org || t.isActive) && E.tournamentVisible(s, t, id, S.role()) && E.groupsOf(s, t.id).length; });
    var head = '<div class="page-head"><h1>Rankings</h1><p class="muted">Live tables of the tournaments in play. They update with every result.</p></div>';
    if (!ts.length) return '<div class="stack">' + head + UI.empty('No ranking yet', 'Rankings show here once a tournament has its groups.', '<a class="btn ghost" href="#/tournaments">See events</a>') + '</div>';
    var mineT = ts.filter(function (t) { return E.teamOf(s, t.id, id); })[0];
    var t = ts.filter(function (x) { return x.id === q.tid; })[0] || mineT || ts[0];
    var team = E.teamOf(s, t.id, id), myTeamId = team && team.id;
    var picker = ts.length > 1 ? '<div class="st-tabs" role="tablist" aria-label="Tournament">' + ts.map(function (x) {
      return '<a role="tab" href="#/rankings?tid=' + encodeURIComponent(x.id) + '" aria-selected="' + (x.id === t.id) + '">' + esc(x.name) + '</a>';
    }).join('') + '</div>' : '';
    var open = org ? '#/coach/t/' + encodeURIComponent(t.id) : '#/t/' + encodeURIComponent(t.id);
    var overall = E.overallRanking(s, t.id).length ? '<div class="card flat">' + UI.overallTable(s, t.id, myTeamId) + '</div>' : '';
    var complete = !E.isAmericano(t) && E.isGroupStageComplete(s, t.id);
    var groups = E.groupsOf(s, t.id).map(function (g) { return UI.sectionHead(g.name) + '<div class="card flat">' + UI.groupTable(s, g, id, myTeamId, complete) + '</div>'; }).join('');
    return '<div class="stack">' + head + picker +
      '<div class="row between wrap"><h2>' + esc(t.name) + '</h2><a class="btn ghost small" href="' + open + '">Open tournament</a></div>' +
      (overall ? UI.sectionHead('Overall Ranking') + overall : '') + groups + '</div>';
  };

  V.games = function () {
    var s = S.state, id = uid(), q = UI.route.query;
    var extra = S.isOrganizer() ? '<div class="row wrap"><a class="btn ghost small" href="#/home">My dashboard</a><a class="btn ghost small" href="#/tournaments">Browse tournaments</a><a class="btn ghost small" href="#/profile">My profile</a></div>' : '';
    if (q.id && (q.k === 't' || q.k === 'l')) {
      var kind = q.k === 'l' ? 'LEAGUE' : 'TOURNAMENT', r = S.gameMatches(kind, q.id);
      if (!r.ok) return '<div class="stack">' + UI.back('#/games', 'My Games') + UI.empty('Not in your games', r.error || 'This tournament or league is not in your list.', '<a class="btn" href="#/games">Back to My Games</a>') + '</div>';
      var g = r.group, isL = kind === 'LEAGUE';
      var mk = isL ? function (l) { return '<div class="lm-grid">' + l.map(leagueGameCard).join('') + '</div>'; }
        : function (l) { return '<div class="stack-s">' + l.map(function (m) { return dashMatch(m); }).join('') + '</div>'; };
      var res = isL ? function (l) { return '<div class="lm-grid">' + l.map(leagueGameCard).join('') + '</div>'; }
        : function (l) { return '<div class="card flat">' + l.map(function (m) { return UI.matchRow(s, E.matchById(s, m.id), { myId: id }); }).join('') + '</div>'; };
      return '<div class="stack">' + UI.back('#/games', 'My Games') +
        '<div class="row lg-title">' + UI.circleImg(g.imageUrl, g.name, 'lg') + '<div><h1>' + esc(g.name) + '</h1><p class="muted">' + esc(g.subtitle) + '</p></div></div>' +
        '<div class="row wrap"><a class="btn ghost small" href="' + (isL ? '#/league?me=1&league=' + esc(g.id) : '#/t/' + esc(g.id)) + '">Open ' + (isL ? 'league' : 'tournament') + '</a></div>' +
        (r.live.length ? gameSection('Live now', r.live, mk, '') : '') +
        gameSection('Upcoming', r.upcoming, mk, 'No upcoming matches yet. They appear here as soon as the organizer publishes them.') +
        gameSection('Results', r.results, res, 'No finished matches yet.') + '</div>';
    }
    var groups = S.games().groups;
    function badge(g) {
      var c = g.counts, parts = [];
      if (c.live) parts.push('<span class="gc-live"><i class="blink"></i>' + c.live + ' live</span>');
      parts.push('<span>' + c.upcoming + ' upcoming</span>'); parts.push('<span>' + c.played + ' played</span>');
      return parts.join('');
    }
    return '<div class="stack"><div><h1>My Games</h1><p class="muted">Choose a tournament or league to see your matches.</p></div>' + extra +
      (groups.length ? '<div class="game-grid">' + groups.map(function (g) {
        return '<a class="game-card' + (g.counts.live ? ' is-live' : '') + '" href="#/games?k=' + (g.kind === 'LEAGUE' ? 'l' : 't') + '&id=' + esc(g.id) + '">' + UI.circleImg(g.imageUrl, g.name, 'xl') +
          '<b class="gc-name">' + esc(g.name) + '</b><span class="gc-kind">' + (g.kind === 'LEAGUE' ? 'League' : 'Tournament') + '</span><span class="gc-counts">' + badge(g) + '</span></a>';
      }).join('') + '</div>' : UI.empty('No games yet', 'When you join a tournament or a league it shows up here, with its matches.', '<a class="btn" href="#/tournaments">Browse tournaments</a>')) + '</div>';
  };

  // -------------------------------------------------------------- detail
  var liveTimer = null;
  /** Live Now depends on the clock: re-draw the Live tab once a minute so a match whose time has come appears, and a finished one is gone. */
  function liveTick() {
    if (liveTimer) return;
    liveTimer = setTimeout(function () { liveTimer = null; if (UI.route.parts[0] === 't' && (UI.route.query.tab || 'live') === 'live' && !document.hidden) UI.render(true); }, 60000);
  }
  /** A list of matches grouped by group name: Group A (its matches), Group B (its matches) ... */
  function groupedMatches(s, groups, opts) {
    if (!groups.length) return '';
    var q = UI.route.query, cur = groups.filter(function (g) { return g.key === q.mg; })[0] || groups[0];
    var tid = UI.route.parts[1];
    var nav = groups.length > 1 ? tabsNav(groups.map(function (g) { return { value: g.key, label: g.name, sub: String(g.matches.length), href: '#/t/' + encodeURIComponent(tid) + '?tab=matches&mg=' + encodeURIComponent(g.key) }; }), cur.key, 'Groups', ' am-groupbar') : '';
    return nav + '<h3 class="grp-head">' + esc(cur.name) + ' <span class="muted small">' + cur.matches.length + ' match' + (cur.matches.length === 1 ? '' : 'es') + '</span></h3><div class="card flat">' + cur.matches.map(function (d) { return UI.matchRow(s, E.matchById(s, d.id), opts); }).join('') + '</div>';
  }
  function tabsNav(items, current, label, cls) {
    return '<nav class="lg-tabs' + (cls || '') + '" role="tablist" aria-label="' + esc(label) + '">' + items.map(function (it) {
      var on = it.value === current;
      return '<a role="tab" class="lg-tab' + (on ? ' on' : '') + (it.cls ? ' ' + it.cls : '') + '" aria-selected="' + on + '" href="' + esc(it.href) + '">' + esc(it.label) + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</a>';
    }).join('') + '</nav>';
  }
  /**
   * v26s: Live = one tab per group (the player's own group is open first), then three tabs for that group only:
   * Running Now (LIVE, or its time has come), Upcoming (not started) and Finished (final scores).
   */
  function liveTab(s, t, id) {
    liveTick();
    var note = '<p class="muted small live-note"><i class="blink"></i> Scores update automatically while this page is open.</p>';
    var tabs = E.liveGroupTabs(s, t.id);
    if (!tabs.length) return note + UI.banner(E.matchesOf(s, t.id).length ? 'No group matches to show.' : 'The schedule is published once the organizer generates the matches.');
    var q = UI.route.query, gid = tabs.some(function (x) { return x.id === q.lg; }) ? q.lg : E.defaultLiveGroup(s, t.id, id);
    var counts = E.liveByGroup(s, t.id, gid, 'running').counts;
    var st = ['running', 'upcoming', 'finished'].indexOf(q.ls) >= 0 ? q.ls : counts.running ? 'running' : counts.upcoming ? 'upcoming' : 'finished';
    var sel = E.liveByGroup(s, t.id, gid, st), href = function (g, x) { return '#/t/' + encodeURIComponent(t.id) + '?tab=live&lg=' + encodeURIComponent(g) + '&ls=' + x; };
    var html = note + tabsNav(tabs.map(function (g) { return { value: g.id, label: g.name, sub: g.running ? g.running + ' live' : '', cls: g.running ? 'live' : '', href: href(g.id, '') }; }), gid, 'Groups', ' am-groupbar live-groups');
    html += tabsNav([['running', 'Running Now'], ['upcoming', 'Upcoming'], ['finished', 'Finished']].map(function (x) {
      return { value: x[0], label: x[1], sub: String(counts[x[0]]), cls: x[0] === 'running' && counts.running ? 'live' : '', href: href(gid, x[0]) };
    }), st, 'Match status', ' lg-roundbar live-status');
    var empty = { running: 'No match is being played in this group right now.', upcoming: 'No upcoming match in this group.', finished: 'Results appear here as the matches of this group finish.' }[st];
    return html + (sel.matches.length ? '<div class="card flat">' + sel.matches.map(function (d) { return UI.matchRow(s, E.matchById(s, d.id), { myId: id }); }).join('') + '</div>' : UI.banner(empty));
  }
  /** v26r: the group organizer enters the scores of his own group(s) here. Americano: the rounds with one Save each; Group Stage: the group's matches. */
  function scoreTab(s, t, id) {
    var mine = E.groupsOf(s, t.id).filter(function (g) { return g.organizerId === id; });
    var recs = E.koRecorderDraws(s, id).filter(function (d) { return d.tournamentId === t.id; });
    var koHtml = recs.map(function (d) {
      var has = E.drawMatches(s, t.id, d.kind).length > 0;
      return UI.sectionHead(d.label + ' · knockout recorder') + (has ? UI.koFixtures(s, t.id, d.kind, { locked: true, editable: function (m) { return E.isReady(m) && !E.isPlayed(m); } }) : UI.banner('The ' + d.label + ' matches appear once the bracket is created.'));
    }).join('');
    if (!mine.length && recs.length) return (E.isClosed(t) ? UI.banner('This tournament is closed.') : '<p class="muted small">You are the recorder of the knockout draw. You enter the scores of every round, from the first round to the Final. A submitted result is locked.</p>' + koHtml);
    if (!mine.length) return UI.banner('You are not a group organizer in this tournament.');
    if (E.isClosed(t)) return UI.banner('This tournament is closed.');
    var live = mine.filter(function (g) { return E.groupOrganizerActive(g); }), over = mine.filter(function (g) { return !E.groupOrganizerActive(g); });
    var ids = function (l) { return l.map(function (g) { return g.id; }); };
    var head = UI.sectionHead('Enter scores') + '<p class="muted small">You are the group organizer of ' + mine.map(function (g) { return esc(g.name); }).join(', ') + '. You can enter and save the scores of ' + (mine.length === 1 ? 'this group' : 'these groups') + ' only, while the group runs and for ' + E.GROUP_ORG_GRACE_MIN + ' minutes after its last match is saved. Afterwards you can still see everything but not change it.</p>' +
      live.filter(function (g) { return g.organizerExpiresAt; }).map(function (g) { return UI.banner(g.name + ' is finished. You can edit until ' + E.timeLabel(g.organizerExpiresAt.slice(11)) + '.'); }).join('');
    var overNote = over.length ? UI.banner(over.map(function (g) { return g.name; }).join(', ') + ': the group is finished and the ' + E.GROUP_ORG_GRACE_MIN + '-minute grace period is over. You can view the results but not change them.') : '';
    if (E.isAmericano(t)) return head + (live.length ? UI.amRoundsHtml(s, t, false, ids(live)) : '') + overNote + (over.length ? UI.amRoundsHtml(s, t, true, ids(over)) : '');
    return head + koHtml + overNote + mine.map(function (g) {
      var can = E.groupOrganizerActive(g);
      return UI.sectionHead(g.name) + '<div class="card flat">' + E.matchesOfGroup(s, g.id).map(function (m) { return UI.matchRow(s, m, { editable: can && E.isReady(m) }); }).join('') + '</div>';
    }).join('');
  }
  V.t = function () {
    var s = S.state, id = uid(), tid = UI.route.parts[1], t = E.tournamentById(s, tid);
    if (t && !E.tournamentVisible(s, t, id, S.role())) t = null;      // a test tournament is invisible to players who were not entered
    if (!t) return UI.back('#/tournaments', 'Tournaments') + UI.empty('Tournament not found', 'It may have been removed by the organizer.');
    var am = E.isAmericano(t);
    var started = t.stage !== 'REGISTRATION';
    var iOrg = E.groupsOf(s, tid).some(function (g) { return g.organizerId === id; }) || E.koRecorderDraws(s, id).some(function (d) { return d.tournamentId === tid; });
    var choose = E.isChoosePartner(t), tab = UI.route.query.tab || E.defaultTournamentTab(s, t);      // v26ad: Groups once groups exist, otherwise Players (Confirmed Teams for choose-your-partner)
    if (choose && tab === 'players') tab = 'teams';
    var team = E.teamOf(s, tid, id);
    var body = '';
    if (tab === 'live') body = liveTab(s, t, id);
    else if (tab === 'score') body = scoreTab(s, t, id);
    else if (tab === 'draw' && E.isMini(t) && !E.isBracketConfirmed(t, 'MAIN')) body = UI.sectionHead('Draw and bracket') + UI.banner('The bracket is published once the organizer has placed the teams and confirmed it.');
    else if (tab === 'draw') {
      var dk = (E.isSpecialFormat(t) ? ['POOL1', 'POOL2', 'MAIN', 'PLATE'] : ['MAIN', 'PLATE']).filter(function (k) { return E.drawMatches(s, tid, k).length; }), dsel = UI.drawSelector(s, tid, dk);
      body = UI.sectionHead('Draw and bracket') + dsel.html + UI.brackets(s, tid, team && team.id,
        t.stage === 'REGISTRATION' ? 'The draw is published once enrollment closes.' : 'The ' + E.DRAW_OPTION_LABEL[E.drawOptionOf(t)].toLowerCase() + ' bracket appears once every group match has a result and the organizer creates it.', dk.length ? dsel.kind : '') +
        (dk.length ? UI.sectionHead(E.drawLabelT(t, dsel.kind) + ' fixtures') + UI.koFixtures(s, tid, dsel.kind, { myId: id, editable: function (m) { return E.isReady(m) && !E.koScoreError(s, { userId: id, role: S.role() }, m); } }) : '');
    } else if (tab === 'groups') {
      var gs = E.groupsOf(s, tid);
      var complete = !am && E.isGroupStageComplete(s, tid);
      body = gs.length ? gs.map(function (g) {
        return UI.sectionHead(g.name) + '<div class="card flat">' + UI.groupTable(s, g, id, team && team.id, complete) + '</div>';
      }).join('') : UI.sectionHead('Groups') + UI.banner('Groups are published by the organizer after enrollment.');
    } else if (tab === 'overall') {
      body = UI.sectionHead('Overall Ranking') + UI.overallTable(s, tid, team && team.id);
    } else if (tab === 'players') {
      body = playersTab(s, t, id);
    } else if (tab === 'teams') {
      body = confirmedTeamsTab(s, t, id);
    } else if (tab === 'individuals') {
      body = individualPlayersTab(s, t, id);
    } else if (tab === 'waiting') {
      body = waitingTab(s, t, id);
    } else if (tab === 'matches') {
      var mine = E.matchesForUser(s, tid, id).filter(E.isReady);
      var all = E.sortedMatches(s, tid);
      body = (mine.length ? UI.sectionHead('Your matches') + '<div class="card flat">' + mine.map(function (m) { return UI.matchRow(s, m, { myId: id }); }).join('') + '</div>' : '') +
        UI.sectionHead('All matches') + (all.length ? groupedMatches(s, E.groupedByGroup(all.map(function (m) { return E.describeMatch(s, m); })), { myId: id }) : UI.banner('No matches yet.'));
    } else {
      var st = E.statsFor(s, id, tid);
      var played = E.matchesOf(s, tid).filter(E.isPlayed).length, total = E.matchesOf(s, tid).length;
      var mineDone = E.matchesForUser(s, tid, id).filter(E.isPlayed);
      body = (E.isEnrolled(s, tid, id) ? UI.sectionHead('Your statistics') + tiles(st) +
        UI.sectionHead('Your scores') + (mineDone.length ? '<div class="card flat">' + mineDone.map(function (m) { return UI.matchRow(s, m, { myId: id }); }).join('') + '</div>' : UI.banner('Your scores appear here after your first match.'))
        : '') +
        UI.sectionHead('Tournament') + '<div class="card">' + UI.kv('Entries', am ? E.enrolledPlayerIds(s, tid).length : E.completeTeamsOf(s, tid).length) + UI.kv('Groups', E.groupsOf(s, tid).length) + UI.kv('Matches finished', played + ' of ' + total) + UI.kv('Stage', esc(E.STAGE_LABEL[t.stage])) + '</div>' +
        UI.factsForTournament(s, tid, am ? [id] : team ? [team.id] : []);      // v26ba: Statistics / Facts of the whole event
    }
    var closed = E.isClosed(t);
    var onWait = E.isOnWaitlist(s, tid, id), full = E.tournamentFull(s, t), nWait = E.waitlistOf(s, tid).length;
    var canEnroll = !cannotEnroll() && !closed && !E.isEnrolled(s, tid, id) && !onWait && E.isOpenForEnrollment(t) && (!full || !!t.waitingList);
    var tabs = (iOrg ? [['score', 'Enter scores']] : []).concat([['live', 'Live']].concat(choose ? [['teams', 'Confirmed Teams (' + E.participantLists(s, tid).confirmed.length + ')'], ['individuals', 'Individual Players (' + E.participantLists(s, tid).individuals.length + ')']] : [['players', 'Players']])).concat(t.waitingList || nWait ? [['waiting', 'Waiting List' + (nWait ? ' (' + nWait + ')' : '')]] : []).concat([['groups', 'Groups']]).concat(am || E.isMini(t) ? [] : [['overall', 'Overall Ranking']]).concat([['draw', 'Draw'], ['matches', 'Matches'], ['stats', 'Statistics / Facts']]);
    if (E.isMini(t)) tabs = tabs.filter(function (x) { return x[0] !== 'groups'; });          // v26ah: a mini tournament has no groups
    var g = am ? E.groupOfPlayer(s, tid, id) : (team ? E.groupOfTeam(s, tid, team.id) : null);
    return '<div class="stack">' + UI.back('#/tournaments', 'Tournaments') + UI.tournamentImage(t, 'detail-img', '<div class="row">' + UI.pill(E.categoryLabel(t), 'gold') + UI.pill(E.typeLabel(t)) + (closed ? '<span class="pill closed">Tournament Closed</span>' : UI.pill(E.statusLabel(t), E.isOpenForEnrollment(t) ? 'gold' : '')) + '</div><h1>' + esc(t.name) + '</h1>') +
      (t.isTestTournament ? '<p class="banner">Test tournament. The organizer chooses the players; you cannot enroll or change anything here, but you can follow your matches, results and ranking.</p>' : '') +
      (closed ? '<p class="banner closed-note">This tournament is closed. You can view the bracket, results, statistics and players.</p>' : '') +
      '<div class="card">' + UI.kv('Who can register', esc(E.enrollmentRuleLabel(t))) + UI.kv('Date', esc(E.longDay(t.date))) + UI.kv('Location', esc(t.location)) + UI.kv('Entry fee', esc(E.money(t.fees))) +
      UI.kv('Entries', (am ? E.enrolledPlayerIds(s, tid).length : E.completeTeamsOf(s, tid).length) + ' of ' + t.capacity) + (t.waitingList || nWait ? UI.kv('Waiting list', nWait + ' waiting') : '') + (onWait ? UI.kv('Your place', UI.pill('Waiting list #' + E.waitlistPosition(s, tid, id), 'gold')) : '') + UI.kv('Format', esc(E.formatLabel(t))) + UI.kv('Knockout draw', esc(E.DRAW_OPTION_LABEL[E.drawOptionOf(t)])) +
      (am ? UI.kv('Scoring', esc(E.scoringLabel(t))) : '') +
      (g ? UI.kv('Your group', esc(g.name)) : '') +
      (team && !am ? UI.kv('Your pair', UI.teamName(s, team.id) + (E.isComplete(s, team) ? '' : ' (No Partner)')) : '') + '</div>' + (team && !am && !closed ? UI.partnerCard(tid) : '') + (!am && !closed ? UI.partnerList(tid) : '') +
      UI.champion(s, tid) + UI.waGroupCard(t.whatsappGroupLink) +
      (cannotEnroll() && !closed && !E.isEnrolled(s, tid, id) && E.isOpenForEnrollment(t) ? '<p class="banner nonjvt-note">' + esc(E.NON_JVT_ENROLL_MSG) + '</p>' : '') +
      '<div class="row wrap">' + (canEnroll ? '<a class="btn" href="#/enroll/' + esc(tid) + '">' + (full ? 'Join waiting list' : 'Enroll') + '</a>' : '') +
      (!closed && onWait && t.stage === 'REGISTRATION' ? '<button class="btn danger" data-act="withdraw" data-id="' + esc(tid) + '" data-wait="1">Leave waiting list</button>' : '') +
      '<a class="btn ghost" href="#/gallery/' + esc(tid) + '">Photo gallery</a>' +
      (!closed && !t.isTestTournament && E.isEnrolled(s, tid, id) && t.stage === 'REGISTRATION' ? '<button class="btn danger" data-act="withdraw" data-id="' + esc(tid) + '">Withdraw</button>' : '') + '</div>' +
      UI.tabs('#/t/' + tid, tabs, tab) + body +
      (canEnroll ? '<div class="sticky-cta"><a class="btn block" href="#/enroll/' + esc(tid) + '">' + (full ? 'Join waiting list' : 'Enroll') + '</a></div>' : '') + '</div>';
  };
  A.withdraw = function (el) {
    var wait = !!el.dataset.wait;
    if (!window.confirm(wait ? 'Leave the waiting list?' : 'Withdraw from this tournament?')) return;
    S.act('withdraw', { tid: el.dataset.id }).then(function (r) {
      if (!r.ok) UI.toast(r.error, true); else { UI.toast(wait ? 'You left the waiting list.' : 'You have withdrawn.'); UI.render(true); }
    });
  };
  /** Everyone on the main list (names only), in the order they enrolled. */
  function playersTab(s, t, id) {
    var teams = E.teamsOf(s, t.id).slice().sort(function (a, b) { return a.enrolledOn < b.enrolledOn ? -1 : a.enrolledOn > b.enrolledOn ? 1 : 0; });
    var n = E.isAmericano(t) ? E.enrolledPlayerIds(s, t.id).length : E.completeTeamsOf(s, t.id).length;
    return UI.sectionHead('Players (' + n + ' of ' + t.capacity + ')') + (teams.length ? '<div class="card flat">' + teams.map(function (tm, i) {
      return '<div class="pick" style="cursor:default"><span class="rank-pill">' + (i + 1) + '</span><span class="grow">' + tm.playerIds.map(function (pid) { var p = E.playerById(s, pid); return p ? (pid === id ? '<b>' + UI.pn(p) + ' (you)</b>' : UI.pn(p)) : ''; }).join(' &amp; ') + '</span></div>';
    }).join('') + '</div>' : UI.banner('Nobody has enrolled yet.'));
  }
  /** v26ad, Choose-your-partner tournaments: only teams whose partnership is confirmed. Pending requests never show here. */
  function confirmedTeamsTab(s, t, id) {
    var teams = E.participantLists(s, t.id).confirmed.slice().sort(function (a, b) { return a.enrolledOn < b.enrolledOn ? -1 : a.enrolledOn > b.enrolledOn ? 1 : 0; });
    return UI.sectionHead('Confirmed Teams (' + teams.length + ' of ' + t.capacity + ')') + (teams.length ? '<div class="card flat">' + teams.map(function (tm, i) {
      return '<div class="pick" style="cursor:default"><span class="rank-pill">' + (i + 1) + '</span><span class="grow">' + tm.playerIds.map(function (pid) { var p = E.playerById(s, pid); return p ? (pid === id ? '<b>' + UI.pn(p) + ' (you)</b>' : UI.pn(p)) : ''; }).join(' &amp; ') + '</span>' + UI.pill('Confirmed', 'ok') + '</div>';
    }).join('') + '</div>' : UI.banner('No confirmed teams yet. A team is confirmed when the other player approves, or the organizer assigns the partner.'));
  }
  /** v26ad: registered players who are not in a confirmed team yet (waiting for a partner, or still choosing). */
  function individualPlayersTab(s, t, id) {
    var list = E.participantLists(s, t.id).individuals, lab = { waiting: ['Waiting for a partner', 'gold'], choosing: ['Choosing a partner', ''] };
    return UI.sectionHead('Individual Players (' + list.length + ')') + (list.length ? '<div class="card flat">' + list.map(function (x, i) {
      return '<div class="pick" style="cursor:default"><span class="rank-pill">' + (i + 1) + '</span><span class="grow">' + (x.playerId === id ? '<b>' + esc(x.name) + ' (you)</b>' : esc(x.name)) + '</span>' + UI.pill(lab[x.state][0], lab[x.state][1]) + (x.sent ? ' <span class="muted small">request sent</span>' : '') + '</div>';
    }).join('') + '</div>' : UI.banner('Every registered player is in a confirmed team.'));
  }
  /** The waiting list, ordered by enrolment time. The first one moves in when a player withdraws. */
  function waitingTab(s, t, id) {
    var list = E.waitlistOf(s, t.id);
    return UI.sectionHead('Waiting list (' + list.length + ')') + '<p class="muted small">When the tournament is full, extra players wait here in the order they enrolled. If a player withdraws, the first one on the list moves in automatically.</p>' +
      (list.length ? '<div class="card flat">' + list.map(function (w, i) {
        return '<div class="pick' + (w.playerIds.indexOf(id) >= 0 ? ' mine' : '') + '" style="cursor:default"><span class="rank-pill">#' + (i + 1) + '</span><span class="grow">' + w.playerIds.map(function (pid) { var p = E.playerById(s, pid); return p ? (pid === id ? '<b>' + UI.pn(p) + ' (you)</b>' : UI.pn(p)) : ''; }).join(' &amp; ') + '</span></div>';
      }).join('') + '</div>' : UI.banner('Nobody is waiting.'));
  }

  // ------------------------------------------------------------ history
  function historyFilter() {
    var q = UI.route.query;
    return q.l ? { leagueId: q.l } : q.t ? { tournamentId: q.t } : {};
  }
  function resultPill(r) { return r === 'Win' ? UI.pill('Win', 'ok') : r === 'Loss' ? '<span class="pill bad">Loss</span>' : UI.pill('Tie'); }
  /** History: the permanent archive. Filter by tournament or league, then see every match played there. */
  function myHistoryView() {
    var s = S.state, id = uid(), q = UI.route.query, org = false;      // v26ab: "My history" is personal for everybody; every closed event is in the Closed events tab
    var idx = E.historyIndex(s, id, 'player');
    var sc = '';
    var sq = '';
    var kind = q.k === 'league' || q.k === 'tournament' || q.k === 'individual' ? q.k : '';
    var head = historyHead('mine') + '<p class="muted">The leagues and tournaments you played in, and your individual matches.</p>';
    var tabs = '<nav class="lg-tabs" aria-label="History filter">' + [['', 'All'], ['league', 'Leagues'], ['tournament', 'Tournaments'], ['individual', 'Individual Matches']].map(function (x) {
      return '<a class="lg-tab' + (kind === x[0] ? ' on' : '') + '" href="#/history?' + ['view=mine', x[0] ? 'k=' + x[0] : ''].filter(Boolean).join('&') + '">' + x[1] + '</a>';
    }).join('') + '</nav>';
    if (kind === 'individual' && UI.individualMatchesTab) return '<div class="stack">' + head + sc + tabs + UI.individualMatchesTab() + '</div>';
    if (q.l) return '<div class="stack">' + head + UI.back('#/history?view=mine', 'My history') + leagueDetail(s, id, q.l, org) + '</div>';
    if (q.t) return '<div class="stack">' + head + UI.back('#/history?view=mine', 'My history') + tournamentDetail(s, id, q.t, org) + '</div>';
    function card(x) {
      return '<a class="pick" href="#/history?' + (x.kind === 'league' ? 'l=' : 't=') + encodeURIComponent(x.id) + '"><span class="grow"><b>' + esc(x.name) + '</b><br><span class="muted small">' + esc(x.date ? E.longDay(x.date) : '') + ' · ' + esc(x.subtitle) + '</span></span>' +
        UI.pill(x.kind === 'league' ? 'League' : 'Tournament', x.kind === 'league' ? 'gold' : '') + '</a>';
    }
    function list(title, items) {
      items = items.filter(function (x) { return !kind || x.kind === kind; });
      return UI.sectionHead(title) + (items.length ? '<div class="card flat">' + items.map(card).join('') + '</div>' : UI.banner('Nothing here yet.'));
    }
    return '<div class="stack">' + head + tabs + list('Finished', idx.past) + '</div>';
  }
  // ---- v26ab: History = every CLOSED tournament and league, searchable
  var hf = { q: '', kind: '', category: '', date: '', champion: '' };
  function historyHead(view) {
    return '<div><h1>History</h1></div><nav class="lg-tabs" aria-label="History"><a class="lg-tab' + (view === 'closed' ? ' on' : '') + '" href="#/history">Closed events</a><a class="lg-tab' + (view === 'mine' ? ' on' : '') + '" href="#/history?view=mine">My history</a></nav>';
  }
  function histCard(x) {
    var res = x.champion ? '<span class="small"><b>Champion</b> ' + esc(x.champion) + (x.championIds || []).map(UI.nameBadges).join('') + (x.runnerUp ? ' \u00b7 <b>Runner-up</b> ' + esc(x.runnerUp) + (x.runnerUpIds || []).map(UI.nameBadges).join('') : '') + (x.third ? ' \u00b7 <b>Third</b> ' + esc(x.third) + (x.thirdIds || []).map(UI.nameBadges).join('') : '') + '</span>' : '<span class="muted small">No final result recorded</span>';
    return '<a class="pick" href="#/history?e=' + x.kind + ':' + encodeURIComponent(x.id) + '"><span class="grow"><b>' + esc(x.name) + '</b><br><span class="muted small">' + esc(x.date ? E.longDay(x.date) : '') + ' \u00b7 ' + esc(x.categoryLabel) + (x.typeLabel ? ' \u00b7 ' + esc(x.typeLabel) : '') + '</span><br>' + res + '</span>' +
      '<span class="col-end">' + UI.pill(x.kind === 'league' ? 'League' : 'Tournament', x.kind === 'league' ? 'gold' : '') + (x.cancelled ? ' ' + UI.pill('Cancelled', 'bad') : '') + (x.mine ? ' ' + UI.pill('You played', 'ok') : '') + '</span></a>';
  }
  function histResults() {
    var r = E.closedHistory(S.state, { userId: uid(), role: S.role() }, hf);
    return '<p class="muted small" aria-live="polite">' + r.count + ' closed event' + (r.count === 1 ? '' : 's') + '</p>' +
      (r.items.length ? '<div class="card flat">' + r.items.map(histCard).join('') + '</div>' : UI.empty('Nothing found', Object.keys(hf).some(function (k) { return hf[k]; }) ? 'No closed tournament or league matches this search.' : 'Finished tournaments and leagues are listed here.'));
  }
  function readHistFilters() {
    var g = function (n) { var el = document.querySelector('[data-hf="' + n + '"]'); return el ? el.value.trim() : ''; };
    hf = { q: g('q'), kind: g('kind'), category: g('category'), date: g('date'), champion: g('champion') };
    var box = document.getElementById('hist-results'); if (box) box.innerHTML = histResults();
  }
  UI.inputs['hist-f'] = readHistFilters; UI.changes['hist-f'] = readHistFilters;
  A['hist-clear'] = function () { hf = { q: '', kind: '', category: '', date: '', champion: '' }; UI.render(true); };
  function sel(name, val, opts) { return '<select class="input" data-hf="' + name + '" data-change="hist-f" aria-label="' + name + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; }
  function closedEventsView(q) {
    if (q.k === 'league' || q.k === 'tournament') { hf.kind = q.k; }
    var filters = '<div class="card stack-s hist-filters"><input class="input" type="search" data-hf="q" data-input="hist-f" placeholder="Search name, champion, runner-up, date or category" aria-label="Search history" value="' + esc(hf.q) + '" autocomplete="off">' +
      '<div class="row wrap">' + sel('kind', hf.kind, [['', 'Tournaments and leagues'], ['tournament', 'Tournaments'], ['league', 'Leagues']]) + sel('category', hf.category, [['', 'Any category'], ['MEN', 'Men'], ['LADIES', 'Ladies'], ['MIX', 'Mix Double']]) +
      '<input class="input" type="month" data-hf="date" data-change="hist-f" aria-label="Month" value="' + esc(hf.date) + '"></div>' +
      '<div class="row wrap"><input class="input grow" type="search" data-hf="champion" data-input="hist-f" placeholder="Champion or runner-up name" aria-label="Champion or runner-up" value="' + esc(hf.champion) + '" autocomplete="off"><button class="btn ghost small" type="button" data-act="hist-clear">Clear</button></div></div>';
    return '<div class="stack">' + historyHead('closed') + '<p class="muted">Every finished tournament and league. Search by name, date, category, champion or runner-up.</p>' + filters + '<div id="hist-results">' + histResults() + '</div></div>';
  }
  function rankTable(r) {
    return '<div class="table-wrap"><table class="lg-table"><thead><tr><th>#</th><th>Name</th><th>P</th><th>W</th><th>Pts</th></tr></thead><tbody>' + r.rows.map(function (x) {
      return '<tr><td>' + x.rank + '</td><td>' + esc(x.name) + '</td><td>' + x.played + '</td><td>' + x.wins + '</td><td>' + x.points + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function closedDetailView(e) {
    var parts = String(e).split(':'), kind = parts[0] === 'league' ? 'league' : 'tournament', id = decodeURIComponent(parts.slice(1).join(':'));
    var d = E.historyDetail(S.state, { userId: uid(), role: S.role() }, kind, id);
    if (!d.ok) return '<div class="stack">' + historyHead('closed') + UI.back('#/history', 'Closed events') + UI.empty('Not in History', d.error) + '</div>';
    var ev = d.event, r = d.result;
    function mainDraw(res) { return (res.draws || []).filter(function (x) { return x.kind === 'MAIN'; })[0] || (res.draws || [])[0]; }
    var top = '<div class="card gold stack-s"><div class="row between wrap"><h2>' + esc(ev.name) + '</h2>' + UI.pill(kind === 'league' ? 'League' : 'Tournament', 'gold') + '</div>' +
      '<p class="muted small">' + esc(ev.date ? E.longDay(ev.date) : '') + ' \u00b7 ' + esc(ev.categoryLabel) + (ev.typeLabel ? ' \u00b7 ' + esc(ev.typeLabel) : '') + ' \u00b7 Theme: ' + esc(d.themeLabel) + '</p>' +
      (r.champion ? '<p><b>Champion</b> ' + (kind === 'tournament' && mainDraw(r) && mainDraw(r).championTeamId ? UI.teamPeople(S.state, mainDraw(r).championTeamId) : esc(r.champion)) + '</p>' : '<p class="muted">No final result was recorded.' + (kind === 'tournament' ? ' ' + esc(E.finalDiagnosis(S.state, E.tournamentById(S.state, id))) : '') + '</p>') + (r.runnerUp ? '<p><b>Runner-up</b> ' + (kind === 'tournament' && mainDraw(r) && mainDraw(r).runnerUpTeamId ? UI.teamPeople(S.state, mainDraw(r).runnerUpTeamId) : esc(r.runnerUp)) + '</p>' : '') +
      (kind === 'tournament' && E.isOrganizerRole(S.role()) ? '<p class="muted small">Medal check: ' + esc(E.achievementCheck(S.state, E.tournamentById(S.state, id))) + '</p>' : '') +
      (r.draws && r.draws.length > 1 ? r.draws.map(function (x) { return '<p class="small"><b>' + esc(x.label) + '</b> champion ' + esc(x.champion) + (x.runnerUp ? ' \u00b7 runner-up ' + esc(x.runnerUp) : '') + '</p>'; }).join('') : '') + '</div>';
    var ranks = d.rankings.filter(function (x) { return x.rows.length; }).map(function (x) { return '<h3>' + esc(x.title) + '</h3>' + rankTable(x); }).join('');
    var teams = d.teams.length ? '<details class="card"><summary><b>' + (kind === 'league' ? 'Divisions and players' : 'Teams') + ' (' + d.teams.length + ')</b></summary><ul class="plain">' + d.teams.map(function (x) { return '<li><b>' + esc(x.name) + '</b>' + (x.players.length ? '<span class="muted small"> \u00b7 ' + esc(x.players.join(', ')) + '</span>' : '') + '</li>'; }).join('') + '</ul></details>' : '';
    var matches = d.matches.length ? '<details class="card"><summary><b>Match scores (' + d.matches.length + ')</b></summary><div class="stack-s">' + d.matches.map(function (m) {
      return '<div class="row between wrap req-row"><span class="muted small">' + esc(m.stageLabel || ('Week ' + m.weekNo + ' \u00b7 ' + m.division)) + (m.group ? ' \u00b7 ' + esc(m.group) : '') + '</span><span>' + esc(m.home) + ' <b>' + esc(m.score) + '</b> ' + esc(m.away) + '</span></div>';
    }).join('') + '</div></details>' : '';
    // v26bb: Statistics / Facts of the closed event, for everyone who can open it in History (the same results the page already lists)
    var isStats = UI.route.query.tab === 'stats', base = '#/history?e=' + kind + ':' + encodeURIComponent(id);
    var evTabs = '<div class="seg" role="tablist">' + [['', 'Summary'], ['stats', 'Statistics / Facts']].map(function (x) { return '<a role="tab" href="' + esc(base + (x[0] ? '&tab=' + x[0] : '')) + '" aria-selected="' + (x[0] === (isStats ? 'stats' : '')) + '">' + x[1] + '</a>'; }).join('') + '</div>';
    if (isStats) return '<div class="stack">' + historyHead('closed') + UI.back('#/history', 'Closed events') + top + evTabs + (kind === 'league' ? UI.factsForLeague(S.state, id, [uid()]) : UI.factsForTournament(S.state, id, myFactIds(S.state, id))) + '</div>';
    var media = d.media.length ? UI.sectionHead('Media') + '<div class="grid">' + d.media.map(function (m) { return '<figure class="card flat"><img src="' + esc(UI.safeImg(m.url)) + '" alt="' + esc(m.caption || ev.name) + '" loading="lazy" style="width:100%;border-radius:8px">' + (m.caption ? '<figcaption class="muted small">' + esc(m.caption) + '</figcaption>' : '') + '</figure>'; }).join('') + '</div>' : '';
    return '<div class="stack">' + historyHead('closed') + UI.back('#/history', 'Closed events') + top + evTabs + (ranks ? UI.sectionHead('Rankings') + ranks : '') + teams + matches + media + '</div>';
  }
  /** v26bb: the viewer's own side in a tournament, outlined in gold on Statistics / Facts (their team, or themselves in an Americano). */
  function myFactIds(s, tid) {
    var t = E.tournamentById(s, tid), me = uid();
    if (!t || !me) return [];
    if (E.isAmericano(t)) return [me];
    var tm = E.teamOf(s, tid, me);
    return tm ? [tm.id] : [];
  }
  /** v26bb: link from a finished event in "My history" to its Statistics / Facts (closed events open in History, others on the event page). */
  function factsLink(kind, ev) {
    var closed = kind === 'league' ? ev.status === 'closed' : E.isClosed(ev);
    var href = closed ? '#/history?e=' + kind + ':' + encodeURIComponent(ev.id) + '&tab=stats' : kind === 'league' ? '#/league?league=' + encodeURIComponent(ev.id) + '&tab=stats' : '#/t/' + encodeURIComponent(ev.id) + '?tab=stats';
    return '<div class="row wrap"><a class="btn small" href="' + esc(href) + '">Statistics / Facts</a></div>';
  }
  V.history = function () {
    var q = UI.route.query;
    if (q.e) return closedDetailView(q.e);
    if (q.view === 'mine' || q.t || q.l || q.k === 'individual' || q.scope === 'mine') return myHistoryView();
    return closedEventsView(q);
  };
  function tournamentDetail(s, id, tid, org) {
    var t = E.tournamentById(s, tid);
    if (!t) return UI.empty('Not found', 'This tournament is no longer available.');
    if (org) return UI.sectionHead(t.name) + '<p class="muted small">' + esc(E.longDay(t.date)) + ' · ' + esc(E.categoryLabel(t)) + '</p><a class="btn" href="#/t/' + esc(t.id) + '">Open tournament</a>';
    var h = E.playerHistory(s, id, { tournamentId: tid });
    if (!h.events.length) return UI.empty('Nothing here', 'You have no matches recorded for this tournament.');
    return factsLink('tournament', t) + '<div class="stats">' + [tile('Matches played', h.totals.played), tile('Wins', h.totals.wins), tile('Losses', h.totals.losses), tile('Ties', h.totals.ties), tile('Win rate', (h.totals.played ? Math.round(h.totals.wins * 100 / h.totals.played) : 0) + '%')].join('') + '</div>' +
      h.events.map(function (ev) {
        return UI.sectionHead(ev.name) + '<p class="muted small">' + esc(E.longDay(ev.date)) + ' · ' + esc(ev.location) + ' · ' + esc(ev.categoryLabel) + (ev.closed ? ' · Closed' : ' · Ongoing') + '</p>' +
          (ev.rows.length ? '<div class="stack-s">' + ev.rows.map(historyRow).join('') + '</div>' : UI.banner('No finished matches were recorded for you in this event yet.'));
      }).join('');
  }
  function leagueDetail(s, id, lid, org) {
    var l = E.leagueById(s, lid);
    if (!l) return UI.empty('Not found', 'This league is no longer available.');
    if (org) return UI.sectionHead(l.name) + '<p class="muted small">Starts ' + esc(E.longDay(l.startDate)) + ' · ' + l.weeks + ' weeks</p><a class="btn" href="#/league/' + esc(l.id) + '">Open league</a>';
    var info = E.leaguePlayerInfo(s, id, lid);
    if (!info) return UI.empty('Not found', 'You have no history in this league.');
    return UI.sectionHead(l.name, UI.pill(info.role === 'MEMBER' ? 'Player' : info.role === 'SUB' ? 'Sub player' : info.role === 'GUEST' ? 'Guest player' : 'Waiting list')) + factsLink('league', l) + UI.leagueHistoryDetail(info);
  }
  function historyRow(r) {
    return '<div class="card dmatch hist-row"><div class="row between wrap"><span class="muted small">' + esc(r.stageLabel) + '</span>' + resultPill(r.result) + '</div>' +
      '<div class="dm-score"><span>' + esc(r.partner ? 'You & ' + r.partner : 'You') + '</span><b>' + esc(r.score) + '</b><span>' + esc(r.opponents.join(' & ')) + '</span></div>' +
      '<div class="dm-meta"><span><b>Opponents</b> ' + esc(r.opponents.join(', ') || 'TBD') + '</span><span><b>Score</b> ' + esc(r.score) + '</span><span><b>Date</b> ' + esc(E.longDay(r.date)) + (r.time ? ' at ' + esc(r.time) : '') + '</span><span><b>Court</b> ' + esc(r.court || 'not recorded') + '</span><span><b>Result</b> ' + esc(r.result) + '</span></div></div>';
  }
  UI.changes['history-filter'] = function (el) {
    var v = el.value;
    UI.go('#/history' + (v ? '?' + (v.charAt(0) === 'l' ? 'l=' : 't=') + encodeURIComponent(v.slice(2)) : '?view=mine'));
  };

  // -------------------------------------------------------------- enrol
  V.enroll = function () {
    var s = S.state, id = uid(), tid = UI.route.parts[1], t = E.tournamentById(s, tid);
    if (t && !E.tournamentVisible(s, t, id, S.role())) t = null;
    if (t && t.isTestTournament && !S.isOrganizer()) return UI.back('#/t/' + t.id, t.name) + UI.empty('Enrollment is locked', 'Only an organizer can add players to this test tournament.');
    if (!t) return UI.back('#/home', 'Dashboard') + UI.empty('Tournament not found', 'It may have been removed by the organizer.');
    if (E.isClosed(t)) return UI.back('#/history', 'History') + UI.empty('This tournament is closed', 'Closed tournaments take no registrations. Its results are in History.', '<a class="btn" href="#/history?e=tournament:' + esc(t.id) + '">Open in History</a>');
    if (cannotEnroll()) return UI.back('#/t/' + t.id, t.name) + UI.empty('Enrollment is by the organizer', E.NON_JVT_ENROLL_MSG);
    var team = E.teamOf(s, tid, id);
    if (enrollDone[tid] && team) {
      return '<div class="narrow stack center"><div class="avatar" style="margin:24px auto" aria-hidden="true">&#10003;</div><h1>You are in</h1>' +
        '<p class="muted">Enrolled in ' + esc(t.name) + (E.isAmericano(t) ? '. The organizer will place you in a group and publish the matches.' : E.isComplete(s, team) ? ' as ' + UI.teamName(s, team.id) : pendingNote(s, tid, id)) + '</p>' +
        '<div class="card flat left stack-s">' + UI.kv('Tournament', esc(t.name)) + UI.kv('Date', esc(E.longDay(t.date))) + UI.kv('Location', esc(t.location)) + '</div>' +
        (t.whatsappGroupLink ? '<section class="card wa-group left stack-s"><h3>Join the tournament WhatsApp group</h3><p class="muted small">Tap the button, then confirm in WhatsApp to join. We cannot add you automatically. When you are in, come back here and continue to your dashboard.</p>' +
          UI.waButton(t.whatsappGroupLink, 'Join WhatsApp Group') + '</section>' : '') +
        '<a class="btn' + (t.whatsappGroupLink ? ' ghost' : '') + '" href="#/home">Continue to dashboard</a>' +
        '<a class="btn ghost" href="#/t/' + esc(tid) + '">Open tournament</a></div>';
    }
    var wl = E.waitlistEntryOf(s, tid, id), full = E.tournamentFull(s, t) && !!t.waitingList;
    if (wl) {
      return '<div class="narrow stack center"><div class="avatar" style="margin:24px auto" aria-hidden="true">#' + E.waitlistPosition(s, tid, id) + '</div><h1>You are on the waiting list</h1>' +
        '<p class="muted">' + esc(t.name) + ' is full. You are number ' + E.waitlistPosition(s, tid, id) + ' on the waiting list. If a player withdraws you move in automatically and we confirm it with an alert.</p>' +
        '<div class="card flat left stack-s">' + UI.kv('Tournament', esc(t.name)) + UI.kv('Date', esc(E.longDay(t.date))) + UI.kv('Location', esc(t.location)) + '</div>' +
        '<a class="btn" href="#/home">Continue to dashboard</a><a class="btn ghost" href="#/t/' + esc(tid) + '?tab=waiting">See the waiting list</a></div>';
    }
    if (team) return UI.back('#/t/' + tid, t.name) + UI.banner('You are already enrolled in this tournament.', 'ok');
    var pick = enrollPick[tid] || '';
    return '<div class="narrow stack">' + UI.back(S.isOrganizer() ? '#/coach/register' : '#/home', 'Back') + '<h1>Enroll</h1>' +
      '<div class="card"><div class="row between"><h3>' + esc(t.name) + '</h3>' + UI.pill(E.typeLabel(t), 'gold') + '</div>' + UI.kv('Tournament Type', esc(E.categoryLabel(t))) + UI.kv('Format', esc(E.typeLabel(t))) + UI.kv('Level', esc(E.LEVEL_LABEL[t.level])) + UI.kv('Date', esc(E.longDay(t.date))) + UI.kv('Location', esc(t.location)) +
      UI.kv('Format', esc(E.formatLabel(t))) + (E.isAmericano(t) ? UI.kv('Scoring', esc(E.scoringLabel(t))) : '') + UI.kv('Entry fee', esc(E.money(t.fees))) +
      UI.kv('Entries', (E.isAmericano(t) ? E.enrolledPlayerIds(s, tid).length : E.completeTeamsOf(s, tid).length) + ' of ' + t.capacity) + '</div>' +
      (full ? '<p class="banner">This tournament is full. If you enroll you join the waiting list (' + E.waitlistOf(s, tid).length + ' waiting now). You move into the tournament automatically when a player withdraws.</p>' : '') +
      (enrollError[tid] ? '<p class="banner bad" role="alert">' + esc(enrollError[tid]) + '</p>' : '') +
      (E.isOpenCategory(t) ? '<p class="banner">Open Category: any level can join. There are no divisions and no promotion or relegation. The organizer places pairs and groups.</p>' : '') +
      (E.isAmericano(t) ? '<p class="muted small">Americano is played as an individual: you change partner every round and every player partners every other player in the group once.</p>' : '') +
      (t.fixedPairs ? UI.sectionHead('Choose your partner') + '<p class="muted small">This is a fixed-pairs event. Search by first name, last name or phone number, then pick your partner. Your partner gets a request and the pair becomes official when they approve. Choose <b>No Partner</b> to enroll alone: you can pick a partner later, or the organizer can pair you.</p>' +
        '<div class="card stack-s" id="partner-box"><label class="field"><span>Search players</span><input class="input" type="search" id="partner-search" data-input="partner-search" data-tid="' + esc(tid) + '" placeholder="Type 3 letters of a name or phone number" autocomplete="off" aria-controls="partner-list"></label>' + UI.playerFilterBar() +
        '<div id="partner-list" aria-live="polite">' + partnerListHtml(tid, defaultPartners(s, tid, id), pick, 'Type 3 or more letters to filter the list.') + '</div></div>'
        : '') +
      '<button class="btn block" id="enroll-btn" data-act="confirm-enroll" data-id="' + esc(tid) + '">' + (full ? (t.fixedPairs && pick ? 'Join the waiting list as a pair' : 'Join waiting list') : t.fixedPairs && pick ? 'Enroll and send partner request' : 'Confirm enrollment') + '</button></div>';
  };
  function pendingNote(s, tid, id) {
    var st = E.partnerStatusOf(s, tid, id);
    return st.pendingOut.length ? '. Your partner request was sent to ' + esc(st.pendingOut.map(function (x) { return x.name; }).join(', ')) + '. You become a team when they approve; until then you are listed as looking for a partner.' : '. You are listed as <b>No Partner</b> in the Looking for a partner list. Send requests from the tournament page, or the organizer will pair you.';
  }
  // ---- v26x: partner status card, request answer cards, choose / cancel
  var PARTNER_PILL = { CONFIRMED: 'Team confirmed', NO_PARTNER: 'Looking for a partner' };
  /** Where the player stands in one Group Stage tournament (tournament page and Profile): confirmed team, or No Partner with the requests sent and received. */
  UI.partnerCard = function (tid) {
    var s = S.state, id = uid(), t = E.tournamentById(s, tid);
    if (!t || E.isAmericano(t) || !t.fixedPairs) return '';
    var st = E.partnerStatusOf(s, tid, id);
    if (st.status === 'NOT_ENROLLED') return '';
    var body = '';
    if (st.status === 'CONFIRMED') body = '<p>Your team: <b>' + UI.teamName(s, st.teamId) + '</b>. Only an organizer can change a confirmed team.</p>';
    else {
      body = '<p>Your partner is <b>No Partner</b>. You are in the Looking for a partner list, so other players can ask you. Requests sent: <b>' + st.pendingOut.length + ' of ' + st.maxRequests + '</b>.</p>' +
        st.pendingOut.map(function (r) { return '<div class="row between wrap"><span>Waiting for <b>' + esc(r.name) + '</b></span><button class="btn ghost small" data-act="partner-withdraw" data-tid="' + esc(tid) + '" data-to="' + esc(r.to) + '">Cancel</button></div>'; }).join('');
    }
    var inc = st.incoming.length ? st.incoming.map(function (r) { return requestRow(t, r.from, r.name); }).join('') : '';
    return '<section class="card stack-s partner-card"><div class="row between wrap"><h3>' + esc(t.name) + '</h3>' + UI.pill(PARTNER_PILL[st.status], st.status === 'CONFIRMED' ? 'ok' : 'gold') + '</div>' + body + inc + '</section>';
  };
  // ---- v26z: choose a partner later: the waiting list or a search by name, with the confirmed-team warning
  var plMode = {}, plQuery = {}, plWarn = {}, plJoined = null;
  function partnerRow(tid, p, enrolled, left) {
    var meta = '<span class="muted small">' + esc(E.LEVEL_LABEL[p.level] || '') + (p.preferredSide ? ', ' + esc(E.SIDE_LABEL[p.preferredSide]) : '') + (p.enrolled === false ? ' \u00b7 not enrolled yet: joins when they approve' : '') + '</span>';
    var btn;
    if (p.confirmed) btn = UI.pill('Confirmed team', 'ok') + ' <button class="btn ghost small" data-act="partner-send" data-tid="' + esc(tid) + '" data-to="' + esc(p.id) + '">Select</button>';
    else if (p.requested) btn = '<button class="btn ghost small" data-act="partner-withdraw" data-tid="' + esc(tid) + '" data-to="' + esc(p.id) + '">Request sent \u00b7 Cancel</button>';
    else if (p.requestedYou) btn = '<span class="pill gold">Asked you \u00b7 see Requests</span>';
    else btn = '<button class="btn small" data-act="partner-send" data-tid="' + esc(tid) + '" data-to="' + esc(p.id) + '"' + (left <= 0 ? ' disabled title="You already have ' + E.MAX_PARTNER_REQUESTS + ' active requests"' : '') + '>' + (enrolled ? 'Send Request' : 'Enroll and send request') + '</button>';
    return '<div class="pick" style="cursor:default"><span class="grow"><b>' + UI.orgMark(p.id) + esc(p.name) + '</b><br>' + meta + '</span>' + btn + '</div>';
  }
  function searchResultsHtml(tid, q, enrolled, left) {
    q = String(q || '').trim();
    if (q.length < 2) return '<p class="muted small" style="padding:12px">Type 2 or more letters of the player\'s name. You can search every player, even someone who is not enrolled yet: they are enrolled automatically if they approve.</p>';
    var r = E.searchAllPartners(S.state, tid, uid(), q);
    if (!r.ok) return '<p class="muted small" style="padding:12px">' + esc(r.error) + '</p>';
    return r.players.length ? r.players.map(function (p) { return partnerRow(tid, p, enrolled, left); }).join('') : '<p class="muted small" style="padding:12px">No player matches \u201c' + esc(q) + '\u201d.</p>';
  }
  /** Choose a partner: "waiting list" (everyone marked No Partner) or "search by name" (any enrolled player). A player in a confirmed team cannot be picked. */
  UI.partnerList = function (tid) {
    var s = S.state, id = uid(), t = E.tournamentById(s, tid);
    if (!t || E.isAmericano(t) || !t.fixedPairs || t.stage !== 'REGISTRATION' || !S.session) return '';
    var v = E.availablePartners(s, tid, id); if (!v.ok || !v.enabled) return '';
    var st = E.partnerStatusOf(s, tid, id), enrolled = st.status !== 'NOT_ENROLLED';
    if (st.status === 'CONFIRMED') return '';
    var left = E.MAX_PARTNER_REQUESTS - v.sent, mode = plMode[tid] === 'list' ? 'list' : 'search';      // v26ad: Search all players is the default
    var tabs = '<div class="lg-tabs" role="tablist" aria-label="How to choose a partner">' +
      '<button type="button" role="tab" class="lg-tab' + (mode === 'search' ? ' on' : '') + '" aria-selected="' + (mode === 'search') + '" data-act="partner-mode" data-tid="' + esc(tid) + '" data-mode="search">Search all players</button>' +
      '<button type="button" role="tab" class="lg-tab' + (mode === 'list' ? ' on' : '') + '" aria-selected="' + (mode === 'list') + '" data-act="partner-mode" data-tid="' + esc(tid) + '" data-mode="list">Waiting list (' + v.players.length + ')</button></div>';
    var warn = plWarn[tid] ? '<p class="banner bad" role="alert">' + esc(plWarn[tid]) + '</p>' : '';
    var body = mode === 'list'
      ? (v.players.map(function (p) { return partnerRow(tid, p, enrolled, left); }).join('') || '<p class="muted small" style="padding:12px">Nobody is on the waiting list right now. Join as <b>No Partner</b> and others can ask you.</p>')
      : '<div style="padding:12px 12px 0"><input class="input" id="partner-find" type="search" autocomplete="off" placeholder="Search any player by name" aria-label="Search a player by name" data-input="partner-find" data-tid="' + esc(tid) + '" value="' + esc(plQuery[tid] || '') + '"></div><div id="partner-find-results">' + searchResultsHtml(tid, plQuery[tid], enrolled, left) + '</div>';
    return UI.sectionHead('Choose your partner') + tabs + warn + '<div class="card flat">' + body + '</div>' +
      '<p class="muted small">Send up to ' + E.MAX_PARTNER_REQUESTS + ' requests at a time' + (enrolled ? ' (' + v.sent + ' used)' : '') + '. The other player approves or rejects; when one approves, your other requests in this tournament are cleared. Your other tournaments are not affected.</p>';
  };
  A['joined-ok'] = function () { plJoined = null; UI.render(true); };
  A['partner-mode'] = function (el) { plMode[el.dataset.tid] = el.dataset.mode; delete plWarn[el.dataset.tid]; UI.render(true); };
  UI.inputs['partner-find'] = function (el) {
    var tid = el.dataset.tid; plQuery[tid] = el.value;
    var box = document.getElementById('partner-find-results'); if (!box) return;
    var enrolled = E.isEnrolled(S.state, tid, uid()), v = E.availablePartners(S.state, tid, uid());
    box.innerHTML = searchResultsHtml(tid, el.value, enrolled, E.MAX_PARTNER_REQUESTS - (v.sent || 0));
  };
  function requestRow(t, fromId, name) {
    return '<div class="req-row' + (UI.route && UI.route.query && UI.route.query.hl ? ' hl' : '') + '"><p><b>' + esc(name) + '</b> chose you as a partner in <b>' + esc(t.name) + '</b>. The team is official only if you approve.</p><div class="row wrap">' +
      '<button class="btn small" data-act="partner-respond" data-tid="' + esc(t.id) + '" data-from="' + esc(fromId) + '" data-decision="APPROVE">Approve</button>' +
      '<button class="btn ghost small" data-act="partner-respond" data-tid="' + esc(t.id) + '" data-from="' + esc(fromId) + '" data-decision="REJECT">Reject</button></div></div>';
  }
  /** Dashboard card: the requests waiting for an answer, one row per tournament, each opening that tournament's tab. */
  UI.partnerRequestCards = function () {
    var tabs = E.requestTabs(S.state, uid()).filter(function (x) { return x.pending > 0; });
    if (!tabs.length) return '';
    return '<section class="card stack-s partner-card" role="alert"><h3>Partner requests</h3>' + tabs.map(function (x) {
      return '<div class="row between wrap req-row"><span><b>' + esc(x.name) + '</b><br><span class="muted small">' + x.pending + ' request' + (x.pending === 1 ? '' : 's') + ' waiting for your answer</span></span><a class="btn small" href="#/requests/' + esc(x.tid) + '">Open</a></div>';
    }).join('') + '</section>';
  };
  var REQ_PILL = { pending: ['Pending', 'gold'], approved: ['Approved', 'ok'], rejected: ['Rejected', 'bad'] };
  function reqLine(t, r, confirmed, notEnrolled) {
    var pill = UI.pill(REQ_PILL[r.status][0], REQ_PILL[r.status][1]), acts = '';
    if (r.status === 'pending' && r.direction === 'incoming' && !confirmed)
      acts = '<button class="btn small" data-act="partner-respond" data-tid="' + esc(t) + '" data-from="' + esc(r.playerId) + '" data-decision="APPROVE">' + (notEnrolled ? 'Approve &amp; join' : 'Approve') + '</button><button class="btn ghost small" data-act="partner-respond" data-tid="' + esc(t) + '" data-from="' + esc(r.playerId) + '" data-decision="REJECT">Reject</button>';
    else if (r.status === 'pending' && r.direction === 'outgoing')
      acts = '<button class="btn ghost small" data-act="partner-withdraw" data-tid="' + esc(t) + '" data-to="' + esc(r.playerId) + '">Cancel</button>';
    return '<div class="row between wrap req-row"><span><b>' + esc(r.name) + '</b><br><span class="muted small">' + esc(r.direction === 'incoming' ? 'Asked you' : 'You asked') + ' \u00b7 ' + esc(UI.timeAgo(r.at)) + '</span></span><span class="row wrap">' + pill + acts + '</span></div>';
  }
  /** v26z: partner requests in tabs, one tab per tournament. Everything in a tab is filtered to that tournament, so an answer here never changes another tournament. */
  UI.requestTabs = function (activeTid) {
    var s = S.state, id = uid(), tabs = E.requestTabs(s, id);
    if (!tabs.length) return '';
    var cur = tabs.filter(function (x) { return x.tid === activeTid; })[0] || tabs.filter(function (x) { return x.pending > 0; })[0] || tabs[0];
    var head = '<div class="lg-tabs req-tabs" role="tablist" aria-label="Tournaments">' + tabs.map(function (x) {
      return '<a role="tab" class="lg-tab' + (x.tid === cur.tid ? ' on' : '') + '" aria-selected="' + (x.tid === cur.tid) + '" href="#/requests/' + esc(x.tid) + '">' + esc(x.name) + (x.pending ? '<span class="badge">' + x.pending + '</span>' : '') + '<small>' + (x.partnerStatus === 'confirmed' ? 'Team confirmed' : (x.partnerStatus === 'none' ? 'Looking for a partner' : 'Not enrolled yet')) + '</small></a>';
    }).join('') + '</div>';
    var v = E.requestsByTournament(s, cur.tid, id), conf = v.partnerStatus === 'confirmed', notEnr = v.status === 'NOT_ENROLLED';
    var body = '<section class="card stack-s partner-card" role="tabpanel"><div class="row between wrap"><h3>' + esc(v.tournament) + ' Requests</h3>' + UI.pill(conf ? 'Team confirmed' : (notEnr ? 'Not enrolled yet' : 'Looking for a partner'), conf ? 'ok' : 'gold') + '</div>' +
      (notEnr ? '<p class="banner">You are not enrolled in this tournament yet. If you approve a request you are enrolled automatically and the team is confirmed.</p>' : '') +
      (conf ? '<p>Your team: <b>' + esc(v.teamName) + '</b>. Confirmed in this tournament only. Your requests in other tournaments stay active.</p>' : '<p class="muted small">Requests sent: <b>' + v.sent + ' of ' + v.maxRequests + '</b>. <a href="#/t/' + esc(cur.tid) + '">Find a partner</a></p>') +
      UI.sectionHead('Requests to you') + (v.incoming.length ? v.incoming.map(function (r) { return reqLine(cur.tid, r, conf, notEnr); }).join('') : '<p class="muted small">No requests received.</p>') +
      UI.sectionHead('Requests you sent') + (v.outgoing.length ? v.outgoing.map(function (r) { return reqLine(cur.tid, r, conf); }).join('') : '<p class="muted small">No requests sent.</p>') + '</section>';
    return head + body;
  };
  V.requests = function () {
    var tid = (UI.route && UI.route.parts && UI.route.parts[1]) || '';
    var done = plJoined && plJoined.tid === tid ? '<section class="card gold stack-s partner-card" role="status"><h3>You are in!</h3><p>You were enrolled in <b>' + esc(plJoined.tournament) + '</b> automatically and your team with <b>' + esc(plJoined.partner) + '</b> is confirmed.</p><div class="row wrap"><a class="btn small" href="#/t/' + esc(tid) + '">View tournament</a><button class="btn ghost small" data-act="joined-ok">Done</button></div></section>' : '';
    return '<div class="stack"><h1>Partner requests</h1>' + done + '<p class="muted">One tab per tournament. Approving or rejecting in one tab never changes another tournament.</p>' +
      (UI.requestTabs(tid) || UI.empty('No partner requests', 'Join a Choose-your-partner tournament and your requests will show here.', '<a class="btn" href="#/tournaments">Tournaments</a>')) + '</div>';
  };
  A['partner-respond'] = function (el) {
    el.disabled = true;
    S.respondPartner(el.dataset.tid, el.dataset.from, el.dataset.decision).then(function (r) {
      el.disabled = false;
      if (!r.ok) { UI.toast(r.error, true); UI.render(true); return; }
      var res = r.result || {};
      if (el.dataset.decision === 'APPROVE' && res.autoEnrolled) { plJoined = { tid: el.dataset.tid, tournament: res.tournamentName, partner: res.partnerName }; UI.toast('You are enrolled and your team is confirmed.'); location.hash = '#/requests/' + el.dataset.tid; UI.render(true); return; }
      UI.toast(el.dataset.decision === 'APPROVE' ? 'Team confirmed.' : 'Request rejected. You can be chosen again.'); UI.render(true);
    });
  };
  A['partner-send'] = function (el) {
    var tid = el.dataset.tid, to = el.dataset.to;
    el.disabled = true;
    var enrolled = E.isEnrolled(S.state, tid, uid());
    (enrolled ? S.selectPartner(tid, to) : S.act('enroll', { tid: tid, partnerId: to })).then(function (r) {
      el.disabled = false;
      if (!r.ok && E.DUP_REQUEST_RE.test(r.error || '')) { plWarn[tid] = r.error; UI.toast(r.error, true); location.hash = '#/requests/' + tid; return; }      // v26aa: the other player already asked: answer his request on the Requests tab
      if (!r.ok) { if (r.error === E.PARTNER_TAKEN_MSG) plWarn[tid] = r.error; UI.toast(r.error, true); UI.render(true); return; }
      delete plWarn[tid];
      UI.toast(r.result && r.result.partnerStatus === 'confirmed' ? 'Team confirmed.' : 'Request sent. Waiting for approval.'); UI.render(true);
    });
  };
  A['partner-withdraw'] = function (el) {
    el.disabled = true;
    S.act('withdrawPartnerRequest', { tid: el.dataset.tid, toId: el.dataset.to }).then(function (r) { el.disabled = false; if (!r.ok) UI.toast(r.error, true); else UI.toast('Request cancelled.'); UI.render(true); });
  };
  A['partner-none'] = function (el) {
    el.disabled = true;
    S.selectPartner(el.dataset.tid, '').then(function (r) { el.disabled = false; if (!r.ok) UI.toast(r.error, true); else UI.toast('Requests cancelled. You are listed as No Partner.'); UI.render(true); });
  };
  function defaultPartners(s, tid, id) {
    return E.partnerOptions(s, tid, id).map(function (p) {
      return { id: p.id, name: E.fullName(p), level: p.level, gender: p.gender || '', preferredSide: p.preferredSide || '', waiting: E.isWaitingForPartner(s, tid, p.id) };
    });
  }
  /** The partner dropdown, or "No players found". Keeps the current choice visible even if the search no longer lists it. */
  function partnerListHtml(tid, list, pick, hint, open) {
    var s = S.state, tt = E.tournamentById(s, tid);
    if (pick && !list.some(function (p) { return p.id === pick; })) {
      var cur = E.playerById(s, pick);
      if (cur) list = [{ id: cur.id, name: E.fullName(cur), level: cur.level, preferredSide: cur.preferredSide || '', waiting: false }].concat(list);
    }
    if (!list.length) return '<div class="banner" role="status">No players found</div>';
    return '<select class="input' + (open ? ' open-list' : '') + '"' + (open ? ' size="' + Math.min(list.length + 1, 6) + '"' : '') + ' data-change="partner-select" data-tid="' + esc(tid) + '" aria-label="Partner">' +
      '<option value="">No Partner</option>' + list.map(function (p) {
        var lock = tt && E.partnerLockReason(s, tt, p.id, uid());
        return '<option value="' + esc(p.id) + '"' + (p.id === pick ? ' selected' : '') + (lock && p.id !== pick ? ' disabled' : '') + '>' + esc(UI.markText(E.playerById(s, p.id)) + p.name + ' · ' + E.LEVEL_LABEL[p.level] + (p.preferredSide ? ', ' + E.SIDE_LABEL[p.preferredSide] : '') + (p.phone ? ', ' + p.phone : '') + (lock ? ' · already in a confirmed team' : p.waiting ? ' · waiting' : '')) + '</option>';
      }).join('') + '</select>' + (hint ? '<p class="muted small partner-hint">' + esc(hint) + '</p>' : '');
  }
  var searchTimer = null;
  /** Live filtering: from 3 characters the list is replaced by the search results (name or phone, partial). */
  UI.inputs['partner-search'] = function (el) {
    var tid = el.dataset.tid, q = el.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      var box = document.getElementById('partner-list');
      if (!box) return;
      if (q.length < E.MIN_SEARCH) { box.innerHTML = partnerListHtml(tid, defaultPartners(S.state, tid, uid()).filter(UI.playerMatchesFilter), enrollPick[tid] || '', q ? 'Type ' + (E.MIN_SEARCH - q.length) + ' more letter' + (E.MIN_SEARCH - q.length === 1 ? '' : 's') + ' to filter.' : 'Type 3 or more letters to filter the list.'); return; }
      S.searchPlayers(q, tid).then(function (r) {
        if (el.value.trim() !== q || !document.getElementById('partner-list')) return;   // a newer keystroke has taken over
        if (!r.ok) { UI.toast(r.error || 'Search failed.', true); return; }
        var shownList = r.players.filter(UI.playerMatchesFilter);
        document.getElementById('partner-list').innerHTML = partnerListHtml(tid, shownList, enrollPick[tid] || '', shownList.length ? shownList.length + ' player' + (shownList.length === 1 ? '' : 's') + ' found.' : '', true);
      });
    }, 150);
  };
  UI.refreshPartnerList = function () { var el = document.getElementById('partner-search'); if (el) UI.inputs['partner-search'](el); };
  UI.changes['partner-select'] = function (el) {
    enrollPick[el.dataset.tid] = el.value;
    var b = document.getElementById('enroll-btn');
    if (b) b.textContent = el.value ? 'Enroll and send partner request' : 'Confirm enrollment';
  };
  A['pick-partner'] = function (el) { enrollPick[el.dataset.tid] = el.dataset.id; UI.render(true); };
  A['confirm-enroll'] = function (el) {
    var tid = el.dataset.id; el.disabled = true;
    S.act('enroll', { tid: tid, partnerId: enrollPick[tid] || null }).then(function (r) {
      el.disabled = false;
      if (!r.ok) { enrollError[tid] = r.error; UI.toast(r.error, true); UI.render(true); return; }
      delete enrollError[tid]; enrollDone[tid] = true; delete enrollPick[tid];
      if (r.result && r.result.waiting) UI.toast('You are number ' + r.result.position + ' on the waiting list.');
      UI.render(true);
    });
  };

  // ------------------------------------------------------------- gallery
  /* v25: one album per tournament, stored in Supabase Storage (bucket "tournament-gallery", folder = tournament name).
   * Everybody can browse, open a picture full size and download it; organizers also upload and delete (coach.js). */
  function fileNameFor(m, i) {
    var base = (m.path || m.uri || '').split('?')[0].split('/').pop() || '';
    var ext = (/\.(jpe?g|png|webp)$/i.exec(base) || [0, 'jpg'])[1].toLowerCase();
    var t = E.tournamentById(S.state, m.tournamentId);
    return (t ? E.galleryFolder(t) : 'photo') + '-' + (i + 1) + '.' + ext;
  }
  /** Saves the picture to the device. Falls back to opening it in a new tab if the browser blocks the direct download. */
  UI.downloadPhoto = function (id) {
    var m = S.state.media.filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    var list = E.mediaOf(S.state, m.tournamentId), name = fileNameFor(m, list.indexOf(m));
    function save(href, revoke) {
      var a = document.createElement('a'); a.href = href; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); if (revoke) URL.revokeObjectURL(href); }, 1500);
    }
    if (/^data:/.test(m.uri)) { save(m.uri, false); return; }
    fetch(m.uri, { mode: 'cors' }).then(function (r) { if (!r.ok) throw new Error('bad'); return r.blob(); })
      .then(function (blob) { save(URL.createObjectURL(blob), true); UI.toast('Download started.'); })
      .catch(function () { window.open(m.uri, '_blank', 'noopener'); });
  };
  var lb = null;     // lightbox state: { tid, ids, i }
  function lbShow() {
    var host = document.getElementById('lightbox');
    if (!lb) { if (host) host.remove(); document.body.classList.remove('modal-open'); return; }
    if (!host) { host = document.createElement('div'); host.id = 'lightbox'; document.body.appendChild(host); }
    var m = S.state.media.filter(function (x) { return x.id === lb.ids[lb.i]; })[0];
    if (!m) { lb = null; lbShow(); return; }
    document.body.classList.add('modal-open');
    host.innerHTML = '<div class="lb-back" role="dialog" aria-modal="true" aria-label="Photo ' + (lb.i + 1) + ' of ' + lb.ids.length + '">' +
      '<div class="lb-top"><span class="lb-count">' + (lb.i + 1) + ' / ' + lb.ids.length + '</span><span class="lb-actions"><button class="btn small" data-act="photo-download" data-id="' + esc(m.id) + '">Download</button><button class="lb-x" data-act="photo-close" aria-label="Close">&times;</button></span></div>' +
      '<div class="lb-stage"><button class="lb-nav prev" data-act="photo-prev" aria-label="Previous photo"' + (lb.ids.length < 2 ? ' hidden' : '') + '>&#8249;</button>' +
      '<img src="' + esc(UI.safeImg(m.uri)) + '" alt="' + esc(m.caption || 'Tournament photo') + '" referrerpolicy="no-referrer">' +
      '<button class="lb-nav next" data-act="photo-next" aria-label="Next photo"' + (lb.ids.length < 2 ? ' hidden' : '') + '>&#8250;</button></div></div>';
    var x = host.querySelector('.lb-x'); if (x) x.focus();
  }
  function lbStep(d) { if (!lb) return; lb.i = (lb.i + d + lb.ids.length) % lb.ids.length; lbShow(); }
  A['photo-open'] = function (el) { lb = { tid: el.dataset.tid, ids: E.mediaOf(S.state, el.dataset.tid).map(function (m) { return m.id; }), i: Number(el.dataset.i) || 0 }; lbShow(); };
  A['photo-close'] = function () { lb = null; lbShow(); };
  A['photo-prev'] = function () { lbStep(-1); };
  A['photo-next'] = function () { lbStep(1); };
  A['photo-download'] = function (el) { UI.downloadPhoto(el.dataset.id); };
  document.addEventListener('click', function (ev) { if (lb && ev.target.classList && (ev.target.classList.contains('lb-back') || ev.target.classList.contains('lb-stage'))) { lb = null; lbShow(); } });
  document.addEventListener('keydown', function (ev) {
    if (!lb) return;
    if (ev.key === 'Escape') { lb = null; lbShow(); } else if (ev.key === 'ArrowLeft') lbStep(-1); else if (ev.key === 'ArrowRight') lbStep(1);
  });
  (function () {   // swipe left / right inside the lightbox
    var x0 = null;
    document.addEventListener('touchstart', function (ev) { x0 = lb && ev.touches.length === 1 ? ev.touches[0].clientX : null; }, { passive: true });
    document.addEventListener('touchend', function (ev) {
      if (x0 === null || !lb) return;
      var dx = ev.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) lbStep(dx < 0 ? 1 : -1);
    }, { passive: true });
  })();

  /** The tournament's pictures as one grid. editable = organizer view (adds a Delete button under each picture). */
  UI.galleryHtml = function (s, tid, editable) {
    var items = E.mediaOf(s, tid);
    if (!items.length) return UI.banner(editable ? 'No photos yet. Upload the first ones above.' : 'No photos yet. Check back after the first matches.');
    return '<p class="muted small gal-count">' + items.length + (items.length === 1 ? ' photo' : ' photos') + '</p><div class="gal-grid">' + items.map(function (m, i) {
      return '<figure class="gal-item"><button type="button" class="gal-open" data-act="photo-open" data-tid="' + esc(tid) + '" data-i="' + i + '" aria-label="Open photo ' + (i + 1) + ' full size">' +
        '<img src="' + esc(UI.safeImg(m.uri)) + '" alt="' + esc(m.caption || 'Tournament photo ' + (i + 1)) + '" loading="lazy" referrerpolicy="no-referrer"></button>' +
        '<figcaption><button type="button" class="gal-btn" data-act="photo-download" data-id="' + esc(m.id) + '" aria-label="Download photo ' + (i + 1) + '">Download</button>' +
        (editable ? '<button type="button" class="gal-btn danger" data-act="delete-media" data-id="' + esc(m.id) + '" aria-label="Delete photo ' + (i + 1) + '">Delete</button>' : '') + '</figcaption></figure>';
    }).join('') + '</div>';
  };
  V.gallery = function () {
    var s = S.state, tid = UI.route.parts[1], t = E.tournamentById(s, tid);
    if (t && !E.tournamentVisible(s, t, uid(), S.role())) t = null;
    if (!t) return UI.back('#/home', 'Dashboard') + UI.empty('Tournament not found', 'It may have been removed by the organizer.');
    return '<div class="stack">' + UI.back('#/t/' + tid, t.name) + '<h1>Photo gallery</h1><p class="muted">' + esc(t.name) + '</p>' + UI.galleryHtml(s, tid, false) + '</div>';
  };

  // -------------------------------------------------------------- alerts
  /** Every alert leads to the place it came from (E.alertLink). A removed, closed or hidden target is shown as such instead of a dead link. */
  UI.alertList = function (list, unseen, admin) {
    if (!list.length) return UI.empty('You are all caught up', 'Alerts about draws, courts and results will show up here.');
    return '<div class="card flat">' + list.map(function (a) {
      var lk = E.alertLink(S.state, a, admin ? '' : uid(), !!admin), cls = 'alert' + (unseen[a.id] ? ' unread' : '');
      var inner = '<span class="dot"></span><div><b>' + esc(a.title) + '</b><span class="muted">' + esc(a.body) + '</span>' +
        (lk.state === 'ok' ? '<span class="small go">' + esc(lk.label) + ' \u203a</span>' : lk.state === 'gone' ? '<span class="muted small">' + esc(lk.label) + '</span>' : '') + '</div><span class="when">' + esc(UI.timeAgo(a.at)) + '</span>';
      if (admin && a.kind === 'REGISTRATION') {      // v26av: a new registration: Approve / Reject / Open Profile
        var rp = E.playerById(S.state, a.userId), pend = rp && E.approvalOf(rp) === 'PENDING';
        return '<div class="' + cls + '">' + inner + '<div class="row wrap gap-s" style="flex-basis:100%;margin-top:6px">' + (pend ? UI.registrationButtons(rp) : rp ? '<span class="muted small">' + (E.approvalOf(rp) === 'APPROVED' ? 'Already approved.' : 'Already rejected.') + '</span><button class="btn ghost small" data-act="profile" data-id="' + esc(rp.id) + '">Open Profile</button>' : '') + '</div></div>';
      }
      return lk.state === 'ok' ? '<a class="' + cls + ' linked" href="' + esc(lk.href) + '" data-alert-id="' + esc(a.id) + '">' + inner + '</a>' : '<div class="' + cls + (lk.state === 'gone' ? ' gone' : '') + '">' + inner + '</div>';
    }).join('') + '</div>';
  };
  V.alerts = function () {
    var s = S.state, id = uid(), list = E.alertsFor(s, id);
    if (alertsUnreadSeen === null) {
      alertsUnreadSeen = {}; list.forEach(function (a) { if (!a.isRead) alertsUnreadSeen[a.id] = true; });
      if (Object.keys(alertsUnreadSeen).length) setTimeout(function () { S.act('markAlertsRead', {}); }, 600);
    }
    return '<div class="stack"><h1>Alerts</h1>' + UI.alertList(list, alertsUnreadSeen) + '</div>';
  };
  UI.resetAlertsSeen = function () { alertsUnreadSeen = null; };

  // ------------------------------------------------------------- profile
  F.profilePhoto = function (form, d) {
    var pic = UI.pickedImage(d, 'photoUrl');
    if (pic === undefined) { UI.toast('Choose a JPG or PNG picture first.', true); return; }
    return S.setProfilePhoto(pic).then(function (r) {
      if (!r.ok) { UI.toast(r.error, true); return; }
      UI.toast(pic ? 'Profile picture saved.' : 'Profile picture removed.'); UI.render(true);
    });
  };
  function myPartnerCards(s, id) {
    var cards = s.tournaments.filter(function (t) { return t.isActive && t.fixedPairs && !E.isAmericano(t) && t.stage === 'REGISTRATION' && E.isEnrolled(s, t.id, id); }).map(function (t) { return UI.partnerCard(t.id); }).join('');
    return cards ? UI.sectionHead('My partner') + cards : '';
  }
  F.profileEmail = function (form, d) {
    var bad = E.validateEmail(d.email); if (bad) { UI.toast(bad, true); return; }
    return S.setEmail(d.email).then(function (r) { if (!r.ok) UI.toast(r.error, true); else { UI.toast('Email saved.'); UI.render(true); } });
  };
  F.changePassword = function (form, d) {
    return S.changePassword(d.oldPassword, d.newPassword).then(function (r) { if (!r.ok) UI.toast(r.error, true); else { form.reset(); UI.toast('Password changed.'); } });
  };
  V.profile = function () {
    var s = S.state, me = S.me(), id = uid();
    if (!me) return UI.empty('Profile unavailable', 'Your account could not be found. Try signing in again.', '<button class="btn" data-act="logout">Log out</button>');
    var st = E.statsFor(s, id), hist = E.tournamentsFor(s, id);
    return '<div class="stack"><div class="row between"><h1>Profile</h1><button class="btn ghost small logout-btn" data-act="logout" aria-label="Log out"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg><span>Logout</span></button></div><div class="card"><div class="row">' + UI.avatar(me, 'big') + '<div><h2>' + UI.pn(me) + '</h2><p class="muted">@' + esc(me.username) + '</p></div><div style="margin-left:auto">' + UI.pill(E.LEVEL_LABEL[me.level], 'gold') + '</div></div>' +
      '<div class="mt">' + UI.kv('Phone', esc(me.phone)) + UI.kv('Address', esc(me.address)) + UI.kv('Preferred side', esc(me.preferredSide ? E.SIDE_LABEL[me.preferredSide] : 'Not set')) + UI.kv('Member since', esc(E.shortDay(me.joinedOn))) + UI.kv('Role', esc(me.role.charAt(0).toUpperCase() + me.role.slice(1))) + '</div></div>' +
      '<form class="card stack-s" data-form="profileEmail"><label class="field"><span>Email (used to send you a new password if you forget it)</span><input class="input" name="email" type="email" inputmode="email" autocomplete="email" required value="' + esc(me.email || '') + '" placeholder="name@gmail.com"></label><button class="btn" type="submit">Save email</button></form>' +
      '<form class="card stack-s" data-form="changePassword"><h3>Change password</h3><label class="field"><span>Current password</span><input class="input" name="oldPassword" type="password" autocomplete="current-password" required></label>' +
      '<label class="field"><span>New password</span><input class="input" name="newPassword" type="password" autocomplete="new-password" minlength="6" required></label><button class="btn" type="submit">Change password</button></form>' +
      (UI.visibilityCard ? UI.visibilityCard() : '') + myPartnerCards(s, id) + (UI.whatsappPrefCard ? UI.whatsappPrefCard() : '') +
      '<section class="card stack-s"><h3>Privacy &amp; my data</h3><p class="muted small">See and download what the app keeps about you, choose which messages you get, or ask for a correction or for your account to be deleted.</p><div class="row wrap"><a class="btn ghost" href="#/privacy">Privacy &amp; my data</a></div></section>' +
      '<form class="card" data-form="profilePhoto">' + UI.imagePicker('photoUrl', me.photoUrl || '', 'Profile picture', S.mode === 'supabase' ? 'JPG or PNG. Other players see it only while "Profile picture" is on under "What other players can see".' : 'JPG or PNG. Shown in your profile and in player lists.', 'round') + '<button class="btn" type="submit">Save picture</button></form>' +
      UI.sectionHead('Achievements') + achievementTiles(E.achievementsFor(s, id)) +
      UI.sectionHead('Career statistics') + tiles(E.careerStatsFor(s, id)) +
      UI.sectionHead('Tournament history') + (hist.length ? '<div class="card flat">' + hist.map(function (t) {
        var team = E.teamOf(s, t.id, id);
        var champ = E.achievementsFor(s, id, t.id).titles > 0;
        return '<a class="pick" style="color:inherit" href="#/t/' + esc(t.id) + '"><span class="grow"><b>' + esc(t.name) + '</b><br><span class="muted small">' + esc(E.typeLabel(t)) + ', ' + esc(E.longDay(t.date)) + (E.isAmericano(t) || !team ? '' : ', ' + UI.teamName(s, team.id)) + '</span></span>' + (champ ? UI.pill('Champion', 'gold') : UI.pill(E.statusLabel(t))) + '</a>';
      }).join('') + '</div>' : UI.banner('You have not entered a tournament yet.')) +
      '</div>';
  };
  A.logout = function () { S.logout(); UI.go('#/login'); };
})();
