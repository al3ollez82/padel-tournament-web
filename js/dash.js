/* 26dd: the look of the player dashboard (#/home): court hero, shortcuts, the "Your padel numbers" panel and the trophy shelf.
   Display only: every number comes from js/engine.js (dashboard, careerStatsFor, playerMatchStats) or PadelStats.recentForm. */
(function () {
  'use strict';
  var UI = window.PadelUI, S = UI.S, E = UI.E, esc = UI.esc;
  function ic(name) { return UI.navIcon ? UI.navIcon(name) : ''; }
  function n(v) { return Number(v) || 0; }
  function pl(k, one, many) { return k + ' ' + (k === 1 ? one : many || one + 's'); }

  /* ---------------------------------------------------------------- hero: a court seen from behind the baseline */
  var COURT = '<svg class="dh-art" viewBox="0 0 560 240" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">' +
    '<path class="ca-glass" d="M196 26H420V92H196z"/><path class="ca-glass" d="M196 26L92 6V196L196 92zM420 26L524 6V196L420 92z"/>' +
    '<g class="ca-frame"><path d="M196 26H420V92M196 26V92M252 26V92M308 26V92M364 26V92M196 26L92 6M420 26L524 6M144 16V143M472 16V143"/></g>' +
    '<path class="ca-floor" d="M196 92H420L560 232V240H56V232z"/>' +
    '<g class="ca-line"><path d="M181 107H435M120 168H496M308 107V168"/></g>' +
    '<g class="ca-net"><path d="M154 106H462V138H154z"/><path class="ca-mesh" d="M154 114H462M154 122H462M154 130H462M176 106V138M198 106V138M220 106V138M242 106V138M264 106V138M286 106V138M308 106V138M330 106V138M352 106V138M374 106V138M396 106V138M418 106V138M440 106V138"/><path class="ca-tape" d="M152 105H464"/><path class="ca-post" d="M153 102V142M463 102V142"/></g>' +
    '<path class="ca-arc" d="M206 196C250 60 340 34 398 62"/><g class="ca-ball"><circle cx="402" cy="64" r="11"/><path d="M394 57c5 3 7 9 4 17M410 71c-5-3-7-9-4-17"/></g></svg>';

  /** Greeting, the three headline numbers and the page buttons. o: { player, me, career, chips: [text], actions: html } */
  UI.dashHero = function (o) {
    var st = o.career || {}, played = n(st.played);
    var nums = played ? '<dl class="dh-nums">' + [['Matches', played], ['Wins', n(st.wins)], ['Win rate', n(st.winRate) + '%']].map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') + '</dl>' :
      '<p class="dh-first">Your first match starts your numbers. See you on court!</p>';
    return '<section class="dash-hero" aria-label="Welcome">' + COURT + '<div class="dh-in"><div class="dash-head">' + UI.avatar(o.player || o.me, 'big') +
      '<div class="grow"><h1>' + (o.me ? 'Hello, ' + esc(o.me.firstName) + '.' : 'Dashboard') + '</h1><p>Your dashboard on ' + esc(E.BRAND) + '</p></div></div>' +
      (o.chips && o.chips.length ? '<div class="dh-chips">' + o.chips.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="dh-foot">' + nums + '<div class="dh-actions"><a class="btn ghost small" href="#/history">History</a>' + (o.actions || '') + '</div></div></div></section>';
  };

  /* ---------------------------------------------------------------- shortcuts, with the Marketplace tile (residents) in the same row */
  UI.dashShortcuts = function () {
    var list = [['#/tournaments', 'cup', 'Tournaments', 'blue'], ['#/rankings', 'podium', 'Rankings', 'amber'], ['#/games', 'racket', 'My games', 'green']];
    var market = UI.marketHomeTile ? UI.marketHomeTile() : '';      // v26ce: '' unless this person may use the Marketplace
    return '<nav class="dq' + (market ? ' has-market' : '') + '" aria-label="Shortcuts">' + list.map(function (x) {
      return '<a class="card dq-t ' + x[3] + '" href="' + x[0] + '"><span class="dq-i">' + ic(x[1]) + '</span><b>' + x[2] + '</b></a>';
    }).join('') + market + '</nav>';
  };

  /* ---------------------------------------------------------------- small charts: numbers are always written next to them */
  function ring(pct, label) {
    var c = 2 * Math.PI * 50, p = Math.max(0, Math.min(100, n(pct)));
    return '<div class="d-ring" role="img" aria-label="' + esc(label + ' ' + p + '%') + '"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="r-t" cx="60" cy="60" r="50"/>' +
      (p ? '<circle class="r-v" cx="60" cy="60" r="50" stroke-dasharray="' + (c * p / 100).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 60 60)"/>' : '') + '</svg><span><b>' + p + '%</b><small>' + esc(label) + '</small></span></div>';
  }
  /** Wins, ties and losses: one bar in three parts, with the three numbers under it. */
  function wtl(st) {
    var parts = [['w', 'Wins', n(st.wins)], ['t', 'Ties', n(st.ties)], ['l', 'Losses', n(st.losses)]];
    return '<div class="d-wtl"><div class="d-bar" aria-hidden="true">' + parts.map(function (p) { return p[2] ? '<i class="' + p[0] + '" style="flex-grow:' + p[2] + '"></i>' : ''; }).join('') + '</div>' +
      '<ul>' + parts.map(function (p) { return '<li><i class="' + p[0] + '" aria-hidden="true"></i><b>' + p[2] + '</b> ' + p[1] + '</li>'; }).join('') + '</ul></div>';
  }
  /** Won against lost, either side of a net. */
  function versus(label, won, lost) {
    var t = won + lost;
    return '<div class="d-vs"><div class="d-vs-h"><b>' + won + '</b><span>' + esc(label) + '</span><b>' + lost + '</b></div><div class="d-net" aria-hidden="true"><i class="w" style="width:' + (t ? won * 50 / Math.max(won, lost) : 0) + '%"></i><i class="l" style="width:' + (t ? lost * 50 / Math.max(won, lost) : 0) + '%"></i></div><div class="d-vs-f"><span>Won</span><span>Lost</span></div></div>';
  }
  function source(label, k, max) {
    return '<li><span>' + esc(label) + '</span><span class="d-src" aria-hidden="true"><i style="width:' + (max ? k * 100 / max : 0) + '%"></i></span><b>' + k + '</b></li>';
  }
  var OUT = { WIN: ['w', 'W', 'Win'], LOSS: ['l', 'L', 'Loss'], TIE: ['t', 'T', 'Tie'] };
  function formCard(f) {
    var run = f.run;
    return '<section class="card d-card d-form"><h3>Recent form</h3>' + (f.list.length ?
      '<ol class="d-balls" aria-label="Last ' + f.list.length + ' results, newest last">' + f.list.map(function (r) { var o = OUT[r.outcome]; return '<li class="' + o[0] + '" title="' + esc(o[2] + (r.name ? ' · ' + r.name : '') + (r.date ? ' · ' + E.longDay(r.date) : '')) + '"><span aria-hidden="true">' + o[1] + '</span><span class="sr">' + o[2] + '</span></li>'; }).join('') + '</ol>' +
      '<p class="muted small">' + (run.count > 1 ? '<b>' + (run.outcome === 'WIN' ? pl(run.count, 'win') : run.outcome === 'LOSS' ? pl(run.count, 'loss', 'losses') : pl(run.count, 'tie')) + ' in a row.</b> ' : '') + 'Newest result on the right.</p>' :
      '<p class="muted small">Your last results show here as W, T and L.</p>') + '</section>';
  }

  /** "Your padel numbers": every match counted (tournaments, leagues and created matches). */
  UI.dashNumbers = function (st, userId) {
    var head = UI.sectionHead('Your padel numbers');
    if (!n(st.played)) {
      return head + '<section class="card d-start"><span class="d-start-i">' + ic('racket') + '</span><div class="grow"><h3>Nothing played yet</h3><p class="muted">After your first result you see your win rate, recent form, sets and games here.</p></div><a class="btn" href="#/tournaments">Find a tournament</a></section>';
    }
    var src = [['Tournaments', n(st.tournamentMatches)], ['Leagues', n(st.leagueMatches)], ['Other matches', n(st.playerMatches)]], max = Math.max.apply(null, src.map(function (x) { return x[1]; }));
    return head + '<div class="d-grid">' +
      '<section class="card d-card d-main"><h3>All matches</h3><div class="d-main-in">' + ring(st.winRate, 'Win rate') + '<div class="grow"><p class="d-big"><b>' + n(st.played) + '</b> ' + (n(st.played) === 1 ? 'match' : 'matches') + ' played</p>' + wtl(st) + '</div></div></section>' +
      formCard(window.PadelStats.recentForm(E, S.state, userId, 10)) +
      '<section class="card d-card d-duel"><h3>Sets and games</h3><div class="d-duels">' + versus('Sets', n(st.setsWon), n(st.setsLost)) + versus('Games', n(st.gamesWon), n(st.gamesLost)) + '</div>' + '<p class="muted small">' + n(st.gamesPlayed) + ' games played in total.</p></section>' +
      '<section class="card d-card"><h3>Where you played</h3><ul class="d-srcs">' + src.map(function (x) { return source(x[0], x[1], max); }).join('') + '</ul><p class="muted small">' + pl(n(st.tournaments), 'tournament') + ' and ' + pl(n(st.leagueParticipation), 'league') + '.</p></section></div>';
  };

  /** One scope in a small card: this tournament, or the created matches. */
  UI.dashScope = function (title, note, st, empty) {
    var played = n(st.played !== undefined ? st.played : st.totalMatches);
    return '<section class="card d-card d-scope' + (played ? '' : ' none') + '"><h3>' + esc(title) + '</h3>' + (played ?
      '<p class="d-big"><b>' + played + '</b> ' + (played === 1 ? 'match' : 'matches') + ' <span class="d-rate">' + n(st.winRate) + '% win rate</span></p>' + wtl(st) + (st.setsWon !== undefined ? '<p class="muted small">Sets won ' + n(st.setsWon) + ', sets lost ' + n(st.setsLost) + '.</p>' : '') :
      '<p class="muted small">' + esc(empty) + '</p>') + (note && played ? '<p class="muted small">' + esc(note) + '</p>' : '') + '</section>';
  };

  /* ---------------------------------------------------------------- trophy shelf */
  var CUP = '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path class="c-h" d="M16 14H7c0 11 4 17 12 18M48 14h9c0 11-4 17-12 18"/><path class="c-b" d="M15 8h34v14c0 11-7 18-17 18s-17-7-17-18z"/><path class="c-b" d="M28 39h8v8h-8zM20 47h24v8H20z"/><path class="c-s" d="M22 13v9c0 5 2 9 5 11"/></svg>';
  var PLATE = '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle class="c-b" cx="32" cy="30" r="23"/><circle class="c-s" cx="32" cy="30" r="15"/><path class="c-b" d="M20 52h24v6H20z"/></svg>';
  var STEPS = [['QUARTER', 'Quarter'], ['SEMI', 'Semi'], ['FINAL', 'Final']];
  UI.dashTrophies = function (a) {
    var at = -1; STEPS.forEach(function (s, i) { if (s[0] === a.bestRound) at = i; });
    function cup(cls, art, k, label, hint) { return '<section class="card d-cup ' + cls + (k ? '' : ' off') + '"><span class="d-cup-a">' + art + '</span><div><b>' + k + '</b><span>' + label + '</span>' + (k ? '' : '<small>' + hint + '</small>') + '</div></section>'; }
    return UI.sectionHead('Your achievements') + '<div class="d-shelf">' + cup('cup-main', CUP, n(a.titles), 'Times champion', 'Win a Main Draw final') + cup('cup-plate', PLATE, n(a.plateTitles), 'Plate champion', 'Win a Plate final') +
      '<section class="card d-cup road"><div><b>' + esc(a.bestRoundLabel || 'Not yet') + '</b><span>Best round reached</span><ol class="d-road" aria-hidden="true">' + STEPS.map(function (s, i) { return '<li' + (i <= at ? ' class="on"' : '') + '><i></i>' + s[1] + '</li>'; }).join('') + '</ol></div></section></div>';
  };
})();
