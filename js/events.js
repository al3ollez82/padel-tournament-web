/*
 * v26br: the Events module (admins and organizers). Phase 2 of the AI Events plan: the core.
 *   #/coach/events                      All / Upcoming / Active / Completed / History, search, Create Event
 *   #/coach/events/new                  Create Event: the AI importer (26bs, upload or paste a document) and the manual form
 *   #/coach/events/import/<id>          v26bs: one AI import, the extracted event, what is missing, what was dropped as not in the document
 *   #/coach/events/import/<id>?step=players   v26bt: match the names with player accounts (Matched / Possible Match / Not Found / Duplicate Reference)
 *   #/coach/events/import/<id>?step=structure v26bu: groups, rankings, teams, squads, matches, times and courts as the app will store them
 *   #/coach/events/import/<id>?step=validate  v26bv: overview, validation report, corrections by hand, warnings ticked, approval of the preview
 *   #/coach/events/import/<id>?step=create    v26bw: create the event from the approved preview and enrol the matched players
 *   #/coach/events/import/<id>?step=publish   v26bz: publish the created event and notify its players (admins; organizers send it for approval)
 *   #/coach/events/import/<id>?step=changes   v26by: a revised document for an existing event: every change to accept or reject, then apply
 *   #/coach/events/<id>?tab=...         the event dashboard (tabs follow the event's format); v26by: the AI Assistant tab (monitoring,
 *                                       questions answered from the event's records, and a revised document)
 *   #/coach/events/access               admins: which organizers may use Events
 * Every call goes to the Supabase server (supabase/functions/api/events), which checks the role again. Nothing is decided here.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;
  var BASE = '#/coach/events';
  var ev = { uid: '', meta: null, metaErr: '', lists: {}, one: {}, err: {}, loading: {}, formKey: '', ai: { text: '', fileName: '', fileText: '', busy: false }, imports: null, imp: {}, acks: {}, ask: {}, dec: {}, chg: {}, mon: {} };
  var MAX_CHARS = 60000, MAX_BYTES = 200 * 1024;      // the server checks the same (events/importer.js)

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
  // 26ca: js/eventplay.js renders the play sections and writes through these (every answer carries the event and its play)
  UI.evHost = {
    get: function (id) { var d = ev.one[id]; return d && !d.error ? d : null; },
    patch: function (id, r) { var d = ev.one[id]; if (!d || d.error) return; if (r.event) Object.assign(d.event, r.event); if (r.play) d.play = r.play; ev.lists = {}; if (ev.mon) delete ev.mon[id]; },
    reload: function (id) { dropCache(id); loadOne(id, true); },
    rerender: function () { rerender(); },
  };

  // ------------------------------------------------------------ list
  function eventCard(e) {
    var img = UI.safeImg(e.imageUrl);
    return '<a class="card ev-card" href="' + esc(BASE + '/' + encodeURIComponent(e.id)) + '">' +
      (img ? '<div class="ev-poster"><img src="' + esc(img) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></div>' : '') +
      '<div class="stack-s"><div class="row between wrap"><span class="muted small">' + esc(e.code) + ' · ' + esc(e.formatLabel) + '</span>' + statusPill(e) + '</div>' +
      '<h3>' + esc(e.name) + '</h3>' +
      '<p class="muted small">' + esc(day(e.eventDate)) + (e.startTime ? ' · ' + esc(E.timeLabel(e.startTime)) + (e.endTime ? '–' + esc(E.timeLabel(e.endTime)) : '') : '') + (e.venue ? ' · ' + esc(e.venue) : '') + '</p>' +
      '<div class="row wrap small">' + UI.pill(e.categoryLabel) + '<span class="muted">' + (e.model === 'LEGACY' ? 'Earlier model · ' : '') + esc(e.enrolledCount) + ' enrolled' + (e.unresolvedCount ? ' · <b class="ev-warn">' + esc(e.unresolvedCount) + ' unresolved</b>' : '') + (e.organizerName ? ' · ' + esc(e.organizerName) : '') + '</span></div></div></a>';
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
    return '<div class="stack"><a class="muted small" href="' + BASE + '">← Events</a><h1>Create Event</h1>' + aiCard() + recentImports() +
      '<h2>Create by hand</h2>' + eventForm(null, ev.meta, 'evCreate') + '</div>';
  }

  // ------------------------------------------------------------ v26bs: the AI importer (steps 1 to 3)
  var STEPS = ['Upload or paste', 'AI analysis', 'Review event information', 'Match players', 'Groups, teams and matches', 'Validate and approve', 'Create and enrol', 'Publish and notify'];
  var LIVE_STEPS = 8;      // the steps this update can do; the others arrive with their phase
  var UPDATE_STEPS = ['Upload or paste', 'AI analysis', 'Review event information', 'Match players', 'Groups, teams and matches', 'Accept or reject each change'];      // v26by: a revised document
  function stepper(at, kind) {
    var steps = kind === 'UPDATE' ? UPDATE_STEPS : STEPS, live = kind === 'UPDATE' ? UPDATE_STEPS.length : LIVE_STEPS;
    return '<ol class="ev-steps" aria-label="Import steps">' + steps.map(function (x, i) {
      var n = i + 1, cls = n < at ? 'done' : n === at ? 'now' : n > live ? 'later' : '';
      return '<li class="' + cls + '"' + (n === at ? ' aria-current="step"' : '') + '><span>' + n + '</span>' + esc(x) + '</li>';
    }).join('') + '</ol>';
  }
  function aiCard(eventId) {
    var a = ev.ai, n = a.text.length;
    return '<section class="card stack-s ev-ai">' + (eventId ? '<h3>Update from a revised document</h3>' +
      '<p class="muted">Upload or paste the revised instructions for this event. The AI reads them the same way, then the app compares them with the event as it is now and lists every difference (players, groups, rankings, partnerships, matches, times, courts, event information). You accept or reject each one; nothing changes until you apply.</p>' :
      '<h3>Create with AI</h3><p class="muted">Upload a Markdown (.md) file or paste the event instructions. The AI copies what the document states: event details, groups, players, teams and matches. It never adds anything the document does not say, and it lists what is missing. Nothing is saved as an event until you approve it.</p>' +
      stepper(a.busy ? 2 : 1)) +
      '<label class="field"><span>Upload document</span><input class="input" type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" data-change="ev-ai-file" aria-label="Upload a Markdown event document"' + (a.busy ? ' disabled' : '') + '></label>' +
      (a.fileName ? '<p class="muted small">Loaded: ' + esc(a.fileName) + '</p>' : '') +
      '<label class="field"><span>Or paste the event instructions</span><textarea class="input mono" rows="10" maxlength="' + MAX_CHARS + '" id="ev-ai-text" data-input="ev-ai-text" placeholder="# Ladies Night Americano&#10;Date: Friday 12 December, 7pm to 10pm&#10;Venue: …&#10;Group A: …"' + (a.busy ? ' disabled' : '') + '>' + esc(a.text) + '</textarea>' +
      '<small class="muted"><span id="ev-ai-count">' + esc(n.toLocaleString()) + '</span> / ' + esc(MAX_CHARS.toLocaleString()) + ' characters. .md, .markdown or .txt, 200 KB at most.</small></label>' +
      '<div class="row wrap"><button class="btn gold" data-act="ev-ai-analyze"' + (eventId ? ' data-event="' + esc(eventId) + '"' : '') + (a.busy ? ' disabled' : '') + '>' + (a.busy ? 'Analyzing…' : 'Analyze with AI') + '</button>' +
      (a.text && !a.busy ? '<button class="btn ghost" data-act="ev-ai-clear">Clear</button>' : '') + '</div>' +
      (a.busy ? '<div class="banner" role="status" aria-live="polite"><b>The AI is reading the document.</b> This can take a minute or two for a long document. Every name, date and time it finds is then checked against the document.</div>' : '') +
      '</section>';
  }
  var IMP_CLS = { READY: 'gold', APPLIED: 'ok', DISCARDED: '', FAILED: 'bad' }, IMP_LABEL = { READY: 'Ready for review', APPLIED: 'Event created', DISCARDED: 'Discarded', FAILED: 'Failed' };
  function impLabel(x) { return x.kind === 'UPDATE' && x.status === 'APPLIED' ? 'Changes applied' : IMP_LABEL[x.status] || x.status; }
  function loadImports(force) {
    if ((ev.imports && !force) || ev.loading.imports) return ev.imports;
    ev.loading.imports = true;
    call('events/import/list').then(function (r) { ev.loading.imports = false; ev.imports = r && r.ok ? r : { error: (r && r.error) || 'Could not load the imports.' }; rerender(); });
    return ev.imports;
  }
  function recentImports() {
    var r = loadImports();
    if (!r || r.error || !r.imports.length) return '';
    return '<section class="card flat"><h3 class="pad-s">Recent AI imports</h3>' + r.imports.slice(0, 10).map(function (x) {
      var c = x.counts || {};
      return '<a class="pick" href="' + esc(BASE + '/import/' + encodeURIComponent(x.id)) + '"><span class="grow"><b>' + esc(x.name || x.fileName || 'Pasted text') + '</b><br><span class="muted small">' + esc(when(x.createdAt)) +
        (x.createdByName && isAdmin() ? ' · ' + esc(x.createdByName) : '') + (x.status === 'FAILED' ? ' · ' + esc(x.error) : ' · ' + esc(c.players || 0) + ' player' + (c.players === 1 ? '' : 's') + ', ' + esc(c.matches || 0) + ' match' + (c.matches === 1 ? '' : 'es')) + '</span></span>' + (x.kind === 'UPDATE' ? UI.pill('Update', '') + ' ' : '') + (x.status === 'READY' && x.approved ? UI.pill('Approved', 'ok') + ' ' : '') + UI.pill(impLabel(x), IMP_CLS[x.status] || '') + '</a>';
    }).join('') + '</section>';
  }
  function loadImport(id, force) {
    if ((ev.imp[id] && !force) || ev.loading['i' + id]) return ev.imp[id];
    ev.loading['i' + id] = true;
    call('events/import/get', { importId: id }).then(function (r) { ev.loading['i' + id] = false; ev.imp[id] = r && r.ok ? r : { error: (r && r.error) || 'Could not load the import.' }; rerender(); });
    return ev.imp[id];
  }
  function fieldShown(k, v) {
    if (v == null || v === '') return '';
    if (k === 'format') { var f = (ev.meta && ev.meta.formats || []).filter(function (x) { return x.key === v; })[0]; return f ? f.label : v; }
    if (k === 'category') { var c = (ev.meta && ev.meta.categories || []).filter(function (x) { return x.key === v; })[0]; return c ? c.label : v; }
    if (k === 'eventDate' || k === 'endDate') return day(v);
    if (k === 'registrationDeadline') return day(String(v).slice(0, 10)) + (String(v).length > 10 ? ' ' + E.timeLabel(String(v).slice(11)) : '');
    if (k === 'startTime' || k === 'endTime') return E.timeLabel(v);
    return String(v);
  }
  var FIELD_ORDER = ['name', 'description', 'format', 'category', 'eventDate', 'endDate', 'startTime', 'endTime', 'venue', 'playersCount', 'maxPlayers', 'courtsCount', 'teamsCount', 'maxTeams', 'groupsCount', 'registrationDeadline', 'matchMinutes', 'matchFormat', 'scoringRules', 'rankingSystem', 'rules', 'specialInstructions', 'notes'];
  var NEEDED = ['name', 'format', 'eventDate', 'startTime', 'venue'];
  function list(items, fn) { return '<ul class="ev-list">' + items.map(function (x) { return '<li>' + fn(x) + '</li>'; }).join('') + '</ul>'; }
  function table(head, rows) { return '<div class="table-wrap"><table class="table ev-table"><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>'; }
  function td(v) { return '<td>' + esc(v == null ? '' : v) + '</td>'; }
  function section(title, count, body, open) { return '<details class="card ev-section"' + (open ? ' open' : '') + '><summary><b>' + esc(title) + '</b> <span class="badge">' + esc(count) + '</span></summary>' + body + '</details>'; }
  function importPage(id) {
    var r = loadImport(id);
    var back = '<a class="muted small" href="' + BASE + '/new">← Create Event</a>';
    if (!r) return '<div class="stack">' + back + loading() + '</div>';
    if (r.error) return '<div class="stack">' + back + errorBox(r.error) + '</div>';
    var x = r.import, d = x.draft || {}, rep = x.report || {}, labels = r.fieldLabels || {}, evt = d.event || {}, quotes = d.quotes || {};
    var errs = {}; (rep.fieldErrors || []).forEach(function (e) { errs[e.field] = e.message; });
    var upd = x.kind === 'UPDATE';
    if (upd) back = '<a class="muted small" href="' + esc(BASE + '/' + encodeURIComponent(x.eventId) + '?tab=assistant') + '">← The event</a>';
    var head = '<div class="row between wrap"><div><h1>' + (upd ? 'Revised document: ' : '') + esc(evt.name || 'AI import') + '</h1><p class="muted small">' + esc(x.fileName ? 'File ' + x.fileName : 'Pasted text') + ' · ' + esc((x.chars || 0).toLocaleString()) + ' characters · ' + esc(when(x.createdAt)) + (x.model ? ' · ' + esc(x.model) : '') + '</p></div>' + UI.pill(impLabel(x), IMP_CLS[x.status] || '') + '</div>';
    if (x.status === 'FAILED') return '<div class="stack">' + back + head + errorBox(x.error || 'The analysis failed.') + docSection(x) + '</div>';
    var missing = rep.missing || [], dropped = rep.dropped || [], warnings = rep.warnings || [], c = rep.counts || {};
    var summary = '<section class="card row wrap ev-counts">' + [['Event details', c.fields], ['Players', c.players], ['Groups', c.groups], ['Teams', c.teams], ['Squads', c.squads], ['Matches', c.matches], ['Courts', c.courts]].map(function (k) {
      return '<div><b>' + esc(k[1] || 0) + '</b><span class="muted small">' + esc(k[0]) + '</span></div>'; }).join('') + '</section>';
    var banners = (upd ? '<div class="banner">This document updates an existing event. After matching the players and checking the structure, you review every change it would make.</div>' : '') + (x.status === 'APPLIED' && x.eventId && !upd ? '<div class="banner ok">This import created an event. <a href="' + esc(BASE + '/' + encodeURIComponent(x.eventId)) + '">Open the event</a></div>' : '') + (missing.length ? '<div class="banner warn"><b>' + esc(missing.length) + ' thing' + (missing.length === 1 ? ' is' : 's are') + ' missing or unclear.</b> Nothing was guessed; see the list below.</div>' : '<div class="banner ok">The document states everything an event needs.</div>') +
      (dropped.length ? '<div class="banner bad"><b>' + esc(dropped.length) + ' item' + (dropped.length === 1 ? ' was' : 's were') + ' dropped</b> because the document does not say ' + (dropped.length === 1 ? 'it' : 'them') + '.</div>' : '');
    var rows = FIELD_ORDER.filter(function (k) { return k in evt || errs[k] || NEEDED.indexOf(k) >= 0; }).map(function (k) {
      var has = k in evt, st = errs[k] ? UI.pill('Error', 'bad') : has ? UI.pill('OK', 'ok') : UI.pill('Missing', 'warn');
      return '<tr><th scope="row">' + esc(labels[k] || k) + '</th><td class="pre-wrap">' + (has ? esc(fieldShown(k, evt[k])) : '<i class="muted">' + esc(errs[k] || 'Not in the document') + '</i>') + '</td><td class="muted small">' + (quotes[k] ? '“' + esc(quotes[k]) + '”' : '') + '</td><td>' + st + '</td></tr>';
    });
    var info = '<section class="card stack-s"><h3>Event information</h3><p class="muted small">What the AI copied from the document, with the words it copied them from.</p>' + table(['Field', 'Value', 'From the document', 'Status'], rows) + '</section>';
    var miss = missing.length ? '<section class="card stack-s"><h3>Missing or unclear</h3>' + list(missing, function (m) { return '<b>' + esc(m.what) + '</b>' + (m.detail ? ' <span class="muted">' + esc(m.detail) + '</span>' : '') + (m.by === 'CHECK' ? ' <span class="muted small">(found by the checks)</span>' : ''); }) + '</section>' : '';
    var drop = dropped.length ? '<section class="card stack-s"><h3>Not in the document (dropped)</h3><p class="muted small">The AI gave these, but the document does not state them, so they are not used.</p>' + list(dropped, function (m) { return '<b>' + esc(m.item) + '</b> <span class="muted">' + esc(m.reason) + '</span>'; }) + '</section>' : '';
    var warn = warnings.length ? '<section class="card stack-s"><h3>Check these</h3>' + list(warnings, function (m) { return (m.item ? '<b>' + esc(m.item) + '</b> ' : '') + '<span class="muted">' + esc(m.message) + '</span>'; }) + '</section>' : '';
    var groups = d.groups || [], players = d.players || [], teams = d.teams || [], squads = d.squads || [], matches = d.matches || [], courts = d.courts || [];
    var parts = '' +
      (players.length ? section('Players in the document', players.length, '<p class="muted small">Names exactly as written. The next step matches them with player accounts.</p>' + table(['Name', 'Group', 'Team', 'Ranking', 'Level'], players.map(function (p) { return '<tr>' + td(p.name) + td(p.group) + td(p.team) + td(p.ranking) + td(p.level) + '</tr>'; }))) : '') +
      (groups.length ? section('Groups', groups.length, list(groups, function (g) { var n = players.filter(function (p) { return p.group === g.name; }).length; return '<b>' + esc(g.name) + '</b> <span class="muted small">' + esc(n) + ' player' + (n === 1 ? '' : 's') + '</span>'; })) : '') +
      (teams.length ? section('Teams', teams.length, table(['Team', 'Group', 'Players'], teams.map(function (t) { return '<tr>' + td(t.name) + td(t.group) + td(t.players.join(' & ')) + '</tr>'; }))) : '') +
      (squads.length ? section('Squads', squads.length, table(['Squad', 'Captain', 'Players'], squads.map(function (q) { return '<tr>' + td(q.name) + td(q.captain) + td(q.players.join(', ')) + '</tr>'; }))) : '') +
      (matches.length ? section('Matches', matches.length, table(['#', 'Round / group', 'Side 1', 'Side 2', 'Court', 'Date', 'Time'], matches.map(function (m) {
        return '<tr>' + td(m.number) + td([m.round, m.group].filter(Boolean).join(' · ')) + td(m.side1.join(' & ')) + td(m.side2.join(' & ')) + td(m.court) + td(m.date ? day(m.date) : '') + td(m.start ? E.timeLabel(m.start) + (m.end ? '–' + E.timeLabel(m.end) : '') : '') + '</tr>';
      }))) : '') +
      (courts.length ? section('Courts named', courts.length, list(courts, function (k) { return esc(k.name); })) : '');
    var kind = x.kind;
    if (UI.route.query.step === 'players') return '<div class="stack">' + back + head + stepper(4, kind) + playersStep(x, r) + '</div>';
    if (UI.route.query.step === 'structure') return '<div class="stack">' + back + head + stepper(5, kind) + structureStep(x) + '</div>';
    if (UI.route.query.step === 'changes' && upd) return '<div class="stack">' + back + head + stepper(6, kind) + changesStep(x) + '</div>';
    if (UI.route.query.step === 'validate') return '<div class="stack">' + back + head + stepper(6) + validateStep(x) + '</div>';
    if (UI.route.query.step === 'create') return '<div class="stack">' + back + head + stepper(7) + createStep(x) + '</div>';
    if (UI.route.query.step === 'publish' && !upd) return '<div class="stack">' + back + head + stepper(8) + publishStep(x) + '</div>';
    var ms = x.matching || {}, mc = ms.counts || {};
    var actions = x.status === 'READY' ? '<section class="card row wrap"><a class="btn" href="' + esc(BASE + '/import/' + encodeURIComponent(x.id) + '?step=players') + '">Next: match players' + (ms.total ? ' (' + esc(ms.total) + ')' : '') + '</a><button class="btn ghost danger" data-act="ev-imp-discard" data-id="' + esc(x.id) + '">Discard import</button>' +
      '<span class="muted small">' + (ms.total ? esc(mc.MATCHED || 0) + ' matched, ' + esc(ms.needsYou || 0) + ' to confirm, ' + esc(mc.NOT_FOUND || 0) + ' not found. ' : '') + (upd ? 'Nothing changes until you accept changes and apply them (step 6).' : 'Nothing is created until you approve the preview and create the event (steps 6 and 7).') + '</span></section>' :
      upd && x.status === 'APPLIED' ? '<section class="card row wrap"><a class="btn" href="' + esc(BASE + '/import/' + encodeURIComponent(x.id) + '?step=changes') + '">See the changes that were applied</a></section>' : '';
    return '<div class="stack">' + back + head + stepper(3, kind) + summary + banners + info + miss + drop + warn + parts + docSection(x) + actions + '</div>';
  }

  // ------------------------------------------------------------ v26bt: step 4, match the names with player accounts
  var REF_CLS = { MATCHED: 'ok', POSSIBLE: 'warn', NOT_FOUND: 'bad', DUPLICATE: '' };
  var REF_FILTERS = [['all', 'All'], ['POSSIBLE', 'Needs you'], ['MATCHED', 'Matched'], ['NOT_FOUND', 'Not found'], ['DUPLICATE', 'Duplicates']];
  function who(c) { return c ? '<b>' + esc(c.name) + '</b> <span class="muted small">' + esc([c.username ? '@' + c.username : '', c.level ? 'Level ' + c.level : '', c.role && c.role !== 'player' ? c.role : ''].filter(Boolean).join(' · ')) + '</span>' : ''; }
  function playersStep(x, r) {
    var people = (x.draft && x.draft.people) || [], ms = x.matching || { counts: {} }, mc = ms.counts || {}, ro = x.status !== 'READY';
    var hows = r.howLabels || {}, labels = r.statusLabels || { MATCHED: 'Matched', POSSIBLE: 'Possible Match', NOT_FOUND: 'Not Found', DUPLICATE: 'Duplicate Reference' };
    var f = REF_FILTERS.some(function (k) { return k[0] === UI.route.query.f; }) ? UI.route.query.f : 'all';
    var href = BASE + '/import/' + encodeURIComponent(x.id) + '?step=players';
    var byId = {}; people.forEach(function (p) { byId[p.id] = p; });
    var tabs = '<div class="st-tabs" role="tablist" aria-label="Filter names">' + REF_FILTERS.map(function (k) {
      var n = k[0] === 'all' ? people.length : (mc[k[0]] || 0);
      return '<a role="tab" href="' + esc(href + (k[0] === 'all' ? '' : '&f=' + k[0])) + '" aria-selected="' + (k[0] === f) + '">' + esc(k[1]) + ' <span class="badge">' + esc(n) + '</span></a>';
    }).join('') + '</div>';
    var banner = !people.length ? '<div class="banner">The document names no players.</div>'
      : ms.needsYou ? '<div class="banner warn"><b>' + esc(ms.needsYou) + ' name' + (ms.needsYou === 1 ? ' needs' : 's need') + ' you.</b> Confirm the right account, pick another, or leave the name unassigned.</div>'
      : '<div class="banner ok"><b>Every name is dealt with.</b>' + (mc.NOT_FOUND ? ' ' + esc(mc.NOT_FOUND) + ' stay unassigned: they keep their name from the document and are not enrolled.' : '') + '</div>';
    var test = '<label class="row small"><span class="switch"><input type="checkbox" data-change="ev-imp-test" data-id="' + esc(x.id) + '"' + (x.draft && x.draft.isTest ? ' checked' : '') + (ro ? ' disabled' : '') + '><i></i></span><span>Test event: match test players only (changing this matches every name again)</span></label>';
    var rows = people.filter(function (p) { return f === 'all' || p.status === f; }).map(function (p) {
      var cur = (p.candidates || []).filter(function (c) { return c.id === p.playerId; })[0];
      var acct = p.status === 'DUPLICATE' ? who(cur) + '<br><span class="muted small">Same account as “' + esc((byId[p.duplicateOf] || {}).name || '') + '”. Enrolled once.</span>'
        : p.status === 'MATCHED' ? who(cur) + '<br><span class="muted small">' + esc(p.decided === 'ADMIN' ? (p.kind === 'MANUAL' ? 'Picked by you' : 'Confirmed by you') : 'Found by ' + (hows[p.how] || p.how)) + '</span>'
        : p.status === 'POSSIBLE' ? '<div class="stack-s">' + (p.candidates || []).map(function (c) {
            return '<div class="row wrap">' + (ro ? '' : '<button class="btn small" data-act="ev-ref" data-id="' + esc(x.id) + '" data-ref="' + esc(p.id) + '" data-player="' + esc(c.id) + '">Use</button>') + '<span>' + who(c) + ' <span class="muted small">(' + esc(hows[c.how] || c.how) + ')</span></span></div>';
          }).join('') + '</div>'
        : '<i class="muted">' + esc(p.decided === 'ADMIN' ? 'Left unassigned by you' : 'No account found') + '</i>';
      var ops = ro ? '' : '<div class="ev-ops">' + '<button class="btn ghost small" data-act="ev-pick-open" data-ref="' + esc(p.id) + '">' + (p.playerId ? 'Change' : 'Pick account') + '</button>' +
        (p.status !== 'NOT_FOUND' ? '<button class="btn ghost small" data-act="ev-ref" data-id="' + esc(x.id) + '" data-ref="' + esc(p.id) + '" data-op="unassign">Leave unassigned</button>' : '') +
        (p.decided === 'ADMIN' ? '<button class="btn ghost small" data-act="ev-ref" data-id="' + esc(x.id) + '" data-ref="' + esc(p.id) + '" data-op="reset">Undo</button>' : '') + '</div>';
      var extra = (p.spellings || []).filter(function (n) { return n !== p.name; });
      return '<tr><td><b>' + esc(p.name) + '</b>' + (extra.length ? '<br><span class="muted small">Also written: ' + esc(extra.join(', ')) + '</span>' : '') + '<br><span class="muted small">' + esc((p.where || []).join(' · ')) + '</span></td><td>' + UI.pill(labels[p.status] || p.status, REF_CLS[p.status] || '') + '</td><td>' + acct + '</td><td>' + ops + '</td></tr>' +
        (ev.pick && ev.pick.importId === x.id && ev.pick.refId === p.id ? '<tr><td colspan="4">' + pickerHtml(x, p) + '</td></tr>' : '');
    });
    var tableHtml = rows.length ? '<section class="card">' + table(['Name in the document', 'Status', 'Account', ''], rows) + '</section>' : UI.empty('Nothing here', 'No name has this status.');
    var nav = '<section class="card row wrap"><a class="btn ghost" href="' + esc(BASE + '/import/' + encodeURIComponent(x.id)) + '">← Event information</a><a class="btn" href="' + esc(BASE + '/import/' + encodeURIComponent(x.id) + '?step=structure') + '">Next: groups, teams and matches</a>' +
      '<span class="muted small">No account is ever created here. Names that stay unassigned are kept on the event\'s unresolved list.</span></section>';
    return '<section class="card stack-s"><h3>Match players</h3><p class="muted small">Each name in the document is compared with approved, active player accounts: exact full name, then username, then the same name in another order or without accents, then small spelling differences.</p>' + test + '</section>' +
      banner + tabs + tableHtml + nav;
  }
  // ------------------------------------------------------------ v26bu: step 5, the event structure
  function loadStructure(id, force) {
    ev.str = ev.str || {};
    if ((ev.str[id] && !force) || ev.loading['s' + id]) return ev.str[id];
    ev.loading['s' + id] = true;
    call('events/import/structure', { importId: id }).then(function (r) { ev.loading['s' + id] = false; ev.str[id] = r && r.ok ? r : { error: (r && r.error) || 'Could not build the structure.' }; rerender(); });
    return ev.str[id];
  }
  // the plan's names, teams, sides and groups as HTML (steps 5 and 6)
  function planView(x, pl) {
    var refs = {}; ((x.draft && x.draft.people) || []).forEach(function (p) { refs[p.id] = p; });
    var personHtml = function (refId) { var p = refs[refId]; if (!p) return '<i class="muted">?</i>'; return p.playerId && (p.status === 'MATCHED' || p.status === 'DUPLICATE') ? esc(p.name) : '<span class="ev-bad" title="No account yet">' + esc(p.name) + '</span>'; };
    var teamByKey = {}; pl.teams.forEach(function (tm) { teamByKey[tm.key] = tm; });
    var teamHtml = function (tm) { return tm ? (tm.name ? '<b>' + esc(tm.name) + '</b> ' : '') + tm.refIds.map(personHtml).join(' & ') : ''; };
    var sideHtml = function (sd) { return sd.team ? teamHtml(teamByKey[sd.team.key] || sd.team) : sd.refs.map(personHtml).join(' & '); };
    var groupsHtml = function (open) { return pl.groups.length ? section('Groups', pl.groups.length, '<div class="grid ev-grid">' + pl.groups.map(function (g) {
      return '<div class="card flat stack-s"><h4>' + esc(g.name) + '</h4>' + (g.pool ? '<p class="muted small">' + esc(g.pool) + '</p>' : '') + (g.captainRef ? '<p class="small">Captain: ' + personHtml(g.captainRef) + '</p>' : '') +
        (g.entries.length ? '<ul class="ev-list">' + g.entries.map(function (e) { return '<li>' + personHtml(e.refId) + '</li>'; }).join('') + '</ul>' : '<p class="muted small">Nobody in this group.</p>') + '</div>';
    }).join('') + '</div>', open) : ''; };
    return { personHtml: personHtml, teamHtml: teamHtml, sideHtml: sideHtml, groupsHtml: groupsHtml };
  }
  function structureStep(x) {
    var r = loadStructure(x.id);
    if (!r) return loading();
    if (r.error) return errorBox(r.error);
    var pl = r.plan, ro = r.status !== 'READY', c = pl.counts, how = r.courtHow || {};
    var upd = x.kind === 'UPDATE';
    var nav = '<section class="card row wrap"><a class="btn ghost" href="' + esc(BASE + '/import/' + encodeURIComponent(x.id) + '?step=players') + '">← Match players</a><a class="btn" href="' + esc(BASE + '/import/' + encodeURIComponent(x.id) + (upd ? '?step=changes' : '?step=validate')) + '">' + (upd ? 'Next: review the changes' : 'Next: validate and approve') + '</a>' +
      '<span class="muted small">Only what the document states is arranged here; nothing is added. Nothing is saved until you approve and create the event.</span></section>';
    var top = '<section class="card stack-s"><h3>Event structure</h3><p class="muted small">How the app will store this event: groups of players, and matches between two groups, each side a pair from its group. Groups are ranked, never players. No tournament is made and no ranking changes.</p>' +
      UI.kv('Kind', esc(pl.kindLabel)) +
      '<div class="row wrap ev-counts">' + [['Groups', c.groups], ['Matches', c.matches]].concat(c.knockouts ? [['Knockout matches', c.knockouts]] : []).concat([['Courts', c.courts], ['Players', c.players]]).map(function (k) { return '<div><b>' + esc(k[1] == null ? 0 : k[1]) + '</b><span class="muted small">' + esc(k[0]) + '</span></div>'; }).join('') + '</div></section>';
    var errs = pl.issues.filter(function (i) { return i.level === 'error'; }), warns = pl.issues.filter(function (i) { return i.level !== 'error'; });
    var issues = (errs.length ? '<section class="card stack-s"><h3>To fix <span class="badge">' + esc(errs.length) + '</span></h3>' + list(errs, function (i) { return '<b class="ev-bad">' + esc(i.item) + '</b> ' + esc(i.message); }) + '</section>' : '<div class="banner ok">Nothing blocks this structure.</div>') +
      (warns.length ? '<section class="card stack-s"><h3>Check these <span class="badge">' + esc(warns.length) + '</span></h3>' + list(warns, function (i) { return '<b>' + esc(i.item) + '</b> <span class="muted">' + esc(i.message) + '</span>'; }) + '</section>' : '');
    var courts = pl.courts.length ? '<section class="card stack-s"><h3>Courts</h3>' + table(['In the document', 'App court', ''], pl.courts.map(function (k) {
      var sel = '<select class="input" data-change="ev-court" data-id="' + esc(x.id) + '" data-name="' + esc(k.name) + '"' + (ro ? ' disabled' : '') + ' aria-label="App court for ' + esc(k.name) + '"><option value="">' + (k.how === 'NONE' ? 'No court' : 'Choose a court') + '</option>' +
        r.courts.map(function (o) { return '<option value="' + esc(o.id) + '"' + (o.id === k.courtId ? ' selected' : '') + '>' + esc(o.name) + '</option>'; }).join('') + '</select>';
      return '<tr>' + td(k.name) + '<td>' + sel + '</td><td class="muted small">' + esc(how[k.how] || k.how) + '</td></tr>';
    })) + '</section>' : '';
    var pv = planView(x, pl), personHtml = pv.personHtml, teamHtml = pv.teamHtml, sideHtml = pv.sideHtml, groups = pv.groupsHtml(true);
    var teams = pl.teams.length && pl.kind !== 'PAIRS' ? section('Teams', pl.teams.length, table(['Team', 'Players', 'Group', 'From'], pl.teams.map(function (tm) { return '<tr>' + td(tm.name || '—') + '<td>' + tm.refIds.map(personHtml).join(' & ') + '</td>' + td(tm.group) + td(tm.source === 'document' ? 'named in the document' : 'a pair in the matches') + '</tr>'; }))) : '';
    var squads = pl.squads.length ? section('Squads', pl.squads.length, table(['Squad', 'Captain', 'Players'], pl.squads.map(function (q) { return '<tr>' + td(q.name) + '<td>' + (q.captainRef ? personHtml(q.captainRef) : '') + '</td><td>' + q.refIds.map(personHtml).join(', ') + '</td></tr>'; }))) : '';
    var cname = {}; r.courts.forEach(function (o) { cname[o.id] = o.name; });
    var matches = pl.matches.length ? section('Matches', pl.matches.length, table(['#', 'Groups / round', 'Pair 1', 'Pair 2', 'Date', 'Time', 'Court'], pl.matches.map(function (m) {
      return '<tr>' + td(m.number) + td([(m.groupAName || '?') + ' v ' + (m.groupBName || '?'), m.round ? 'Round ' + m.round : ''].filter(Boolean).join(' · ')) + '<td>' + sideHtml(m.home) + '</td><td>' + sideHtml(m.away) + '</td>' + td(m.date ? day(m.date) : '') +
        td(m.time ? E.timeLabel(m.time) + (m.endTime ? '–' + E.timeLabel(m.endTime) : '') : '') + '<td>' + (m.courtId ? esc(cname[m.courtId] || m.court) : m.court ? '<span class="ev-bad">' + esc(m.court) + '</span>' : '') + '</td></tr>';
    })), true) : '';
    // 26ct: knockout matches: each side is a position the app fills once the flight (or the earlier match) is finished
    var kos = (pl.knockouts || []).length ? section('Knockout matches', pl.knockouts.length, '<p class="muted small">The pairs are filled in by the app: a flight place once every match of that flight is confirmed, a winner once that match is confirmed.</p>' +
      table(['#', 'Bracket', 'Side 1', 'Side 2', 'Date', 'Time', 'Court'], pl.knockouts.map(function (k) {
        return '<tr>' + td(k.number) + td([k.bracket, k.round].filter(Boolean).join(' · ')) + td(k.textA) + td(k.textB) + td(k.date ? day(k.date) : '') +
          td(k.time ? E.timeLabel(k.time) + (k.endTime ? '–' + E.timeLabel(k.endTime) : '') : '') + '<td>' + (k.courtId ? esc(cname[k.courtId] || k.court) : k.court ? '<span class="ev-bad">' + esc(k.court) + '</span>' : '') + '</td></tr>';
      })), true) : '';
    return top + issues + courts + groups + teams + squads + matches + kos + '<p class="muted small">Names in <span class="ev-bad">red</span> have no account yet; match them in step 4.</p>' + nav;
  }
  C['ev-court'] = function (el) {
    var id = el.dataset.id, cur = ev.imp[id] && ev.imp[id].import, st = ev.str && ev.str[id];
    if (!cur || !st) return;
    el.disabled = true;
    call('events/import/court', { importId: id, draftHash: st.draftHash, name: el.dataset.name, courtId: el.value }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { if (r && r.conflict) { loadImport(id, true); loadStructure(id, true); } return showErrors(r || {}); }
      st.plan = r.plan; st.draftHash = r.draftHash; cur.draftHash = r.draftHash; if (ev.val) delete ev.val[id]; UI.toast('Court saved.'); rerender();
    });
  };

  // ------------------------------------------------------------ v26bv: step 6, validate, correct and approve
  function loadValidation(id, force) {
    ev.val = ev.val || {};
    if ((ev.val[id] && !force) || ev.loading['v' + id]) return ev.val[id];
    ev.loading['v' + id] = true;
    call('events/import/validate', { importId: id }).then(function (r) { ev.loading['v' + id] = false; ev.val[id] = r && r.ok ? r : { error: (r && r.error) || 'Could not check the import.' }; rerender(); });
    return ev.val[id];
  }
  function afterValidation(id, r) {
    if (!r || !r.ok) { if (r && r.conflict) { loadImport(id, true); loadValidation(id, true); } showErrors(r || {}); return false; }
    ev.val[id] = r; if (ev.str) delete ev.str[id];
    var cur = ev.imp[id] && ev.imp[id].import; if (cur) { cur.draftHash = r.draftHash; cur.draft = Object.assign({}, cur.draft || {}, { event: r.event }); }
    ev.imports = null; rerender(); return true;
  }
  var LEVELS = { error: ['To fix', 'bad'], warning: ['Check', 'warn'], info: ['Note', ''] };
  var EV_FORM = [['name', 'text'], ['format', 'enum'], ['category', 'enum'], ['eventDate', 'date'], ['endDate', 'date'], ['startTime', 'time'], ['endTime', 'time'], ['venue', 'text'],
    ['playersCount', 'num'], ['maxPlayers', 'num'], ['groupsCount', 'num'], ['teamsCount', 'num'], ['maxTeams', 'num'], ['courtsCount', 'num'], ['matchMinutes', 'num'], ['registrationDeadline', 'text'],
    ['description', 'long'], ['matchFormat', 'long'], ['scoringRules', 'long'], ['rankingSystem', 'long'], ['rules', 'long'], ['specialInstructions', 'long'], ['notes', 'long']];
  function eventFixForm(x, r, ro) {
    var e = r.event || {}, lab = r.fieldLabels || {}, meta = ev.meta || {};
    var opts = function (list, cur) { return '<option value="">Not set</option>' + UI.options((list || []).map(function (o) { return [o.key, o.label]; }), cur || ''); };
    var fields = EV_FORM.map(function (f) {
      var k = f[0], v = e[k] == null ? '' : e[k], name = (lab[k] || k) + (r.edited && r.edited[k] ? ' (corrected)' : ''), h;
      if (f[1] === 'enum') h = '<select class="input" name="' + k + '">' + opts(k === 'format' ? meta.formats : meta.categories, v) + '</select>';
      else if (f[1] === 'long') return field(name, area(k, v, 2, 8000), true);
      else h = input(k, v, f[1] === 'num' ? 'number' : f[1] === 'date' ? 'date' : f[1] === 'time' ? 'time' : 'text', f[1] === 'num' ? ' min="0" step="1"' : '');
      return field(name, h, false, k === 'matchMinutes' ? 'Used for the clash checks (60 when not set).' : k === 'registrationDeadline' ? 'YYYY-MM-DD, or YYYY-MM-DDTHH:MM' : '');
    }).join('');
    return '<details class="card ev-section"' + (ev.fixOpen === x.id ? ' open' : '') + '><summary><b>Correct the event information</b></summary>' +
      '<p class="muted small">Your corrections are kept with the import and logged. The document itself is never changed.</p>' +
      '<form class="form-grid" data-form="evFixEvent" data-id="' + esc(x.id) + '">' + fields + (ro ? '' : '<div class="row full"><button class="btn" type="submit">Save corrections</button></div>') + '</form></details>';
  }
  function matchEditRow(x, r, m) {
    var pl = r.plan, names = [], seen = {};
    pl.courts.map(function (c) { return c.name; }).concat(r.courts.map(function (c) { return c.name; })).forEach(function (n) { var k = n.toLowerCase(); if (!seen[k]) { seen[k] = 1; names.push(n); } });
    var court = '<select class="input" name="court"><option value="">No court</option>' + names.map(function (n) { return '<option' + (n.toLowerCase() === String(m.court || '').toLowerCase() ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>';
    var group = '<select class="input" name="group"><option value="">No group</option>' + pl.groups.map(function (g) { return '<option' + (g.name === m.group ? ' selected' : '') + '>' + esc(g.name) + '</option>'; }).join('') + '</select>';
    return '<tr><td colspan="8"><form class="form-grid" data-form="evFixMatch" data-id="' + esc(x.id) + '" data-index="' + esc(m.index) + '">' +
      field('Match number', input('number', m.number)) + field('Group', group) + field('Date', input('date', m.date, 'date')) + field('Start', input('start', m.time, 'time')) + field('End', input('end', m.endTime, 'time')) + field('Court', court) +
      '<div class="row wrap full"><button class="btn small" type="submit">Save match</button><button class="btn small ghost danger" type="button" data-act="ev-mt-remove" data-id="' + esc(x.id) + '" data-index="' + esc(m.index) + '">Remove this match</button><button class="btn small ghost" type="button" data-act="ev-mt-close">Cancel</button></div></form></td></tr>';
  }
  function validateStep(x) {
    var r = loadValidation(x.id);
    if (!r) return loading();
    if (r.error) return errorBox(r.error);
    var v = r.validation, o = v.overview, pl = r.plan, ro = r.status !== 'READY', ap = r.approval;
    var acks = ev.acks[x.id] = ev.acks[x.id] || {};
    if (ap && ap.current && !acks._seeded) { (ap.warnings || []).forEach(function (k) { acks[k] = true; }); acks._seeded = true; }
    var pv = planView(x, pl), cname = {}; r.courts.forEach(function (c) { cname[c.id] = c.name; });
    var base = BASE + '/import/' + encodeURIComponent(x.id);

    var overview = '<section class="card stack-s"><h3>Event overview</h3>' +
      UI.kv('Event', esc(o.name || '—')) + UI.kv('Date and location', esc(o.eventDate ? day(o.eventDate) : 'No date') + (o.endDate && o.endDate !== o.eventDate ? ' to ' + esc(day(o.endDate)) : '') + (o.startTime ? ' · ' + esc(E.timeLabel(o.startTime)) + (o.endTime ? '–' + esc(E.timeLabel(o.endTime)) : '') : '') + ' · ' + esc(o.venue || 'no location')) +
      UI.kv('Category and format', esc(o.categoryLabel || 'Category not set') + ' · ' + esc(o.formatLabel || 'Format not set') + ' · ' + esc(o.kindLabel)) +
      '<div class="row wrap ev-counts">' + [['Players', o.players], ['Enrolled', o.enrolled], ['Unresolved', o.unresolved], ['Groups', o.groups], ['Teams', o.teams], ['Matches', o.matches], ['Courts', o.courts]].map(function (k) { return '<div><b>' + esc(k[1]) + '</b><span class="muted small">' + esc(k[0]) + '</span></div>'; }).join('') + '</div></section>';

    var chips = '<div class="row wrap ev-checks">' + v.byCheck.map(function (c) { return '<span class="pill ' + (c.error ? 'bad' : c.warning ? 'warn' : 'ok') + '">' + esc(c.label) + (c.error ? ' · ' + esc(c.error) + ' to fix' : '') + (c.warning ? ' · ' + esc(c.warning) + ' to check' : '') + (c.error || c.warning ? '' : ' ✓') + '</span>'; }).join('') + '</div>';
    var fixLink = function (f) {
      if (!f || ro) return '';
      if (f.kind === 'players') return ' <a class="small" href="' + esc(base + '?step=players') + '">Match players</a>';
      if (f.kind === 'courts') return ' <a class="small" href="' + esc(base + '?step=structure') + '">Pick the court</a>';
      if (f.kind === 'match') return ' <button class="btn small ghost" data-act="ev-mt-edit" data-id="' + esc(x.id) + '" data-index="' + esc(f.index) + '">Correct the match</button>';
      if (f.kind === 'event') return ' <button class="btn small ghost" data-act="ev-fix-open" data-id="' + esc(x.id) + '">Correct</button>';
      return '';
    };
    var issueHtml = function (i) {
      var lv = LEVELS[i.level];
      var tick = i.level === 'warning' ? '<label class="choice ev-ack"><input type="checkbox" data-change="ev-ack" data-id="' + esc(x.id) + '" data-key="' + esc(i.key) + '"' + (acks[i.key] ? ' checked' : '') + (ro ? ' disabled' : '') + '><span>Checked</span></label>' : '';
      return '<li class="ev-issue">' + UI.pill(lv[0], lv[1]) + ' <b' + (i.level === 'error' ? ' class="ev-bad"' : '') + '>' + esc(i.item) + '</b> <span' + (i.level === 'info' ? ' class="muted"' : '') + '>' + esc(i.message) + '</span>' + fixLink(i.fix) + tick + '</li>';
    };
    var report = '<section class="card stack-s"><h3>Validation report</h3>' +
      '<p class="muted small">' + (v.counts.error ? esc(v.counts.error) + ' to fix (these block approval), ' : 'Nothing blocks approval. ') + esc(v.counts.warning) + ' to check, ' + esc(v.counts.info) + ' note' + (v.counts.info === 1 ? '' : 's') + '. ' +
      (v.minutesKnown ? 'Clashes use ' + esc(v.minutes) + '-minute matches.' : 'The match length is not set, so clashes assume ' + esc(v.minutes) + ' minutes unless a match has an end time.') + '</p>' + chips +
      (v.issues.length ? v.byCheck.filter(function (c) { return v.issues.some(function (i) { return i.check === c.check; }); }).map(function (c) {
        return '<h4>' + esc(c.label) + '</h4><ul class="ev-list">' + v.issues.filter(function (i) { return i.check === c.check; }).map(issueHtml).join('') + '</ul>';
      }).join('') : '<div class="banner ok">No problems found.</div>') + '</section>';

    var editing = ev.mtEdit && ev.mtEdit.id === x.id ? ev.mtEdit.index : -1;
    var schedule = pl.matches.length ? section('Match schedule', pl.matches.length, table(['Match', 'Group', 'Team 1', 'Team 2', 'Court', 'Date', 'Time', ''], pl.matches.map(function (m) {
      var row = '<tr' + (m.edited ? ' class="ev-edited"' : '') + '>' + td(m.number || m.label.replace(/^Match /, '')) + td(m.group) + '<td>' + pv.sideHtml(m.home) + '</td><td>' + pv.sideHtml(m.away) + '</td>' +
        '<td>' + (m.courtId ? esc(cname[m.courtId] || m.court) : m.court ? '<span class="ev-bad">' + esc(m.court) + '</span>' : '<span class="muted">—</span>') + '</td>' + td(m.date ? day(m.date) : '—') +
        td(m.time ? E.timeLabel(m.time) + (m.endTime ? '–' + E.timeLabel(m.endTime) : '') : '—') + '<td>' + (ro ? '' : '<button class="btn small ghost" data-act="ev-mt-edit" data-id="' + esc(x.id) + '" data-index="' + esc(m.index) + '">Edit</button>') + (m.edited ? ' <span class="muted small">corrected</span>' : '') + '</td></tr>';
      return row + (m.index === editing ? matchEditRow(x, r, m) : '');
    })) + ((pl.removed || []).length ? '<h4>Removed by you</h4><ul class="ev-list">' + pl.removed.map(function (m) {
      return '<li><s>' + esc(m.label) + ': ' + esc(m.side1.join(' & ')) + ' v ' + esc(m.side2.join(' & ')) + '</s>' + (ro ? '' : ' <button class="btn small ghost" data-act="ev-mt-restore" data-id="' + esc(x.id) + '" data-index="' + esc(m.index) + '">Put back</button>') + '</li>';
    }).join('') + '</ul>' : ''), true) : '';

    var unticked = v.issues.filter(function (i) { return i.level === 'warning' && !acks[i.key]; }).length;
    var approve;
    if (ro) approve = '<div class="banner">This import is ' + esc(String(r.status).toLowerCase()) + '.</div>';
    else if (ap && ap.current) approve = '<section class="card stack-s"><div class="banner ok">Approved by ' + esc(ap.byName || 'you') + ' on ' + esc(when(ap.at)) + (ap.warnings && ap.warnings.length ? ', with ' + esc(ap.warnings.length) + ' warning' + (ap.warnings.length === 1 ? '' : 's') + ' checked' : '') + '.</div>' +
      '<div class="row wrap"><a class="btn" href="' + esc(base + '?step=create') + '">Next: create the event and enrol players</a><span class="muted small">Any change to the import from now on cancels this approval.</span></div></section>';
    else approve = '<section class="card stack-s"><h3>Approve the preview</h3>' + (ap && !ap.current ? '<div class="banner warn">Approved earlier by ' + esc(ap.byName || 'someone') + ', but the import has changed since. Check it and approve again.</div>' : '') +
      '<p class="muted small">Approving confirms that this preview is what the event should be. ' + (isAdmin() ? '' : 'An admin still publishes the event. ') + 'Creating the event and enrolling the matched players is the next step.</p>' +
      '<div class="row wrap"><button class="btn" data-act="ev-approve" data-id="' + esc(x.id) + '"' + (v.counts.error || unticked ? ' disabled' : '') + '>Approve this preview</button><span class="muted small">' +
      (v.counts.error ? 'Fix the ' + esc(v.counts.error) + ' problem' + (v.counts.error === 1 ? '' : 's') + ' marked "To fix" first.' : unticked ? 'Tick each warning as checked first (' + esc(unticked) + ' left).' : 'Ready to approve.') + '</span></div></section>';

    var nav = '<section class="card row wrap"><a class="btn ghost" href="' + esc(base + '?step=structure') + '">← Groups, teams and matches</a><span class="muted small">Nothing is created until the next step.</span></section>';
    return overview + report + eventFixForm(x, r, ro) + schedule + pv.groupsHtml(false) + approve + nav;
  }
  C['ev-ack'] = function (el) { var a = ev.acks[el.dataset.id] = ev.acks[el.dataset.id] || {}; a[el.dataset.key] = el.checked; rerender(); };
  A['ev-fix-open'] = function (el) { ev.fixOpen = el.dataset.id; rerender(); };
  A['ev-mt-edit'] = function (el) { ev.mtEdit = { id: el.dataset.id, index: Number(el.dataset.index) }; rerender(); };
  A['ev-mt-close'] = function () { ev.mtEdit = null; rerender(); };
  function editImport(id, args, done) {
    var st = ev.val && ev.val[id]; if (!st) return;
    return call('events/import/edit', Object.assign({ importId: id, draftHash: st.draftHash }, args)).then(function (r) { if (afterValidation(id, r)) { if (done) done(); UI.toast('Correction saved.'); } });
  }
  F.evFixEvent = function (form, d) {
    var f = {};
    EV_FORM.forEach(function (x) { var k = x[0]; if (!(k in d)) return; if (x[1] === 'enum' && !d[k]) return; f[k] = x[1] === 'num' ? (d[k] === '' ? '' : Number(d[k])) : d[k]; });
    return editImport(form.dataset.id, { event: f }, function () { ev.fixOpen = form.dataset.id; });
  };
  F.evFixMatch = function (form, d) {
    return editImport(form.dataset.id, { match: { index: Number(form.dataset.index), number: d.number || '', group: d.group || '', date: d.date || '', start: d.start || '', end: d.end || '', court: d.court || '' } }, function () { ev.mtEdit = null; });
  };
  A['ev-mt-remove'] = function (el) {
    if (!window.confirm('Remove this match from the import? You can put it back.')) return;
    editImport(el.dataset.id, { match: { index: Number(el.dataset.index), remove: true } }, function () { ev.mtEdit = null; });
  };
  A['ev-mt-restore'] = function (el) { editImport(el.dataset.id, { match: { index: Number(el.dataset.index), restore: true } }); };
  A['ev-approve'] = function (el) {
    var id = el.dataset.id, st = ev.val && ev.val[id]; if (!st) return;
    var acks = ev.acks[id] || {};
    el.disabled = true;
    call('events/import/approve', { importId: id, draftHash: st.draftHash, acks: Object.keys(acks).filter(function (k) { return acks[k] === true; }) }).then(function (r) {
      el.disabled = false;
      if (afterValidation(id, r)) UI.toast('Preview approved.');
    });
  };

  // ------------------------------------------------------------ v26bw: step 7, create the event and enrol the matched players
  function createStep(x) {
    var base = BASE + '/import/' + encodeURIComponent(x.id);
    if (x.status === 'APPLIED' && x.eventId) return '<div class="banner ok">This import created the event.</div><section class="card row wrap"><a class="btn" href="' + esc(base + '?step=publish') + '">Next: publish and notify</a><a class="btn ghost" href="' + esc(BASE + '/' + encodeURIComponent(x.eventId)) + '">Open the event</a></section>';
    if (x.status !== 'READY') return '<div class="banner">This import is ' + esc(String(x.status).toLowerCase()) + '.</div>';
    var r = loadValidation(x.id);
    if (!r) return loading();
    if (r.error) return errorBox(r.error);
    var ap = r.approval, o = r.validation.overview, pl = r.plan, t = pl.tournament;
    if (!ap || !ap.current) return '<div class="banner warn">' + (ap ? 'The import changed after it was approved.' : 'The preview is not approved yet.') + ' Approve it in step 6 first.</div><section class="card row wrap"><a class="btn" href="' + esc(base + '?step=validate') + '">← Validate and approve</a></section>';
    var open = pl.players.filter(function (p) { return p.status !== 'ENROLLED'; });
    var items = ['A <b>Draft</b> event, "' + esc(o.name) + '" on ' + esc(o.eventDate ? day(o.eventDate) : 'no date') + '. Players do not see it until an admin publishes it.'];
    if (t) items.push('A hidden ' + esc(t.type === 'AMERICANO' ? 'Americano' : 'Group Stage') + ' tournament with ' + esc(o.groups) + ' group' + (o.groups === 1 ? '' : 's') + (pl.kind === 'FIXED' ? ', ' + esc(o.teams) + ' team' + (o.teams === 1 ? '' : 's') : '') + ' and ' + esc(o.matches) + ' match' + (o.matches === 1 ? '' : 'es') + ', with their dates, times and courts.');
    if (pl.squads.length) items.push(esc(pl.squads.length) + ' squad' + (pl.squads.length === 1 ? '' : 's') + '.');
    items.push('<b>' + esc(o.enrolled) + '</b> matched player' + (o.enrolled === 1 ? '' : 's') + ' enrolled' + (t ? ' in the event and its tournament' : '') + ', with their group' + (pl.kind === 'FIXED' ? ', team' : '') + ' and ranking. Nobody has to register again.');
    if (open.length) items.push(esc(open.length) + ' name' + (open.length === 1 ? '' : 's') + ' kept on the unresolved list, not enrolled: ' + esc(open.map(function (p) { return p.name; }).join(', ')) + '.');
    return '<section class="card stack-s"><h3>Create the event</h3><p class="muted small">Approved by ' + esc(ap.byName || 'you') + ' on ' + esc(when(ap.at)) + '. This creates, in one step:</p>' + list(items, function (h) { return h; }) +
      '<div class="row wrap"><button class="btn" data-act="ev-create" data-id="' + esc(x.id) + '">Create the event and enrol ' + esc(o.enrolled) + ' player' + (o.enrolled === 1 ? '' : 's') + '</button><span class="muted small">' + (isAdmin() ? 'You publish it from the event page when it is ready.' : 'Then send it to an admin for approval from the event page.') + '</span></div></section>' +
      '<section class="card row wrap"><a class="btn ghost" href="' + esc(base + '?step=validate') + '">← Validate and approve</a></section>';
  }
  A['ev-create'] = function (el) {
    var id = el.dataset.id, cur = ev.imp[id] && ev.imp[id].import; if (!cur) return;
    if (!window.confirm('Create the event and enrol the matched players now?')) return;
    el.disabled = true;
    call('events/import/create', { importId: id, draftHash: cur.draftHash }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { if (r && (r.needsApproval || r.conflict)) { loadImport(id, true); loadValidation(id, true); } return showErrors(r || {}); }
      dropCache(); delete ev.imp[id]; if (ev.val) delete ev.val[id]; ev.imports = null;
      UI.toast(r.duplicate ? 'This import had already created the event.' : 'Event created. ' + r.totals.enrolled + ' player' + (r.totals.enrolled === 1 ? '' : 's') + ' enrolled.');
      ev.imp[id] = null; UI.go(BASE + '/import/' + encodeURIComponent(id) + '?step=publish');      // v26bz: step 8
    });
  };

  // ------------------------------------------------------------ v26by: step 6 of a revised document, accept or reject each change
  function loadChanges(id, force) {
    ev.chg = ev.chg || {};
    if ((ev.chg[id] && !force) || ev.loading['c' + id]) return ev.chg[id];
    ev.loading['c' + id] = true;
    call('events/import/changes', { importId: id }).then(function (r) { ev.loading['c' + id] = false; ev.chg[id] = r && r.ok ? r : { error: (r && r.error) || 'Could not compare the document with the event.' }; rerender(); });
    return ev.chg[id];
  }
  function changesStep(x) {
    var r = loadChanges(x.id), base = BASE + '/import/' + encodeURIComponent(x.id);
    if (!r) return loading();
    if (r.error) return errorBox(r.error);
    var navBack = '<section class="card row wrap"><a class="btn ghost" href="' + esc(base + '?step=structure') + '">← Groups, teams and matches</a></section>';
    if (r.status === 'APPLIED' && r.applied) {
      var ap = r.applied;
      return '<div class="banner ok">These changes were applied to the event.</div>' +
        '<section class="card stack-s"><h3>Accepted <span class="badge">' + esc(ap.accepted.length) + '</span></h3>' + (ap.accepted.length ? list(ap.accepted, chgLine) : '<p class="muted small">None.</p>') + '</section>' +
        '<section class="card stack-s"><h3>Rejected <span class="badge">' + esc(ap.rejected.length) + '</span></h3>' + (ap.rejected.length ? list(ap.rejected, chgLine) : '<p class="muted small">None.</p>') + '</section>' +
        '<section class="card row wrap"><a class="btn" href="' + esc(BASE + '/' + encodeURIComponent(r.event.id)) + '">Open the event</a></section>';
    }
    if (r.status !== 'READY') return '<div class="banner">This import is ' + esc(String(r.status).toLowerCase()) + '.</div>' + navBack;
    if (r.blocked.length) return r.blocked.map(function (b) { return '<div class="banner bad">' + esc(b) + '</div>'; }).join('') + navBack;
    ev.dec = ev.dec || {};
    var dec = ev.dec[x.id] = ev.dec[x.id] || {};
    var all = r.changes, open = all.filter(function (c) { return !c.locked && !dec[c.key]; });
    var top = '<section class="card stack-s"><h3>Changes to "' + esc(r.event.name) + '" ' + statusPill({ status: r.event.status, statusLabel: r.event.statusLabel }) + '</h3>' +
      '<p class="muted small">Every difference between the revised document and the event as it is now. Accept or reject each one. Only what you accept is written, all together, and the event\'s history keeps both lists. A match that has been played is never changed.</p>' +
      (all.length ? '<div class="row wrap"><button class="btn ghost small" data-act="ev-chg-all" data-id="' + esc(x.id) + '" data-to="A">Accept all</button><button class="btn ghost small" data-act="ev-chg-all" data-id="' + esc(x.id) + '" data-to="R">Reject all</button><span class="muted small">' + esc(all.length) + ' change' + (all.length === 1 ? '' : 's') + (open.length ? ', ' + esc(open.length) + ' still to decide' : ', all decided') + '</span></div>' : '') + '</section>';
    if (!all.length) return top + '<div class="banner ok">The revised document matches the event. Nothing to change.</div>' +
      '<section class="card row wrap"><button class="btn" data-act="ev-apply" data-id="' + esc(x.id) + '"' + (r.canApply ? '' : ' disabled') + '>Close this import (no changes)</button></section>' + navBack;
    var warn = (r.needsAdmin ? '<div class="banner warn">This event is published. An admin applies changes to it; you can review them and leave the import for an admin.</div>' : '') +
      (r.planErrors.length ? '<div class="banner warn">' + esc(r.planErrors.length) + ' problem' + (r.planErrors.length === 1 ? '' : 's') + ' in the revised document\'s structure (for example a name with no account). Changes that depend on them are locked. <a href="' + esc(base + '?step=structure') + '">See them</a></div>' : '');
    var bySec = {};
    all.forEach(function (c) { (bySec[c.section] = bySec[c.section] || []).push(c); });
    var body = Object.keys(r.sections).filter(function (k) { return bySec[k]; }).map(function (k) {
      return '<section class="card stack-s"><h3>' + esc(r.sections[k]) + ' <span class="badge">' + esc(bySec[k].length) + '</span></h3>' + bySec[k].map(function (c) {
        var d = dec[c.key];
        var btns = c.locked ? UI.pill('Locked', '') : '<span class="row ev-dec"><button class="btn small' + (d === 'A' ? '' : ' ghost') + '" data-act="ev-chg" data-id="' + esc(x.id) + '" data-key="' + esc(c.key) + '" data-to="A" aria-pressed="' + (d === 'A') + '">Accept</button>' +
          '<button class="btn small' + (d === 'R' ? ' danger' : ' ghost') + '" data-act="ev-chg" data-id="' + esc(x.id) + '" data-key="' + esc(c.key) + '" data-to="R" aria-pressed="' + (d === 'R') + '">Reject</button></span>';
        return '<div class="ev-issue ev-change' + (d ? ' decided' : '') + '"><span class="grow">' + chgLine(c) + (c.locked ? '<br><span class="muted small">' + esc(c.locked) + '</span>' : '') + '</span>' + btns + '</div>';
      }).join('') + '</section>';
    }).join('');
    var applyRow = '<section class="card row wrap"><a class="btn ghost" href="' + esc(base + '?step=structure') + '">← Groups, teams and matches</a><button class="btn" data-act="ev-apply" data-id="' + esc(x.id) + '"' + (open.length || !r.canApply ? ' disabled' : '') + '>Apply the accepted changes</button>' +
      '<span class="muted small">' + (open.length ? 'Decide every change first.' : r.canApply ? 'One step; the event\'s history records it.' : 'Only an admin can apply changes to a published event.') + '</span></section>';
    return top + warn + body + applyRow;
  }
  function chgLine(c) {
    return '<b>' + esc(c.item) + '</b> <span class="muted small">' + esc(c.label || c.kind) + '</span><br>' + (c.from !== '' && c.from != null ? '<s class="muted">' + esc(c.from) + '</s> → ' : '') + esc(c.to == null || c.to === '' ? '(empty)' : c.to);
  }
  A['ev-chg'] = function (el) { var d = ev.dec[el.dataset.id] = ev.dec[el.dataset.id] || {}; d[el.dataset.key] = d[el.dataset.key] === el.dataset.to ? '' : el.dataset.to; rerender(); };
  A['ev-chg-all'] = function (el) {
    var r = ev.chg && ev.chg[el.dataset.id]; if (!r || !r.changes) return;
    var d = ev.dec[el.dataset.id] = ev.dec[el.dataset.id] || {};
    r.changes.forEach(function (c) { if (!c.locked) d[c.key] = el.dataset.to; }); rerender();
  };
  A['ev-apply'] = function (el) {
    var id = el.dataset.id, r = ev.chg && ev.chg[id], cur = ev.imp[id] && ev.imp[id].import; if (!r || !cur) return;
    var d = (ev.dec && ev.dec[id]) || {}, accept = [], reject = [];
    r.changes.forEach(function (c) { if (c.locked) return; if (d[c.key] === 'A') accept.push(c.key); else reject.push(c.key); });
    if (!window.confirm(accept.length ? 'Apply ' + accept.length + ' accepted change' + (accept.length === 1 ? '' : 's') + ' to the event now' + (reject.length ? ' (' + reject.length + ' rejected)' : '') + '?' : 'Apply no changes and close this import?')) return;
    el.disabled = true;
    call('events/import/apply', { importId: id, draftHash: cur.draftHash, version: r.event.version, accept: accept, reject: reject }).then(function (x) {
      el.disabled = false;
      if (!x || !x.ok) { if (x && x.conflict) { loadImport(id, true); loadChanges(id, true); } return showErrors(x || {}); }
      dropCache(r.event.id); delete ev.imp[id]; delete ev.chg[id]; delete ev.dec[id]; ev.imports = null; if (ev.mon) delete ev.mon[r.event.id];
      UI.toast(x.accepted + ' change' + (x.accepted === 1 ? '' : 's') + ' applied, ' + x.rejected + ' rejected.');
      UI.go(BASE + '/' + encodeURIComponent(r.event.id) + '?tab=activity');
    });
  };

  // ------------------------------------------------------------ v26bz: step 8, publish and notify
  function publishStep(x) {
    if (x.status !== 'APPLIED' || !x.eventId) return '<div class="banner">Create the event first (step 7).</div>';
    var d = loadOne(x.eventId);
    if (!d) return loading();
    if (d.error) return errorBox(d.error);
    var e = d.event, can = (d.can || {}).transitions || [], n = d.players.filter(function (p) { return p.status === 'ENROLLED'; }).length;
    var open = '<a class="btn ghost" href="' + esc(BASE + '/' + encodeURIComponent(e.id)) + '">Open the event</a>';
    if (['PUBLISHED', 'ACTIVE', 'COMPLETED'].indexOf(e.status) >= 0) return '<div class="banner ok">"' + esc(e.name) + '" is published. Its ' + esc(n) + ' enrolled player' + (n === 1 ? '' : 's') + ' see it under My Events' + (e.isTest ? ' (a test event sends no messages).' : ' and were sent a WhatsApp message when WhatsApp is switched on.') + '</div><section class="card row wrap">' + open + '</section>';
    var act = can.indexOf('publish') >= 0 ? '<button class="btn" data-act="ev-status" data-change="publish" data-id="' + esc(e.id) + '">Publish and notify ' + esc(n) + ' player' + (n === 1 ? '' : 's') + '</button>' :
      can.indexOf('submit') >= 0 ? '<button class="btn" data-act="ev-status" data-change="submit" data-id="' + esc(e.id) + '">Send to an admin for approval</button>' : '';
    return '<section class="card stack-s"><h3>Publish and notify</h3><p class="muted small">"' + esc(e.name) + '" is not published yet (' + esc(e.statusLabel) + '). Publishing shows it to its ' + esc(n) + ' enrolled player' + (n === 1 ? '' : 's') + ' under My Events and sends each of them one WhatsApp message (when WhatsApp is switched on; players who turned it off and test players are skipped). Only an admin publishes.</p>' +
      (e.status === 'PENDING_APPROVAL' && !isAdmin() ? '<div class="banner">Waiting for an admin to approve and publish.</div>' : '') +
      '<div class="row wrap">' + act + open + '</div></section>';
  }

  function pickerHtml(x, p) {
    var k = ev.pick, res = k.results;
    return '<div class="stack-s ev-picker"><form class="row" data-form="evPickSearch" data-id="' + esc(x.id) + '"><input class="input grow" type="search" name="q" value="' + esc(k.q || '') + '" placeholder="Search accounts by name or username" aria-label="Search accounts for ' + esc(p.name) + '" autofocus><button class="btn ghost" type="submit">Search</button><button class="btn ghost" type="button" data-act="ev-pick-close">Cancel</button></form>' +
      (k.busy ? loading() : !res ? '' : !res.length ? '<p class="muted small">No approved, active account matches.</p>' : res.map(function (c) {
        return '<div class="row wrap"><button class="btn small" data-act="ev-ref" data-id="' + esc(x.id) + '" data-ref="' + esc(p.id) + '" data-player="' + esc(c.id) + '">Use</button><span>' + who(c) + '</span></div>';
      }).join('')) + '</div>';
  }
  function docSection(x) { return x.text ? '<details class="card ev-section"><summary><b>The document</b></summary><pre class="ev-doc">' + esc(x.text) + '</pre></details>' : ''; }

  // ------------------------------------------------------------ the event dashboard
  var LIVE_TABS = ['overview', 'groups', 'players', 'schedule', 'results', 'standings', 'stats', 'final', 'history', 'settings', 'assistant', 'activity'];      // 26ca: every section; 26cs: stats
  /** 26cs: Statistics & Facts (js/facts.js) comes right after Group Standings, on every event that has standings. Worked out in the browser. */
  function withStats(tabs) { var i = tabs.indexOf('standings'); return i < 0 || tabs.indexOf('stats') >= 0 ? tabs : tabs.slice(0, i + 1).concat(['stats'], tabs.slice(i + 1)); }
  var LEGACY_TABS = ['overview', 'players', 'settings', 'activity'];      // an event made before 26ca (backed by a tournament): read only
  function overviewTab(d) {
    var e = d.event, t = d.legacy ? d.tournament : null, can = d.can || {};
    var btn = { submit: ['Send for approval', ''], return: ['Send back to draft', 'ghost'], publish: ['Approve and publish', ''], start: ['Mark as active', 'ghost'], complete: ['Mark as completed', 'ghost'], cancel: ['Cancel event', 'ghost danger'] };
    var actions = (can.transitions || []).map(function (k) { return '<button class="btn small ' + btn[k][1] + '" data-act="ev-status" data-change="' + k + '" data-id="' + esc(e.id) + '">' + esc(btn[k][0]) + '</button>'; }).join('');
    var counts = { ENROLLED: 0, UNRESOLVED: 0 }; d.players.forEach(function (p) { counts[p.status] = (counts[p.status] || 0) + 1; });
    var kv = [['Event ID', esc(e.code)], ['Format', esc(e.formatLabel)], ['Category', esc(e.categoryLabel)], ['Date', esc(day(e.eventDate)) + (e.endDate && e.endDate !== e.eventDate ? ' to ' + esc(day(e.endDate)) : '')],
      ['Time', e.startTime ? esc(E.timeLabel(e.startTime)) + (e.endTime ? ' – ' + esc(E.timeLabel(e.endTime)) : '') : ''], ['Location', esc(e.venue)], ['Organizer', esc(e.organizerName)],
      ['Players', esc(counts.ENROLLED) + ' enrolled' + (e.playersCount != null ? ' of ' + esc(e.playersCount) + ' expected' : '') + (e.maxPlayers ? ' · max ' + esc(e.maxPlayers) : '')],
      ['Groups', e.groupsCount != null ? esc(e.groupsCount) : ''], ['Teams', e.teamsCount != null ? esc(e.teamsCount) + (e.maxTeams ? ' · max ' + esc(e.maxTeams) : '') : ''],
      ['Courts', e.courtsCount != null ? esc(e.courtsCount) : (e.courtIds || []).length ? esc(e.courtIds.length) : ''], ['Registration deadline', e.registrationDeadline ? esc(day(e.registrationDeadline.slice(0, 10))) : ''],
      ['Tournament (earlier model)', t ? esc(t.name) : '']].filter(function (x) { return x[1]; });
    var texts = [['Description', e.description], ['Match format', e.matchFormat], ['Scoring rules', e.scoringRules], ['Ranking system', e.rankingSystem], ['Event rules', e.rules], ['Special instructions', e.specialInstructions], ['Notes (organizers only)', e.notes]].filter(function (x) { return x[1]; });
    return (e.legacy ? '<div class="banner warn">This event was made before 26ca, when events were backed by a tournament. It is read only here: it can be cancelled or deleted, and its matches stay on the tournament. New events rank groups on their own.</div>' : '') +
      (e.status === 'CANCELLED' && e.cancelReason ? '<div class="banner bad">Cancelled: ' + esc(e.cancelReason) + '</div>' : '') +
      (counts.UNRESOLVED ? '<div class="banner warn">' + esc(counts.UNRESOLVED) + ' name' + (counts.UNRESOLVED === 1 ? '' : 's') + ' from the document match no account yet. See Players.</div>' : '') +
      (actions ? '<section class="card row wrap">' + actions + (e.status === 'PENDING_APPROVAL' && !isAdmin() ? '<span class="muted small">Waiting for an admin to approve and publish.</span>' : '') + '</section>' : '') +
      (d.play ? UI.evPlay.overview(d) : '') +
      '<section class="card stack-s">' + kv.map(function (x) { return UI.kv(x[0], x[1]); }).join('') + '</section>' +
      announcementsCard(d) + texts.map(function (x) { return '<section class="card stack-s"><h3>' + esc(x[0]) + '</h3><p class="pre-wrap">' + esc(x[1]) + '</p></section>'; }).join('');
  }
  function playersTab(d) {
    if (d.play) return UI.evPlay.tab('players', d);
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
    return (can.edit ? (ev.meta ? eventForm(e, ev.meta, 'evUpdate') : loading()) : '<div class="banner">' + (e.legacy ? 'An event made before 26ca is read only.' : 'A ' + esc(e.statusLabel.toLowerCase()) + ' event is read-only.') + '</div>') + staff + del;
  }
  var ACTION_LABEL = { EVENT_CREATED: 'Event created', EVENT_UPDATED: 'Event edited', EVENT_SUBMITTED: 'Sent for approval', EVENT_RETURNED: 'Sent back to draft', EVENT_PUBLISHED: 'Published', EVENT_STARTED: 'Marked as active', EVENT_COMPLETED: 'Marked as completed', EVENT_CANCELLED: 'Cancelled', STAFF_CHANGED: 'Managers changed',
    EVENT_REIMPORT_APPLIED: 'Revised document applied', AI_QUESTION: 'AI Assistant question', IMPORT_ANALYZED: 'Document analysed', PLAYERS_ENROLLED: 'Players enrolled', EVENT_DELETED: 'Event deleted', ANNOUNCEMENT_POSTED: 'Announcement posted', ROUNDS_VISIBILITY: 'Player visibility of rounds changed' };
  function activityTab(d) {
    if (!d.activity.length) return UI.empty('No activity yet', '');
    return '<section class="card flat">' + d.activity.map(function (a) {
      var dt = a.detail || {};
      var ch = dt.changes && !Array.isArray(dt.changes) ? Object.keys(dt.changes).map(function (k) { return (ev.meta && ev.meta.fields[k]) || k; }).join(', ') :
        a.action === 'EVENT_REIMPORT_APPLIED' ? (dt.accepted || []).length + ' accepted, ' + (dt.rejected || []).length + ' rejected' + ((dt.accepted || []).length ? ': ' + dt.accepted.slice(0, 6).map(function (c) { return c.item; }).join(', ') + (dt.accepted.length > 6 ? '…' : '') : '') :
        a.action === 'AI_QUESTION' ? '“' + String(dt.question || '').slice(0, 120) + '”' : '';
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(ACTION_LABEL[a.action] || a.action) + '</b>' + (ch ? ' <span class="muted small">(' + esc(ch) + ')</span>' : '') + (a.detail && a.detail.reason ? ' <span class="muted small">' + esc(a.detail.reason) + '</span>' : '') +
        '<br><span class="muted small">' + esc(when(a.at)) + (a.actor ? ' · ' + esc(a.actor) : '') + '</span></span></div>';
    }).join('') + '</section>';
  }
  // ---- v26by: the AI Assistant tab: monitoring, questions answered from the event's records, a revised document
  var LEVEL_CLS = { error: 'bad', warning: 'warn', info: '' }, LEVEL_LABEL = { error: 'Problem', warning: 'Check', info: 'Note' };
  function loadMonitor(id, force) {
    ev.mon = ev.mon || {};
    if ((ev.mon[id] && !force) || ev.loading['m' + id]) return ev.mon[id];
    ev.loading['m' + id] = true;
    call('events/monitor', { id: id }).then(function (r) { ev.loading['m' + id] = false; ev.mon[id] = r && r.ok ? r : { error: (r && r.error) || 'Could not check the event.' }; rerender(); });
    return ev.mon[id];
  }
  function assistantTab(d) {
    var e = d.event, r = loadMonitor(e.id);
    if (!r) return loading();
    if (r.error) return errorBox(r.error);
    var m = r.monitor, t = r.totals, by = {};
    m.issues.forEach(function (i) { (by[i.check] = by[i.check] || []).push(i); });
    var head = '<section class="card stack-s"><div class="row between wrap"><h3>Monitoring</h3><button class="btn ghost small" data-act="ev-mon-refresh" data-id="' + esc(e.id) + '">Check again</button></div>' +
      '<p class="muted small">The app\'s own checks on the event as it is now (checked ' + esc(m.checkedAt ? E.timeLabel(m.checkedAt.slice(11)) : '') + ', Dubai time). Nothing is changed here.</p>' +
      '<div class="row wrap ev-counts">' + [['Players', t.enrolled + ' / ' + t.players], ['Groups', t.groups], ['Matches', t.matches], ['Played', t.played], ['Live', t.live], ['Problems', m.counts.error], ['To check', m.counts.warning]].map(function (k) { return '<div><b>' + esc(k[1]) + '</b><span class="muted small">' + esc(k[0]) + '</span></div>'; }).join('') + '</div></section>';
    var issues = m.issues.length ? Object.keys(r.checks).filter(function (k) { return by[k]; }).map(function (k) {
      return '<section class="card stack-s"><h3>' + esc(r.checks[k]) + ' <span class="badge">' + esc(by[k].length) + '</span></h3>' + by[k].map(function (i) {
        return '<div class="ev-issue">' + UI.pill(LEVEL_LABEL[i.level], LEVEL_CLS[i.level]) + ' <b>' + esc(i.item) + '</b> <span class="muted">' + esc(i.message) + '</span></div>';
      }).join('') + '</section>';
    }).join('') : '<div class="banner ok">No problems found: no clashes, no missing results, everyone placed.</div>';
    var a = ev.ask[e.id] || { q: '', busy: false };
    var ask = '<section class="card stack-s"><h3>Ask the AI Assistant</h3><p class="muted small">Answers come only from this event\'s records (players, groups, matches, times, courts, results, standings and the checks above). The assistant cannot change anything.</p>' +
      (r.aiReady ? '<form class="stack-s" data-form="evAsk" data-id="' + esc(e.id) + '"><textarea class="input" name="q" rows="2" maxlength="500" placeholder="Which matches are on Court 2 after 8 PM?"' + (a.busy ? ' disabled' : '') + '>' + esc(a.q) + '</textarea>' +
        '<div class="row wrap"><button class="btn gold" type="submit"' + (a.busy ? ' disabled' : '') + '>' + (a.busy ? 'Thinking…' : 'Ask') + '</button><span class="muted small">Every question is kept in the event\'s history.</span></div></form>' :
        '<div class="banner">The AI is not switched on on the server yet (ANTHROPIC_API_KEY).</div>') +
      (a.answer ? '<div class="card flat ev-answer" role="status" aria-live="polite"><p class="pre-wrap">' + esc(a.answer) + '</p>' + (a.answered === false ? '<p class="muted small">The event\'s records do not hold this answer.</p>' : '') + '</div>' : '') +
      ((r.questions || []).length ? '<details class="ev-section"><summary><b>Recent questions</b> <span class="badge">' + esc(r.questions.length) + '</span></summary>' + list(r.questions, function (q) { return '<b>' + esc(q.question) + '</b><br><span class="pre-wrap">' + esc(q.answer) + '</span><br><span class="muted small">' + esc(q.by) + ' · ' + esc(when(q.at)) + '</span>'; }) + '</details>' : '') + '</section>';
    var revise = (d.can || {}).edit ? aiCard(e.id) : '';
    return head + issues + ask + revise;
  }
  F.evAsk = function (form, data) {
    var id = form.dataset.id, q = String(data.q || '').trim();
    if (!q) { UI.toast('Type a question first.', true); return; }
    var a = ev.ask[id] = { q: q, busy: true }; rerender();
    return call('events/ask', { id: id, question: q }).then(function (r) {
      a.busy = false;
      if (!r || !r.ok) { rerender(); return showErrors(r || {}); }
      a.answer = r.answer; a.answered = r.answered; a.q = '';
      if (ev.mon[id] && r.questions) ev.mon[id].questions = r.questions;
      rerender();
    });
  };
  A['ev-mon-refresh'] = function (el) { loadMonitor(el.dataset.id, true); };
  // ---- v26bz: announcements (players see them under My Events; a published event also sends them by WhatsApp)
  function announcementsCard(d) {
    var e = d.event, can = d.can || {};
    var groups = [];
    if (d.play) d.play.groups.forEach(function (g) { [g.name, g.pool].forEach(function (n) { if (n && groups.indexOf(n) < 0) groups.push(n); }); });
    else d.players.forEach(function (p) { if (p.group && groups.indexOf(p.group) < 0) groups.push(p.group); });
    var form = can.edit && !e.legacy ? '<form class="stack-s" data-form="evAnnounce" data-id="' + esc(e.id) + '">' + field('Title', input('title', '', 'text', ' maxlength="120" required')) + field('Message', area('body', '', 3, 2000)) +
      (groups.length > 1 ? '<div class="row wrap"><span class="muted small">For:</span>' + groups.map(function (g) { return '<label class="choice"><input type="checkbox" name="audience" value="' + esc(g) + '"><span>' + esc(g) + '</span></label>'; }).join('') + '<span class="muted small">(none ticked = everyone)</span></div>' : '') +
      '<div class="row wrap"><button class="btn small" type="submit">Post announcement</button><span class="muted small">' + (['PUBLISHED', 'ACTIVE'].indexOf(e.status) >= 0 && !e.isTest ? 'The players it is for also get it on WhatsApp.' : 'Players see it once the event is published. No message is sent now.') + '</span></div></form>' : '';
    var list = d.updates.length ? d.updates.map(function (u) { return '<div class="ev-issue"><span class="grow"><b>' + esc(u.title) + '</b>' + (u.body ? '<br><span class="pre-wrap">' + esc(u.body) + '</span>' : '') + '<br><span class="muted small">' + esc(when(u.at)) + '</span></span></div>'; }).join('') : '<p class="muted small">No announcements yet.</p>';
    return '<section class="card stack-s"><h3>Announcements</h3>' + list + form + '</section>';
  }
  F.evAnnounce = function (form, data) {
    var id = form.dataset.id, aud = Array.prototype.map.call(form.querySelectorAll('input[name=audience]:checked'), function (x) { return x.value; });
    return call('events/announce', { id: id, title: data.title, body: data.body, audience: aud }).then(function (r) {
      if (!r || !r.ok) return showErrors(r || {});
      UI.toast(r.notified && r.notified.queued ? 'Posted. ' + r.notified.queued + ' player' + (r.notified.queued === 1 ? '' : 's') + ' messaged.' : 'Posted.'); dropCache(id); loadOne(id, true);
    });
  };
  // ---- v26bz: the setup check after a deploy (admins)
  function healthCard() {
    var h = ev.health;
    var body = !h ? '<button class="btn ghost small" data-act="ev-health">Run the setup check</button>' : h.busy ? loading() : h.error ? errorBox(h.error) :
      h.checks.map(function (c) { return '<div class="ev-issue">' + UI.pill(c.ok ? 'OK' : 'To do', c.ok ? 'ok' : /^WhatsApp/.test(c.name) ? 'warn' : 'bad') + ' <b>' + esc(c.name) + '</b>' + (c.detail ? ' <span class="muted">' + esc(c.detail) + '</span>' : '') + '</div>'; }).join('') +
        '<div class="row wrap"><button class="btn ghost small" data-act="ev-health">Check again</button><span class="muted small">' + (h.ready ? 'Events are ready.' : 'Finish the items marked To do.') + '</span></div>';
    return '<section class="card stack-s"><h3>Setup check</h3><p class="muted small">After a deploy: are the Events tables, the SQL functions, the AI key and WhatsApp in place?</p>' + body + '</section>';
  }
  A['ev-health'] = function () { ev.health = { busy: true }; rerender(); call('events/health').then(function (r) { ev.health = r && r.ok ? r : { error: (r && r.error) || 'The check failed.' }; rerender(); }); };

  function eventPage(id) {
    var d = loadOne(id);
    if (!d) return loading();
    if (d.error) return '<div class="stack"><a class="muted small" href="' + BASE + '">← Events</a>' + errorBox(d.error) + '</div>';
    var e = d.event, live = e.legacy ? LEGACY_TABS : LIVE_TABS, tabs = (e.tabs || live).filter(function (t) { return live.indexOf(t) >= 0; });
    if (!e.legacy && d.play) tabs = withStats(tabs);
    d.legacy = !!e.legacy;
    var tab = tabs.indexOf(UI.route.query.tab) >= 0 ? UI.route.query.tab : 'overview';
    var labels = Object.assign({ stats: 'Statistics & Facts' }, (ev.meta && ev.meta.tabs) || { overview: 'Overview', groups: 'Groups', players: 'Players', schedule: 'Match Schedule', results: 'Live Results', standings: 'Group Standings', final: 'Championship Final', history: 'Event History', settings: 'Settings', assistant: 'AI Assistant', activity: 'Activity Log' });
    var body = tab === 'stats' ? UI.factsForEventPlay(d.play, { id: e.id, name: e.name, date: e.eventDate }, []) : tab === 'players' ? playersTab(d) : tab === 'settings' ? settingsTab(d) : tab === 'activity' ? activityTab(d) : tab === 'assistant' ? assistantTab(d) :
      ['groups', 'schedule', 'results', 'standings', 'final', 'history'].indexOf(tab) >= 0 ? UI.evPlay.tab(tab, d) : overviewTab(d);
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
    return '<div class="stack"><a class="muted small" href="' + BASE + '">← Events</a><h1>Organizer access</h1><p class="muted">Switched on: the organizer can create events and manage the events they organize. Admins always have full access.</p>' + body + healthCard() + '</div>';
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
    if (p === 'import' && UI.route.parts[3]) return importPage(decodeURIComponent(UI.route.parts[3]));
    if (p) return eventPage(decodeURIComponent(p));
    return listPage();
  };

  // ------------------------------------------------------------ v26bx: My Events (players). Only published events they are enrolled in.
  //   #/home                 a "My Events" section with a card per event
  //   #/myevents             the same list on its own page
  //   #/myevents/<id>        one event as the player sees it (26ca, js/eventplay.js): their group and captain, their matches,
  //                          every result, the group standings (groups only, never players), the final and the announcements
  var my = { uid: '', list: null, at: 0, loading: false, one: {}, busy: {} };
  function myRerender() { var n = UI.route && UI.route.parts[0]; if (n === 'home' || n === 'myevents') UI.render(true); }
  function myFresh() { if (!S.session) return false; if (my.uid !== S.session.userId) { my = { uid: S.session.userId, list: null, at: 0, loading: false, one: {}, busy: {} }; } return true; }
  function loadMine(force) {
    if (!myFresh()) return null;
    var stale = Date.now() - my.at > 120000;
    if ((my.list && !force && !stale) || my.loading) return my.list;
    my.loading = true;
    call('events/mine').then(function (r) { my.loading = false; my.at = Date.now(); my.list = r && r.ok ? r : { error: (r && r.error) || 'Could not load your events.', events: [] }; myRerender(); });
    return my.list;
  }
  function loadMyOne(id, force) {
    if (!myFresh()) return null;
    var cur = my.one[id];
    if ((cur && !force && Date.now() - cur.at < 60000) || my.busy[id]) return cur;
    my.busy[id] = true;
    call('events/mine/get', { id: id }).then(function (r) { my.busy[id] = false; my.one[id] = r && r.ok ? Object.assign(r, { at: Date.now() }) : { error: (r && r.error) || 'Could not load the event.', at: Date.now() }; myRerender(); });
    return cur;
  }
  var PHASE_LABEL = { upcoming: 'Upcoming', active: 'Active', past: 'Finished', completed: 'Completed', cancelled: 'Cancelled' };
  function myCard(e) {
    var bits = [e.group ? 'Your group: ' + e.group : '', e.groupRank ? '#' + e.groupRank + (e.groupPoints != null ? ' · ' + e.groupPoints + ' pts' : '') : '', e.champion ? '🏆 ' + e.champion + (e.championIsMine ? ' (your group!)' : '') : ''].filter(Boolean);
    return '<a class="pick" href="#/myevents/' + encodeURIComponent(e.id) + '"><span class="grow"><b>' + esc(e.name) + '</b><br><span class="muted small">' + esc(day(e.eventDate)) + (e.startTime ? ' · ' + esc(E.timeLabel(e.startTime)) : '') + (e.venue ? ' · ' + esc(e.venue) : '') +
      (e.categoryLabel ? ' · ' + esc(e.categoryLabel) : '') + '</span>' + (bits.length ? '<br><span class="small">' + esc(bits.join(' · ')) + '</span>' : '') + '</span>' + UI.pill(PHASE_LABEL[e.phase] || e.statusLabel, e.status === 'CANCELLED' ? 'bad' : e.status === 'COMPLETED' ? '' : 'gold') + '</a>';
  }
  /** The Home section (empty when the player is in no published event). */
  UI.myEventsSection = function () {
    if (!available() || !S.session) return '';
    var r = loadMine();
    if (!r || r.error || !r.events.length) return '';
    var list = r.events.filter(function (e) { return e.status !== 'COMPLETED' && e.status !== 'CANCELLED'; });
    if (!list.length) return '';
    return UI.sectionHead('My Events', UI.pill(String(list.length))) + '<section class="card flat">' + list.slice(0, 4).map(myCard).join('') + '</section>' +
      (r.events.length > 4 || list.length < r.events.length ? '<div><a class="btn ghost small" href="#/myevents">All my events</a></div>' : '');
  };
  UI.evMyPatch = function (id, r) { var cur = my.one[id]; if (cur && !cur.error && r.play) { cur.play = r.play; cur.me = r.play.me; } };
  function myEventPage(id) {
    var r = loadMyOne(id);
    var back = '<a class="muted small" href="#/myevents">← My Events</a>';
    if (!r) return '<div class="stack">' + back + loading() + '</div>';
    if (r.error) return '<div class="stack">' + back + UI.empty('Event not found', 'This event is not published yet.', '<a class="btn" href="#/home">Go home</a>') + '</div>';
    var e = r.event;
    var head = '<div class="stack-s"><h1>' + esc(e.name) + '</h1><div class="row wrap">' + UI.pill(PHASE_LABEL[e.phase] || e.statusLabel, 'gold') + UI.pill(e.formatLabel || e.format) + (e.categoryLabel ? UI.pill(e.categoryLabel) : '') + '<span class="muted small">' + esc(e.code) + '</span></div></div>';
    var cancelled = e.status === 'CANCELLED' ? '<div class="banner bad">Cancelled' + (e.cancelReason ? ': ' + esc(e.cancelReason) : '') + '</div>' : '';
    var info = '<section class="card stack-s">' + UI.kv('Date', esc(day(e.eventDate)) + (e.endDate && e.endDate !== e.eventDate ? ' to ' + esc(day(e.endDate)) : '')) +
      (e.startTime ? UI.kv('Time', esc(E.timeLabel(e.startTime)) + (e.endTime ? ' – ' + esc(E.timeLabel(e.endTime)) : '')) : '') + (e.venue ? UI.kv('Location', esc(e.venue)) : '') + '</section>';
    var ups = (r.updates || []).length ? UI.sectionHead('Announcements') + r.updates.map(function (u) { return '<section class="card stack-s"><h3>' + esc(u.title) + '</h3><p class="muted small">' + esc(when(u.at)) + '</p><p class="pre-wrap">' + esc(u.body) + '</p></section>'; }).join('') : '';
    var texts = [['About', e.description], ['Match format', e.matchFormat], ['Scoring', e.scoringRules], ['Rules', e.rules], ['Special instructions', e.specialInstructions]].filter(function (x) { return x[1]; })
      .map(function (x) { return '<section class="card stack-s"><h3>' + esc(x[0]) + '</h3><p class="pre-wrap">' + esc(x[1]) + '</p></section>'; }).join('');
    // 26cs: Statistics & Facts of the event, worked out from what this player may see (hidden rounds stay out)
    var hasStats = !!(r.play && r.play.groups && r.play.groups.length && e.format !== 'SOCIAL');
    var view = hasStats && UI.route.query.tab === 'stats' ? 'stats' : 'event';
    var switcher = hasStats ? UI.tabs('#/myevents/' + encodeURIComponent(e.id), [['event', 'Event'], ['stats', 'Statistics & Facts']], view) : '';
    if (view === 'stats') return '<div class="stack">' + back + head + cancelled + switcher + UI.factsForEventPlay(r.play, { id: e.id, name: e.name, date: e.eventDate }, r.me && r.me.groupId ? [r.me.groupId] : []) + '</div>';
    return '<div class="stack">' + back + head + cancelled + switcher + info + ups + UI.evPlay.playerView(r) + texts + '</div>';
  }
  function loadBrowse(force) {
    if (!myFresh()) return null;
    if ((my.browse && !force && Date.now() - my.browseAt < 120000) || my.browsing) return my.browse;
    my.browsing = true;
    call('events/browse').then(function (r) { my.browsing = false; my.browseAt = Date.now(); my.browse = r && r.ok ? r : { error: (r && r.error) || 'Could not load the events.', events: [] }; myRerender(); });
    return my.browse;
  }
  V.myevents = function () {
    var id = UI.route.parts[1] ? decodeURIComponent(UI.route.parts[1]) : '';
    if (!available()) return '<div class="stack">' + UI.empty('Events need the online server', 'My Events works when the app is connected to Supabase.') + '</div>';
    if (id) return myEventPage(id);
    var r = loadMine(), b = loadBrowse();
    if (!r) return '<div class="stack"><h1>My Events</h1>' + loading() + '</div>';
    if (r.error) return '<div class="stack"><h1>My Events</h1>' + errorBox(r.error) + '</div>';
    var now = r.events.filter(function (e) { return e.status !== 'COMPLETED' && e.status !== 'CANCELLED'; }), done = r.events.filter(function (e) { return e.status === 'COMPLETED' || e.status === 'CANCELLED'; });
    var others = b && !b.error ? b.events.filter(function (e) { return !e.mine; }) : [];
    var browse = others.length ? UI.sectionHead('Other events') + '<section class="card flat">' + others.map(function (e) {
      return '<a class="pick" href="#/myevents/' + encodeURIComponent(e.id) + '"><span class="grow"><b>' + esc(e.name) + '</b><br><span class="muted small">' + esc(day(e.eventDate)) + (e.venue ? ' · ' + esc(e.venue) : '') + (e.champion ? ' · 🏆 ' + esc(e.champion) : '') + '</span></span>' + UI.pill(PHASE_LABEL[e.phase] || e.statusLabel, e.phase === 'completed' ? '' : 'gold') + '</a>';
    }).join('') + '</section>' : '';
    return '<div class="stack"><a class="muted small" href="#/home">← Home</a><h1>My Events</h1>' +
      (r.events.length ? (now.length ? '<section class="card flat">' + now.map(myCard).join('') + '</section>' : '') + (done.length ? UI.sectionHead('Completed or cancelled') + '<section class="card flat">' + done.map(myCard).join('') + '</section>' : '')
        : UI.empty('No events yet', 'Events you play in appear here once they are published.')) + browse + '</div>';
  };

  UI.eventsReset = function () { ev = { uid: '', meta: null, metaErr: '', lists: {}, one: {}, err: {}, loading: {}, formKey: '', ai: { text: '', fileName: '', fileText: '', busy: false }, imports: null, imp: {}, pick: null, acks: {}, ask: {}, dec: {}, chg: {}, mon: {}, health: null }; if (UI.evPlay) UI.evPlay.reset(); };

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
  // v26bs: the AI importer
  UI.inputs['ev-ai-text'] = function (el) { ev.ai.text = el.value; var n = document.getElementById('ev-ai-count'); if (n) n.textContent = el.value.length.toLocaleString(); };
  C['ev-ai-file'] = function (el) {
    var f = el.files && el.files[0];
    if (!f) return;
    if (!/\.(md|markdown|txt)$/i.test(f.name)) { UI.toast('Upload a Markdown (.md) or text (.txt) file.', true); el.value = ''; return; }
    if (f.size > MAX_BYTES) { UI.toast('The file is too big (200 KB at most).', true); el.value = ''; return; }
    var rd = new FileReader();
    rd.onload = function () {
      var txt = String(rd.result || '');
      if (txt.indexOf('\ufffd') >= 0) { UI.toast('The file is not plain UTF-8 text. Save it as UTF-8 and try again.', true); return; }
      if (txt.length > MAX_CHARS) { UI.toast('The file is longer than ' + MAX_CHARS.toLocaleString() + ' characters.', true); return; }
      ev.ai.text = txt; ev.ai.fileText = txt; ev.ai.fileName = f.name; rerender();
    };
    rd.onerror = function () { UI.toast('The file could not be read.', true); };
    rd.readAsText(f, 'utf-8');
  };
  A['ev-ai-clear'] = function () { ev.ai = { text: '', fileName: '', fileText: '', busy: false }; rerender(); };
  A['ev-ai-analyze'] = function (el) {
    var a = ev.ai, ta = document.getElementById('ev-ai-text');
    if (ta) a.text = ta.value;
    if (!a.text.trim()) { UI.toast('Upload a .md file or paste the event instructions first.', true); return; }
    var asFile = a.fileName && a.text === a.fileText;      // an uploaded file that was edited counts as pasted text
    a.busy = true; rerender();
    call('events/analyze', { text: a.text, source: asFile ? 'MD' : 'PASTE', fileName: asFile ? a.fileName : '', eventId: el && el.dataset.event ? el.dataset.event : undefined }).then(function (r) {
      a.busy = false;
      if (!r || !r.ok) { ev.imports = null; rerender(); return showErrors(r || {}); }
      ev.imp[r.import.id] = { ok: true, import: r.import, fieldLabels: ev.meta && ev.meta.fields };
      ev.imports = null; ev.ai = { text: '', fileName: '', fileText: '', busy: false };
      UI.toast(r.reused ? 'This document was analysed a moment ago. Showing that result.' : 'Analysis ready. Check what the AI found.');
      UI.go(BASE + '/import/' + encodeURIComponent(r.import.id));
    });
  };
  // v26bt: matching
  function keepImport(id, imp) { if (ev.str) delete ev.str[id]; if (ev.val) delete ev.val[id]; var old = ev.imp[id] && ev.imp[id].import; ev.imp[id] = Object.assign({}, ev.imp[id], { ok: true, import: Object.assign({}, old || {}, imp, { text: old ? old.text : imp.text }) }); ev.imports = null; }
  function afterChange(id, r) {
    if (!r || !r.ok) { if (r && r.conflict) loadImport(id, true); showErrors(r || {}); return false; }
    keepImport(id, r.import); rerender(); return true;
  }
  A['ev-ref'] = function (el) {
    var id = el.dataset.id, cur = ev.imp[id] && ev.imp[id].import;
    if (!cur) return;
    var args = { importId: id, draftHash: cur.draftHash, refId: el.dataset.ref };
    if (el.dataset.op === 'unassign') args.unassign = true; else if (el.dataset.op === 'reset') args.reset = true; else args.playerId = el.dataset.player;
    el.disabled = true;
    call('events/import/resolve', args).then(function (r) { el.disabled = false; if (afterChange(id, r)) { ev.pick = null; rerender(); } });
  };
  A['ev-pick-open'] = function (el) { ev.pick = { importId: (UI.route.parts[3] ? decodeURIComponent(UI.route.parts[3]) : ''), refId: el.dataset.ref, q: '', results: null }; rerender(); };
  A['ev-pick-close'] = function () { ev.pick = null; rerender(); };
  F.evPickSearch = function (form, d) {
    var k = ev.pick; if (!k) return;
    k.q = d.q || ''; k.busy = true; rerender();
    return call('events/import/search', { importId: form.dataset.id, q: k.q }).then(function (r) { k.busy = false; if (!r || !r.ok) { k.results = []; showErrors(r || {}); } else k.results = r.accounts; rerender(); });
  };
  C['ev-imp-test'] = function (el) {
    var id = el.dataset.id, cur = ev.imp[id] && ev.imp[id].import, on = el.checked;
    if (!cur) return;
    if (!window.confirm(on ? 'Match every name with test players only? Your choices so far are cleared.' : 'Match every name with real players? Your choices so far are cleared.')) { el.checked = !on; return; }
    call('events/import/rematch', { importId: id, draftHash: cur.draftHash, isTest: on }).then(function (r) { if (!afterChange(id, r)) el.checked = !on; else UI.toast('Names matched again.'); });
  };
  A['ev-imp-discard'] = function (el) {
    if (!window.confirm('Discard this import? No event was created from it.')) return;
    el.disabled = true;
    call('events/import/discard', { importId: el.dataset.id }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) return showErrors(r || {});
      delete ev.imp[el.dataset.id]; ev.imports = null; UI.toast('Import discarded.'); UI.go(BASE + '/new');
    });
  };
  A['ev-status'] = function (el) {
    var id = el.dataset.id, change = el.dataset.change, reason = '';
    if (change === 'cancel') { reason = window.prompt('Why is the event cancelled? Players will see this.'); if (!reason) return; }
    else if (change === 'publish' && !window.confirm('Publish this event? Enrolled players will see it and get one WhatsApp message each (when WhatsApp is on).')) return;
    el.disabled = true;
    call('events/status', { id: id, change: change, reason: reason }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) return showErrors(r || {});
      UI.toast('Event is now ' + r.event.statusLabel.toLowerCase() + '.' + (r.notified && r.notified.queued ? ' ' + r.notified.queued + ' player' + (r.notified.queued === 1 ? '' : 's') + ' messaged.' : '')); dropCache(id); loadOne(id, true); rerender();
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
