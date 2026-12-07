/*
 * v26bg: Social Media Manager (Instagram @JVT.PAdel.Lovers), phase 2: navigation and access control.
 *   #/coach/social             Dashboard
 *   #/coach/social/<page>      campaigns, media, post, reel, stories, approvals, history, settings
 * Admins and organizers only. The page checks the role here, the router already sends players away from every #/coach
 * address, and the "smm" edge function checks the role again on every call (HTTP 403 for anyone else).
 * Needs the Supabase server: in demo and Google Sheet mode the section is not offered.
 * v26bh (phase 3): Dashboard and Campaigns (#/coach/social/campaigns, /campaigns/new, /campaigns/<id>).
 * v26bi (phase 4): Media Library (#/coach/social/media) with direct uploads into the private bucket, and on every campaign page
 * its media plus the AI assistant (facts, questions for the organizer, Event Analyst, Photo Curator, Content Creator + Quality Controller).
 * The pages not built yet say which phase builds them.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, C = UI.changes, F = UI.forms;

  /** The nine pages in menu order: [route part, label, phase that builds it, one-line purpose]. */
  var PAGES = [
    ['dashboard', 'Dashboard', 3, 'Items waiting for approval, recent posts, the Instagram connection and today\'s publishing quota.'],
    ['campaigns', 'Campaigns', 3, 'A folder of work for one tournament, league, league day, training session or community event.'],
    ['media', 'Media Library', 4, 'Upload photos and videos, and pick existing tournament and league pictures.'],      // v26bi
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
  UI.socialReset = function () { sm.me = null; sm.meFor = ''; sm.denied = false; sm.meError = ''; sm.access = null; sm.brand = null; sm.data = {}; sm.draft = null; sm.up = null; sm.editAsset = ''; sm.ai = {}; };

  /* ---------------------------------------------------------------- v26bh: cached server reads, one per key */
  sm.data = {};
  function rerender() { if (UI.route && UI.route.parts[1] === 'social') UI.render(true); }
  function fetchOnce(key, action, args) {
    var d = sm.data[key];
    if (d) return d;
    d = sm.data[key] = { loading: true };
    S.smm(action, args).then(function (r) {
      if (sm.data[key] !== d) return;
      d.loading = false;
      if (r && r.ok) d.r = r; else d.error = (r && r.error) || 'Could not load.';
      rerender();
    });
    return d;
  }
  function forget(prefix) { Object.keys(sm.data).forEach(function (k) { if (k.indexOf(prefix) === 0) delete sm.data[k]; }); }
  function stateBox(d) { return d.loading ? '<div class="loading" role="status">Loading…</div>' : d.error ? UI.banner(d.error, 'bad') : ''; }
  var KIND_LABEL = { TOURNAMENT: 'Tournament', LEAGUE: 'League', LEAGUE_DAY: 'League day', TRAINING: 'Training', COMMUNITY: 'Community event' };
  function day(iso) { return iso ? (E.longDay ? E.longDay(iso) : iso) : 'No date'; }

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

  /* ---------------------------------------------------------------- v26bh: Dashboard */
  function campaignRow(c) {
    var ev = c.event ? (c.event.kind === 'tournament' ? 'Tournament: ' : 'League: ') + c.event.name : '';
    return '<a class="pick" href="' + esc(BASE + '/campaigns/' + encodeURIComponent(c.id)) + '"><span class="grow"><b>' + esc(c.title) + '</b><br><span class="muted small">' +
      esc(KIND_LABEL[c.kind] || c.kind) + ' · ' + esc(day(c.eventDate)) + (ev && ev.indexOf(c.title) < 0 ? ' · ' + esc(ev) : '') + (c.status === 'ARCHIVED' ? ' · Archived' : '') + '</span>' +
      (c.linkLost ? '<br><span class="small" style="color:#D92532">The linked event was deleted.</span>' : '') + '</span></a>';
  }
  function dashboardPage() {
    var d = fetchOnce('dash', 'dashboard');
    if (d.loading || d.error) return stateBox(d);
    var r = d.r || {}, c = r.campaigns || { active: 0, archived: 0, byKind: {} }, by = c.byKind || {};
    var m = r.media || {};
    var tiles = [['Active campaigns', c.active || 0], ['Photos and videos', (m.photos || 0) + (m.videos || 0)], ['Waiting for approval', (r.approvals || {}).waiting || 0], ['Instagram', (r.instagram || {}).connected ? 'Connected' : 'Not connected'], ['AI assistant', (r.ai || {}).on ? 'On' : 'Off']];
    return '<div class="row wrap">' + tiles.map(function (t) { return '<div class="card smm-card" style="flex:1;min-width:160px"><p class="muted small" style="margin:0">' + esc(t[0]) + '</p><p style="font-size:1.6rem;font-weight:700;margin:4px 0 0">' + esc(t[1]) + '</p></div>'; }).join('') + '</div>' +
      '<div class="card smm-card"><div class="row wrap" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Recent campaigns</h2><a class="btn small" href="' + BASE + '/campaigns/new">New campaign</a></div>' +
      ((r.recent || []).length ? '<div class="stack" style="margin-top:8px">' + r.recent.map(campaignRow).join('') + '</div>' : UI.banner('No campaigns yet. Start one for a tournament, a league or an event.')) +
      '<p class="muted small">' + Object.keys(KIND_LABEL).map(function (k) { return esc(KIND_LABEL[k]) + ': ' + esc(by[k] || 0); }).join(' · ') + (c.archived ? ' · Archived: ' + esc(c.archived) : '') + '</p></div>';
  }

  /* ---------------------------------------------------------------- v26bh: Campaigns */
  function listQuery() { var q = (UI.route && UI.route.query) || {}; return { status: q.status || 'ACTIVE', kind: q.kind || '', q: q.q || '' }; }
  function campaignsPage(sub) {
    if (sub === 'new') return campaignForm(null);
    if (sub) return campaignDetail(decodeURIComponent(sub));
    var f = listQuery(), key = 'list:' + f.status + ':' + f.kind + ':' + f.q;
    var d = fetchOnce(key, 'campaigns/list', f);
    var filters = '<form class="row wrap" data-form="smmFilter" style="align-items:flex-end;gap:8px">' +
      '<label class="field" style="flex:2;min-width:160px"><span>Search</span><input class="input" name="q" value="' + esc(f.q) + '" placeholder="Title"></label>' +
      '<label class="field" style="flex:1;min-width:140px"><span>Kind</span><select class="input" name="kind">' + UI.options([['', 'All kinds']].concat(Object.keys(KIND_LABEL).map(function (k) { return [k, KIND_LABEL[k]]; })), f.kind) + '</select></label>' +
      '<label class="field" style="flex:1;min-width:120px"><span>Show</span><select class="input" name="status">' + UI.options([['ACTIVE', 'Active'], ['ARCHIVED', 'Archived'], ['ALL', 'All']], f.status) + '</select></label>' +
      '<button class="btn ghost" type="submit">Filter</button></form>';
    var list = d.loading || d.error ? stateBox(d) : ((d.r.items || []).length ? '<div class="stack">' + d.r.items.map(campaignRow).join('') + '</div>' : UI.banner('No campaigns match.'));
    return '<div class="row wrap" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Campaigns</h2><a class="btn" href="' + BASE + '/campaigns/new">New campaign</a></div>' + filters + list;
  }
  F.smmFilter = function (form, d) {
    var q = ['status=' + encodeURIComponent(d.status || 'ACTIVE')]; if (d.kind) q.push('kind=' + encodeURIComponent(d.kind)); if (d.q) q.push('q=' + encodeURIComponent(d.q));
    UI.go(BASE + '/campaigns?' + q.join('&'));
  };

  /** The campaign form. c = null for a new one. The draft keeps choices while the kind or league changes the fields shown. */
  function campaignForm(c) {
    var dr = sm.draft && sm.draft.id === (c ? c.id : '') ? sm.draft : (sm.draft = c ? { id: c.id, kind: c.kind, tournamentId: c.tournamentId, leagueId: c.leagueId, eventDate: c.eventDate, title: c.title, notes: c.notes } : { id: '', kind: 'TOURNAMENT', tournamentId: '', leagueId: '', eventDate: '', title: '', notes: '' });
    var ev = fetchOnce('events', 'events/search', {});
    var linked = dr.kind === 'TOURNAMENT' || dr.kind === 'LEAGUE' || dr.kind === 'LEAGUE_DAY';
    var fields = '';
    if (linked && (ev.loading || ev.error)) fields = stateBox(ev);
    else if (dr.kind === 'TOURNAMENT') {
      fields = '<label class="field"><span>Tournament</span><select class="input" name="tournamentId" data-change="smm-draft" data-k="tournamentId" required>' +
        UI.options([['', 'Choose a tournament']].concat(((ev.r || {}).tournaments || []).map(function (t) { return [t.id, t.name + (t.date ? ' (' + t.date + ')' : '')]; })), dr.tournamentId) + '</select></label>';
    } else if (dr.kind === 'LEAGUE' || dr.kind === 'LEAGUE_DAY') {
      var leagues = (ev.r || {}).leagues || [], lg = leagues.filter(function (l) { return l.id === dr.leagueId; })[0];
      fields = '<label class="field"><span>League</span><select class="input" name="leagueId" data-change="smm-draft" data-k="leagueId" required>' +
        UI.options([['', 'Choose a league']].concat(leagues.map(function (l) { return [l.id, l.name + (l.season ? ' · ' + l.season : '')]; })), dr.leagueId) + '</select></label>';
      if (dr.kind === 'LEAGUE_DAY') fields += '<label class="field"><span>League day</span><select class="input" name="eventDate" data-change="smm-draft" data-k="eventDate" required>' +
        UI.options([['', lg ? 'Choose a day' : 'Choose the league first']].concat(((lg && lg.days) || []).map(function (x) { return [x.date, 'Week ' + x.weekNo + ': ' + day(x.date)]; })), dr.eventDate) + '</select></label>';
    }
    var dateField = dr.kind === 'LEAGUE_DAY' ? '' : '<label class="field"><span>Event date' + (linked ? ' (optional, taken from the event)' : '') + '</span><input class="input" type="date" name="eventDate" data-change="smm-draft" data-k="eventDate" value="' + esc(dr.eventDate) + '"' + (linked ? '' : ' required') + '></label>';
    return '<form class="card smm-card stack" data-form="smmCampaign">' +
      '<h2 style="margin:0">' + (c ? 'Edit campaign' : 'New campaign') + '</h2>' +
      '<label class="field"><span>What is it about?</span><select class="input" name="kind" data-change="smm-kind"' + (c ? ' disabled' : '') + '>' + UI.options(Object.keys(KIND_LABEL).map(function (k) { return [k, KIND_LABEL[k]]; }), dr.kind) + '</select></label>' +
      fields + dateField +
      '<label class="field"><span>Title' + (linked ? ' (optional, the event name is used)' : '') + '</span><input class="input" name="title" maxlength="120" data-change="smm-draft" data-k="title" value="' + esc(dr.title) + '"' + (linked ? '' : ' required') + '></label>' +
      '<label class="field"><span>Notes for the team (optional)</span><textarea class="input" name="notes" rows="3" maxlength="2000" data-change="smm-draft" data-k="notes">' + esc(dr.notes) + '</textarea></label>' +
      '<p class="muted small">Player names, results and rankings always come from the app\'s own records. Nothing is posted to Instagram from here.</p>' +
      '<div class="row wrap"><button class="btn" type="submit">' + (c ? 'Save changes' : 'Create campaign') + '</button><a class="btn ghost" href="' + esc(c ? BASE + '/campaigns/' + encodeURIComponent(c.id) : BASE + '/campaigns') + '">Cancel</a></div></form>';
  }
  C['smm-kind'] = function (el) { if (!sm.draft) return; sm.draft.kind = el.value; sm.draft.tournamentId = ''; sm.draft.leagueId = ''; sm.draft.eventDate = ''; UI.render(true); };
  C['smm-draft'] = function (el) {
    if (!sm.draft) return;
    sm.draft[el.dataset.k] = el.value;
    if (el.dataset.k === 'leagueId' && sm.draft.kind === 'LEAGUE_DAY') { sm.draft.eventDate = ''; UI.render(true); }
  };
  F.smmCampaign = function (form, d) {
    var dr = sm.draft || {}, editing = !!dr.id;
    var fields = { kind: dr.kind, title: d.title || '', notes: d.notes || '', eventDate: d.eventDate || dr.eventDate || '' };
    if (dr.kind === 'TOURNAMENT') fields.tournamentId = d.tournamentId || dr.tournamentId;
    if (dr.kind === 'LEAGUE' || dr.kind === 'LEAGUE_DAY') fields.leagueId = d.leagueId || dr.leagueId;
    var call = editing ? S.smm('campaigns/update', { id: dr.id, fields: fields }) : S.smm('campaigns/create', { fields: fields });
    return call.then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return; }
      sm.draft = null; forget('list:'); forget('dash'); forget('c:'); forget('facts:');
      UI.toast(editing ? 'Campaign saved.' : 'Campaign created.');
      UI.go(BASE + '/campaigns/' + encodeURIComponent(r.campaign.id));
    });
  };

  function campaignDetail(id) {
    var d = fetchOnce('c:' + id, 'campaigns/get', { id: id });
    if (d.loading || d.error) return '<p><a href="' + BASE + '/campaigns">‹ All campaigns</a></p>' + stateBox(d);
    var c = d.r.campaign;
    if ((UI.route.query || {}).edit === '1') return '<p><a href="' + esc(BASE + '/campaigns/' + encodeURIComponent(c.id)) + '">‹ Back to the campaign</a></p>' + campaignForm(c);
    var ev = c.event ? (c.event.kind === 'tournament' ? 'Tournament: ' + c.event.name + (c.event.category ? ' (' + c.event.category + ')' : '') : 'League: ' + c.event.name + (c.event.season ? ' · ' + c.event.season : '')) : '';
    var meta = [['Kind', KIND_LABEL[c.kind] || c.kind], ['Date', day(c.eventDate)], ['Linked event', ev || (c.linkLost ? 'The linked event was deleted.' : 'None: details come from this campaign')], ['Status', c.status === 'ARCHIVED' ? 'Archived' : 'Active'], ['Created by', c.createdBy || '-'], ['Last changed by', c.updatedBy || '-']];
    return '<p><a href="' + BASE + '/campaigns">‹ All campaigns</a></p>' +
      '<div class="card smm-card stack"><h2 style="margin:0">' + esc(c.title) + '</h2>' +
      meta.map(function (m) { return '<div class="row" style="gap:8px"><span class="muted" style="min-width:130px">' + esc(m[0]) + '</span><span>' + esc(m[1]) + '</span></div>'; }).join('') +
      (c.notes ? '<p style="white-space:pre-wrap">' + esc(c.notes) + '</p>' : '') +
      '<div class="row wrap"><a class="btn ghost" href="' + esc(BASE + '/campaigns/' + encodeURIComponent(c.id) + '?edit=1') + '">Edit</a>' +
      '<button class="btn ghost" data-act="smm-archive" data-id="' + esc(c.id) + '" data-v="' + (c.status === 'ARCHIVED' ? 'restore' : 'archive') + '">' + (c.status === 'ARCHIVED' ? 'Restore' : 'Archive') + '</button></div></div>' +
      campaignMedia(c) + aiPanel(c);
  }
  A['smm-archive'] = function (el) {
    var archived = el.dataset.v === 'archive', id = el.dataset.id;
    if (archived && typeof confirm === 'function' && !confirm('Archive this campaign? You can restore it later.')) return;
    el.disabled = true;
    S.smm('campaigns/archive', { id: id, archived: archived }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return; }
      forget('list:'); forget('dash'); forget('c:');
      UI.toast(archived ? 'Campaign archived.' : 'Campaign restored.'); UI.render(true);
    });
  };


  /* ---------------------------------------------------------------- v26bi: Media Library */
  var ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime';
  var USE_LABEL = { COVER: 'Best cover', CAROUSEL: 'Carousel', STORY: 'Story', SKIP: 'Skip' };
  sm.up = null; sm.editAsset = ''; sm.ai = {};
  function mb(n) { return n ? (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB' : ''; }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  /** Reads a picture or the first second of a video into a canvas: a JPEG thumbnail (480 px), its size, and a 64-bit dHash fingerprint. */
  function frameOf(file) {
    return new Promise(function (resolve) {
      var done = false, finish = function (src, w, h, dur) {
        if (done) return; done = true;
        if (!src) return resolve({});
        try {
          var k = Math.min(1, 480 / Math.max(w, h)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
          c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
          var g = document.createElement('canvas'); g.width = 9; g.height = 8;
          var gx = g.getContext('2d'); gx.drawImage(src, 0, 0, 9, 8);
          var px = gx.getImageData(0, 0, 9, 8).data, bits = '';
          for (var y = 0; y < 8; y++) for (var x = 0; x < 8; x++) {
            var i = (y * 9 + x) * 4, j = i + 4;
            bits += (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) > (px[j] * 0.3 + px[j + 1] * 0.59 + px[j + 2] * 0.11) ? '1' : '0';
          }
          var dh = ''; for (var b = 0; b < 64; b += 4) dh += parseInt(bits.slice(b, b + 4), 2).toString(16);
          c.toBlob(function (blob) { resolve({ thumb: blob, width: w, height: h, duration: dur || 0, dhash: dh }); }, 'image/jpeg', 0.8);
        } catch (e) { resolve({ width: w, height: h, duration: dur || 0 }); }
      };
      setTimeout(function () { finish(null); }, 15000);
      if (/^video\//.test(file.type)) {
        var v = document.createElement('video'), url = URL.createObjectURL(file);
        v.muted = true; v.preload = 'metadata'; v.playsInline = true;
        v.onloadedmetadata = function () { v.currentTime = Math.min(1, (v.duration || 0) / 2); };
        v.onseeked = function () { finish(v, v.videoWidth, v.videoHeight, v.duration); URL.revokeObjectURL(url); };
        v.onerror = function () { finish(null); URL.revokeObjectURL(url); };
        v.src = url;
      } else if (window.createImageBitmap) {
        createImageBitmap(file).then(function (bm) { finish(bm, bm.width, bm.height); }, function () { finish(null); });     // HEIC: only Safari can read it; the file is still kept
      } else finish(null);
    });
  }
  function put(url, body, type) { return fetch(url, { method: 'PUT', headers: { 'Content-Type': type, 'x-upsert': 'false' }, body: body }).then(function (r) { if (!r.ok) throw new Error('Upload failed (' + r.status + ').'); }); }
  /** Uploads files one by one: fingerprint and thumbnail in the browser, signed upload link from the server, file straight into the private bucket, then register. */
  function uploadFiles(list, campaignId) {
    var files = Array.prototype.slice.call(list || []);
    if (!files.length || (sm.up && sm.up.busy)) return;
    sm.up = { busy: true, total: files.length, done: 0, current: '', notes: [] };
    var note = function (t, bad) { sm.up.notes.push([t, !!bad]); };
    var next = function (i) {
      if (i >= files.length) { sm.up.busy = false; sm.up.current = ''; forget('media:'); forget('dash'); rerender(); return; }
      var f = files[i]; sm.up.current = f.name; rerender();
      var info = {};
      Promise.all([f.arrayBuffer().then(function (b) { return crypto.subtle.digest('SHA-256', b); }), frameOf(f)]).then(function (r) {
        info = r[1]; info.sha256 = hex(r[0]);
        return S.smm('media/uploadUrl', { mime: f.type, bytes: f.size });
      }).then(function (u) {
        if (!u || !u.ok) throw new Error((u && u.error) || 'Could not start the upload.');
        return put(u.uploadUrl, f, f.type).then(function () { return info.thumb ? put(u.thumbUploadUrl, info.thumb, 'image/jpeg').then(function () { return true; }, function () { return false; }) : false; })
          .then(function (thumb) { return S.smm('media/register', { path: u.path, thumb: thumb, campaignId: campaignId || '', sha256: info.sha256, dhash: info.dhash || '', width: info.width || 0, height: info.height || 0, duration: info.duration || 0, title: f.name.replace(/\.[^.]+$/, '').slice(0, 120) }); });
      }).then(function (r) {
        if (r && r.ok) { note(f.name + ': added.' + (r.similar && r.similar.length ? ' It looks like ' + r.similar.map(function (x) { return '"' + (x.title || 'another file') + '"'; }).join(', ') + '.' : '')); }
        else note(f.name + ': ' + ((r && r.error) || 'not added.'), true);
      }).catch(function (e) { note(f.name + ': ' + ((e && e.message) || 'not added.'), true); })
        .then(function () { sm.up.done++; next(i + 1); });
    };
    next(0);
  }
  C['smm-files'] = function (el) {
    var cid = el.dataset.cid || ((document.querySelector('[data-smm-upcid]') || {}).value || '');
    uploadFiles(el.files, cid); el.value = '';
  };
  function uploadBox(cid, withPicker) {
    var picker = '';
    if (withPicker) {
      var cl = fetchOnce('list:picker', 'campaigns/list', { status: 'ACTIVE' });
      picker = '<label class="field" style="flex:1;min-width:180px"><span>Add to campaign</span><select class="input" data-smm-upcid>' + UI.options([['', 'No campaign yet']].concat(((cl.r || {}).items || []).map(function (c) { return [c.id, c.title]; })), (UI.route.query || {}).campaign || '') + '</select></label>';
    }
    var up = sm.up, prog = up ? '<div class="stack" style="gap:4px" role="status">' + (up.busy ? '<p class="small">Uploading ' + esc(up.done + 1) + ' of ' + esc(up.total) + ': ' + esc(up.current) + '…</p>' : '') +
      up.notes.slice(-8).map(function (n) { return '<p class="small" style="margin:0' + (n[1] ? ';color:#D92532' : '') + '">' + esc(n[0]) + '</p>'; }).join('') + '</div>' : '';
    return '<div class="card smm-card stack"><div class="row wrap" style="align-items:flex-end;gap:8px">' + picker +
      '<label class="btn"' + (up && up.busy ? ' aria-disabled="true"' : '') + '>Upload photos or videos<input type="file" multiple accept="' + ACCEPT + '" data-change="smm-files"' + (cid ? ' data-cid="' + esc(cid) + '"' : '') + ' style="display:none"' + (up && up.busy ? ' disabled' : '') + '></label></div>' +
      '<p class="muted small" style="margin:0">JPG, PNG, WebP or HEIC photos up to 25 MB; MP4 or MOV videos up to 100 MB. Files are private to the Social Media Manager. Exact copies are refused; look-alikes are flagged.</p>' + prog + '</div>';
  }
  function tile(a) {
    var pic = a.thumbUrl ? '<img src="' + esc(a.thumbUrl) + '" alt="' + esc(a.title || 'Photo') + '" loading="lazy">' : '<div class="smm-ph">' + (a.kind === 'VIDEO' ? '▶ Video' : 'No preview') + '</div>';
    var meta = [a.kind === 'VIDEO' && a.duration ? Math.round(a.duration) + ' s' : '', a.width ? a.width + '×' + a.height : '', mb(a.bytes), a.source === 'UPLOAD' ? '' : 'Linked event picture'].filter(Boolean).join(' · ');
    var ai = a.aiScore != null ? '<p class="small" style="margin:2px 0"><b>AI ' + esc(a.aiScore.toFixed(1)) + '/10</b>' + (a.aiUse ? ' · ' + esc(USE_LABEL[a.aiUse] || a.aiUse) : '') + (a.aiNotes ? '<br><span class="muted">' + esc(a.aiNotes) + '</span>' : '') + '</p>' : '';
    var edit = sm.editAsset === a.id ? editForm(a) : '<div class="row wrap" style="gap:4px"><button class="btn ghost small" data-act="smm-asset-edit" data-id="' + esc(a.id) + '">Edit</button>' +
      '<button class="btn ghost small" data-act="smm-asset-archive" data-id="' + esc(a.id) + '" data-v="' + (a.archived ? 'restore' : 'archive') + '">' + (a.archived ? 'Restore' : 'Archive') + '</button>' +
      (a.url ? '<a class="btn ghost small" href="' + esc(a.url) + '" target="_blank" rel="noopener">Open</a>' : '') + '</div>';
    return '<div class="smm-tile">' + (a.kind === 'VIDEO' && a.url && !a.thumbUrl ? '<video src="' + esc(a.url) + '" preload="metadata" muted playsinline controls></video>' : pic) +
      '<p style="margin:4px 0 0"><b>' + esc(a.title || 'Untitled') + '</b></p><p class="muted small" style="margin:0">' + esc(meta) + '</p>' +
      (a.tags.length ? '<p class="small" style="margin:2px 0">' + a.tags.map(function (t) { return '#' + esc(t); }).join(' ') + '</p>' : '') + ai + edit + '</div>';
  }
  function editForm(a) {
    var cl = fetchOnce('list:picker', 'campaigns/list', { status: 'ACTIVE' });
    return '<form class="stack" style="gap:4px" data-form="smmAsset" data-id="' + esc(a.id) + '">' +
      '<input class="input" name="title" maxlength="120" value="' + esc(a.title) + '" aria-label="Title" placeholder="Title">' +
      '<input class="input" name="tags" value="' + esc(a.tags.join(', ')) + '" aria-label="Tags" placeholder="Tags, comma separated">' +
      '<select class="input" name="campaignId" aria-label="Campaign">' + UI.options([['', 'No campaign']].concat(((cl.r || {}).items || []).map(function (c) { return [c.id, c.title]; })), a.campaignId) + '</select>' +
      '<div class="row" style="gap:4px"><button class="btn small" type="submit">Save</button><button class="btn ghost small" type="button" data-act="smm-asset-edit" data-id="">Cancel</button></div></form>';
  }
  A['smm-asset-edit'] = function (el) { sm.editAsset = el.dataset.id || ''; UI.render(true); };
  F.smmAsset = function (form, d) {
    return S.smm('media/update', { id: form.dataset.id, fields: { title: d.title || '', tags: d.tags || '', campaignId: d.campaignId || '' } }).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return; }
      sm.editAsset = ''; forget('media:'); UI.toast('Saved.'); UI.render(true);
    });
  };
  A['smm-asset-archive'] = function (el) {
    var archived = el.dataset.v === 'archive'; el.disabled = true;
    S.smm('media/archive', { id: el.dataset.id, archived: archived }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return; }
      forget('media:'); forget('dash'); UI.toast(archived ? 'Archived.' : 'Restored.'); UI.render(true);
    });
  };
  A['smm-import'] = function (el) {
    el.disabled = true;
    S.smm('media/importEvent', { campaignId: el.dataset.id }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not import.', true); return; }
      forget('media:'); UI.toast(r.added ? r.added + ' event picture' + (r.added === 1 ? '' : 's') + ' added.' : 'No new event pictures.'); UI.render(true);
    });
  };
  function grid(d) {
    if (d.loading || d.error) return stateBox(d);
    var items = d.r.items || [];
    return items.length ? '<div class="smm-grid">' + items.map(tile).join('') + '</div>' + (d.r.total > items.length ? '<p class="muted small">Showing ' + items.length + ' of ' + d.r.total + '.</p>' : '') : UI.banner('No files here yet.');
  }
  function mediaPage() {
    var q = (UI.route && UI.route.query) || {}, f = { campaignId: q.campaign || '', kind: q.kind || '', q: q.q || '', archived: q.archived === '1' };
    var cl = fetchOnce('list:picker', 'campaigns/list', { status: 'ACTIVE' });
    var d = fetchOnce('media:' + JSON.stringify(f), 'media/list', f);
    var filters = '<form class="row wrap" data-form="smmMediaFilter" style="align-items:flex-end;gap:8px">' +
      '<label class="field" style="flex:2;min-width:160px"><span>Search</span><input class="input" name="q" value="' + esc(f.q) + '" placeholder="Title or tag"></label>' +
      '<label class="field" style="flex:2;min-width:160px"><span>Campaign</span><select class="input" name="campaign">' + UI.options([['', 'All files'], ['none', 'Not in a campaign']].concat(((cl.r || {}).items || []).map(function (c) { return [c.id, c.title]; })), f.campaignId) + '</select></label>' +
      '<label class="field" style="flex:1;min-width:110px"><span>Type</span><select class="input" name="kind">' + UI.options([['', 'All'], ['PHOTO', 'Photos'], ['VIDEO', 'Videos']], f.kind) + '</select></label>' +
      '<label class="field" style="flex:1;min-width:110px"><span>Show</span><select class="input" name="archived">' + UI.options([['0', 'Current'], ['1', 'Archived']], f.archived ? '1' : '0') + '</select></label>' +
      '<button class="btn ghost" type="submit">Filter</button></form>';
    return uploadBox('', true) + filters + grid(d);
  }
  F.smmMediaFilter = function (form, d) {
    var q = []; ['q', 'campaign', 'kind'].forEach(function (k) { if (d[k]) q.push(k + '=' + encodeURIComponent(d[k])); }); if (d.archived === '1') q.push('archived=1');
    UI.go(BASE + '/media' + (q.length ? '?' + q.join('&') : ''));
  };

  /* ---------------------------------------------------------------- v26bi: campaign media and the AI panel */
  function campaignMedia(c) {
    var f = { campaignId: c.id, kind: '', q: '', archived: false };
    var d = fetchOnce('media:' + JSON.stringify(f), 'media/list', f);
    return '<div class="card smm-card stack"><div class="row wrap" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Media</h2>' +
      (c.tournamentId || c.leagueId ? '<button class="btn ghost small" data-act="smm-import" data-id="' + esc(c.id) + '">Add the event\'s pictures</button>' : '') + '</div>' +
      uploadBox(c.id, false) + grid(d) + '</div>';
  }
  function issuesBox(list) {
    if (!list || !list.length) return '';
    return '<div class="banner bad"><b>Check before using:</b><ul style="margin:4px 0 0 18px;padding:0">' + list.map(function (i) { return '<li>' + esc(i.message || i.problem || i.text) + (i.by === 'qc' ? ' <span class="small">(Quality Controller)</span>' : '') + '</li>'; }).join('') + '</ul></div>';
  }
  function aiPanel(c) {
    var fx = fetchOnce('facts:' + c.id, 'ai/facts', { campaignId: c.id }), st = sm.ai[c.id] || (sm.ai[c.id] = {});
    if (fx.loading || fx.error) return '<div class="card smm-card"><h2>AI assistant</h2>' + stateBox(fx) + '</div>';
    var r = { facts: fx.r.facts || [], questions: fx.r.questions || [], answers: fx.r.answers || {} }, on = !!fx.r.aiOn, busy = st.busy;
    var facts = '<details' + (r.facts.length < 6 ? ' open' : '') + '><summary><b>Facts the AI may use</b> (' + r.facts.length + ')</summary><ul style="margin:6px 0 0 18px;padding:0">' +
      r.facts.map(function (f) { return '<li><span class="muted">' + esc(f.label) + ':</span> ' + esc(f.value) + (f.source === 'organizer' ? ' <span class="small" style="color:#F5C928">(organizer)</span>' : '') + '</li>'; }).join('') + '</ul>' +
      '<p class="muted small">Names, results, scores, dates and rankings come only from the app\'s records and your answers. The AI is told never to invent them, and every text it writes is checked against this list.</p></details>';
    var qs = (st.analysis && st.analysis.questions) || r.questions || [];
    var ask = qs.length ? '<form class="stack" data-form="smmAnswers" data-id="' + esc(c.id) + '" style="gap:6px"><b>Questions for you</b>' + qs.map(function (q, i) {
      return '<label class="field"><span>' + esc(q) + '</span><input class="input" name="a' + i + '" maxlength="500" data-q="' + esc(q) + '" value="' + esc((r.answers || {})[q] || '') + '"></label>';
    }).join('') + '<div><button class="btn ghost small" type="submit">Save answers</button></div></form>' : '';
    var answered = Object.keys(r.answers || {}).length ? '<p class="small muted">' + Object.keys(r.answers).length + ' answer(s) saved on this campaign. They count as facts.</p>' : '';
    var an = st.analysis ? '<div class="stack" style="gap:4px"><b>Event Analyst</b><p style="margin:0">' + esc(st.analysis.summary) + '</p>' +
      (st.analysis.highlights.length ? '<p class="small" style="margin:0"><b>Highlights:</b> ' + st.analysis.highlights.map(esc).join(' · ') + '</p>' : '') +
      (st.analysis.angles.length ? '<p class="small" style="margin:0"><b>Story ideas:</b> ' + st.analysis.angles.map(esc).join(' · ') + '</p>' : '') + issuesBox(st.analysis.issues) + '</div>' : '';
    var cap = st.caption ? '<div class="stack" style="gap:4px"><b>Content Creator: ' + esc(st.caption.format.toLowerCase()) + ' draft</b>' + issuesBox(st.caption.issues) +
      (st.caption.blocked ? '' : '<p class="small" style="margin:0;color:#3a9d5d">Passed the fact check and the Quality Controller.</p>') +
      '<textarea class="input" rows="6" readonly aria-label="Caption draft">' + esc(st.caption.draft.caption + (st.caption.draft.hashtags.length ? '\n\n' + st.caption.draft.hashtags.map(function (h) { return '#' + h; }).join(' ') : '')) + '</textarea>' +
      '<p class="muted small" style="margin:0">Alt text: ' + esc(st.caption.draft.altText) + '</p><p class="muted small" style="margin:0">Drafts are not saved or published yet. Post Studio (phase 5) turns them into posts for approval.</p></div>' : '';
    var controls = on ? '<div class="row wrap" style="gap:6px"><button class="btn ghost small" data-act="smm-ai" data-v="analyse" data-id="' + esc(c.id) + '"' + (busy ? ' disabled' : '') + '>Analyse the event</button>' +
      '<button class="btn ghost small" data-act="smm-ai" data-v="curate" data-id="' + esc(c.id) + '"' + (busy ? ' disabled' : '') + '>Pick the best photos</button></div>' +
      '<form class="row wrap" data-form="smmCaption" data-id="' + esc(c.id) + '" style="gap:6px;align-items:flex-end">' +
      '<label class="field" style="min-width:120px"><span>Format</span><select class="input" name="format">' + UI.options([['POST', 'Photo post'], ['CAROUSEL', 'Carousel'], ['STORY', 'Story'], ['REEL', 'Reel']], 'POST') + '</select></label>' +
      '<label class="field" style="min-width:120px"><span>Tone</span><select class="input" name="tone">' + UI.options([['FRIENDLY', 'Friendly'], ['HYPE', 'Energetic'], ['FORMAL', 'Professional']], 'FRIENDLY') + '</select></label>' +
      '<label class="field" style="flex:1;min-width:180px"><span>Anything to add (optional)</span><input class="input" name="extra" maxlength="500" placeholder="e.g. mention registration closes Friday"></label>' +
      '<button class="btn small" type="submit"' + (busy ? ' disabled' : '') + '>Write a caption</button></form>' : UI.banner('The AI is not switched on yet. An admin adds the Anthropic API key to the smm function (see the setup steps).');
    return '<div class="card smm-card stack"><h2 style="margin:0">AI assistant</h2>' + facts + ask + answered + controls + (busy ? '<div class="loading" role="status">' + esc(busy) + '…</div>' : '') + an + cap + '</div>';
  }
  function aiRun(cid, label, action, args, done) {
    var st = sm.ai[cid] || (sm.ai[cid] = {});
    if (st.busy) return;
    st.busy = label; rerender();
    S.smm(action, Object.assign({ campaignId: cid }, args || {})).then(function (r) {
      st.busy = '';
      if (!r || !r.ok) UI.toast((r && r.error) || 'The AI could not answer.', true); else done(st, r);
      rerender();
    });
  }
  A['smm-ai'] = function (el) {
    var cid = el.dataset.id;
    if (el.dataset.v === 'analyse') aiRun(cid, 'The Event Analyst is reading the facts', 'ai/analyse', {}, function (st, r) { st.analysis = r; });
    else aiRun(cid, 'The Photo Curator is looking at the photos', 'ai/curate', {}, function (st, r) { forget('media:'); UI.toast(r.photos.length + ' photo(s) scored.'); });
  };
  F.smmCaption = function (form, d) {
    aiRun(form.dataset.id, 'The Content Creator is writing and the Quality Controller is checking', 'ai/caption', { format: d.format, tone: d.tone, extra: d.extra || '' }, function (st, r) { st.caption = r; });
  };
  F.smmAnswers = function (form) {
    var answers = {};
    Array.prototype.forEach.call(form.querySelectorAll('input[data-q]'), function (i) { answers[i.dataset.q] = i.value; });
    return S.smm('ai/answer', { campaignId: form.dataset.id, answers: answers }).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return; }
      var st = sm.ai[form.dataset.id]; if (st && st.analysis) st.analysis.questions = [];
      forget('facts:' + form.dataset.id); UI.toast('Answers saved.'); UI.render(true);
    });
  };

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
    var body = page === 'settings' ? instagramCard() + brandCard() + accessCard() : page === 'dashboard' ? dashboardPage() : page === 'campaigns' ? campaignsPage(UI.route.parts[3] || '') : page === 'media' ? mediaPage() : placeholder(p);
    return '<div class="stack smm">' + head(p[1], page === 'dashboard' ? 'Create Instagram posts, Reels and stories from JVT tournaments, leagues and events. Every item needs approval before it is published.' : '') + subNav(page) + body + '</div>';
  };
})();
