/* Main menu (3-line hamburger, slide-in side panel), the Settings page and phone notifications. */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, A = UI.acts, V = UI.views;
  var open = false;

  /* ---------------------------------------------------------------- menu */
  function ico(d) { return '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; }
  var ICONS = {
    dash: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    cup: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
    league: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    live: '<circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
    check: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
    // v26az: padel icons for the bottom bar and the top tabs
    court: '<rect x="5" y="2.5" width="14" height="19" rx="1.5"/><path d="M3.5 12h17M5 7h14M5 17h14M12 7v10"/>',
    ball: '<circle cx="12" cy="12" r="8.5"/><path d="M5.2 7.2c3.6 1.4 5.6 5.4 4.6 13M18.8 16.8c-3.6-1.4-5.6-5.4-4.6-13"/>',
    racket: '<ellipse cx="10" cy="9" rx="6.3" ry="6.8"/><path d="M14.4 14.1l2.3 2.4M16.2 16l4.3 4.6" /><path d="M7.5 6.5h.01M10 6h.01M12.5 6.5h.01M7 9h.01M9.5 9h.01M12 9h.01M14.5 9h.01M8 11.5h.01M10.5 11.5h.01M13 11.5h.01" stroke-width="2.2"/>',
    podium: '<path d="M2.5 21h19M4 21v-6h5v6M9 21V10h6v11M15 21v-4h5v4"/><path d="M12 3l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2L8.8 5.3 11 5z"/>',
    board: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M12 8v8"/><path d="M6.5 9.5h2.5v5H6.5zM15 9.5h2.5v5H15z"/>',
    wa: '<path d="M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.6z"/><path d="M9 8.5c0 3.2 2.3 6 5.6 6.6l1.1-1.3-2-1-.8.8a4.4 4.4 0 0 1-2.4-2.4l.8-.8-1-2L9 8.5z"/>',
    insta: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.8"/>',      // v26bg: Social Media Manager
    dot: '<circle cx="12" cy="12" r="2.2"/>',
    events: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/><circle cx="12" cy="15" r="2.6"/>',      // v26br: Events module
    bag: '<path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/>',      // v26ce: Marketplace
    shield: '<path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>',      // v26da: Privacy & data
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M17 4a3.5 3.5 0 0 1 0 7M22 20a6 6 0 0 0-4-5.6"/>'
  };
  UI.navIcon = function (name) { return ICONS[name] ? ico(ICONS[name]) : ''; };      // 26db: the sign-in welcome list uses the same icons
  function badge(n) { return n ? '<span class="badge">' + n + '</span>' : ''; }

  /** The menu entries, in order: [href, label, icon, active(cur), extra]. */
  function items(org) {
    var cur = UI.route.parts, s = S.state, id = S.session.userId, c0 = cur[0];
    var myAlerts = E.unreadCountFor(s, id), orgAlerts = org ? E.unreadAdminCount(s) : 0;
    var nav = E.accessFor(s, id).nav;
    var all = [
      [org ? '#/coach' : '#/home', 'Dashboard', 'dash', org ? (c0 === 'coach' && (!cur[1] || ['t', 'new', 'edit', 'gallery'].indexOf(cur[1]) >= 0)) : c0 === 'home', '', 'dashboard'],
      ['#/match/new', 'Create Match', 'plus', c0 === 'match' && cur[1] === 'new', '', 'createMatch'],
      ['#/matches?s=open', 'View Matches', 'list', c0 === 'matches' || (c0 === 'match' && cur[1] !== 'new'), '', 'showMatches'],
      ['#/tournaments', 'Tournaments', 'cup', ['tournaments', 't', 'enroll', 'gallery'].indexOf(c0) >= 0, '', 'tournaments'],
      ['#/league', 'Leagues', 'league', c0 === 'league', '', 'leagues'],
      ['#/history', 'History', 'clock', c0 === 'history', '', 'history'],
      ['#/profile', 'Profile', 'user', c0 === 'profile', '', 'profile']
    ];
    var main = all.filter(function (x) { return nav[x[5]] !== false; });
    var more = org ?
      [['#/live', 'Live', 'clock', c0 === 'live'], ['#/rankings', 'Rankings', 'league', c0 === 'rankings'], ['#/coach/alerts', 'Organizer alerts', 'bell', cur[1] === 'alerts', badge(orgAlerts)], ['#/alerts', 'My alerts', 'bell', c0 === 'alerts', badge(myAlerts)], ['#/coach/registrations', 'Registrations', 'user', cur[1] === 'registrations', badge(E.registrationStats(s).pending)], ['#/coach/players', 'Players', 'user', cur[1] === 'players'], ['#/coach/events', 'Events', 'events', cur[1] === 'events'], ['#/coach/market', 'Marketplace management', 'bag', cur[1] === 'market', badge(UI.marketPendingCount ? UI.marketPendingCount() : 0)], ['#/coach/organizers', 'Organizers', 'user', cur[1] === 'organizers'], ['#/games', 'My games', 'list', c0 === 'games']].concat(S.role() === 'admin' ? [['#/coach/whatsapp', 'WhatsApp', 'wa', cur[1] === 'whatsapp'], ['#/coach/privacy', 'Data protection', 'shield', cur[1] === 'privacy']] : []) :
      [['#/alerts', 'Alerts', 'bell', c0 === 'alerts', badge(myAlerts)], ['#/requests', 'Partner requests', 'user', c0 === 'requests', badge(E.requestTabs(s, id).reduce(function (n, x) { return n + x.pending; }, 0))], ['#/games', 'My games', 'list', c0 === 'games'], ['#/players', 'Players', 'user', c0 === 'players']];
    more = more.filter(function (x) { return x[2] === 'bell' ? nav.alerts : (x[1] === 'Players' ? nav.players !== false || org : (x[1] === 'My games' ? nav.games : true)); });
    if (UI.marketAllowed && UI.marketAllowed()) more.splice(org ? 0 : 1, 0, ['#/market', 'Marketplace', 'bag', c0 === 'market']);      // v26ce: JVT residents, organizers and admins (side menu, not the bottom bar)
    else more = more.filter(function (x) { return x[0] !== '#/coach/market'; });      // v26ch: management only where the marketplace runs
    var social = org && UI.socialMenuItems ? UI.socialMenuItems(org) : [];      // v26bg: admins and organizers only (js/social.js)
    more.push(['#/privacy', 'Privacy & my data', 'shield', c0 === 'privacy']);      // v26da: Privacy Center, every signed-in person
    return { main: main, more: more, social: social, settings: ['#/settings', 'Settings', 'gear', ['settings', 'themes', 'install', 'connect'].indexOf(c0) >= 0] };
  }
  function row(it) { return '<a class="drawer-link" href="' + it[0] + '"' + (it[3] ? ' aria-current="page"' : '') + '>' + ico(ICONS[it[2]]) + '<span>' + esc(it[1]) + '</span>' + (it[4] || '') + '</a>'; }

  /* ---------------------------------------------------------------- v26ax design D: bottom bar (phones) and top tabs (desktop) */
  /** The four main sections, in bar order: [href, label, icon, active, badge]. The fifth place is the Me / More button (opens the side panel). */
  function tabItems(org) {
    var cur = UI.route.parts, c0 = cur[0], s = S.state, id = S.session.userId, acc = E.accessFor(s, id), nav = acc.nav;
    var events = ['tournaments', 't', 'enroll', 'gallery', 'league'].indexOf(c0) >= 0;
    if (org) {
      var pend = E.registrationStats(s).pending;
      return [['#/coach', 'Dashboard', 'court', c0 === 'coach' && (!cur[1] || ['t', 'new', 'edit', 'gallery'].indexOf(cur[1]) >= 0), ''],
        ['#/tournaments', 'Tournaments', 'cup', events, ''],
        ['#/coach/events', 'Events', 'events', c0 === 'coach' && cur[1] === 'events', ''],      // v26br: the Events module; the Tournaments tab keeps its old place
        ['#/results', 'Results', 'board', c0 === 'results' || c0 === 'live', UI.resultsDueCount ? (UI.resultsDueCount() || '') + '' : ''],
        ['#/coach/players', 'Players', 'racket', c0 === 'coach' && ['players', 'registrations'].indexOf(cur[1]) >= 0, pend ? String(pend) : '']];
    }
    return [['#/home', 'Home', 'court', c0 === 'home', ''],
      nav.tournaments ? ['#/tournaments', 'Tournaments', 'cup', events, ''] : null,      // v26br: 'Events' is now the Events module (organizers)
      acc.resident ? ['#/live', 'Live', 'ball', c0 === 'live', ''] : null,
      acc.resident ? ['#/rankings', 'Rankings', 'podium', c0 === 'rankings', ''] : (nav.games ? ['#/games', 'My games', 'list', c0 === 'games', ''] : null)].filter(Boolean);
  }
  function tabLink(it, cls) {
    return '<a class="' + cls + '" href="' + it[0] + '" title="' + esc(it[1]) + '"' + (it[3] ? ' aria-current="page"' : '') + '>' + ico(ICONS[it[2]]) + '<span>' + esc(it[1]) + '</span>' + (it[4] ? '<i class="tab-badge" aria-label="' + esc(it[4]) + ' waiting">' + esc(it[4]) + '</i>' : '') + '</a>';
  }
  function moreCount(org) { return E.unreadCountFor(S.state, S.session.userId) + (org ? E.unreadAdminCount(S.state) : 0); }
  /** Desktop and tablet: the sections as tabs in the top bar (hidden on phones, where the bottom bar takes over). */
  UI.tabNav = function (org) {
    return '<nav class="tabnav" aria-label="Sections">' + tabItems(org).map(function (it) { return tabLink(it, 'tn-link'); }).join('') + '</nav>';
  };
  /** Phones: the floating bottom bar. The last button opens the side panel with everything else (alerts, profile, history, settings, logout). */
  UI.tabBar = function (org) {
    var n = moreCount(org), meOn = ['profile', 'alerts', 'requests', 'history', 'settings', 'themes', 'install', 'players', 'privacy'].indexOf(UI.route.parts[0]) >= 0 || (org && ['alerts', 'organizers'].indexOf(UI.route.parts[1]) >= 0);
    return '<nav class="tabbar" aria-label="Main sections">' + tabItems(org).map(function (it) { return tabLink(it, 'tb-link'); }).join('') +
      '<button type="button" class="tb-link tb-more" data-act="menu-toggle" aria-controls="drawer" aria-expanded="' + open + '"' + (meOn ? ' aria-current="page"' : '') + '>' + ico(org ? ICONS.more : ICONS.user) + '<span>' + (org ? 'More' : 'Me') + '</span>' + (n ? '<i class="tab-badge" aria-label="' + n + ' unread">' + n + '</i>' : '') + '</button></nav>';
  };

  /* ---------------------------------------------------------------- v26cl app shell: the desktop sidebar */
  /** Sidebar groups by address. Every entry comes from the top tabs and the side panel above (same rules, same order inside a group);
   *  an address not listed here still shows, under "More", so nothing can go missing. */
  var GROUP_OF = {
    '#/coach': 0, '#/home': 0, '#/coach/alerts': 0, '#/alerts': 0,
    '#/tournaments': 1, '#/coach/events': 1, '#/league': 1, '#/results': 1, '#/live': 1, '#/rankings': 1, '#/history': 1,
    '#/coach/players': 2, '#/coach/registrations': 2, '#/coach/organizers': 2, '#/players': 2, '#/requests': 2,
    '#/market': 3, '#/coach/market': 3, '#/match/new': 3, '#/matches?s=open': 3, '#/games': 3,
    '#/coach/whatsapp': 4, '#/coach/privacy': 4, '#/profile': 6, '#/privacy': 6
  };
  var SIDE_ICON = { '#/live': 'live', '#/rankings': 'podium', '#/results': 'board', '#/coach/players': 'users', '#/players': 'users', '#/coach/registrations': 'check', '#/games': 'racket', '#/requests': 'users', '#/coach': 'dash', '#/home': 'home' };      // icons only
  function sideGroups(org) {
    var it = items(org), seen = {}, all = [];
    function add(x) {
      var b = x[4] ? (String(x[4]).charAt(0) === '<' ? x[4] : badge(x[4])) : '';
      if (seen[x[0]]) { var y = seen[x[0]]; y[3] = y[3] || x[3]; if (!y[4]) y[4] = b; return; }
      var e = [x[0], x[1], SIDE_ICON[x[0]] || x[2], !!x[3], b]; seen[x[0]] = e; all.push(e);
    }
    tabItems(org).forEach(add); it.main.forEach(add); it.more.forEach(add);
    var names = org ? ['', 'Competition', 'Members', 'Community', 'Outreach', 'More', 'Account'] : ['', 'Play', 'Community', 'Community', 'More', 'More', 'Account'];
    var g = [[], [], [], [], [], [], []];
    all.forEach(function (x) { var k = GROUP_OF[x[0]]; g[k == null ? 5 : k].push(x); });
    if (!org) {      // players: matches and games under Play; players, partner requests and the marketplace under Community
      g[1] = g[1].concat(g[3].filter(function (x) { return x[0] !== '#/market'; }));
      g[2] = g[2].concat(g[3].filter(function (x) { return x[0] === '#/market'; })); g[3] = []; g[5] = g[4].concat(g[5]); g[4] = [];
    }
    it.social.forEach(function (x) { g[4].push([x[0], x[1], x[2], !!x[3], '']); });
    return g.map(function (list, i) { return { label: names[i], items: list }; }).filter(function (x) { return x.items.length; });
  }
  /** Wide screens on the Default and Dark themes (shown from 1100px by the component stylesheet): the same entries as the top tabs and the side panel, grouped. */
  UI.sideNav = function (org) {
    var me = S.me(), it = items(org);
    return '<aside class="sidenav" aria-label="Main menu"><a class="sn-brand" href="#/">' + UI.padelMark() + '<span>' + esc(E.BRAND) + '</span></a>' +
      '<nav class="sn-nav">' + sideGroups(org).map(function (grp) {
        return '<div class="sn-group">' + (grp.label ? '<div class="sn-label">' + esc(grp.label) + '</div>' : '') + grp.items.map(function (x) {
          return '<a class="sn-link" href="' + x[0] + '"' + (x[3] ? ' aria-current="page"' : '') + '>' + ico(ICONS[x[2]] || ICONS.dot) + '<span>' + esc(x[1]) + '</span>' + (x[4] || '') + '</a>';
        }).join('') + '</div>';
      }).join('') + '</nav>' +
      '<div class="sn-foot">' + '<a class="sn-link" href="' + it.settings[0] + '"' + (it.settings[3] ? ' aria-current="page"' : '') + '>' + ico(ICONS.gear) + '<span>Settings</span></a>' +
      '<button type="button" class="sn-link sn-logout" data-act="logout">' + ico(ICONS.out) + '<span>Logout</span></button>' +
      '<div class="sn-user">' + (me ? UI.avatar(me, 'small') : '') + '<div class="grow"><b>' + esc(me ? E.fullName(me) : '') + '</b><small>' + (org ? (S.role() === 'admin' ? 'Admin' : 'Organizer') : 'Player') + ' · ' + esc(E.APP_VERSION) + '</small></div>' + UI.instagramLink() + '</div></div></aside>';
  };

  /** The top-bar actions: Instagram, alerts bell and the hamburger button. */
  UI.menuButton = function (org) {
    var n = E.unreadCountFor(S.state, S.session.userId) + (org ? E.unreadAdminCount(S.state) : 0);
    return '<div class="top-actions">' + UI.instagramLink() +
      '<button type="button" class="burger' + (open ? ' open' : '') + '" data-act="menu-toggle" aria-label="Menu" aria-expanded="' + open + '" aria-controls="drawer"><span></span><span></span><span></span>' + (n ? '<i class="burger-dot" aria-hidden="true"></i>' : '') + '</button></div>';
  };
  /** The side panel (outside the header so it can cover the page). */
  UI.menuPanel = function (org) {
    var it = items(org), me = S.me();
    return '<div class="drawer-back' + (open ? ' show' : '') + '" data-act="menu-close"></div>' +
      '<aside class="drawer' + (open ? ' show' : '') + '" id="drawer" aria-label="Main menu" aria-hidden="' + !open + '"' + (open ? '' : ' inert') + '>' +
      '<div class="drawer-head"><div class="row">' + (me ? UI.avatar(me, 'small') : '') + '<div class="grow"><b>' + esc(me ? E.fullName(me) : '') + '</b><small class="muted">' + esc(E.BRAND) + '</small></div></div><button type="button" class="drawer-x" data-act="menu-close" aria-label="Close menu">&times;</button></div>' +
      '<nav class="drawer-nav">' + it.main.map(row).join('') + '<div class="drawer-sep"><span>More</span></div>' + it.more.map(row).join('') +
        (it.social.length ? '<div class="drawer-sep"><span>Social Media Manager</span></div>' + it.social.map(row).join('') : '') + '<div class="drawer-sep"></div>' + row(it.settings) +
      '<button type="button" class="drawer-link logout" data-act="logout">' + ico(ICONS.out) + '<span>Logout</span></button><p class="muted small" style="text-align:center;margin:12px 0 0">App version ' + esc(E.APP_VERSION) + '</p></nav></aside>';
  };
  function apply() {
    var b = document.querySelector('.burger'), d = document.getElementById('drawer'), k = document.querySelector('.drawer-back');
    if (!d) return;
    d.classList.toggle('show', open); k.classList.toggle('show', open); b.classList.toggle('open', open);
    b.setAttribute('aria-expanded', String(open)); d.setAttribute('aria-hidden', String(!open));
    var tm = document.querySelector('.tb-more'); if (tm) tm.setAttribute('aria-expanded', String(open));
    if (open) d.removeAttribute('inert'); else d.setAttribute('inert', '');
    document.body.classList.toggle('menu-open', open);
    if (open) { var f = d.querySelector('.drawer-link'); if (f) setTimeout(function () { f.focus(); }, 60); } else { var back = b && b.offsetParent ? b : document.querySelector('.tb-more'); if (back) back.focus(); }
  }
  UI.menuClose = function () { if (!open) return; open = false; apply(); };
  A['menu-toggle'] = function () { open = !open; apply(); };
  A['menu-close'] = function () { UI.menuClose(); };
  document.addEventListener('click', function (ev) { if (ev.target.closest('.drawer-link[href]')) { open = false; document.body.classList.remove('menu-open'); var d = document.getElementById('drawer'); if (d) d.classList.remove('show'); var k = document.querySelector('.drawer-back'); if (k) k.classList.remove('show'); } });   // the link navigates; the new page renders the panel closed
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') UI.menuClose(); });
  window.addEventListener('hashchange', function () { open = false; document.body.classList.remove('menu-open'); });

  /* ---------------------------------------------------------------- phone notifications */
  var KEY = 'padel_notified_', ASKED = 'padel_notify_asked';
  function supported() { return typeof window !== 'undefined' && 'Notification' in window; }
  function load(uid) { try { return JSON.parse(localStorage.getItem(KEY + uid) || 'null'); } catch (e) { return null; } }
  function save(uid, ids) { try { localStorage.setItem(KEY + uid, JSON.stringify(ids.slice(-300))); } catch (e) { /* ignore */ } }
  function show(a) {
    var lk = E.alertLink(S.state, a, S.session.userId), url = lk.state === 'ok' ? lk.href : '#/alerts', opts = { body: a.body, tag: a.id, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: url }, vibrate: [120, 60, 120] };
    var fallback = function () { try { var n = new Notification(a.title, opts); n.onclick = function () { window.focus(); location.hash = url; n.close(); }; } catch (e) { /* ignore */ } };
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) navigator.serviceWorker.getRegistration().then(function (reg) { if (reg && reg.showNotification) reg.showNotification(a.title, opts); else fallback(); }, fallback); else fallback();
  }
  /** New match alerts (a match is full, a result, a change) are shown as a notification on the phone once. The first run only records what is already there. */
  UI.deviceNotify = function () {
    if (!S.session || !S.state || !supported()) return;
    var uid = S.session.userId, list = E.alertsFor(S.state, uid), seen = load(uid);
    var ids = list.map(function (a) { return a.id; });
    if (seen === null) { save(uid, ids); return; }
    var fresh = list.filter(function (a) { return a.kind === 'MATCH' && !a.isRead && seen.indexOf(a.id) < 0; });
    if (!fresh.length) return;
    save(uid, seen.concat(fresh.map(function (a) { return a.id; })));
    if (Notification.permission === 'granted') fresh.slice(0, 3).forEach(show);
  };
  S.subscribe(function () { try { UI.deviceNotify(); } catch (e) { /* ignore */ } });
  /** Asked once, the first time a player creates or joins a match (the tap is the permission gesture). */
  UI.askNotify = function () {
    if (!supported() || Notification.permission !== 'default') return;
    try { if (localStorage.getItem(ASKED)) return; localStorage.setItem(ASKED, '1'); } catch (e) { /* ignore */ }
    try { Notification.requestPermission(); } catch (e) { /* ignore */ }
  };
  A['notify-enable'] = function () {
    if (!supported()) { UI.toast('This browser cannot show notifications. Install the app on your phone to get them.', true); return; }
    Promise.resolve(Notification.requestPermission()).then(function (p) { UI.toast(p === 'granted' ? 'Notifications are on.' : 'Notifications are blocked. Allow them in your browser or phone settings.', p !== 'granted'); UI.render(true); });
  };
  UI.changes['allow-players-create'] = function (el) {
    var on = el.checked;
    S.act('setAllowPlayersCreateMatch', { value: on }).then(function (r) {
      if (!r.ok) { el.checked = !on; UI.toast(r.error, true); return; }
      UI.toast(on ? 'JVT residents can now create and view matches.' : 'Create Match and View Matches are hidden from players.'); UI.render(true);
    });
  };
  A['notify-test'] = function () { if (Notification.permission === 'granted') show({ id: 'test' + Date.now(), title: 'Match full', body: E.MATCH_FULL_MSG, matchId: '' }); };

  /* ---------------------------------------------------------------- Settings */
  function card(title, text, actions) { return '<section class="card stack-s"><h3>' + esc(title) + '</h3><p class="muted small">' + text + '</p>' + (actions ? '<div class="row wrap">' + actions + '</div>' : '') + '</section>'; }
  V.settings = function () {
    var org = S.isOrganizer(), perm = supported() ? Notification.permission : 'unsupported';
    var state = perm === 'granted' ? 'On' : perm === 'denied' ? 'Blocked' : perm === 'unsupported' ? 'Not supported here' : 'Off';
    return '<div class="stack"><div><h1>Settings</h1><p class="muted">Appearance, notifications and the app on your phone.</p></div>' +
      card('Appearance', 'Choose how the app looks. It applies at once and every time you sign in.', '<a class="btn" href="#/themes">Themes</a>') +
      card('Notifications', 'Get a notification on your phone when a match you are in becomes full, and when its details or result change. Status: <b>' + esc(state) + '</b>.',
        (perm === 'granted' ? '<button class="btn ghost" data-act="notify-test">Send a test</button>' : perm === 'default' ? '<button class="btn" data-act="notify-enable">Turn on notifications</button>' : '')) +
      card('Install the app', 'Add the app to your home screen to open it like any other app.', '<a class="btn ghost" href="#/install">Install App</a>') +
      card('Privacy and your data', 'How JVT Padel uses your information. See, download or correct your data, choose your messages, or ask for your account to be deleted.', '<a class="btn" href="#/privacy">Privacy &amp; my data</a><a class="btn ghost" href="/privacy-policy">Privacy Policy</a><a class="btn ghost" href="/terms-and-conditions">Terms</a><a class="btn ghost" href="/data-deletion">Data Deletion</a>') +
      (org ? card('Matches for players', 'Organizers always see Create Match and View Matches. Turn this on to give them to JVT residents too, on the dashboard and in the menu. Non-JVT players never get them.',
        '<label class="row"><span class="switch"><input type="checkbox" data-change="allow-players-create"' + (E.allowPlayersCreateMatch(S.state) ? ' checked' : '') + ' aria-label="Enable Create Match and View Matches for Players"><i></i></span><span class="small">Enable Create Match &amp; View Matches for Players</span></label>') : '') +
      (org ? card('Connection', 'Where the data is stored (organizers only).', '<a class="btn ghost" href="#/connect">Connection</a>') : '') + '</div>';
  };
})();
