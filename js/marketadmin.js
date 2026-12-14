/*
 * v26ch: Padel Community Marketplace, phase 6: the organizer and admin screens (moderation).
 *   #/coach/market[?f=PENDING&q=]     Marketplace management: the 10 numbers as tiles, and the listings table (ID, title, type, player,
 *                                     category, submitted, status, priority, review) with filters All / Pending / For Sale / Free /
 *                                     Looking For / Lost / Found / Reported / Suspended / Completed; urgent first in Pending
 *   #/coach/market/l/<id>             review one listing: as players see it, private details, pictures waiting, the waiting edit side
 *                                     by side with the live text, the actions the server allows (with a reason box where one is
 *                                     needed), reports and the full history
 *   #/coach/market/reports[?s=OPEN]   reports grouped by listing: Dismiss, or Uphold with Suspend / Remove
 *   #/coach/market/settings           admins: switch on/off, expiry and limits, organizer number for returns, guidelines, categories,
 *                                     locations, who moderates, who may not post, setup check. Organizers see the lists read only.
 * Every action goes to market/admin/* where the server checks the moderator again (never on their own listing).
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes, H = UI.mkHost;
  var BASE = '#/coach/market';
  var ma = fresh();
  function fresh() { return { uid: '', dash: {}, one: {}, reports: {}, settings: null, cats: null, locs: null, access: null, health: null, loading: {}, open: '', busy: '', who: '' }; }
  function same() { H.same(); if (ma.uid !== H.uid()) { ma = fresh(); ma.uid = H.uid(); } }
  function isAdmin() { return S.role && S.role() === 'admin'; }
  function onPage() { return UI.route && UI.route.parts[0] === 'coach' && UI.route.parts[1] === 'market'; }
  function rerender() { if (onPage()) UI.render(true); }
  function loading() { return '<div class="loading" role="status">Loading…</div>'; }
  function errorBox(m) { return m ? '<div class="banner bad" role="alert">' + esc(m) + '</div>' : ''; }
  function when(v) { if (!v) return ''; var d = new Date(v); return isNaN(d.getTime()) ? String(v) : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  function fetch(slot, key, action, args, force) {
    same();
    var store = ma[slot], cur = key == null ? store : store[key], lk = slot + '|' + (key || '');
    if ((cur && !force) || ma.loading[lk]) return cur;
    ma.loading[lk] = true;
    H.call(action, args || {}).then(function (r) {
      ma.loading[lk] = false;
      var val = r && r.ok ? r : { error: (r && r.error) || 'Could not load.' };
      if (key == null) ma[slot] = val; else ma[slot][key] = val;
      rerender();
    });
    return key == null ? ma[slot] : ma[slot][key];
  }
  function dropAll(id) { ma.dash = {}; ma.reports = {}; if (id) delete ma.one[id]; H.drop(id); }

  var STATUS_CLS = { PUBLISHED: 'ok', PENDING: 'warn', CHANGES: 'warn', REJECTED: 'bad', SUSPENDED: 'bad', REMOVED: 'bad', COMPLETED: 'ok' };
  var FILTERS = [['ALL', 'All'], ['PENDING', 'Pending'], ['SALE', 'For Sale'], ['FREE', 'Free'], ['WANTED', 'Looking For'], ['LOST', 'Lost'], ['FOUND', 'Found'], ['REPORTED', 'Reported'], ['SUSPENDED', 'Suspended'], ['COMPLETED', 'Completed']];
  var TILES = [['total', 'Total listings', 'ALL'], ['pending', 'Pending approval', 'PENDING'], ['published', 'Published', 'ALL'], ['sale', 'For Sale', 'SALE'], ['free', 'Free items', 'FREE'],
    ['wanted', 'Looking For', 'WANTED'], ['lost', 'Lost items', 'LOST'], ['found', 'Found items', 'FOUND'], ['resolved', 'Lost & Found resolved', 'COMPLETED'], ['reported', 'Reported', 'REPORTED']];
  UI.marketAdminTiles = TILES;
  function nav(cur) {
    var t = [['', 'Listings'], ['reports', 'Reports'], ['settings', isAdmin() ? 'Settings' : 'Lists']];
    return '<nav class="seg mk-tabs" role="tablist" aria-label="Marketplace management">' + t.map(function (x) {
      return '<a role="tab" href="' + BASE + (x[0] ? '/' + x[0] : '') + '" aria-selected="' + (cur === x[0]) + '">' + esc(x[1]) + '</a>';
    }).join('') + '</nav>';
  }
  function head(cur) {
    return '<div class="row between wrap"><h1>Marketplace management</h1><a class="btn ghost small" href="#/market">Open the marketplace</a></div>' + nav(cur);
  }

  // ------------------------------------------------------------ dashboard
  function dashKey(f, q) { return f + '|' + q; }
  function dashboard() {
    var f = String(UI.route.query.f || 'ALL').toUpperCase(), q = String(UI.route.query.q || '').trim();
    if (!FILTERS.some(function (x) { return x[0] === f; })) f = 'ALL';
    var r = fetch('dash', dashKey(f, q), 'market/admin/dashboard', { filter: f, q: q, offset: 0 });
    var out = head('');
    if (!r) return '<div class="stack mk">' + out + loading() + '</div>';
    if (r.error) return '<div class="stack mk">' + out + errorBox(r.error) + '</div>';
    var st = r.stats || {};
    out += '<div class="mk-tiles">' + TILES.map(function (t) {
      return '<a class="stat mk-tile-stat' + (t[0] === 'pending' && st.pending ? ' warn' : '') + (t[0] === 'reported' && st.reported ? ' bad' : '') + '" href="' + BASE + (t[2] === 'ALL' ? '' : '?f=' + t[2]) + '"><b>' + esc(st[t[0]] || 0) + '</b><span>' + esc(t[1]) + '</span></a>';
    }).join('') + '</div>';
    out += '<div class="seg mk-filters" role="tablist" aria-label="Filter listings">' + FILTERS.map(function (x) {
      return '<a role="tab" href="' + BASE + (x[0] === 'ALL' ? '' : '?f=' + x[0]) + (q ? (x[0] === 'ALL' ? '?' : '&') + 'q=' + encodeURIComponent(q) : '') + '" aria-selected="' + (f === x[0]) + '">' + esc(x[1]) + '</a>';
    }).join('') + '</div>';
    out += '<form class="mk-search" data-form="maSearch" role="search" data-f="' + esc(f) + '"><label class="sr" for="ma-q">Search listings</label>' + H.ico('search', 18) + '<input class="input" id="ma-q" name="q" type="search" placeholder="Search by ID, title or description" value="' + esc(q) + '"></form>';
    var rows = r.rows || [];
    if (!rows.length) return '<div class="stack mk">' + out + UI.empty(f === 'PENDING' ? 'Nothing waiting' : 'No listings', f === 'PENDING' ? 'Every listing has been reviewed.' : 'No listings match.') + '</div>';
    out += '<div class="table-wrap card flat"><table class="tbl mk-table"><thead><tr><th>ID</th><th>Title</th><th>Type</th><th>Player</th><th>Category</th><th>Submitted</th><th>Status</th><th>Priority</th><th><span class="sr">Actions</span></th></tr></thead><tbody>' +
      rows.map(function (x) {
        var flags = (x.openReports ? UI.pill(x.openReports + ' report' + (x.openReports === 1 ? '' : 's'), 'bad') : '') + (x.editWaiting ? UI.pill('Edit waiting', 'warn') : '') + (x.isTest ? UI.pill('Test') : '') + (x.own ? UI.pill('Yours') : '');
        return '<tr><td data-l="ID"><code class="small">' + esc(String(x.id).replace(/^ml_/, '').slice(0, 8)) + '</code></td><td data-l="Title"><a href="' + BASE + '/l/' + encodeURIComponent(x.id) + '"><b>' + esc(x.title) + '</b></a>' + (flags ? '<div class="row wrap mk-flags">' + flags + '</div>' : '') + '</td>' +
          '<td data-l="Type">' + H.kindBadge(x.kind) + '</td><td data-l="Player">' + esc(x.playerName) + '</td><td data-l="Category">' + esc(x.categoryName || '–') + '</td><td data-l="Submitted">' + esc(when(x.submittedAt)) + '</td>' +
          '<td data-l="Status">' + UI.pill(x.statusLabel || x.status, STATUS_CLS[x.status] || '') + '</td><td data-l="Priority">' + (x.priority === 'URGENT' ? '<span class="mk-flag urgent">Urgent</span>' : '<span class="muted small">Normal</span>') + '</td>' +
          '<td><a class="btn small' + (x.status === 'PENDING' || x.editWaiting || x.openReports ? ' gold' : ' ghost') + '" href="' + BASE + '/l/' + encodeURIComponent(x.id) + '">Review</a></td></tr>';
      }).join('') + '</tbody></table></div>';
    if (r.total > rows.length) out += '<div class="mk-more"><button type="button" class="btn ghost" data-act="ma-more" data-f="' + esc(f) + '" data-q="' + esc(q) + '"' + (ma.busy === 'more' ? ' disabled' : '') + '>' + (ma.busy === 'more' ? 'Loading…' : 'Load more') + '</button><span class="muted small">Showing ' + rows.length + ' of ' + r.total + '</span></div>';
    return '<div class="stack mk">' + out + '</div>';
  }
  A['ma-more'] = function (el) {
    var f = el.dataset.f, q = el.dataset.q, cur = ma.dash[dashKey(f, q)];
    if (!cur || !cur.rows || ma.busy) return;
    ma.busy = 'more'; UI.render(true);
    H.call('market/admin/dashboard', { filter: f, q: q, offset: cur.rows.length }).then(function (r) {
      ma.busy = '';
      if (r && r.ok) { var seen = {}; cur.rows.forEach(function (x) { seen[x.id] = 1; }); cur.rows = cur.rows.concat((r.rows || []).filter(function (x) { return !seen[x.id]; })); cur.total = r.total; }
      else UI.toast((r && r.error) || 'Could not load more.', true);
      rerender();
    });
  };
  F.maSearch = function (form, d) { var f = form.dataset.f || 'ALL'; UI.go(BASE + '?' + (f !== 'ALL' ? 'f=' + f + '&' : '') + 'q=' + encodeURIComponent(String(d.q || '').trim())); };

  // ------------------------------------------------------------ review one listing
  var OPS = {
    approve: ['Approve', 'gold'], reject: ['Reject', 'danger', 'reason'], changes: ['Request changes', '', 'reason'], suspend: ['Suspend', 'danger', 'reason'], reinstate: ['Reinstate', ''],
    remove: ['Remove', 'danger', 'reason'], feature: ['Feature', 'ghost', 'days'], unfeature: ['Stop featuring', 'ghost'], urgent: ['Mark urgent', 'ghost'], normal: ['Not urgent', 'ghost'],
    extend: ['Extend', 'ghost', 'days'], resolve: ['Mark resolved', ''], revisionApprove: ['Approve the edit', 'gold'], revisionReject: ['Reject the edit', 'danger', 'reason']
  };
  UI.marketAdminOps = OPS;
  var REASON_HINT = { reject: 'Why it cannot be published (the player sees this).', changes: 'What the player should change.', suspend: 'Why it is suspended (the player sees this).', remove: 'Why it is removed (the player sees this).', revisionReject: 'Why the edit is not approved.' };
  var FIELD_LABEL = { title: 'Title', description: 'Description', category_id: 'Category', condition: 'Condition', event_date: 'Date', place: 'Place', extra: 'Details', private_details: 'Private details', pictures: 'Pictures' };
  function liveValue(l, k) {
    var meta = H.meta() || {};
    if (k === 'category_id') return l.categoryName || '';
    if (k === 'condition') return l.conditionLabel || '';
    if (k === 'event_date') return l.lf ? l.lf.date : '';
    if (k === 'place') return l.lf ? l.lf.place : '';
    if (k === 'extra') return l.lf ? l.lf.extra : '';
    if (k === 'private_details') return l.privateDetails || '';
    return l[k] == null ? '' : String(l[k]);
  }
  function newValue(k, v) {
    var meta = H.meta() || {};
    if (k === 'category_id') { var c = (meta.categories || []).filter(function (x) { return x.id === v; })[0]; return c ? c.name : (v || ''); }
    if (k === 'condition') { var d = (meta.conditions || []).filter(function (x) { return x.key === v; })[0]; return d ? d.label : (v || ''); }
    if (k === 'pictures') return 'New or removed pictures (marked below)';
    return v == null ? '' : String(v);
  }
  function revisionBox(l) {
    if (!l.revision) return '';
    var p = l.revision.payload || {};
    return '<section class="card stack-s mk-rev"><h3>Edit waiting for approval</h3><p class="muted small">Sent ' + esc(when(l.revision.createdAt)) + '. Players see the live version until it is approved.</p><div class="table-wrap"><table class="tbl mk-diff"><thead><tr><th>Field</th><th>Live now</th><th>Edited</th></tr></thead><tbody>' +
      Object.keys(p).map(function (k) { return '<tr><td>' + esc(FIELD_LABEL[k] || k) + '</td><td class="pre-wrap">' + (k === 'pictures' ? '' : esc(liveValue(l, k))) + '</td><td class="pre-wrap mk-new">' + esc(newValue(k, p[k])) + '</td></tr>'; }).join('') + '</tbody></table></div></section>';
  }
  function pictures(l) {
    var imgs = l.images || [];
    if (!imgs.length) return '<p class="muted small">No pictures.</p>';
    return '<div class="mk-pics">' + imgs.map(function (im, i) {
      var tag = im.state === 'PENDING' ? '<span class="mk-pic-tag">New, waiting</span>' : im.state === 'REMOVING' ? '<span class="mk-pic-tag bad">Being removed</span>' : '';
      return '<div class="mk-pic-edit' + (im.state === 'REMOVING' ? ' removing' : '') + '"><a href="' + esc(UI.safeImg(im.url)) + '" target="_blank" rel="noopener"><img src="' + esc(UI.safeImg(im.url)) + '" alt="Picture ' + (i + 1) + '"></a>' + tag + (im.primary ? '<span class="mk-pic-main">Main</span>' : '') +
        '<button type="button" class="mk-pic-x" data-act="ma-img-remove" data-id="' + esc(l.id) + '" data-img="' + esc(im.id) + '" aria-label="Remove picture ' + (i + 1) + '">&times;</button></div>';
    }).join('') + '</div>';
  }
  function actions(l) {
    var ops = l.modActions || [];
    if (l.mine) return UI.banner('This is your own listing. Another organizer or an admin has to review it.', 'warn');
    if (!ops.length) return '<p class="muted small">No actions for this listing now.</p>';
    var open = ma.open && ma.open.split('|')[0] === l.id ? ma.open.split('|')[1] : '';
    var buttons = '<div class="row wrap mk-acts">' + ops.map(function (op) {
      var o = OPS[op] || [op, 'ghost'], label = op === 'resolve' ? (l.kind === 'LOST' ? 'Mark recovered' : 'Mark returned to owner') : o[0];
      return '<button type="button" class="btn small ' + o[1] + '" data-act="ma-op" data-op="' + esc(op) + '" data-id="' + esc(l.id) + '" data-version="' + esc(l.version) + '"' + (open === op ? ' aria-expanded="true"' : '') + '>' + esc(label) + '</button>';
    }).join('') + '</div>';
    var box = '';
    if (open && OPS[open] && OPS[open][2]) {
      var need = OPS[open][2];
      box = '<form class="card stack-s mk-reason" data-form="maOp" data-id="' + esc(l.id) + '" data-op="' + esc(open) + '" data-version="' + esc(l.version) + '"><b>' + esc(OPS[open][0]) + '</b>' +
        (need === 'reason' ? '<label class="field"><span>' + esc(REASON_HINT[open] || 'Reason') + '</span><textarea class="input" name="reason" rows="3" maxlength="500" required></textarea></label>' :
          '<label class="field"><span>For how many days?</span><select class="input" name="days">' + (open === 'feature' ? [3, 7, 14] : [7, 14, 30, 60]).map(function (d) { return '<option value="' + d + '"' + (d === (open === 'feature' ? 7 : 30) ? ' selected' : '') + '>' + d + ' days</option>'; }).join('') + '</select></label>') +
        '<div class="row wrap"><button class="btn ' + (OPS[open][1] === 'danger' ? 'danger' : 'gold') + '" type="submit">' + esc(OPS[open][0]) + '</button><button class="btn ghost" type="button" data-act="ma-cancel">Cancel</button></div></form>';
    }
    return buttons + box;
  }
  function history(list) {
    if (!list || !list.length) return '<p class="muted small">No history yet.</p>';
    return '<ol class="mk-history">' + list.map(function (h) {
      return '<li><span class="muted small">' + esc(when(h.at)) + '</span> <b>' + esc(String(h.action || '').replace(/_/g, ' ').toLowerCase()) + '</b> by ' + esc(h.by || h.role) +
        (h.from && h.to && h.from !== h.to ? ' <span class="muted small">(' + esc(h.from) + ' → ' + esc(h.to) + ')</span>' : '') + (h.reason ? '<div class="small pre-wrap">' + esc(h.reason) + '</div>' : '') + '</li>';
    }).join('') + '</ol>';
  }
  function reportsList(reps) {
    if (!reps || !reps.length) return '';
    return UI.sectionHead('Reports', UI.pill(String(reps.filter(function (r) { return r.status === 'OPEN'; }).length) + ' open', 'bad')) + '<section class="card flat">' + reps.map(function (r) {
      return '<div class="pad stack-s mk-report-row"><div class="row between wrap"><b>' + esc(r.reasonLabel || r.reason) + '</b>' + UI.pill(r.status, r.status === 'OPEN' ? 'bad' : '') + '</div>' +
        (r.details ? '<p class="small pre-wrap">' + esc(r.details) + '</p>' : '') + '<span class="muted small">' + esc(r.by) + ' · ' + esc(when(r.at)) + (r.reviewedBy ? ' · reviewed by ' + esc(r.reviewedBy) : '') + '</span>' + (r.note ? '<p class="small muted">' + esc(r.note) + '</p>' : '') + '</div>';
    }).join('') + '</section>';
  }
  function review(id) {
    var r = fetch('one', id, 'market/admin/get', { id: id }), back = '<a class="muted small" href="' + BASE + '">← Marketplace management</a>';
    H.meta();
    if (!r) return '<div class="stack mk">' + back + loading() + '</div>';
    if (r.error) return '<div class="stack mk">' + back + errorBox(r.error) + '</div>';
    var l = r.listing, lf = l.lf, rows = [];
    rows.push(['Status', UI.pill(l.statusLabel || l.status, STATUS_CLS[l.status] || '') + (l.isTest ? ' ' + UI.pill('Test') : '')]);
    rows.push(['Posted by', esc(l.playerName)]);
    rows.push(['Price', esc(H.priceLine(l))]);
    if (l.categoryName) rows.push(['Category', esc(l.categoryName)]);
    if (l.conditionLabel) rows.push(['Condition', esc(l.conditionLabel)]);
    if (lf) { rows.push(['Date', esc(lf.date ? H.shortDay(lf.date) : 'Not given')]); if (lf.place) rows.push(['Place', esc(lf.place)]); rows.push(['Return through an organizer', lf.assisted ? 'Yes' : 'No']); }
    if (l.locationName || l.locationText) rows.push(['Location', esc([l.locationName, l.locationText].filter(Boolean).join(' · '))]);
    rows.push(['WhatsApp contact', esc(l.contactMode === 'OTHER' ? 'Another number: ' + (l.contactPhone || '') : l.contactMode === 'ORGANIZER' ? 'The organizers' : 'Registered number')]);
    rows.push(['Submitted', esc(when(l.submittedAt))]);
    if (l.approvedAt) rows.push(['Approved', esc(when(l.approvedAt))]);
    if (l.expiresAt) rows.push(['Ends', esc(H.shortDay(l.expiresAt))]);
    rows.push(['Views / contacts', esc((l.views || 0) + ' / ' + (l.contacts || 0))]);
    if (l.reason) rows.push(['Last reason', esc(l.reason)]);
    return '<div class="stack mk mk-review">' + back +
      '<div class="row wrap">' + H.kindBadge(l.kind) + (l.priority === 'URGENT' ? '<span class="mk-flag urgent">Urgent</span>' : '') + (l.featured ? '<span class="mk-flag feat">Featured</span>' : '') + '</div><h1 class="mk-dtitle">' + esc(l.title) + '</h1>' +
      '<section class="card stack-s"><h3>Actions</h3>' + actions(l) + '</section>' + revisionBox(l) +
      '<div class="mk-dgrid"><div class="stack-s"><h3>Pictures</h3>' + pictures(l) + '</div><section class="card flat mk-facts">' + rows.map(function (x) { return UI.kv(x[0], x[1]); }).join('') + '</section></div>' +
      (l.description ? '<section class="card stack-s"><h3>Description</h3><p class="pre-wrap">' + esc(l.description) + '</p></section>' : '') +
      (lf && lf.extra ? '<section class="card stack-s"><h3>' + (l.kind === 'FOUND' ? 'More details' : 'Identifying details') + '</h3><p class="pre-wrap">' + esc(lf.extra) + '</p></section>' : '') +
      (l.kind === 'FOUND' ? '<section class="card stack-s mk-private"><h3>Private details</h3><p class="muted small">Only the finder and the organizers see this.</p><p class="pre-wrap">' + esc(l.privateDetails || 'None given.') + '</p></section>' : '') +
      reportsList(r.reports) + UI.sectionHead('History') + '<section class="card stack-s">' + history(r.history) + '</section>' +
      '<p><a class="small" href="#/market/l/' + encodeURIComponent(l.id) + '">See it as players do ›</a></p></div>';
  }
  function runOp(id, op, version, extra) {
    if (ma.busy) return Promise.resolve();
    ma.busy = op;
    return H.call('market/admin/moderate', Object.assign({ id: id, op: op, version: version }, extra || {})).then(function (r) {
      ma.busy = '';
      if (!r || !r.ok) { UI.toast((r && r.error) || 'That did not work.', true); if (r && /changed|version/i.test(r.error || '')) { delete ma.one[id]; } UI.render(true); return; }
      ma.open = ''; dropAll(id); if (r.listing) H.put(r.listing);
      UI.toast({ approve: 'Approved and published.', reject: 'Rejected. The player is told why.', changes: 'Changes requested.', suspend: 'Suspended.', reinstate: 'Published again.', remove: 'Removed.', feature: 'Featured.', unfeature: 'No longer featured.',
        urgent: 'Marked urgent.', normal: 'No longer urgent.', extend: 'Extended.', resolve: 'Marked resolved.', revisionApprove: 'Edit approved: it is live.', revisionReject: 'Edit rejected.' }[op] || 'Done.');
      fetch('one', id, 'market/admin/get', { id: id }, true); UI.render(true);
    });
  }
  var CONFIRM = { approve: 'Approve and publish this listing?', resolve: 'Mark this item as back with its owner? The listing closes.', reinstate: 'Publish this listing again?', revisionApprove: 'Make the edited version live?' };
  A['ma-op'] = function (el) {
    var op = el.dataset.op, o = OPS[op] || [];
    if (o[2]) { ma.open = el.dataset.id + '|' + op; UI.render(true); var t = document.querySelector('.mk-reason textarea, .mk-reason select'); if (t) t.focus(); return; }
    if (CONFIRM[op] && !window.confirm(CONFIRM[op])) return;
    el.disabled = true;
    runOp(el.dataset.id, op, el.dataset.version);
  };
  A['ma-cancel'] = function () { ma.open = ''; UI.render(true); };
  F.maOp = function (form, d) {
    var op = form.dataset.op, need = (OPS[op] || [])[2];
    if (need === 'reason' && String(d.reason || '').trim().length < 3) { UI.toast('Write the reason for the player.', true); return; }
    return runOp(form.dataset.id, op, form.dataset.version, need === 'reason' ? { reason: d.reason } : { days: Number(d.days) || undefined });
  };
  A['ma-img-remove'] = function (el) {
    var reason = window.prompt('Remove this picture? Write a short reason for the player (optional).', '');
    if (reason === null) return;
    H.call('market/image/remove', { id: el.dataset.id, imageId: el.dataset.img, reason: reason }).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not remove the picture.', true); return; }
      UI.toast('Picture removed.'); dropAll(el.dataset.id); fetch('one', el.dataset.id, 'market/admin/get', { id: el.dataset.id }, true); UI.render(true);
    });
  };

  // ------------------------------------------------------------ reports
  function reportsPage() {
    var s = String(UI.route.query.s || 'OPEN').toUpperCase(); if (['OPEN', 'UPHELD', 'DISMISSED'].indexOf(s) < 0) s = 'OPEN';
    var r = fetch('reports', s, 'market/admin/reports', { status: s }), out = head('reports');
    out += '<div class="seg mk-filters" role="tablist" aria-label="Report status">' + [['OPEN', 'Open'], ['UPHELD', 'Upheld'], ['DISMISSED', 'Dismissed']].map(function (x) { return '<a role="tab" href="' + BASE + '/reports' + (x[0] === 'OPEN' ? '' : '?s=' + x[0]) + '" aria-selected="' + (s === x[0]) + '">' + esc(x[1]) + '</a>'; }).join('') + '</div>';
    if (!r) return '<div class="stack mk">' + out + loading() + '</div>';
    if (r.error) return '<div class="stack mk">' + out + errorBox(r.error) + '</div>';
    if (!r.groups.length) return '<div class="stack mk">' + out + UI.empty(s === 'OPEN' ? 'No open reports' : 'Nothing here', s === 'OPEN' ? 'Nobody has reported a listing.' : 'No reports with this status.') + '</div>';
    return '<div class="stack mk">' + out + r.groups.map(function (g) {
      var form = s === 'OPEN' ? '<form class="stack-s mk-decide" data-form="maReport" data-id="' + esc(g.listingId) + '" data-version="' + esc(g.version) + '">' +
        '<div class="form-grid"><label class="field"><span>If upheld</span><select class="input" name="op">' + '<option value="">Keep the listing</option><option value="suspend">Suspend it</option><option value="remove">Remove it</option></select></label>' +
        '<label class="field"><span>Note / reason (the player sees the reason if you suspend or remove)</span><input class="input" name="note" maxlength="500"></label></div>' +
        '<div class="row wrap"><button class="btn danger small" type="submit" name="decision" value="UPHOLD">Uphold</button><button class="btn ghost small" type="submit" name="decision" value="DISMISS">Dismiss</button></div></form>' : '';
      return '<section class="card stack-s"><div class="row between wrap"><span class="row wrap">' + (g.kind ? H.kindBadge(g.kind) : '') + '<a href="' + BASE + '/l/' + encodeURIComponent(g.listingId) + '"><b>' + esc(g.title || g.listingId) + '</b></a></span>' + UI.pill(g.reports.length + ' report' + (g.reports.length === 1 ? '' : 's'), s === 'OPEN' ? 'bad' : '') + '</div>' +
        '<span class="muted small">Posted by ' + esc(g.owner || '') + (g.status ? ' · ' + esc(g.status) : '') + '</span>' +
        '<ul class="mk-replist">' + g.reports.map(function (x) { return '<li><b>' + esc(x.reasonLabel || x.reason) + '</b>' + (x.details ? ': ' + esc(x.details) : '') + ' <span class="muted small">(' + esc(x.by) + ', ' + esc(when(x.at)) + ')</span>' + (x.note ? '<div class="muted small">Note: ' + esc(x.note) + '</div>' : '') + '</li>'; }).join('') + '</ul>' + form + '</section>';
    }).join('') + '</div>';
  }
  F.maReport = function (form, d) {
    var decision = d._submitter || 'DISMISS', op = decision === 'UPHOLD' ? (d.op || '') : '';
    if (op && String(d.note || '').trim().length < 3) { UI.toast('Write the reason for the player.', true); return; }
    var args = { listingId: form.dataset.id, decision: decision, note: d.note || '' };
    if (op) { args.op = op; args.reason = d.note; args.version = form.dataset.version; }
    return H.call('market/admin/report', args).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'That did not work.', true); return; }
      UI.toast(decision === 'UPHOLD' ? 'Reports upheld.' : 'Reports dismissed.'); dropAll(form.dataset.id); UI.render(true);
    });
  };

  // ------------------------------------------------------------ settings and lists
  var NUMS = [['expiryDays', 'Listings stay up (days)'], ['lfExpiryDays', 'Lost & Found stays up (days)'], ['warnDays', 'Warn before expiry (days)'], ['perDay', 'New listings per player per day'],
    ['maxOpen', 'Open listings per player'], ['reportsPerDay', 'Reports per player per day'], ['contactsPerHour', 'WhatsApp contacts per player per hour'], ['maxFeatured', 'Featured at the same time']];
  function listCard(title, kind, r, admin) {
    if (!r) return '<section class="card">' + loading() + '</section>';
    if (r.error) return '<section class="card">' + errorBox(r.error) + '</section>';
    var items = r.items || [];
    return '<section class="card stack-s"><h3>' + esc(title) + '</h3><ul class="mk-listadmin">' + items.map(function (c, i) {
      return '<li class="row between wrap' + (c.active ? '' : ' off') + '"><span>' + esc(c.name) + (c.active ? '' : ' <span class="muted small">(hidden)</span>') + '</span>' + (admin ?
        '<span class="row wrap"><button type="button" class="btn ghost small" data-act="ma-move" data-kind="' + kind + '" data-i="' + i + '" data-d="-1"' + (i ? '' : ' disabled') + ' aria-label="Move up">↑</button><button type="button" class="btn ghost small" data-act="ma-move" data-kind="' + kind + '" data-i="' + i + '" data-d="1"' + (i < items.length - 1 ? '' : ' disabled') + ' aria-label="Move down">↓</button>' +
        '<button type="button" class="btn ghost small" data-act="ma-rename" data-kind="' + kind + '" data-id="' + esc(c.id) + '" data-name="' + esc(c.name) + '">Rename</button><button type="button" class="btn ghost small" data-act="ma-toggle" data-kind="' + kind + '" data-id="' + esc(c.id) + '" data-on="' + (c.active ? '0' : '1') + '">' + (c.active ? 'Hide' : 'Show') + '</button></span>' : '') + '</li>';
    }).join('') + '</ul>' + (admin ? '<form class="row wrap mk-addrow" data-form="maAdd" data-kind="' + kind + '"><input class="input" name="name" maxlength="40" required placeholder="Add a ' + (kind === 'categories' ? 'category' : 'location') + '"><button class="btn small" type="submit">Add</button></form>' : '') + '</section>';
  }
  function settingsPage() {
    var admin = isAdmin(), out = head('settings');
    var cats = fetch('cats', null, 'market/admin/categories', { op: 'list' }), locs = fetch('locs', null, 'market/admin/locations', { op: 'list' }), acc = fetch('access', null, 'market/admin/access', {});
    var st = admin ? fetch('settings', null, 'market/admin/settings', {}) : null;
    var html = '';
    if (admin) {
      if (!st) html += '<section class="card">' + loading() + '</section>';
      else if (st.error) html += errorBox(st.error);
      else {
        var s = st.settings, err = ma.setErr || {};
        html += '<form class="card stack mk-settings" data-form="maSettings"><h2>Settings</h2>' +
          '<label class="mk-radio"><input type="checkbox" name="enabled" value="1"' + (s.enabled ? ' checked' : '') + '><span><b>Marketplace open</b>: players can browse and post. When off, only organizers see it.</span></label>' +
          '<div class="form-grid">' + NUMS.map(function (n) { return '<label class="field' + (err[n[0]] ? ' bad' : '') + '"><span>' + esc(n[1]) + '</span><input class="input" type="number" inputmode="numeric" name="' + n[0] + '" value="' + esc(s[n[0]]) + '">' + (err[n[0]] ? '<span class="field-err">' + esc(err[n[0]]) + '</span>' : '') + '</label>'; }).join('') + '</div>' +
          '<label class="field' + (err.assistedPhone ? ' bad' : '') + '"><span>Organizer WhatsApp number for Lost &amp; Found returns (empty = the option is hidden)</span><input class="input" type="tel" name="assistedPhone" value="' + esc(s.assistedPhone || '') + '" placeholder="+971 50 123 4567">' + (err.assistedPhone ? '<span class="field-err">' + esc(err.assistedPhone) + '</span>' : '') + '</label>' +
          '<label class="field' + (err.guidelines ? ' bad' : '') + '"><span>Community guidelines (version ' + esc(s.guidelinesVersion) + '; changing them asks every player to accept again; lines starting with "-" are bullet points)</span><textarea class="input" name="guidelines" rows="8" maxlength="3000">' + esc(s.guidelines || '') + '</textarea>' + (err.guidelines ? '<span class="field-err">' + esc(err.guidelines) + '</span>' : '') + '</label>' +
          '<div><button class="btn gold" type="submit">Save settings</button></div></form>';
      }
    } else html += UI.banner('Only an admin can change the marketplace settings and lists.');
    html += '<div class="grid">' + listCard('Categories', 'categories', cats, admin) + listCard('Locations', 'locations', locs, admin) + '</div>';
    if (acc && !acc.error) {
      html += '<section class="card stack-s"><h3>Who moderates</h3><p class="muted small">Admins always moderate. Nobody moderates their own listing.</p><ul class="mk-listadmin">' + (acc.moderators || []).map(function (m) {
        return '<li class="row between wrap"><span>' + esc(m.name) + ' <span class="muted small">' + esc(m.role) + '</span></span>' + (m.role === 'admin' ? '<span class="muted small">Always</span>' :
          admin ? '<label class="switch" aria-label="' + esc(m.name) + ' moderates"><input type="checkbox" data-change="ma-mod" data-id="' + esc(m.id) + '"' + (m.canModerate ? ' checked' : '') + '><i></i></label>' : (m.canModerate ? 'Yes' : 'No')) + '</li>';
      }).join('') + '</ul></section>';
      html += '<section class="card stack-s"><h3>Players who may not post</h3>' + ((acc.cannotPost || []).length ? '<ul class="mk-listadmin">' + acc.cannotPost.map(function (p) {
        return '<li class="row between wrap"><span>' + esc(p.name) + '</span><button type="button" class="btn ghost small" data-act="ma-post" data-id="' + esc(p.id) + '" data-on="1">Allow posting</button></li>';
      }).join('') + '</ul>' : '<p class="muted small">Everyone may post.</p>') +
        '<form class="row wrap mk-addrow" data-form="maBlock"><label class="sr" for="ma-who">Player</label><input class="input" id="ma-who" name="who" list="ma-players" placeholder="Player name" autocomplete="off"><datalist id="ma-players">' + playerOptions() + '</datalist><button class="btn danger small" type="submit">Stop posting</button></form></section>';
    } else if (acc && acc.error) html += errorBox(acc.error);
    if (admin) html += '<section class="card stack-s"><div class="row between wrap"><h3>Setup check</h3><button type="button" class="btn ghost small" data-act="ma-health">Run the check</button></div>' + healthBox() + '</section>';
    return '<div class="stack mk">' + out + html + '</div>';
  }
  function playerOptions() {
    return ((S.state && S.state.players) || []).filter(function (p) { return p && p.id && !p.is_test_player && p.id !== (S.session && S.session.userId); }).map(function (p) { return '<option value="' + esc(E.fullName(p)) + '" data-id="' + esc(p.id) + '"></option>'; }).join('');
  }
  function healthBox() {
    var h = ma.health;
    if (!h) return '<p class="muted small">Checks the tables, functions, settings, picture links and WhatsApp after a deploy.</p>';
    if (h.busy) return loading();
    if (h.error) return errorBox(h.error);
    return '<ul class="mk-health">' + (h.checks || []).map(function (c) { return '<li class="' + (c.ok ? 'ok' : 'bad') + '">' + (c.ok ? '✓' : '✗') + ' ' + esc(c.name) + (c.detail ? ' <span class="muted small">' + esc(c.detail) + '</span>' : '') + '</li>'; }).join('') + '</ul>';
  }
  A['ma-health'] = function () { ma.health = { busy: true }; UI.render(true); H.call('market/health').then(function (r) { ma.health = r && r.ok ? r : { error: (r && r.error) || 'The check did not run.' }; rerender(); }); };
  F.maSettings = function (form, d) {
    var patch = { enabled: !!form.querySelector('input[name=enabled]:checked'), assistedPhone: d.assistedPhone || '', guidelines: d.guidelines || '' };
    NUMS.forEach(function (n) { patch[n[0]] = Number(d[n[0]]); });
    return H.call('market/admin/settings', { patch: patch }).then(function (r) {
      if (!r || !r.ok) { ma.setErr = {}; ((r && r.errors) || []).forEach(function (e) { ma.setErr[e.field] = e.message; }); UI.toast((r && r.error) || 'Could not save.', true); UI.render(true); return; }
      ma.setErr = {}; ma.settings = r; H.drop(); UI.toast('Settings saved.'); UI.render(true);
    });
  };
  function listAction(kind, args) {
    return H.call('market/admin/' + kind, args).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); return; }
      ma[kind === 'categories' ? 'cats' : 'locs'] = r; H.drop(); UI.render(true);
    });
  }
  F.maAdd = function (form, d) { return listAction(form.dataset.kind, { op: 'create', name: d.name }); };
  A['ma-toggle'] = function (el) { listAction(el.dataset.kind, { op: 'update', id: el.dataset.id, active: el.dataset.on === '1' }); };
  A['ma-rename'] = function (el) { var n = window.prompt('New name', el.dataset.name); if (n && n.trim() && n.trim() !== el.dataset.name) listAction(el.dataset.kind, { op: 'update', id: el.dataset.id, name: n.trim() }); };
  A['ma-move'] = function (el) {
    var cur = ma[el.dataset.kind === 'categories' ? 'cats' : 'locs']; if (!cur || !cur.items) return;
    var ids = cur.items.map(function (c) { return c.id; }), i = Number(el.dataset.i), j = i + Number(el.dataset.d);
    if (j < 0 || j >= ids.length) return;
    var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
    listAction(el.dataset.kind, { op: 'reorder', ids: ids });
  };
  function accessCall(args, msg) {
    return H.call('market/admin/access', args).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not save.', true); ma.access = null; UI.render(true); return; }
      ma.access = r; UI.toast(msg); UI.render(true);
    });
  }
  C['ma-mod'] = function (el) { accessCall({ playerId: el.dataset.id, canModerate: el.checked }, el.checked ? 'Can moderate.' : 'No longer moderates.'); };
  A['ma-post'] = function (el) { accessCall({ playerId: el.dataset.id, canPost: el.dataset.on === '1' }, 'Posting allowed again.'); };
  F.maBlock = function (form, d) {
    var name = String(d.who || '').trim().toLowerCase();
    var p = ((S.state && S.state.players) || []).filter(function (x) { return E.fullName(x).toLowerCase() === name; })[0];
    if (!p) { UI.toast('Choose a player from the list.', true); return; }
    if (!window.confirm('Stop ' + E.fullName(p) + ' from posting in the marketplace? Their current listings stay.')) return;
    return accessCall({ playerId: p.id, canPost: false }, E.fullName(p) + ' can no longer post.');
  };

  // ------------------------------------------------------------ the page
  V.coach_market = function () {
    if (!UI.marketAllowed || !UI.marketAllowed() || !S.isOrganizer()) return '<div class="stack">' + UI.empty('Not available', 'Marketplace management is for organizers and admins with the online server.') + '</div>';
    same();
    var p = UI.route.parts;
    if (p[2] === 'l' && p[3]) return review(decodeURIComponent(p[3]));
    if (p[2] === 'reports') return reportsPage();
    if (p[2] === 'settings') return settingsPage();
    return dashboard();
  };
  /** The number for the menu badge: listings waiting (once the management page has been opened). */
  UI.marketPendingCount = function () { var any = Object.keys(ma.dash).map(function (k) { return ma.dash[k]; }).filter(function (r) { return r && r.stats; })[0]; return any ? (any.stats.pending || 0) + (any.stats.reported || 0) : 0; };
  UI.marketAdminReset = function () { ma = fresh(); };
})();
