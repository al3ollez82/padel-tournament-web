/* v26ba: the Statistics / Facts tab of every tournament and league. The numbers come from js/stats.js (PadelStats);
   this file only draws them: hero, Hall of Fame, podiums, record cards, court score cards, charts, fun facts,
   filters, export to PDF (print) and to an image, and sharing. Read only: no action, no stored data. */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, A = UI.acts;
  var P = window.PadelStats;
  var last = null, lastAnimKey = '';

  function ico(name, size) {
    var d = ICONS[name] || ICONS.star, n = size || 22;
    return '<svg class="fx-svg" viewBox="0 0 24 24" width="' + n + '" height="' + n + '" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  }
  var ICONS = {
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
    medal: '<circle cx="12" cy="15" r="5"/><path d="M8.5 11 6 3h4l2 5 2-5h4l-2.5 8"/><path d="M12 13v4"/>',
    fire: '<path d="M12 22c4 0 7-2.7 7-6.8 0-3.2-2-5.5-3.6-7.2-.3 1.6-1 2.8-2.2 3.4.3-3.5-1.2-6.6-4.2-9.4.2 3.6-1.3 5.6-2.8 7.4C4.9 11.2 5 12.9 5 15.2 5 19.3 8 22 12 22z"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3"/>',
    shield: '<path d="M12 3 5 6v6c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6z"/>',
    ball: '<circle cx="12" cy="12" r="8.5"/><path d="M5.2 7.2c3.6 1.4 5.6 5.4 4.6 13M18.8 16.8c-3.6-1.4-5.6-5.4-4.6-13"/>',
    racket: '<ellipse cx="10" cy="9" rx="6.3" ry="6.8"/><path d="M14.4 14.1l2.3 2.4M16.2 16l4.3 4.6"/><path d="M7.5 6.5h.01M10 6h.01M12.5 6.5h.01M7 9h.01M9.5 9h.01M12 9h.01M14.5 9h.01M8 11.5h.01M10.5 11.5h.01M13 11.5h.01" stroke-width="2.2"/>',
    court: '<rect x="5" y="2.5" width="14" height="19" rx="1.5"/><path d="M3.5 12h17M5 7h14M5 17h14M12 7v10"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    ticket: '<path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3z" transform="translate(0 2)"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
    rocket: '<path d="M5 15c-1.5 1.3-2 4-2 6 2 0 4.7-.5 6-2M9 15l-3-3c1-4 4-8.5 12-9-.5 8-5 11-9 12z"/><circle cx="14.5" cy="9.5" r="1.6"/>',
    clover: '<path d="M12 12c-2.5-4-6-3-6-.5S9.5 14.5 12 12zM12 12c4-2.5 3-6 .5-6S9.5 9.5 12 12zM12 12c2.5 4 6 3 6 .5S14.5 9.5 12 12zM12 12c-4 2.5-3 6-.5 6s2.5-3.5.5-6zM12 12l3 9"/>',
    scale: '<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
    crystal: '<circle cx="12" cy="10" r="7"/><path d="M7 21h10M9 17l-1 4M15 17l1 4M9 8a3 3 0 0 1 3-2"/>',
    down: '<path d="M3 7l6 6 4-4 8 8M21 11v6h-6"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8C9 8 7.5 4 10 4c1.5 0 2 2 2 4zM12 8c3 0 4.5-4 2-4-1.5 0-2 2-2 4z"/>',
    crown: '<path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4z"/><path d="M3 21h18"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M17 4a3.5 3.5 0 0 1 0 7M22 20a6 6 0 0 0-4-5.6"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
    pdf: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 14h8M8 18h5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    party: '<path d="M4 20l5-14 9 9z"/><path d="M14 4l1 2M19 6l-2 1M20 11l-2-.5M11 3l.5 2"/>'
  };
  var SECTIONS = [
    ['performance', 'Performance Records', 'trophy'], ['streaks', 'Winning Streaks', 'fire'], ['matches', 'Match Records', 'target'],
    ['milestones', 'Event Milestones', 'clock'], ['awards', 'Special Awards', 'medal'], ['insights', 'Advanced Insights', 'rocket']
  ];

  function filterFromRoute() { var q = UI.route.query || {}; return { group: q.fg || '', entity: q.fe || '', stage: q.fs || '' }; }
  function isMine(r, me) { return !!(me && me.length && r.holders && r.holders.some(function (h) { return me.indexOf(h.id) >= 0; })); }
  function shareBtn(text, label) {
    return '<button type="button" class="fx-share" data-act="fx-share" data-text="' + esc(text) + '" aria-label="' + esc(label || 'Share this fact') + '" title="Share">' + ico('share', 16) + '</button>';
  }
  function factText(r, ev) { return r.title + ' · ' + ev.name + ': ' + (r.holder ? r.holder + (r.value ? ' (' + r.value + ')' : '') : r.value || ''); }

  /** One record card. Empty records keep their place, with the reason in quiet text. */
  function card(r, ev, me, opts) {
    opts = opts || {};
    if (r.empty) return '<article class="fx-card is-empty"><div class="fx-ico">' + ico(r.icon) + '</div><div class="fx-body"><span class="fx-title">' + esc(r.title) + '</span><p class="fx-why">' + esc(r.empty) + '</p></div></article>';
    if (r.match) return matchCard(r, ev, me);
    var mine = isMine(r, me);
    return '<article class="fx-card' + (r.gold ? ' gold' : '') + (mine ? ' fx-me' : '') + (r.stat ? ' fx-stat' : '') + '"><div class="fx-ico">' + ico(r.icon) + '</div><div class="fx-body">' +
      '<span class="fx-title">' + esc(r.title) + (mine ? ' ' + UI.pill('You', 'gold') : '') + '</span>' +
      (r.stat ? '<b class="fx-big">' + esc(r.value) + '</b>' : '<b class="fx-holder">' + esc(r.holder) + '</b>' + (r.value ? '<span class="fx-value">' + esc(r.value) + '</span>' : '')) +
      (r.desc ? '<span class="fx-note">' + esc(r.desc) + '</span>' : r.note ? '<span class="fx-note">' + esc(r.note) + '</span>' : '') +
      (opts.podium && r.podium && r.podium.length > 1 ? miniPodium(r.podium, me) : '') + '</div>' + (r.stat ? '' : shareBtn(factText(r, ev))) + '</article>';
  }
  /** A match record drawn as a court: one side | the scoreboard on the net | the other side. */
  function matchCard(r, ev, me) {
    var m = r.match, mine = isMine(r, me);
    return '<article class="fx-card fx-matchcard' + (mine ? ' fx-me' : '') + '"><div class="fx-mhead"><span class="fx-ico">' + ico(r.icon) + '</span><span class="fx-title">' + esc(r.title) + '</span><span class="fx-value">' + esc(r.value) + '</span></div>' +
      '<div class="fx-court"><span class="fx-side">' + esc(m.home) + '</span><span class="fx-net"><span class="fx-score">' + esc(m.score) + '</span></span><span class="fx-side">' + esc(m.away) + '</span></div>' +
      '<div class="row between"><span class="fx-note">' + esc(r.note || m.where) + '</span>' + shareBtn(r.title + ' · ' + ev.name + ': ' + m.line + ' (' + r.value + ')') + '</div></article>';
  }
  function miniPodium(rows, me) {
    return '<ol class="fx-mini">' + rows.map(function (p, i) { return '<li class="' + (me && me.indexOf(p.id) >= 0 ? 'fx-me' : '') + '"><span class="fx-pos p' + (i + 1) + '">' + (i + 1) + '</span><span class="grow"><span class="fx-mn">' + esc(p.name) + '</span><small>' + esc(p.value) + '</small></span></li>'; }).join('') + '</ol>';
  }
  /** Top 3 podium: 2nd | 1st (tallest, gold) | 3rd. */
  function podium(p, me) {
    if (!p.rows.length) return '';
    var order = [p.rows[1], p.rows[0], p.rows[2]], cls = ['p2', 'p1', 'p3'], lab = ['2', '1', '3'];
    return '<div class="fx-podium card"><div class="fx-phead">' + ico(p.icon, 18) + '<b>' + esc(p.title) + '</b></div><div class="fx-steps">' + order.map(function (x, i) {
      if (!x) return '<div class="fx-step ' + cls[i] + ' is-void"></div>';
      return '<div class="fx-step ' + cls[i] + (me && me.indexOf(x.id) >= 0 ? ' fx-me' : '') + '"><span class="fx-pname">' + esc(x.name) + '</span><span class="fx-pval">' + esc(x.value) + '</span><span class="fx-block"><i>' + lab[i] + '</i></span></div>';
    }).join('') + '</div></div>';
  }
  function barChart(title, icon, rows, opts) {
    opts = opts || {};
    if (!rows.length || rows.every(function (r) { return !r.value; })) return '';
    var max = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.value); })) || 1;
    return '<figure class="card fx-chart' + (opts.diverge ? ' diverge' : '') + '"><figcaption>' + ico(icon, 18) + '<b>' + esc(title) + '</b>' + (opts.sub ? '<span class="muted small">' + esc(opts.sub) + '</span>' : '') + '</figcaption>' + rows.map(function (r) {
      var w = Math.round(Math.abs(r.value) / max * 100), neg = r.value < 0;
      return '<div class="fx-bar' + (neg ? ' neg' : '') + (opts.me && opts.me.indexOf(r.id) >= 0 ? ' fx-me' : '') + '"><span class="fx-blabel">' + esc(r.name) + '</span><span class="fx-track"><span class="fx-fill" style="width:' + w + '%"></span></span><b>' + (opts.diverge && r.value > 0 ? '+' : '') + esc(r.value) + '</b></div>';
    }).join('') + '</figure>';
  }
  function select(label, key, value, opts) {
    return '<label class="field fx-filter"><span>' + esc(label) + '</span><select class="input" data-change="fx-filter" data-key="' + key + '" aria-label="Filter by ' + esc(label.toLowerCase()) + '">' + UI.options([['', 'All']].concat(opts), value) + '</select></label>';
  }

  /** The whole tab. report = PadelStats result; o: { me: [ids of the viewer's team / player] }. */
  UI.factsView = function (report, o) {
    o = o || {};
    if (!report) return UI.empty('Statistics / Facts', 'This event could not be found.');
    last = report;
    var ev = report.event, me = o.me || [], f = report.filter, op = report.options, sec = report.sections;
    var key = ev.id + '|' + f.group + '|' + f.stage + '|' + f.entity, anim = key !== lastAnimKey; lastAnimKey = key;
    var filters = '<div class="fx-filters">' +
      (op.groups.length > 1 ? select(ev.groupLabel, 'fg', f.group, op.groups.map(function (g) { return [g.id, g.name]; })) : '') +
      (op.entities.length ? select(ev.unitLabel, 'fe', f.entity, op.entities.map(function (x) { return [x.id, x.name]; })) : '') +
      (op.stages.length > 1 ? select(ev.kind === 'league' ? 'League day' : 'Stage', 'fs', f.stage, op.stages.map(function (x) { return [x.id, x.label]; })) : '') +
      (f.group || f.stage || f.entity ? '<button type="button" class="btn ghost small" data-act="fx-reset">Clear filters</button>' : '') + '</div>';
    var tools = '<div class="fx-tools"><button type="button" class="btn ghost small" data-act="fx-pdf">' + ico('pdf', 16) + ' Export PDF</button><button type="button" class="btn ghost small" data-act="fx-image">' + ico('image', 16) + ' Save image</button><button type="button" class="btn small" data-act="fx-share-all">' + ico('share', 16) + ' Share</button></div>';
    var hero = '<header class="fx-hero"><div class="fx-hero-art" aria-hidden="true">' + ico('trophy', 56) + '</div><div><span class="fx-kicker">Statistics / Facts</span><h2>' + esc(ev.name) + '</h2><p class="muted small">' + UI.pill('Live', 'gold') + ' Worked out from every finished result, so it changes as soon as a score is entered or corrected.</p></div></header>';
    var tiles = '<div class="fx-tiles">' + report.analytics.map(function (t) {
      return '<div class="fx-tile' + (t.empty ? ' is-empty' : '') + '"' + (t.empty ? ' title="' + esc(t.empty) + '"' : '') + '>' + ico(t.icon, 18) + '<b>' + esc(t.value) + '</b><span>' + esc(t.label) + '</span>' + (t.empty ? '<small>Not recorded</small>' : '') + '</div>';
    }).join('') + '</div>';
    var head = '<div class="fx-top">' + hero + tools + '</div>' + filters;
    if (!report.hasData) return '<div class="fx-root' + (anim ? ' fx-anim' : '') + '">' + head + tiles +
      UI.empty('No results yet', f.group || f.stage || f.entity ? 'Nothing finished matches these filters yet. Clear a filter to see more.' : 'Records, streaks, awards and fun facts appear here after the first finished match.') + '</div>';
    var html = head;
    if (report.spotlight) html += spotlight(report.spotlight, ev, me);
    html += tiles;
    html += '<section class="fx-hof"><div class="fx-hof-head">' + ico('crown', 26) + '<div><span class="fx-kicker">Premium</span><h3>Hall of Fame</h3></div></div><div class="fx-grid">' + sec.hallOfFame.map(function (r) { return card(r, ev, me); }).join('') + '</div></section>';
    var pods = report.podiums.filter(function (p) { return p.rows.length >= 2; });
    if (pods.length && !f.entity) html += UI.sectionHead('Top 3') + '<div class="fx-podiums">' + pods.map(function (p) { return podium(p, me); }).join('') + '</div>';
    if (report.facts.length) html += UI.sectionHead('Fun facts', '<span class="fx-sicon">' + ico('party', 18) + '</span>') + '<ul class="fx-facts">' + report.facts.map(function (x) {
      return '<li class="' + (x.gold ? 'gold' : '') + (x.ids.some(function (id) { return me.indexOf(id) >= 0; }) ? ' fx-me' : '') + '"><span class="fx-ico">' + ico(x.icon, 18) + '</span><span class="grow">' + esc(x.text) + '</span>' + shareBtn(x.text + ' · ' + ev.name) + '</li>';
    }).join('') + '</ul>';
    SECTIONS.forEach(function (s) {
      html += UI.sectionHead(s[1], '<span class="fx-sicon">' + ico(s[2], 18) + '</span>') + '<div class="fx-grid' + (s[0] === 'matches' ? ' fx-grid-wide' : '') + '">' + sec[s[0]].map(function (r) { return card(r, ev, me, { podium: s[0] === 'performance' || s[0] === 'insights' }); }).join('') + '</div>';
    });
    html += UI.sectionHead('Event analytics', '<span class="fx-sicon">' + ico('chart', 18) + '</span>') + '<div class="fx-grid">' + sec.groups.map(function (r) { return card(r, ev, me, { podium: true }); }).join('') + '</div>' +
      '<div class="fx-charts">' + barChart('Game difference', 'bolt', report.charts.diff, { diverge: true, me: me, sub: 'Top ' + report.charts.diff.length }) + barChart('Margins of victory', 'target', report.charts.margins, { sub: 'Matches won by 1, 2, 3 ... games' }) +
      (report.charts.groups.length > 1 ? barChart('Games per match by ' + ev.groupLabel.toLowerCase(), 'fire', report.charts.groups, {}) : '') + '</div>';
    if (report.fallbacks.length) html += '<details class="card flat fx-why-all"><summary>Why some cards are empty (' + report.fallbacks.length + ')</summary><ul>' + uniqWhy(report.fallbacks).map(function (x) { return '<li><b>' + esc(x.titles.join(', ')) + '</b>: ' + esc(x.why) + '</li>'; }).join('') + '</ul></details>';
    return '<div class="fx-root' + (anim ? ' fx-anim' : '') + '">' + html + '</div>';
  };
  function uniqWhy(list) {
    var by = {}, order = [];
    list.forEach(function (x) { if (!by[x.why]) { by[x.why] = { why: x.why, titles: [] }; order.push(by[x.why]); } by[x.why].titles.push(x.title); });
    return order;
  }
  function spotlight(sp, ev, me) {
    var form = sp.form.length ? '<span class="fx-form">' + sp.form.map(function (r) { return '<i class="r' + r + '">' + r + '</i>'; }).join('') + '</span>' : '';
    return '<section class="card gold fx-spot"><div class="row between wrap"><div><span class="fx-kicker">' + esc(ev.unitLabel) + ' spotlight</span><h3>' + esc(sp.name) + (me.indexOf(sp.id) >= 0 ? ' ' + UI.pill('You', 'gold') : '') + '</h3></div>' + form + '</div>' +
      '<div class="fx-tiles">' + [['Played', sp.played], ['Won', sp.wins], ['Lost', sp.losses], ['Win rate', sp.winPct + '%'], ['Games', sp.gf + '-' + sp.ga], ['Best run', sp.longestWin], ['Table place', sp.rank ? '#' + sp.rank + ' of ' + sp.of : '–']].map(function (x) { return '<div class="fx-tile"><b>' + esc(x[1]) + '</b><span>' + esc(x[0]) + '</span></div>'; }).join('') + '</div>' +
      (sp.held.length ? '<p class="small"><b>Records held:</b> ' + sp.held.map(function (h) { return UI.pill(h, 'gold'); }).join(' ') + '</p>' : '<p class="muted small">No record held in this view yet.</p>') + '</section>';
  }

  /** Mounts used by the tournament and league pages. */
  UI.factsForTournament = function (s, tid, me) { return UI.factsView(P.forTournament(E, s, tid, filterFromRoute()), { me: me }); };
  UI.factsForLeague = function (s, lid, me) { return UI.factsView(P.forLeague(E, s, lid, filterFromRoute()), { me: me }); };

  /* ---------------------------------------------------------------- actions */
  function hashWith(changes) {
    var raw = (location.hash || '#/').slice(1), i = raw.indexOf('?'), path = i >= 0 ? raw.slice(0, i) : raw, q = {};
    Object.keys(UI.route.query || {}).forEach(function (k) { q[k] = UI.route.query[k]; });
    Object.keys(changes).forEach(function (k) { if (changes[k]) q[k] = changes[k]; else delete q[k]; });
    var qs = Object.keys(q).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]); }).join('&');
    return '#' + path + (qs ? '?' + qs : '');
  }
  UI.changes['fx-filter'] = function (el) { var c = {}; c[el.dataset.key] = el.value; UI.go(hashWith(c)); };
  A['fx-reset'] = function () { UI.go(hashWith({ fg: '', fe: '', fs: '' })); };
  function share(text) {
    var url = location.href;
    if (navigator.share) { navigator.share({ title: 'JVT Padel · Statistics / Facts', text: text, url: url }).catch(function () {}); return; }
    var all = text + '\n' + url;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(all).then(function () { UI.toast('Copied. Paste it anywhere to share.'); }, function () { window.open('https://wa.me/?text=' + encodeURIComponent(all), '_blank', 'noopener'); });
    else window.open('https://wa.me/?text=' + encodeURIComponent(all), '_blank', 'noopener');
  }
  A['fx-share'] = function (el) { share(el.dataset.text || ''); };
  A['fx-share-all'] = function () {
    if (!last) return;
    var top = last.facts.slice(0, 4).map(function (f) { return '• ' + f.text; }).join('\n');
    share(last.event.name + ' · Statistics / Facts\n' + top);
  };
  A['fx-pdf'] = function () {
    document.body.classList.add('print-facts');
    var done = function () { document.body.classList.remove('print-facts'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(function () { window.print(); setTimeout(done, 1500); }, 50);
  };
  A['fx-image'] = function () {
    if (!last) return;
    var c = drawCard(last);
    var name = (last.event.name || 'event').replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() + '-facts.png';
    c.toBlob(function (blob) {
      if (!blob) { UI.toast('The image could not be made on this device.', true); return; }
      var file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: last.event.name }).catch(function () {}); return; }
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      UI.toast('Image saved: ' + name);
    }, 'image/png');
  };

  /** The share image: 1080 x 1350, black and gold, a court in the background, the headline records and three fun facts. */
  function drawCard(r) {
    var W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
    var x = c.getContext('2d'), gold = '#d4af5f', ivory = '#f3ede0', muted = '#a39a88';
    var g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#141416'); g.addColorStop(1, '#070708'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(212,175,95,0.14)'; x.lineWidth = 3;
    x.strokeRect(140, 120, 800, 1110); x.beginPath(); x.moveTo(140, 675); x.lineTo(940, 675); x.moveTo(140, 400); x.lineTo(940, 400); x.moveTo(140, 950); x.lineTo(940, 950); x.moveTo(540, 400); x.lineTo(540, 950); x.stroke();
    x.fillStyle = gold; x.font = '600 30px Inter, Segoe UI, sans-serif'; x.fillText('JVT PADEL · STATISTICS / FACTS', 70, 100);
    x.fillStyle = ivory; x.font = '700 64px Georgia, serif'; wrap(x, r.event.name, 70, 180, W - 140, 72, 2);
    var hof = r.sections.hallOfFame.concat(r.sections.performance).filter(function (z) { return !z.empty && z.holder; });
    var pick = [], seen = {};
    hof.forEach(function (z) { if (pick.length < 4 && !seen[z.title]) { seen[z.title] = 1; pick.push(z); } });
    var y = 330;
    pick.forEach(function (z, i) {
      x.fillStyle = i === 0 ? 'rgba(212,175,95,0.16)' : 'rgba(255,255,255,0.04)'; round(x, 70, y, W - 140, 150, 22); x.fill();
      x.strokeStyle = i === 0 ? gold : 'rgba(212,175,95,0.35)'; x.lineWidth = 2; round(x, 70, y, W - 140, 150, 22); x.stroke();
      x.fillStyle = gold; x.font = '600 26px Inter, Segoe UI, sans-serif'; x.fillText(z.title.toUpperCase(), 105, y + 46);
      x.fillStyle = ivory; x.font = '700 40px Inter, Segoe UI, sans-serif'; wrap(x, z.holder, 105, y + 96, W - 210, 44, 1);
      x.fillStyle = muted; x.font = '400 26px Inter, Segoe UI, sans-serif'; if (z.value) x.fillText(z.value, 105, y + 132);
      y += 172;
    });
    x.fillStyle = gold; x.font = '600 28px Inter, Segoe UI, sans-serif'; x.fillText('FUN FACTS', 70, y + 30); y += 70;
    x.fillStyle = ivory; x.font = '400 30px Inter, Segoe UI, sans-serif';
    r.facts.slice(0, 3).forEach(function (f) { y = wrap(x, '• ' + f.text, 70, y, W - 140, 40, 2) + 14; });
    x.fillStyle = muted; x.font = '400 24px Inter, Segoe UI, sans-serif'; x.fillText(r.matchesFinished + ' finished matches · ' + new Date().toISOString().slice(0, 10), 70, H - 60);
    return c;
  }
  function round(x, l, t, w, h, rad) { x.beginPath(); x.moveTo(l + rad, t); x.arcTo(l + w, t, l + w, t + h, rad); x.arcTo(l + w, t + h, l, t + h, rad); x.arcTo(l, t + h, l, t, rad); x.arcTo(l, t, l + w, t, rad); x.closePath(); }
  function wrap(x, text, l, t, w, lh, maxLines) {
    var words = String(text).split(' '), line = '', n = 0;
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (x.measureText(test).width > w && line) { if (++n >= maxLines) { x.fillText(line + '…', l, t); return t + lh; } x.fillText(line, l, t); t += lh; line = words[i]; } else line = test;
    }
    if (line) x.fillText(line, l, t);
    return t + lh;
  }
})();
