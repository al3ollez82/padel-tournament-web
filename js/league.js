/* League module (v12): organizer screens (create leagues, divisions, weekly confirmations and replacements, Americano matches,
 * scores, rankings) and the player's league dashboard. Route: #/league (list or player dashboard), #/league/<id>?tab=... */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;
  /* The League menu is shown to every player; only players of the Ladies Beginners League can open the pages (config.leagueForPlayers is no longer needed). */
  UI.leagueForPlayers = function () { return true; };

  function uid() { return S.session && S.session.userId; }
  function T(t) { return E.timeLabel(t); }
  function nameOf(id) { return E.fullName(E.playerById(S.state, id)); }
  function done(r, msg) { if (!r.ok) { UI.toast(r.error, true); return false; } if (msg) UI.toast(msg); UI.render(true); return true; }
  function q() { return UI.route.query; }
  function hrefFor(patch) {       // same page, changed query values
    var cur = Object.assign({}, q()), k;
    for (k in patch) { if (patch[k] === '' || patch[k] == null) delete cur[k]; else cur[k] = patch[k]; }
    var qs = Object.keys(cur).map(function (x) { return encodeURIComponent(x) + '=' + encodeURIComponent(cur[x]); }).join('&');
    return '#/' + UI.route.parts.join('/') + (qs ? '?' + qs : '');
  }
  function go(patch) { UI.go(hrefFor(patch)); }
  /** A row of tabs (for weeks or divisions). items: [{ value, label, sub, cls }]; picking one sets query key `key`. */
  function lgTabs(items, current, key, label, reset) {
    return '<nav class="lg-tabs" role="tablist" aria-label="' + esc(label) + '">' + items.map(function (it) {
      var patch = {}; patch[key] = it.value; (reset || []).forEach(function (k) { patch[k] = ''; });
      var on = String(it.value) === String(current);
      return '<a role="tab" class="lg-tab' + (on ? ' on' : '') + (it.cls ? ' ' + it.cls : '') + '" aria-selected="' + on + '" href="' + hrefFor(patch) + '">' + esc(it.label) + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</a>';
    }).join('') + '</nav>';
  }
  /** The two ranking switches: Overall Ranking and Sub Ranking (only one view at a time). */
  C['lg-view'] = function (el) { go({ view: el.checked ? el.dataset.value : '' }); };
  function viewSwitches(view, withSub) {
    function sw(value, label) { return '<label class="row lg-switch"><span class="switch"><input type="checkbox" data-change="lg-view" data-value="' + value + '"' + (view === value ? ' checked' : '') + '><i></i></span><span>' + label + '</span></label>'; }
    return '<div class="row wrap lg-views">' + sw('overall', 'Overall Ranking') + (withSub ? sw('sub', 'Sub Ranking') : '') + '</div>';
  }
  /**
   * The ranking grid: Player Name | Week 1 Points ... Week N Points | Total Overall Points. Cells show the points of the day's finishing
   * position; a "forced" cell is a player who was out (replaced) and took a forced last place; italic = the day is not finished yet.
   */
  function gridTable(g, myId, opts) {
    opts = opts || {};
    if (!g || !g.rows.length) return UI.banner(g && g.scope === 'SUB' ? 'No sub players yet. Add them in the Divisions tab.' : 'No players yet.');
    var cols = [], i;
    for (i = 1; i <= g.weeks; i++) cols.push(i);
    var totalLabel = g.scope === 'SUB' ? 'Total Sub Points' : 'Total Overall Points';
    var guestRows = (g.guests || []).map(function (r) {
      return '<tr class="lg-guest-row' + (myId && r.playerId === myId ? ' me' : '') + '"><td><b>' + r.rank + '</b></td><td>' + UI.orgMark(r.playerId) + esc(r.name) + guestTag(r.home) + '</td><td class="muted lg-guest-cell" colspan="' + (cols.length + 1) + '">Week ' + g.guestWeekNo + (r.played ? ': ' + r.wins + 'W ' + r.losses + 'L ' + r.ties + 'T, ' + r.gamesFor + ' won / ' + r.gamesAgainst + ' lost' : ': no result yet') + ' · no ranking points</td></tr>';
    }).join('');
    return '<p class="swipe-hint">Swipe sideways to see every week &rarr;</p><div class="card flat table-wrap" tabindex="0" role="region" aria-label="Ranking table, scrolls sideways"><table class="lg-table lg-grid"><thead><tr><th>#</th><th>Player Name</th>' + cols.map(function (n) { return '<th>Week ' + n + ' Points</th>'; }).join('') + '<th>' + totalLabel + '</th></tr></thead><tbody>' +
      g.rows.map(function (r) {
        var cells = cols.map(function (n) {
          var c = r.cells[n];
          if (!c) return '<td class="muted">–</td>';
          var tip = (c.divisionName ? c.divisionName + ' · ' : '') + (c.position ? E.ordinal ? E.ordinal(c.position) : '#' + c.position : '') + (c.forced ? ' · replaced, forced last place' : '') + (c.forName ? ' · for ' + c.forName : '') + (c.provisional ? ' · provisional' : '');
          return '<td class="' + (c.forced ? 'forced ' : '') + (c.provisional ? 'prov' : '') + '" title="' + esc(tip) + '">' + c.points + (c.position ? '<small>#' + c.position + '</small>' : '') + '</td>';
        }).join('');
        return '<tr' + (myId && r.playerId === myId ? ' class="me"' : '') + '><td><b>' + r.rank + '</b></td><td>' + UI.orgMark(r.playerId) + esc(r.name) + (opts.showDivision && r.divisionName ? '<br><small class="muted">' + esc(r.divisionName) + '</small>' : '') + '</td>' + cells + '<td><b>' + r.total + '</b></td></tr>';
      }).join('') + guestRows + '</tbody></table></div><p class="muted small">' + esc(pointsNote(g)) + (g.scope === 'SUB' ? ' Sub players earn the points of the position they finish in; they never appear in the main ranking.' : '') + (guestRows ? ' Guests are listed under the permanent players and earn no points here; their own division ranking does not change.' : '') + '</p>';
  }
  /** "Points by finishing position: Div 1 48 to 41, Div 2 40 to 33 ..." for the league of a grid. */
  function pointsNote(g) {
    var st = S.state, l = E.leagueById(st, g.leagueId);
    if (!l) return '';
    var txt = E.divisionsOfLeague(st, l.id).map(function (d) { var r = E.leaguePointsRange(st, l, d); return d.name + ' ' + r.top + ' to ' + r.bottom; }).join(', ');
    return 'Points by finishing position of each league day (1st place first): ' + txt + '. Subs and replacements from other divisions are not in the main table; the players who were replaced take the bottom places, ordered by how their replacements finished.';
  }
  C['lg-nav'] = function (el) { var p = {}; p[el.dataset.key] = el.value; if (el.dataset.reset) el.dataset.reset.split(',').forEach(function (k) { p[k] = ''; }); go(p); };
  function navSelect(label, key, value, options, reset) {
    return '<label class="field"><span>' + esc(label) + '</span><select class="input" data-change="lg-nav" data-key="' + key + '"' + (reset ? ' data-reset="' + reset + '"' : '') + '>' + UI.options(options, value) + '</select></label>';
  }
  function weekPill(w) {
    var cls = w.status === 'FINISHED' ? 'ok' : w.status === 'GENERATED' ? 'gold' : '';
    return UI.pill(E.WEEK_STATUS_LABEL[w.status], cls);
  }
  function genderPill(l) { return UI.pill(l.gender === 'FEMALE' ? 'Female players only' : 'Mixed players allowed', l.gender === 'FEMALE' ? 'gold' : ''); }
  function courtsText(s, ids) { return ids.map(function (id) { return E.courtName(s, id); }).join(' & ') || 'No court'; }
  function tile(label, value) { return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>'; }

  // ---- 26dh: guest marks and match formats
  /** The GUEST label with the home division (home = '' when it is not known). */
  function guestTag(home) { return ' <span class="pill lg-guest">GUEST</span>' + (home ? '<br><small class="muted">Home Division: ' + esc(home) + '</small>' : ''); }
  function guestHome(g) { return g ? E.guestHomeName(S.state, g) : ''; }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  /** One line for a league: the shared format, or every division's own. */
  function formatText(s, l) {
    var ds = E.divisionsOfLeague(s, l.id).map(function (d) { return { d: d, f: E.divisionFormat(s, d).label }; });
    if (!ds.length || ds.every(function (x) { return x.f === ds[0].f; })) return ds.length ? ds[0].f : 'Race to ' + l.totalGames + ' games';
    return ds.length > 3 ? 'Own scoring per division' : ds.map(function (x) { return x.d.name + ': ' + x.f; }).join(' · ');
  }
  /** Scoring fields of one division. suffix = '' or '_2' (the create form has a set per division). */
  function scoringFields(suffix, system, target) {
    return '<label class="field"><span>Scoring system</span><select class="input" name="scoringSystem' + suffix + '" data-change="lg-scoring" data-suffix="' + suffix + '">' + UI.options([['LEAGUE', 'Same as the league (Total games)'], ['GAMES', 'Games'], ['POINTS', 'Points']], system) + '</select></label>' +
      '<label class="field"><span>Target per match</span><input class="input" type="number" min="1" max="99" step="1" inputmode="numeric" name="scoringTarget' + suffix + '" value="' + esc(target || '') + '" placeholder="e.g. 4, 6, 16, 21"' + (system === 'LEAGUE' ? ' disabled' : ' required') + '></label>';
  }
  C['lg-scoring'] = function (el) {
    var t = el.form && el.form.querySelector('[name="scoringTarget' + (el.dataset.suffix || '') + '"]'); if (!t) return;
    t.disabled = el.value === 'LEAGUE'; t.required = !t.disabled; if (t.disabled) t.value = '';
  };
  function guestLimitFields(l) {
    return '<label class="field"><span>Guests per division, at most (0 = no limit)</span><input class="input" type="number" min="0" max="12" step="1" name="maxGuestsPerDivision" value="' + (l ? l.maxGuestsPerDivision || 0 : 0) + '"></label>' +
      '<label class="field"><span>Guest places per player on one league day, at most (0 = no limit)</span><input class="input" type="number" min="0" max="12" step="1" name="maxGuestAppearances" value="' + (l ? l.maxGuestAppearances || 0 : 0) + '"></label>';
  }
  /** The settings of divisions 1 to n in the create form; what was typed before stays when the number changes. */
  function newDivisionRows(n, old) {
    var html = '';
    for (var i = 1; i <= n; i++) {
      var o = old[i] || {}, sys = o.scoringSystem || 'LEAGUE';
      html += '<fieldset class="field full lg-divcfg"><legend>Division ' + i + '</legend><div class="form-grid"><label class="field"><span>Name</span><input class="input" name="divName_' + i + '" maxlength="40" required value="' + esc(o.divName || 'Division ' + i) + '"></label>' +
        '<label class="field"><span>Places</span><select class="input" name="divSize_' + i + '">' + UI.options([8, 7, 6, 5, 4].map(function (x) { return [x, x + ' players']; }), o.divSize || 8) + '</select></label>' + scoringFields('_' + i, sys, o.scoringTarget) + '</div></fieldset>';
    }
    return html;
  }
  UI.inputs['lg-divcount'] = function (el) {
    var n = Number(el.value), box = el.form.querySelector('[data-role="lg-divrows"]'), old = {};
    if (!box || !Number.isInteger(n) || n < E.LEAGUE_MIN_DIVISIONS || n > E.LEAGUE_MAX_DIVISIONS) return;
    Array.prototype.forEach.call(box.querySelectorAll('[name]'), function (x) { var k = x.name.split('_'); (old[k[1]] = old[k[1]] || {})[k[0]] = x.value; });
    box.innerHTML = newDivisionRows(n, old);
  };

  // ------------------------------------------------ searchable dropdown (details + search box + list of buttons)
  /** groups: [{ title, items: [{ id, name, disabled, reason }] }]. Each item is a button that runs data-act=act with data-value=id. */
  function combo(label, groups, act, attrs, cls) {
    var body = groups.map(function (g) {
      if (!g.items.length) return '';
      return '<li class="combo-group">' + esc(g.title) + '</li>' + g.items.map(function (it) {
        return '<li class="combo-li"><button type="button" class="combo-item" data-act="' + act + '" data-value="' + esc(it.id) + '" ' + attrs + (it.disabled ? ' disabled' : '') + '>' + esc(it.name) +
          (it.reason ? ' <small class="muted">· ' + esc(it.reason) + '</small>' : '') + '</button></li>';
      }).join('');
    }).join('');
    return '<details class="combo' + (cls ? ' ' + cls : '') + '"><summary>' + label + '</summary><div class="combo-panel"><div class="combo-bar"><b>Choose a player</b><button type="button" class="combo-x" data-act="combo-close" aria-label="Close">Close</button></div><input class="input" type="search" placeholder="Search players…" data-input="combo-filter" aria-label="Search players" autocomplete="off">' +
      '<ul class="combo-list">' + body + '</ul><p class="muted small combo-none" hidden>No player found.</p></div></details>';
  }
  A['combo-close'] = function (el) { var d = el.closest('details'); if (d) d.open = false; };
  // the dropdown closes when you tap outside it or press Escape; only one is open at a time
  document.addEventListener('click', function (ev) {
    var open = document.querySelectorAll('details.combo[open]');
    for (var i = 0; i < open.length; i++) if (!open[i].contains(ev.target)) open[i].open = false;
    // a picked player redraws the page: the open list disappears without a toggle event, so clear the dimmed background here
    var item = ev.target.closest && ev.target.closest('.combo-item'), own = item && item.closest('details.combo');
    if (own) own.open = false;
    if (!document.querySelector('details.combo[open]')) document.body.classList.remove('combo-open');
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') document.querySelectorAll('details.combo[open]').forEach(function (d) { d.open = false; }); });
  document.addEventListener('toggle', function (ev) {
    var d = ev.target;
    if (d && d.classList && d.classList.contains('combo')) {
      document.body.classList.toggle('combo-open', !!document.querySelector('details.combo[open]'));
      if (d.open) { var inp = d.querySelector('input[type=search]'); if (inp && window.innerWidth > 640) inp.focus(); }
    }
  }, true);
  UI.inputs['combo-filter'] = function (el) {
    var qv = el.value.trim().toLowerCase(), panel = el.closest('.combo-panel'), shown = 0;
    panel.querySelectorAll('.combo-li').forEach(function (li) { var hit = !qv || li.textContent.toLowerCase().indexOf(qv) >= 0; li.hidden = !hit; if (hit) shown++; });
    panel.querySelectorAll('.combo-group').forEach(function (g) {
      var n = g.nextElementSibling, any = false;
      while (n && !n.classList.contains('combo-group')) { if (!n.hidden) any = true; n = n.nextElementSibling; }
      g.hidden = !any;
    });
    var none = panel.querySelector('.combo-none'); if (none) none.hidden = shown > 0;
  };

  // ------------------------------------------------ ranking table (organizer and player)
  /** Green up arrow = promoted, red down arrow = demoted (OUT = demoted out of the league, onto the waiting list). */
  function mvMark(m) {
    if (m === 'UP') return ' <span class="mv up" title="Promoted: moves up a division next league day"><span aria-hidden="true">\u2191</span><span class="sr"> Promoted</span></span>';
    if (m === 'DOWN') return ' <span class="mv down" title="Demoted: moves down a division next league day"><span aria-hidden="true">\u2193</span><span class="sr"> Demoted</span></span>';
    if (m === 'OUT') return ' <span class="mv down out" title="Demoted out of the league: goes to the waiting list"><span aria-hidden="true">\u2193</span><span class="sr"> Demoted</span> <small>waiting list</small></span>';
    return '';
  }
  function mvLegend(marks) {
    var any = Object.keys(marks || {}).length;
    return any ? '<p class="mv-legend small"><span class="mv up">\u2191</span> promoted &nbsp; <span class="mv down">\u2193</span> demoted</p>' : '';
  }
  function rankingTable(s, rows, myId, marks) {
    marks = marks || {};
    if (!rows.length) return UI.banner('The ranking appears when the matches of this league day are generated.');
    return '<div class="card flat table-wrap"><table class="lg-table"><thead><tr><th>#</th><th>Player</th><th title="Matches played">P</th><th>W</th><th>L</th><th>T</th><th title="Games (or points) won in the matches">GW</th><th title="Games (or points) lost in the matches">GL</th><th title="Match points this day (win 3, tie 1)">Day</th><th title="League points for the finishing position">Pts</th><th title="League points so far">Total</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var me = r.isMe || (myId && (r.playerId === myId || (!r.out && r.playedBy === myId)));
        var nm = r.name || E.fullName(E.playerById(s, r.playerId));
        var rep = r.playedByName || (r.playedBy && r.playedBy !== r.playerId ? E.fullName(E.playerById(s, r.playedBy)) : '');
        var note = r.out ? '<br><small class="muted">' + (rep ? 'replaced by ' + UI.orgMark(r.playedBy) + esc(rep) : 'absent') + ' · last place</small>' : '';
        var mk = marks[r.playerId], guest = r.guest || r.kind === 'GUEST';
        var home = guest ? (r.home != null ? r.home : guestHome(E.guestOf(s, r.weekId, r.playerId))) : '';
        return '<tr class="' + (me ? 'me ' : '') + (r.out ? 'out ' : '') + (guest ? 'lg-guest-row ' : '') + (mk === 'UP' ? 'mv-row-up' : mk ? 'mv-row-down' : '') + '"><td><b>' + r.weekPosition + '</b></td><td>' + UI.orgMark(r.playerId) + esc(nm) + (guest ? guestTag(home) : '') + mvMark(mk) + note + '</td>' +
          (r.out ? '<td colspan="7" class="muted">–</td>' : '<td>' + r.played + '</td><td>' + r.wins + '</td><td>' + r.losses + '</td><td>' + r.ties + '</td><td>' + r.gamesFor + '</td><td>' + r.gamesAgainst + '</td><td>' + r.points + '</td>') +
          (guest ? '<td colspan="2" class="muted">no points</td></tr>' : '<td>' + (r.awardPoints != null ? r.awardPoints : '–') + '</td><td><b>' + (r.totalAward != null ? r.totalAward : '–') + '</b></td></tr>');
      }).join('') + '</tbody></table></div>' + mvLegend(marks);
  }
  /** Organizer: who replaced on this day and what they earned (sub players score in the Sub Ranking, league players get nothing for it). */
  function replacementsTable(s, w) {
    var rows = s.leagueRankings.filter(function (r) { return r.weekId === w.id && (r.kind === 'SUB' || r.kind === 'GUEST') && !(r.kind === 'GUEST' && E.guestOf(s, w.id, r.playerId)); }).sort(function (a, b) { return a.dayPosition - b.dayPosition; });
    if (!rows.length) return '';
    return UI.sectionHead('Replacements this day') + '<div class="card flat table-wrap"><table class="lg-table"><thead><tr><th title="Raw finishing position of the day, with every player who played">Finish</th><th>Player</th><th>For</th><th>P</th><th>W</th><th>L</th><th>T</th><th>Points</th></tr></thead><tbody>' + rows.map(function (r) {
      return '<tr><td>' + (r.dayPosition || '–') + '</td><td>' + UI.pnId(r.playerId) + '<br><small class="muted">' + (r.kind === 'SUB' ? 'Sub player' : 'League player') + '</small></td><td>' + UI.pnId(r.forId) + '</td><td>' + r.played + '</td><td>' + r.wins + '</td><td>' + r.losses + '</td><td>' + r.ties + '</td>' +
        '<td>' + (r.kind === 'SUB' ? '<b>' + r.awardPoints + '</b> <small class="muted">Sub Ranking</small>' : '<span class="muted">no points</span>') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  /**
   * Rounds are detected from the time slots: every match that starts at the same time belongs to the same round (Round 1 = the earliest
   * time, Round 2 = the next ...). Matches are numbered 1..n over the whole day in time and slot order. Returns [{ no, time, items: [{ m, n }] }].
   */
  function groupRounds(list) {
    var sorted = list.map(function (m, i) { return { m: m, i: i }; }).sort(function (a, b) { return String(a.m.time || '99:99').localeCompare(String(b.m.time || '99:99')) || (a.i - b.i); });
    var rounds = [], byTime = {}, n = 0;
    sorted.forEach(function (x) {
      var key = x.m.time || '';
      if (!byTime[key]) { byTime[key] = { no: rounds.length + 1, time: x.m.time || '', items: [] }; rounds.push(byTime[key]); }
      byTime[key].items.push({ m: x.m, n: ++n });
    });
    return rounds;
  }
  UI.leagueRounds = groupRounds;
  var roundSel = {};       // weekKey -> chosen round number (kept across re-renders)
  A['lg-round-pick'] = function (el) { roundSel[el.dataset.key] = Number(el.dataset.round); UI.render(true); };
  /**
   * Button-based round selector: one button per round (time slot) in a horizontally scrollable strip; only the chosen round's matches are
   * shown. Unless the user picked one, the first round with an unfinished match is shown (else Round 1).
   * isDone(m): finished match. render(m, n): the match card.
   */
  function roundsHtml(weekId, list, isDone, render, wrap) {
    var rounds = groupRounds(list);
    if (!rounds.length) return '';
    var cur = roundSel[weekId];
    if (!rounds.some(function (r) { return r.no === cur; })) {
      cur = (rounds.filter(function (r) { return r.items.some(function (x) { return !isDone(x.m); }); })[0] || rounds[0]).no;
    }
    var nav = '<nav class="lg-tabs lg-roundbar" role="tablist" aria-label="Rounds">' + rounds.map(function (r) {
      var done = r.items.filter(function (x) { return isDone(x.m); }).length, on = r.no === cur;
      return '<button type="button" role="tab" class="lg-tab' + (on ? ' on' : '') + (done === r.items.length ? ' done' : '') + '" aria-selected="' + on + '" data-act="lg-round-pick" data-key="' + esc(weekId) + '" data-round="' + r.no + '">Round ' + r.no + '<small>' + esc(T(r.time)) + '</small></button>';
    }).join('') + '</nav>';
    var r = rounds.filter(function (x) { return x.no === cur; })[0], dn = r.items.filter(function (x) { return isDone(x.m); }).length;
    return '<div class="lg-rounds">' + nav + '<div class="lg-round-head"><b>Round ' + r.no + '</b><span class="muted small">' + esc(T(r.time)) + ' · ' + r.items.length + ' match' + (r.items.length === 1 ? '' : 'es') + (dn ? ' · ' + dn + ' played' : '') + '</span></div>' +
      (function () {
        var body = '<div class="stack-s lg-round-body">' + r.items.map(function (x) { return render(x.m, x.n, dn === r.items.length); }).join('') + '</div>';
        return wrap ? wrap(r, body, dn === r.items.length, weekId) : body;
      })() + '</div>';
  }
  /** v26bd: a side's names with the organizer diamond (the ids come with the engine's match views; older data falls back to the names). */
  function sideText(ids, names) { return (ids && ids.length ? ids.map(function (id, i) { return UI.ptId(id) || names[i]; }) : names).join(' & '); }
  function matchLine(m, n) {
    var score = m.homeScore != null && m.awayScore != null ? m.homeScore + ' – ' + m.awayScore : 'vs';
    var cls = m.outcome === 'WIN' ? ' win' : m.outcome === 'LOSS' ? ' loss' : '';
    return '<div class="card dmatch lg-mline' + (m.mine ? ' mine' : '') + cls + '"><div class="row between wrap"><span class="muted small"><b>Match ' + n + '</b> · ' + esc(T(m.time)) + ' · ' + esc(m.court) + '</span>' + UI.statusPill({ status: m.status }) + '</div>' +
      '<div class="dm-score"><span>' + esc(sideText(m.homeIds, m.home)) + '</span><b>' + esc(score) + '</b><span>' + esc(sideText(m.awayIds, m.away)) + '</span></div></div>';
  }

  // =============================================================== ORGANIZER
  function nextMonday() { return E.addDays(E.todayIso(), ((8 - new Date().getDay()) % 7) || 7); }
  function orgHome() {
    var s = S.state;
    var missing = E.LEAGUE_KEYS && ['A', 'B', 'LADIES'].filter(function (c) { return !s.leagues.some(function (l) { return l.code === c; }); });
    var setup = missing.length ? '<form class="card stack" data-form="league-setup"><h3>' + (s.leagues.length ? 'Create the missing leagues' : 'Create the three leagues') + '</h3>' +
      '<p class="muted small">Creates ' + missing.map(function (c) { return E.LEAGUE_PRESETS[c].name; }).join(', ') + ' with their divisions, fixed weekly day and times, and courts. League A &amp; B: every Monday 6:00 PM to 10:30 PM. Ladies Beginners: every Sunday 7:00 PM to 10:00 PM.</p>' +
      '<div class="form-grid"><label class="field"><span>League start date</span><input class="input" type="date" name="startDate" required value="' + esc(nextMonday()) + '"></label>' +
      '<label class="field"><span>Duration (weeks)</span><input class="input" type="number" name="weeks" min="1" max="52" step="1" required value="9"></label>' +
      '<label class="field"><span>Total games per match (race)</span><input class="input" type="number" name="totalGames" min="1" max="99" step="1" required value="5"></label></div>' +
      '<button class="btn" type="submit">Create leagues</button></form>' : '';
    var courts = s.courts.filter(function (c) { return c.isActive; });
    var custom = '<details class="card"><summary><b>Add another league</b></summary><form class="stack mt" data-form="league-new">' +
      '<div class="form-grid"><label class="field full"><span>League name</span><input class="input" name="name" required></label>' +
      UI.imagePicker('imageUrl', '', 'League picture', 'JPG or PNG. Optional; you can add or change it later in the league settings.', 'round') +
      '<label class="field"><span>Who can play</span><select class="input" name="gender">' + UI.options([['MIXED', 'Mixed players allowed'], ['FEMALE', 'Female players only']], 'MIXED') + '</select></label>' +
      '<label class="field"><span>League start date</span><input class="input" type="date" name="startDate" required value="' + esc(nextMonday()) + '"></label>' +
      '<label class="field"><span>Duration (weeks)</span><input class="input" type="number" name="weeks" min="1" max="52" required value="9"></label>' +
      '<label class="field"><span>Total games (race), for divisions without a scoring system of their own</span><input class="input" type="number" name="totalGames" min="1" max="99" required value="5"></label>' +
      '<label class="field"><span>League day</span><select class="input" name="weekday">' + UI.options([1, 2, 3, 4, 5, 6, 0].map(function (n) { return [n, E.weekdayLabel(n)]; }), 1) + '</select></label>' +
      '<label class="field"><span>From</span><input class="input" type="time" name="startTime" required value="18:00"></label>' +
      '<label class="field"><span>To</span><input class="input" type="time" name="endTime" required value="22:30"></label>' +
      '<fieldset class="field full"><legend>Courts</legend><div class="row wrap">' + courts.map(function (c) { return '<label class="choice"><input type="checkbox" name="court" value="' + esc(c.id) + '"><span>' + esc(c.name) + '</span></label>'; }).join('') + '</div></fieldset></div>' +
      '<h3>Division Configuration</h3><div class="form-grid"><label class="field"><span>Number of divisions (' + E.LEAGUE_MIN_DIVISIONS + ' to ' + E.LEAGUE_MAX_DIVISIONS + ')</span><input class="input" type="number" name="divisions" min="' + E.LEAGUE_MIN_DIVISIONS + '" max="' + E.LEAGUE_MAX_DIVISIONS + '" step="1" inputmode="numeric" required value="' + E.LEAGUE_MIN_DIVISIONS + '" data-input="lg-divcount"></label>' + guestLimitFields(null) + '</div>' +
      '<div class="stack-s" data-role="lg-divrows">' + newDivisionRows(E.LEAGUE_MIN_DIVISIONS, {}) + '</div>' +
      '<p class="muted small">Division 1 is the highest level. The league time is shared between the divisions; times, courts and promotion numbers can be changed later in Settings. The target is the total of both scores of a match: with 21 points a match ends 12 – 9, for example.</p><button class="btn" type="submit">Create league</button></form></details>';
    var cards = s.leagues.length ? '<div class="grid">' + s.leagues.map(function (l) {
      var divs = E.divisionsOfLeague(s, l.id), players = divs.reduce(function (n, d) { return n + E.membersOfDivision(s, d.id).length; }, 0), guests = divs.reduce(function (n, d) { return n + E.divisionHeadcount(s, d.id).guests; }, 0);
      var weeks = s.leagueWeeks.filter(function (w) { return w.leagueId === l.id && divs[0] && w.divisionId === divs[0].id; });
      var fin = weeks.filter(function (w) { return w.status === 'FINISHED'; }).length;
      return '<a class="card tcard" href="#/league/' + esc(l.id) + '"><div class="row between"><span class="row">' + UI.circleImg(l.imageUrl, l.name, 'md') + '<h3>' + esc(l.name) + '</h3></span>' + UI.pill(l.status === 'closed' ? 'Finished' : 'Active', l.status === 'closed' ? '' : 'gold') + '</div>' +
        '<div class="meta"><span>' + genderPill(l) + '</span></div>' +
        UI.kv('League day', esc(E.weekdayLabel(l.weekday) + 's, ' + T(l.startTime) + ' – ' + T(l.endTime))) + UI.kv('Courts', esc(courtsText(s, l.courtIds))) + UI.kv('Divisions', esc(divs.map(function (d) { return d.name; }).join(', '))) +
        UI.kv('Players', players + ' of ' + divs.reduce(function (n, d) { return n + (d.size || E.LEAGUE_DIV_SIZE); }, 0) + (guests ? ' <span class="muted small">(+' + guests + (guests === 1 ? ' guest' : ' guests') + ')</span>' : '')) + UI.kv('Match format', esc(formatText(s, l))) + UI.kv('Weeks played', fin + ' of ' + l.weeks) + '</a>';
    }).join('') + '</div>' : UI.empty('No league yet', 'Create the three leagues to get started.');
    var mine = E.leagueCardsFor(s, uid()).length ? '<div><a class="btn ghost" href="#/league?me=1">My player view (leagues I play in)</a></div>' : '';
    return '<div class="stack"><div><h1>League</h1><p class="muted">League A, League B and the Ladies Beginners League. Weekly Americano; a league has 1 to 12 divisions.</p></div>' + mine + setup + cards + custom + '</div>';
  }
  F['league-setup'] = function (form, d) {
    return S.act('setupLeagues', { startDate: d.startDate, weeks: d.weeks, totalGames: d.totalGames }).then(function (r) { done(r, 'Leagues created.'); });
  };
  F['league-new'] = function (form, d) {
    var courts = Array.prototype.map.call(form.querySelectorAll('input[name=court]:checked'), function (x) { return x.value; });
    var pic = UI.pickedImage(d, 'imageUrl');
    var n = Number(d.divisions), cfg = [];
    if (!Number.isInteger(n) || n < E.LEAGUE_MIN_DIVISIONS || n > E.LEAGUE_MAX_DIVISIONS) { UI.toast('A league has ' + E.LEAGUE_MIN_DIVISIONS + ' to ' + E.LEAGUE_MAX_DIVISIONS + ' divisions.', true); return; }
    for (var i = 1; i <= n; i++) cfg.push({ name: d['divName_' + i], size: d['divSize_' + i], scoringSystem: d['scoringSystem_' + i], scoringTarget: d['scoringTarget_' + i] });
    return S.act('createLeague', { divisions: n, divisionConfigs: cfg, maxGuestsPerDivision: d.maxGuestsPerDivision, maxGuestAppearances: d.maxGuestAppearances, imageUrl: pic || '', name: d.name, gender: d.gender, startDate: d.startDate, weeks: d.weeks, totalGames: d.totalGames, weekday: d.weekday, startTime: d.startTime, endTime: d.endTime, courtIds: courts })
      .then(function (r) { if (done(r, 'League created.')) UI.go('#/league/' + r.result.leagueId); });
  };

  function defaultWeekNo(s, l) {
    var today = E.todayIso();
    var d0 = E.divisionsOfLeague(s, l.id)[0];
    var ws = d0 ? E.weeksOf(s, d0.id) : [];
    var w = ws.filter(function (x) { return x.date >= today; })[0] || ws[ws.length - 1];
    return w ? w.weekNo : 1;
  }
  function orgDetail() {
    var s = S.state, l = E.leagueById(s, UI.route.parts[1]);
    if (!l) return UI.back('#/league', 'League') + UI.empty('League not found', 'It may have been deleted.');
    var tab = q().tab === 'matches' ? 'weekly' : q().tab || 'weekly';
    var tabs = [['weekly', 'Matches &amp; Groups'], ['overview', 'Overview'], ['divisions', 'Divisions'], ['rankings', 'Rankings'], ['stats', 'Statistics / Facts'], ['settings', 'Settings'], ['log', 'Admin log']];
    var base = '#/league/' + l.id;
    var body = tab === 'overview' ? overviewTab(s, l) : tab === 'log' ? logTab(s, l) : tab === 'divisions' ? divisionsTab(s, l) : tab === 'rankings' ? rankingsTab(s, l) : tab === 'stats' ? UI.factsForLeague(s, l.id, []) : tab === 'settings' ? settingsTab(s, l) : weeklyTab(s, l);
    return '<div class="stack">' + UI.back('#/league', 'League') + '<div class="row lg-title">' + UI.circleImg(l.imageUrl, l.name, 'lg') + '<div><h1>' + esc(l.name) + '</h1><div class="meta"><span>' + genderPill(l) + '</span><span>' + esc(E.weekdayLabel(l.weekday) + 's ' + T(l.startTime) + ' – ' + T(l.endTime)) + '</span><span>' + esc(courtsText(s, l.courtIds)) + '</span><span>' + esc(formatText(s, l)) + '</span><span>' + l.weeks + ' weeks from ' + esc(E.longDay(l.startDate)) + '</span></div></div></div>' +
      '<div class="seg" role="tablist">' + tabs.map(function (t) { return '<a role="tab" href="' + base + '?tab=' + t[0] + '" aria-selected="' + (t[0] === tab) + '">' + t[1] + '</a>'; }).join('') + '</div>' + body + '</div>';
  }

  // ---- v26be: Matches & Groups tab. Step by step: Division buttons (earliest start time first, selected by default) > Week buttons >
  // two big buttons, Matches or Player Confirmations. Matches shows the rounds side by side; picking one shows its matches with score entry.
  function bigButtons(items, current) {
    return '<nav class="lg-big" role="tablist" aria-label="Section">' + items.map(function (it) {
      var on = it.value === current;
      return '<a role="tab" class="lg-big-btn' + (on ? ' on' : '') + '" aria-selected="' + on + '" href="' + hrefFor({ sec: it.value }) + '"><span class="lg-big-ic" aria-hidden="true">' + it.icon + '</span><b>' + esc(it.label) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</a>';
    }).join('') + '</nav>';
  }
  function weeklyTab(s, l) {
    var divs = E.divisionsByStartTime(s, l.id);
    if (!divs.length) return UI.banner('This league has no divisions.');
    var d = divs.filter(function (x) { return x.id === q().div; })[0] || divs[0];
    var ws = E.weeksOf(s, d.id), weekNo = Number(q().week) || defaultWeekNo(s, l);
    var w = ws.filter(function (x) { return x.weekNo === weekNo; })[0] || ws[0];
    var divBar = lgTabs(divs.map(function (x) { return { value: x.id, label: x.name, sub: T(x.startTime) }; }), d.id, 'div', 'Divisions', ['sec', 'only']);
    if (!w) return '<div class="stack lg-steps">' + divBar + UI.banner('This division has no league days.') + '</div>';
    var wkBar = lgTabs(ws.map(function (x) {
      return { value: x.weekNo, label: 'Week ' + x.weekNo, sub: E.shortDay(x.date), cls: x.status === 'FINISHED' ? 'done' : x.status === 'GENERATED' ? 'live' : '' };
    }), w.weekNo, 'week', 'Weeks of ' + d.name, ['sec', 'only']);
    var ms = E.leagueMatchesOfWeek(s, w.id), rd = E.weekReadiness(s, w.id);
    var sec = q().sec === 'confirm' || q().sec === 'matches' ? q().sec : ms.length ? 'matches' : 'confirm';
    var nDone = ms.filter(function (m) { return E.isPlayed(m); }).length;
    var secBar = bigButtons([
      { value: 'matches', label: 'Matches', icon: '🎾', sub: ms.length ? nDone + ' of ' + ms.length + ' played' : 'not generated yet' },
      { value: 'confirm', label: 'Player Confirmations', icon: '✔', sub: w.status === 'SCHEDULED' ? 'not opened yet' : rd.pending ? rd.pending + ' not answered' : rd.yes + ' yes · ' + rd.no + ' no' }
    ], sec);
    return '<div class="stack lg-steps">' + divBar + wkBar + weekControls(s, l, w.weekNo) + secBar + divisionDay(s, l, d, w, sec) + '</div>';
  }
  /** Open Week N (all divisions at once) and Rebuild day N: league-wide controls, shown inside the open week. */
  function weekControls(s, l, weekNo) {
    var divs = E.divisionsOfLeague(s, l.id);
    var weeks = divs.map(function (d) { return E.weeksOf(s, d.id).filter(function (w) { return w.weekNo === weekNo; })[0]; }).filter(Boolean);
    var anyClosed = weeks.some(function (w) { return w.status === 'SCHEDULED'; });
    var open = anyClosed ? '<div class="card row wrap between"><div><b>Load the division lists</b><p class="muted small">Opens this league day for every division: each shows its players, ready for Confirm and Replacement.' + (weekNo > 1 && (Number(l.movedWeek) || 0) < weekNo ? ' The promotion and demotion of week ' + (weekNo - 1) + ' are shown to you first; they are applied when you confirm.' : '') + '</p></div><div class="row wrap"><button class="btn" data-act="lg-open-week" data-league="' + esc(l.id) + '" data-week="' + weekNo + '">Open Week ' + weekNo + '</button>' + (weekNo > 1 && (Number(l.movedWeek) || 0) < weekNo ? '<button class="btn ghost small" data-act="lg-open-week" data-skip="1" data-league="' + esc(l.id) + '" data-week="' + weekNo + '" title="Open this day without moving anybody between divisions">Open without promotion / demotion</button>' : '') + '</div></div>' : '';
    // a day that is open (no matches yet) can have its lists rebuilt; this also applies the promotion / demotion if it was missed
    var rebuild = '';
    if (weekNo > 1 && weeks.length && weeks.some(function (x) { return x.status === 'OPEN'; }) && !weeks.some(function (x) { return x.status === 'GENERATED' || x.status === 'FINISHED'; })) {
      var missed = (Number(l.movementWeek) || 0) !== weekNo;
      rebuild = '<div class="card row wrap between"><div><b>' + (missed ? 'Promotion and demotion not applied to this day' : 'Lists look wrong?') + '</b><p class="muted small">' + (missed ? 'This day was opened without moving players between divisions. ' : '') + 'Rebuild the lists of league day ' + weekNo + (missed ? ': the players of week ' + (weekNo - 1) + ' are moved up and down first, then every division list is created again.' : ' from the current divisions.') + ' All Yes / No answers and replacements of this day are cleared.</p></div><button class="btn' + (missed ? '' : ' ghost') + '" data-act="lg-rebuild-day" data-league="' + esc(l.id) + '" data-week="' + weekNo + '">' + (missed ? 'Apply and rebuild day ' : 'Rebuild day ') + weekNo + '</button></div>';
    }
    return open + rebuild;
  }
  function divisionDay(s, l, d, w, sec) {
    sec = sec || 'confirm';
    var head = '<div class="row between wrap"><div><h2>' + esc(d.name) + '</h2><p class="muted small">' + esc(E.longDay(w.date)) + ' · ' + esc(T(d.startTime) + ' – ' + T(d.endTime)) + ' · ' + esc(courtsText(s, E.leagueCourts(s, l, d, w))) + '</p></div>' + weekPill(w) + '</div>';
    if (w.status === 'SCHEDULED') return (sec === 'confirm' ? weekConfirmOverview(s, l, w.weekNo, d.id) : '') + '<section class="card stack-s">' + head + '<p class="muted small">Not opened yet. ' + E.membersOfDivision(s, d.id).length + ' permanent players in this division' + (E.guestsOfWeek(s, w.id).length ? ' + ' + E.guestsOfWeek(s, w.id).length + ' guest' + (E.guestsOfWeek(s, w.id).length === 1 ? '' : 's') : '') + '.</p></section>';
    var entries = E.entriesOfWeek(s, w.id).slice().sort(function (a, b) { return (E.isGuestEntry(s, a) - E.isGuestEntry(s, b)) || (a.lastPosition || 99) - (b.lastPosition || 99) || (E.fullName(E.playerById(s, a.playerId)) < E.fullName(E.playerById(s, b.playerId)) ? -1 : 1); });
    // v26m: after the matches are generated the organizer can still change confirmations and replacements until the division starts
    var lock = w.status === 'GENERATED' ? E.leagueWeekLock(s, w) : '';
    var editable = w.status === 'OPEN' || (w.status === 'GENERATED' && !lock), rd = E.weekReadiness(s, w.id);
    function rowFor(e, editable, corr) {
      var rep = e.replacementId ? nameOf(e.replacementId) : '';
      var confirm = editable ? '<span class="yn" role="group" aria-label="Confirm ' + esc(nameOf(e.playerId)) + '"><button class="chip-btn' + (e.confirmed === 'YES' ? ' on yes' : '') + '" data-act="lg-confirm" data-entry="' + esc(e.id) + '"' + (corr ? ' data-correct="1"' : '') + ' data-value="YES" aria-pressed="' + (e.confirmed === 'YES') + '">Yes</button><button class="chip-btn' + (e.confirmed === 'NO' ? ' on no' : '') + '" data-act="lg-confirm" data-entry="' + esc(e.id) + '"' + (corr ? ' data-correct="1"' : '') + ' data-value="NO" aria-pressed="' + (e.confirmed === 'NO') + '">No</button></span>'
        : UI.pill(e.confirmed === 'YES' ? 'Yes' : e.confirmed === 'NO' ? 'No' : '–', e.confirmed === 'YES' ? 'ok' : '');
      var repCell;
      if (editable) {
        var opts = E.replacementOptions(s, e.id);
        var mk = function (g) { return opts.filter(function (o) { return o.group === g; }).map(function (o) { return { id: o.id, name: UI.ptId(o.id) || o.name, disabled: !o.available, reason: o.reason }; }); };
        repCell = combo(rep ? UI.pnId(e.replacementId) : '<span class="muted">Replacement…</span>', [{ title: '', items: [{ id: '', name: 'No replacement' }] }, { title: 'Sub players (points go to the Sub Ranking)', items: mk('REPLACEMENT') }, { title: 'League players (no points for the match)', items: mk('LEAGUE') }, { title: 'Waiting list players (no points)', items: mk('WAITING') }, { title: 'Players of other leagues (no points)', items: mk('OTHER') }], 'lg-replace', 'data-entry="' + esc(e.id) + '"' + (corr ? ' data-correct="1"' : ''));
      } else repCell = rep ? UI.pnId(e.replacementId) : '<span class="muted">–</span>';
      if (rep) repCell += '<span class="muted small lg-for"> · replacing ' + UI.pnId(e.playerId) + '</span>';
      if (e.changedAt && w.status !== 'OPEN') repCell += '<span class="muted small lg-changed"> · edited ' + esc(String(e.changedAt).replace('T', ' ').slice(0, 16)) + (e.changedBy ? ' by ' + UI.pnId(e.changedBy) : '') + '</span>';
      return '<article class="lg-pcard"><header class="lg-pcard-h"><span class="rank-pill">' + (E.isGuestEntry(s, e) ? 'guest' : e.lastPosition ? '#' + e.lastPosition : 'new') + '</span><b>' + UI.pnId(e.playerId) + (E.isGuestEntry(s, e) ? guestTag(guestHome(E.guestOf(s, w.id, e.playerId))) : '') + '</b></header><div class="lg-pcard-body"><div class="lg-field"><span class="lg-lbl">Confirm</span><div class="lg-confirm">' + confirm + '</div></div><div class="lg-field"><span class="lg-lbl">Replacement</span><div class="lg-rep">' + repCell + '</div></div></div></article>';
    }
    var only = q().only === 'pending';
    var pendingList = entries.filter(function (e) { return e.confirmed !== 'YES' && e.confirmed !== 'NO'; });
    var rows = (only ? pendingList : entries).map(function (e) { return rowFor(e, editable, false); }).join('');
    var divOrg = '';
    if (w.status !== 'FINISHED') {
      var seen = {}, cands = s.leagueMembers.filter(function (m) { if (m.leagueId !== l.id || seen[m.playerId]) return false; seen[m.playerId] = true; return true; }).map(function (m) {
        return { id: m.playerId, sortName: nameOf(m.playerId), name: UI.ptId(m.playerId) + (m.kind === 'MEMBER' ? ' · ' + ((E.divisionById(s, m.divisionId) || {}).name || '') : m.kind === 'REPLACEMENT' ? ' · sub' : ' · waiting list') };
      }).sort(function (a, b) { return a.sortName < b.sortName ? -1 : 1; });
      divOrg = '<div class="card flat stack-s div-org"><label class="field"><span>Div Organizer for this day (enters the scores)</span><select class="input" data-change="lg-divorg" data-week="' + esc(w.id) + '" aria-label="Div Organizer">' +
        UI.options([['', 'No Div Organizer']].concat(cands.map(function (c) { return [c.id, c.name]; })), w.divOrganizerId || '') + '</select></label><p class="muted small">Any player of the league. Per division and per league day; you can change him at any time, also after the day is open.</p></div>';
    } else if (w.divOrganizerId) divOrg = '<p class="muted small">Div Organizer: ' + UI.pnId(w.divOrganizerId) + '</p>';
    var summary = '<p class="muted small">' + rd.yes + ' yes · ' + rd.no + ' no' + (rd.replaced ? ' (' + rd.replaced + ' replaced)' : '') + ' · ' + rd.pending + ' not answered · ' + rd.participants.length + ' playing</p>';
    var gen = '';
    if (w.status === 'OPEN') {
      gen = '<div class="row wrap"><button class="btn" data-act="lg-generate" data-week="' + esc(w.id) + '"' + (rd.pending || rd.participants.length < 4 ? ' disabled' : '') + '>Generate Americano Matches</button>' +
        (rd.absent ? '<label class="row small"><input type="checkbox" class="lg-short"> Allow fewer players (' + rd.absent + ' out)</label>' : '') + '</div>';
    } else if (w.status === 'GENERATED') {
      // v26m: Regenerate Matches (organizer only, before the start time)
      var hasRes = E.leagueHasResults(s, w.id), blocked = !!lock || hasRes || rd.pending > 0 || rd.participants.length < 4;
      gen = '<div class="card flat stack-s lg-regen"><div class="row between wrap"><div><b>Regenerate Matches</b><p class="muted small">' +
        (lock ? esc(lock) + ' Matches and confirmations are now read-only.' : hasRes ? 'Some matches already have results, so they cannot be drawn again. You can still change confirmations and replacements until the division ends: the replacement plays the matches not yet played.' : rd.matchesStale ? 'The players changed after the matches were drawn. Regenerate to draw the Americano matches again for the players who are in.' : 'Draw the Americano matches again for the current players. Allowed until the division ends at ' + esc(T(d.endTime)) + ' (Dubai time), as long as no match has a result.') + '</p></div>' +
        '<button class="btn' + (rd.matchesStale && !blocked ? '' : ' ghost') + '" data-act="lg-regen" data-week="' + esc(w.id) + '"' + (blocked ? ' disabled' : '') + '>Regenerate Matches</button></div>' +
        (rd.absent && !lock ? '<label class="row small"><input type="checkbox" class="lg-short"> Allow fewer players (' + rd.absent + ' out without a replacement)</label>' : '') +
        (w.regeneratedAt ? '<p class="muted small">Last regenerated ' + esc(String(w.regeneratedAt).replace('T', ' ').slice(0, 16)) + (w.regeneratedBy ? ' by ' + UI.pnId(w.regeneratedBy) : '') + '.</p>' : '') + '</div>';
    }
    // v26n: after the day (ended or finished) everything is read-only; the organizer can still CORRECT a confirmation / replacement,
    // which hands over every match of the player (played ones too) and recalculates the weekly and overall ranking.
    var corrBox = '';
    if (w.status === 'FINISHED' || (w.status === 'GENERATED' && lock)) {
      corrBox = '<details class="card flat stack-s lg-correct"><summary><b>Correct a confirmation after the day</b></summary>' +
        '<p class="muted small">Organizer correction. The player who drops out takes the last place of the day and the replacement plays all of the player\'s matches, keeping the same slots, partners and opponents and the scores already entered. A replacement from the same league earns no points. The weekly and overall rankings are recalculated. If the next league day was already opened, its promotion and demotion are not changed.</p>' +
        '<div class="lg-list lg-squares">' + entries.map(function (e) { return rowFor(e, true, true); }).join('') + '</div></details>';
    }
    var courts = s.courts.filter(function (c) { return c.isActive; }), cur = E.leagueCourts(s, l, d, w);
    var courtForm = '<details><summary class="small"><b>Change courts for this day</b></summary><form class="row wrap mt" data-form="lg-week-courts"><input type="hidden" name="weekId" value="' + esc(w.id) + '">' +
      courts.map(function (c) { return '<label class="choice"><input type="checkbox" name="court" value="' + esc(c.id) + '"' + (cur.indexOf(c.id) >= 0 ? ' checked' : '') + '><span>' + esc(c.name) + '</span></label>'; }).join('') + '<button class="btn small" type="submit">Save courts</button></form></details>';
    var ms = E.leagueMatchesOfWeek(s, w.id), TG = E.weekTotalGames(s, w), fmt = E.weekFormat(s, w);
    var matches = ms.length ? UI.sectionHead('Matches · ' + fmt.label, UI.pill(d.name + ' · ' + cap(fmt.unit), 'gold')) + '<p class="muted small">Enter one score and the other fills in (' + TG + ' ' + fmt.unit + ' in total: 3 here means ' + (TG - 3 < 0 ? 0 : TG - 3) + ' there). Fill in every match of the round, then press Save Round.</p>' + roundsHtml(w.id, ms, function (m) { return E.isPlayed(m); }, function (m, n, saved) { return orgMatch(s, l, d, w, m, TG, courts, n, false, saved); }, orgRoundWrap(s, w, TG, true)) : '';
    var rk = E.divisionRanking(s, d.id, w.weekNo);
    var note = editable ? '<p class="muted small">Any league player, sub player or player of another league can replace. A player who plays in his own division gets no points for the replacement match. Sub players earn points in the Sub Ranking. A replaced player takes the last place of the day; with two out, the one whose replacement finished lower is last.</p>' : '';
    if (sec === 'matches') {
      var none = ms.length ? '' : '<p class="muted small">' + (w.status === 'OPEN' ? 'No matches yet. Set Yes or No for every player in Player Confirmations, then generate the Americano matches.' : 'No matches yet.') + '</p>';
      return '<section class="card stack-s">' + head + none + gen + courtForm + '</section>' + matches +
        (rk.length ? UI.sectionHead(d.name + ' ranking · Week ' + w.weekNo) + rankingTable(s, rk.concat(E.guestRanking(s, w.id)), null, E.movementMarks(s, d.id, w.weekNo)) + movementSummary(s, l, d, w) + replacementsTable(s, w) : '');
    }
    // v26be: Player Confirmations: this week of every division at a glance, the players still to answer, then the cards
    var overview = weekConfirmOverview(s, l, w.weekNo, d.id);
    var missing = pendingList.length ? '<div class="banner lg-missing"><b>Not answered yet (' + pendingList.length + '):</b> ' + pendingList.map(function (e) { return UI.pnId(e.playerId); }).join(', ') + '</div>' : (entries.length ? '<div class="banner ok">Everybody in ' + esc(d.name) + ' has answered.</div>' : '');
    var filter = pendingList.length || only ? '<div class="row wrap lg-filter"><a class="chip-btn' + (only ? '' : ' on') + '" href="' + hrefFor({ only: '' }) + '">All players (' + entries.length + ')</a><a class="chip-btn' + (only ? ' on' : '') + '" href="' + hrefFor({ only: 'pending' }) + '">Not answered (' + pendingList.length + ')</a></div>' : '';
    return overview + '<section class="card stack-s">' + head + note + missing + filter + '<div class="lg-list lg-squares">' + (rows || '<p class="muted small">Nobody left to answer.</p>') + '</div>' + summary + divOrg + corrBox + '</section>';
  }
  /** v26be: Player Confirmations overview: every division of this league week, with yes / no / not answered, ordered by start time. */
  function weekConfirmOverview(s, l, weekNo, curDiv) {
    var rows = E.divisionsByStartTime(s, l.id).map(function (d) {
      var w = E.weeksOf(s, d.id).filter(function (x) { return x.weekNo === weekNo; })[0];
      if (!w) return '';
      var rd = E.weekReadiness(s, w.id), open = w.status !== 'SCHEDULED';
      return '<tr' + (d.id === curDiv ? ' class="me"' : '') + '><td><a href="' + hrefFor({ div: d.id, sec: 'confirm', only: '' }) + '"><b>' + esc(d.name) + '</b></a><br><small class="muted">' + esc(T(d.startTime)) + '</small></td>' +
        (open ? '<td>' + rd.yes + '</td><td>' + rd.no + (rd.replaced ? ' <small class="muted">(' + rd.replaced + ' repl.)</small>' : '') + '</td><td class="' + (rd.pending ? 'lg-miss' : '') + '">' + (rd.pending ? '<a href="' + hrefFor({ div: d.id, sec: 'confirm', only: 'pending' }) + '">' + rd.pending + '</a>' : '0') + '</td>' : '<td colspan="3" class="muted">not opened</td>') + '</tr>';
    }).join('');
    return '<div class="card flat table-wrap"><table class="lg-table lg-conf-sum"><caption class="muted small">Week ' + weekNo + ' confirmations, all divisions</caption><thead><tr><th>Division</th><th>Yes</th><th>No</th><th>Not answered</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  /** Division summary for a finished league day: who is promoted, who is demoted, and when it is applied. */
  function movementSummary(s, l, d, w) {
    if (w.status !== 'FINISHED') return '';
    var applied = (Number(l.movedWeek) || 0) > w.weekNo, plan = E.leagueMovementPlan(s, l, w.weekNo, { applied: applied });
    var divs = E.divisionsOfLeague(s, l.id), j = divs.map(function (x) { return x.id; }).indexOf(d.id), x = plan.divisions[j];
    if (!x || (!x.up.length && !x.down.length && !x.out.length && !(x.guests.length && x.slots))) return '';
    var names = function (ids) { return ids.map(function (id) { return UI.pnId(id); }).join(', '); };
    var lines = [];
    if (x.up.length) lines.push('<li><span class="mv up">\u2191</span> <b>Promoted to ' + esc(divs[j - 1].name) + '</b> (' + x.up.length + '): ' + names(x.up) + '</li>');
    if (x.down.length) lines.push('<li><span class="mv down">\u2193</span> <b>Demoted to ' + esc(divs[j + 1].name) + '</b> (' + x.down.length + '): ' + names(x.down) + '</li>');
    if (x.out.length) lines.push('<li><span class="mv down">\u2193</span> <b>Demoted to the waiting list</b> (' + x.out.length + '): ' + names(x.out) + '</li>');
    if (x.guests.length && x.slots) lines.push('<li>Relegation places: ' + x.slots + ' · taken by guests: ' + Math.min(x.guests.length, x.slots) + ' · <b>permanent relegations: ' + (x.down.length + x.out.length) + '</b></li>');
    var when = applied ? 'Applied when league day ' + (w.weekNo + 1) + ' was opened.' : plan.ready ? 'Applied when you open league day ' + (w.weekNo + 1) + ' and confirm the review.' : 'Applied when you open league day ' + (w.weekNo + 1) + ', once every division has finished' + (plan.missing.length ? ' (waiting for ' + esc(plan.missing.join(', ')) + ')' : '') + '.';
    return '<div class="card stack-s mv-summary"><h3>Promotion and demotion</h3><ul class="mv-list">' + lines.join('') + '</ul><p class="muted small">' + when + '</p></div>';
  }
  /** One match inside a league round: court, then Team 1 -> score -> line -> score -> Team 2. No button of its own: the round has one Save. */
  function orgMatch(s, l, d, w, m, TG, courts, n, dv, locked) {
    var nm = function (ids) { return ids.map(UI.ptId).join(' & '); };      // v26bd: with the organizer diamond
    var head = '<div class="row between wrap"><span class="muted small"><b>Match ' + n + '</b> \u00b7 ' + esc(T(m.time)) + '</span>' +
      (dv || locked ? '<span class="muted small">' + esc(E.courtName(s, m.courtId)) + '</span>' : '<select class="input slim" name="c_' + esc(m.id) + '" data-orig="' + esc(m.courtId) + '" aria-label="Court">' + UI.options(courts.map(function (c) { return [c.id, c.name]; }), m.courtId) + '</select>') + '</div>';
    if (locked) {
      return '<div class="card lg-match locked" data-total="' + TG + '">' + head + '<div class="dm-score"><span>' + esc(nm(m.homePlayerIds)) + '</span><b>' + esc(m.homeScore + ' \u2013 ' + m.awayScore) + '</b><span>' + esc(nm(m.awayPlayerIds)) + '</span></div></div>';
    }
    var inp = function (side, v) { return '<input class="input score" type="number" min="0" max="' + TG + '" step="1" inputmode="numeric" name="' + (side === 'home' ? 'h_' : 'a_') + esc(m.id) + '" data-input="lg-score" data-side="' + side + '" value="' + (v == null ? '' : v) + '" aria-label="' + esc(nm(side === 'home' ? m.homePlayerIds : m.awayPlayerIds)) + ' ' + E.weekFormat(s, w).unit + '">'; };
    return '<div class="card lg-match" data-total="' + TG + '">' + head + UI.scoreStack(nm(m.homePlayerIds), inp('home', m.homeScore), inp('away', m.awayScore), nm(m.awayPlayerIds)) + '</div>';
  }
  /** The round wrapper: one form, one Save button (enabled when every match has a valid score). A saved round is locked; the organizer can unlock it. */
  function orgRoundWrap(s, w, TG, canUnlock) {
    return function (r, body, saved, key) {
      if (saved) {
        return body + (canUnlock ? '<div class="round-save"><button class="btn small ghost" data-act="lg-unlock-round" data-week="' + esc(w.id) + '" data-round="' + roundNoOf(r) + '">Unlock Round ' + r.no + ' to correct a score</button></div>' : '<p class="muted small">Round ' + r.no + ' is saved and locked.</p>');
      }
      var ready = r.items.every(function (x) { return x.m.homeScore != null && x.m.awayScore != null && x.m.homeScore + x.m.awayScore === TG; });
      return '<form data-form="lg-round" data-week="' + esc(w.id) + '" data-round="' + roundNoOf(r) + '" data-key="' + esc(key) + '" data-no="' + r.no + '" data-total="' + TG + '" autocomplete="off">' + body +
        '<div class="round-save"><button class="btn gold" type="submit" data-role="lg-save"' + (ready ? '' : ' disabled') + '>Save Round ' + r.no + '</button><span class="muted small" data-role="lg-count">' + (ready ? r.items.length + ' of ' + r.items.length + ' scores entered \u00b7 ready to save' : '0 of ' + r.items.length + ' scores entered') + '</span></div></form>';
    };
  }
  /** The engine's round number of a UI round (the matches share one time slot): taken from its first match. */
  function roundNoOf(r) { return r.items[0].m.round || r.no; }
  UI.inputs['lg-score'] = function (el) {                // race to N: typing one side fills the other with N - value
    var box = el.closest('.lg-match'), TG = Number(box.dataset.total), other = box.querySelector('[data-side="' + (el.dataset.side === 'home' ? 'away' : 'home') + '"]');
    var v = el.value === '' ? null : Number(el.value);
    other.value = v === null || isNaN(v) || v < 0 || v > TG ? '' : String(TG - v);
    var form = el.closest('form[data-form="lg-round"]');
    if (form) lgRoundCheck(form);
  };
  /** Save Round is enabled only when every match of the round has both scores and they add up to the day's total. */
  function lgRoundCheck(form) {
    var TG = Number(form.dataset.total), boxes = form.querySelectorAll('.lg-match'), ok = true, n = 0;
    Array.prototype.forEach.call(boxes, function (b) {
      var h = b.querySelector('[data-side="home"]').value, a = b.querySelector('[data-side="away"]').value;
      var valid = h !== '' && a !== '' && Number.isInteger(Number(h)) && Number.isInteger(Number(a)) && Number(h) >= 0 && Number(a) >= 0 && Number(h) + Number(a) === TG;
      if (h !== '' && a !== '') n++;
      if (!valid) ok = false;
    });
    var btn = form.querySelector('[data-role="lg-save"]'), cnt = form.querySelector('[data-role="lg-count"]');
    if (btn) btn.disabled = !ok || !boxes.length;
    if (cnt) cnt.textContent = n + ' of ' + boxes.length + ' scores entered' + (ok ? ' \u00b7 ready to save' : '');
  }
  F['lg-round'] = function (form, d) {
    var scores = [], courts = [];
    Array.prototype.forEach.call(form.querySelectorAll('.lg-match'), function (b) {
      var h = b.querySelector('[data-side="home"]'), a = b.querySelector('[data-side="away"]'), id = h.name.slice(2), c = b.querySelector('select[name^="c_"]');
      scores.push({ matchId: id, home: h.value, away: a.value });
      if (c && c.value !== c.dataset.orig) courts.push({ matchId: id, courtId: c.value });
    });
    var chain = courts.reduce(function (p, c) { return p.then(function (r) { return r && r.ok === false ? r : S.act('assignLeagueCourt', c); }); }, Promise.resolve(null));
    return chain.then(function (cr) { return cr && cr.ok === false ? cr : S.act('saveLeagueRound', { weekId: form.dataset.week, round: Number(form.dataset.round), scores: scores }); }).then(function (r) {
      if (r.ok && r.result && r.result.nextRound) roundSel[form.dataset.key] = Number(form.dataset.no) + 1;
      done(r, 'Round ' + form.dataset.no + ' saved. Ranking updated.');
    });
  };
  A['lg-unlock-round'] = function (el) {
    if (!window.confirm('Unlock this round to correct a score? The ranking is recalculated without it until you save the round again.')) return;
    el.disabled = true;
    S.act('unlockLeagueRound', { weekId: el.dataset.week, round: Number(el.dataset.round) }).then(function (r) { el.disabled = false; done(r, 'Round unlocked. Correct the score and save the round again.'); });
  };
  C['lg-divorg'] = function (el) { S.act('setDivOrganizer', { weekId: el.dataset.week, playerId: el.value }).then(function (r) { done(r, el.value ? 'Div Organizer saved.' : 'Div Organizer removed.'); }); };
  C['lg-court'] = function (el) { S.act('assignLeagueCourt', { matchId: el.dataset.id, courtId: el.value }).then(function (r) { done(r, 'Court updated.'); }); };
  var busy = false;      // a double tap must not send the same request twice
  A['lg-rebuild-day'] = function (el) {
    if (busy) return;
    var rl = E.leagueById(S.state, el.dataset.league), rw = Number(el.dataset.week);
    if (rl && (Number(rl.movementWeek) || 0) !== rw && reviewModal(rl.id, rw, true)) return;
    if (!window.confirm('Rebuild the lists of this league day? Yes / No answers and replacements of this day are cleared.')) return;
    busy = true; el.disabled = true;
    S.act('rebuildLeagueDay', { leagueId: el.dataset.league, weekNo: Number(el.dataset.week) }).then(function (r) {
      busy = false; openedToast(r, 'Day rebuilt.'); if (!r.ok) el.disabled = false;
    }, function () { busy = false; el.disabled = false; });
  };
  A['lg-open-week'] = function (el) {
    if (busy) return;
    var skip = el.dataset.skip === '1';
    if (skip && !window.confirm('Open this league day without promotion and demotion? Nobody changes division.')) return;
    var ol = E.leagueById(S.state, el.dataset.league), on = Number(el.dataset.week);
    if (!skip && ol && on > 1 && (Number(ol.movedWeek) || 0) < on && reviewModal(ol.id, on, false)) return;
    busy = true; el.disabled = true;
    S.act('openLeagueWeek', { leagueId: el.dataset.league, weekNo: Number(el.dataset.week), skipMovement: skip }).then(function (r) {
      busy = false; if (!r.ok) el.disabled = false;
      openedToast(r, 'League day opened.');
    });
  };
  // v26n: data-correct="1" = an organizer correction after the day (all matches handed over, rankings recalculated)
  function attendanceDone(r, el, msg) {
    if (!r.ok) return done(r);
    var res = r.result || {};
    done(r, el.dataset.correct ? (msg || 'Saved') + '. Weekly and overall ranking recalculated.' + (res.movementApplied ? ' The next day was already opened: its promotion and demotion were not changed.' : '') : msg);
  }
  A['lg-confirm'] = function (el) {
    if (el.dataset.correct && !window.confirm('Correct this confirmation after the day? The rankings are recalculated.')) return;
    S.act(el.dataset.correct ? 'correctLeagueAttendance' : 'setLeagueAttendance', { entryId: el.dataset.entry, confirmed: el.dataset.value }).then(function (r) { attendanceDone(r, el, 'Confirmation saved'); });
  };
  A['lg-replace'] = function (el) {
    if (el.dataset.correct && !window.confirm('Correct the replacement after the day? The replacement takes all of the player\'s matches and the rankings are recalculated.')) return;
    S.act(el.dataset.correct ? 'correctLeagueAttendance' : 'setLeagueAttendance', { entryId: el.dataset.entry, replacementId: el.dataset.value }).then(function (r) { attendanceDone(r, el, el.dataset.value ? 'Replacement set' : 'Replacement cleared'); });
  };
  A['lg-generate'] = function (el) {
    var short = !!el.closest('section').querySelector('.lg-short:checked'), w = E.weekById(S.state, el.dataset.week);
    if (E.leagueMatchesOfWeek(S.state, w.id).length && !window.confirm('Generate the matches again? The current matches of this division day are replaced.')) return;
    el.disabled = true;
    S.act('generateLeagueMatches', { weekId: el.dataset.week, allowShort: short }).then(function (r) { el.disabled = false; done(r, r.ok ? r.result.count + ' Americano matches created.' : ''); });
  };
  // ---- v26m: Regenerate Matches with a warning dialog (same look as the player card dialog)
  var lgHost = null;
  function lgModalClose() { if (lgHost) lgHost.innerHTML = ''; document.body.classList.remove('modal-open'); }
  function lgModal(inner, label) {
    if (!lgHost || !document.body.contains(lgHost)) { lgHost = document.createElement('div'); lgHost.id = 'lg-modal-host'; document.body.appendChild(lgHost); }
    lgHost.innerHTML = '<div class="modal-back" data-lg-back="1"><div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(label) + '"><button class="modal-x" data-act="lg-modal-close" aria-label="Close">&times;</button>' + inner + '</div></div>';
    document.body.classList.add('modal-open');
    var f = lgHost.querySelector('[data-autofocus]') || lgHost.querySelector('.modal-x'); if (f) f.focus();
  }
  A['lg-modal-close'] = lgModalClose;
  document.addEventListener('click', function (ev) { if (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-lg-back')) lgModalClose(); });
  A['lg-regen'] = function (el) {
    var s = S.state, w = E.weekById(s, el.dataset.week); if (!w) return;
    var d = E.divisionById(s, w.divisionId), lock = E.leagueWeekLock(s, w), rd = E.weekReadiness(s, w.id);
    var short = !!el.closest('section, .lg-regen').querySelector('.lg-short:checked');
    var head = '<h2>Regenerate matches · ' + esc(d.name) + '</h2>';
    if (lock) { lgModal(head + '<div class="banner bad" role="alert"><b>' + esc(E.REGEN_ONLY_BEFORE_END) + '</b><br>' + esc(lock) + '</div><div class="row wrap mt"><button class="btn" data-act="lg-modal-close" data-autofocus>OK</button></div>', 'Regeneration not allowed'); return; }
    lgModal(head + '<div class="banner bad" role="alert"><b>' + esc(E.REGEN_ONLY_BEFORE_END) + '</b><br>You can regenerate until ' + esc(T(d.endTime)) + ' on ' + esc(E.longDay(w.date)) + '.</div>' +
      '<ul class="muted small mt"><li>The current matches of this division day are deleted and the Americano matches are drawn again for the ' + rd.participants.length + ' players who are in.</li>' +
      '<li>Courts stay the same; the times fill the same window. Partners and opponents will change.</li><li>The weekly and overall ranking and the live score placeholders are refreshed.</li></ul>' +
      '<div class="row wrap mt"><button class="btn" data-act="lg-regen-yes" data-week="' + esc(w.id) + '" data-short="' + (short ? '1' : '') + '" data-autofocus>Regenerate matches</button><button class="btn ghost" data-act="lg-modal-close">Cancel</button></div><p class="muted small" id="lg-regen-err" role="alert"></p>', 'Regenerate matches');
  };
  A['lg-regen-yes'] = function (el) {
    if (busy) return; busy = true; el.disabled = true;
    S.act('regenerateLeagueMatches', { weekId: el.dataset.week, allowShort: el.dataset.short === '1' }).then(function (r) {
      busy = false;
      if (!r.ok) { el.disabled = false; var box = document.getElementById('lg-regen-err'); if (box) box.textContent = r.error; else UI.toast(r.error, true); return; }
      lgModalClose(); done(r, 'Matches regenerated: ' + r.result.count + ' Americano matches for ' + r.result.players + ' players. Rankings updated.');
    }, function () { busy = false; el.disabled = false; });
  };
  F['lg-week-courts'] = function (form, d) {
    var ids = Array.prototype.map.call(form.querySelectorAll('input[name=court]:checked'), function (x) { return x.value; });
    return S.act('setLeagueWeekCourts', { weekId: d.weekId, courtIds: ids }).then(function (r) { done(r, 'Courts updated.'); });
  };

  // ---- 26dh: Overview: one card per division, always worked out from the current lists
  function overviewTab(s, l) {
    var ov = E.leagueOverview(s, l.id), names = {}; ov.divisions.forEach(function (d) { names[d.divisionId] = d.name; });
    var review = ov.reviewWeek ? '<div class="card row wrap between"><div><b>Week ' + ov.weekNo + ' is complete</b><p class="muted small">Review who is promoted, who is relegated and which places are free before week ' + ov.reviewWeek + ' opens. Nothing changes until you confirm.</p></div><button class="btn" data-act="lg-review" data-league="' + esc(l.id) + '" data-week="' + ov.reviewWeek + '">Review promotion and relegation</button></div>' : '';
    return '<div class="stack">' + review + '<p class="muted small">' + (ov.opened ? 'League day ' + ov.weekNo : 'Before the first league day') + ' · ' + ov.waiting + ' on the waiting list</p><div class="grid lg-ov">' + ov.divisions.map(function (d) {
      return '<section class="card stack-s"><div class="row between wrap"><h3>' + esc(d.name) + '</h3><span class="pill gold">' + esc(d.format.label) + '</span></div><div class="row wrap">' + d.flags.map(function (f) { return UI.pill(f.label, f.cls); }).join('') + '</div><div>' +
        UI.kv('Scoring system', d.format.system === 'POINTS' ? 'Points' : 'Games') + UI.kv('Target per match', d.format.target + ' ' + d.format.unit) + UI.kv('Permanent players', d.permanent) + UI.kv('Guest players', d.guests + (d.planned ? ' <span class="muted small">(+' + d.planned + ' planned for week ' + d.plannedWeek + ')</span>' : '')) +
        UI.kv('Total players', d.total + ' of ' + d.size) + UI.kv('Available positions', d.available) + UI.kv('Waiting list', d.waiting) + UI.kv('Promoted / relegated per week', d.promote + ' / ' + d.demote) +
        UI.kv('Permanent relegations this week', '<b>' + d.relegations + '</b>' + (d.guests && d.demote ? ' <span class="muted small">(' + d.demote + ' places, guests take ' + Math.min(d.demote, d.demote - d.relegations) + ')</span>' : '')) + '</div>' +
        '<div class="row wrap"><a class="btn ghost small" href="#/league/' + esc(l.id) + '?tab=divisions&div=' + esc(d.divisionId) + '">' + (d.available ? 'Fill places' : 'Players') + '</a><a class="btn ghost small" href="#/league/' + esc(l.id) + '?tab=weekly&div=' + esc(d.divisionId) + '">Matches</a></div></section>';
    }).join('') + '</div></div>';
  }
  // ---- 26dh: Admin log (organizers only; players never receive it)
  function logTab(s, l) {
    var rows = E.leagueAuditOf(s, l.id, 100);
    if (!rows.length) return UI.banner('Division changes, guests, transfers, promotions and relegations are recorded here from now on.');
    return '<div class="stack"><p class="muted small">The latest ' + rows.length + ' administrative actions of this league, newest first. The history cannot be changed. Times are Dubai time.</p><div class="stack-s">' + rows.map(function (a) {
      var d = E.divisionById(s, a.divisionId), p = a.playerId && E.playerById(s, a.playerId), who = a.byId && E.playerById(s, a.byId);
      return '<div class="card flat lg-log"><div class="row between wrap"><b>' + esc(E.LEAGUE_AUDIT_LABEL[a.action] || a.action) + '</b><span class="muted small">' + esc(String(a.at).replace('T', ' ').slice(0, 16)) + '</span></div><p class="small">' +
        [p ? UI.pnId(a.playerId) : a.playerId ? 'Former player' : '', d ? esc(d.name) : '', esc(a.detail)].filter(Boolean).join(' · ') + '</p><p class="muted small">By ' + (who ? UI.pnId(a.byId) : 'the system') + '</p></div>';
    }).join('') + '</div></div>';
  }
  // ---- 26dh: the review before a league day opens. Nothing is applied until the organizer confirms; the key ties the confirmation to exactly this list.
  function reviewHtml(s, pv, rebuild) {
    var list = function (title, rows, txt, none) { return '<h3>' + title + ' (' + rows.length + ')</h3>' + (rows.length ? '<ul class="mv-list">' + rows.map(function (r) { return '<li>' + UI.pnId(r.id) + ' <span class="muted small">' + esc(txt(r)) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted small">' + none + '</p>'); };
    if (!pv.ready) return UI.banner('Week ' + pv.fromWeek + ' is not finished' + (pv.missing.length ? ' in ' + pv.missing.join(', ') : '') + '. The promotion and relegation can only be applied once every division has finished.', 'bad');
    return list('\u2191 Promoted', pv.promoted, function (r) { return r.from + ' to ' + r.to; }, 'Nobody is promoted.') +
      list('\u2193 Relegated', pv.relegated.concat(pv.toWaiting), function (r) { return r.from + ' to ' + (r.to || 'the waiting list'); }, 'Nobody is relegated.') +
      list('Guests leaving', pv.guests, function (r) { return r.from + ', back to ' + (r.home || 'the home division') + ' only'; }, 'No guests this week.') +
      '<h3>Divisions afterwards</h3><div class="table-wrap"><table class="lg-table"><thead><tr><th>Division</th><th>Relegation places</th><th>Guests</th><th>Permanent relegations</th><th>Players</th><th>Free places</th></tr></thead><tbody>' + pv.divisions.map(function (d) {
        return '<tr><td><b>' + esc(d.name) + '</b></td><td>' + d.slots + '</td><td>' + d.guests + '</td><td>' + d.relegated + '</td><td>' + d.players + '</td><td' + (d.free ? ' class="lg-miss"' : '') + '>' + d.free + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<h3>Waiting list (' + pv.waiting.length + ')</h3><p class="muted small">' + (pv.waiting.length ? pv.waiting.map(function (w) { return esc(w.name); }).join(', ') : 'Nobody is waiting.') + '</p>' +
      (pv.vacancies.length ? '<p class="muted small">Free places are not filled automatically. Afterwards you choose for each one: a player from the waiting list, a guest, or leave it free.</p>' : '');
  }
  function reviewModal(lid, weekNo, rebuild) {
    var s = S.state, pv = E.leagueCyclePreview(s, lid, weekNo); if (!pv) return false;
    lgModal('<h2>Review before week ' + weekNo + '</h2><p class="muted small">From the ranking of week ' + pv.fromWeek + '. Nothing changes until you confirm.' + (rebuild ? ' All Yes / No answers, replacements and lists of week ' + weekNo + ' are created again.' : '') + '</p><div class="stack-s lg-review">' + reviewHtml(s, pv, rebuild) + '</div>' +
      '<div class="row wrap mt">' + (pv.ready ? '<button class="btn" data-act="lg-review-yes" data-league="' + esc(lid) + '" data-week="' + weekNo + '" data-key="' + esc(pv.key) + '" data-rebuild="' + (rebuild ? '1' : '') + '">Confirm and ' + (rebuild ? 'rebuild' : 'open') + ' week ' + weekNo + '</button>' : '') + '<button class="btn ghost" data-act="lg-modal-close" data-autofocus>' + (pv.ready ? 'Not now' : 'OK') + '</button></div><p class="small lg-miss" id="lg-review-err" role="alert"></p>', 'Review promotion and relegation');
    return true;
  }
  A['lg-review'] = function (el) { reviewModal(el.dataset.league, Number(el.dataset.week), false); };
  A['lg-review-yes'] = function (el) {
    if (busy) return; busy = true; el.disabled = true;
    S.act(el.dataset.rebuild ? 'rebuildLeagueDay' : 'openLeagueWeek', { leagueId: el.dataset.league, weekNo: Number(el.dataset.week), planKey: el.dataset.key }).then(function (r) {
      busy = false; if (!r.ok) { el.disabled = false; var b = document.getElementById('lg-review-err'); if (b) b.textContent = r.error; UI.toast(r.error, true); return; }
      lgModalClose(); openedToast(r, el.dataset.rebuild ? 'Day rebuilt.' : 'League day opened.');
    }, function () { busy = false; el.disabled = false; });
  };
  function openedToast(r, msg) {
    var res = r.ok && r.result || {}, mv = res.movement, gone = (res.guestsRemoved || []).length;
    done(r, msg + (mv ? ' ' + mv.up + ' promoted, ' + mv.down + ' demoted, ' + mv.out + ' to the waiting list.' : '') + (gone ? ' ' + gone + ' planned guest' + (gone === 1 ? ' was' : 's were') + ' removed (see the Admin log).' : ''));
  }

  // ---- divisions tab (one tab per division, plus the Sub Players tab)
  function divisionsTab(s, l) {
    var divs = E.divisionsByStartTime(s, l.id), inLeague = {};      // v26bd: earliest start time first
    s.leagueMembers.forEach(function (m) { if (m.leagueId === l.id) inLeague[m.playerId] = true; });
    var free = s.players.filter(function (p) { return !inLeague[p.id] && E.eligibleForLeague(l, p); }).sort(function (a, b) { return E.fullName(a) < E.fullName(b) ? -1 : 1; });
    var freeItems = free.map(function (p) { return { id: p.id, name: UI.pt(p) + (p.gender ? ' · ' + E.GENDER_LABEL[p.gender] : '') + (p.role === 'organizer' || p.role === 'admin' ? ' · Organizer' : '') }; });
    var subItems = E.replacementPool(s, l.id).map(function (m) { return { id: m.playerId, name: UI.ptId(m.playerId), reason: 'sub player, leaves the sub list' }; });
    var cur = q().div === 'subs' || q().div === 'waiting' ? q().div : (divs.filter(function (d) { return d.id === q().div; })[0] || divs[0] || {}).id;
    var pool = E.replacementPool(s, l.id);
    var waiting = E.waitingOf(s, l.id);
    var tabs = lgTabs(divs.map(function (d) { return { value: d.id, label: d.name, sub: E.divisionHeadcount(s, d.id).total + '/' + d.size }; }).concat([{ value: 'subs', label: 'Sub Players', sub: String(pool.length) }, { value: 'waiting', label: 'Waiting List', sub: String(waiting.length) }]), cur, 'div', 'Divisions');
    var waitItems = waiting.map(function (m) { return { id: m.playerId, name: UI.ptId(m.playerId), reason: 'waiting list place ' + E.waitingPosition(s, l.id, m.playerId) }; });
    var html;
    function otherItems(d0) {
      return s.leagueMembers.filter(function (m) { return m.leagueId === l.id && m.kind === 'MEMBER' && m.divisionId !== d0.id; }).map(function (m) {
        var dv = E.divisionById(s, m.divisionId); return { id: m.playerId, name: UI.ptId(m.playerId), reason: 'now in ' + (dv ? dv.name : 'another division') + ', moves here' };
      });
    }
    if (cur === 'waiting') {
      html = waitingTab(s, l, divs, waiting);
    } else if (cur === 'subs') {
      var sg = E.leagueRankingGrid(s, { leagueId: l.id, scope: 'SUB' }), pts = {};
      sg.rows.forEach(function (r) { pts[r.playerId] = r.total; });
      html = '<section class="card stack-s"><h3>Sub players</h3><p class="muted small">Sub players can replace any league player on any league day, and are in every Replacement list automatically. They belong to no division and never appear in the main ranking; the points they earn when they play go to the Sub Ranking. Add more at any time. A sub who is assigned to a division becomes a normal league player and leaves this list for good.</p>' +
        (pool.length ? '<div class="lg-list">' + pool.map(function (m) { return '<article class="lg-pcard"><header class="lg-pcard-h"><b>' + UI.profileLink(E.playerById(s, m.playerId)) + '</b></header><div class="lg-pcard-body"><div class="lg-field"><span class="lg-lbl">Sub points</span><b class="lg-val">' + (pts[m.playerId] || 0) + '</b></div><div class="lg-field"><span class="lg-lbl">Action</span><div class="lg-actions"><button class="btn ghost" data-act="lg-remove-repl" data-wait="1" data-member="' + esc(m.id) + '">To waiting list</button><button class="btn danger" data-act="lg-remove-repl" data-member="' + esc(m.id) + '">Remove</button></div></div></div></article>'; }).join('') + '</div>' : '<p class="muted small">No sub players yet.</p>') +
        combo('+ Add sub player', [{ title: 'Registered players', items: freeItems }], 'lg-add-repl', 'data-league="' + esc(l.id) + '"', 'primary') + '</section>';
    } else {
      var d = E.divisionById(s, cur), ms = E.membersOfDivision(s, d.id), full = ms.length >= d.size, hc = E.divisionHeadcount(s, d.id);
      html = '<section class="card stack-s"><div class="row between wrap"><h3>' + esc(d.name) + ' · ' + esc(T(d.startTime) + ' – ' + T(d.endTime)) + '</h3>' + UI.pill(hc.total + ' / ' + d.size, hc.total >= d.size ? 'ok' : '') + '</div>' +
        (hc.guests ? '<p class="muted small">' + hc.permanent + ' permanent + ' + hc.guests + (hc.guests === 1 ? ' guest' : ' guests') + ' (week ' + hc.weekNo + ')</p>' : '') +
        (ms.length ? '<div class="lg-list">' + ms.map(function (m) {
          return '<article class="lg-pcard"><header class="lg-pcard-h"><b>' + UI.profileLink(E.playerById(s, m.playerId)) + '</b></header><div class="lg-pcard-body"><div class="lg-field"><span class="lg-lbl">Move to division</span><select class="input lg-select" data-change="lg-move" data-member="' + esc(m.id) + '" aria-label="Move ' + esc(nameOf(m.playerId)) + '">' +
            UI.options(divs.map(function (x) { return [x.id, x.name]; }), d.id) + '</select></div><div class="lg-field"><span class="lg-lbl">Action</span><div class="lg-actions"><button class="btn ghost" data-act="lg-remove-member" data-wait="1" data-member="' + esc(m.id) + '">To waiting list</button><button class="btn danger" data-act="lg-remove-member" data-member="' + esc(m.id) + '">Remove</button><button class="btn danger" data-act="lg-delete-player" data-league="' + esc(l.id) + '" data-player="' + esc(m.playerId) + '" title="Delete the player and all of his data in this league">Delete all data</button></div></div></div></article>';
        }).join('') + '</div>' : '<p class="muted small">No players yet.</p>') + '</section>' + guestSection(s, l, d) + '<section class="card stack-s"><h3>Add permanent player</h3>' + (full ? '<p class="muted small">Every place has a permanent player.</p>' : '') +
        (full ? '' : '<div class="banner lg-vacant">' + (d.size - ms.length) + (d.size - ms.length === 1 ? ' permanent place is' : ' permanent places are') + ' vacant in ' + esc(d.name) + '. Choose any player: from the waiting list, from another division, a sub player or any registered player. A permanent player leaves the old division for good. You can also take a guest for one league day (above), or leave the place free.</div>') +
        (full ? '' : combo('+ Add permanent player to ' + esc(d.name), [{ title: 'Players in other divisions (moved here)', items: otherItems(d) }, { title: 'Waiting list (next in line first)', items: waitItems }, { title: 'Registered players', items: freeItems }, { title: 'Sub players (become main players)', items: subItems }], 'lg-add-member', 'data-league="' + esc(l.id) + '" data-division="' + esc(d.id) + '"', 'primary')) + '</section>';
    }
    return '<div class="stack">' + tabs + html + '</div>';
  }
  /** 26dh: the guests of the next league day without matches, and the picker with home division and availability. */
  function guestSection(s, l, d) {
    var w = E.guestWeek(s, d.id), last = E.weeksOf(s, d.id).filter(function (x) { return x.status === 'GENERATED'; }).pop(), perm = E.membersOfDivision(s, d.id).length;
    function cards(wk, editable) {
      return E.guestsOfWeek(s, wk.id).map(function (g) {
        return '<article class="lg-pcard"><header class="lg-pcard-h"><b>' + UI.profileLink(E.playerById(s, g.playerId)) + ' <span class="pill lg-guest">GUEST</span></b></header><div class="lg-pcard-body"><div class="lg-field"><span class="lg-lbl">Home Division: <b>' + esc(guestHome(g)) + '</b></span><span class="lg-lbl">Guest In: <b>' + esc(d.name) + '</b>, week ' + wk.weekNo + ' only</span></div>' +
          (editable ? '<div class="lg-field"><span class="lg-lbl">Action</span><div class="lg-actions"><button class="btn ghost" data-act="lg-guest-perm" data-division="' + esc(d.id) + '" data-player="' + esc(g.playerId) + '" data-home="' + esc(guestHome(g)) + '">Make permanent here</button><button class="btn danger" data-act="lg-guest-remove" data-guest="' + esc(g.id) + '">Remove guest</button></div></div>' : '') + '</div></article>';
      }).join('');
    }
    var now = last ? cards(last, false) : '', head = '<section class="card stack-s"><div class="row between wrap"><h3>Guest players</h3>';
    if (!w || l.status === 'closed') return now ? head + '</div><div class="lg-list">' + now + '</div></section>' : '';
    var n = E.guestsOfWeek(s, w.id).length, free = Math.max(0, d.size - perm - n), opts = E.guestOptions(s, d.id, w.id);
    var item = function (o) { return { id: o.id, name: (UI.ptId(o.id) || o.name) + ' · ' + o.home, disabled: !o.available, reason: (o.available ? 'permanent player there, available' : o.reason) + (o.guestIn.length ? ', guest in ' + o.guestIn.join(', ') : '') }; };
    return head + UI.pill('Week ' + w.weekNo + ' · ' + E.shortDay(w.date), 'gold') + '</div><p class="muted small">A guest keeps the home division and plays here for one league day. Guest matches count for everybody else, but the guest earns no ranking points here, is listed under the permanent players and is never promoted or relegated.</p>' +
      (now ? '<p class="small"><b>Playing in week ' + last.weekNo + '</b></p><div class="lg-list">' + now + '</div>' : '') + (n ? '<div class="lg-list">' + cards(w, true) + '</div>' : '<p class="muted small">No guests for week ' + w.weekNo + '.</p>') +
      (free ? combo('+ Add guest for week ' + w.weekNo + ' (' + free + ' free)', [{ title: 'Players of this league', items: opts.filter(function (o) { return o.sameLeague; }).map(item) }, { title: 'Players of other leagues', items: opts.filter(function (o) { return !o.sameLeague; }).map(item) }], 'lg-guest-add', 'data-division="' + esc(d.id) + '" data-week="' + esc(w.id) + '"', 'primary') : '<p class="muted small">No free place for a guest in week ' + w.weekNo + '.</p>') + '</section>';
  }
  A['lg-guest-add'] = function (el) { S.act('addLeagueGuest', { divisionId: el.dataset.division, weekId: el.dataset.week, playerId: el.dataset.value }).then(function (r) { done(r, r.ok ? 'Guest added for week ' + r.result.weekNo + '. Home division: ' + r.result.homeDivision + '.' : ''); }); };
  A['lg-guest-remove'] = function (el) { if (!window.confirm('Remove this guest from the league day? The player stays in the home division.')) return; S.act('removeLeagueGuest', { guestId: el.dataset.guest }).then(function (r) { done(r, 'Guest removed.'); }); };
  A['lg-guest-perm'] = function (el) {
    var d = E.divisionById(S.state, el.dataset.division);
    if (!window.confirm('Make ' + nameOf(el.dataset.player) + ' a permanent player of ' + d.name + '? The player leaves ' + el.dataset.home + ' if that is a division of this league, and is ranked in ' + d.name + ' from now on.')) return;
    S.act('fillDivisionVacancy', { divisionId: d.id, playerId: el.dataset.player }).then(function (r) { done(r, 'Now a permanent player of ' + d.name + '.'); });
  };
  A['lg-add-member'] = function (el) { S.act('fillDivisionVacancy', { divisionId: el.dataset.division, playerId: el.dataset.value }).then(function (r) { done(r, r.ok && r.result && r.result.moved ? 'Player moved. Their old place in ' + (r.result.fromDivisionName || 'the other division') + ' is now vacant.' : r.ok && r.result && r.result.promotedFromSub ? 'Player added. He is no longer a sub player.' : 'Player added.'); }); };
  A['lg-delete-player'] = function (el) {
    var p = E.playerById(S.state, el.dataset.player);
    if (!window.confirm('Delete ' + (p ? E.fullName(p) : 'this player') + ' from this league and remove ALL of their league data (points, ranking, matches, division place)? Other players keep their points and move up in the ranking. This cannot be undone.')) return;
    S.act('deleteLeaguePlayer', { leagueId: el.dataset.league, playerId: el.dataset.player }).then(function (r) { done(r, 'Player deleted from the league. Their place is vacant.'); });
  };
  A['lg-remove-member'] = function (el) {
    var wait = el.dataset.wait === '1';
    if (!window.confirm(wait ? 'Move this player to the waiting list? Their played matches stay in the history.' : 'Remove this player from the league? They will not be on the waiting list. Their played matches stay in the history.')) return;
    S.act('removeLeagueMember', { memberId: el.dataset.member, toWaiting: wait }).then(function (r) { done(r, wait ? 'Moved to the waiting list.' : 'Player removed.'); });
  };
  C['lg-move'] = function (el) { S.act('moveLeagueMember', { memberId: el.dataset.member, divisionId: el.value }).then(function (r) { done(r, 'Player moved.'); }); };
  A['lg-add-repl'] = function (el) { S.act('addLeagueReplacement', { leagueId: el.dataset.league, playerId: el.dataset.value }).then(function (r) { done(r, 'Replacement added.'); }); };
  A['lg-remove-repl'] = function (el) {
    var wait = el.dataset.wait === '1';
    S.act('removeLeagueReplacement', { memberId: el.dataset.member, toWaiting: wait }).then(function (r) { done(r, wait ? 'Moved to the waiting list.' : 'Sub player removed.'); });
  };
  // ---- waiting list tab
  function waitingTab(s, l, divs, waiting) {
    var bottom = E.divisionsOfLeague(s, l.id).slice(-1)[0];      // the lowest level, whatever the display order
    var fillBtns = divs.map(function (d) {
      var free = (d.size || 8) - E.membersOfDivision(s, d.id).length;
      return free > 0 && waiting.length ? '<button class="btn small" data-act="lg-fill-wait" data-division="' + esc(d.id) + '">Fill ' + esc(d.name) + ' (' + free + ' free)</button>' : '';
    }).join('');
    var rows = waiting.map(function (m, i) {
      var opts = '<option value="">Promote to…</option>' + divs.map(function (d) { var full = E.membersOfDivision(s, d.id).length >= (d.size || 8); return '<option value="' + esc(d.id) + '"' + (full ? ' disabled' : '') + '>' + esc(d.name) + (full ? ' (full)' : '') + '</option>'; }).join('');
      return '<article class="lg-pcard"><header class="lg-pcard-h"><span class="rank-pill">' + (i + 1) + '</span><b>' + UI.profileLink(E.playerById(s, m.playerId)) + '</b><small class="muted">since ' + esc(String(m.joinedOn || '').slice(0, 10)) + '</small></header>' +
        '<div class="lg-pcard-body"><div class="lg-field"><span class="lg-lbl">Promote into a division</span><select class="input lg-select" data-change="lg-wait-promote" data-player="' + esc(m.playerId) + '" data-league="' + esc(l.id) + '" aria-label="Promote ' + esc(nameOf(m.playerId)) + '">' + opts + '</select></div>' +
        '<div class="lg-field"><span class="lg-lbl">Action</span><button class="btn danger" data-act="lg-wait-remove" data-member="' + esc(m.id) + '">Remove from league</button></div></div></article>';
    }).join('');
    return '<section class="card stack-s"><div class="row between wrap"><h3>Waiting list</h3>' + UI.pill(waiting.length + ' waiting')+ '</div><p class="muted small">Players who left a division or the sub list wait here, in the order they joined (the next in line first). The players demoted out of ' + esc(bottom ? bottom.name : 'the bottom division') + ' each week are added at the bottom. A waiting player cannot be in a division or the sub list at the same time, still sees the league in their dashboard, can be picked as a replacement, and what they play counts in their career statistics.</p>' +
      combo('+ Add player to waiting list', [{ title: 'Players enrolled in ' + l.name, items: s.leagueMembers.filter(function (m) { return m.leagueId === l.id && (m.kind === 'MEMBER' || m.kind === 'REPLACEMENT'); }).map(function (m) { var d = m.kind === 'MEMBER' ? E.divisionById(s, m.divisionId) : null; return { id: m.playerId, name: nameOf(m.playerId), reason: d ? d.name + ', leaves the division' : 'sub player, leaves the sub list' }; }) }], 'lg-add-wait', 'data-league="' + esc(l.id) + '"', 'primary') +
      (fillBtns ? '<div class="row wrap">' + fillBtns + '</div>' : '') + (rows ? '<div class="lg-list">' + rows + '</div>' : '<p class="muted small">Nobody is waiting. Players appear here when you remove them from a division or the sub list with “To waiting list”, or when they are demoted out of the bottom division.</p>') + '</section>';
  }
  A['lg-add-wait'] = function (el) { S.act('addLeagueWaiting', { leagueId: el.dataset.league, playerId: el.dataset.value }).then(function (r) { done(r, 'Added to the waiting list.'); }); };
  A['lg-fill-wait'] = function (el) { S.act('fillDivisionFromWaiting', { divisionId: el.dataset.division }).then(function (r) { done(r, r.ok ? (r.result ? r.result.added : '') + ' player(s) moved up from the waiting list.' : ''); }); };
  A['lg-wait-remove'] = function (el) { if (!window.confirm('Remove this player from the league? They leave the waiting list too.')) return; S.act('removeLeagueWaiting', { memberId: el.dataset.member }).then(function (r) { done(r, 'Removed from the waiting list.'); }); };
  C['lg-wait-promote'] = function (el) { if (!el.value) return; S.act('addLeagueMember', { leagueId: el.dataset.league, divisionId: el.value, playerId: el.dataset.player }).then(function (r) { done(r, 'Player moved up from the waiting list.'); }); };

  // ---- rankings tab: division ranking by day, or the Overall / Sub Ranking grid
  function pointsText(l) {
    return E.divisionsOfLeague(S.state, l.id).map(function (d) { var r = E.leaguePointsRange(S.state, l, d); return d.name + ' ' + r.top + ' to ' + r.bottom; }).join(', ');
  }
  A['lg-recalc'] = function (el) {
    if (busy) return; busy = true; el.disabled = true;
    S.act('rebuildLeagueRankings', { leagueId: el.dataset.league }).then(function (r) { busy = false; el.disabled = false; done(r, r.ok ? 'Rankings recalculated for ' + r.result.days + ' league day' + (r.result.days === 1 ? '' : 's') + '.' : ''); }, function () { busy = false; el.disabled = false; });
  };
  function rankingsTab(s, l) {
    var view = q().view === 'overall' || q().view === 'sub' ? q().view : '';
    var switches = viewSwitches(view, true);
    if (view) {
      var g = E.leagueRankingGrid(s, { leagueId: l.id, scope: view === 'sub' ? 'SUB' : 'OVERALL' });
      return '<div class="stack">' + switches + UI.sectionHead(view === 'sub' ? 'Sub Ranking' : 'Overall Ranking · all divisions') + gridTable(g, null, { showDivision: view === 'overall' }) + '</div>';
    }
    var divs = E.divisionsByStartTime(s, l.id), did = q().div || (divs[0] && divs[0].id), d = E.divisionById(s, did) || divs[0];
    if (!d) return UI.banner('No divisions.');
    var ws = E.weeksOf(s, d.id).filter(function (w) { return w.status === 'GENERATED' || w.status === 'FINISHED'; });
    var cur = Number(q().week) || (ws.length ? ws[ws.length - 1].weekNo : 0);
    var tabs = lgTabs(divs.map(function (x) { return { value: x.id, label: x.name }; }), d.id, 'div', 'Divisions', ['week']);
    var grid = gridTable(E.leagueRankingGrid(s, { leagueId: l.id, scope: 'DIVISION', divisionId: d.id }), null);
    var recalc = S.isOrganizer() ? '<div class="card flat row wrap between"><div><b>Recalculate rankings</b><p class="muted small">Recomputes the weekly and overall ranking of every league day with the current points table (' + esc(pointsText(l)) + ') and replacements. Safe to repeat; results are not changed.</p></div><button class="btn ghost" data-act="lg-recalc" data-league="' + esc(l.id) + '">Recalculate rankings</button></div>' : '';
    return '<div class="stack">' + switches + tabs + UI.sectionHead(d.name + ' ranking') + grid + recalc +
      UI.sectionHead('League day detail') + (ws.length ? navSelect('League day', 'week', cur, ws.map(function (w) { return [w.weekNo, 'Week ' + w.weekNo + ' · ' + E.shortDay(w.date)]; })) +
      rankingTable(s, E.divisionRanking(s, d.id, cur).concat(E.guestRanking(s, (ws.filter(function (w) { return w.weekNo === cur; })[0] || {}).id)), null, E.movementMarks(s, d.id, cur)) : UI.banner('No ranking yet. It is stored for every league day once the matches are generated.')) + '</div>';
  }

  // ---- settings tab
  function settingsTab(s, l) {
    var courts = s.courts.filter(function (c) { return c.isActive; });
    var started = s.leagueWeeks.some(function (w) { return w.leagueId === l.id && w.status !== 'SCHEDULED'; });
    function courtBoxes(sel) { return courts.map(function (c) { return '<label class="choice"><input type="checkbox" name="court" value="' + esc(c.id) + '"' + (sel.indexOf(c.id) >= 0 ? ' checked' : '') + '><span>' + esc(c.name) + '</span></label>'; }).join(''); }
    var form = '<form class="card stack" data-form="league-edit"><input type="hidden" name="id" value="' + esc(l.id) + '"><h3>League information</h3><div class="form-grid">' +
      '<label class="field full"><span>League name</span><input class="input" name="name" required value="' + esc(l.name) + '"></label>' +
      UI.imagePicker('imageUrl', l.imageUrl || '', 'League picture', 'JPG or PNG. Shown on the league card, the league page, the Leagues tab and the player dashboard.', 'round') +
      '<label class="field"><span>League start date</span><input class="input" type="date" name="startDate" required value="' + esc(l.startDate) + '"' + (started ? ' readonly' : '') + '></label>' +
      '<label class="field"><span>Duration (weeks)</span><input class="input" type="number" min="1" max="52" name="weeks" required value="' + l.weeks + '"></label>' +
      '<label class="field"><span>Total games (race), for divisions without a scoring system of their own; applies at once to every league day not finished yet</span><input class="input" type="number" min="1" max="99" name="totalGames" required value="' + l.totalGames + '"></label>' +
      '<label class="field"><span>League day</span><select class="input" name="weekday"' + (started ? ' disabled' : '') + '>' + UI.options([1, 2, 3, 4, 5, 6, 0].map(function (n) { return [n, E.weekdayLabel(n)]; }), l.weekday) + '</select></label>' +
      '<label class="field"><span>From</span><input class="input" type="time" name="startTime" required value="' + esc(l.startTime) + '"></label>' +
      '<label class="field"><span>To</span><input class="input" type="time" name="endTime" required value="' + esc(l.endTime) + '"></label>' +
      guestLimitFields(l) + UI.rankingTypePicker(E.rankingTypeOf(l)) +
      '<fieldset class="field full"><legend>Courts</legend><div class="row wrap">' + courtBoxes(l.courtIds) + '</div></fieldset></div><button class="btn" type="submit">Save league</button></form>';
    var divForms = E.divisionsByStartTime(s, l.id).map(function (d) {
      return '<form class="card stack-s" data-form="division-edit"><input type="hidden" name="id" value="' + esc(d.id) + '"><div class="row between wrap"><h3>' + esc(d.name) + '</h3>' + UI.pill(E.divisionFormat(s, d).label, 'gold') + '</div><div class="form-grid"><label class="field"><span>Name</span><input class="input" name="name" maxlength="40" required value="' + esc(d.name) + '"></label><label class="field"><span>Places</span><select class="input" name="size">' + UI.options([8, 7, 6, 5, 4].map(function (x) { return [x, x + ' players']; }), d.size) + '</select></label>' + scoringFields('', d.scoringTarget ? d.scoringSystem : 'LEAGUE', d.scoringTarget) + '</div><div class="row wrap"><label class="field"><span>From</span><input class="input" type="time" name="startTime" value="' + esc(d.startTime) + '"></label>' +
        '<label class="field"><span>To</span><input class="input" type="time" name="endTime" value="' + esc(d.endTime) + '"></label></div><fieldset class="field"><legend>Courts (none = the league\'s courts)</legend><div class="row wrap">' + courtBoxes(d.courtIds) + '</div></fieldset><button class="btn ghost small" type="submit">Save ' + esc(d.name) + '</button>' + (function (why) { return '<button class="btn danger small" type="button" data-act="lg-div-remove" data-id="' + esc(d.id) + '"' + (why ? ' disabled' : '') + '>Remove division</button>' + (why ? '<p class="muted small">' + esc(why) + '</p>' : ''); })(l.status === 'closed' ? 'The league is closed.' : E.divisionRemovalBlock(s, d.id)) + '</form>';
    }).join('');
    var dvs = E.divisionsOfLeague(s, l.id);
    var mvForm = '<form class="card stack" data-form="lg-movement"><input type="hidden" name="leagueId" value="' + esc(l.id) + '"><h3>Weekly promotion and demotion</h3><p class="muted small">Applied when you open the next league day, from the weekly ranking, after you confirmed the review. A guest takes a relegation place: with 2 places and 1 guest, 1 permanent player goes down. The players demoted from a division are the ones promoted from the division below, so the two numbers must match. Players demoted from ' + esc(dvs.length ? dvs[dvs.length - 1].name : 'the last division') + ' go to the bottom of the waiting list.</p><div class="mv-grid">' +
      dvs.map(function (d, i) {
        return '<div class="lg-pcard"><b>' + esc(d.name) + '</b><div class="lg-pcard-body"><label class="field"><span>Promoted ↑ (per week)</span><input class="input" type="number" min="0" max="' + (d.size || 8) + '" inputmode="numeric" name="promote_' + esc(d.id) + '" value="' + (d.promote || 0) + '"' + (i === 0 ? ' readonly' : '') + '></label>' +
          '<label class="field"><span>' + (i === dvs.length - 1 ? 'Demoted ↓ (to the waiting list)' : 'Demoted ↓ (per week)') + '</span><input class="input" type="number" min="0" max="' + (d.size || 8) + '" inputmode="numeric" name="demote_' + esc(d.id) + '" value="' + (d.demote || 0) + '"></label></div></div>';
      }).join('') + '</div><button class="btn" type="submit">Save promotion and demotion</button></form>';
    var addDiv = l.status === 'closed' ? '' : dvs.length >= E.LEAGUE_MAX_DIVISIONS ? '<p class="muted small">The league has the maximum of ' + E.LEAGUE_MAX_DIVISIONS + ' divisions.</p>' :
      '<details class="card"><summary><b>+ Add a division</b></summary><form class="stack-s mt" data-form="division-add"><input type="hidden" name="leagueId" value="' + esc(l.id) + '"><p class="muted small">The new division is the lowest one and starts on the first league day that is not open yet. Check the promotion numbers and the times afterwards. Past results and points do not change; with four or more divisions the points of later league days follow a longer ladder, 8 points per division.</p><div class="form-grid"><label class="field"><span>Name (empty = next number)</span><input class="input" name="name" maxlength="40"></label><label class="field"><span>Places</span><select class="input" name="size">' + UI.options([8, 7, 6, 5, 4].map(function (x) { return [x, x + ' players']; }), 8) + '</select></label>' + scoringFields('', 'LEAGUE', '') + '</div><button class="btn small" type="submit">Add division</button></form></details>';
    return '<div class="stack">' + form + mvForm + UI.sectionHead('Division Configuration', UI.pill(dvs.length + ' of ' + E.LEAGUE_MAX_DIVISIONS)) + '<p class="muted small">A new scoring system applies to league days without results; days with results keep the format they were played with. Lowest level plays first. Courts can also be changed for a single league day in the Matches &amp; Groups tab.</p>' + divForms + addDiv +
      closeCard(l) +
      '<div class="card"><button class="btn danger" data-act="lg-delete" data-id="' + esc(l.id) + '">Delete this league</button><p class="muted small">Removes divisions, players, matches and rankings of this league.</p></div></div>';
  }
  F['league-edit'] = function (form, d) {
    var ids = Array.prototype.map.call(form.querySelectorAll('input[name=court]:checked'), function (x) { return x.value; });
    var args = { id: d.id, maxGuestsPerDivision: d.maxGuestsPerDivision, maxGuestAppearances: d.maxGuestAppearances, rankingType: d.rankingType, name: d.name, weeks: d.weeks, totalGames: d.totalGames, startTime: d.startTime, endTime: d.endTime, courtIds: ids };
    var pic = UI.pickedImage(d, 'imageUrl'); if (pic !== undefined) args.imageUrl = pic;
    if (d.startDate) args.startDate = d.startDate;
    if (d.weekday !== undefined) args.weekday = d.weekday;
    return S.act('updateLeague', args).then(function (r) { done(r, 'League saved.'); });
  };
  F['lg-movement'] = function (form, d) {
    var divs = E.divisionsOfLeague(S.state, d.leagueId).map(function (x) { return { divisionId: x.id, promote: d['promote_' + x.id], demote: d['demote_' + x.id] }; });
    return S.act('setLeagueMovement', { leagueId: d.leagueId, divisions: divs }).then(function (r) { done(r, 'Promotion and demotion saved.'); });
  };
  F['division-edit'] = function (form, d) {
    var ids = Array.prototype.map.call(form.querySelectorAll('input[name=court]:checked'), function (x) { return x.value; });
    var cur = E.divisionById(S.state, d.id), was = cur.scoringTarget ? cur.scoringSystem + cur.scoringTarget : 'LEAGUE', now = d.scoringSystem === 'LEAGUE' ? 'LEAGUE' : d.scoringSystem + d.scoringTarget;
    if (was !== now && !window.confirm('Change the scoring of ' + cur.name + '? League days that already have results keep the old format; every other day uses the new one.')) return;
    return S.act('updateLeagueDivision', { id: d.id, name: d.name, size: d.size, scoringSystem: d.scoringSystem, scoringTarget: d.scoringTarget, startTime: d.startTime, endTime: d.endTime, courtIds: ids }).then(function (r) { done(r, 'Division saved.' + (r.ok && r.result && r.result.keptDays ? ' ' + r.result.keptDays + ' league day(s) with results keep the old format.' : '')); });
  };
  F['division-add'] = function (form, d) {
    return S.act('addLeagueDivision', { leagueId: d.leagueId, name: d.name, size: d.size, scoringSystem: d.scoringSystem, scoringTarget: d.scoringTarget }).then(function (r) { done(r, r.ok ? r.result.division.name + ' added. It plays from week ' + r.result.fromWeek + '.' + (r.result.timesShared ? '' : ' It has the time of the division above: set its own times and courts.') : ''); });
  };
  A['lg-div-remove'] = function (el) {
    var d = E.divisionById(S.state, el.dataset.id); if (!d || !window.confirm('Remove ' + d.name + '? It has no players and no results.')) return;
    S.act('removeLeagueDivision', { id: d.id }).then(function (r) { done(r, 'Division removed.'); });
  };
  /** v26ag: organizer-only "Close League": seals the final ranking and awards the League Champion (crown + gold), silver and bronze. */
  function closeCard(l) {
    if (!S.isOrganizer()) return '';
    var res = E.leagueResult(S.state, l), top = res.rows.slice(0, 3);
    if (l.status === 'closed') {
      return '<div class="card stack-s"><div class="row between wrap"><b>League closed</b>' + UI.pill('Final', 'gold') + '</div><p class="muted small">Gold, silver and bronze are stored in the players\' history. Closed on ' + esc((l.closedAt || '').slice(0, 10) || 'record') + '.</p>' +
        (top.length ? '<ol class="zone">' + top.map(function (r, i) { return '<li>' + ['\ud83e\udd47 ', '\ud83e\udd48 ', '\ud83e\udd49 '][i] + '<b>' + esc(r.name) + '</b></li>'; }).join('') + '</ol>' : '') +
        '</div>';
    }
    return '<div class="card stack-s"><b>Close League</b><p class="muted small">Closing ends the league on its current overall ranking: 1st becomes League Champion (crown + gold medal, the crown moves from the previous champion), 2nd gets silver and 3rd bronze. Medals are kept in the players\' history for ever.</p>' +
      (top.length ? '<ol class="zone">' + top.map(function (r) { return '<li><b>' + esc(r.name) + '</b></li>'; }).join('') + '</ol>' : '<p class="muted small">No results yet.</p>') +
      '<button class="btn gold" data-act="lg-close" data-id="' + esc(l.id) + '"' + (top.length ? '' : ' disabled') + '>Close League</button></div>';
  }
  A['lg-close'] = function (el) {
    var l = E.leagueById(S.state, el.dataset.id);
    if (!l || !window.confirm('Close "' + l.name + '" now? The current overall ranking becomes final: 1st = League Champion (crown + gold), 2nd = silver, 3rd = bronze.')) return;
    el.disabled = true;
    S.act('closeLeague', { leagueId: l.id }).then(function (r) { el.disabled = false; done(r, r.ok ? 'League closed. Champion: ' + r.result.champion + '.' : ''); });
  };
  A['lg-delete'] = function (el) {
    var l = E.leagueById(S.state, el.dataset.id);
    if (!l || !window.confirm('Delete "' + l.name + '" with all divisions, players, matches and rankings? This cannot be undone.')) return;
    var typed = '';
    if (S.state.leagueMatches.some(function (m) { return m.leagueId === l.id && E.isPlayed(m); })) { typed = window.prompt('This league has results. They are deleted from every player\'s history too. Only an admin can do this; type the league name to continue. (To keep the history, use Close League.)'); if (typed === null) return; }
    S.act('deleteLeague', { id: l.id, confirmName: typed }).then(function (r) { if (done(r, 'League deleted.')) UI.go('#/league'); });
  };

  // =============================================================== PLAYER
  UI.leagueHistoryHtml = function (history) {
    if (!history.length) return UI.banner('Your league history appears here after your first league day.');
    return '<div class="stack-s">' + history.map(function (h) {
      var played = h.weeks.filter(function (w) { return w.played; });
      return '<div class="card"><div class="row between wrap"><h3>' + esc(h.leagueName) + ' · ' + esc(h.divisionName) + '</h3>' + (h.asReplacement && !h.member ? UI.pill('Replacement') : h.asReplacement ? UI.pill('Also replacement') : UI.pill(h.status === 'closed' ? 'Finished' : 'Active', 'gold')) + '</div>' +
        UI.kv('League days played', h.weeksPlayed + ' of ' + h.weeks.length) + UI.kv('Best position', h.bestPosition ? '#' + h.bestPosition : '–') + UI.kv('Latest position', h.lastPosition ? '#' + h.lastPosition : '–') +
        UI.kv('Matches', h.stats.played + ' · ' + h.stats.wins + 'W ' + h.stats.losses + 'L ' + h.stats.ties + 'T') + UI.kv('Games won / lost', h.stats.gamesFor + ' / ' + h.stats.gamesAgainst) +
        (played.length ? '<div class="chips mt-s">' + played.map(function (w) { return '<span class="chip">Wk ' + w.weekNo + ' · #' + (w.position || '–') + (w.asReplacement ? ' (R)' : '') + (w.awardPoints != null ? ' · ' + w.awardPoints + ' pts' : '') + '</span>'; }).join('') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  };
  function playerLeague() {
    var s = S.state, id = uid();
    // v26bc: a new ladies season (no preset code) counts too, and the default is the running league, newest first, not the closed old season
    var ladies = E.leagueStateFor(s, id, 'player').leagues.filter(function (x) { return S.isOrganizer() || E.isPlayerLeague(x); })
      .slice().sort(function (a, b) { return (a.status === 'closed') - (b.status === 'closed') || String(b.startDate || '').localeCompare(String(a.startDate || '')); });
    var pick = ladies.filter(function (x) { return x.id === q().league; })[0] || ladies[0];
    var d = E.leagueDashboard(s, id, { leagueId: pick && pick.id, divisionId: q().div, weekNo: q().week });
    var head = '<div class="row lg-title">' + (pick ? UI.circleImg(pick.imageUrl, pick.name, 'lg') : '') + '<div><h1>' + (pick ? esc(pick.name) : 'League') + '</h1><p class="muted">Your league days, rankings and results.</p></div></div>';
    if (!pick || !d.league) return '<div class="stack">' + head + UI.empty('You are not in a league', 'League pages are only visible to players who are in a league, or who play as a replacement. Ask the organizer to add you.') + '</div>';
    d.leagues = d.leagues.filter(function (x) { return ladies.some(function (y) { return y.id === x.id; }); });
    var l = d.league, w = d.week, info = E.leaguePlayerInfo(s, id, l.id), role = info.role, member = role === 'MEMBER';
    // v26ba: two tabs on the player's league page: the league itself, and Statistics / Facts of the whole league
    var lgTab = q().tab === 'stats' ? 'stats' : '';
    var lgHref = function (tb) { var qs = [q().league ? 'league=' + encodeURIComponent(q().league) : '', tb ? 'tab=' + tb : ''].filter(Boolean).join('&'); return '#/league' + (qs ? '?' + qs : ''); };
    var pageTabs = '<div class="seg" role="tablist">' + [['', 'League'], ['stats', 'Statistics / Facts']].map(function (x) { return '<a role="tab" href="' + esc(lgHref(x[0])) + '" aria-selected="' + (x[0] === lgTab) + '">' + x[1] + '</a>'; }).join('') + '</div>';
    if (lgTab === 'stats') return '<div class="stack">' + head + (d.leagues.length > 1 ? '<div class="row wrap">' + navSelect('League', 'league', l.id, d.leagues.map(function (x) { return [x.id, x.name]; }), 'div,week') + '</div>' : '') + pageTabs + UI.factsForLeague(s, l.id, [id]) + '</div>';
    head += pageTabs;
    if (role === 'WAITING') head += UI.banner('You are on the waiting list of ' + l.name + ': place ' + info.waitingPosition + '. You are registered in the league. The organizer moves players up from the list when a place is free. You can still be picked as a replacement, and what you play counts in your statistics.');
    if (role === 'GUEST') head += UI.banner('You are a guest player in ' + l.name + '. Your home division does not change. Guest matches earn no ranking points; they are listed below under Guest appearances.');
    head += (d.guestDays || []).map(function (g) {
      return '<div class="card stack-s"><h3>Guest day · ' + esc(g.divisionName) + ' <span class="pill lg-guest">GUEST</span></h3><p class="muted small">' + esc(E.longDay(g.date)) + ' · ' + esc(T(g.startTime) + ' – ' + T(g.endTime)) + ' · ' + esc(g.leagueName) + '. Home Division: ' + esc(g.home) + '. No ranking points for this day.' + (g.status === 'OPEN' ? ' Your answer: <b>' + (g.confirmed === 'YES' ? 'Yes' : g.confirmed === 'NO' ? 'No' : 'not answered yet') + '</b>.' : g.status === 'SCHEDULED' ? ' You can answer when the day is opened.' : ' The matches are ready.') + '</p>' +
        (g.status === 'OPEN' && g.entryId ? '<div class="row"><button class="btn' + (g.confirmed === 'YES' ? '' : ' ghost') + '" data-act="lg-confirm" data-entry="' + esc(g.entryId) + '" data-value="YES">Yes, I play</button><button class="btn danger' + (g.confirmed === 'NO' ? '' : ' ghost') + '" data-act="lg-confirm" data-entry="' + esc(g.entryId) + '" data-value="NO">No, I cannot</button></div>' : '') + '</div>';
    }).join('');
    if (role === 'SUB') head += UI.banner('You play as a replacement (sub) in ' + l.name + '. Your matches and the points you earn as a sub are below. Sub points go to the Sub Ranking only.');
    var sels = member ? '<div class="row wrap">' + (d.leagues.length > 1 ? navSelect('League', 'league', l.id, d.leagues.map(function (x) { return [x.id, x.name]; }), 'div,week') : '') +
      (d.divisions.length > 1 ? navSelect('Division', 'div', w ? w.division.id : '', d.divisions.map(function (x) { return [x.id, x.name + (x.mine ? ' (yours)' : '')]; }), 'week') : '') +
      (d.weeks.length ? navSelect('League day', 'week', w ? w.weekNo : '', d.weeks.map(function (x) { return [x.weekNo, 'Week ' + x.weekNo + ' · ' + E.shortDay(x.date) + ' · ' + x.statusLabel]; })) : '') + '</div>' : (d.leagues.length > 1 ? '<div class="row wrap">' + navSelect('League', 'league', l.id, d.leagues.map(function (x) { return [x.id, x.name]; }), 'div,week') + '</div>' : '');
    var info_ = '<div class="card">' + UI.kv('League', esc(l.name)) + UI.kv('Day', esc(l.weekdayLabel + 's')) + UI.kv('Match format', esc(l.format.label)) + UI.kv('Courts', esc(l.courts.join(' & '))) + '</div>';
    var body = '';
    if (w && !member) {
      var repN = w.entries.filter(function (e) { return e.meReplacing; })[0];
      if (repN && w.status !== 'GENERATED' && w.status !== 'FINISHED') body = UI.banner('You are assigned as a replacement for ' + repN.name + ' on ' + E.longDay(w.date) + '. Your matches appear below once the organizer has generated them.', 'ok');
    } else if (w) {
      var mine = w.myEntry;
      var confirmCard = w.canConfirm && !d.myGuest ? '<div class="card stack-s"><h3>Will you play on ' + esc(E.longDay(w.date)) + '?</h3><p class="muted small">' + esc(w.division.name) + ' · ' + esc(T(w.division.startTime) + ' – ' + T(w.division.endTime)) + '. Your answer: <b>' + (mine.confirmed === 'YES' ? 'Yes' : mine.confirmed === 'NO' ? 'No' + (mine.replacementName ? ', replaced by ' + esc(mine.replacementName) : '') : 'not answered yet') + '</b>.</p>' +
        '<div class="row"><button class="btn' + (mine.confirmed === 'YES' ? '' : ' ghost') + '" data-act="lg-confirm" data-entry="' + esc(mine.id) + '" data-value="YES">Yes, I play</button><button class="btn danger' + (mine.confirmed === 'NO' ? '' : ' ghost') + '" data-act="lg-confirm" data-entry="' + esc(mine.id) + '" data-value="NO">No, I cannot</button></div>' +
        (mine.confirmed === 'NO' ? '<p class="muted small">The organizer arranges a replacement for you.</p>' : '') + '</div>' : '';
      var rep = w.entries.filter(function (e) { return e.meReplacing; })[0];
      var repNote = rep ? UI.banner('You play as a replacement for ' + rep.name + ' on this league day.', 'ok') : '';
      var st = w.myStats, played = st.played > 0;
      var tiles = played ? '<div class="stats">' + [tile('Season position', w.myRank && !d.myGuest ? '#' + w.myRank.position : '–'), tile('This day', d.myGuest ? 'Guest' : w.myRank ? '#' + w.myRank.weekPosition : '–'), tile('League points', w.myRank && w.myRank.awardPoints != null ? w.myRank.awardPoints : 0), tile('Match points', w.myRank ? w.myRank.points : 0),
        tile('Matches', st.played), tile('Wins', st.wins), tile('Losses', st.losses), tile('Ties', st.ties)].concat(scoreTiles(st)).join('') + '</div>' +
        '<div class="card">' + UI.kv('Best partner this day', st.bestPartner ? esc(st.bestPartner.name) + ' <span class="muted small">(' + st.bestPartner.wins + ' win' + (st.bestPartner.wins === 1 ? '' : 's') + ' in ' + st.bestPartner.played + ')</span>' : '–') + '</div>' : '';
      var matches = w.matches.length ? UI.sectionHead('Matches', UI.pill(w.format.label)) + roundsHtml(w.id, w.matches, function (m) { return m.status === 'FINISHED'; }, matchLine)
        : UI.banner(w.status === 'GENERATED' || w.status === 'FINISHED' ? 'No matches to show.' : 'Matches appear here once the organizer has generated them.');
      var list = w.status === 'OPEN' ? UI.sectionHead('Who is playing') + '<div class="card flat">' + w.entries.map(function (e) {
        return '<div class="pick" style="cursor:default"><span class="grow"><b>' + UI.orgMark(e.playerId) + esc(e.name) + '</b>' + (e.guest ? guestTag(e.home) : '') + (e.replacementName ? '<br><span class="muted small">replaced by ' + esc(e.replacementName) + '</span>' : '') + '</span>' + UI.pill(e.confirmed === 'YES' ? 'Yes' : e.confirmed === 'NO' ? 'No' : 'Waiting', e.confirmed === 'YES' ? 'ok' : '') + '</div>';
      }).join('') + '</div>' : '';
      body = '<div class="row between wrap"><div><h2>' + esc(w.division.name) + ' · Week ' + w.weekNo + '</h2><p class="muted small">' + esc(E.longDay(w.date)) + ' · ' + esc(T(w.division.startTime) + ' – ' + T(w.division.endTime)) + '</p></div>' + UI.pill(w.statusLabel, w.status === 'FINISHED' ? 'ok' : w.status === 'GENERATED' ? 'gold' : '') + '</div>' +
        repNote + confirmCard + tiles + list + matches + (w.ranking.length ? UI.sectionHead(w.division.name + ' · Week ' + w.weekNo + ' ranking') + rankingTable(s, w.ranking, id, d.movement) : '');
    }
    var viewOv = q().view === 'overall' && d.canOverall && d.overall;
    var gridCard = UI.sectionHead(viewOv ? 'Overall Ranking · all divisions' : (w ? w.division.name : 'Division') + ' ranking') +
      (d.canOverall ? viewSwitches(viewOv ? 'overall' : '', false) : '') + gridTable(viewOv ? d.overall : d.grid, id, { showDivision: viewOv });
    var mineHist = d.history.filter(function (h) { return h.leagueId === l.id; });
    var perDay = mineHist.length ? UI.sectionHead('Your ranking by league day') + '<div class="card flat table-wrap"><table class="lg-table"><thead><tr><th>Day</th><th>Date</th><th>Division</th><th>Position</th><th>Day rank</th><th>League pts</th></tr></thead><tbody>' +
      mineHist.reduce(function (rows, h) { return rows.concat(h.weeks.filter(function (x) { return x.played; }).map(function (x) { return '<tr><td>Week ' + x.weekNo + (x.asReplacement ? ' (R)' : '') + '</td><td>' + esc(E.shortDay(x.date)) + '</td><td>' + esc(h.divisionName) + '</td><td><b>#' + (x.position || '–') + '</b></td><td>#' + (x.weekPosition || '–') + '</td><td>' + (x.awardPoints != null ? x.awardPoints : x.points) + (x.out ? ' <small class="muted">replaced</small>' : '') + (x.sub ? ' <small class="muted">sub</small>' : '') + '</td></tr>'; })); }, []).join('') + '</tbody></table></div>' : '';
    var ls = d.leagueStats;
    var season = ls && ls.played ? UI.sectionHead('Your ' + esc(l.name) + ' totals') + '<div class="stats">' + [tile('Matches', ls.played), tile('Wins', ls.wins), tile('Losses', ls.losses), tile('Ties', ls.ties), tile('Win rate', ls.winRate + '%'), tile('League points', ls.leaguePoints || 0)].concat(scoreTiles(ls)).concat(d.mySubPoints ? [tile('Sub points', d.mySubPoints)] : []).join('') + '</div>' : '';
    var dvBlock = divOrgSection(s, id, l.id);
    var mineBlock = dvBlock + playerInfoHtml(info, d);
    var pastBlock = pastWeeksHtml(info, id);
    if (!member) return '<div class="stack">' + head + sels + mineBlock + body + pastBlock + '</div>';
    return '<div class="stack">' + head + sels + mineBlock + info_ + body + gridCard + perDay + pastBlock + season + '</div>';
  }
  /** History detail of one league for a player: statistics and every league day he played (own matches only, read only). */
  UI.leagueHistoryDetail = function (i) {
    var st = i.stats;
    var tiles = st.played ? '<div class="stats">' + [tile('Matches', st.played), tile('Wins', st.wins), tile('Losses', st.losses), tile('Ties', st.ties), tile('Win rate', st.winRate + '%')].concat(scoreTiles(st))
      .concat(i.role === 'SUB' || st.subPoints ? [tile('Sub points', st.subPoints || 0)] : []).concat(i.role === 'MEMBER' ? [tile('League points', st.leaguePoints || 0)] : []).join('') + '</div>' : UI.banner('No finished matches yet.');
    var days = i.weeks.filter(function (w) { return !w.asGuest; }).map(function (w) {
      return '<div class="card stack-s"><div class="row between wrap"><h3>Week ' + w.weekNo + ' · ' + esc(E.longDay(w.date)) + '</h3>' + UI.pill(w.asSub ? 'Sub player' : (w.divisionName || 'Division'), w.asSub ? '' : 'gold') + '</div>' +
        UI.kv(w.asSub ? 'Sub points earned' : 'Points earned', w.points) + (w.weekPosition ? UI.kv('Position that day', '#' + w.weekPosition) : '') + '<div class="stack-s">' + w.matches.map(function (m, n) { return matchLine(m, n + 1); }).join('') + '</div></div>';
    }).join('');
    return (i.role === 'MEMBER' ? UI.sectionHead('Official league statistics', UI.pill('Home Division: ' + (i.currentDivision || '–'), 'gold')) : '') + tiles + (i.role === 'MEMBER' && i.overall ? '<div class="card">' + UI.kv('Overall ranking', i.overall.total ? '#' + i.overall.rank + ' of ' + i.overall.of + ' · ' + i.overall.total + ' points' : 'Not ranked yet') + '</div>' : '') +
      movesHtml(i) + guestHistoryHtml(i) + (days ? UI.sectionHead('League days') + '<div class="stack-s">' + days + '</div>' : '');
  };
  /** Games and points are never added up: the point tiles only appear when the player has matches in points. */
  function scoreTiles(st) {
    var out = st.gamesPlayed || !(st.pointsFor || st.pointsAgainst) ? [tile('Games played', st.gamesPlayed), tile('Games won', st.gamesFor), tile('Games lost', st.gamesAgainst)] : [];
    return st.pointsFor || st.pointsAgainst ? out.concat([tile('Points scored', st.pointsFor), tile('Points conceded', st.pointsAgainst)]) : out;
  }
  /** 26dh: promotion and relegation history of the permanent division. */
  function movesHtml(i) {
    if (!(i.moves || []).length) return '';
    return UI.sectionHead('Promotion and relegation history') + '<div class="card"><ul class="mv-list">' + i.moves.slice().reverse().map(function (m) { return '<li><span class="mv ' + (m.up ? 'up' : 'down') + '" aria-hidden="true">' + (m.up ? '\u2191' : '\u2193') + '</span> After week ' + m.afterWeek + ': ' + esc(m.from) + ' to <b>' + esc(m.to) + '</b></li>'; }).join('') + '</ul></div>';
  }
  /** 26dh: guest appearances, apart from the official numbers. */
  function guestHistoryHtml(i) {
    if (!(i.guest || []).length) return '';
    return UI.sectionHead('Guest appearances', UI.pill('No ranking points')) + '<div class="stack-s">' + i.guest.map(function (g) {
      var sc = [g.gamesFor || g.gamesAgainst ? g.gamesFor + ' / ' + g.gamesAgainst + ' games' : '', g.pointsFor || g.pointsAgainst ? g.pointsFor + ' / ' + g.pointsAgainst + ' points' : ''].filter(Boolean).join(' · ');
      return '<div class="card"><div class="row between wrap"><h3>Guest In: ' + esc(g.divisionName) + '</h3><span class="pill lg-guest">GUEST</span></div>' + UI.kv('Home Division', esc(g.homeDivision || '–')) + UI.kv('Matches', g.played + ' · ' + g.wins + 'W ' + g.losses + 'L ' + g.ties + 'T') + UI.kv('Scored / conceded', sc || '–') +
        UI.kv('Days', g.days.map(function (x) { return 'Week ' + x.weekNo + ', ' + esc(E.shortDay(x.date)); }).join('<br>')) + '</div>';
    }).join('') + '</div>';
  }
  /** The Div Organizer of a division and week enters the scores of that day (matches of his own division day, nothing else). */
  function divOrgSection(s, id, leagueId) {
    var ws = s.leagueWeeks.filter(function (w) { return w.leagueId === leagueId && w.divOrganizerId === id && (w.status === 'OPEN' || w.status === 'GENERATED'); });
    return ws.map(function (w) {
      var d = E.divisionById(s, w.divisionId), l = E.leagueById(s, w.leagueId), ms = E.leagueMatchesOfWeek(s, w.id), TG = E.weekTotalGames(s, w);
      return UI.sectionHead('Div Organizer · ' + (d ? d.name : '') + ' · Week ' + w.weekNo, UI.pill(E.longDay(w.date))) +
        (ms.length ? '<p class="muted small">You enter the scores of this division today. Enter one score and the other fills in (' + TG + ' ' + E.weekFormat(s, w).unit + ' in total), enter every match of the round, then press Save Round. The ranking updates by itself.</p>' +
          roundsHtml(w.id + '-dv', ms, function (m) { return E.isPlayed(m); }, function (m, n, saved) { return orgMatch(s, l, d, w, m, TG, [], n, true, saved); }, orgRoundWrap(s, w, TG, false))
          : UI.banner('You are the Div Organizer of ' + (d ? d.name : 'this division') + ' on ' + E.longDay(w.date) + '. The matches appear here once the organizer has generated them.', 'ok'));
    }).join('');
  }
  /** "My league information": current / past division, overall ranking, statistics (rules differ for main players, subs and the waiting list). */
  function playerInfoHtml(i, d) {
    var st = i.stats, tiles = [];
    if (i.role === 'MEMBER') {
      tiles.push(tile('Current division', i.currentDivision || '–'));
      tiles.push(tile('Past division', i.hasPast ? i.pastDivision : '–'));
      tiles.push(tile('Overall ranking', i.overall && i.overall.total ? '#' + i.overall.rank : '–'));
      tiles.push(tile('Ranking points', i.overall ? i.overall.total : 0));
    } else if (i.role === 'GUEST') {
      tiles.push(tile('Role', 'Guest player'));
    } else if (i.role === 'SUB') {
      tiles.push(tile('Role', 'Sub player'));
      tiles.push(tile('Sub points', st.subPoints || 0));
    } else {
      tiles.push(tile('Role', 'Waiting list'));
      tiles.push(tile('Waiting place', '#' + i.waitingPosition));
      if (st.played) tiles.push(tile('Sub points', st.subPoints || 0));
    }
    var out = UI.sectionHead('My league information') + '<div class="stats">' + tiles.join('') + '</div>';
    if (i.role === 'MEMBER') out += '<div class="card">' + UI.kv('Current division', esc(i.currentDivision || '–') + (i.hasPast && i.sameAsLast ? ' <span class="pill gold">Same as last week</span>' : '')) + UI.kv('Past division', i.hasPast ? esc(i.pastDivision) : '<span class="muted">No previous week yet</span>') +
      UI.kv('Overall ranking', i.overall && i.overall.total ? '#' + i.overall.rank + ' of ' + i.overall.of + ' · ' + i.overall.total + ' points' : 'Not ranked yet') + '</div>';
    out += movesHtml(i) + guestHistoryHtml(i);
    if (i.role === 'GUEST') return out;
    out += UI.sectionHead(i.role === 'MEMBER' ? 'Official league statistics' : 'League statistics');
    if (!st.played) return out + UI.banner(i.role === 'MEMBER' ? 'Your statistics appear after your first league day.' : 'Your statistics appear here if you play as a replacement.');
    return out + '<div class="stats">' + [tile('Matches', st.played), tile('Wins', st.wins), tile('Losses', st.losses), tile('Ties', st.ties), tile('Win rate', st.winRate + '%')].concat(scoreTiles(st)).join('') + '</div>' +
      '<div class="card">' + UI.kv('Best partner', st.bestPartner ? esc(st.bestPartner.name) + ' <span class="muted small">(' + st.bestPartner.wins + ' win' + (st.bestPartner.wins === 1 ? '' : 's') + ' in ' + st.bestPartner.played + ')</span>' : '–') + '</div>';
  }
  /** Past weeks: read only, the player's own matches, results and points. */
  function pastWeeksHtml(i) {
    var head = UI.sectionHead('Past weeks', UI.pill('Read only'));
    if (!i.weeks.length) return head + UI.banner('The weeks you played appear here with your matches and points.');
    var sel = i.weeks.filter(function (x) { return x.weekId === q().pw; })[0] || i.weeks[0];
    var pick = navSelect('Week', 'pw', sel.weekId, i.weeks.map(function (x) { return [x.weekId, 'Week ' + x.weekNo + ' · ' + E.shortDay(x.date) + (x.asSub ? ' · Sub' : x.asGuest ? ' · Guest in ' + x.divisionName : '')]; }));
    var list = sel.matches.length ? sel.matches.map(function (m, n) { return matchLine(m, n + 1); }).join('') : '<p class="muted small">No match of yours on this day.</p>';
    return head + pick + '<div class="card stack-s"><div class="row between wrap"><h3>Week ' + sel.weekNo + ' · ' + esc(E.longDay(sel.date)) + '</h3>' + UI.pill(sel.statusLabel, sel.status === 'FINISHED' ? 'ok' : 'gold') + '</div>' +
      (sel.asSub ? UI.kv('Played as', 'Sub player') : UI.kv('Division', esc(sel.divisionName || '–'))) +
      (sel.asGuest ? UI.kv('Played as', 'Guest player, no ranking points') : '') + (sel.weekPosition && !sel.asGuest ? UI.kv('Position that day', '#' + sel.weekPosition) : '') + UI.kv(sel.asSub ? 'Sub points earned' : 'Points earned', sel.points) + '</div>' +
      '<div class="stack-s">' + list + '</div>';
  }

  V.league = function () {
    if (S.isOrganizer() && !(q().me && !UI.route.parts[1])) return UI.route.parts[1] ? orgDetail() : orgHome();
    if (!S.isOrganizer() && !E.leagueOpenForPlayer(S.state, uid())) return UI.empty('League', 'Stay tuned, league will be coming soon.');
    return playerLeague();
  };
})();
