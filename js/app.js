/* Router, page shell and event wiring. */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc;
  var app = document.getElementById('app');

  var PUBLIC = { login: 1, register: 1, forgot: 1, install: 1 };

  function parseRoute() {
    var raw = (location.hash || '#/').slice(1);
    var q = raw.indexOf('?');
    var path = q >= 0 ? raw.slice(0, q) : raw;
    var query = {};
    if (q >= 0) raw.slice(q + 1).split('&').forEach(function (kv) {
      if (!kv) return; var p = kv.split('='); query[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' '));
    });
    var parts = path.split('/').filter(Boolean);
    UI.route = { path: path, parts: parts, query: query };
    return UI.route;
  }

  function viewName(parts) {
    if (!parts.length) return '';
    if (parts[0] === 'coach') return parts.length > 1 ? 'coach_' + parts[1] : 'coach';
    return parts[0];
  }

  /* The Connection page is for organizers and admins only. Before anyone has signed in it can be reached
     (by its address, never by a link) only until a Google Sheet has been connected. */
  function mayConnect(session) {
    if (session) return S.isOrganizer();
    return !S.remoteConfigured();
  }

  function syncBadge() {
    if (S.mode === 'demo') return '<div class="sync">Demo mode: saved in this browser</div>';
    if (S.offline) return '<div class="sync"><b>Offline</b> · showing the last saved data</div>';
    // 26db: visitors who are not signed in see no badge; players see only when the data was last updated; organizers still see the backend name
    if (!S.session) return '';
    var t = S.lastSync ? S.lastSync.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    if (!S.isOrganizer()) return t ? '<div class="sync">Updated ' + t + '</div>' : '';
    return '<div class="sync"><b>' + (S.mode === 'supabase' ? 'Supabase' : 'Google Sheet') + '</b>' + (t ? ' synced ' + t : '') + '</div>';
  }

  /** Which tournaments' live boards does this screen show? The store polls those. */
  function watchList(name, parts, session) {
    if (!session) return [];
    var s = S.state, ids = [];
    if (name === 't') ids = [parts[1]];
    else if (name === 'coach_t') ids = [parts[2]];
    else if (name === 'home' || name === 'games') ids = E.activeEnrolledTournaments(s, session.userId).filter(function (t) { return t.stage !== 'REGISTRATION' && t.stage !== 'FINISHED'; }).map(function (t) { return t.id; });
    else if (name === 'live') ids = s.tournaments.filter(function (t) { return t.stage !== 'REGISTRATION' && t.stage !== 'FINISHED' && !E.isClosed(t) && E.tournamentVisible(s, t, session.userId, S.role()); }).map(function (t) { return t.id; });
    else if (name === 'results' || name === 'rankings') ids = s.tournaments.filter(function (t) { return t.stage !== 'REGISTRATION' && t.stage !== 'FINISHED' && !E.isClosed(t) && E.tournamentVisible(s, t, session.userId, S.role()); }).map(function (t) { return t.id; });
    else if (name === 'coach') ids = s.tournaments.filter(function (t) { return t.isActive && t.stage !== 'REGISTRATION' && t.stage !== 'FINISHED'; }).map(function (t) { return t.id; });
    return ids.filter(Boolean);
  }

  UI.render = function (force) {
    var ae = document.activeElement;
    if (!force && ae && app.contains(ae) && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)) return; // never clobber typing
    var scroll = window.scrollY;
    var r = parseRoute(), name = viewName(r.parts);
    var session = S.session;
    var org = !!session && S.isOrganizer();
    if (UI.syncTheme) UI.syncTheme();
    var home = org ? '#/coach' : '#/home';

    // guards and defaults
    if (!name) { UI.go(session ? home : '#/login'); return; }
    if (!session && !PUBLIC[name] && !(name === 'connect' && mayConnect(null))) {
      // a shared match link: a person who is not signed in is sent to Create Account (the page has a Sign in link); after registering and signing in they land on the match
      if (name === 'match' && r.parts[1] && r.parts[1] !== 'new') { try { sessionStorage.setItem('padel_return', '#/match/' + r.parts[1]); } catch (e) { /* ignore */ } location.hash = '#/register'; return; }
      location.hash = '#/login'; return;
    }
    if (session && !S.me() && S.status === 'ready') { S.logout(); return; }
    if (session && name === 'connect' && !mayConnect(session)) { location.hash = home; return; }
    // organizers are players too: they may enroll, follow their own matches and see their profile
    if (session && org && !(name === 'connect' || name.indexOf('coach') === 0 || ['t', 'gallery', 'enroll', 'home', 'tournaments', 'live', 'results', 'rankings', 'profile', 'alerts', 'requests', 'history', 'league', 'themes', 'install', 'players', 'games', 'match', 'matches', 'settings', 'myevents', 'market', 'privacy'].indexOf(name) >= 0)) { location.hash = '#/coach'; return; }
    if (session && !org && (name.indexOf('coach') === 0 || name === 'results')) { location.hash = '#/home'; return; }
    if (session && (name === 'login' || name === 'register' || name === 'forgot')) { location.hash = home; return; }
    // v26g: access control. Players never open Create Match / Show Matches; non-JVT players only reach their limited pages.
    if (session && name.indexOf('coach') !== 0 && name !== 'connect' && !PUBLIC[name] && S.me() && !E.routeAllowed(E.accessFor(S.state, session.userId), name, r.parts)) { UI.toast('That page is not available for your account.', true); location.hash = home; return; }

    if (name !== 'alerts') UI.resetAlertsSeen();
    if (name !== 'coach_alerts') UI.resetCoachAlertsSeen();
    S.watch(watchList(name, r.parts, session));

    var view = UI.views[name];
    var html;
    var bare = PUBLIC[name] && !session || (name === 'connect' && !session);
    if (!view) html = '<div class="page">' + UI.empty('Page not found', 'That page does not exist.', '<a class="btn" href="#/">Go home</a>') + '</div>';
    else if (session && S.isRemote() && S.status === 'loading') html = shell('<div class="loading">Loading ' + (S.mode === 'supabase' ? 'from Supabase' : 'from your Google Sheet') + '…</div>', org);
    else if (session && S.status === 'error' && !S.lastSync) html = shell(UI.empty('Could not load the data', S.lastError || 'Please try again.', '<button class="btn" data-act="retry">Try again</button>'), org);
    else {
      try { html = bare ? '<div class="page">' + view() + '</div>' : shell(view(), org); }
      catch (e) { console.error(e); html = shell(UI.empty('Something went wrong', 'This page could not be shown. Try going back and opening it again.'), org); }
    }
    app.innerHTML = html + syncBadge();
    document.title = E.BRAND + ' · Tournaments';
    if (force !== 'top') window.scrollTo(0, scroll);
    var h1 = app.querySelector('h1');
    if (h1 && UI._lastPath !== r.path) { h1.setAttribute('tabindex', '-1'); window.scrollTo(0, 0); }
    UI._lastPath = r.path;
    if (UI.syncGate) UI.syncGate();
  };

  function shell(inner, org) {
    var session = S.session;
    if (!session) return '<div class="page">' + inner + '</div>';
    // v26ax design D: section tabs in the top bar on wide screens, a floating bottom bar on phones
    return UI.sideNav(org) + '<header class="topbar"><div class="topbar-in"><a class="wordmark" href="#/">' + UI.padelMark() + '<span>' + UI.esc(E.BRAND.toUpperCase()) + '</span></a>' + UI.tabNav(org) + UI.menuButton(org) + '</div></header><main class="page">' + inner + '</main>' + UI.tabBar(org) + UI.menuPanel(org);
  }

  // ---- events (delegated, so re-rendering never loses a handler) ----
  function formData(form, ev) {
    var d = {};
    new FormData(form).forEach(function (v, k) { d[k] = typeof v === 'string' ? v : ''; });
    d._submitter = ev && ev.submitter ? ev.submitter.value : '';
    return d;
  }
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el) return;
    var fn = UI.acts[el.dataset.act];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });
  document.addEventListener('submit', function (ev) {
    var form = ev.target.closest('[data-form]');
    if (!form) return;
    ev.preventDefault();
    var fn = UI.forms[form.dataset.form];
    if (!fn) return;
    var btns = form.querySelectorAll('button[type=submit]');
    btns.forEach(function (b) { b.disabled = true; });
    var out;
    try { out = fn(form, formData(form, ev)); } catch (e) { console.error(e); UI.toast('Something went wrong. Please try again.', true); }
    Promise.resolve(out).then(function () { btns.forEach(function (b) { if (document.body.contains(b)) b.disabled = false; }); },
      function () { btns.forEach(function (b) { b.disabled = false; }); });
  });
  document.addEventListener('change', function (ev) {
    var el = ev.target.closest('[data-change]');
    if (el && UI.changes[el.dataset.change]) UI.changes[el.dataset.change](el, ev);
  });
  UI.inputs['filter-players'] = function () { UI.applyPlayerFilters(); };
  document.addEventListener('input', function (ev) {
    var el = ev.target.closest('[data-input]');
    if (el && UI.inputs[el.dataset.input]) UI.inputs[el.dataset.input](el, ev);
  });
  /* v26x: blocking pop-ups that sit outside the page (so a refresh in the background never wipes what is typed).
   * 1) a signed-in account without an email address must give one before doing anything else;
   * 2) partner requests waiting for an answer (can be postponed, they stay on the dashboard). */
  var gateDismissed = {};
  UI.syncGate = function () {
    var host = document.getElementById('gate'), me = S.session && S.status !== 'loading' ? S.me() : null, key = '', html = '';
    if (me && E.needsEmail(me)) {
      key = 'email:' + me.id;
      html = '<div class="modal-back" role="presentation"><form class="modal stack" role="dialog" aria-modal="true" aria-labelledby="gate-h" data-form="gateEmail" novalidate>' +
        '<h2 id="gate-h">Add your email</h2><p class="muted">We need an email address on your profile. It is used to send you a new password if you ever forget it. Any email works: Gmail, Hotmail, Outlook, Yahoo and others.</p>' +
        '<label class="field"><span>Email</span><input class="input" id="gate-email" name="email" type="email" inputmode="email" autocomplete="email" required placeholder="name@gmail.com"></label>' +
        '<p class="banner bad" id="gate-err" role="alert" hidden></p><button class="btn block" type="submit">Save and continue</button>' +
        '<button class="btn ghost block" type="button" data-act="logout">Log out</button></form></div>';
    } else if (me && !S.isOrganizer() && UI.partnerRequestCards) {
      var reqs = E.incomingPartnerRequests(S.state, me.id).filter(function (r) { return !gateDismissed[r.tid + '>' + r.from]; });
      if (reqs.length) {
        key = 'req:' + reqs.map(function (r) { return r.tid + '>' + r.from; }).join(',');
        html = '<div class="modal-back" role="presentation"><div class="modal stack" role="dialog" aria-modal="true" aria-labelledby="gate-h"><h2 id="gate-h">Partner request</h2>' +
          reqs.map(function (r) {
            return '<div class="req-row"><p><b>' + UI.esc(r.name) + '</b> chose you as a partner in <b>' + UI.esc(r.tournament) + '</b>. ' + (r.enrolled ? 'The team becomes official only if you approve.' : 'You are not enrolled yet: if you approve, you are enrolled and the team is confirmed.') + '</p><div class="row wrap">' +
              '<button class="btn small" data-act="partner-respond" data-tid="' + UI.esc(r.tid) + '" data-from="' + UI.esc(r.from) + '" data-decision="APPROVE">' + (r.enrolled ? 'Approve' : 'Approve &amp; join') + '</button>' +
              '<button class="btn ghost small" data-act="partner-respond" data-tid="' + UI.esc(r.tid) + '" data-from="' + UI.esc(r.from) + '" data-decision="REJECT">Reject</button></div></div>';
          }).join('') + '<button class="btn ghost block" type="button" data-act="gate-later">Decide later</button></div></div>';
        UI._gateReqs = reqs;
      }
    }
    if (!key) { if (host) host.remove(); document.body.classList.remove('modal-open'); return; }
    if (host && host.dataset.key === key) return;                     // unchanged: leave it alone, do not lose typed text
    if (!host) { host = document.createElement('div'); host.id = 'gate'; document.body.appendChild(host); }
    host.dataset.key = key; host.innerHTML = html; document.body.classList.add('modal-open');
    var f = document.getElementById('gate-email'); if (f) f.focus();
  };
  UI.forms.gateEmail = function (form, d) {
    var err = E.validateEmail(d.email), box = document.getElementById('gate-err');
    if (err) { if (box) { box.textContent = err; box.hidden = false; } return; }
    return S.setEmail(d.email).then(function (r) {
      if (!r.ok) { if (box) { box.textContent = r.error; box.hidden = false; } return; }
      UI.toast('Email saved. Thank you.'); UI.syncGate();
    });
  };
  UI.acts['gate-later'] = function () { (UI._gateReqs || []).forEach(function (r) { gateDismissed[r.tid + '>' + r.from] = true; }); UI.syncGate(); };
  UI.acts.retry = function () { S.refresh().then(function () { UI.render(true); }); };

  window.addEventListener('hashchange', function () { UI.render('top'); });
  S.subscribe(function () { UI.render(false); });

  S.init().then(function () { UI.render(true); });
})();
