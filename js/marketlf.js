/*
 * v26cg: Padel Community Marketplace, phase 5: Lost & Found (pages in js/market.js call in here).
 *   #/market/lost-found        Recently lost, Recently found and Resolved, urgent items first, with "I lost something" /
 *                              "I found something" and how returning a found item works (private details, organizer returns)
 *   on a Lost or Found listing  the resolved banner (Recovered / Returned to owner and when), the organizer-return note, and for
 *                              organizers (not on their own listing) Mark urgent / Not urgent, Extend and Mark recovered / returned
 * The server decides everything again (market/admin/moderate: only moderators, never on their own listing).
 */
(function () {
  'use strict';
  var UI = window.PadelUI, esc = UI.esc, A = UI.acts, H = UI.mkHost;
  var BASE = '#/market', PER = 8;
  var lf = fresh();
  function fresh() { return { uid: '', lists: {}, loading: {}, busy: '' }; }
  function same() { H.same(); if (lf.uid !== H.uid()) { lf = fresh(); lf.uid = H.uid(); } }

  var SECTIONS = [
    { key: 'LOST', title: 'Recently lost', args: { kind: 'LOST' }, more: BASE + '?s=LF&lf=LOST', empty: 'Nothing reported lost right now.' },
    { key: 'FOUND', title: 'Recently found', args: { kind: 'FOUND' }, more: BASE + '?s=LF&lf=FOUND', empty: 'Nothing reported found right now.' },
    { key: 'RESOLVED', title: 'Resolved', args: { kind: 'LF', lf: 'RESOLVED', availability: 'COMPLETED' }, more: BASE + '?s=LF&lf=RESOLVED', empty: 'Items that are recovered or returned show here for 30 days.' }
  ];
  UI.marketLfSections = SECTIONS;
  /** Urgent first, then as the server sorted them (newest first). */
  function urgentFirst(items) {
    return items.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return (b[0].priority === 'URGENT' && b[0].available ? 1 : 0) - (a[0].priority === 'URGENT' && a[0].available ? 1 : 0) || a[1] - b[1]; }).map(function (p) { return p[0]; });
  }
  UI.marketUrgentFirst = urgentFirst;
  function load(sec) {
    same();
    var cur = lf.lists[sec.key];
    if ((cur && Date.now() - cur.at < 60000) || lf.loading[sec.key]) return cur;
    lf.loading[sec.key] = true;
    H.call('market/list', Object.assign({ limit: PER }, sec.args)).then(function (r) {
      lf.loading[sec.key] = false;
      lf.lists[sec.key] = r && r.ok ? { items: r.items || [], total: r.total || 0, at: Date.now() } : { error: (r && r.error) || 'Could not load.', at: Date.now() };
      H.rerender();
    });
    return lf.lists[sec.key];
  }
  function section(sec) {
    var r = load(sec);
    var head = '<div class="section-head"><h2>' + esc(sec.title) + '</h2>' + (r && r.total ? '<a class="small" href="' + esc(sec.more) + '">See all ' + r.total + ' ›</a>' : '') + '</div>';
    if (!r) return head + '<div class="loading" role="status">Loading…</div>';
    if (r.error) return head + '<div class="banner bad" role="alert">' + esc(r.error) + '</div>';
    if (!r.items.length) return head + '<p class="muted mk-lf-empty">' + esc(sec.empty) + '</p>';
    return head + '<div class="mk-grid">' + urgentFirst(r.items).map(H.card).join('') + '</div>';
  }
  function page() {
    same();
    var meta = H.meta(), post = meta && meta.can && meta.can.post;
    var hero = '<header class="mk-hero"><div class="mk-hero-ic lf">' + H.ico('pin', 30) + '</div><div class="grow"><h1>Lost &amp; Found</h1>' +
      '<p class="muted">Lost something at the courts, or found something that is not yours? Help reunite it with its owner.</p></div>' +
      (post ? '<div class="mk-hero-acts"><a class="btn mk-lost-btn" href="' + BASE + '/new?kind=LOST">I lost something</a><a class="btn mk-found-btn" href="' + BASE + '/new?kind=FOUND">I found something</a></div>' : '') + '</header>';
    var how = '<details class="card mk-lf-how"><summary><b>How returning a found item works</b></summary><ol>' +
      '<li>The finder posts what they found, with a public description. Details that prove ownership (what is inside, a name tag) stay <b>private</b>: only the finder and the organizers see them.</li>' +
      '<li>The owner taps <b>Contact via WhatsApp</b> and describes the item. The finder checks the description before handing it over.</li>' +
      (meta && meta.assistedReturn ? '<li>A finder can choose <b>Return through an organizer</b>: the owner then contacts the organizers, who hold the item.</li>' : '') +
      '<li>When the item is back with its owner, the listing is marked <b>Recovered</b> or <b>Returned to owner</b>.</li></ol></details>';
    return '<div class="stack mk mk-lf">' + '<a class="muted small" href="' + BASE + '">← Marketplace</a>' + hero + how + SECTIONS.map(section).join('') + '</div>';
  }

  // ------------------------------------------------------------ on a Lost or Found listing
  var LF_OPS = ['urgent', 'normal', 'extend', 'resolve'];
  function detail(l) {
    if (l.kind !== 'LOST' && l.kind !== 'FOUND') return '';
    var out = '';
    if (l.status === 'COMPLETED' && l.lf) {
      var when = l.lf.resolvedAt || l.closedAt;
      out += '<div class="banner ok mk-resolved"><b>' + esc(l.kind === 'LOST' ? 'Recovered' : 'Returned to owner') + '</b>' + (when ? ' on ' + esc(H.shortDay(when)) : '') + '. Thank you for helping the community!</div>';
    }
    if (l.lf && l.lf.assisted && l.available && l.mine) out += UI.banner('You chose to return this item through an organizer. The owner contacts the organizers, not you. Please hand the item to an organizer.', 'gold');
    var ops = (l.modActions || []).filter(function (x) { return LF_OPS.indexOf(x) >= 0; });
    if (ops.length) {
      var b = [];
      if (ops.indexOf('urgent') >= 0) b.push('<button type="button" class="btn ghost small" data-act="mk-lf-op" data-op="urgent" data-id="' + esc(l.id) + '" data-version="' + esc(l.version) + '">Mark urgent</button>');
      if (ops.indexOf('normal') >= 0) b.push('<button type="button" class="btn ghost small" data-act="mk-lf-op" data-op="normal" data-id="' + esc(l.id) + '" data-version="' + esc(l.version) + '">Not urgent</button>');
      if (ops.indexOf('extend') >= 0) b.push('<span class="row mk-extend"><select class="input small" id="mk-ext-' + esc(l.id) + '" aria-label="Extend by">' + [7, 14, 30, 60].map(function (d) { return '<option value="' + d + '"' + (d === 30 ? ' selected' : '') + '>' + d + ' days</option>'; }).join('') + '</select><button type="button" class="btn ghost small" data-act="mk-lf-op" data-op="extend" data-id="' + esc(l.id) + '" data-version="' + esc(l.version) + '">Extend</button></span>');
      if (ops.indexOf('resolve') >= 0) b.push('<button type="button" class="btn small" data-act="mk-lf-op" data-op="resolve" data-id="' + esc(l.id) + '" data-version="' + esc(l.version) + '">' + esc(l.kind === 'LOST' ? 'Mark recovered' : 'Mark returned to owner') + '</button>');
      out += '<section class="card stack-s mk-lf-mod"><h3>Organizer</h3><p class="muted small">Posted by ' + esc(l.playerName || 'a member') + (l.expiresAt ? '. Stays up until ' + esc(H.shortDay(l.expiresAt)) : '') + '.</p><div class="row wrap">' + b.join('') + '</div></section>';
    }
    return out;
  }
  var CONFIRM = { resolve: 'Mark this item as back with its owner? The listing closes and the person who posted it is told.' };
  A['mk-lf-op'] = function (el) {
    var id = el.dataset.id, op = el.dataset.op;
    if (CONFIRM[op] && !window.confirm(CONFIRM[op])) return;
    if (lf.busy) return;
    var args = { id: id, op: op, version: el.dataset.version };
    if (op === 'extend') { var s = document.getElementById('mk-ext-' + id); args.days = s ? Number(s.value) : 30; }
    lf.busy = op; el.disabled = true;
    H.call('market/admin/moderate', args).then(function (r) {
      lf.busy = '';
      if (!r || !r.ok) { UI.toast((r && r.error) || 'That did not work.', true); H.drop(id); H.one(id, true); UI.render(true); return; }
      H.put(r.listing); lf.lists = {};
      UI.toast({ urgent: 'Marked urgent.', normal: 'No longer urgent.', extend: 'Extended.', resolve: 'Marked. Thank you!' }[op] || 'Done.');
      UI.render(true);
    });
  };

  UI.mkLf = { page: page, detail: detail, reset: function () { lf = fresh(); } };
})();
