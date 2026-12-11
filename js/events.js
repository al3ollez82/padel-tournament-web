/*
 * v26br: the Events module (admins and organizers). Phase 2 of the AI Events plan: the core.
 *   #/coach/events                      All / Upcoming / Active / Completed / History, search, Create Event
 *   #/coach/events/new                  Create Event (the AI importer joins this page in the next update; the form works now)
 *   #/coach/events/<id>?tab=...         the event dashboard (tabs follow the event's format)
 *   #/coach/events/access               admins: which organizers may use Events
 * Every call goes to the Supabase server (supabase/functions/api/events), which checks the role again. Nothing is decided here.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;
  var BASE = '#/coach/events';
  var ev = { uid: '', meta: null, metaErr: '', lists: {}, one: {}, err: {}, loading: {}, formKey: '' };

  function isAdmin() { return S.role && S.role() === 'admin'; }
  function available() { return S.mode === 'supabase'; }
  function onPage() { return UI.route && UI.route.parts[0] === 'coach' && UI.route.parts[1] === 'events'; }
  function rerender() { if (onPage()) UI.render(true); }
  function call(action, args) { return S.events(action, args); }
  function loading() { return '<div class="loading" role="status">Loading…</div>'; }
  function errorBox(msg) { return msg ? '<div class="banner bad" role="alert">' + esc(msg) + '</div>' : ''; }
  function newKey() { return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  function when(v) { if (!v) return ''; var d = new Date(v); return isNaN(d.getTime()) ? String(v) : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  function day(d) { return d ? E.longDay(d) : 'Date not set'; }
  var STATUS_CLS = { DRAFT: '', PENDING_APPROVAL: 'warn', PUBLISHED: 'gold', ACTIVE: 'ok', COMPLETED: 'ok', CANCELLED: 'bad' };
  function statusPill(e) { return UI.pill(e.statusLabel || e.status, STATUS_CLS[e.status] || ''); }

  function loadMeta(force) {
    if ((ev.meta && !force) || ev.loading.meta) return;
    ev.loading.meta = true;
    call('events/meta').then(function (r) { ev.loading.meta = false; if (r && r.ok) { ev.meta = r; ev.metaErr = ''; } else ev.metaErr = (r && r.error) || 'Could not load Events.'; rerender(); });
  }
  function loadList(scope, q, force) {
    var key = scope + '|' + (q || '');
    if ((ev.lists[key] && !force) || ev.loading[key]) return ev.lists[key];
    ev.loading[key] = true;
    call('events/list', { scope: scope, q: q || '' }).then(function (r) { ev.loading[key] = false; ev.lists[key] = r && r.ok ? r : { error: (r && r.error) || 'Could not load the events.' }; rerender(); });
    return ev.lists[key];
  }
  function loadOne(id, force) {
    if ((ev.one[id] && !force) || ev.loading['e' + id]) return ev.one[id];
    ev.loading['e' + id] = true;
    call('events/get', { id: id }).then(function (r) { ev.loading['e' + id] = false; ev.one[id] = r && r.ok ? r : { error: (r && r.error) || 'Could not load the event.' }; rerender(); });
    return ev.one[id];
  }
  function dropCache(id) { ev.lists = {}; if (id) delete ev.one[id]; }

  // ------------------------------------------------------------ list
  function eventCard(e) {
    var img = UI.safeImg(e.imageUrl);
    return '<a class="card ev-card" href="' + esc(BASE + '/' + encodeURIComponent(e.id)) + '">' +
      (img ? '<div class="ev-poster"><img src="' + esc(img) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></div>' : '') +
      '<div class="stack-s"><div class="row between wrap"><span class="muted small">' + esc(e.code) + ' · ' + esc(e.formatLabel) + '</span>' + statusPill(e) + '</div>' +
      '<h3>' + esc(e.name) + '</h3>' +
      '<p class="muted small">' + esc(day(e.eventDate)) + (e.startTime ? ' · ' + esc(E.timeLabel(e.startTime)) + (e.endTime ? '–' + esc(E.timeLabel(e.endTime)) : '') : '') + (e.venue ? ' · ' + esc(e.venue) : '') + '</p>' +
      '<div class="row wrap small">' + UI.pill(e.categoryLabel) + '<span class="muted">' + esc(e.enrolledCount) + ' enrolled' + (e.unresolvedCount ? ' · <b class="ev-warn">' + esc(e.unresolvedCount) + ' unresolved</b>' : '') + (e.organizerName ? ' · ' + esc(e.organizerName) : '') + '</span></div></div></a>';
  }
  function listPage() {
    var q = UI.route.query, scope = ['all', 'upcoming', 'active', 'completed', 'history'].indexOf(q.s) >= 0 ? q.s : 'all', text = q.q || '';
    var r = loadList(scope, text), counts = (r && r.counts) || {};
    var tabs = '<div class="st-tabs" role="tablist" aria-label="Events">' + [['all', 'All Events'], ['upcoming', 'Upcoming'], ['active', 'Active'], ['completed', 'Completed'], ['history', 'History']].map(function (x) {
      return '<a role="tab" href="' + esc(BASE + (x[0] === 'all' ? '' : '?s=' + x[0])) + '" aria-selected="' + (x[0] === scope) + '">' + esc(x[1]) + (counts[x[0]] ? ' <span class="badge">' + esc(counts[x[0]]) + '</span>' : '') + '</a>';
    }).join('') + '</div>';
    var search = '<form class="row" data-form="evSearch" role="search"><input type="hidden" name="s" value="' + esc(scope) + '"><input class="input grow" type="search" name="q" value="' + esc(text) + '" placeholder="Search by name, Event ID or venue" aria-label="Search events"><button class="btn ghost" type="submit">Search</button></form>';
    var body = !r ? loading() : r.error ? errorBox(r.error) : !r.events.length
      ? UI.empty(text ? 'No events match "' + text + '"' : 'No events here yet', scope === 'all' ? 'Create the first event. Upload a document or fill in the form.' : 'Events appear here when their date and status fit this list.', (ev.meta && ev.meta.canCreate) ? '<a class="btn" href="' + BASE + '/new">Create Event</a>' : '')
      : '<div class="grid ev-grid mt-s">' + r.events.map(eventCard).join('') + '</div>';
    return '<div class="stack"><div class="row between wrap"><div><h1>Events</h1><p class="muted">Tournaments, leagues, team challenges, friendlies and social events, created from a document or by hand.</p></div>' +
      '<div class="row wrap">' + (isAdmin() ? '<a class="btn ghost" href="' + BASE + '/access">Organizer access</a>' : '') + ((!ev.meta || ev.meta.canCreate) ? '<a class="btn" href="' + BASE + '/new">Create Event</a>' : '') + '</div></div>' +
      tabs + search + body + '</div>';
  }

  // ------------------------------------------------------------ the form (create and settings)
  function field(label, html, full, hint) { return '<label class="field' + (full ? ' full' : '') + '"><span>' + esc(label) + '</span>' + html + (hint ? '<small class="muted">' + esc(hint) + '</small>' : '') + '</label>'; }
  function input(name, value, type, extra) { return '<input class="input" name="' + name + '" type="' + (type || 'text') + '" value="' + esc(value == null ? '' : value) + '"' + (extra || '') + '>'; }
  function area(name, value, rows, max) { return '<textarea class="input" name="' + name + '" rows="' + (rows || 3) + '" maxlength="' + (max || 4000) + '">' + esc(value || '') + '</textarea>'; }
  function eventForm(e, meta, formName) {
    var isNew = !e; e = e || { format: 'TOURNAMENT', category: 'OPEN', courtIds: [] };
    var courts = (meta.courts || []).map(function (c) { return '<label class="choice"><input type="checkbox" name="courtIds" value="' + esc(c.id) + '"' + ((e.courtIds || []).indexOf(c.id) >= 0 ? ' checked' : '') + '><span>' + esc(c.name) + '</span></label>'; }).join('');
    return '<form class="card" data-form="' + formName + '"' + (isNew ? '' : ' data-id="' + esc(e.id) + '" data-version="' + esc(e.version) + '"') + '><div class="form-grid">' +
      '<h3 class="full">General information</h3>' +
      field('Event name', input('name', e.name, 'text', ' required maxlength="120"'), true) +
      field('Event description', area('description', e.description, 3, 4000), true) +
      field('Event format', '<select class="input" name="format">' + UI.options(meta.formats.map(function (x) { return [x.key, x.label]; }), e.format) + '</select>') +
      field('Event category', '<select class="input" name="category">' + UI.options(meta.categories.map(function (x) { return [x.key, x.label]; }), e.category) + '</select>') +
      field('Event date', input('eventDate', e.eventDate, 'date')) +
      field('End date', input('endDate', e.endDate, 'date'), false, 'Only for events over several days.') +
      field('Start time', input('startTime', e.startTime, 'time')) +
      field('End time', input('endTime', e.endTime, 'time')) +
      field('Location / venue', input('venue', e.venue, 'text', ' maxlength="160"'), true) +
      field('Number of players', input('playersCount', e.playersCount, 'number', ' min="0" max="2000"')) +
      field('Maximum players', input('maxPlayers', e.maxPlayers, 'number', ' min="0" max="2000"')) +
      field('Number of courts', input('courtsCount', e.courtsCount, 'number', ' min="0" max="100"')) +
      '<fieldset class="field"><legend>Courts</legend><div class="row wrap">' + (courts || '<span class="muted small">No active courts.</span>') + '</div></fieldset>' +
      '<h3 class="full">Additional information</h3>' +
      field('Registration deadline', input('registrationDeadline', e.registrationDeadline, 'date')) +
      field('Organizer', '<select class="input" name="organizerId"><option value="">' + (isNew ? 'Me' : 'Not set') + '</option>' + UI.options(meta.organizers.map(function (o) { return [o.id, o.name + (o.role === 'admin' ? ' (admin)' : '')]; }), e.organizerId) + '</select>') +
      field('Number of groups', input('groupsCount', e.groupsCount, 'number', ' min="0" max="200"')) +
      field('Number of teams', input('teamsCount', e.teamsCount, 'number', ' min="0" max="1000"')) +
      field('Maximum teams', input('maxTeams', e.maxTeams, 'number', ' min="0" max="1000"')) +
      field('Minutes per match', input('matchMinutes', e.matchMinutes, 'number', ' min="0" max="600"')) +
      field('Match format', area('matchFormat', e.matchFormat, 2, 2000), true) +
      field('Scoring rules', area('scoringRules', e.scoringRules, 2, 4000), true) +
      field('Ranking system', area('rankingSystem', e.rankingSystem, 2, 2000), true) +
      field('Event rules', area('rules', e.rules, 3, 8000), true) +
      field('Special instructions', area('specialInstructions', e.specialInstructions, 3, 8000), true) +
      field('Notes', area('notes', e.notes, 2, 8000), true, 'Only organizers and admins see the notes.') +
      UI.imagePicker('imageUrl', e.imageUrl || '', 'Event poster / image', 'Optional. JPG or PNG.', 'wide') +
      '<div class="field"><span>Test event</span><label class="row"><span class="switch"><input type="checkbox" name="isTest"' + (e.isTest ? ' checked' : '') + '><i></i></span><span class="muted small">Test events never reach players.</span></label></div>' +
      '<p class="muted small full">Every field except the name is optional. Fill in what this event needs.</p>' +
      '<button class="btn block full" type="submit">' + (isNew ? 'Create draft event' : 'Save changes') + '</button></div></form>';
  }
  var NUMS = ['playersCount', 'maxPlayers', 'courtsCount', 'teamsCount', 'maxTeams', 'groupsCount', 'matchMinutes'];
  var TEXTS = ['name', 'description', 'format', 'category', 'eventDate', 'endDate', 'startTime', 'endTime', 'venue', 'registrationDeadline', 'organizerId', 'matchFormat', 'scoringRules', 'rankingSystem', 'rules', 'specialInstructions', 'notes'];
  function fieldsFrom(form, d) {
    var f = {};
    TEXTS.forEach(function (k) { f[k] = d[k] || ''; });
    NUMS.forEach(function (k) { f[k] = d[k] === '' || d[k] == null ? '' : Number(d[k]); });
    f.courtIds = Array.prototype.map.call(form.querySelectorAll('input[name=courtIds]:checked'), function (x) { return x.value; });
    f.isTest = !!form.querySelector('input[name=isTest]:checked');
    var pic = UI.pickedImage(d, 'imageUrl'); if (pic !== undefined) f.imageUrl = pic;
    return f;
  }
  function showErrors(r) { UI.toast(r.error || 'Not saved.', true); }

  function createPage() {
    if (!ev.meta) return ev.metaErr ? errorBox(ev.metaErr) : loading();
    if (!ev.meta.canCreate) return UI.empty('You cannot create events', 'An admin has switched off Events for your account.');
    if (!ev.formKey) ev.formKey = newKey();
    return '<div class="stack"><a class="muted small" href="' + BASE + '">← Events</a><h1>Create Event</h1>' +
      '<section class="card stack-s ev-ai"><h3>Create with AI</h3><p class="muted">Upload a Markdown (.md) file or paste the event instructions. The AI reads the document, matches the players with their accounts and shows a full preview before anything is saved.</p>' +
      '<p class="banner">The AI importer arrives in the next update. For now, create the event with the form below.</p></section>' +
      '<h2>Create by hand</h2>' + eventForm(null, ev.meta, 'evCreate') + '</div>';
  }

  // ------------------------------------------------------------ the event dashboard
  var LIVE_TABS = ['overview', 'players', 'settings', 'activity'];      // the tabs this update fills; the others arrive with their phase
  function overviewTab(d) {
    var e = d.event, t = d.tournament, can = d.can || {};
    var btn = { submit: ['Send for approval', ''], return: ['Send back to draft', 'ghost'], publish: ['Approve and publish', ''], start: ['Mark as active', 'ghost'], complete: ['Mark as completed', 'ghost'], cancel: ['Cancel event', 'ghost danger'] };
    var actions = (can.transitions || []).map(function (k) { return '<button class="btn small ' + btn[k][1] + '" data-act="ev-status" data-change="' + k + '" data-id="' + esc(e.id) + '">' + esc(btn[k][0]) + '</button>'; }).join('');
    var counts = { ENROLLED: 0, UNRESOLVED: 0 }; d.players.forEach(function (p) { counts[p.status] = (counts[p.status] || 0) + 1; });
    var kv = [['Event ID', esc(e.code)], ['Format', esc(e.formatLabel)], ['Category', esc(e.categoryLabel)], ['Date', esc(day(e.eventDate)) + (e.endDate && e.endDate !== e.eventDate ? ' to ' + esc(day(e.endDate)) : '')],
      ['Time', e.startTime ? esc(E.timeLabel(e.startTime)) + (e.endTime ? ' – ' + esc(E.timeLabel(e.endTime)) : '') : ''], ['Location', esc(e.venue)], ['Organizer', esc(e.organizerName)],
      ['Players', esc(counts.ENROLLED) + ' enrolled' + (e.playersCount != null ? ' of ' + esc(e.playersCount) + ' expected' : '') + (e.maxPlayers ? ' · max ' + esc(e.maxPlayers) : '')],
      ['Groups', e.groupsCount != null ? esc(e.groupsCount) : ''], ['Teams', e.teamsCount != null ? esc(e.teamsCount) + (e.maxTeams ? ' · max ' + esc(e.maxTeams) : '') : ''],
      ['Courts', e.courtsCount != null ? esc(e.courtsCount) : (e.courtIds || []).length ? esc(e.courtIds.length) : ''], ['Registration deadline', e.registrationDeadline ? esc(day(e.registrationDeadline.slice(0, 10))) : ''],
      ['Tournament', t ? esc(t.name) + (t.isDraft ? ' (hidden until published)' : '') : '']].filter(function (x) { return x[1]; });
    var texts = [['Description', e.description], ['Match format', e.matchFormat], ['Scoring rules', e.scoringRules], ['Ranking system', e.rankingSystem], ['Event rules', e.rules], ['Special instructions', e.specialInstructions], ['Notes (organizers only)', e.notes]].filter(function (x) { return x[1]; });
    return (e.status === 'CANCELLED' && e.cancelReason ? '<div class="banner bad">Cancelled: ' + esc(e.cancelReason) + '</div>' : '') +
      (counts.UNRESOLVED ? '<div class="banner warn">' + esc(counts.UNRESOLVED) + ' name' + (counts.UNRESOLVED === 1 ? '' : 's') + ' from the document match no account yet. See Players.</div>' : '') +
      (actions ? '<section class="card row wrap">' + actions + (e.status === 'PENDING_APPROVAL' && !isAdmin() ? '<span class="muted small">Waiting for an admin to approve and publish.</span>' : '') + '</section>' : '') +
      '<section class="card stack-s">' + kv.map(function (x) { return UI.kv(x[0], x[1]); }).join('') + '</section>' +
      texts.map(function (x) { return '<section class="card stack-s"><h3>' + esc(x[0]) + '</h3><p class="pre-wrap">' + esc(x[1]) + '</p></section>'; }).join('');
  }
  function playersTab(d) {
    if (!d.players.length) return UI.empty('No players yet', 'Players are added when an event is created from a document. Adding players by hand comes with event editing.');
    var row = function (p) {
      return '<tr><td>' + (p.status === 'UNRESOLVED' ? '<i class="muted">Not found</i>' : esc(p.name)) + '</td><td>' + esc(p.sourceName || '') + '</td><td>' + esc(p.group || '') + '</td><td>' + esc(p.ranking || '') + '</td><td>' +
        UI.pill(p.status === 'ENROLLED' ? 'Enrolled' : p.status === 'UNRESOLVED' ? 'Unresolved' : 'Removed', p.status === 'ENROLLED' ? 'ok' : p.status === 'UNRESOLVED' ? 'warn' : '') + '</td></tr>';
    };
    return '<section class="card"><div class="table-wrap"><table class="table"><thead><tr><th>Player</th><th>Name in the document</th><th>Group</th><th>Ranking</th><th>Status</th></tr></thead><tbody>' + d.players.map(row).join('') + '</tbody></table></div></section>';
  }
  function settingsTab(d) {
    var e = d.event, can = d.can || {};
    var staff = can.staff ? '<section class="card stack-s"><h3>Event managers</h3><p class="muted small">Organizers who may manage this event, next to its organizer and creator.</p><form class="stack-s" data-form="evStaff" data-id="' + esc(e.id) + '"><div class="row wrap">' +
      (ev.meta ? ev.meta.organizers.filter(function (o) { return o.role === 'organizer'; }).map(function (o) { return '<label class="choice"><input type="checkbox" name="staff" value="' + esc(o.id) + '"' + (d.staff.some(function (s) { return s.playerId === o.id; }) ? ' checked' : '') + '><span>' + esc(o.name) + '</span></label>'; }).join('') : '') +
      '</div><button class="btn ghost small" type="submit">Save managers</button></form></section>' : '';
    var del = can.delete ? '<section class="card stack-s"><h3>Delete event</h3><p class="muted small">Removes this ' + esc(e.statusLabel.toLowerCase()) + ' event. Its activity log is kept.</p><button class="btn ghost danger small" data-act="ev-delete" data-id="' + esc(e.id) + '">Delete event</button></section>' : '';
    return (can.edit ? (ev.meta ? eventForm(e, ev.meta, 'evUpdate') : loading()) : '<div class="banner">A ' + esc(e.statusLabel.toLowerCase()) + ' event is read-only.</div>') + staff + del;
  }
  var ACTION_LABEL = { EVENT_CREATED: 'Event created', EVENT_UPDATED: 'Event edited', EVENT_SUBMITTED: 'Sent for approval', EVENT_RETURNED: 'Sent back to draft', EVENT_PUBLISHED: 'Published', EVENT_STARTED: 'Marked as active', EVENT_COMPLETED: 'Marked as completed', EVENT_CANCELLED: 'Cancelled', STAFF_CHANGED: 'Managers changed' };
  function activityTab(d) {
    if (!d.activity.length) return UI.empty('No activity yet', '');
    return '<section class="card flat">' + d.activity.map(function (a) {
      var ch = a.detail && a.detail.changes ? Object.keys(a.detail.changes).map(function (k) { return (ev.meta && ev.meta.fields[k]) || k; }).join(', ') : '';
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(ACTION_LABEL[a.action] || a.action) + '</b>' + (ch ? ' <span class="muted small">(' + esc(ch) + ')</span>' : '') + (a.detail && a.detail.reason ? ' <span class="muted small">' + esc(a.detail.reason) + '</span>' : '') +
        '<br><span class="muted small">' + esc(when(a.at)) + (a.actor ? ' · ' + esc(a.actor) : '') + '</span></span></div>';
    }).join('') + '</section>';
  }
  function eventPage(id) {
    var d = loadOne(id);
    if (!d) return loading();
    if (d.error) return '<div class="stack"><a class="muted small" href="' + BASE + '">← Events</a>' + errorBox(d.error) + '</div>';
    var e = d.event, tabs = (e.tabs || LIVE_TABS).filter(function (t) { return LIVE_TABS.indexOf(t) >= 0; });
    var tab = tabs.indexOf(UI.route.query.tab) >= 0 ? UI.route.query.tab : 'overview';
    var labels = (ev.meta && ev.meta.tabs) || { overview: 'Overview', players: 'Players', settings: 'Settings', activity: 'Activity Log' };
    var body = tab === 'players' ? playersTab(d) : tab === 'settings' ? settingsTab(d) : tab === 'activity' ? activityTab(d) : overviewTab(d);
    var img = UI.safeImg(e.imageUrl);
    return '<div class="stack"><a class="muted small" href="' + BASE + '">← Events</a>' +
      '<div class="row between wrap"><div class="row">' + (img ? UI.circleImg(img, e.name, 'md') : '') + '<div><h1>' + esc(e.name) + '</h1><p class="muted small">' + esc(e.code) + ' · ' + esc(e.formatLabel) + ' · ' + esc(day(e.eventDate)) + '</p></div></div>' + statusPill(e) + '</div>' +
      UI.tabs(BASE + '/' + encodeURIComponent(e.id), tabs.map(function (t) { return [t, labels[t] || t]; }), tab) + body + '</div>';
  }

  // ------------------------------------------------------------ organizer access (admins)
  function accessPage() {
    if (!isAdmin()) return UI.empty('Admins only', 'Only an admin can change who may use Events.');
    var r = ev.access;
    if (!r && !ev.loading.access) { ev.loading.access = true; call('events/access/list').then(function (x) { ev.loading.access = false; ev.access = x && x.ok ? x : { error: (x && x.error) || 'Could not load.' }; rerender(); }); }
    var body = !r ? loading() : r.error ? errorBox(r.error) : !r.organizers.length ? UI.empty('No organizers', 'Add organizers first.') :
      '<section class="card stack-s">' + r.organizers.map(function (o) {
        return '<label class="row"><span class="switch"><input type="checkbox" data-change="ev-access" data-id="' + esc(o.playerId) + '"' + (o.enabled ? ' checked' : '') + ' aria-label="' + esc(o.name) + ' may use Events"><i></i></span><span>' + esc(o.name) + '</span></label>';
      }).join('') + '</section>';
    return '<div class="stack"><a class="muted small" href="' + BASE + '">← Events</a><h1>Organizer access</h1><p class="muted">Switched on: the organizer can create events and manage the events they organize. Admins always have full access.</p>' + body + '</div>';
  }

  // ------------------------------------------------------------ route
  V.coach_events = function () {
    if (!available()) return UI.empty('Events need the server', 'The Events module works with the Supabase server. It is not available in demo or Google Sheet mode.');
    if (!S.isOrganizer()) return UI.empty('Not available', 'Events are for admins and organizers.');
    if (ev.uid !== S.session.userId) { UI.eventsReset(); ev.uid = S.session.userId; }      // another person signed in: forget the last one's data
    loadMeta();
    var p = UI.route.parts[2] || '';
    if (ev.metaErr && !ev.meta) return '<div class="stack"><h1>Events</h1>' + errorBox(ev.metaErr) + '</div>';
    if (p === 'new') return createPage();
    if (p === 'access') return accessPage();
    if (p) return eventPage(decodeURIComponent(p));
    return listPage();
  };
  UI.eventsReset = function () { ev = { uid: '', meta: null, metaErr: '', lists: {}, one: {}, err: {}, loading: {}, formKey: '' }; };

  // ------------------------------------------------------------ handlers
  F.evSearch = function (form, d) { UI.go(BASE + '?' + (d.s && d.s !== 'all' ? 's=' + encodeURIComponent(d.s) + '&' : '') + 'q=' + encodeURIComponent(d.q || '')); };
  F.evCreate = function (form, d) {
    return call('events/create', { fields: fieldsFrom(form, d), key: ev.formKey }).then(function (r) {
      if (!r || !r.ok) return showErrors(r || {});
      ev.formKey = ''; dropCache(); UI.toast('Draft event ' + r.event.code + ' created.');
      UI.go(BASE + '/' + encodeURIComponent(r.event.id));
    });
  };
  F.evUpdate = function (form, d) {
    var id = form.dataset.id;
    return call('events/update', { id: id, version: Number(form.dataset.version), fields: fieldsFrom(form, d) }).then(function (r) {
      if (!r || !r.ok) { if (r && r.conflict) { dropCache(id); loadOne(id, true); } return showErrors(r || {}); }
      dropCache(id); UI.toast(r.unchanged ? 'Nothing changed.' : 'Saved.'); loadOne(id, true); rerender();
    });
  };
  F.evStaff = function (form) {
    var id = form.dataset.id, ids = Array.prototype.map.call(form.querySelectorAll('input[name=staff]:checked'), function (x) { return x.value; });
    return call('events/staff/set', { id: id, playerIds: ids }).then(function (r) { if (!r || !r.ok) return showErrors(r || {}); UI.toast('Managers saved.'); dropCache(id); loadOne(id, true); });
  };
  A['ev-status'] = function (el) {
    var id = el.dataset.id, change = el.dataset.change, reason = '';
    if (change === 'cancel') { reason = window.prompt('Why is the event cancelled? Players will see this.'); if (!reason) return; }
    else if (change === 'publish' && !window.confirm('Publish this event? Enrolled players will be able to see it.')) return;
    el.disabled = true;
    call('events/status', { id: id, change: change, reason: reason }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) return showErrors(r || {});
      UI.toast('Event is now ' + r.event.statusLabel.toLowerCase() + '.'); dropCache(id); loadOne(id, true); rerender();
    });
  };
  A['ev-delete'] = function (el) {
    if (!window.confirm('Delete this event? This cannot be undone. The activity log is kept.')) return;
    el.disabled = true;
    call('events/delete', { id: el.dataset.id }).then(function (r) { el.disabled = false; if (!r || !r.ok) return showErrors(r || {}); dropCache(el.dataset.id); UI.toast('Event deleted.'); UI.go(BASE); });
  };
  C['ev-access'] = function (el) {
    var on = el.checked;
    call('events/access/set', { playerId: el.dataset.id, enabled: on }).then(function (r) { if (!r || !r.ok) { el.checked = !on; return showErrors(r || {}); } UI.toast(on ? 'Events switched on.' : 'Events switched off.'); ev.access = null; });
  };
})();
