/*
 * v26ce: the Padel Community Marketplace pages (phase 3 of the Marketplace plan). JVT residents, organizers and admins.
 *   #/market                 the marketplace: sections (All / For Sale / Free / Looking For / Lost & Found), search, filters, featured
 *                            strip, the listing grid and Load more. Every filter lives in the address, so a filtered page can be shared:
 *                            ?s=SALE|FREE|WANTED|LF &q= &cat= &loc= &cond=NEW,GOOD &min= &max= &av=AVAILABLE|COMPLETED|ALL &lf=LOST|FOUND|RESOLVED
 *                            &days= &sort=NEWEST|OLDEST|PRICE_ASC|PRICE_DESC
 *   #/market/l/<id>          one listing: pictures, details, CONTACT VIA WHATSAPP (the number comes from market/contact only, never shown),
 *                            Report; the owner also sees the status, the organizer's reason, views and contacts
 *   #/market/mine            the player's own listings (a simple list; the full My Marketplace with its actions comes in 26cf)
 *   #/market/new             posting comes in 26cf
 * Every call goes to the Supabase server (supabase/functions/api/market), which checks the person again. Nothing is decided here.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;
  var BASE = '#/market', PAGE = 24;
  var mk = fresh();
  function fresh() { return { uid: '', meta: null, metaErr: '', metaAt: 0, lists: {}, one: {}, mine: null, loading: {}, sheet: false, img: {}, report: '', contacting: '' }; }

  // ------------------------------------------------------------ basics
  function available() { return S.marketAvailable ? S.marketAvailable() : S.mode === 'supabase'; }
  /** Who sees the marketplace at all: organizers, admins and JVT residents (the server checks the same on every call). */
  UI.marketAllowed = function () {
    if (!available() || !S.session || !S.me()) return false;
    if (S.isOrganizer()) return true;
    var a = E.accessFor(S.state, S.session.userId);
    return !!(a && a.resident);
  };
  function onPage() { return UI.route && (UI.route.parts[0] === 'market' || UI.route.parts[0] === 'home'); }
  function rerender() { if (onPage()) UI.render(true); }
  function call(action, args) { return S.market(action, args); }
  function same() { var id = S.session ? S.session.userId : ''; if (mk.uid !== id) { mk = fresh(); mk.uid = id; } }
  function loading() { return '<div class="loading" role="status">Loading…</div>'; }
  function errorBox(msg) { return msg ? '<div class="banner bad" role="alert">' + esc(msg) + '</div>' : ''; }
  function money(n, cur) { return (cur || 'AED') + ' ' + Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 }); }
  /** 12 Dec (the year only when it is not this year): for cards. */
  function compactDay(d) { var x = new Date(String(d).slice(0, 10) + 'T12:00:00'); if (isNaN(x.getTime())) return String(d || ''); return x.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: x.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); }
  function shortDay(d) { if (!d) return ''; try { return E.longDay(String(d).slice(0, 10)); } catch (e) { return String(d).slice(0, 10); } }

  function loadMeta(force) {
    same();
    if ((mk.meta && !force && Date.now() - mk.metaAt < 60000) || mk.loading.meta) return mk.meta;
    mk.loading.meta = true;
    call('market/meta').then(function (r) {
      mk.loading.meta = false; mk.metaAt = Date.now();
      if (r && r.ok) { mk.meta = r; mk.metaErr = ''; } else mk.metaErr = (r && r.error) || 'Could not open the marketplace.';
      rerender();
    });
    return mk.meta;
  }

  // ------------------------------------------------------------ filters (all kept in the address)
  var SECTIONS = [
    { key: 'ALL', label: 'All', icon: 'all', cls: 'all' },
    { key: 'SALE', label: 'For Sale', icon: 'tag', cls: 'sale' },
    { key: 'FREE', label: 'Free', icon: 'gift', cls: 'free' },
    { key: 'WANTED', label: 'Looking For', icon: 'search', cls: 'wanted' },
    { key: 'LF', label: 'Lost & Found', icon: 'pin', cls: 'lf' }
  ];
  var KEYS = ['s', 'q', 'cat', 'loc', 'cond', 'min', 'max', 'av', 'lf', 'days', 'sort'];
  /** The filters from the address, cleaned (anything unknown is dropped). */
  function filters(q) {
    q = q || {};
    var f = {};
    var s = String(q.s || '').toUpperCase(); f.s = ['SALE', 'FREE', 'WANTED', 'LF'].indexOf(s) >= 0 ? s : 'ALL';
    f.q = String(q.q || '').trim().slice(0, 80);
    f.cat = String(q.cat || ''); f.loc = String(q.loc || '');
    f.cond = String(q.cond || '').split(',').map(function (c) { return c.trim().toUpperCase(); }).filter(function (c) { return /^[A-Z_]{2,12}$/.test(c); });
    f.min = /^\d+(\.\d+)?$/.test(String(q.min || '')) ? String(q.min) : '';
    f.max = /^\d+(\.\d+)?$/.test(String(q.max || '')) ? String(q.max) : '';
    var av = String(q.av || '').toUpperCase(); f.av = ['COMPLETED', 'ALL'].indexOf(av) >= 0 ? av : '';
    var lf = String(q.lf || '').toUpperCase(); f.lf = f.s === 'LF' && ['LOST', 'FOUND', 'RESOLVED'].indexOf(lf) >= 0 ? lf : '';
    f.days = ['1', '7', '30'].indexOf(String(q.days || '')) >= 0 ? String(q.days) : '';
    var so = String(q.sort || '').toUpperCase(); f.sort = ['OLDEST', 'PRICE_ASC', 'PRICE_DESC'].indexOf(so) >= 0 ? so : '';
    return f;
  }
  UI.marketFilters = filters;      // for the tests
  /** The address for a set of filters (empty ones left out). */
  function href(f, change) {
    var g = Object.assign({}, f, change || {}), parts = [];
    if (change && change.s && change.s !== f.s) g.lf = '';
    KEYS.forEach(function (k) {
      var v = k === 'cond' ? (g.cond || []).join(',') : g[k];
      if (k === 's' && v === 'ALL') return;
      if (v) parts.push(k + '=' + encodeURIComponent(v));
    });
    return BASE + (parts.length ? '?' + parts.join('&') : '');
  }
  UI.marketHref = href;
  /** How many filters (besides the section and the search) are on: shown on the Filters button. */
  function activeCount(f) { return (f.cat ? 1 : 0) + (f.loc ? 1 : 0) + (f.cond.length ? 1 : 0) + (f.min || f.max ? 1 : 0) + (f.av ? 1 : 0) + (f.lf ? 1 : 0) + (f.days ? 1 : 0); }
  function args(f) {
    var a = { limit: PAGE };
    if (f.s !== 'ALL') a.kind = f.s;
    if (f.q) a.q = f.q; if (f.cat) a.category = f.cat; if (f.loc) a.location = f.loc;
    if (f.cond.length) a.condition = f.cond.join(',');
    if (f.min) a.min = Number(f.min); if (f.max) a.max = Number(f.max);
    if (f.av) a.availability = f.av; if (f.lf) a.lf = f.lf; if (f.days) a.days = Number(f.days); if (f.sort) a.sort = f.sort;
    return a;
  }
  function listKey(f) { return href(f); }
  function loadList(f, more) {
    same();
    var key = listKey(f), cur = mk.lists[key];
    if (mk.loading[key]) return cur;
    if (cur && !more && !cur.error && Date.now() - cur.at < 60000) return cur;
    var a = args(f);
    a.offset = more && cur && cur.items ? cur.items.length : 0;
    mk.loading[key] = true;
    call('market/list', a).then(function (r) {
      mk.loading[key] = false;
      if (!r || !r.ok) { if (!more) mk.lists[key] = { error: (r && r.error) || 'Could not load the listings.', at: Date.now() }; else UI.toast((r && r.error) || 'Could not load more listings.', true); rerender(); return; }
      if (more && cur && cur.items) { var seen = {}; cur.items.forEach(function (x) { seen[x.id] = 1; }); cur.items = cur.items.concat(r.items.filter(function (x) { return !seen[x.id]; })); cur.total = r.total; cur.counts = r.counts; }
      else mk.lists[key] = { items: r.items, total: r.total, counts: r.counts, at: Date.now() };
      if (mk.meta) mk.meta.counts = r.counts;
      rerender();
    });
    return cur;
  }
  function loadOne(id, force) {
    same();
    if ((mk.one[id] && !force) || mk.loading['l' + id]) return mk.one[id];
    mk.loading['l' + id] = true;
    call('market/get', { id: id }).then(function (r) {
      mk.loading['l' + id] = false;
      mk.one[id] = r && r.ok ? r.listing : { error: (r && r.error) || 'Could not load the listing.', notFound: !!(r && r.notFound) };
      rerender();
    });
    return mk.one[id];
  }
  function loadMine(force) {
    same();
    if ((mk.mine && !force) || mk.loading.mine) return mk.mine;
    mk.loading.mine = true;
    call('market/mine').then(function (r) { mk.loading.mine = false; mk.mine = r && r.ok ? r : { error: (r && r.error) || 'Could not load your listings.' }; rerender(); });
    return mk.mine;
  }

  // ------------------------------------------------------------ pieces
  function ico(name, size) {
    var P = {
      all: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/>',
      tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
      gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8M12 8v13M12 8S10.5 3.5 8 4.2 8 8 12 8zM12 8s1.5-4.5 4-3.8S16 8 12 8z"/>',
      search: '<circle cx="11" cy="11" r="6.5"/><path d="M20.5 20.5l-4.8-4.8"/>',
      pin: '<path d="M12 21s-7-6.3-7-11.5a7 7 0 0 1 14 0C19 14.7 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
      bag: '<path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/>',
      sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
      wa: '<path d="M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.6z"/><path d="M9 8.5c0 3.2 2.3 6 5.6 6.6l1.1-1.3-2-1-.8.8a4.4 4.4 0 0 1-2.4-2.4l.8-.8-1-2L9 8.5z"/>',
      flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
      img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>',
      star: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
      cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
      box: '<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
      spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18"/>',
      lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
      clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'
    };
    var s = size || 20;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (P[name] || '') + '</svg>';
  }
  UI.marketIcon = ico;
  var KIND_CLS = { SALE: 'sale', FREE: 'free', WANTED: 'wanted', LOST: 'lost', FOUND: 'found' };
  var KIND_ICON = { SALE: 'tag', FREE: 'gift', WANTED: 'search', LOST: 'pin', FOUND: 'pin' };
  var KIND_TEXT = { SALE: 'For Sale', FREE: 'Free', WANTED: 'Looking For', LOST: 'Lost', FOUND: 'Found' };
  function kindBadge(kind) { return '<span class="mk-badge ' + (KIND_CLS[kind] || '') + '">' + esc(KIND_TEXT[kind] || kind) + '</span>'; }
  /** The price line of a card: AED 250 / FREE / Budget AED 300 / Lost on 12 Dec. */
  function priceLine(l) {
    if (l.kind === 'SALE') return l.price != null ? money(l.price, l.currency) : '';
    if (l.kind === 'FREE') return 'FREE';
    if (l.kind === 'WANTED') return l.price != null ? 'Budget ' + money(l.price, l.currency) : 'Looking for';
    if (l.lf && l.lf.date) return (l.kind === 'LOST' ? 'Lost ' : 'Found ') + compactDay(l.lf.date);
    return l.kind === 'LOST' ? 'Lost' : 'Found';
  }
  UI.marketPriceLine = priceLine;
  var AVAIL_TEXT = { SALE: 'Available', FREE: 'Still available', WANTED: 'Still looking', LOST: 'Still missing', FOUND: 'Waiting for its owner' };
  function norm(x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  function initials(name) { return String(name || '?').trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?'; }
  function placeOf(l) { return (l.lf && l.lf.place) || l.locationName || l.locationText || ''; }
  function picture(l, cls) {
    var im = (l.images || [])[0], src = im ? UI.safeImg(im.url) : '';
    return '<div class="' + cls + '">' + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async">' : '<span class="mk-noimg">' + ico(KIND_ICON[l.kind] || 'img', 34) + '</span>') + '</div>';
  }
  function card(l) {
    var done = l.status === 'COMPLETED';
    var flags = (l.featured ? '<span class="mk-flag feat">' + ico('star', 12) + ' Featured</span>' : '') + (l.priority === 'URGENT' && !done ? '<span class="mk-flag urgent">Urgent</span>' : '');
    var meta = [placeOf(l), l.postedAt ? UI.timeAgo(l.postedAt) : ''].filter(Boolean).join(' · ');
    return '<a class="mk-card' + (done ? ' done' : '') + (l.featured ? ' featured' : '') + '" href="' + BASE + '/l/' + encodeURIComponent(l.id) + '">' +
      '<div class="mk-media">' + picture(l, 'mk-pic') + '<div class="mk-tl">' + kindBadge(l.kind) + '</div>' + (flags ? '<div class="mk-tr">' + flags + '</div>' : '') +
        (done ? '<div class="mk-done">' + esc(l.outcomeLabel || l.statusLabel || 'Completed') + '</div>' : '') + '</div>' +
      '<div class="mk-body"><b class="mk-title">' + esc(l.title) + '</b>' +
        '<span class="mk-price ' + (KIND_CLS[l.kind] || '') + '">' + esc(priceLine(l)) + '</span>' +
        (l.kind === 'SALE' && l.conditionLabel ? '<span class="mk-cond">' + esc(l.conditionLabel) + '</span>' : '') +
        (meta ? '<span class="mk-meta">' + esc(meta) + '</span>' : '') + '</div></a>';
  }
  UI.marketCard = card;
  function sectionCards(f, counts) {
    counts = counts || {};
    var n = function (k) { return k === 'ALL' ? ['SALE', 'FREE', 'WANTED', 'LOST', 'FOUND'].reduce(function (t, x) { return t + (counts[x] || 0); }, 0) : k === 'LF' ? (counts.LOST || 0) + (counts.FOUND || 0) : (counts[k] || 0); };
    return '<nav class="mk-sections" aria-label="Marketplace sections">' + SECTIONS.map(function (s) {
      var on = f.s === s.key;
      return '<a class="mk-sec ' + s.cls + '" href="' + esc(href(f, { s: s.key })) + '"' + (on ? ' aria-current="page"' : '') + '><span class="mk-sec-ic">' + ico(s.icon, 22) + '</span><span class="mk-sec-l">' + esc(s.label) + '</span><span class="mk-sec-n" aria-label="' + n(s.key) + ' listings">' + n(s.key) + '</span></a>';
    }).join('') + '</nav>';
  }
  function lfChips(f) {
    if (f.s !== 'LF') return '';
    var opts = [['', 'All'], ['LOST', 'Lost'], ['FOUND', 'Found'], ['RESOLVED', 'Resolved']];
    return '<div class="seg mk-lfseg" role="tablist" aria-label="Lost and found">' + opts.map(function (o) {
      return '<a role="tab" href="' + esc(href(f, { lf: o[0], av: o[0] === 'RESOLVED' ? '' : f.av })) + '" aria-selected="' + (f.lf === o[0]) + '">' + esc(o[1]) + '</a>';
    }).join('') + '</div>' + (UI.mkLf ? '<a class="small" href="' + BASE + '/lost-found">Open the Lost &amp; Found page ›</a>' : '');
  }
  function opt(v, label, cur) { return '<option value="' + esc(v) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + esc(label) + '</option>'; }
  /** The filter panel: a bottom sheet on phones, a card under the toolbar on wider screens. */
  function filterSheet(f, meta) {
    if (!mk.sheet) return '';
    var cats = (meta.categories || []).filter(function (c) { return c.active !== false; }), locs = (meta.locations || []).filter(function (c) { return c.active !== false; });
    var conds = meta.conditions || [];
    var priced = f.s === 'ALL' || f.s === 'SALE' || f.s === 'WANTED';
    return '<div class="mk-sheet-back" data-act="mk-sheet-close"></div><form class="mk-sheet card stack" data-form="mkFilter" role="dialog" aria-modal="true" aria-labelledby="mk-sheet-h">' +
      '<div class="row between"><h2 id="mk-sheet-h">Filters</h2><button type="button" class="drawer-x" data-act="mk-sheet-close" aria-label="Close filters">&times;</button></div>' +
      '<div class="form-grid">' +
        (f.s === 'ALL' || f.s === 'SALE' || f.s === 'WANTED' || f.s === 'FREE' ? '<label class="field"><span>Category</span><select class="input" name="cat">' + opt('', 'Any category', f.cat) + cats.map(function (c) { return opt(c.id, c.name, f.cat); }).join('') + '</select></label>' : '') +
        '<label class="field"><span>Location</span><select class="input" name="loc">' + opt('', 'Anywhere', f.loc) + locs.map(function (c) { return opt(c.id, c.name, f.loc); }).join('') + '</select></label>' +
        (priced ? '<label class="field"><span>Price from (AED)</span><input class="input" name="min" type="number" inputmode="decimal" min="0" step="1" value="' + esc(f.min) + '" placeholder="0"></label>' +
          '<label class="field"><span>Price to (AED)</span><input class="input" name="max" type="number" inputmode="decimal" min="0" step="1" value="' + esc(f.max) + '" placeholder="Any"></label>' : '') +
        (f.s !== 'LF' ? '<label class="field"><span>Show</span><select class="input" name="av">' + opt('', 'Available only', f.av) + opt('COMPLETED', 'Completed (last 30 days)', f.av) + opt('ALL', 'Available and completed', f.av) + '</select></label>' : '') +
        '<label class="field"><span>Posted</span><select class="input" name="days">' + opt('', 'Any time', f.days) + opt('1', 'Last 24 hours', f.days) + opt('7', 'Last 7 days', f.days) + opt('30', 'Last 30 days', f.days) + '</select></label>' +
        '<label class="field"><span>Sort by</span><select class="input" name="sort">' + opt('', 'Newest first', f.sort) + opt('OLDEST', 'Oldest first', f.sort) + (priced ? opt('PRICE_ASC', 'Price: low to high', f.sort) + opt('PRICE_DESC', 'Price: high to low', f.sort) : '') + '</select></label>' +
      '</div>' +
      (f.s === 'ALL' || f.s === 'SALE' ? '<fieldset class="mk-conds"><legend>Condition</legend><div class="row wrap">' + conds.map(function (c) {
        return '<label class="mk-check"><input type="checkbox" name="cond" value="' + esc(c.key) + '"' + (f.cond.indexOf(c.key) >= 0 ? ' checked' : '') + '><span>' + esc(c.label) + '</span></label>';
      }).join('') + '</div></fieldset>' : '') +
      '<div class="row between wrap mk-sheet-actions"><a class="btn ghost" href="' + esc(href({ s: f.s, q: f.q, cond: [] })) + '" data-act="mk-sheet-close-go">Clear all</a><button class="btn gold" type="submit">Show results</button></div></form>';
  }
  /** What is filtered, as chips that each take one filter away. */
  function activeChips(f, meta) {
    var name = function (list, id) { var x = (list || []).filter(function (c) { return c.id === id; })[0]; return x ? x.name : id; };
    var chips = [];
    if (f.cat) chips.push([name(meta.categories, f.cat), { cat: '' }]);
    if (f.loc) chips.push([name(meta.locations, f.loc), { loc: '' }]);
    if (f.cond.length) chips.push([f.cond.map(function (k) { var c = (meta.conditions || []).filter(function (x) { return x.key === k; })[0]; return c ? c.label : k; }).join(', '), { cond: [] }]);
    if (f.min || f.max) chips.push([(f.min ? 'AED ' + f.min : 'AED 0') + ' to ' + (f.max ? 'AED ' + f.max : 'any'), { min: '', max: '' }]);
    if (f.av) chips.push([f.av === 'COMPLETED' ? 'Completed' : 'Available and completed', { av: '' }]);
    if (f.days) chips.push([f.days === '1' ? 'Last 24 hours' : 'Last ' + f.days + ' days', { days: '' }]);
    if (f.q) chips.push(['“' + f.q + '”', { q: '' }]);
    if (!chips.length) return '';
    return '<div class="row wrap mk-active">' + chips.map(function (c) { return '<a class="mk-chip" href="' + esc(href(f, c[1])) + '" aria-label="Remove filter ' + esc(c[0]) + '">' + esc(c[0]) + ' <span aria-hidden="true">&times;</span></a>'; }).join('') +
      '<a class="small" href="' + esc(href({ s: f.s, cond: [] })) + '">Clear all</a></div>';
  }
  function emptyState(f) {
    var filtered = activeCount(f) || f.q;
    var title = filtered ? 'Nothing matches your search' : f.s === 'LF' ? 'Nothing lost or found right now' : f.s === 'WANTED' ? 'No requests yet' : f.s === 'FREE' ? 'No free items right now' : 'No listings yet';
    var msg = filtered ? 'Try fewer filters or other words.' : 'Be the first to post. Every ad is checked by an organizer before it appears here.';
    return UI.empty(title, msg, filtered ? '<a class="btn ghost" href="' + esc(href({ s: f.s, cond: [] })) + '">Clear filters</a>' : '');
  }
  function header(meta) {
    var post = meta && meta.can && meta.can.post;
    return '<header class="mk-hero"><div class="mk-hero-ic">' + ico('bag', 30) + '</div><div class="grow"><h1>Padel Community Marketplace</h1>' +
      '<p class="muted">Buy, Sell, Share, Find &amp; Reunite. Everything for Our Padel Community in One Place.</p></div>' +
      '<div class="mk-hero-acts">' + (post ? '<a class="btn gold" href="' + BASE + '/new">+ POST AN AD</a>' : '') + (UI.mkLf ? '<a class="btn ghost small" href="' + BASE + '/lost-found">Lost &amp; Found</a>' : '') + '<a class="btn ghost small" href="' + BASE + '/mine">My Marketplace</a></div></header>';
  }

  // ------------------------------------------------------------ the marketplace page
  function homePage() {
    var meta = loadMeta(), f = filters(UI.route.query), r = loadList(f);      // both asked at once
    if (!meta) return '<div class="stack mk">' + header(null) + (mk.metaErr ? errorBox(mk.metaErr) : loading()) + '</div>';
    if (meta.enabled === false && !(meta.can && meta.can.moderate)) return '<div class="stack mk">' + header(null) + UI.empty('The marketplace is closed for now', 'Please check again later.') + '</div>';
    var key = listKey(f), counts = (r && r.counts) || meta.counts;
    var n = activeCount(f);
    var toolbar = '<div class="mk-toolbar"><form class="mk-search" data-form="mkSearch" role="search"><label class="sr" for="mk-q">Search the marketplace</label>' + ico('search', 18) +
      '<input class="input" id="mk-q" name="q" type="search" enterkeyhint="search" maxlength="80" placeholder="Search rackets, shoes, a lost bag…" value="' + esc(f.q) + '"></form>' +
      '<button type="button" class="btn ghost mk-filter-btn" data-act="mk-sheet" aria-expanded="' + mk.sheet + '">' + ico('sliders', 18) + '<span>Filters</span>' + (n ? '<i class="mk-count">' + n + '</i>' : '') + '</button></div>';
    var closed = meta.enabled === false ? UI.banner('The marketplace is switched off for players. Organizers still see it.', 'warn') : '';
    var test = meta.isTest ? UI.banner('Test account: you see test listings only.') : '';
    var body;
    if (!r) body = loading();
    else if (r.error) body = errorBox(r.error);
    else {
      var plain = f.s === 'ALL' && !n && !f.q && !f.sort;
      var feat = plain ? r.items.filter(function (l) { return l.featured; }) : [];
      var rest = plain ? r.items.filter(function (l) { return !l.featured; }) : r.items;
      var strip = feat.length ? UI.sectionHead('Featured', UI.pill(String(feat.length), 'gold')) + '<div class="mk-strip">' + feat.map(card).join('') + '</div>' : '';
      var shown = r.items.length, total = r.total || 0;
      var head = '<div class="row between wrap mk-resulthead"><span class="muted small" role="status">' + (total ? total + ' listing' + (total === 1 ? '' : 's') : '') + '</span>' +
        '<label class="mk-sort"><span class="sr">Sort by</span><select class="input small" data-change="mk-sort" aria-label="Sort by">' + opt('', 'Newest first', f.sort) + opt('OLDEST', 'Oldest first', f.sort) +
        (f.s !== 'LF' && f.s !== 'FREE' ? opt('PRICE_ASC', 'Price: low to high', f.sort) + opt('PRICE_DESC', 'Price: high to low', f.sort) : '') + '</select></label></div>';
      body = strip + (total ? head + (rest.length ? '<div class="mk-grid">' + rest.map(card).join('') + '</div>' : '') +
        (shown < total ? '<div class="mk-more"><button type="button" class="btn ghost" data-act="mk-more"' + (mk.loading[key] ? ' disabled' : '') + '>' + (mk.loading[key] ? 'Loading…' : 'Load more') + '</button><span class="muted small">Showing ' + shown + ' of ' + total + '</span></div>' : '')
        : emptyState(f));
    }
    return '<div class="stack mk">' + header(meta) + closed + test + sectionCards(f, counts) + toolbar + lfChips(f) + activeChips(f, meta) + body + filterSheet(f, meta) + '</div>';
  }

  // ------------------------------------------------------------ one listing
  function gallery(l) {
    var imgs = (l.images || []).filter(function (i) { return UI.safeImg(i.url); });
    if (!imgs.length) return '<div class="mk-gallery"><div class="mk-main">' + picture(l, 'mk-pic') + '</div></div>';
    var i = Math.min(mk.img[l.id] || 0, imgs.length - 1), cur = imgs[i];
    var nav = imgs.length > 1 ? '<button type="button" class="mk-nav prev" data-act="mk-img" data-id="' + esc(l.id) + '" data-i="' + ((i - 1 + imgs.length) % imgs.length) + '" aria-label="Previous picture">&#8249;</button>' +
      '<button type="button" class="mk-nav next" data-act="mk-img" data-id="' + esc(l.id) + '" data-i="' + ((i + 1) % imgs.length) + '" aria-label="Next picture">&#8250;</button><span class="mk-pos">' + (i + 1) + ' / ' + imgs.length + '</span>' : '';
    var thumbs = imgs.length > 1 ? '<div class="mk-thumbs">' + imgs.map(function (x, k) {
      return '<button type="button" class="mk-thumb" data-act="mk-img" data-id="' + esc(l.id) + '" data-i="' + k + '" aria-label="Picture ' + (k + 1) + '"' + (k === i ? ' aria-current="true"' : '') + '><img src="' + esc(UI.safeImg(x.url)) + '" alt="" loading="lazy"></button>';
    }).join('') + '</div>' : '';
    return '<div class="mk-gallery"><div class="mk-main"><img class="mk-blur" src="' + esc(UI.safeImg(cur.url)) + '" alt="" aria-hidden="true"><a href="' + esc(UI.safeImg(cur.url)) + '" target="_blank" rel="noopener" aria-label="Open the picture full size"><img src="' + esc(UI.safeImg(cur.url)) + '" alt="' + esc(l.title) + ' picture ' + (i + 1) + '"></a>' + nav + '</div>' + thumbs + '</div>';
  }
  function reportForm(l, meta) {
    if (mk.report !== l.id) return '';
    var reasons = (meta && meta.reportReasons) || [];
    return '<form class="card stack mk-report" data-form="mkReport" data-id="' + esc(l.id) + '"><h3>Report this listing</h3><p class="muted small">An organizer will look at it. The person who posted it is not told who reported it.</p>' +
      '<label class="field"><span>Reason</span><select class="input" name="reason" required>' + opt('', 'Choose a reason', '') + reasons.map(function (x) { return opt(x.key, x.label, ''); }).join('') + '</select></label>' +
      '<label class="field"><span>Details (needed for "Other concern")</span><textarea class="input" name="details" rows="3" maxlength="500"></textarea></label>' +
      '<div class="row wrap"><button class="btn danger" type="submit">Send report</button><button class="btn ghost" type="button" data-act="mk-report" data-id="">Cancel</button></div></form>';
  }
  function ownerBox(l) {
    if (!l.mine) return '';
    var cls = { PUBLISHED: 'ok', PENDING: 'warn', CHANGES: 'warn', REJECTED: 'bad', SUSPENDED: 'bad', REMOVED: 'bad', EXPIRED: '', PAUSED: '', COMPLETED: 'ok' }[l.status] || '';
    return '<section class="card stack-s mk-owner"><div class="row between wrap"><h3>Your listing</h3>' + UI.pill(l.statusLabel || l.status, cls) + '</div>' +
      (l.reason && ['REJECTED', 'CHANGES', 'SUSPENDED', 'REMOVED'].indexOf(l.status) >= 0 ? '<div class="banner ' + (l.status === 'CHANGES' ? 'warn' : 'bad') + '"><b>Organizer note:</b> ' + esc(l.reason) + '</div>' : '') +
      (l.status === 'PENDING' ? '<p class="muted small">An organizer checks every ad before it appears in the marketplace.</p>' : '') +
      (l.revision ? '<p class="muted small">Your latest edit is waiting for an organizer. Players see the approved version until then.</p>' : '') +
      '<div class="mk-stats"><span><b>' + (l.views || 0) + '</b> views</span><span><b>' + (l.contacts || 0) + '</b> WhatsApp contacts</span>' + (l.expiresAt && l.status === 'PUBLISHED' ? '<span>Ends ' + esc(shortDay(l.expiresAt)) + '</span>' : '') + '</div>' +
      (UI.mkPost ? UI.mkPost.actions(l, 'detail') : '') + '<a class="btn ghost small" href="' + BASE + '/mine">Manage in My Marketplace</a></section>';
  }
  function detailPage(id) {
    var meta = loadMeta(), l = loadOne(id);
    var back = l && !l.error && (l.kind === 'LOST' || l.kind === 'FOUND') && UI.mkLf ? '<a class="muted small" href="' + BASE + '/lost-found">← Lost &amp; Found</a>' : '<a class="muted small" href="' + BASE + '">← Marketplace</a>';
    if (!l) return '<div class="stack mk">' + back + loading() + '</div>';
    if (l.error) return '<div class="stack mk">' + back + (l.notFound ? UI.empty('Listing not found', 'It may have been sold, given away, resolved or taken down.', '<a class="btn" href="' + BASE + '">Back to the marketplace</a>') : errorBox(l.error)) + '</div>';
    var lf = l.lf, rows = [];
    // 26cj: facts as tiles; the area is left out when it says the same as the place; Lost & Found gets its date and place first
    if (lf) {
      if (lf.date) rows.push(['cal', l.kind === 'LOST' ? 'Date lost' : 'Date found', esc(shortDay(lf.date))]);
      if (lf.place) rows.push(['pin', l.kind === 'LOST' ? 'Where it was lost' : 'Where it was found', esc(lf.place)]);
    }
    var area = [l.locationName, l.locationText].filter(Boolean).join(' · ');
    if (area && !(lf && lf.place && norm(lf.place) === norm(area)) && !(lf && lf.place && norm(lf.place) === norm(l.locationName || ''))) rows.push(['pin', lf ? 'Area' : (l.kind === 'WANTED' ? 'Location' : 'Pick-up location'), esc(area)]);
    if (l.conditionLabel && l.kind !== 'LOST' && l.kind !== 'FOUND') rows.push(['spark', l.kind === 'WANTED' ? 'Preferred condition' : 'Condition', esc(l.conditionLabel)]);
    if (l.categoryName) rows.push(['box', 'Category', esc(l.categoryName)]);
    var who = l.playerName || 'A community member';
    var poster = '<div class="mk-poster"><span class="mk-avatar" aria-hidden="true">' + esc(initials(who)) + '</span><span class="grow"><span class="muted small">' + (l.kind === 'FOUND' ? 'Found by' : l.kind === 'LOST' ? 'Reported by' : l.kind === 'WANTED' ? 'Asked by' : 'Posted by') + '</span><b>' + esc(who) + '</b></span>' +
      (l.postedAt ? '<span class="mk-posted muted small">' + ico('clock', 14) + '<span>' + esc(shortDay(l.postedAt)) + ' · ' + esc(UI.timeAgo(l.postedAt)) + '</span></span>' : '') + '</div>';
    var facts = '<section class="card mk-facts" aria-label="Details">' + (rows.length ? '<dl class="mk-factgrid">' + rows.map(function (x) {
      return '<div class="mk-fact"><dt>' + ico(x[0], 16) + '<span>' + esc(x[1]) + '</span></dt><dd>' + x[2] + '</dd></div>';
    }).join('') + '</dl>' : '') + poster + '</section>';
    // the chip says where the item stands for everybody; the owner's own approval status is in the "Your listing" box
    var live = l.status === 'PUBLISHED' && l.available !== false, done = l.status === 'COMPLETED';
    var avail = live ? (AVAIL_TEXT[l.kind] || 'Available') : done ? (l.outcomeLabel || 'Completed') : (!l.mine ? (l.statusLabel || 'Not available') : '');
    var priceText = l.kind === 'FREE' ? 'FREE' : l.kind === 'SALE' ? (l.price != null ? money(l.price, l.currency) : '') : l.kind === 'WANTED' ? (l.price != null ? 'Budget ' + money(l.price, l.currency) : '') : '';
    var price = '<div class="mk-dprice-row">' + (priceText ? '<span class="mk-dprice ' + (KIND_CLS[l.kind] || '') + '">' + esc(priceText) + '</span>' : '') +
      (avail ? '<span class="mk-status ' + (live ? 'on ' + (KIND_CLS[l.kind] || '') : done ? 'done' : '') + '">' + esc(avail) + '</span>' : '') + '</div>';
    var badges = '<div class="row wrap">' + kindBadge(l.kind) + (l.featured ? '<span class="mk-flag feat">' + ico('star', 12) + ' Featured</span>' : '') + (l.priority === 'URGENT' && l.available ? '<span class="mk-flag urgent">Urgent</span>' : '') + '</div>';
    var contact = '';
    if (!l.mine && l.available) {
      var busy = mk.contacting === l.id;
      contact = '<button type="button" class="btn mk-wa block" data-act="mk-contact" data-id="' + esc(l.id) + '"' + (busy ? ' disabled' : '') + '>' + ico('wa', 20) + '<span>' + (busy ? 'Opening WhatsApp…' : 'CONTACT VIA WHATSAPP') + '</span></button>' +
        '<p class="muted small mk-wa-note">' + (lf && lf.assisted ? 'This item is returned through an organizer: your message goes to the organizers, who hold it. Be ready to describe your item. ' : '') + (l.kind === 'FOUND' && !(lf && lf.assisted) ? 'Opens WhatsApp with a message ready to send. Be ready to describe your item so the finder knows it is yours.' : 'Opens WhatsApp with a message ready to send. The phone number is never shown on the marketplace.') + '</p>';
    } else if (!l.mine && !l.available) contact = UI.banner('This listing is no longer available.');
    var report = !l.mine ? '<button type="button" class="btn ghost small mk-report-btn" data-act="mk-report" data-id="' + (mk.report === l.id ? '' : esc(l.id)) + '">' + ico('flag', 16) + '<span>Report</span></button>' : '';
    var extra = lf && lf.extra ? '<div class="mk-about-part"><h3>' + (l.kind === 'FOUND' ? 'More details' : 'Identifying details') + '</h3><p class="pre-wrap">' + esc(lf.extra) + '</p></div>' : '';
    var desc = l.description ? '<div class="mk-about-part"><h3>Description</h3><p class="pre-wrap">' + esc(l.description) + '</p></div>' : '';
    var about = desc || extra ? '<section class="card mk-about ' + (KIND_CLS[l.kind] || '') + '">' + desc + extra + '</section>' : '';
    var priv = l.kind === 'FOUND' && l.privateDetails ? '<section class="card mk-private"><h3>' + ico('lock', 18) + '<span>Private details</span></h3><p class="muted small">' + (l.mine ? 'Only you and the organizers see this. Ask the owner to describe it before you hand the item over.' : 'Only the finder and the organizers see this. Check the owner describes it before the item is handed over.') + '</p><p class="pre-wrap">' + esc(l.privateDetails) + '</p></section>' : '';
    return '<div class="stack mk mk-detail">' + back +
      '<div class="mk-dgrid"><div class="mk-dleft">' + gallery(l) + '</div><div class="mk-dright stack">' + badges + '<h1 class="mk-dtitle">' + esc(l.title) + '</h1>' + price +
        contact + (UI.mkLf ? UI.mkLf.detail(l) : '') + ownerBox(l) + facts + '</div></div>' +
      about + priv +
      '<div class="row wrap">' + report + '</div>' + reportForm(l, meta) + '</div>';
  }

  // ------------------------------------------------------------ my listings (a simple list; the full page with actions is 26cf)
  function minePage() {
    var r = loadMine();
    var back = '<a class="muted small" href="' + BASE + '">← Marketplace</a>';
    if (!r) return '<div class="stack mk">' + back + '<h1>My Marketplace</h1>' + loading() + '</div>';
    if (r.error) return '<div class="stack mk">' + back + '<h1>My Marketplace</h1>' + errorBox(r.error) + '</div>';
    var list = r.items || [];
    return '<div class="stack mk">' + back + '<h1>My Marketplace</h1>' + (list.length ? '<section class="card flat">' + list.map(function (l) {
      return '<a class="pick" href="' + BASE + '/l/' + encodeURIComponent(l.id) + '"><span class="grow"><b>' + esc(l.title) + '</b><br><span class="muted small">' + esc(KIND_TEXT[l.kind] || l.kind) + ' · ' + esc(priceLine(l)) + '</span></span>' + UI.pill(l.statusLabel || l.status, l.status === 'PUBLISHED' ? 'ok' : ['REJECTED', 'SUSPENDED', 'REMOVED'].indexOf(l.status) >= 0 ? 'bad' : '') + '</a>';
    }).join('') + '</section>' : UI.empty('No listings yet', 'Your ads, requests and lost or found items appear here.')) + '</div>';
  }
  function newPage() {
    return '<div class="stack mk"><a class="muted small" href="' + BASE + '">← Marketplace</a><h1>Post an ad</h1>' +
      UI.empty('Posting opens in the next update', 'You will be able to post items for sale, free items, requests and lost or found items here. Every ad is checked by an organizer first.', '<a class="btn" href="' + BASE + '">Back to the marketplace</a>') + '</div>';
  }

  V.market = function () {
    if (!available()) return '<div class="stack">' + UI.empty('The marketplace needs the online server', 'The Padel Community Marketplace works when the app is connected to Supabase.') + '</div>';
    if (!UI.marketAllowed()) return '<div class="stack">' + UI.empty('Not available', 'The marketplace is for JVT community members.') + '</div>';
    var p = UI.route.parts;
    if (p[1] === 'l' && p[2]) return detailPage(decodeURIComponent(p[2]));
    if (UI.mkLf && p[1] === 'lost-found') return UI.mkLf.page();      // v26cg: js/marketlf.js
    if (UI.mkPost && p[1] === 'mine') return UI.mkPost.mine();      // v26cf: js/marketpost.js
    if (UI.mkPost && p[1] === 'new') return UI.mkPost.create();
    if (UI.mkPost && p[1] === 'edit' && p[2]) return UI.mkPost.edit(decodeURIComponent(p[2]));
    if (p[1] === 'mine') return minePage();
    if (p[1] === 'new') return newPage();
    return homePage();
  };

  /** The Home tile (players' dashboard): one line and a link, with the live counts once the marketplace has been opened. */
  UI.marketHomeTile = function () {
    if (!UI.marketAllowed()) return '';
    var meta = loadMeta(), c = meta && meta.counts, total = c ? ['SALE', 'FREE', 'WANTED', 'LOST', 'FOUND'].reduce(function (t, k) { return t + (c[k] || 0); }, 0) : 0;
    if (meta && meta.enabled === false && !(meta.can && meta.can.moderate)) return '';
    return '<a class="card mk-tile" href="' + BASE + '"><span class="mk-tile-ic">' + ico('bag', 26) + '</span><span class="grow"><b>Padel Community Marketplace</b><br><span class="muted small">Buy, sell, share, find and reunite' + (total ? ' · ' + total + ' listing' + (total === 1 ? '' : 's') + ' now' : '') + '</span></span><span class="go" aria-hidden="true">›</span></a>';
  };
  UI.marketReset = function () { mk = fresh(); if (UI.mkPost) UI.mkPost.reset(); if (UI.mkLf) UI.mkLf.reset(); if (UI.marketAdminReset) UI.marketAdminReset(); };
  /** v26cf: what js/marketpost.js (posting, editing, My Marketplace) shares with these pages. */
  UI.mkHost = {
    call: call, meta: loadMeta, one: loadOne, same: same, rerender: rerender, ico: ico, kindBadge: kindBadge, priceLine: priceLine, picture: picture, money: money, shortDay: shortDay,
    card: card, KIND_TEXT: KIND_TEXT, KIND_CLS: KIND_CLS, KIND_ICON: KIND_ICON,
    put: function (l) { if (l && l.id) mk.one[l.id] = l; mk.lists = {}; mk.mine = null; mk.mineDirty = true; if (mk.meta) mk.metaAt = 0; },
    drop: function (id) { if (id) delete mk.one[id]; mk.lists = {}; mk.mine = null; mk.mineDirty = true; mk.metaAt = 0; },
    mineStale: function () { return !!mk.mineDirty; }, mineFresh: function () { mk.mineDirty = false; },
    uid: function () { return mk.uid; }
  };

  // ------------------------------------------------------------ handlers
  F.mkSearch = function (form, d) { UI.go(href(filters(UI.route.query), { q: String(d.q || '').trim().slice(0, 80) })); };
  F.mkFilter = function (form, d) {
    var cond = Array.prototype.map.call(form.querySelectorAll('input[name=cond]:checked'), function (x) { return x.value; });
    var f = filters(UI.route.query), min = String(d.min || '').trim(), max = String(d.max || '').trim();
    if (min && max && Number(min) > Number(max)) { var t = min; min = max; max = t; }
    mk.sheet = false;
    UI.go(href(f, { cat: d.cat || '', loc: d.loc || '', cond: cond, min: min, max: max, av: d.av || '', days: d.days || '', sort: d.sort || '' }));
  };
  C['mk-sort'] = function (el) { UI.go(href(filters(UI.route.query), { sort: el.value })); };
  A['mk-sheet'] = function () { mk.sheet = !mk.sheet; UI.render(true); var s = document.querySelector('.mk-sheet select, .mk-sheet input'); if (s) s.focus(); };
  A['mk-sheet-close'] = function () { mk.sheet = false; UI.render(true); var b = document.querySelector('.mk-filter-btn'); if (b) b.focus(); };
  A['mk-sheet-close-go'] = function (el) { mk.sheet = false; UI.go(el.getAttribute('href')); };
  A['mk-more'] = function () { loadList(filters(UI.route.query), true); UI.render(true); };
  A['mk-img'] = function (el) { mk.img[el.dataset.id] = Number(el.dataset.i) || 0; UI.render(true); };
  A['mk-report'] = function (el) { mk.report = el.dataset.id || ''; UI.render(true); var f = document.querySelector('.mk-report select'); if (f) f.focus(); };
  F.mkReport = function (form, d) {
    var id = form.dataset.id;
    if (!d.reason) { UI.toast('Choose a reason.', true); return; }
    return call('market/report', { id: id, reason: d.reason, details: d.details || '' }).then(function (r) {
      if (!r || !r.ok) { UI.toast((r && r.error) || 'Could not send the report.', true); return; }
      mk.report = ''; UI.toast('Thank you. An organizer will look at it.'); UI.render(true);
    });
  };
  /** WhatsApp: the server gives the wa.me link (with the prepared message) only now, and counts the contact. A window is opened at once,
   *  inside the tap, so phones do not block it; it is sent to WhatsApp when the link arrives. */
  A['mk-contact'] = function (el) {
    var id = el.dataset.id;
    if (mk.contacting) return;
    var w = null;
    try { w = window.open('', '_blank'); } catch (e) { w = null; }
    mk.contacting = id; UI.render(true);
    call('market/contact', { id: id }).then(function (r) {
      mk.contacting = '';
      var url = r && r.ok ? UI.safeLink(r.url) : '';
      if (!url || !/^https:\/\/wa\.me\//.test(url)) {
        if (w) try { w.close(); } catch (e) { /* closed already */ }
        UI.toast((r && r.error) || 'Could not open WhatsApp.', true);
        if (r && /no longer available|not found/i.test(r.error || '')) { delete mk.one[id]; mk.lists = {}; loadOne(id, true); }
        UI.render(true); return;
      }
      if (w && !w.closed) { try { w.opener = null; w.location.href = url; } catch (e) { location.href = url; } } else location.href = url;
      var l = mk.one[id]; if (l && !l.error) l.contacts = (l.contacts || 0) + 1;
      UI.render(true);
    });
  };
  window.addEventListener('hashchange', function () { mk.sheet = false; mk.report = ''; });
})();
