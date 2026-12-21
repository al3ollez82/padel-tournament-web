/* Create Match module: create a match (doubles or singles), fill the court view through the player pop-up, share the link, submit the locked
   result (three stacked result blocks), public match list with search by player name, History "Individual Matches", dashboard section,
   and the invite flow for people who are not registered yet. */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts, F = UI.forms, C = UI.changes;

  var seen = {};            // matchId -> ids shown last time
  var fresh = {};           // matchId:playerId -> time until which the slot plays its join animation (survives the re-renders that follow a change)
  var searchTimer = null;
  var draft = null;         // the Create Match form: { type, side, date, time, courtId, A: [people], B: [people] } (the creator is added from `side`)

  function uid() { return S.session && S.session.userId; }
  function me() { return { userId: uid(), role: S.role() }; }
  function view(id) { var m = E.pmById(S.state, id); return m ? E.matchView(S.state, m, me()) : null; }
  function absLink(hash) { return location.origin + location.pathname + hash; }
  function courts() { return S.state.courts.filter(function (c) { return c.isActive !== false; }); }
  function courtOptions(sel) { return UI.options(courts().map(function (c) { return [c.id, c.name]; }), sel || ''); }
  function tile(label, value) { return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>'; }
  function person(p) { return { id: p.id, name: E.fullName(p), short: E.shortName ? E.shortName(p) : p.firstName, initials: E.initials(p), photoUrl: p.photoUrl || '' }; }

  /* ---------------------------------------------------------------- player visuals (rounded picture + name that opens the profile) */
  function pav(p, cls) {
    var c = 'pav' + (cls ? ' ' + cls : '');
    if (UI.safeImg(p.photoUrl)) return '<span class="' + c + ' has-img"><img src="' + esc(UI.safeImg(p.photoUrl)) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>';
    return '<span class="' + c + '" aria-hidden="true"><b>' + esc(p.initials || '?') + '</b></span>';
  }
  /** Rounded picture + a clickable name (opens the player profile). `tone` = 'win' | 'loss' | ''. */
  function chip(p, tone) {
    if (!p) return '<span class="pchip open"><span class="pav ph" aria-hidden="true">+</span><i class="muted">Open</i></span>';
    return '<span class="pchip' + (tone ? ' ' + tone : '') + '">' + pav(p) + (p.guest ? '<span class="guest-name">' + esc(p.short || p.name) + '</span>' : '<button type="button" class="linklike" data-act="profile" data-id="' + esc(p.id) + '" aria-haspopup="dialog">' + esc(p.short || p.name) + '</button>') + (p.nonJvt ? '<small class="nonjvt">' + esc(p.nonJvtLabel || E.NON_JVT_LABEL) + '</small>' : '') + '</span>';
  }
  UI.playerChip = chip;

  /* ---------------------------------------------------------------- the court view */
  function circle(p) {
    if (UI.safeImg(p.photoUrl)) return '<span class="mcirc has-img"><img src="' + esc(UI.safeImg(p.photoUrl)) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>';
    return '<span class="mcirc"><b>' + esc(p.initials) + '</b></span>';
  }
  function slotHtml(v, side, idx, p, isFresh) {
    var cls = 'mslot ' + (side === 'A' ? 'a' : 'b');
    if (p) {
      var canKick = !v.isLocked && (p.id === uid() || v.canManage);
      return '<div class="' + cls + ' filled' + (isFresh ? ' join' : '') + (p.id === uid() ? ' me' : '') + '" data-pid="' + esc(p.id) + '">' + circle(p) +
        (p.guest ? '<span class="mtag guest-name">' + esc(p.short) + '</span>' : '<button type="button" class="mtag" data-act="profile" data-id="' + esc(p.id) + '" aria-haspopup="dialog">' + esc(p.short) + '</button>') + (p.nonJvt ? '<small class="nonjvt">' + esc(p.nonJvtLabel || E.NON_JVT_LABEL) + '</small>' : '') +
        (canKick ? '<button type="button" class="mx" data-act="match-leave" data-id="' + esc(v.id) + '" data-pid="' + esc(p.id) + '" aria-label="' + (p.id === uid() ? 'Leave the match' : 'Remove ' + esc(p.name)) + '">&times;</button>' : '') + '</div>';
    }
    var can = !v.isLocked && (v.canJoin || v.canManage);
    return '<button type="button" class="' + cls + ' open" ' + (can ? 'data-act="match-slot" data-id="' + esc(v.id) + '" data-side="' + side + '"' : 'disabled') + ' aria-label="Open place, ' + (v.sideNameA ? (side === 'A' ? v.sideNameA : v.sideNameB) : 'team ' + side) + '">' +
      '<span class="mcirc plus"><i>+</i></span><span class="mtag">Open</span></button>';
  }
  function courtHtml(v) {
    var prev = seen[v.id] || null, now = [];
    var half = function (side, list) {
      return '<div class="mhalf ' + side.toLowerCase() + '">' + list.map(function (p, i) {
        if (p) { now.push(p.id); if (prev && prev.indexOf(p.id) < 0) fresh[v.id + ':' + p.id] = Date.now() + 700; }
        return slotHtml(v, side, i, p, !!(p && (fresh[v.id + ':' + p.id] || 0) > Date.now()));
      }).join('') + '</div>';
    };
    var tone = function (k) { return !v.isLocked || !v.winner ? '' : v.winner === k ? ' win' : ' loss'; };
    var html = '<div class="mstage' + (v.isLocked ? ' locked' : '') + (v.size === 1 ? ' single' : '') + '"><div class="mfloor" aria-hidden="true"><i class="mnet"></i></div>' +
      '<div class="mslots">' + half('A', v.teamA) + half('B', v.teamB) + '</div></div>' +
      '<div class="mlabels"><span class="a' + tone('A') + '">' + esc(v.sideNameA) + (v.winner === 'A' ? ' &#127942;' : '') + '</span><span class="b' + tone('B') + '">' + esc(v.sideNameB) + (v.winner === 'B' ? ' &#127942;' : '') + '</span></div>';
    seen[v.id] = now;
    return html;
  }

  /* ---------------------------------------------------------------- the player pop-up */
  var pk = null;            // { host, opts, seq, list, lastFocus, onKey }
  /**
   * opts: { title, matchId, exclude: [ids], onPick(player) }. Three ways to fill a place (v26h):
   *   1. Search players: every player by name or phone number, with picture and residency status (JVT resident / Non JVT)
   *   2. Non JVT players: the same search, only players marked is_jvt_resident = false
   *   3. Add name: type a name; the person is a guest, treated as Non JVT
   * "Select" / "Add" fills the slot and closes the window.
   */
  var PK_TABS = [['JVT', 'JVT Residents'], ['NONJVT', 'Non-JVT Residents'], ['MANUAL', 'Add Name Manually']];
  function openPicker(opts) {
    closePicker(true);
    var host = document.createElement('div');
    host.id = 'pick-host';
    host.innerHTML = '<div class="pk-back"><div class="pk" role="dialog" aria-modal="true" aria-label="' + esc(opts.title) + '">' +
      '<div class="row between pk-head"><h2>' + esc(opts.title) + '</h2><button type="button" class="pk-x" data-pk-close aria-label="Close">&times;</button></div>' +
      '<div class="pk-tabs" role="tablist" aria-label="How to add the player">' + PK_TABS.map(function (t, i) { return '<button type="button" role="tab" class="pk-tab' + (i ? '' : ' on') + '" data-pk-tab="' + t[0] + '" aria-selected="' + (i ? 'false' : 'true') + '">' + t[1] + '</button>'; }).join('') + '<i class="pk-ink" aria-hidden="true"></i></div>' +
      '<div class="pk-pane" data-pane="SEARCH">' +
        '<input class="input pk-q" type="search" inputmode="search" placeholder="Search by name or phone number" aria-label="Search by name or phone number" autocomplete="off" data-autofocus>' +
        '<p class="muted small pk-hint" hidden>Non-JVT players. &ldquo;Non JVT&rdquo; shows under their name in the match.</p>' +
        '<ul class="pk-list" aria-live="polite"><li class="muted small pk-note">Loading players…</li></ul></div>' +
      '<form class="pk-pane stack-s" data-pane="MANUAL" hidden novalidate>' +
        '<label class="field"><span>Player name</span><input class="input pk-name" name="guest" maxlength="' + E.GUEST_NAME_MAX + '" placeholder="Type the full name" autocomplete="off" aria-label="Player name"></label>' +
        '<p class="muted small">Use this for someone without an account. They count as Non JVT and &ldquo;Non JVT&rdquo; shows under their name in the match.</p>' +
        '<button class="btn" type="submit">Add to the match</button></form>' +
      '</div></div>';
    document.body.appendChild(host);
    document.body.classList.add('modal-open');
    pk = { host: host, opts: opts, seq: 0, list: [], lastFocus: document.activeElement, timer: null, tab: 'JVT' };
    var q = host.querySelector('.pk-q'), tabs = host.querySelector('.pk-tabs');
    function moveInk() {
      var on = tabs.querySelector('.pk-tab.on'), ink = tabs.querySelector('.pk-ink');
      if (on && ink) { ink.style.width = on.offsetWidth + 'px'; ink.style.transform = 'translateX(' + on.offsetLeft + 'px)'; }
    }
    function setTab(t) {
      if (!pk || pk.tab === t) return;
      pk.tab = t;
      Array.prototype.forEach.call(tabs.querySelectorAll('.pk-tab'), function (b) { var on = b.dataset.pkTab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      var manual = t === 'MANUAL', search = host.querySelector('[data-pane="SEARCH"]'), man = host.querySelector('[data-pane="MANUAL"]');
      search.hidden = manual; man.hidden = !manual;
      var shown = manual ? man : search; shown.classList.remove('pk-in'); void shown.offsetWidth; shown.classList.add('pk-in');          // restart the slide-in
      host.querySelector('.pk-hint').hidden = t !== 'NONJVT';
      moveInk();
      if (manual) host.querySelector('.pk-name').focus(); else { q.value = ''; q.focus(); load(''); }
    }
    host.addEventListener('click', function (ev) {
      if (ev.target.hasAttribute('data-pk-close') || ev.target.classList.contains('pk-back')) { closePicker(); return; }
      var tb = ev.target.closest('[data-pk-tab]');
      if (tb) { setTab(tb.dataset.pkTab); return; }
      var b = ev.target.closest('[data-pk]');
      if (!b) return;
      var p = pk.list.filter(function (x) { return x.id === b.dataset.pk; })[0];
      if (!p) return;
      var done = pk.opts.onPick; closePicker(); if (done) done(p);
    });
    host.querySelector('form[data-pane="MANUAL"]').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var name = E.cleanGuestName(host.querySelector('.pk-name').value);
      if (!name) { UI.toast('Type the name of the player.', true); return; }
      var done = pk.opts.onPick, p = E.guestPerson(E.makeGuestId(name));
      closePicker(); if (done) done(p);
    });
    q.addEventListener('input', function () { clearTimeout(pk.timer); pk.timer = setTimeout(function () { load(q.value); }, 140); });
    pk.onKey = function (ev) {
      if (ev.key === 'Escape') { closePicker(); return; }
      if ((ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') && ev.target.classList && ev.target.classList.contains('pk-tab')) {
        var ids = PK_TABS.map(function (t) { return t[0]; }), k = ids.indexOf(pk.tab) + (ev.key === 'ArrowRight' ? 1 : -1);
        if (k >= 0 && k < ids.length) { setTab(ids[k]); var nb = tabs.querySelector('.pk-tab.on'); if (nb) nb.focus(); }
      }
    };
    document.addEventListener('keydown', pk.onKey);
    requestAnimationFrame(function () { host.firstChild.classList.add('show'); moveInk(); q.focus(); });
    load('');
  }
  function listHtml(list, tab) {
    if (!list.length) return '<li class="muted small pk-note">' + (tab === 'NONJVT' ? 'No Non-JVT player found.' : 'No JVT resident found. Try another name or phone number.') + '</li>';
    return list.map(function (p) {
      var tag = p.nonJvt ? '<small class="nonjvt">' + esc(p.nonJvtLabel || E.NON_JVT_LABEL) + '</small>' : '<small class="jvt-tag">JVT resident</small>';
      return '<li class="pkrow">' + pav(p, 'pk-av') + '<span class="pkname"><b>' + esc(p.name) + '</b>' + (p.isMe ? '<small>You</small>' : tag) + '</span><button type="button" class="btn small" data-pk="' + esc(p.id) + '">Select</button></li>';
    }).join('');
  }
  function load(q) {
    if (!pk) return;
    var my = ++pk.seq, ex = pk.opts.exclude || [], tab = pk.tab;
    S.searchMatchPlayers(q, pk.opts.matchId, tab === 'NONJVT' ? 'NONJVT' : 'JVT').then(function (r) {
      if (!pk || my !== pk.seq) return;                       // a newer search is on its way
      var box = pk.host.querySelector('.pk-list');
      if (!r || !r.ok) { box.innerHTML = '<li class="muted small pk-note">' + esc((r && r.error) || 'Search is not available.') + '</li>'; return; }
      pk.list = r.players.filter(function (p) { return ex.indexOf(p.id) < 0; });
      box.innerHTML = listHtml(pk.list, tab);
    });
  }
  function closePicker(now) {
    if (!pk) return;
    var cur = pk; pk = null;
    document.removeEventListener('keydown', cur.onKey);
    clearTimeout(cur.timer);
    var done = function () { if (cur.host.parentNode) cur.host.parentNode.removeChild(cur.host); if (!pk) document.body.classList.remove('modal-open'); try { if (cur.lastFocus && document.body.contains(cur.lastFocus)) cur.lastFocus.focus(); } catch (e) { /* ignore */ } };
    if (now) { done(); return; }
    cur.host.firstChild.classList.remove('show');            // fade out, then remove
    setTimeout(done, 200);
  }
  UI.closeMatchPicker = function () { closePicker(true); };

  /* ---------------------------------------------------------------- create form */
  V.match = function () {
    var part = UI.route.parts[1];
    if (part === 'new') return createForm();
    draft = null;
    return detail(part);
  };
  function newDraft() { var c = courts()[0]; return { type: 'TEAM', side: 'A', date: E.todayIso(), time: '18:00', courtId: c ? c.id : '', A: [], B: [] }; }
  function draftView() {
    var d = draft, size = d.type === 'INDIVIDUAL' ? 1 : 2, mePlayer = E.playerById(S.state, uid()), mp = mePlayer ? person(mePlayer) : { id: uid(), name: 'You', short: 'You', initials: '?', photoUrl: '' };
    var fill = function (k) { var l = (d.side === k ? [mp] : []).concat(d[k]).slice(0, size); while (l.length < size) l.push(null); return l; };
    return { id: '_draft', size: size, isLocked: false, canJoin: false, canManage: true, winner: '', sideNameA: size === 1 ? 'Player A' : 'Team A', sideNameB: size === 1 ? 'Player B' : 'Team B', teamA: fill('A'), teamB: fill('B') };
  }
  function previewHtml() { return courtHtml(draftView()); }
  function refreshPreview() {
    var box = document.querySelector('.mpreview'); if (box) box.innerHTML = previewHtml();
    ['A', 'B', ''].forEach(function (k) { var r = document.querySelector('input[name=side][value="' + k + '"]'); if (r) r.checked = (draft.side === k); });
  }
  function createForm() {
    if (!draft) draft = newDraft();
    var d = draft;
    return '<div class="narrow stack">' + UI.back(canMatches() ? '#/matches' : '#/games', canMatches() ? 'Matches' : 'My games') + '<h1>Create Match</h1><p class="muted">Pick the day, time and court, then fill the court: tap an open place to search a player, or share the link so others can join.</p>' +
      '<form class="card stack" data-form="match-new"><div class="form-grid">' +
      '<fieldset class="field full"><legend>Match type</legend><div class="row wrap">' +
      '<label class="choice"><input type="radio" name="type" value="TEAM" data-change="match-draft"' + (d.type === 'TEAM' ? ' checked' : '') + '><span>Doubles (2 vs 2)</span></label>' +
      '<label class="choice"><input type="radio" name="type" value="INDIVIDUAL" data-change="match-draft"' + (d.type === 'INDIVIDUAL' ? ' checked' : '') + '><span>Singles (1 vs 1)</span></label></div></fieldset>' +
      '<label class="field"><span>Date</span><input class="input" type="date" name="date" required data-change="match-draft" value="' + esc(d.date) + '"></label>' +
      '<label class="field"><span>Time</span><input class="input" type="time" name="time" required data-change="match-draft" value="' + esc(d.time) + '"></label>' +
      '<label class="field full"><span>Court</span><select class="input" name="courtId" required data-change="match-draft">' + courtOptions(d.courtId) + '</select></label>' +
      '<fieldset class="field full"><legend>Your place</legend><div class="row wrap">' +
      '<label class="choice"><input type="radio" name="side" value="A" data-change="match-draft"' + (d.side === 'A' ? ' checked' : '') + '><span>Team A (left)</span></label>' +
      '<label class="choice"><input type="radio" name="side" value="B" data-change="match-draft"' + (d.side === 'B' ? ' checked' : '') + '><span>Team B (right)</span></label>' +
      '<label class="choice"><input type="radio" name="side" value="" data-change="match-draft"' + (d.side === '' ? ' checked' : '') + '><span>I only organise</span></label></div></fieldset></div>' +
      '<div class="mpreview">' + previewHtml() + '</div>' +
      '<button class="btn" type="submit">Create match</button></form></div>';
  }
  C['match-draft'] = function (el) {
    if (!draft) return;
    var n = el.name, v = el.value;
    if (n === 'type' || n === 'side' || n === 'date' || n === 'time' || n === 'courtId') draft[n] = v;
    if (n === 'type' || n === 'side') {
      var size = draft.type === 'INDIVIDUAL' ? 1 : 2, room = function (k) { return size - (draft.side === k ? 1 : 0); };
      draft.A = draft.A.slice(0, Math.max(0, room('A'))); draft.B = draft.B.slice(0, Math.max(0, room('B')));
      refreshPreview();
    }
  };
  F['match-new'] = function (form, d) {
    if (UI.askNotify) UI.askNotify();
    var ids = function (k) { return draft[k].map(function (p) { return p.id; }); };
    return S.act('createPlayerMatch', { type: draft.type, date: d.date, time: d.time, courtId: d.courtId, side: d.side || '', teamA: ids('A'), teamB: ids('B') }).then(function (r) {
      if (!r.ok) { UI.toast(r.error, true); return; }
      draft = null;
      UI.toast('Match created. Share the link to fill the open places.');
      UI.go('#/match/' + r.result.matchId);
    });
  };

  /* ---------------------------------------------------------------- match page */
  function shareCard(v) {
    var link = absLink(v.sharedLink), text = 'Join my padel match: ' + v.dayLabel + ' ' + v.timeLabel + ', ' + v.court + '. ' + link;
    return UI.sectionHead('Invite players') + '<div class="card stack-s"><p class="muted small">Anyone with the link can take an open place. Players who have no account yet are asked to create one first, then land back here.</p>' +
      '<div class="row mshare"><input class="input grow" readonly value="' + esc(link) + '" aria-label="Match link" id="match-link">' +
      '<button type="button" class="btn ghost" data-act="match-copy">Copy</button></div>' +
      '<div class="row wrap"><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(text) + '">Share on WhatsApp</a>' +
      '<button type="button" class="btn ghost" data-act="match-share" data-text="' + esc(text) + '" data-title="Padel match">Share…</button></div></div>';
  }
  /** The result as three stacked blocks (Result 1, 2, 3): green = the viewed side won the set, red = it lost it. */
  function blocksHtml(blocks, mini) {
    return '<div class="rblocks' + (mini ? ' mini' : '') + '">' + blocks.map(function (b) {
      return '<div class="rblock ' + (b.outcome === 'WIN' ? 'win' : 'loss') + '">' + (mini ? '' : '<small>' + esc(b.label) + '</small>') + '<b>' + esc(b.text) + '</b></div>';
    }).join('') + '</div>';
  }
  function resultCard(v) {
    if (v.isLocked) {
      var wn = v.winner === 'A' ? v.sideNameA : v.sideNameB;
      return UI.sectionHead('Result', UI.pill('Locked', 'gold')) + '<div class="card center stack-s"><p class="rwin">' + (v.isTie ? '<b>Tie</b> · each side won one set · games ' : '<b>' + esc(wn) + ' won</b> · games ') + v.gamesA + ' – ' + v.gamesB + '</p>' + blocksHtml(v.blocks) +
        '<p class="muted small">' + esc(v.perspectiveNote) + '. Green = set won, red = set lost. The result is final and cannot be edited; it counts in every player\'s statistics.</p></div>';
    }
    if (v.canSubmit) {
      var row = function (i) { return '<div class="setrow"><span class="muted small">Result ' + (i + 1) + (i ? ' (optional)' : '') + '</span><input class="input" type="number" inputmode="numeric" min="0" max="99" name="a' + i + '" aria-label="Result ' + (i + 1) + ', ' + esc(v.sideNameA) + ' games"' + (i ? '' : ' required') + '><b>–</b><input class="input" type="number" inputmode="numeric" min="0" max="99" name="b' + i + '" aria-label="Result ' + (i + 1) + ', ' + esc(v.sideNameB) + ' games"' + (i ? '' : ' required') + '></div>'; };
      return UI.sectionHead('Submit the result') + '<form class="card stack-s" data-form="match-result"><input type="hidden" name="id" value="' + esc(v.id) + '">' +
        '<div class="setrow head"><span></span><span>' + esc(v.sideNameA) + '</span><span></span><span>' + esc(v.sideNameB) + '</span></div>' + row(0) + row(1) + row(2) +
        '<p class="muted small">Games won in each set. One set each is a tie: nobody wins or loses. Once submitted the result is locked and updates everyone\'s statistics.</p><button class="btn" type="submit">Submit and lock result</button></form>';
    }
    if (v.status === 'ACTIVE') return UI.banner('All players are set. The result can be submitted on the match day.');
    return UI.banner('The result can be submitted once every place is filled.');
  }
  function manageCard(v) {
    if (!v.canManage && !v.canDelete) return '';
    return '<details class="card"><summary>Manage this match</summary><div class="stack-s mt-s">' +
      (v.canManage ? '<form class="stack-s" data-form="match-edit"><input type="hidden" name="id" value="' + esc(v.id) + '"><div class="form-grid">' +
        '<label class="field"><span>Date</span><input class="input" type="date" name="date" required value="' + esc(v.date) + '"></label>' +
        '<label class="field"><span>Time</span><input class="input" type="time" name="time" required value="' + esc(v.time) + '"></label>' +
        '<label class="field full"><span>Court</span><select class="input" name="courtId">' + courtOptions(v.courtId) + '</select></label></div><button class="btn ghost" type="submit">Save changes</button></form>' : '') +
      (v.canDelete ? '<button type="button" class="btn danger" data-act="match-delete" data-id="' + esc(v.id) + '">Delete match</button>' : '') + '</div></details>';
  }
  function detail(id) {
    var v = view(id);
    if (!v) return UI.back(canMatches() ? '#/matches' : '#/games', canMatches() ? 'Matches' : 'My games') + UI.empty('Match not found', 'It may have been cancelled by its creator.');
    var cls = v.status === 'COMPLETED' ? 'ok' : v.status === 'ACTIVE' ? 'gold' : '';
    return '<div class="stack match-page">' + UI.back(canMatches() ? '#/matches' : '#/games', canMatches() ? 'Matches' : 'My games') +
      '<div class="row between wrap"><div><h1>' + esc(v.dayLabel) + '</h1><p class="muted">' + esc(v.timeLabel) + ' · ' + esc(v.court) + ' · ' + esc(v.typeLabel) + ' · created by ' + chipInline(v.creator) + '</p></div>' + UI.pill(v.statusLabel, cls) + '</div>' +
      '<div class="card mcard">' + courtHtml(v) + '</div>' +
      (v.canJoin ? '<div class="row"><button type="button" class="btn" data-act="match-add" data-id="' + esc(v.id) + '" data-pid="' + esc(uid()) + '" data-side="">Join this match</button><span class="muted small">Or tap an open place on the court. Your name fills it for you.</span></div>' : '') +
      (v.mySide ? '<p class="muted small">You play as ' + esc(v.mySide === 'A' ? v.sideNameA : v.sideNameB) + '.</p>' : '') +
      (v.isLocked ? '' : shareCard(v)) + resultCard(v) + manageCard(v) + '</div>';
  }
  function chipInline(p) { return '<button type="button" class="linklike" data-act="profile" data-id="' + esc(p.id) + '">' + esc(p.name) + '</button>'; }

  A['match-slot'] = function (el) {
    var side = el.dataset.side;
    if (el.dataset.id === '_draft') {
      var dv = draftView(), used = dv.teamA.concat(dv.teamB).filter(Boolean).map(function (p) { return p.id; });
      openPicker({ title: 'Add to ' + (side === 'A' ? dv.sideNameA : dv.sideNameB), matchId: '', exclude: used, onPick: function (p) {
        if (p.id === uid()) { draft.side = side; draft[side] = draft[side].slice(0, (draft.type === 'INDIVIDUAL' ? 1 : 2) - 1); }      // the creator puts himself on this side
        else if (draft[side].length + (draft.side === side ? 1 : 0) < (draft.type === 'INDIVIDUAL' ? 1 : 2)) draft[side] = draft[side].concat([p]);
        refreshPreview();
      } });
      return;
    }
    var v = view(el.dataset.id); if (!v) return;
    if (v.canManage) {
      openPicker({ title: 'Add to ' + (side === 'A' ? v.sideNameA : v.sideNameB), matchId: v.id, exclude: [], onPick: function (p) { addToMatch(v.id, p.id, side); } });
      return;
    }
    addToMatch(v.id, uid(), side);                                   // a registered player taps an open place: his name fills it
  };
  function addToMatch(id, pid, side) {
    var mine = pid === uid();
    if (mine && UI.askNotify) UI.askNotify();                       // the first time: allow notifications so a full match reaches the phone
    var call = mine ? S.act('joinPlayerMatch', { id: id, side: side || '' }) : S.act('assignMatchPlayer', { id: id, playerId: pid, side: side });
    return call.then(function (r) { if (!r.ok) { UI.toast(r.error, true); return; } if (mine) UI.toast('You are in. Your name fills the place.'); UI.render(true); });
  }
  A['match-join'] = function (el) { addToMatch(el.dataset.id, uid(), ''); };
  A['match-add'] = function (el) { addToMatch(el.dataset.id, el.dataset.pid, el.dataset.side); };
  A['match-leave'] = function (el) {
    var slot = el.closest('.mslot'); if (slot) slot.classList.add('leaving');
    if (el.dataset.id === '_draft') {
      setTimeout(function () {
        if (el.dataset.pid === uid()) draft.side = ''; else { draft.A = draft.A.filter(function (x) { return x.id !== el.dataset.pid; }); draft.B = draft.B.filter(function (x) { return x.id !== el.dataset.pid; }); }
        refreshPreview();
      }, slot ? 220 : 0);
      return;
    }
    setTimeout(function () {
      S.act('leavePlayerMatch', { id: el.dataset.id, playerId: el.dataset.pid }).then(function (r) { if (!r.ok) UI.toast(r.error, true); UI.render(true); });
    }, slot ? 230 : 0);
  };
  A['match-copy'] = function () {
    var inp = document.getElementById('match-link'); if (!inp) return;
    var done = function () { UI.toast('Link copied.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, function () { inp.select(); document.execCommand && document.execCommand('copy'); done(); });
    else { inp.select(); try { document.execCommand('copy'); } catch (e) { /* ignore */ } done(); }
  };
  A['match-share'] = function (el) {
    if (navigator.share) navigator.share({ title: el.dataset.title, text: el.dataset.text }).catch(function () { /* cancelled */ });
    else A['match-copy']();
  };
  A['match-delete'] = function (el) {
    if (!window.confirm('Delete this match?')) return;
    S.act('deletePlayerMatch', { id: el.dataset.id }).then(function (r) { if (!r.ok) UI.toast(r.error, true); else { UI.toast('Match deleted.'); UI.go('#/matches'); } });
  };
  F['match-edit'] = function (form, d) {
    return S.act('updatePlayerMatch', { id: d.id, date: d.date, time: d.time, courtId: d.courtId }).then(function (r) { if (!r.ok) UI.toast(r.error, true); else { UI.toast('Match updated.'); UI.render(true); } });
  };
  F['match-result'] = function (form, d) {
    var sets = [];
    for (var i = 0; i < 3; i++) { if (d['a' + i] !== '' && d['a' + i] != null || d['b' + i] !== '' && d['b' + i] != null) sets.push([d['a' + i], d['b' + i]]); }
    if (!window.confirm('Submit this result? It is locked afterwards and cannot be edited.')) return;
    return S.act('submitMatchResult', { id: d.id, sets: sets }).then(function (r) { if (!r.ok) UI.toast(r.error, true); else { UI.toast('Result submitted and locked.'); UI.render(true); } });
  };

  /* ---------------------------------------------------------------- listings: the same card on the dashboard, the Matches page and History */
  function matchCard(v) {
    var cls = v.status === 'COMPLETED' ? 'ok' : v.status === 'ACTIVE' ? 'gold' : '';
    var tone = function (k) { return !v.isLocked || !v.winner ? '' : v.winner === k ? 'win' : 'loss'; };
    var side = function (k, list) {
      return '<div class="mside ' + k.toLowerCase() + ' ' + tone(k) + '"><small class="mlab">' + esc(k === 'A' ? v.sideNameA : v.sideNameB) + (v.winner === k ? ' &#127942;' : '') + '</small>' +
        list.map(function (p) { return chip(p, tone(k)); }).join('') + '</div>';
    };
    return '<article class="card mrow"><div class="row between wrap"><span class="rank-pill">' + esc(E.shortDay(v.date)) + ' · ' + esc(v.timeLabel) + ' · ' + esc(v.court) + '</span>' +
      '<span class="row">' + UI.pill(v.typeLabel) + UI.pill(v.statusLabel, cls) + '</span></div>' +
      '<div class="mvs">' + side('A', v.teamA) + '<div class="mmid">' + (v.isLocked ? blocksHtml(v.blocks, true) : '<b class="vs">vs</b>') + '</div>' + side('B', v.teamB) + '</div>' +
      '<div class="row between mfoot"><span class="muted small">' + (v.isLocked ? (v.isTie ? 'Tie · no winner' : 'Winner ' + esc(v.winner === 'A' ? v.sideNameA : v.sideNameB)) : v.status === 'OPEN' ? '<b class="spots">' + (v.size * 2 - v.players) + ' open spot' + (v.size * 2 - v.players === 1 ? '' : 's') + '</b>' : 'Ready to play') + '</span>' +
      '<span class="row">' + (v.canJoin ? '<button type="button" class="btn small" data-act="match-join" data-id="' + esc(v.id) + '">Join</button>' : '') + '<a class="small" href="#/match/' + esc(v.id) + '">Match details &rsaquo;</a></span></div></article>';
  }
  /** Match statistics: exactly these six figures, nothing else. */
  function statTiles(st) {
    return '<div class="stats">' + tile('Matches', st.totalMatches) + tile('Wins', st.wins) + tile('Losses', st.losses) + tile('Ties', st.ties || 0) + tile('Sets won', st.setsWon || 0) + tile('Sets lost', st.setsLost || 0) + tile('Win rate', (st.winRate || 0) + '%') + '</div>';
  }
  function playerSummary(p) {
    return '<div class="card stack-s"><div class="row">' + pav(p, 'big') + '<div class="grow"><h3><button type="button" class="linklike" data-act="profile" data-id="' + esc(p.id) + '">' + esc(p.name) + '</button></h3><p class="muted small">Match statistics</p></div>' +
      '<a class="btn ghost small" href="#/matches?p=' + esc(p.id) + '">History</a></div>' + ((E.playerById(S.state, p.id) || {}).statsHidden ? '<p class="muted small">This player keeps their statistics private.</p>' : statTiles(p.stats)) + '</div>';
  }

  /* ---------------------------------------------------------------- filters under "Match status": date (single or range), win / lose, player. They combine and update the list as you type. */
  var flt = { mode: 'range', from: '', to: '', result: '', q: '' }, fltKey = '', listCtx = { status: '', pid: '', mine: false, type: '' };
  function fltOpen() { var k = (location.hash || '').split('?')[0]; if (k !== fltKey) { fltKey = k; flt = { mode: 'range', from: '', to: '', result: '', q: '' }; } }
  function fltActive() { return !!(flt.from || flt.to || flt.result || flt.q); }
  function fltOpts() {
    var f = flt.from, t = flt.mode === 'single' ? flt.from : flt.to;
    if (f && t && f > t) { var x = f; f = t; t = x; }
    return { q: flt.q, from: f, to: t, result: flt.result };
  }
  function seg(act, cur, items) { return '<div class="seg" role="group">' + items.map(function (x) { return '<button type="button" data-act="' + act + '" data-v="' + x[0] + '" aria-pressed="' + (cur === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>'; }
  function dateInput(k, label) { return '<label class="field"><span>' + label + '</span><input class="input" type="date" value="' + esc(flt[k]) + '" data-input="match-flt" data-change="match-flt" data-k="' + k + '" aria-label="' + label + '"></label>'; }
  function fltPanel(withPlayerBox) {
    return '<section class="mflt card" id="mflt" aria-label="Match filters">' +
      '<div class="mflt-grid">' +
      '<div class="mflt-col"><b class="mflt-h">By date</b>' + seg('match-flt-mode', flt.mode, [['single', 'Single date'], ['range', 'Range']]) +
        (flt.mode === 'single' ? dateInput('from', 'Date') : '<div class="mflt-dates">' + dateInput('from', 'From') + dateInput('to', 'To') + '</div>') + '</div>' +
      '<div class="mflt-col"><b class="mflt-h">By status</b>' + seg('match-flt-res', flt.result, [['', 'All'], ['WIN', 'Win'], ['LOSS', 'Lose'], ['TIE', 'Tie']]) + '</div>' +
      (withPlayerBox ? '<div class="mflt-col"><b class="mflt-h">By players</b><input class="input" type="search" id="match-search" value="' + esc(flt.q) + '" placeholder="Search by player name" data-input="match-flt" data-k="q" autocomplete="off" aria-label="Show matches involving this player"></div>' : '') +
      '</div><div class="row between mflt-foot"><span class="muted small" id="mflt-count" aria-live="polite"></span><button type="button" class="btn ghost small" data-act="match-flt-clear"' + (fltActive() ? '' : ' hidden') + '>Clear filters</button></div></section>';
  }
  function renderList() {
    var c = listCtx, o = Object.assign(fltOpts(), { status: c.status, type: c.type, playerId: c.pid || (c.mine ? uid() : '') });
    var list = E.playerMatchesList(S.state, me(), o), people = !c.pid && o.q ? E.matchPlayerSearch(S.state, o.q).slice(0, 3) : [];
    var filtered = fltActive();
    return { count: list.length, html: (people.length ? people.map(playerSummary).join('') : '') +
      (list.length ? '<div class="stack-s">' + list.map(matchCard).join('') + '</div>' :
        UI.empty(filtered || c.pid ? 'No matches found' : 'No matches yet', filtered ? 'Try other dates, another result or another name.' : c.type === 'INDIVIDUAL' ? 'One-on-one matches appear here. Create a Match and choose Singles.' : 'Create the first match and invite your friends.', filtered ? '' : '<a class="btn" href="#/match/new">Create Match</a>')) };
  }
  function refreshList() {
    var box = document.getElementById('match-list'); if (!box) return;
    var r = renderList(), n = document.getElementById('mflt-count');
    box.innerHTML = (listCtx.pid && listCtx.head ? listCtx.head : '') + r.html;
    if (n) n.textContent = r.count + (r.count === 1 ? ' match' : ' matches');
    var clr = document.querySelector('[data-act="match-flt-clear"]'); if (clr) clr.hidden = !fltActive();
  }
  function refreshPanel() { var el = document.getElementById('mflt'); if (!el) return; el.outerHTML = fltPanel(!listCtx.pid); refreshList(); }
  UI.inputs['match-flt'] = C['match-flt'] = function (el) { flt[el.dataset.k] = el.dataset.k === 'q' ? el.value.trim() : el.value; refreshList(); };
  A['match-flt-res'] = function (el) { flt.result = el.dataset.v; refreshPanel(); };
  A['match-flt-mode'] = function (el) { flt.mode = el.dataset.v; if (flt.mode === 'single') flt.to = ''; refreshPanel(); };
  A['match-flt-clear'] = function () { flt = { mode: flt.mode, from: '', to: '', result: '', q: '' }; refreshPanel(); };

  V.matches = function () {
    draft = null; fltOpen();
    var q = UI.route.query, status = ['open', 'active', 'completed', 'mine'].indexOf(q.s) >= 0 ? q.s : 'all', pid = q.p || '';
    var who = pid ? E.playerById(S.state, pid) : null;
    var tabs = [['all', 'All'], ['open', 'Open'], ['active', 'Active'], ['completed', 'Played'], ['mine', 'Mine']];
    var bar = '<div class="stack-s"><b class="mflt-h">Match status</b><nav class="st-tabs" aria-label="Match status">' + tabs.map(function (t) { return '<a href="#/matches' + (t[0] === 'all' ? '' : '?s=' + t[0]) + '"' + (status === t[0] ? ' aria-selected="true"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav></div>';
    var stat = status === 'mine' || status === 'all' ? '' : status === 'completed' ? 'COMPLETED' : status.toUpperCase();
    var head = who ? playerSummary(Object.assign({}, circleInfo(who), { stats: E.playerMatchStats(S.state, who.id) })) : '';
    listCtx = { status: stat, pid: pid, mine: status === 'mine', type: '', head: head };
    var r = renderList();
    return '<div class="stack"><div class="row between wrap"><div>' + (status === 'open' ? '<h1>Open matches</h1><p class="muted">Matches with a free spot. Tap Join to take your place.</p>' : '<h1>Matches</h1><p class="muted">Every match played at ' + esc(E.BRAND) + '. Filter by date, result or player.</p>') + '</div><a class="btn" href="#/match/new">Create Match</a></div>' +
      (who ? '<div class="row between wrap"><h2>' + UI.pn(who) + '</h2><a class="btn ghost small" href="#/matches">Clear</a></div>' : bar) +
      fltPanel(!who).replace('id="mflt-count" aria-live="polite">', 'id="mflt-count" aria-live="polite">' + r.count + (r.count === 1 ? ' match' : ' matches')) +
      '<div id="match-list" class="stack">' + head + r.html + '</div></div>';
  };
  function circleInfo(p) { return { id: p.id, name: E.fullName(p), initials: E.initials(p), photoUrl: p.photoUrl || '' }; }

  /** History > Individual Matches: every one-on-one match (date, court, both players with pictures, result blocks, winner green / loser red), with the same filters. */
  UI.individualMatchesTab = function () {
    fltOpen(); listCtx = { status: '', pid: '', mine: false, type: 'INDIVIDUAL' };
    var r = renderList();
    return UI.sectionHead('Individual matches') + fltPanel(true).replace('id="mflt-count" aria-live="polite">', 'id="mflt-count" aria-live="polite">' + r.count + (r.count === 1 ? ' match' : ' matches')) + '<div id="match-list" class="stack">' + r.html + '</div>';
  };

  /* ---------------------------------------------------------------- dashboard section + button */
  /** v26g: only organizers who have the setting on get Create Match / Show Matches. */
  function canMatches() { return !!S.session && E.accessFor(S.state, S.session.userId).canCreateMatch; }
  UI.createMatchButton = function () { if (!canMatches()) return ''; return '<span class="dash-actions"><a class="btn create-match" href="#/match/new">Create Match</a><a class="btn ghost show-matches" href="#/matches?s=open">View Matches</a></span>'; };
  /** Match statistics (created matches only) and ONE game: the active game, else the last completed one. View All opens the full list.
   *  26dd: `beside` = the "This tournament" card, shown in the same row. */
  UI.matchDashboardSection = function (userId, beside) {
    var st = E.playerMatchStats(S.state, userId), d = E.dashboardMatch(S.state, userId, me());
    return '<div class="d-pair">' + (beside || '') + UI.dashScope('Match statistics', 'Matches set up outside tournaments and leagues.', st, 'Matches your organizer sets up outside tournaments and leagues are counted here.') + '</div>' + (!st.totalMatches && !d.match && !d.openCount ? '' :
      UI.sectionHead(d.kind === 'ACTIVE' ? 'Active game' : 'Last game', d.total && canMatches() ? '<a class="btn ghost small" href="#/matches?s=mine">View All</a>' : '') +
      (d.match ? '<div class="stack-s">' + matchCard(d.match) + '</div>' : '<p class="muted small">Matches your organizer sets up for you appear here.' + (canMatches() ? ' <a href="#/match/new">Create Match</a>' : '') + '</p>') +
      (d.kind !== 'ACTIVE' && d.openCount && canMatches() ? '<p class="muted small">' + d.openCount + ' of your matches ' + (d.openCount === 1 ? 'is' : 'are') + ' waiting for players. <a href="#/matches?s=mine">View All</a></p>' : ''));
  };

  /* ---------------------------------------------------------------- invited people: Create Account / Sign in pages show the match they came for */
  function pendingMatch() { try { var r = sessionStorage.getItem('padel_return') || ''; var m = /^#\/match\/([\w-]+)$/.exec(r); return m ? m[1] : ''; } catch (e) { return ''; } }
  UI.inviteBanner = function (where) {
    var id = pendingMatch(); if (!id) return '';
    setTimeout(function () {
      S.matchInvite(id).then(function (r) {
        var box = document.getElementById('invite-banner'); if (!box) return;
        if (!r || !r.ok) { box.innerHTML = '<b>You were invited to a match.</b> ' + esc((r && r.error) || 'Sign in to open it.'); return; }
        var i = r.invite;
        box.innerHTML = '<b>' + esc(i.creator) + ' invited you to a ' + esc(i.typeLabel.toLowerCase()) + ' match</b><br>' + esc(i.dayLabel) + ' · ' + esc(i.timeLabel) + ' · ' + esc(i.court) + ' · ' + (i.openPlaces ? i.openPlaces + ' open place' + (i.openPlaces === 1 ? '' : 's') : 'full') +
          '<br><span class="muted small">' + (where === 'register' ? 'Create your account, sign in, and you land on the match to take your place. <a href="#/login">Already have an account? Sign in</a>' : 'Sign in to take your place. <a href="#/register">No account yet? Create one</a>') + '</span>';
      });
    }, 0);
    return '<div class="banner invite" id="invite-banner">You were invited to a match…</div>';
  };
})();
