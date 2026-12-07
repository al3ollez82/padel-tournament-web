/*
 * v26bg: Social Media Manager (Instagram @JVT.PAdel.Lovers), phase 2: navigation and access control.
 *   #/coach/social             Dashboard
 *   #/coach/social/<page>      campaigns, media, post, reel, stories, approvals, history, settings
 * Admins and organizers only. The page checks the role here, the router already sends players away from every #/coach
 * address, and the "smm" edge function checks the role again on every call (HTTP 403 for anyone else).
 * Needs the Supabase server: in demo and Google Sheet mode the section is not offered.
 * The pages other than Settings are placeholders until their phase is built.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, C = UI.changes;

  /** The nine pages in menu order: [route part, label, phase that builds it, one-line purpose]. */
  var PAGES = [
    ['dashboard', 'Dashboard', 3, 'Items waiting for approval, recent posts, the Instagram connection and today\'s publishing quota.'],
    ['campaigns', 'Campaigns', 3, 'A folder of work for one tournament, league, league day, training session or community event.'],
    ['media', 'Media Library', 4, 'Upload photos and videos, and pick existing tournament and league pictures.'],
    ['post', 'Post Studio', 5, 'Single-photo and carousel posts: pick photos, captions and hashtags, preview, edit and regenerate.'],
    ['reel', 'Reel Studio', 5, 'Automatic 1080x1920 Reels with storyboard, titles, music and JVT branding, previewed before approval.'],
    ['stories', 'Stories & Highlights', 6, 'Announcements, results, winners, league updates, training stories, recaps and highlight covers.'],
    ['approvals', 'Approval Centre', 7, 'Preview, approve, reject or request changes. Nothing is published without approval.'],
    ['history', 'Publishing History', 7, 'Every publish attempt, its result and a link to the live Instagram post.'],
    ['settings', 'Settings', 2, 'Instagram connection, brand identity and which organizers may use the module.']
  ];
  var BASE = '#/coach/social';
  var sm = { me: null, meFor: '', meLoading: false, meError: '', denied: false, access: null, accessLoading: false, accessError: '', brand: null };

  function allowedRole() { var r = S.role && S.role(); return r === 'admin' || r === 'organizer'; }
  function isAdmin() { return S.role && S.role() === 'admin'; }
  function available() { return S.mode === 'supabase'; }
  function pageOf(parts) { var p = (parts && parts[2]) || 'dashboard'; return PAGES.some(function (x) { return x[0] === p; }) ? p : ''; }
  function href(id) { return id === 'dashboard' ? BASE : BASE + '/' + id; }

  /** Asks the server once per signed-in user what this person may do. A 403 (an organizer switched off by an admin) hides the section. */
  function loadMe() {
    var uid = S.session && S.session.userId;
    if (!uid || !available() || !allowedRole()) return;
    if (sm.meFor === uid && (sm.me || sm.meLoading || sm.denied || sm.meError)) return;
    sm.meFor = uid; sm.me = null; sm.denied = false; sm.meError = ''; sm.meLoading = true;
    S.smm('smm/me').then(function (r) {
      if (sm.meFor !== uid) return;
      sm.meLoading = false;
      if (r && r.ok) sm.me = r; else if (r && r.forbidden) sm.denied = true; else sm.meError = (r && r.error) || 'Could not reach the Social Media Manager.';
      UI.render(true);
    });
  }
  UI.socialReset = function () { sm.me = null; sm.meFor = ''; sm.denied = false; sm.meError = ''; sm.access = null; sm.brand = null; };

  /** Side-panel entries for the Social Media Manager section: admins and organizers on the Supabase server only. */
  UI.socialMenuItems = function (org) {
    if (!org || !allowedRole() || !available()) return [];
    loadMe();
    if (sm.denied) return [];
    var cur = UI.route ? UI.route.parts : [], here = cur[0] === 'coach' && cur[1] === 'social' ? pageOf(cur) : '';
    return PAGES.map(function (p) { return [href(p[0]), p[1], p[0] === 'dashboard' ? 'insta' : 'dot', here === p[0]]; });
  };

  function denied(msg) {
    return '<div class="stack smm"><h1>Access denied</h1>' + UI.empty('You do not have access to the Social Media Manager', msg || 'Only admins and organizers can use the Social Media Manager.', '<a class="btn" href="' + (S.isOrganizer && S.isOrganizer() ? '#/coach' : '#/home') + '">Go to the dashboard</a>') + '</div>';
  }
  function subNav(page) {
    return '<nav class="seg smm-nav" aria-label="Social Media Manager">' + PAGES.map(function (p) {
      return '<a href="' + esc(href(p[0])) + '"' + (p[0] === page ? ' aria-current="page" aria-selected="true"' : ' aria-selected="false"') + '>' + esc(p[1]) + '</a>';
    }).join('') + '</nav>';
  }
  function head(title, sub) {
    return '<div><p class="smm-kicker">Social Media Manager · @JVT.PAdel.Lovers</p><h1>' + esc(title) + '</h1>' + (sub ? '<p class="muted">' + esc(sub) + '</p>' : '') + '</div>';
  }
  function placeholder(p) {
    return '<div class="card smm-card"><h2>' + esc(p[1]) + '</h2><p>' + esc(p[3]) + '</p><p class="muted small">Coming in phase ' + esc(p[2]) + ' of the Social Media Manager.</p></div>';
  }

  /* ---------------------------------------------------------------- Settings: organizer access (admin), brand (everyone with access) */
  function loadAccess(force) {
    if (!isAdmin() || (!force && (sm.access || sm.accessLoading))) return;
    sm.accessLoading = true;
    S.smm('settings/access').then(function (r) {
      sm.accessLoading = false;
      if (r && r.ok) { sm.access = r.items; sm.accessError = ''; } else { sm.access = null; sm.accessError = (r && r.error) || 'Could not load.'; }
      if (UI.route && UI.route.parts[1] === 'social') UI.render(true);
    });
  }
  function loadBrand() {
    if (sm.brand) return;
    sm.brand = { loading: true };
    S.smm('settings/get').then(function (r) { sm.brand = r && r.ok ? (r.brand || {}) : { error: (r && r.error) || 'Could not load.' }; if (UI.route && UI.route.parts[1] === 'social') UI.render(true); });
  }
  function brandCard() {
    loadBrand();
    var b = sm.brand || {}, c = b.colors || {};
    if (b.loading) return '<div class="card smm-card"><h2>Brand</h2><div class="loading" role="status">Loading…</div></div>';
    if (b.error) return '<div class="card smm-card"><h2>Brand</h2>' + UI.banner(b.error, 'bad') + '</div>';
    var sw = ['black', 'red', 'yellow', 'white'].map(function (k) {
      var v = /^#[0-9A-Fa-f]{6}$/.test(c[k] || '') ? c[k] : '';
      return v ? '<span class="smm-swatch"><i style="background:' + v + '"></i>' + esc(k) + ' ' + esc(v) + '</span>' : '';
    }).join('');
    return '<div class="card smm-card"><h2>Brand</h2><p>Instagram account: <b>' + esc(b.account || '@JVT.PAdel.Lovers') + '</b></p><div class="row wrap">' + sw + '</div>' +
      (isAdmin() ? '<p class="muted small">Brand editing, the logo and the music library arrive in later phases.</p>' : '') + '</div>';
  }
  function accessCard() {
    if (!isAdmin()) return '';
    loadAccess();
    var body;
    if (sm.accessError) body = UI.banner(sm.accessError, 'bad');
    else if (!sm.access) body = '<div class="loading" role="status">Loading…</div>';
    else if (!sm.access.length) body = UI.banner('No organizers yet.');
    else body = sm.access.map(function (a) {
      var label = a.role === 'admin' ? 'Admin: always has access' : (a.enabled ? 'Has access' : 'Switched off');
      var ctl = a.role === 'admin' ? '' : '<span class="switch"><input type="checkbox" data-change="smm-access" data-id="' + esc(a.playerId) + '"' + (a.enabled ? ' checked' : '') + ' aria-label="' + esc('Social Media Manager access for ' + a.name) + '"><i></i></span>';
      return '<label class="pick" style="cursor:default">' + ctl + '<span class="grow"><b>' + esc(a.name || a.playerId) + '</b><br><span class="muted small">' + esc(label) + '</span></span></label>';
    }).join('');
    return '<div class="card smm-card"><h2>Organizer access</h2><p class="muted small">Organizers can create, approve and publish content. Switch an organizer off to remove their access. Admins always have access.</p>' + body + '</div>';
  }
  function instagramCard() {
    return '<div class="card smm-card"><h2>Instagram connection</h2><p>Not connected yet. ' + (isAdmin() ? 'Connecting @JVT.PAdel.Lovers through Meta\'s official Instagram API arrives in phase 8.' : 'An admin connects the account.') + '</p></div>';
  }
  C['smm-access'] = function (el) {
    var on = el.checked, id = el.dataset.id;
    el.disabled = true;
    S.smm('settings/access/set', { playerId: id, enabled: on }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { el.checked = !on; UI.toast((r && r.error) || 'Could not save.', true); return; }
      UI.toast(on ? 'Access switched on.' : 'Access switched off.');
      loadAccess(true);
    });
  };
  A['smm-retry'] = function () { UI.socialReset(); UI.render(true); };

  /* ---------------------------------------------------------------- the module's single view */
  V.coach_social = function () {
    if (!allowedRole()) return denied();
    var page = pageOf(UI.route && UI.route.parts);
    if (!available()) return '<div class="stack smm">' + head('Social Media Manager') + UI.banner('The Social Media Manager needs the Supabase server. It is not available in demo or Google Sheet mode.') + '</div>';
    loadMe();
    if (sm.denied) return denied('An admin has switched off your access to the Social Media Manager.');
    if (sm.meError) return '<div class="stack smm">' + head('Social Media Manager') + UI.banner(sm.meError, 'bad') + '<div><button class="btn" data-act="smm-retry">Try again</button></div></div>';
    if (!sm.me) return '<div class="stack smm">' + head('Social Media Manager') + '<div class="loading" role="status">Loading…</div></div>';
    if (!page) return '<div class="stack smm">' + head('Social Media Manager') + subNav('') + UI.empty('Page not found', 'That Social Media Manager page does not exist.', '<a class="btn" href="' + BASE + '">Dashboard</a>') + '</div>';
    var p = PAGES.filter(function (x) { return x[0] === page; })[0];
    var body = page === 'settings' ? instagramCard() + brandCard() + accessCard() : placeholder(p);
    return '<div class="stack smm">' + head(p[1], page === 'dashboard' ? 'Create Instagram posts, Reels and stories from JVT tournaments, leagues and events. Every item needs approval before it is published.' : '') + subNav(page) + body + '</div>';
  };
})();
