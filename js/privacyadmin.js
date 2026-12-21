/*
 * v26da: Data Protection admin page (#/coach/privacy), admins only (the server checks the role on every privacy/admin/... call).
 *   tabs  requests   open and closed privacy requests: status, answer, target date
 *         person     one person: consents, requests, what blocks a deletion; Export their data; Anonymise (delete) the account
 *         consents   who agreed to what, and the marketing opt-in count
 *         documents  policy versions (draft / current / retired); publishing a new version asks everyone to read it again
 *         retention  periods per data category (none is set by the app), preview and run for the automated ones
 *         incidents  the security incident register
 *         audit      every privacy action (append-only on the server)
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;

  var TABS = [['requests', 'Requests'], ['person', 'Person'], ['consents', 'Consents'], ['documents', 'Documents'], ['retention', 'Retention'], ['incidents', 'Incidents'], ['audit', 'Audit log']];
  var STATUS_PILL = { OPEN: 'gold', IN_PROGRESS: 'warn', COMPLETED: 'ok', REJECTED: 'bad', CANCELLED: '', CURRENT: 'ok', DRAFT: 'gold', RETIRED: '', CONTAINED: 'warn', RESOLVED: 'ok', CLOSED: '' };
  var STATUSES = [['OPEN', 'Open'], ['IN_PROGRESS', 'In progress'], ['COMPLETED', 'Completed'], ['REJECTED', 'Rejected'], ['CANCELLED', 'Cancelled']];
  var PURPOSE_TEXT = { PRIVACY_NOTICE: 'Privacy Policy', TERMS: 'Terms', MARKETING_WHATSAPP: 'Club news on WhatsApp' };
  var ad = { data: {}, loading: {}, error: {}, status: '', personId: '' };

  function isAdmin() { return S.role && S.role() === 'admin'; }
  function when(v) {
    if (!v) return '';
    var d = new Date(v); if (isNaN(d.getTime())) return String(v);
    return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function key(tab) { return tab === 'person' ? 'person:' + ad.personId : tab; }
  function load(tab) {
    var k = key(tab);
    if (ad.data[k] || ad.loading[k]) return;
    var call = tab === 'requests' ? Promise.all([S.privacy('admin/dashboard'), S.privacy('admin/requests', { status: ad.status })]).then(function (x) { return x[0] && x[0].ok && x[1] && x[1].ok ? { ok: true, dash: x[0], list: x[1].requests } : (x[0] && !x[0].ok ? x[0] : x[1]); })
      : tab === 'person' ? (ad.personId ? S.privacy('admin/player', { playerId: ad.personId }) : null)
      : tab === 'consents' ? S.privacy('admin/consents')
      : tab === 'documents' ? S.privacy('admin/documents')
      : tab === 'retention' ? S.privacy('admin/retention')
      : tab === 'incidents' ? S.privacy('admin/incidents')
      : tab === 'audit' ? S.privacy('admin/audit') : null;
    if (!call) return;
    ad.loading[k] = true;
    call.then(function (r) {
      ad.loading[k] = false;
      if (r && r.ok) { ad.data[k] = r; ad.error[k] = ''; } else { ad.data[k] = null; ad.error[k] = (r && r.error) || 'Could not load.'; }
      if (UI.route && UI.route.parts[0] === 'coach' && UI.route.parts[1] === 'privacy') UI.render(true);
    });
  }
  function reload(tab) { var k = key(tab); delete ad.data[k]; ad.error[k] = ''; load(tab); }
  function reloadAll() { ad.data = {}; ad.error = {}; }
  function waiting(tab) { var k = key(tab); return ad.error[k] ? '<div class="banner bad" role="alert">' + esc(ad.error[k]) + '</div>' : '<div class="loading" role="status">Loading…</div>'; }
  function tile(label, value) { return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>'; }
  function personLink(id, name) { return id ? '<a href="#/coach/privacy?tab=person&p=' + encodeURIComponent(id) + '">' + esc(name || id) + '</a>' : esc(name || ''); }

  // ------------------------------------------------------------ tabs
  function requestsTab() {
    var r = ad.data.requests;
    if (!r) return waiting('requests');
    var n = r.dash.counts || {};
    var filter = '<div class="row wrap gap-s" role="group" aria-label="Filter by status">' + [['', 'All']].concat(STATUSES).map(function (x) {
      return '<button type="button" class="btn small ' + (ad.status === x[0] ? 'gold' : 'ghost') + '" data-act="pa-filter" data-v="' + esc(x[0]) + '" aria-pressed="' + (ad.status === x[0]) + '">' + esc(x[1]) + '</button>';
    }).join('') + '</div>';
    return '<div class="stats">' + [tile('Open', n.open || 0), tile('In progress', n.inProgress || 0), tile('Deletion waiting', n.deletion || 0), tile('Closed', n.closed || 0), tile('Open incidents', n.incidentsOpen || 0)].join('') + '</div>' + filter +
      (r.list.length ? '<div class="card flat">' + r.list.map(function (q) {
        var open = q.status === 'OPEN' || q.status === 'IN_PROGRESS';
        return '<div class="pick" style="cursor:default;flex-wrap:wrap"><span class="grow"><b>' + esc(q.kindLabel) + '</b> ' + UI.pill(q.status.replace('_', ' ').toLowerCase(), STATUS_PILL[q.status] || '') +
          '<br><span class="muted small">' + personLink(q.playerId, q.playerName) + ' · ' + esc(when(q.createdAt)) + (q.targetDate ? ' · answer by ' + esc(q.targetDate) : '') + (q.closedAt ? ' · closed ' + esc(when(q.closedAt)) : '') + '</span>' +
          (q.details ? '<br><span class="small">' + esc(q.details) + '</span>' : '') + (q.response ? '<br><span class="small muted">Answer: ' + esc(q.response) + '</span>' : '') +
          (open ? '<details class="small"><summary>Handle</summary><form class="stack-s" data-form="paRequest" style="margin-top:8px"><input type="hidden" name="id" value="' + esc(q.id) + '">' +
            '<label class="field"><span>Status</span><select class="input" name="status">' + UI.options(STATUSES.filter(function (s) { return s[0] !== 'CANCELLED'; }), q.status) + '</select></label>' +
            '<label class="field"><span>Answer the person sees</span><textarea class="input" name="response" rows="2" maxlength="2000">' + esc(q.response || '') + '</textarea></label>' +
            '<label class="field"><span>Answer by (your own target date)</span><input class="input" type="date" name="targetDate" value="' + esc(q.targetDate || '') + '"></label>' +
            '<div class="row wrap"><button class="btn small" type="submit">Save</button>' + (q.kind === 'DELETION' || q.kind === 'EXPORT' || q.kind === 'ACCESS' ? '<a class="btn ghost small" href="#/coach/privacy?tab=person&p=' + encodeURIComponent(q.playerId) + '&r=' + encodeURIComponent(q.id) + '">Open person</a>' : '') + '</div></form></details>' : '') +
          '</span></div>';
      }).join('') + '</div>' : UI.banner('No requests here.'));
  }
  function personPicker() {
    var list = (S.state.players || []).filter(function (p) { return !E.isAnonymized || !E.isAnonymized(p); }).slice().sort(function (a, b) { return E.fullName(a).localeCompare(E.fullName(b)); });
    return '<form class="card stack-s" data-form="paPick"><label class="field"><span>Person</span><select class="input" name="p" required>' + UI.options([['', 'Choose a person…']].concat(list.map(function (p) { return [p.id, E.fullName(p) + ' (@' + p.username + ')']; })), ad.personId) + '</select></label><button class="btn small" type="submit">Open</button></form>';
  }
  function personTab() {
    if (!ad.personId) return personPicker();
    var r = ad.data[key('person')];
    if (!r) return personPicker() + waiting('person');
    var p = r.player, reqId = (UI.route.query && UI.route.query.r) || '';
    var latest = {}; (r.consents || []).forEach(function (c) { if (!latest[c.purpose]) latest[c.purpose] = c; });
    return personPicker() + '<section class="card stack-s"><h3>' + esc(p.name) + ' <span class="muted small">@' + esc(p.username) + '</span></h3>' +
      UI.kv('Role', esc(p.role)) + UI.kv('Approval', esc(p.approval || '')) + UI.kv('Member since', esc(p.joinedOn || '')) +
      UI.kv('Visible to other players', esc([['showPhone', 'mobile number'], ['showEmail', 'email'], ['showPhoto', 'picture'], ['showStats', 'statistics'], ['allowWhatsapp', 'WhatsApp contact']].filter(function (x) { return r.prefs[x[0]]; }).map(function (x) { return x[1]; }).join(', ') || 'nothing (private)')) + UI.kv('Club news on WhatsApp', r.prefs.marketingWhatsapp ? 'Yes' : 'No') +
      Object.keys(PURPOSE_TEXT).map(function (k) { var c = latest[k]; return UI.kv(PURPOSE_TEXT[k], c ? esc((c.granted ? 'yes' : 'no') + ' · v' + (c.version || '?') + ' · ' + when(c.at)) : 'no record'); }).join('') +
      (p.anonymized ? UI.banner('This account is anonymised.', 'ok') : '<div class="row wrap"><button class="btn ghost small" data-act="pa-export" data-id="' + esc(p.id) + '" data-r="' + esc(reqId) + '">Export their data (JSON)</button></div>') + '</section>' +
      ((r.requests || []).length ? '<div class="card flat">' + r.requests.map(function (q) { return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(q.kindLabel) + '</b> ' + UI.pill(q.status.replace('_', ' ').toLowerCase(), STATUS_PILL[q.status] || '') + '<br><span class="muted small">' + esc(when(q.createdAt)) + '</span></span></div>'; }).join('') + '</div>' : '') +
      (p.anonymized || p.role === 'admin' ? '' :
        '<form class="card stack-s" data-form="paAnonymize"><h3>Delete (anonymise) this account</h3>' +
        '<p class="muted small">Removes name, contact details, picture, login, alerts and WhatsApp message content. Match results stay under "Former player". This cannot be undone. Export their data first if they asked for a copy.</p>' +
        (r.blockers.length ? '<div class="banner bad" role="alert">Not possible yet: ' + esc(r.blockers.map(function (b) { return b.kind.toLowerCase() + ' "' + b.name + '"'; }).join(', ')) + '. Remove them from these first, or wait until they finish.</div>' :
          '<input type="hidden" name="playerId" value="' + esc(p.id) + '"><input type="hidden" name="requestId" value="' + esc(reqId) + '">' +
          '<label class="field"><span>Type the username <b>' + esc(p.username) + '</b> to confirm</span><input class="input" name="confirm" autocomplete="off" required></label>' +
          '<button class="btn danger" type="submit">Anonymise account</button>') + '</form>');
  }
  function consentsTab() {
    var r = ad.data.consents;
    if (!r) return waiting('consents');
    var sm = r.summary || {};
    return '<div class="stats">' + Object.keys(PURPOSE_TEXT).map(function (k) { var x = sm[k] || {}; return tile(PURPOSE_TEXT[k] + ': yes / no', (x.granted || 0) + ' / ' + (x.refused || 0)); }).join('') + '</div>' +
      '<p class="muted small">Latest choice per person. Accounts made before 26da have no record until they confirm in Privacy &amp; my data.</p>' +
      (r.consents.length ? '<div class="card flat">' + r.consents.slice(0, 200).map(function (c) {
        return '<div class="pick" style="cursor:default"><span class="grow">' + personLink(c.playerId, c.playerName) + ' · <b>' + esc(PURPOSE_TEXT[c.purpose] || c.purpose) + '</b> ' + UI.pill(c.granted ? 'yes' : 'no', c.granted ? 'ok' : '') +
          '<br><span class="muted small">' + esc(when(c.at)) + ' · v' + esc(c.version || '?') + ' · ' + esc(c.source) + (c.byAdmin ? ' · by an admin' : '') + '</span></span></div>';
      }).join('') + '</div>' : UI.banner('No consents recorded yet.'));
  }
  function documentsTab() {
    var r = ad.data.documents;
    if (!r) return waiting('documents');
    return '<div class="card flat">' + r.documents.map(function (d) {
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(d.title) + '</b> v' + esc(d.version) + ' ' + UI.pill(d.status.toLowerCase(), STATUS_PILL[d.status] || '') +
        '<br><span class="muted small"><a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.url) + '</a>' + (d.published_at ? ' · published ' + esc(when(d.published_at)) : '') + (d.summary ? ' · ' + esc(d.summary) : '') + '</span></span>' +
        (d.status === 'DRAFT' ? '<button class="btn small" data-act="pa-publish" data-id="' + esc(d.id) + '">Make current</button>' : '') + '</div>';
    }).join('') + '</div>' +
      '<form class="card stack-s" data-form="paDocument"><h3>New version</h3><p class="muted small">Change the page text first (it is a file in the app), then record the new version here. Making it current asks every signed-in person to read it again; it does not change any page.</p>' +
      '<label class="field"><span>Document</span><select class="input" name="kind" required>' + UI.options([['PRIVACY', 'Privacy Policy'], ['TERMS', 'Terms and Conditions'], ['COOKIES', 'Cookie Policy'], ['MARKETING', 'Club news consent text']], 'PRIVACY') + '</select></label>' +
      '<label class="field"><span>Version</span><input class="input" name="version" required placeholder="2.1" maxlength="20"></label>' +
      '<label class="field"><span>What changed</span><textarea class="input" name="summary" rows="2" maxlength="1000"></textarea></label>' +
      '<label class="consent-row"><input type="checkbox" name="makeCurrent" value="true"> <span>Make it the current version now</span></label>' +
      '<button class="btn small" type="submit">Save version</button></form>';
  }
  function retentionTab() {
    var r = ad.data.retention;
    if (!r) return waiting('retention');
    return '<p class="muted small">No period is filled in by the app: the club decides each one (and its legal basis). Automated categories only run when you switch them on, and every run asks for confirmation. Categories marked "by hand" are a reminder to review.</p>' +
      r.policies.map(function (p) {
        return '<form class="card stack-s" data-form="paRetention"><input type="hidden" name="category" value="' + esc(p.category) + '"><h3>' + esc(p.label) + ' ' + UI.pill(p.automated ? p.action.toLowerCase() : 'by hand', p.automated ? 'gold' : '') + '</h3>' +
          '<p class="muted small">' + esc(p.description) + (p.last_run_at ? ' Last run ' + esc(when(p.last_run_at)) + '.' : '') + '</p>' +
          '<label class="field"><span>Keep for (days; empty = not decided)</span><input class="input" type="number" min="1" max="36500" name="retentionDays" value="' + esc(p.retention_days == null ? '' : p.retention_days) + '"></label>' +
          (p.automated ? '<label class="consent-row"><input type="checkbox" name="enabled" value="true"' + (p.enabled ? ' checked' : '') + '> <span>Switched on</span></label>' : '') +
          '<div class="row wrap"><button class="btn small" type="submit">Save</button>' + (p.automated ? '<button class="btn ghost small" type="button" data-act="pa-ret-preview" data-cat="' + esc(p.category) + '">Preview</button><button class="btn danger small" type="button" data-act="pa-ret-run" data-cat="' + esc(p.category) + '"' + (p.enabled && p.retention_days ? '' : ' disabled') + '>Run now</button>' : '') + '</div></form>';
      }).join('');
  }
  function incidentForm(i) {
    i = i || {};
    var d = function (v) { return v ? String(v).slice(0, 10) : ''; };
    return '<form class="stack-s" data-form="paIncident">' + (i.id ? '<input type="hidden" name="id" value="' + esc(i.id) + '">' : '') +
      '<label class="field"><span>Title</span><input class="input" name="title" required maxlength="200" value="' + esc(i.title || '') + '"></label>' +
      '<div class="row wrap"><label class="field"><span>Severity</span><select class="input" name="severity">' + UI.options([['LOW', 'Low'], ['MEDIUM', 'Medium'], ['HIGH', 'High'], ['CRITICAL', 'Critical']], i.severity || 'MEDIUM') + '</select></label>' +
      '<label class="field"><span>Status</span><select class="input" name="status">' + UI.options([['OPEN', 'Open'], ['CONTAINED', 'Contained'], ['RESOLVED', 'Resolved'], ['CLOSED', 'Closed']], i.status || 'OPEN') + '</select></label>' +
      '<label class="field"><span>Detected on</span><input class="input" type="date" name="detectedAt" value="' + esc(d(i.detected_at)) + '"></label></div>' +
      '<label class="field"><span>What happened</span><textarea class="input" name="description" rows="3" maxlength="4000">' + esc(i.description || '') + '</textarea></label>' +
      '<label class="field"><span>Data involved</span><input class="input" name="dataCategories" maxlength="500" value="' + esc(i.data_categories || '') + '"></label>' +
      '<label class="field"><span>People affected (number)</span><input class="input" type="number" min="0" name="affectedCount" value="' + esc(i.affected_count == null ? '' : i.affected_count) + '"></label>' +
      '<label class="field"><span>Actions taken</span><textarea class="input" name="actions" rows="2" maxlength="4000">' + esc(i.actions || '') + '</textarea></label>' +
      '<div class="row wrap"><label class="field"><span>Regulator told on</span><input class="input" type="date" name="regulatorNotifiedAt" value="' + esc(d(i.regulator_notified_at)) + '"></label>' +
      '<label class="field"><span>People told on</span><input class="input" type="date" name="peopleNotifiedAt" value="' + esc(d(i.people_notified_at)) + '"></label></div>' +
      '<button class="btn small" type="submit">' + (i.id ? 'Save' : 'Record incident') + '</button></form>';
  }
  function incidentsTab() {
    var r = ad.data.incidents;
    if (!r) return waiting('incidents');
    return '<p class="muted small">Record any loss, leak or unauthorised access of personal data. Whether and when to tell the regulator or the people affected is a legal decision: see docs/DATA_PROTECTION_FINAL_REPORT.md.</p>' +
      r.incidents.map(function (i) { return '<details class="card"><summary><b>' + esc(i.title) + '</b> ' + UI.pill(i.severity.toLowerCase(), i.severity === 'HIGH' || i.severity === 'CRITICAL' ? 'bad' : 'gold') + ' ' + UI.pill(i.status.toLowerCase(), STATUS_PILL[i.status] || '') + ' <span class="muted small">' + esc(when(i.created_at)) + '</span></summary>' + incidentForm(i) + '</details>'; }).join('') +
      '<section class="card stack-s"><h3>New incident</h3>' + incidentForm(null) + '</section>';
  }
  function auditTab() {
    var r = ad.data.audit;
    if (!r) return waiting('audit');
    return r.items.length ? '<div class="card flat">' + r.items.map(function (a) {
      return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(a.action) + '</b> <span class="muted small">' + esc(when(a.at)) + ' · by ' + esc(a.actor) + (a.player ? ' · ' : '') + '</span>' + (a.player ? personLink(a.playerId, a.player) : '') +
        (a.detail ? '<br><span class="small">' + esc(a.detail) + '</span>' : '') + '</span></div>';
    }).join('') + '</div>' : UI.banner('Nothing logged yet.');
  }

  V.coach_privacy = function () {
    if (!isAdmin()) return UI.empty('Admins only', 'Only an admin can open the Data Protection page.', '<a class="btn" href="#/coach">Dashboard</a>');
    var head = '<div><h1>Data protection</h1><p class="muted">Privacy requests, consents, policy versions, retention, incidents and the audit log.</p></div>';
    if (S.mode !== 'supabase') return '<div class="stack">' + head + UI.banner('Data protection tools need the Supabase server. They are not available in demo or Google Sheet mode.') + '</div>';
    var q = (UI.route && UI.route.query) || {}, tab = q.tab || 'requests';
    if (!TABS.some(function (t) { return t[0] === tab; })) tab = 'requests';
    if (tab === 'person' && q.p !== undefined && q.p !== ad.personId) ad.personId = q.p;
    load(tab);
    var body = tab === 'person' ? personTab() : tab === 'consents' ? consentsTab() : tab === 'documents' ? documentsTab() : tab === 'retention' ? retentionTab() : tab === 'incidents' ? incidentsTab() : tab === 'audit' ? auditTab() : requestsTab();
    return '<div class="stack">' + head + UI.tabs('#/coach/privacy', TABS, tab) + body + '</div>';
  };

  // ------------------------------------------------------------ actions
  function saved(r, msg, tabs) {
    if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return false; }
    if (msg) UI.toast(msg);
    (tabs || []).forEach(reload); delete ad.data.audit;
    UI.render(true);
    return true;
  }
  A['pa-filter'] = function (el) { ad.status = el.dataset.v || ''; reload('requests'); UI.render(true); };
  F.paRequest = function (form, d) { return S.privacy('admin/request/update', { id: d.id, status: d.status, response: d.response, targetDate: d.targetDate }).then(function (r) { saved(r, 'Saved.', ['requests']); }); };
  F.paPick = function (form, d) { UI.go('#/coach/privacy?tab=person&p=' + encodeURIComponent(d.p || '')); };
  A['pa-export'] = function (el) {
    el.disabled = true;
    S.privacy('admin/export', { playerId: el.dataset.id, requestId: el.dataset.r || '' }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not export.', true); return; }
      UI.downloadJson(r.data, r.filename);
      UI.toast('Downloaded: ' + r.filename + '. Send it to the person through a private channel, then delete your copy.');
      delete ad.data.audit;
    });
  };
  F.paAnonymize = function (form, d) {
    if (!window.confirm('Anonymise this account now? This cannot be undone.')) return;
    return S.privacy('admin/anonymize', { playerId: d.playerId, confirm: d.confirm, requestId: d.requestId || '' }).then(function (r) {
      if (saved(r, 'Account anonymised.', [])) { reloadAll(); if (S.refresh) S.refresh(); UI.render(true); }
    });
  };
  A['pa-publish'] = function (el) {
    if (!window.confirm('Make this the current version? Everyone will be asked to read it again.')) return;
    el.disabled = true;
    S.privacy('admin/document/publish', { id: el.dataset.id }).then(function (r) { el.disabled = false; saved(r, 'Published.', ['documents']); });
  };
  F.paDocument = function (form, d) { return S.privacy('admin/document/save', { kind: d.kind, version: d.version, summary: d.summary, makeCurrent: d.makeCurrent === 'true' }).then(function (r) { saved(r, 'Version saved.', ['documents']); }); };
  F.paRetention = function (form, d) { return S.privacy('admin/retention/save', { category: d.category, retentionDays: d.retentionDays, enabled: d.enabled === 'true' }).then(function (r) { saved(r, 'Saved.', ['retention']); }); };
  A['pa-ret-preview'] = function (el) {
    el.disabled = true;
    S.privacy('admin/retention/preview', { category: el.dataset.cat }).then(function (r) {
      el.disabled = false;
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not preview.', true); return; }
      UI.toast(r.count + ' record' + (r.count === 1 ? '' : 's') + ' older than ' + String(r.cutoff || '').slice(0, 10) + ' would be handled.');
    });
  };
  A['pa-ret-run'] = function (el) {
    var typed = window.prompt('This changes stored records and cannot be undone. Type RUN to continue.');
    if (typed == null) return;
    el.disabled = true;
    S.privacy('admin/retention/run', { category: el.dataset.cat, confirm: typed }).then(function (r) { el.disabled = false; saved(r, r && r.ok ? r.count + ' record' + (r.count === 1 ? '' : 's') + ' handled.' : '', ['retention']); });
  };
  F.paIncident = function (form, d) { return S.privacy('admin/incident/save', d).then(function (r) { saved(r, 'Saved.', ['incidents']); }); };
})();
