/* Prototype shell: builds the sidebar, header, phone app bar, bottom bar and More sheet from one navigation list.
 * Every entry is an existing route and keeps today's visibility rule (noted in `who`); nothing is added or removed.
 * Query options: ?mode=dark  ?club=gold  ?rail=1 (collapsed sidebar)  ?role=player */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search), root = document.documentElement, body = document.body;
  if (q.get('mode')) root.setAttribute('data-mode', q.get('mode'));
  if (q.get('club')) root.setAttribute('data-club', q.get('club'));
  var role = q.get('role') || body.dataset.role || 'org', page = body.dataset.page || '';

  var P = {
    dash: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
    cup: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
    events: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
    league: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    board: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M12 8v8"/><path d="M6.5 9.5h2.5v5H6.5zM15 9.5h2.5v5H15z"/>',
    live: '<circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
    podium: '<path d="M2.5 21h19M4 21v-6h5v6M9 21V10h6v11M15 21v-4h5v4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M17 4a3.5 3.5 0 0 1 0 7M22 20a6 6 0 0 0-4-5.6"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    bag: '<path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    racket: '<ellipse cx="10" cy="9" rx="6.3" ry="6.8"/><path d="M14.4 14.1l2.3 2.4M16.2 16l4.3 4.6"/>',
    insta: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.8"/>',
    wa: '<path d="M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.6z"/><path d="M9 8.5c0 3.2 2.3 6 5.6 6.6l1.1-1.3-2-1-.8.8a4.4 4.4 0 0 1-2.4-2.4l.8-.8-1-2L9 8.5z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    collapse: '<path d="M15 6l-6 6 6 6"/><path d="M20 4v16"/>',
    out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'
  };
  window.ICO = function (k, cls) { return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (P[k] || '') + '</svg>'; };
  var ico = window.ICO;
  window.MARK = '<span class="mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><rect x="4" y="3" width="16" height="18" rx="2" stroke="#fff" stroke-opacity=".9" stroke-width="1.6"/><path d="M4 12h16M12 7v10M4 7h16M4 17h16" stroke="#fff" stroke-opacity=".45" stroke-width="1.2"/><circle cx="16.5" cy="9.5" r="2.4" fill="var(--signal)"/></svg></span>';

  /* [key, label, icon, href, count, who] : who = today's rule, shown in the prototype notes, never enforced here */
  var ORG = [
    { items: [['dash', 'Dashboard', 'dash', 'dashboard.html'], ['alerts', 'Organizer alerts', 'bell', '#/coach/alerts', 11]] },
    { label: 'Competition', items: [['tournaments', 'Tournaments', 'cup', 'tournament.html'], ['events', 'Events', 'events', '#/coach/events'], ['leagues', 'Leagues', 'league', '#/league'], ['results', 'Results', 'board', '#/results', 9, 'hot'], ['live', 'Live', 'live', '#/live'], ['rankings', 'Rankings', 'podium', '#/rankings'], ['history', 'History', 'clock', '#/history']] },
    { label: 'Members', items: [['players', 'Players', 'users', 'players.html'], ['registrations', 'Registrations', 'inbox', '#/coach/registrations', 2], ['organizers', 'Organizers', 'shield', '#/coach/organizers']] },
    { label: 'Community', items: [['market', 'Marketplace', 'bag', 'marketplace.html'], ['marketmod', 'Marketplace management', 'flag', '#/coach/market', 3], ['creatematch', 'Create match', 'plus', '#/match/new'], ['matches', 'View matches', 'list', '#/matches'], ['games', 'My games', 'racket', '#/games']] },
    { label: 'Outreach', items: [['social', 'Social media', 'insta', '#/coach/social'], ['whatsapp', 'WhatsApp', 'wa', '#/coach/whatsapp']] }
  ];
  var PLAYER = [
    { items: [['home', 'Home', 'home', 'player.html'], ['alerts', 'Alerts', 'bell', '#/alerts', 3]] },
    { label: 'Play', items: [['tournaments', 'Tournaments', 'cup', 'tournament.html?role=player'], ['live', 'Live', 'live', '#/live'], ['rankings', 'Rankings', 'podium', '#/rankings'], ['myevents', 'My events', 'events', '#/myevents'], ['creatematch', 'Create match', 'plus', '#/match/new'], ['matches', 'View matches', 'list', '#/matches'], ['games', 'My games', 'racket', '#/games'], ['history', 'History', 'clock', '#/history']] },
    { label: 'Community', items: [['players', 'Players', 'users', '#/players'], ['requests', 'Partner requests', 'inbox', '#/requests', 1], ['market', 'Marketplace', 'bag', 'marketplace.html?role=player']] }
  ];
  var groups = role === 'player' ? PLAYER : ORG;
  /* phones: the same four or five sections as today's bottom bar, then More */
  var BAR = role === 'player' ? [['home', 'Home', 'home', 'player.html'], ['tournaments', 'Tournaments', 'cup', 'tournament.html?role=player'], ['live', 'Live', 'live', '#/live'], ['rankings', 'Rankings', 'podium', '#/rankings']]
    : [['dash', 'Dashboard', 'dash', 'dashboard.html'], ['tournaments', 'Tournaments', 'cup', 'tournament.html'], ['events', 'Events', 'events', '#/coach/events'], ['results', 'Results', 'board', '#/results', 9], ['players', 'Players', 'users', 'players.html']];

  function keep(h) { if (h.charAt(0) === '#') return '#'; var extra = []; ['mode', 'club'].forEach(function (k) { if (q.get(k)) extra.push(k + '=' + q.get(k)); }); return h + (extra.length ? (h.indexOf('?') >= 0 ? '&' : '?') + extra.join('&') : ''); }
  function link(it) {
    return '<a class="nav-link" href="' + keep(it[3]) + '" title="' + it[1] + '"' + (it[0] === page ? ' aria-current="page"' : '') + (it[3].charAt(0) === '#' ? ' data-route="' + it[3] + '"' : '') + '>' + ico(it[2]) + '<span class="lbl">' + it[1] + '</span>' + (it[4] ? '<span class="count' + (it[5] === 'hot' ? ' hot' : '') + '">' + it[4] + '</span>' : '') + '</a>';
  }
  function nav() {
    return groups.map(function (g) { return '<div class="nav-group">' + (g.label ? '<div class="nav-label">' + g.label + '</div>' : '') + g.items.map(link).join('') + '</div>'; }).join('');
  }
  var me = role === 'player' ? { n: 'Maya Haddad', i: 'MH', r: 'Player', c: '#7C3AED' } : { n: 'Omar Karim', i: 'OK', r: 'Organizer', c: '#0F766E' };
  var foot = '<div class="side-foot"><button class="nav-link collapse-btn" type="button" data-collapse title="Collapse sidebar" style="border:0;background:none;width:100%;cursor:pointer;font:inherit">' + ico('collapse') + '<span class="lbl">Collapse</span></button><a class="nav-link" href="#" data-route="#/settings"' + (page === 'settings' ? ' aria-current="page"' : '') + ' title="Settings">' + ico('gear') + '<span class="lbl">Settings</span></a>' +
    '<a class="side-user" href="#" data-route="#/profile" title="Profile"><span class="avatar" style="--c:' + me.c + '">' + me.i + '</span><span class="grow"><b>' + me.n + '</b><small>' + me.r + '</small></span></a></div>';

  var crumbs = JSON.parse(body.dataset.crumbs || '[]');
  var crumbHtml = '<nav class="crumbs" aria-label="Breadcrumb">' + crumbs.map(function (c, i) { return (i ? ico('chev') : '') + (i < crumbs.length - 1 ? '<a href="#">' + c + '</a>' : '<span aria-current="page" style="color:var(--ink);font-weight:500">' + c + '</span>'); }).join('') + '</nav>';
  var bellDot = role === 'player' ? 3 : 11;

  var shell = document.createElement('div');
  shell.className = 'app' + (q.get('rail') ? ' collapsed' : ' expanded-if-wide');
  shell.innerHTML =
    '<aside class="side" aria-label="Main navigation"><div class="side-brand">' + window.MARK + '<span class="bt"><b>Northside Padel</b><small>Club workspace</small></span></div>' +
      '<nav class="side-nav">' + nav() + '</nav>' + foot + '</aside>' +
    '<div class="main">' +
      '<header class="top">' + crumbHtml + '<div class="top-actions">' +
        '<span class="sync">Synced 10:42</span>' +
        '<a class="btn btn-ghost btn-icon" href="#" title="Instagram">' + ico('insta') + '</a>' +
        '<a class="btn btn-ghost btn-icon dotted" href="#" title="' + bellDot + ' unread alerts">' + ico('bell') + '</a>' +
        '<button class="me-btn" type="button" aria-haspopup="menu"><span class="avatar" style="--c:' + me.c + '">' + me.i + '</span>' + ico('chev', 'sm') + '</button>' +
      '</div></header>' +
      '<header class="appbar">' + window.MARK + '<span class="ttl">' + (body.dataset.title || '') + '</span>' +
        '<a class="btn btn-ghost btn-icon dotted" href="#" title="Alerts">' + ico('bell') + '</a>' +
        '<a class="btn btn-ghost btn-icon" href="#" title="Profile"><span class="avatar" style="--c:' + me.c + ';--sz:28px">' + me.i + '</span></a></header>' +
      '<main class="content" id="content"></main>' +
    '</div>' +
    '<nav class="bottombar" aria-label="Main sections">' + BAR.map(function (it) { return '<a class="bb-link" href="' + keep(it[3]) + '"' + (it[0] === page ? ' aria-current="page"' : '') + '>' + ico(it[2]) + '<span>' + it[1] + '</span>' + (it[4] ? '<i class="count">' + it[4] + '</i>' : '') + '</a>'; }).join('') +
      '<button class="bb-link" type="button" data-sheet>' + ico(role === 'player' ? 'user' : 'more') + '<span>' + (role === 'player' ? 'Me' : 'More') + '</span><i class="count">' + bellDot + '</i></button></nav>' +
    '<div class="sheet-back" data-sheet></div><div class="sheet" role="dialog" aria-label="All sections"><div class="grab"></div><nav class="side-nav">' + nav() + '</nav>' + foot + '</div>';

  var content = document.getElementById('page');
  body.insertBefore(shell, body.firstChild);
  shell.querySelector('#content').appendChild(content);
  if (window.innerWidth >= 1200 && !q.get('rail')) shell.classList.add('expanded');

  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-collapse]')) { shell.classList.toggle('collapsed'); shell.classList.toggle('expanded'); }
    if (e.target.closest('[data-sheet]')) { shell.querySelector('.sheet').classList.toggle('show'); shell.querySelector('.sheet-back').classList.toggle('show'); }
    var r = e.target.closest('[data-route]'); if (r) { e.preventDefault(); }
  });
})();
