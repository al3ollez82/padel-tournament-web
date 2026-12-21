/*
 * Reusable player profile popup. One component for every module:
 *   UI.openProfile(playerId)  - opens the popup (enrollment search, organizer lists, anywhere)
 *   UI.profileLink(player)    - a name that opens the popup when tapped
 * The popup shows name, phone, gender, level, preferred side, statistics and tournaments, a
 * "Contact on WhatsApp" button, and for organizers the Edit user / Delete user buttons.
 * It lives outside the page container, so live updates re-rendering the page never close it.
 */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, A = UI.acts, F = UI.forms;

  var host = null, lastFocus = null, current = null;   // current = { id, profile, mode: 'view' | 'edit' | 'confirm' }

  function ensureHost() {
    if (host && document.body.contains(host)) return host;
    host = document.createElement('div');
    host.id = 'modal-host';
    document.body.appendChild(host);
    return host;
  }
  function close() {
    if (host) host.innerHTML = '';
    document.body.classList.remove('modal-open');
    current = null;
    if (lastFocus && document.body.contains(lastFocus)) { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
  }
  function show(inner, label) {
    ensureHost().innerHTML = '<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(label) + '">' +
      '<button class="modal-x" data-act="modal-close" aria-label="Close">&times;</button>' + inner + '</div></div>';
    document.body.classList.add('modal-open');
    var first = host.querySelector('[data-autofocus]') || host.querySelector('.modal-x');
    if (first) first.focus();
  }
  function tile(label, value) { return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>'; }

  function viewHtml(p) {
    var hid = p.hidden || {}, priv = '<span class="muted">Private</span>';      // 26dc: what this player has not switched on for other players
    var wa = hid.whatsapp ? '<button class="btn wa block" disabled>WhatsApp contact is switched off by this player</button>' : p.whatsappUrl
      ? '<a class="btn wa block" id="wa-btn" href="' + esc(p.whatsappUrl) + '" target="_blank" rel="noopener noreferrer">Contact on WhatsApp</a>'
      : '<button class="btn wa block" disabled>No valid phone number for WhatsApp</button>';
    var st = p.stats, ach = p.achievements || { titles: 0, plateTitles: 0, bestRoundLabel: '' };
    return '<div class="row">' + UI.avatar({ id: p.id, photoUrl: p.photoUrl, firstName: p.firstName, lastName: p.lastName }, 'big') + '<div><h2>' + (p.role ? UI.markForRole(p.role) : UI.orgMark(p.id)) + esc(p.name) + UI.nameBadges(p.id) + '</h2>' +
      (p.username ? '<p class="muted small">@' + esc(p.username) + (p.role && p.role !== 'player' ? ' · ' + esc(p.role) : '') + '</p>' : '') + '</div></div>' +
      '<div class="mt">' + UI.kv('Phone', hid.phone ? priv : !p.phone ? 'Not provided' : hid.whatsapp ? esc(p.phone) : UI.phoneWa(p.phone, p.name)) +
      (p.email !== undefined ? UI.kv('Email', hid.email ? priv : esc(p.email || 'Not provided')) : '') + UI.kv('Ranking', p.ranking ? '#' + esc(p.ranking) : 'Not ranked') + UI.kv('Residency', p.isJvtResident ? 'JVT Resident' : 'Non-JVT Resident') + UI.kv('Gender', esc(p.genderLabel || 'Not set')) + UI.kv('Level', esc(p.levelLabel)) +
      UI.kv('Preferred side', esc(p.preferredSideLabel || 'Not set')) + (p.address !== undefined ? UI.kv('Address', esc(p.address || 'Not provided')) : '') + '</div>' +
      '<div class="stack-s mt">' + wa + '</div>' +
      (hid.stats ? '<h3 class="mt">Statistics</h3><p class="muted small">This player keeps their statistics, achievements and tournaments private.</p>' :
      '<h3 class="mt">Career statistics</h3>' + UI.statTiles(st) +
      '<h3 class="mt">Achievements</h3><div class="stats ach">' + [tile('Times champion', ach.titles), tile('Plate champion', ach.plateTitles), tile('Gold medals', UI.badgeOf(p.id).gold), tile('Silver medals', UI.badgeOf(p.id).silver), tile('Bronze medals', UI.badgeOf(p.id).bronze), tile('Reigning champion', UI.badgeOf(p.id).crown ? '\uD83D\uDC51 Crown' : 'No'), tile('Best round', ach.bestRoundLabel || 'Not yet')].join('') + '</div>' +
      '<h3 class="mt">Tournaments participated</h3>' + (p.tournaments.length
        ? '<div class="card flat">' + p.tournaments.map(function (t) {
            return '<div class="pick" style="cursor:default"><span class="grow"><b>' + esc(t.name) + '</b><br><span class="muted small">' + esc(t.typeLabel) + ' · ' + esc(t.levelLabel) + ' · ' + esc(E.shortDay(t.date)) + '</span></span>' + UI.pill(t.status) + '</div>';
          }).join('') + '</div>'
        : '<p class="muted small">No tournaments yet.</p>')) +
      (p.canManage ? '<div class="row wrap mt"><button class="btn" data-act="user-edit">Edit user</button>' + (p.canDelete ? '<button class="btn danger" data-act="user-delete">Delete user</button>' : '') + '</div>' : '');
  }
  function editHtml(p) {
    var gender = UI.options(E.GENDERS.map(function (g) { return [g, E.GENDER_LABEL[g]]; }), p.gender);
    var side = UI.sideOptions(p.preferredSide);
    return '<h2>Edit user</h2><p class="muted small">Changes apply everywhere straight away. The role and password are not changed here.</p>' +
      '<form class="form-grid" data-form="user-edit"><input type="hidden" name="userId" value="' + esc(p.id) + '">' +
      '<label class="field"><span>First name</span><input class="input" name="firstName" required data-autofocus value="' + esc(p.firstName) + '"></label>' +
      '<label class="field"><span>Last name</span><input class="input" name="lastName" required value="' + esc(p.lastName) + '"></label>' +
      '<label class="field"><span>Phone</span><input class="input" name="phone" type="tel" required value="' + esc(p.phone) + '"></label>' +
      '<label class="field"><span>Gender</span><select class="input" name="gender">' + gender + '</select></label>' +
      '<label class="field"><span>Skill level</span>' + UI.levelSelect('level', p.level) + '</label>' +
      '<label class="field"><span>Preferred side</span><select class="input" name="preferredSide">' + side + '</select></label>' +
      '<label class="field full"><span>Address</span><input class="input" name="address" required value="' + esc(p.address || '') + '"></label>' +
      '<label class="field"><span>Ranking (1 = best, empty = unranked)</span><input class="input" name="ranking" type="number" min="1" step="1" inputmode="numeric" value="' + esc(p.ranking || '') + '"></label>' +
      '<div class="field full"><span>JVT resident</span><label class="row"><span class="switch"><input type="checkbox" name="is_jvt_resident"' + (p.isJvtResident ? ' checked' : '') + '><i></i></span><span class="muted small">Residents get the full app. Non-JVT players see the Dashboard, History, their tournaments, My Games and Settings, and the organizer enrolls them.</span></label></div>' +
      '<div class="row wrap full"><button class="btn" type="submit">Save changes</button><button class="btn ghost" type="button" data-act="user-back">Cancel</button></div></form>';
  }
  function confirmHtml(p) {
    return '<h2>Delete ' + esc(p.name) + '?</h2>' +
      '<p>This permanently removes the account and every trace of it: tournament entries, pairs, group places and matches. A partner left on their own becomes a single entry again. This cannot be undone.</p>' +
      '<div class="row wrap mt"><button class="btn danger" data-act="user-delete-yes" data-autofocus>Yes, delete user</button><button class="btn ghost" data-act="user-back">Cancel</button></div>';
  }
  function render() {
    if (!current) return;
    var p = current.profile;
    show(current.mode === 'edit' ? editHtml(p) : current.mode === 'confirm' ? confirmHtml(p) : viewHtml(p), p.name);
  }

  UI.openProfile = function (id) {
    if (!id) return;
    if (!current) lastFocus = document.activeElement;
    show('<div class="loading">Loading profile…</div>', 'Loading profile');
    current = { id: id, profile: null, mode: 'view' };
    S.profile(id).then(function (r) {
      if (!current || current.id !== id) return;
      if (!r.ok) { close(); UI.toast(r.error || 'Could not load the profile.', true); return; }
      current.profile = r.profile; render();
    });
  };
  /** A player's name as a button that opens the popup. */
  UI.profileLink = function (p, label) {
    return UI.orgMark(p.id) + '<button type="button" class="linklike" data-act="profile" data-id="' + esc(p.id) + '" aria-haspopup="dialog">' + esc(label || E.fullName(p)) + '</button>' + UI.nameBadges(p.id);
  };

  A.profile = function (el) { if (E.isGuestId(el.dataset.id)) return; UI.openProfile(el.dataset.id); };   // a guest typed in by name has no profile
  /** WhatsApp icon in the players list: the window is opened at once (so phones do not block it), then pointed at the chat. */
  A['wa-player'] = function (el) {
    var w = window.open('', '_blank');
    S.profile(el.dataset.id).then(function (r) {
      var url = r && r.ok && r.profile && r.profile.whatsappUrl;
      if (url) { if (w) w.location.href = url; else window.location.href = url; }
      else { if (w) w.close(); UI.toast(r && r.ok && r.profile && r.profile.hidden && r.profile.hidden.whatsapp ? 'This player has not switched on WhatsApp contact.' : 'This player has no valid phone number for WhatsApp.', true); }
    }, function () { if (w) w.close(); UI.toast('Could not open WhatsApp. Check your connection.', true); });
  };

  /* ---- Players menu: every player can browse, search and open any Player Card. Read-only: editing, deleting and password resets
   *      stay with organizers (the Edit / Delete buttons only appear for them, and the server refuses everyone else). ---- */
  /** v26l: "— JVT Resident" / "— Non-JVT Resident" next to a player's name (organizers and admins count as residents). */
  UI.residencyTag = function (p) {
    var res = E.isOrganizerRole(p.role) || E.isJvtResident(p);
    return '<span class="res-tag ' + (res ? 'jvt' : 'non') + '"><span aria-hidden="true">&mdash;</span> ' + (res ? 'JVT Resident' : 'Non-JVT Resident') + '</span>';
  };
  UI.views.players = function () {
    var s = S.state, staff = S.isOrganizer();
    var list = s.players.slice().sort(      // v26be: admins are listed like any player
      function (a, b) { return E.fullName(a).localeCompare(E.fullName(b)); });
    return '<div class="stack"><div class="row between wrap"><h1>Players</h1><span class="muted">' + list.length + ' players</span></div>' +
      '<p class="muted small">Tap a player to open the player card. The green icon shows for players who allow WhatsApp contact.</p>' +
      '<label class="field"><span class="sr">Search players</span><input class="input" type="search" placeholder="Search by name" data-input="filter-players" autocomplete="off"></label>' + UI.playerFilterBar() +
      '<div class="card flat" id="player-list">' + (list.length ? list.map(function (p) {
        return '<div class="pick pl-row" style="cursor:default" data-search="' + esc(E.fullName(p).toLowerCase()) + '"' + UI.playerAttrs(p) + '>' + UI.avatar(p, 'sm') +
          '<span class="pl-main"><b>' + UI.profileLink(p) + '</b> ' + UI.residencyTag(p) + ' ' + (p.ranking ? UI.pill('#' + p.ranking, 'gold') : '') + '<br><span class="muted small">' + esc(E.LEVEL_LABEL[p.level] || '') + (p.gender ? ', ' + esc(E.GENDER_LABEL[p.gender] || '') : '') + (p.preferredSide ? ', ' + esc(E.SIDE_LABEL[p.preferredSide] || '') + ' side' : '') + '</span></span>' +
          '<span class="pl-actions">' + (p.canWhatsapp === false ? '' : UI.waPlayerButton(p.id, E.fullName(p))) + '<button class="btn ghost small pl-open" data-act="profile" data-id="' + esc(p.id) + '">Player card</button></span></div>';
      }).join('') + '<p class="banner" id="no-match" style="display:none">No player matches that search.</p>' : '<div class="banner">No players have registered yet.</div>') + '</div></div>';
  };
  A['modal-close'] = close;
  // The backdrop is not a data-act element: the shared click handler would cancel the form submit inside the dialog.
  document.addEventListener('click', function (ev) { if (current && ev.target.classList && ev.target.classList.contains('modal-back')) close(); });
  A['user-edit'] = function () { if (current && current.profile) { current.mode = 'edit'; render(); } };
  A['user-delete'] = function () { if (current && current.profile) { current.mode = 'confirm'; render(); } };
  A['user-back'] = function () { if (current && current.profile) { current.mode = 'view'; render(); } };
  A['user-delete-yes'] = function (el) {
    if (!current || !current.profile) return;
    var id = current.id, name = current.profile.name; el.disabled = true;
    S.deleteUser(id).then(function (r) {
      if (!r.ok) { el.disabled = false; UI.toast(r.error, true); return; }
      close(); UI.toast(name + ' was deleted.'); UI.render(true);
    });
  };
  F['user-edit'] = function (form, d) {
    return S.editUser({ userId: d.userId, firstName: d.firstName, lastName: d.lastName, phone: d.phone, gender: d.gender, level: d.level, preferredSide: d.preferredSide, address: d.address, ranking: d.ranking, is_jvt_resident: d.is_jvt_resident === 'on' }).then(function (r) {
      if (!r.ok) { UI.toast(r.error, true); return; }
      UI.toast('User updated.');
      S.profile(d.userId).then(function (pr) { if (current && pr.ok) { current.profile = pr.profile; current.mode = 'view'; render(); } });
      UI.render(true);
    });
  };
  document.addEventListener('keydown', function (ev) {
    if (!current) return;
    if (ev.key === 'Escape') { close(); return; }
    if (ev.key === 'Tab' && host) {   // keep focus inside the dialog
      var f = host.querySelectorAll('a[href],button:not([disabled]),input,select,textarea');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  });
})();
