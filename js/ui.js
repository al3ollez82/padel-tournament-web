/* Shared UI helpers: escaping, small components, the bracket and the match cards. */
(function () {
  'use strict';
  var E = window.PadelEngine, S = window.PadelStore;
  var UI = (window.PadelUI = { E: E, S: S, views: {}, acts: {}, forms: {}, changes: {}, route: { path: '', parts: [], query: {} } });

  UI.esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var esc = UI.esc;
  /** v26aw: a picture address that is safe to show: http(s), a data:image picture or a blob: preview. Anything else (javascript:, vbscript:, ...) becomes ''. */
  UI.safeImg = function (u) {
    var v = String(u == null ? '' : u).trim();
    return /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]|blob:)/i.test(v) ? v : '';
  };
  /** v26aw: a link address that is safe to open: http(s) only. Anything else becomes ''. */
  UI.safeLink = function (u) {
    var v = String(u == null ? '' : u).trim();
    return /^https?:\/\//i.test(v) ? v : '';
  };

  UI.toast = function (msg, bad) {
    var host = document.getElementById('toast-host');
    if (!host) return;
    host.innerHTML = '<div class="toast in' + (bad ? ' bad' : '') + '" role="status">' + esc(msg) + '</div>';
    clearTimeout(UI._toastT);
    UI._toastT = setTimeout(function () { host.innerHTML = ''; }, bad ? 6000 : 3200);
  };
  UI.go = function (hash) { if (location.hash === hash) UI.render(true); else location.hash = hash; };
  UI.inputs = {};   // live-typing handlers, keyed by the data-input attribute
  /** Category filter chips for tournament lists. base is the page address, current the chosen category ('' = all). */
  UI.categoryFilter = function (base, current, withLeague) {
    var items = [['', 'All']].concat(E.TYPES.map(function (k) { return [k, E.TYPE_LABEL[k]]; })).concat(withLeague ? [['LEAGUE', 'League']] : []);
    return '<div class="seg chips" role="tablist" aria-label="Filter by category">' + items.map(function (x) {
      return '<a role="tab" href="' + esc(base + (x[0] ? (base.indexOf('?') >= 0 ? '&' : '?') + 'cat=' + x[0] : '')) + '" aria-selected="' + (x[0] === (current || '')) + '">' + esc(x[1]) + '</a>';
    }).join('') + '</div>';
  };
  /** Round picture for a league or tournament (its image, or the initials on gold when it has none). size: 'sm' | 'md' | 'lg'. */
  UI.circleImg = function (url, name, size) {
    var ini = String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
    return '<span class="cimg ' + (size || 'md') + '" aria-hidden="true">' + (UI.safeImg(url) ? '<img src="' + esc(UI.safeImg(url)) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<b>' + esc(ini) + '</b>') + '</span>';
  };
  /** Every league with picture and weekly day (the server sends it to everybody; demo mode derives it). */
  UI.leagueDirectory = function () { return S.state.leagueDirectory || E.leagueDirectory(S.state); };
  UI.pill = function (text, cls) { return '<span class="pill' + (cls ? ' ' + cls : '') + '">' + esc(text) + '</span>'; };
  /* ---- WhatsApp quick contact: https://wa.me/<digits>. Empty when there is no usable number. ---- */
  var WA_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12.04 2a9.9 9.9 0 0 0-8.5 14.95L2 22l5.2-1.5A9.93 9.93 0 1 0 12.04 2zm0 1.8a8.13 8.13 0 1 1-4.2 15.1l-.3-.18-3.08.9.9-3-.2-.31A8.13 8.13 0 0 1 12.04 3.8zm-3.1 3.9c-.2 0-.5.07-.76.35-.26.29-1 .98-1 2.4s1.03 2.78 1.17 2.97c.15.2 2 3.2 4.95 4.36 2.45.96 2.95.77 3.48.72.53-.05 1.72-.7 1.96-1.38.24-.68.24-1.26.17-1.38-.07-.12-.26-.2-.55-.34-.3-.15-1.72-.85-1.98-.95-.27-.1-.46-.15-.65.15-.2.29-.75.95-.92 1.14-.17.2-.34.22-.63.07-.3-.15-1.23-.45-2.34-1.44-.87-.77-1.45-1.72-1.62-2.01-.17-.3-.02-.45.13-.6.13-.13.3-.34.44-.5.14-.18.2-.3.3-.5.1-.2.05-.37-.03-.5-.07-.15-.64-1.6-.9-2.18-.23-.52-.47-.5-.65-.5h-.55z"/></svg>';
  UI.waIcon = function (phone, name) {
    var url = E.whatsappLink(phone);
    if (!url) return '';
    return '<a class="wa-ico" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" title="Chat on WhatsApp" aria-label="Chat with ' + esc(name || 'this player') + ' on WhatsApp">' + WA_SVG + '</a>';
  };
  /** WhatsApp button for a player whose number this browser does not hold (players see numbers only through the player card). */
  UI.waPlayerButton = function (id, name) {
    return '<button type="button" class="wa-ico btnish" data-act="wa-player" data-id="' + esc(id) + '" title="Chat on WhatsApp" aria-label="Chat with ' + esc(name || 'this player') + ' on WhatsApp">' + WA_SVG + '</button>';
  };
  /* ---- player filters (gender, level, preferred side): they combine with each other and with the text search ---- */
  UI.pf = { gender: '', level: '', side: '' };
  UI.playerAttrs = function (p) { return ' data-gender="' + esc(p.gender || '') + '" data-level="' + esc(E.levelKey(p.level) || p.level || '') + '" data-side="' + esc(p.preferredSide || '') + '"'; };
  UI.playerMatchesFilter = function (p) {
    var f = UI.pf;
    return (!f.gender || p.gender === f.gender) && (!f.level || (E.levelKey(p.level) || p.level) === f.level) && (!f.side || p.preferredSide === f.side);
  };
  UI.playerFilterBar = function () {
    function sel(key, label, options) {
      return '<label class="field pf-field"><span>' + esc(label) + '</span><select class="input" data-change="pf" data-key="' + key + '" aria-label="Filter by ' + esc(label.toLowerCase()) + '">' + UI.options([['', 'All']].concat(options), UI.pf[key]) + '</select></label>';
    }
    setTimeout(function () { UI.applyPlayerFilters(); }, 0);
    return '<div class="pf-bar" role="group" aria-label="Player filters">' +
      sel('gender', 'Gender', E.GENDERS.map(function (g) { return [g, E.GENDER_LABEL[g]]; })) +
      sel('level', 'Level', E.LEVELS.map(function (k) { return [k, E.LEVEL_LABEL[k]]; })) +
      sel('side', 'Preferred side', [['LEFT', 'Left'], ['RIGHT', 'Right'], ['BOTH', 'Both sides']]) + '</div>';
  };
  /** Shows or hides the rows of #player-list (search text + the three filters together). */
  UI.applyPlayerFilters = function () {
    var inp = document.querySelector('[data-input="filter-players"]'), q = inp ? inp.value.trim().toLowerCase() : '', shown = 0, f = UI.pf;
    document.querySelectorAll('#player-list [data-search]').forEach(function (row) {
      var on = (!q || row.dataset.search.indexOf(q) >= 0) && (!f.gender || row.dataset.gender === f.gender) && (!f.level || row.dataset.level === f.level) && (!f.side || row.dataset.side === f.side);
      row.style.display = on ? '' : 'none'; if (on) shown++;
    });
    var none = document.getElementById('no-match');
    if (none) none.style.display = shown ? 'none' : '';
  };
  UI.changes.pf = function (el) {
    UI.pf[el.dataset.key] = el.value;
    UI.applyPlayerFilters();
    if (UI.refreshPartnerList) UI.refreshPartnerList();
  };
  /** Phone number text followed by its WhatsApp icon. */
  UI.phoneWa = function (phone, name) {
    return phone ? '<span class="phone-wa">' + esc(phone) + UI.waIcon(phone, name) + '</span>' : '';
  };
  /** Icons for the players behind an id list (organizer screens, where phone numbers are loaded). */
  UI.waIconsFor = function (s, ids) {
    return (ids || []).map(function (id) { var p = E.playerById(s, id); return p ? UI.waIcon(p.phone, E.fullName(p)) : ''; }).join('');
  };
  /** Joins a "Join WhatsApp Group" call to action. */
  UI.waButton = function (url, label) {
    url = UI.safeLink(url);
    if (!url) return '';
    return '<a class="btn wa block" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + WA_SVG + '<span>' + esc(label || 'Join WhatsApp Group') + '</span></a>';
  };
  UI.waGroupCard = function (url) {
    if (!url) return '';
    return '<section class="card wa-group"><h3>Join Tournament WhatsApp Group</h3><p class="muted small">Get schedules, court changes and results from the organizer.</p>' + UI.waButton(url, 'Join WhatsApp Group') + '</section>';
  };
  /** Saves a base64 file on the user\'s device. */
  UI.downloadBase64 = function (filename, mime, b64) {
    var bin = atob(b64), bytes = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var blob = new Blob([bytes], { type: mime }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
  };
  UI.kv = function (k, v) { return '<div class="kv"><span>' + esc(k) + '</span><span>' + (v == null ? '' : v) + '</span></div>'; };
  UI.banner = function (text, cls) { return '<div class="banner' + (cls ? ' ' + cls : '') + '">' + esc(text) + '</div>'; };
  /** v26az: the padel mark (racket and ball) next to the wordmark, and the racket-and-ball drawing on empty pages. Decoration only. */
  UI.padelMark = function () {
    return '<svg class="pmark" viewBox="0 0 32 32" width="26" height="26" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><ellipse cx="13" cy="12" rx="8.5" ry="9"/><path d="M19 19l7 7.5"/></g><g fill="currentColor"><circle cx="10" cy="9" r="1.1"/><circle cx="14" cy="8.5" r="1.1"/><circle cx="10" cy="13" r="1.1"/><circle cx="14" cy="12.5" r="1.1"/><circle cx="17" cy="11" r="1.1"/><circle cx="12" cy="16.5" r="1.1"/></g><circle class="pmark-ball" cx="26" cy="7" r="3.6"/></svg>';
  };
  var EMPTY_ART = '<svg class="empty-art" viewBox="0 0 160 90" width="160" height="90" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.4" opacity=".55"><rect x="8" y="8" width="144" height="74" rx="4"/><path d="M80 4v82M30 8v74M130 8v74M30 45h100"/></g>' +
    '<g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><ellipse cx="58" cy="36" rx="15" ry="17" transform="rotate(-25 58 36)"/><path d="M66 50l12 16"/><ellipse cx="102" cy="36" rx="15" ry="17" transform="rotate(25 102 36)"/><path d="M94 50l-12 16"/></g><circle class="empty-ball" cx="80" cy="22" r="6"/></svg>';
  UI.empty = function (title, msg, actionHtml) {
    return '<div class="card empty">' + EMPTY_ART + '<h3>' + esc(title) + '</h3><p class="muted">' + esc(msg) + '</p>' + (actionHtml ? '<div class="mt">' + actionHtml + '</div>' : '') + '</div>';
  };
  UI.sectionHead = function (title, right) {
    return '<div class="section-head"><h2>' + esc(title) + '</h2>' + (right || '') + '</div>';
  };
  /** 26bn: links to the public legal pages (real pages outside the app, open without signing in). */
  UI.legalLinks = function () {      // 26da: every public privacy page
    return '<nav class="legal-links" aria-label="Legal"><a href="/privacy-policy">Privacy Policy</a><a href="/terms-and-conditions">Terms</a><a href="/cookie-policy">Cookies</a>' +
      '<a href="/data-protection">Data Protection</a><a href="/data-deletion">Data Deletion</a><a href="/contact-privacy">Contact privacy</a></nav>';
  };
  /**
   * 26da: the privacy notice on Create account. The acknowledgement is required (the server refuses a registration without it and stores
   * it with the document versions); club news on WhatsApp is optional and never ticked in advance.
   */
  UI.registerPrivacyFields = function () {
    var link = function (href, text) { return '<a href="' + href + '" target="_blank" rel="noopener">' + text + '</a>'; };
    return '<fieldset class="field full consent-box"><legend>Your privacy</legend>' +
      '<p class="small muted">We use your details to run tournaments, leagues and events. Other members see your name, picture, level and results, and your phone number so partners can reach you (you can hide it later under Privacy &amp; my data). Organizers see your phone and address. ' +
      'Read the ' + link('/privacy-policy', 'Privacy Policy') + ' and the ' + link('/terms-and-conditions', 'Terms and Conditions') + '.</p>' +
      '<label class="consent-row"><input type="checkbox" name="confirmAge" value="true" required> <span>I am 14 or older. <b class="small">(required)</b></span></label>' +      // 26da: Ali's rule, minimum age 14
      '<label class="consent-row"><input type="checkbox" name="acceptPrivacy" value="true" required> <span>I have read the Privacy Policy and accept the Terms and Conditions. <b class="small">(required)</b></span></label>' +
      '<label class="consent-row"><input type="checkbox" name="marketingWhatsapp" value="true"> <span>Send me club news and offers on WhatsApp. <span class="muted small">(optional; you can change this any time. Messages about the tournaments you play in are separate.)</span></span></label>' +
      '</fieldset>';
  };
  UI.back = function (href, label) { return '<p><a href="' + esc(href) + '">&larr; ' + esc(label || 'Back') + '</a></p>'; };
  /** A player's picture, or their initials when they have none. */
  UI.avatar = function (p, cls) {
    var c = 'avatar' + (cls ? ' ' + cls : ''), inner;
    if (p && UI.safeImg(p.photoUrl)) inner = '<span class="' + c + ' has-img"><img src="' + esc(UI.safeImg(p.photoUrl)) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>';
    else inner = '<span class="' + c + ' default" aria-hidden="true">' + UI.defaultAvatarSvg + '</span>';
    // v26af: the crown of the most recent tournament champion sits on the picture
    var b = p && p.id ? UI.badgeOf(p.id) : null;
    return b && b.crown ? '<span class="av-wrap" title="Current champion">' + inner + UI.crownSvg + '</span>' : inner;
  };
  UI.crownSvg = '<svg class="crown" viewBox="0 0 24 24" width="22" height="22" role="img" aria-label="Current champion"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="#f5c542" stroke="#8a6a12" stroke-width="1.2" stroke-linejoin="round"/><circle cx="3" cy="8" r="1.5" fill="#f5c542"/><circle cx="12" cy="4.5" r="1.5" fill="#f5c542"/><circle cx="21" cy="8" r="1.5" fill="#f5c542"/></svg>';
  /** v26af: badges of one player (gold / silver medals, crown, banned). The board is computed once and reused for a moment, because every name on a screen asks for it. */
  UI.badgeOf = function (id) {
    try {
      var now = Date.now();
      if (!UI._board || now - UI._boardAt > 400 || UI._boardState !== S.state) { UI._board = E.achievementBoard(S.state); UI._boardAt = now; UI._boardState = S.state; }
      var p = E.playerById(S.state, id), b = UI._board;
      return { gold: b.gold[id] || 0, silver: b.silver[id] || 0, bronze: (b.bronze || {})[id] || 0, crown: !!b.crown[id], banned: E.isBlocked(p) };
    } catch (e) { return { gold: 0, silver: 0, bronze: 0, crown: false, banned: false }; }
  };
  function medalRow(n, kind) {
    if (!n) return '';
    var icon = '<span class="medal ' + kind + '" aria-hidden="true">' + (kind === 'gold' ? '\uD83E\uDD47' : kind === 'bronze' ? '\uD83E\uDD49' : '\uD83E\uDD48') + '</span>';
    var label = n + (kind === 'gold' ? ' gold' : kind === 'bronze' ? ' bronze' : ' silver') + (n === 1 ? ' medal' : ' medals');
    return '<span class="medals ' + kind + '" title="' + label + '" aria-label="' + label + '">' + (n <= 5 ? new Array(n + 1).join(icon) : icon + '<b class="small">\u00d7' + n + '</b>') + '</span>';
  }
  /** v26af: medals and the Banned label to put next to a player's name. */
  /**
   * v26bd: organizers (and admins) carry a diamond before their name everywhere a name is shown, so players can spot them at once.
   * UI.orgMark(id) is the mark alone (HTML), UI.pn(p) / UI.pnId(id) the escaped name with its mark, UI.pt(p) the plain text version
   * (for <option>s and other text-only places), UI.teamName(s, teamId) a team's "A & B" with the marks.
   */
  UI.ORG_DIAMOND = '\ud83d\udc8e';
  UI.isOrgPlayer = function (p) { return !!p && E.isOrganizerRole(p.role); };
  UI.ORG_MARK = '<span class="org-mark" title="Organizer" aria-label="Organizer" role="img">' + UI.ORG_DIAMOND + '</span> ';
  /** v26be: admins get a large red shining diamond instead (SVG, so it is red on every phone); text-only places show the red dot + diamond. */
  UI.ADMIN_TEXT = '\ud83d\udd34\ud83d\udc8e';
  UI.ADMIN_MARK = '<span class="admin-mark" title="Admin" aria-label="Admin" role="img"><svg viewBox="0 0 24 24" width="1.35em" height="1.35em" aria-hidden="true" focusable="false"><defs><linearGradient id="adm-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8a8a"/><stop offset=".45" stop-color="#e3001b"/><stop offset="1" stop-color="#7a0010"/></linearGradient></defs><path d="M6 3h12l4 6-10 12L2 9z" fill="url(#adm-g)" stroke="#ffd0d0" stroke-width=".8"/><path d="M2 9h20M9 3 7.5 9 12 21 16.5 9 15 3" fill="none" stroke="#ffd6d6" stroke-opacity=".7" stroke-width=".7"/><path class="adm-shine" d="M8 5.2 9.6 8" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg></span> ';
  UI.markForRole = function (role) { return role === 'admin' ? UI.ADMIN_MARK : E.isOrganizerRole(role) ? UI.ORG_MARK : ''; };
  UI.orgMark = function (id) { var p = E.playerById(S.state, id); return p ? UI.markForRole(p.role) : ''; };
  UI.markText = function (p) { return !p ? '' : p.role === 'admin' ? UI.ADMIN_TEXT + ' ' : E.isOrganizerRole(p.role) ? UI.ORG_DIAMOND + ' ' : ''; };
  UI.pn = function (p) { return p ? (UI.isOrgPlayer(p) ? UI.orgMark(p.id) : '') + esc(E.fullName(p)) : ''; };
  UI.ptId = function (id) { return UI.pt(E.playerById(S.state, id)); };
  UI.teamText = function (s, teamId) { var team = E.teamById(s, teamId); return team && team.playerIds.length ? team.playerIds.map(function (id) { return UI.pt(E.playerById(s, id)); }).filter(Boolean).join(' & ') || E.teamName(s, teamId) : E.teamName(s, teamId); };
  /** Text versions of the engine's E.sideName / E.teamShortName with the organizer diamond (the callers escape them). */
  UI.sideName = function (s, m, side) { var names = E.sidePlayers(s, m, side).map(function (id) { return UI.pt(E.playerById(s, id)); }).filter(Boolean); return names.length ? names.join(' & ') : 'TBD'; };
  UI.teamShort = function (s, teamId) {
    var team = E.teamById(s, teamId); if (!team) return E.teamShortName(s, teamId);
    var names = team.playerIds.map(function (id) { var p = E.playerById(s, id); return p ? UI.markText(p) + E.shortName(p) : null; }).filter(Boolean);
    return names.length ? names.join(' / ') : 'TBD';
  };
  UI.pnId = function (id) { return UI.pn(E.playerById(S.state, id)); };
  UI.pt = function (p) { return p ? UI.markText(p) + E.fullName(p) : ''; };
  UI.teamName = function (s, teamId) {
    var team = E.teamById(s, teamId);
    if (!team || !team.playerIds.some(function (id) { return UI.isOrgPlayer(E.playerById(s, id)); })) return esc(E.teamName(s, teamId));
    return team.playerIds.map(function (id) { var p = E.playerById(s, id); return p ? UI.pn(p) : ''; }).filter(Boolean).join(' &amp; ');
  };
  UI.nameBadges = function (id) {
    if (!id || (E.isGuestId && E.isGuestId(id))) return '';
    var b = UI.badgeOf(id);
    return (b.gold ? ' ' + medalRow(b.gold, 'gold') : '') + (b.silver ? ' ' + medalRow(b.silver, 'silver') : '') + (b.bronze ? ' ' + medalRow(b.bronze, 'bronze') : '') + (b.banned ? ' <span class="banned-tag">Banned</span>' : '');
  };
  /** Default avatar: a neutral head-and-shoulders silhouette in the brand gold. */
  UI.defaultAvatarSvg = '<svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true"><circle cx="24" cy="18" r="8" fill="currentColor"/><path d="M8 42c1.5-9 8-14 16-14s14.5 5 16 14z" fill="currentColor"/></svg>';
  // a picture that fails to load falls back to the default avatar
  document.addEventListener('error', function (ev) {
    var img = ev.target;
    if (!img || img.tagName !== 'IMG' || !img.closest) return;
    if (img.classList.contains('timg') && img.src !== UI.defaultBanner) { img.src = UI.defaultBanner; return; }
    var av = img.closest('.avatar.has-img');
    if (av) { av.classList.remove('has-img'); av.classList.add('default'); av.innerHTML = UI.defaultAvatarSvg; }
  }, true);
  /** Default tournament picture: a floodlit court in gold lines (used until the organizer adds a photo). */
  UI.defaultBanner = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 300" preserveAspectRatio="xMidYMid slice"><defs><radialGradient id="g" cx=".5" cy="0" r=".9"><stop offset="0" stop-color="#d4af37" stop-opacity=".45"/><stop offset=".55" stop-color="#7a5a0f" stop-opacity=".15"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs><rect width="800" height="300" fill="#0b0b0b"/><rect width="800" height="300" fill="url(#g)"/><g fill="none" stroke="#d4af37" stroke-opacity=".28" stroke-width="1.5"><path d="M120 300 L290 130 H510 L680 300Z"/><path d="M205 215 H595"/><path d="M400 130 V300"/><path d="M215 300 L320 130M585 300 L480 130"/></g></svg>');
  /**
   * Tournament banner: the organizer picture (or the default court) under a dark fade with a gold tint.
   * Optional inner HTML (name, badges) sits on top of it.
   */
  UI.tournamentImage = function (t, cls, inner) {
    if (!t) return '';
    return '<div class="tbanner' + (cls ? ' ' + cls : '') + '"><img class="timg" src="' + esc(UI.safeImg(t.imageUrl) || UI.defaultBanner) + '" alt="' + (inner ? '' : esc(t.name)) + '" loading="lazy" referrerpolicy="no-referrer">' +
      (inner ? '<div class="tb-in">' + inner + '</div>' : '') + '</div>';
  };

  /* ---- picture picker: JPG/PNG, shrunk in the browser, kept in a hidden field until the form is saved ---- */
  UI.readImage = function (file, maxPx, quality) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('Choose a picture.')); return; }
      if (['image/jpeg', 'image/png', 'image/webp'].indexOf(file.type) < 0) { reject(new Error('Use a JPG or PNG picture.')); return; }
      if (file.size > 12 * 1024 * 1024) { reject(new Error('That picture is too large. Choose one under 12 MB.')); return; }
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('Could not read that picture.')); };
      fr.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('That file is not a valid picture.')); };
        img.onload = function () {
          var k = Math.min(1, maxPx / Math.max(img.width, img.height));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, c.width, c.height);       // PNG transparency becomes the dark canvas colour
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', quality || 0.85));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  };
  /**
   * name = the form field that carries the new picture (a data URL) ; the field name + 'Clear' is '1' when the
   * picture was removed. current = the picture that is saved now (shown as the preview).
   */
  UI.imagePicker = function (name, current, label, hint, shape) {
    return '<div class="field full picker ' + (shape || 'wide') + '" data-picker="' + esc(name) + '"><span>' + esc(label) + '</span>' +
      '<div class="picker-row"><div class="picker-prev">' + (UI.safeImg(current) ? '<img src="' + esc(UI.safeImg(current)) + '" alt="" referrerpolicy="no-referrer">' : '<em>No picture</em>') + '</div>' +
      '<div class="stack-s grow"><input class="input" type="file" accept="image/jpeg,image/png" data-change="pick-image" data-name="' + esc(name) + '" data-max="' + (shape === 'round' ? 480 : 1100) + '" aria-label="' + esc(label) + '">' +
      '<button type="button" class="btn ghost small" data-act="image-clear" data-name="' + esc(name) + '"' + (current ? '' : ' style="display:none"') + '>Remove picture</button>' +
      '<p class="muted small">' + esc(hint || 'JPG or PNG.') + '</p></div></div>' +
      '<input type="hidden" name="' + esc(name) + '" value=""><input type="hidden" name="' + esc(name) + 'Clear" value=""></div>';
  };
  UI.changes['pick-image'] = function (el) {
    var box = el.closest('[data-picker]'), name = el.dataset.name;
    if (!el.files || !el.files[0]) return;
    UI.readImage(el.files[0], Number(el.dataset.max) || 1100).then(function (url) {
      box.querySelector('input[name="' + name + '"]').value = url;
      box.querySelector('input[name="' + name + 'Clear"]').value = '';
      box.querySelector('.picker-prev').innerHTML = '<img src="' + esc(UI.safeImg(url)) + '" alt="Preview">';
      var b = box.querySelector('[data-act=image-clear]'); if (b) b.style.display = '';
    }, function (err) { el.value = ''; UI.toast(err.message, true); });
  };
  UI.acts['image-clear'] = function (el) {
    var box = el.closest('[data-picker]'), name = el.dataset.name;
    box.querySelector('input[name="' + name + '"]').value = '';
    box.querySelector('input[name="' + name + 'Clear"]').value = '1';
    box.querySelector('.picker-prev').innerHTML = '<em>No picture</em>';
    var f = box.querySelector('input[type=file]'); if (f) f.value = '';
    el.style.display = 'none';
  };
  /** What the form saves for a picker: undefined = unchanged, '' = removed, otherwise the new data URL. */
  UI.pickedImage = function (d, name) { return d[name] ? d[name] : d[name + 'Clear'] === '1' ? '' : undefined; };

  UI.tabs = function (base, tabs, current) {
    return '<div class="seg" role="tablist">' + tabs.map(function (t) {
      return '<a role="tab" href="' + esc(base + '?tab=' + t[0]) + '" aria-selected="' + (t[0] === current) + '">' + esc(t[1]) + '</a>';
    }).join('') + '</div>';
  };
  UI.options = function (list, selected) {
    return list.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(selected) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('');
  };
  /** Level dropdown + a description that follows the selection. `blank` adds a "Choose…" first option. */
  UI.levelSelect = function (name, sel, o) {
    o = o || {};
    var list = o.tournament ? E.SKILL_LEVELS : E.LEVELS;
    return '<select class="input" name="' + esc(name) + '"' + (o.required ? ' required' : '') + ' data-change="level-desc" aria-describedby="' + esc(name) + '-desc">' +
      (o.blank ? '<option value="">Choose…</option>' : '') + UI.options(list.map(function (l) { return [l, E.LEVEL_LABEL[l]]; }), sel) + '</select>' +
      '<small class="level-desc muted" id="' + esc(name) + '-desc" aria-live="polite">' + esc(E.LEVEL_DESC[sel] || '') + '</small>';
  };
  UI.changes['level-desc'] = function (el) {
    var box = el.closest('.field') || el.parentNode, d = box && box.querySelector('.level-desc');
    if (d) d.textContent = E.LEVEL_DESC[el.value] || '';
  };
  /** Preferred side radios: Left, Right, Both sides. */
  UI.sideChoices = function (name, sel) {
    return E.SIDES.map(function (k, i) {
      return '<label class="choice"><input type="radio" name="' + esc(name) + '" value="' + k + '"' + (sel === k ? ' checked' : '') + (i === 0 ? ' required' : '') + '><span>' + esc(E.SIDE_CHOICE_LABEL[k]) + '</span></label>';
    }).join('');
  };
  UI.sideOptions = function (sel) { return UI.options(E.SIDES.map(function (k) { return [k, E.SIDE_CHOICE_LABEL[k]]; }), sel); };
  /** Instagram logo link for the top menu. The address comes from js/config.js (instagramUrl); nothing is shown without one. */
  UI.instagramUrl = function () {
    var u = String((window.PADEL_CONFIG && window.PADEL_CONFIG.instagramUrl) || '').trim();
    return /^https:\/\/(www\.)?instagram\.com\/\S+$/i.test(u) ? u : '';
  };
  UI.instagramLink = function () {
    var u = UI.instagramUrl();
    if (!u) return '';
    return '<a class="nav-ico" href="' + esc(UI.safeLink(u)) + '" target="_blank" rel="noopener noreferrer" title="Instagram" aria-label="Our Instagram page (opens in a new tab)">' +
      '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="1" fill="currentColor" stroke="none"/></svg></a>';
  };
  UI.levelOptions = function (sel) { return UI.options(E.LEVELS.map(function (l) { return [l, E.LEVEL_LABEL[l]]; }), sel); };
  /** Tournament skill level: Beginner, Intermediate, Advanced or Open Level (any player may join). */
  UI.skillOptions = function (sel) { return UI.options(E.SKILL_LEVELS.map(function (l) { return [l, E.LEVEL_LABEL[l]]; }), sel); };
  UI.courtOptions = function (s, sel, blank) {
    var list = s.courts.map(function (c) { return [c.id, c.name]; });
    if (blank) list.unshift(['', blank]);
    return UI.options(list, sel);
  };
  UI.stageProgress = function (t) {
    return E.STAGE_LABEL[t.stage];
  };
  UI.timeAgo = function (iso) {
    if (!iso) return '';
    var d = new Date(iso); if (isNaN(d)) return '';
    var mins = Math.round((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return 'now';
    if (mins < 60) return mins + ' min ago';
    var h = Math.round(mins / 60); if (h < 24) return h + ' h ago';
    var days = Math.round(h / 24); if (days < 7) return days + ' d ago';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };

  /* ---- standings (Group Stage, pairs) ---- */
  UI.standingsTable = function (s, groupId, myTeamId, showThrough) {
    var rows = E.standings(s, groupId);
    var g = E.groupById(s, groupId);
    var plan = showThrough ? E.drawPlan(s, g.tournamentId) : null;
    var kinds = plan ? plan.kinds : [];
    function zoneOf(id) { return plan && !plan.individual ? (plan.zones.MAIN.indexOf(id) >= 0 ? 'MAIN' : plan.zones.PLATE.indexOf(id) >= 0 ? 'PLATE' : '') : ''; }
    return '<div class="table-wrap"><table class="tbl"><thead><tr><th class="pos">#</th><th>Pair</th><th title="Matches played">MP</th><th title="Wins">W</th><th title="Ties">T</th><th title="Losses">L</th><th title="Games won">GW</th><th title="Games lost">GL</th><th title="Game difference (won - lost)">+/-</th><th title="Match points: win 3, draw 1">Pts</th>' + UI.lastRankHead(E.tournamentById(s, g.tournamentId)) + '</tr></thead><tbody>' +
      rows.map(function (r, i) {
        var diff = E.standingDiff(r);
        return '<tr' + (r.teamId === myTeamId ? ' class="me"' : '') + '><td class="pos">' + (i + 1) + '</td><td class="team">' +
          esc(UI.teamShort(s, r.teamId)) + (zoneOf(r.teamId) && kinds.indexOf(zoneOf(r.teamId)) >= 0 ? ' ' + UI.pill(E.DRAW_LABEL[zoneOf(r.teamId)], zoneOf(r.teamId) === 'MAIN' ? 'gold' : '') : '') +
          '</td><td>' + r.played + '</td><td>' + r.wins + '</td><td>' + r.ties + '</td><td>' + r.losses + '</td><td>' + r.gamesWon + '</td><td>' + r.gamesLost + '</td><td>' +
          (diff > 0 ? '+' + diff : diff) + '</td><td class="pts">' + E.standingPoints(r) + '</td><td>' + UI.lastRankCell(E.tournamentById(s, g.tournamentId), r) + '</tr>';
      }).join('') + '</tbody></table></div><p class="legend">' + (E.rankingTypeOf(E.tournamentById(s, g.tournamentId)) === 'POINTS_MARGIN_AVG' ? 'Ranked by Pts, then G/M (games won per match), then +/- AVG (+/- divided by matches played), then games won, then the head-to-head result.' : 'Ranked by Pts, then G/M (games per match), then games won, then the head-to-head result.') + '</p>' + UI.rankingNote(E.tournamentById(s, g.tournamentId));
  };

  /** v26as: the last column of a group table: G/M (games per match) for the older types, +/- AVG for Points -> Goal Margin -> +/- Average. */
  UI.lastRankHead = function (t) { return E.rankingTypeOf(t) === 'POINTS_MARGIN_AVG' ? '<th title="Games per match: games won / matches played">G/M</th><th title="+/- Average: total +/- divided by matches played">+/- AVG</th>' : '<th title="Games per match: games won / matches played">G/M</th>'; };
  UI.lastRankCell = function (t, r) { var g = '<td>' + (r.gamesPerMatch || 0).toFixed(2) + '</td>'; return E.rankingTypeOf(t) === 'POINTS_MARGIN_AVG' ? g + '<td>' + (E.marginAverage(E.standingDiff(r), r.played) || 0).toFixed(2) + '</td>' : g; };

  /* ---- v26al: Overall Ranking: every team of every group in one table (the master ranking for the knockout brackets) ---- */
  UI.overallTable = function (s, tid, myTeamId) {
    var t = E.tournamentById(s, tid), rows = E.overallRanking(s, tid);
    if (!rows.length) return UI.banner('The Overall Ranking appears once the groups have teams.');
    var done = E.isGroupStageComplete(s, tid), plan = E.drawPlan(s, tid), kinds = plan ? plan.kinds : [];
    var special = E.isSpecialFormat(t), group = E.qualSeedingOf(t) === 'GROUP', avgType = E.rankingTypeOf(t) === 'POINTS_MARGIN_AVG';
    if (group) rows = E.groupSeedRows(s, tid);          // v26ar: Group Ranking = 1st Group A, 2nd Group A, 1st Group B ...
    var mapped = !!(t && t.bracketMap && Object.keys(E.bracketMapOf(t)).length);
    function zoneOf(id) { return plan && !plan.individual ? (plan.zones.MAIN.indexOf(id) >= 0 ? 'MAIN' : plan.zones.PLATE.indexOf(id) >= 0 ? 'PLATE' : '') : ''; }
    return (done ? '' : '<p class="banner">Provisional: the ranking is final once every group match has a result.</p>') +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th class="pos">' + (group ? 'Seed' : 'Rank') + '</th><th>Team</th><th>Group</th><th title="Matches played">MP</th><th title="Wins">W</th><th title="Draws">D</th><th title="Losses">L</th><th title="Match points: win 3, draw 1">Pts</th>' + (avgType ? '<th title="G/M: games won per match (games won / matches played)">G/M</th><th title="+/- Average: total +/- / matches played">+/- AVG</th><th title="Total games won">GW</th>' : '<th title="Games per match: games won / matches played">G/M</th><th title="Total games won">GW</th>') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        var z = special ? '' : group ? zoneOf(r.teamId) : mapped && done ? zoneOf(r.teamId) : (r.rank <= E.MAIN_DRAW_SIZE ? 'MAIN' : 'PLATE');      // v26am: Top 8 = Main Draw, everybody else = Plate Draw
        return '<tr' + (r.teamId === myTeamId ? ' class="me"' : '') + '><td class="pos">' + (group ? esc(r.seedLabel) : r.rank) + '</td><td class="team">' + esc(UI.teamShort(s, r.teamId)) +
          (z ? ' ' + UI.pill(E.DRAW_LABEL[z], z === 'MAIN' ? 'gold' : '') : '') + (r.rankOverride ? ' <span class="pill" title="The organizer fixed this rank (special exception)">Fixed rank</span>' : '') + '</td><td>' + esc(r.group) + '</td><td>' + r.played + '</td><td>' + r.wins + '</td><td>' + r.ties + '</td><td>' + r.losses + '</td><td class="pts">' + r.matchPoints + '</td>' + (avgType ? '<td>' + r.gamesPerMatch.toFixed(2) + '</td><td>' + (r.marginAverage || 0).toFixed(2) + '</td><td>' + r.gamesWon + '</td>' : '<td>' + r.gamesPerMatch.toFixed(2) + '</td><td>' + r.gamesWon + '</td>') + '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="legend">Ranked by the tournament ranking rules: ' + esc(E.RANKING_HELP[E.rankingTypeOf ? E.rankingTypeOf(t) : 'STANDARD'] || '') + (special ? ' The pool brackets are built by hand from the group results.' : group ? ' Group Ranking: seeded by place inside each group (1st Group A, 2nd Group A, 1st Group B ...). The top half of every group plays the Main Draw, the rest the Plate Draw.' : ' The Top ' + E.MAIN_DRAW_SIZE + ' teams qualify for the Main Draw, all other teams play the Plate Draw. The knockout brackets are seeded from this table.') + '</p>';
  };

  /* ---- Americano group ranking: points, then difference (no 'won' column) ---- */
  UI.unitWord = function (t) { return t && t.scoringMode === 'GAMES' ? 'games' : 'points'; };
  /**
   * v26o: the group stars. GREEN = top 50% of the group (Main Draw spot), YELLOW = bottom 50% (Plate Draw spot). Provisional until the group is finished.
   */
  UI.star = function (kind, final) {
    if (kind !== 'GREEN' && kind !== 'YELLOW') return '';
    var label = (kind === 'GREEN' ? 'Green star: top 50% of the group, Main Draw' : 'Yellow star: bottom 50% of the group, Plate Draw') + (final ? '' : ' (provisional until the group is finished)');
    return '<span class="star star-' + (kind === 'GREEN' ? 'green' : 'yellow') + (final ? '' : ' prov') + '" role="img" aria-label="' + esc(label) + '" title="' + esc(label) + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.2l3.1 6.3 6.9 1-5 4.9 1.2 6.9L12 18.1 5.8 21.3 7 14.4 2 9.5l6.9-1z"/></svg></span>';
  };
  /** The star of one player inside his group ('' while the group has no result yet). */
  UI.playerStar = function (s, groupId, playerId) {
    var r = E.americanoGroupStars(s, groupId).filter(function (x) { return x.playerId === playerId; })[0];
    return r ? UI.star(r.star, r.final) : '';
  };
  UI.starLegend = function (t) {
    if (t && E.drawMethodOf(t) === 'TOP2') return '<p class="legend star-legend">' + UI.star('GREEN', true) + ' top 2 of the group \u2192 Top 8, choose a partner for the Main Draw &nbsp; ' + UI.star('YELLOW', true) + ' the others \u2192 Plate Draw unless chosen as a partner &nbsp; <span class="muted">Stars are provisional (lighter) until every match of the group is saved.</span></p>';
    return '<p class="legend star-legend">' + UI.star('GREEN', true) + ' top 50% of the group \u2192 Main Draw &nbsp; ' + UI.star('YELLOW', true) + ' bottom 50% \u2192 Plate Draw &nbsp; <span class="muted">Stars are provisional (lighter) until every match of the group is saved.</span></p>';
  };
  /** v26w: one line under a ranking table saying how it is ranked. */
  UI.rankingNote = function (t) {
    var k = E.rankingTypeOf(t);
    return '<p class="legend">Ranking: <b>' + esc(E.RANKING_LABEL[k]) + '</b>. Equal? Head-to-head, then a draw.</p>';
  };
  /** v26aq: Qualification Draw Seeding Method. */
  UI.qualSeedingPicker = function (t) {
    var cur = E.qualSeedingOf(t);
    return '<fieldset class="field full ranking-pick only-gs"><legend>Qualification Draw Seeding Method</legend>' + E.QUAL_SEEDINGS.map(function (k) {
      return '<label class="choice big"><input type="radio" name="qualSeeding" value="' + k + '"' + (k === cur ? ' checked' : '') + '><span><b>' + esc(E.QUAL_SEEDING_LABEL[k]) + '</b><small>' + esc(E.QUAL_SEEDING_HELP[k]) + '</small></span></label>';
    }).join('') + '<p class="muted small">Can be changed until a bracket is confirmed or a knockout match has started; the Overall Ranking, bracket map and draft brackets follow the new method.</p></fieldset>';
  };
  /** v26ap: Knockout Stage Match Configuration: sets, Match Tiebreak and its target for every knockout stage. */
  UI.koFormatPicker = function (t) {
    var stages = ['ROUND32', 'ROUND16', 'QUARTER', 'SEMI', 'FINAL'];
    return '<fieldset class="field full ko-format-pick only-gs"><legend>Knockout Stage Match Configuration</legend>' +
      '<p class="muted small">Choose the match format of every knockout stage. With an even number of sets, a level result (1-1) is decided by a Match Tiebreak: first to the target, win by 2, no cap. Matches that are not played yet use the new format at once.</p>' +
      stages.map(function (st) {
        var f = E.koFormatOf(t, st), n = 'kf_' + st;
        return '<div class="ko-format-row"><b>' + esc(E.MATCH_STAGE_LABEL[st]) + '</b>' +
          '<select class="input" name="' + n + '_sets" aria-label="' + esc(E.MATCH_STAGE_LABEL[st]) + ' sets">' + [1, 2, 3, 4, 5].map(function (k) { return '<option value="' + k + '"' + (k === f.sets ? ' selected' : '') + '>' + (k === 1 ? '1 Set' : k + ' Sets') + '</option>'; }).join('') + '</select>' +
          '<label class="row small"><input type="checkbox" name="' + n + '_tb"' + (f.tiebreak ? ' checked' : '') + '> Match Tiebreak</label>' +
          '<label class="row small">to <input class="input num" type="number" min="3" max="30" name="' + n + '_target" value="' + f.target + '"></label></div>';
      }).join('') + '<p class="muted small">Round of 64 and Round of 128 use 1 Set. A one-set stage has no tiebreak; an even number of sets always has one.</p></fieldset>';
  };
  /** v26w: the Ranking Type dropdown with the explanation of every option underneath. */
  UI.rankingTypePicker = function (current, name) {
    name = name || 'rankingType';
    return '<fieldset class="field full ranking-pick not-mini"><legend>Ranking Type</legend>' +
      E.RANKING_TYPES.map(function (k) {
        return '<label class="choice big"><input type="radio" name="' + name + '" value="' + k + '"' + (k === current ? ' checked' : '') + '><span><b>' + esc(E.RANKING_LABEL[k]) + '</b><small>' + esc(E.RANKING_HELP[k]) + '</small></span></label>';
      }).join('') + '<p class="muted small">The tables recalculate by themselves when you change the ranking type.</p></fieldset>';
  };
  UI.americanoTable = function (s, groupId, myId) {
    var g = E.groupById(s, groupId), t = g && E.tournamentById(s, g.tournamentId);
    var rows = E.americanoGroupStars(s, groupId);
    if (!rows.length) return '<div class="banner">No players in this group yet.</div>';
    var unit = UI.unitWord(t), anyStar = rows.some(function (r) { return r.star; });
    return '<div class="table-wrap"><table class="tbl"><thead><tr><th class="pos">#</th><th>Player</th>' +
      '<th title="Matches played">MP</th><th title="Matches won">W</th><th title="Matches lost">L</th><th title="Matches tied">T</th>' +
      '<th title="Match points: win 3, tie 1">Pts</th><th title="Games/points won">GW</th><th title="Games/points lost">GL</th><th title="Difference (won - lost)">+/-</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var diff = r.difference > 0 ? '+' + r.difference : '' + r.difference;
        return '<tr' + (r.playerId === myId ? ' class="me"' : '') + '><td class="pos">' + r.rank + '</td><td class="team">' + UI.star(r.star, r.final) + ' ' + UI.pn(E.playerById(s, r.playerId)) + '</td>' +
          '<td>' + r.played + '</td><td>' + r.wins + '</td><td>' + r.losses + '</td><td>' + r.ties + '</td><td class="pts">' + r.matchPoints + '</td><td>' + r.gamesWon + '</td><td>' + r.gamesLost + '</td><td>' + diff + '</td></tr>';
      }).join('') + '</tbody></table></div>' + (anyStar ? UI.starLegend(t) : '') +
      '<p class="legend">MP matches played \u00b7 W win \u00b7 L lose \u00b7 T tie \u00b7 Pts match points (win ' + E.WIN_POINTS + ', tie ' + E.TIE_POINTS + ') \u00b7 GW / GL ' + unit + ' won / lost \u00b7 +/- difference.</p>' + UI.rankingNote(t);
  };
  /** The ranking table that fits the tournament type. */
  UI.groupTable = function (s, g, myId, myTeamId, showThrough) {
    var t = E.tournamentById(s, g.tournamentId);
    return E.isAmericano(t) ? UI.americanoTable(s, g.id, myId) : UI.standingsTable(s, g.id, myTeamId, showThrough);
  };
  /** Same ranking as plain rows, for the player dashboard. */
  UI.rankingRows = function (rows, unit) {
    return '<div class="table-wrap"><table class="tbl"><thead><tr><th class="pos">#</th><th>' + 'Name' + '</th><th title="Matches played">MP</th><th title="Wins">W</th><th title="Losses">L</th><th title="Ties">T</th><th title="Points collected">Pts</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr' + (r.isMe ? ' class="me"' : '') + '><td class="pos">' + r.rank + '</td><td class="team">' + (E.playerById(S.state, r.id) ? UI.pnId(r.id) : E.teamById(S.state, r.id) ? UI.teamName(S.state, r.id) : esc(r.name)) + '</td><td>' + r.played + '</td><td>' + r.wins + '</td><td>' + r.losses + '</td><td>' + r.ties + '</td><td class="pts">' + r.points + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  };

  /* ---- matches ---- */
  UI.statusPill = function (m) {
    var st = E.matchStatus(m);
    if (st === 'LIVE') return '<span class="pill live"><i class="blink"></i>Live</span>';
    if (st === 'FINISHED') return UI.pill('Finished', 'ok');
    return UI.pill('Not started');
  };
  UI.matchInfo = function (s, m) {
    var bits = [];
    if (m.stage === 'GROUP') { var g = E.groupById(s, m.groupId); bits.push((g ? g.name : 'Group') + (m.round ? ' · Round ' + m.round : '')); }
    else bits.push((m.draw ? E.drawLabelT(E.tournamentById(s, m.tournamentId), m.draw) + ' · ' : '') + E.MATCH_STAGE_LABEL[m.stage]);
    bits.push(m.courtId ? E.courtName(s, m.courtId) : 'Court to be set');
    if (m.date) bits.push(E.longDay(m.date) + (m.time ? ' at ' + m.time : ''));
    return bits.map(function (b) { return '<span>' + esc(b) + '</span>'; }).join('');
  };
  /** One match. opts: { myId: player id to highlight, editable: organizer controls }. */
  UI.matchRow = function (s, m, opts) {
    opts = opts || {};
    var side = E.winningSide(m);
    var mine = opts.myId && E.matchHasPlayer(s, m, opts.myId);
    var outcome = mine ? E.outcomeForPlayer(s, m, opts.myId) : null;
    var tag = outcome ? (outcome === 'WIN' ? UI.pill('Win', 'ok') : outcome === 'LOSS' ? UI.pill('Loss', 'bad') : UI.pill('Tie')) : '';
    var live = E.matchStatus(m) === 'LIVE';
    return '<div class="match' + (mine ? ' mine' : '') + (live ? ' is-live' : '') + '" data-match="' + esc(m.id) + '">' +
      '<div class="side' + (side === 'home' ? ' win' : '') + '">' + esc(UI.sideName(s, m, 'home')) + '</div>' +
      '<div class="score' + (E.hasScore(m) ? '' : ' is-vs') + '">' + esc(E.scoreLine(m)) + '</div>' +
      '<div class="side away' + (side === 'away' ? ' win' : '') + '">' + esc(UI.sideName(s, m, 'away')) + '</div>' +
      '<div class="info">' + UI.statusPill(m) + UI.matchInfo(s, m) + (tag ? '<span>' + tag + '</span>' : '') + '</div>' +
      (opts.editable ? UI.matchEditor(s, m) : '') + '</div>';
  };
  /** Organizer controls: court, date, time, live score and finish. */
  /**
   * v26p: the one score-entry layout for league, Americano and knockout matches.
   * Team 1 name, its score box, a separator line, the Team 2 score box, Team 2 name. On a phone it is stacked top to bottom; on a wide screen
   * it stays on one line as before (CSS .score-stack). homeInput / awayInput are ready-made <input> strings.
   */
  UI.scoreStack = function (homeName, homeInput, awayInput, awayName) {
    return '<div class="score-stack"><span class="ss-name ss-home">' + esc(homeName) + '</span>' + homeInput + '<span class="ss-sep" aria-hidden="true"></span>' + awayInput + '<span class="ss-name ss-away">' + esc(awayName) + '</span></div>';
  };
  /** v26ap: set by set entry for a knockout stage played in sets: Set 1, Set 2 ... and, only when the sets are level, the Match Tiebreak. */
  UI.setEntry = function (s, m, f) {
    var sc = E.setScoresOf(m) || { sets: [], tb: null }, maxReg = f.tiebreak && f.sets % 2 === 1 ? f.sets - 1 : f.sets, id = esc(m.id);
    function box(name, v, label) { return '<input class="input num" type="number" min="0" step="1" inputmode="numeric" name="' + name + '" value="' + (v == null ? '' : v) + '" data-input="set-entry" aria-label="' + esc(label) + '">'; }
    var rows = '';
    for (var i = 1; i <= maxReg; i++) { var z = sc.sets[i - 1] || []; rows += '<div class="set-row"><b>Set ' + i + '</b>' + box('s' + i + 'h', z[0], 'Set ' + i + ' ' + UI.sideName(s, m, 'home')) + '<span class="ss-sep" aria-hidden="true"></span>' + box('s' + i + 'a', z[1], 'Set ' + i + ' ' + UI.sideName(s, m, 'away')) + '</div>'; }
    var tb = sc.tb;
    rows += '<div class="set-row tb-row"' + (tb ? '' : ' hidden') + '><b>Match Tiebreak (Race to ' + f.target + ')</b>' + box('tbh', tb ? tb[0] : '', 'Match Tiebreak ' + UI.sideName(s, m, 'home')) + '<span class="ss-sep" aria-hidden="true"></span>' + box('tba', tb ? tb[1] : '', 'Match Tiebreak ' + UI.sideName(s, m, 'away')) + '</div>';
    return '<div class="full set-entry" data-max="' + maxReg + '" data-sets="' + f.sets + '" data-tb="' + (f.tiebreak ? 1 : 0) + '"><p class="muted small">' + esc(E.MATCH_STAGE_LABEL[m.stage]) + ': ' + esc(E.koFormatText(f)) + '.</p>' +
      '<div class="set-head"><span></span><span>' + esc(UI.sideName(s, m, 'home')) + '</span><span></span><span>' + esc(UI.sideName(s, m, 'away')) + '</span></div>' + rows + '</div>';
  };
  UI.inputs['set-entry'] = function (el) {
    var box = el.closest('.set-entry'); if (!box) return;
    var max = Number(box.dataset.max), a = 0, b = 0, filled = 0, need = Number(box.dataset.sets) % 2 === 0 ? Number(box.dataset.sets) / 2 + 1 : (Number(box.dataset.sets) + 1) / 2;
    for (var i = 1; i <= max; i++) {
      var h = box.querySelector('[name=s' + i + 'h]').value, w = box.querySelector('[name=s' + i + 'a]').value;
      if (h === '' || w === '') break;
      filled++; if (Number(h) > Number(w)) a++; else if (Number(w) > Number(h)) b++;
      if (a === need || b === need) break;
    }
    var level = filled === max && a === b && (box.dataset.tb === '1' || Number(box.dataset.sets) % 2 === 0), row = box.querySelector('.tb-row');
    if (row) { row.hidden = !level; if (!level) row.querySelectorAll('input').forEach(function (x) { x.value = ''; }); }
  };
  UI.matchEditor = function (s, m) {
    var ready = E.isReady(m), st = E.matchStatus(m), id = esc(m.id);
    var t = E.tournamentById(s, m.tournamentId);
    var cap = E.isAmericano(t) && m.stage === 'GROUP' ? '<p class="muted small full">' + esc(E.scoringLabel(t)) + '. A finished match adds up to exactly ' + t.scoringTarget + '.</p>' : '';
    var fmt = ready ? E.matchFormat(s, m) : null;
    var score = ready && fmt ? UI.setEntry(s, m, fmt) : ready
      ? '<div class="full">' + UI.scoreStack(UI.sideName(s, m, 'home'),
          '<input id="h' + id + '" class="input num" type="number" min="0" step="1" inputmode="numeric" name="home" value="' + (m.homeScore == null ? '' : m.homeScore) + '" aria-label="' + esc(UI.sideName(s, m, 'home')) + ' score">',
          '<input id="a' + id + '" class="input num" type="number" min="0" step="1" inputmode="numeric" name="away" value="' + (m.awayScore == null ? '' : m.awayScore) + '" aria-label="' + esc(UI.sideName(s, m, 'away')) + ' score">',
          UI.sideName(s, m, 'away')) + '</div>'
      : '<div class="muted small full">Scores open when both sides are known.</div>';
    return '<form class="editor" data-form="match" autocomplete="off"><input type="hidden" name="matchId" value="' + id + '">' + score +
      '<div><label>Court</label><select class="input" name="court">' + UI.courtOptions(s, m.courtId, 'Unassigned') + '</select></div>' +
      '<div><label>Date</label><input class="input" type="date" name="date" value="' + esc(m.date) + '"></div>' +
      '<div><label>Start</label><input class="input" type="time" name="time" value="' + esc(m.time) + '"></div>' + cap +
      '<div class="btns">' +
      '<button class="btn small ghost" type="submit" name="mode" value="details">Save court &amp; time</button>' +
      (ready && st !== 'FINISHED' ? '<button class="btn small live-ctl" type="submit" name="mode" value="live">' + (st === 'LIVE' ? 'Update live score' : 'Start match') + '</button>' : '') +
      (ready && st !== 'FINISHED' ? '<button type="button" class="btn small ghost live-ctl" data-act="bump" data-id="' + id + '" data-side="home">+1 home</button><button type="button" class="btn small ghost live-ctl" data-act="bump" data-id="' + id + '" data-side="away">+1 away</button>' : '') +
      (ready ? '<button class="btn small gold" type="submit" name="mode" value="finish">' + (st === 'FINISHED' ? 'Correct result' : 'Finish match') + '</button>' : '') +
      '</div></form>';
  };

  /* ---- bracket, drawn like court lines: quarter finals, semi finals, final, champion ---- */
  UI.bracket = function (s, tid, myTeamId, kind) {
    var stages = E.KO_STAGES.filter(function (st) { return E.matchesOfStage(s, tid, st, kind).length; });
    if (!stages.length) return '';
    function tie(m) {
      var w = E.winnerId(m), bye = E.isBye(m);
      function line(teamId, score, isBye) {
        var cls = 't' + (w && w === teamId ? ' win' : '') + (!teamId ? ' tbd' : '');
        return '<div class="' + cls + '"><span>' + esc(teamId ? UI.teamShort(s, teamId) : isBye ? 'Bye' : 'To be decided') + '</span><b>' + (score == null ? '' : score) + '</b></div>';
      }
      var mine = myTeamId && E.matchInvolves(m, myTeamId);
      var live = E.isLive(m);
      return '<div class="tie' + (mine ? ' mine' : '') + (bye ? ' bye' : '') + (live ? ' is-live' : '') + '" data-match="' + esc(m.id) + '">' + line(m.homeTeamId, m.homeScore, bye && !m.homeTeamId) + line(m.awayTeamId, m.awayScore, bye && !m.awayTeamId) +
        '<div class="foot">' + (bye ? 'Moves straight through' : (live ? '<i class="blink"></i> Live · ' : '') + esc(E.courtName(s, m.courtId)) + (m.time ? ' at ' + esc(m.time) : '')) + '</div></div>';
    }
    var champ = E.drawChampionId(s, tid, kind || 'MAIN');
    return '<div class="bracket-wrap"><div class="bracket">' + stages.map(function (st) {
      var ms = E.matchesOfStage(s, tid, st, kind);
      var inner;
      if (st === 'FINAL') inner = ms.map(tie).join('');
      else {
        var pairs = [];
        for (var i = 0; i < ms.length; i += 2) pairs.push('<div class="pair">' + tie(ms[i]) + (ms[i + 1] ? tie(ms[i + 1]) : '') + '</div>');
        inner = pairs.join('');
      }
      return '<div class="round' + (st === 'FINAL' ? ' final' : '') + '"><h4>' + esc(E.MATCH_STAGE_LABEL[st]) + '</h4><div class="ties">' + inner + '</div></div>';
    }).join('') +
      '<div class="round champ"><h4>Champion</h4><div class="ties"><div class="tie champion' + (champ ? ' crowned' : '') + '"><div class="t' + (champ ? ' win' : ' tbd') + '"><span>' + esc(champ ? UI.teamShort(s, champ) : 'To be decided') + '</span><b>' + (champ ? '&#9733;' : '') + '</b></div></div></div></div>' +
      '</div></div>';
  };
  /** The Main Draw and the Plate Draw brackets of a tournament, each with a heading. */
  /** v26am: Main / Plate knockout selector (same look as the group selector). Returns { html, kind }. */
  UI.drawSelector = function (s, tid, kinds) {
    kinds = (kinds || ['MAIN', 'PLATE']).slice();
    var tt = E.tournamentById(s, tid), special = E.isSpecialFormat(tt);
    var q = UI.route.query, cur = kinds.indexOf(q.kd) >= 0 ? q.kd : kinds[0];
    if (kinds.length < 2) return { html: '', kind: cur, kinds: kinds };
    var hrefOf = function (k) {
      var c = Object.assign({}, UI.route.query); c.kd = k;
      return '#/' + UI.route.parts.join('/') + '?' + Object.keys(c).map(function (x) { return encodeURIComponent(x) + '=' + encodeURIComponent(c[x]); }).join('&');
    };
    var html = '<nav class="lg-tabs am-groupbar ko-selector" role="tablist" aria-label="Knockout draw">' + kinds.map(function (k) {
      var ms = E.drawMatches(s, tid, k).filter(function (m) { return !E.isBye(m); }), played = ms.filter(E.isPlayed).length, on = k === cur;
      return '<a role="tab" class="lg-tab' + (on ? ' on' : '') + (ms.length && played === ms.length ? ' done' : '') + '" aria-selected="' + on + '" href="' + esc(hrefOf(k)) + '">' + esc(special ? E.drawLabelT(tt, k) : k === 'MAIN' ? 'Main Knockout Draw' : 'Plate Knockout Draw') + '<small>' + (ms.length ? played + '/' + ms.length : 'not drawn') + '</small></a>';
    }).join('') + '</nav>';
    return { html: html, kind: cur, kinds: kinds };
  };
  /** v26am: the fixtures of one knockout draw, round by round. opts.editable(m) decides which rows can be edited. */
  UI.koFixtures = function (s, tid, kind, opts) {
    opts = opts || {};
    return E.KO_STAGES.map(function (st) {
      var ms = E.matchesOfStage(s, tid, st, kind).filter(function (m) { return !E.isBye(m); });
      return ms.length ? '<h3 style="margin:14px 0 8px">' + esc(E.drawLabelT(E.tournamentById(s, tid), kind) + ' · ' + E.MATCH_STAGE_LABEL[st]) + '</h3><div class="muted small" style="margin:-4px 0 8px">' + esc(E.koFormatText(E.koFormatOf(E.tournamentById(s, tid), st))) + '</div><div class="card flat">' + ms.map(function (m) { return UI.matchRow(s, m, { editable: !!(opts.editable && opts.editable(m)), myId: opts.myId }) + (opts.locked && E.isPlayed(m) ? '<div class="muted small ko-lock">🔒 Result locked. Contact the Tournament Organizer to correct it.</div>' : ''); }).join('') + '</div>' : '';
    }).join('');
  };
  var POOLS = ['POOL1', 'POOL2'];
  UI.brackets = function (s, tid, myTeamId, empty, onlyKind) {
    var tt = E.tournamentById(s, tid), all = E.isSpecialFormat(tt) ? ['POOL1', 'POOL2', 'MAIN', 'PLATE'] : ['MAIN', 'PLATE'];
    var out = all.filter(function (k) { return (!onlyKind || k === onlyKind) && E.drawMatches(s, tid, k).length; }).map(function (k) {
      var d = E.drawOfKind(s, tid, k) || (E.drawChampionId(s, tid, k) ? { championId: E.drawChampionId(s, tid, k) } : null);
      return '<div class="draw-block draw-' + k.toLowerCase() + '"><div class="row between wrap"><h3>' + esc(E.drawLabelT(tt, k)) + '</h3>' + (d && d.championId ? UI.pill((POOLS.indexOf(k) >= 0 ? 'Winner: ' : 'Champion: ') + UI.teamShort(s, d.championId), 'gold') : UI.pill('In progress')) + '</div>' + UI.bracket(s, tid, myTeamId, k) + '</div>';
    });
    return out.length ? out.join('') : (empty ? UI.banner(empty) : '');
  };

  /** Champion cards for each draw that has finished. */
  /** v26af: the players of a team as profile links, each with the medals / Banned label earned. */
  UI.teamPeople = function (s, teamId) {
    var tm = E.teamById(s, teamId);
    if (!tm || !(tm.playerIds || []).length) return UI.teamName(s, teamId);
    return tm.playerIds.map(function (pid) { var p = E.playerById(s, pid); return p ? UI.profileLink(p) : esc('Player'); }).join(' & ');
  };
  UI.champion = function (s, tid) {
    return ['MAIN', 'PLATE'].map(function (k) {
      var o = E.bracketOutcome(s, E.tournamentById(s, tid), k);          // the winner of the FINAL, never a group position
      if (!o || !E.drawMatches(s, tid, k).length) return '';
      return '<div class="card gold"><div class="row"><div class="avatar" aria-hidden="true">' + (k === 'MAIN' ? '1' : 'P') + '</div><div><div class="muted small">' + esc(E.drawLabelT(E.tournamentById(s, tid), k)) + ' champion</div><h3>' + UI.teamPeople(s, o.winnerTeamId) + '</h3>' +
        (o.runnerUpTeamId ? '<div class="muted small">Runner-up: ' + UI.teamPeople(s, o.runnerUpTeamId) + '</div>' : '') + '</div></div></div>';
    }).join('');
  };

  /* ---- court-line artwork for the sign-in hero ---- */
  UI.courtSvg = function () {
    return '<svg class="court" viewBox="0 0 400 260" fill="none" stroke="#d4af37" stroke-width="1.2" aria-hidden="true">' +
      '<g transform="rotate(-8 200 130)" opacity="0.7"><rect x="20" y="20" width="360" height="220"/><path d="M200 20v220"/>' +
      '<path d="M80 20v220M320 20v220" opacity="0.5"/><path d="M80 130h120M200 130h120" opacity="0.5"/>' +
      '<path d="M200 20v220" stroke-width="3" opacity="0.35"/></g></svg>';
  };
})();
