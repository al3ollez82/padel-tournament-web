/* Themes (v23): the Themes page (#/themes), live preview, saving to players.preferredTheme and applying the theme everywhere.
 * The palettes themselves live in css/themes.css as [data-theme="..."] variable blocks; each preview card is scoped with its own
 * data-theme attribute, so it is drawn with exactly the colours, fonts and buttons the theme gives the whole app. */
(function () {
  'use strict';
  var UI = window.PadelUI, E = UI.E, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts;
  var KEY = 'padel.theme';
  var META = {
    'default': { label: 'Default', blurb: 'Clean and light: white cards, a midnight navigation bar and blue buttons.' },
    'dark': { label: 'Dark', blurb: 'The default design at night: midnight pages and cards, easy on the eyes.' },
    'light': { label: 'Light', blurb: 'Light and clean: white cards, black buttons, gold accents. Easy to read in the sun.' },
    'padel-pro': { label: 'Padel Pro', blurb: 'Court blue, neon ball green, dark navy.' },
    'ladies': { label: 'Ladies', blurb: 'Rose gold, soft pink and purple.' },
    'men': { label: "Men's", blurb: 'Black, steel grey, metallic blue.' },
    'halloween': { label: 'Halloween', blurb: 'Pumpkin orange, black and dark purple.' },
    'halloween-scary': { label: 'Halloween (Scary Edition)', blurb: 'Dark red and black, blood drips and skeletons.' },
    'uae-national-day': { label: 'UAE National Day', blurb: 'Red, green, black and white with the flag stripe, a skyline and a falcon.' }
  };
  var COLORS = { 'default': '#0B1220', 'dark': '#0B1220', 'light': '#f1efea', 'padel-pro': '#061330', 'ladies': '#fff5f7', 'men': '#050505', 'halloween': '#0c0610', 'halloween-scary': '#070304', 'uae-national-day': '#070908' };

  function valid(t) { return E.THEME_KEYS.indexOf(t) >= 0 ? t : 'default'; }
  function cache(t) { try { if (t === 'default') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch (e) { /* storage blocked */ } }

  /** Show a theme on the whole page right away (nothing is saved here). */
  UI.applyTheme = function (t) {
    t = valid(t);
    var root = document.documentElement;
    if (root.getAttribute('data-theme') !== t) root.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', COLORS[t]);
    cache(t);
    return t;
  };

  /** Called on every render: signed in → the player's saved theme; signed out → the Default theme. */
  /** The tournament on screen (#/t/<id> or #/coach/t/<id>), if any. */
  function tournamentOnScreen() {
    var p = (UI.route && UI.route.parts) || [], id = p[0] === 't' ? p[1] : (p[0] === 'coach' && p[1] === 't' ? p[2] : '');
    return id ? E.tournamentById(S.state, id) : null;
  }
  /** v26s: a player who picked a theme keeps it everywhere; one who never did sees the tournament's own theme (the default at creation) inside it. */
  UI.syncTheme = function () {
    var me = S.session && S.me();
    if (me) { var tt = me.preferredTheme === 'default' ? tournamentOnScreen() : null; UI.applyTheme(tt && tt.theme ? tt.theme : me.preferredTheme); }
    else if (!S.session) UI.applyTheme('default');
  };

  function current() { var me = S.me(); return valid(me && me.preferredTheme); }

  function card(key, on) {
    var m = META[key], isDef = E.defaultTheme(S.state) === key;
    return '<button type="button" class="theme-card" data-act="theme-pick" data-theme-key="' + key + '" aria-pressed="' + on + '" aria-label="' + esc(m.label) + ' theme' + (on ? ', selected' : '') + '">' +
      '<span class="tc-prev" data-theme="' + key + '" style="background:var(--bg-image),var(--canvas);color:var(--ivory);font-family:var(--font-body);border-radius:var(--radius) var(--radius) 0 0">' +
        '<span class="tc-sw"><i style="background:var(--canvas)"></i><i style="background:var(--surface-hi)"></i><i style="background:var(--accent)"></i><i style="background:var(--secondary)"></i></span>' +
        '<span class="tc-h" style="font-family:var(--font-display);font-weight:var(--heading-weight);text-transform:var(--heading-transform);letter-spacing:var(--heading-spacing)">Play. Win. Repeat.</span>' +
        '<span class="tc-p" style="color:var(--warm)">Sunday Americano · 8 players</span>' +
        '<span class="tc-btns">' +
          '<span class="tc-btn" style="background:var(--btn-bg);color:var(--on-accent);border-radius:var(--btn-radius);box-shadow:var(--btn-shadow)">Join</span>' +
          '<span class="tc-btn" style="background:transparent;color:var(--accent);border-color:var(--line);border-radius:var(--btn-radius)">Details</span>' +
        '</span>' +
      '</span>' +
      '<span class="tc-foot"><span><b>' + esc(m.label) + '</b><br><small class="muted">' + esc(m.blurb) + '</small>' +
        (on || isDef ? '<br>' + (on ? '<span class="pill ok" style="white-space:nowrap">Selected</span> ' : '') + (isDef ? '<span class="pill gold">Default for new tournaments</span>' : '') : '') + '</span></span>' +
    '</button>';
  }

  V.themes = function () {
    var cur = current();
    return '<div class="stack"><div><h1>Themes</h1><p class="muted">Pick how the app looks on your account. It applies at once and every time you sign in.</p></div>' +
      '<div class="theme-grid" role="group" aria-label="Themes">' + E.THEME_KEYS.map(function (k) { return card(k, k === cur); }).join('') + '</div>' +
      '<div class="theme-actions"><button class="btn ghost" data-act="theme-reset"' + (cur === 'default' ? ' disabled' : '') + '>Reset to Default Theme</button>' +
      (E.isOrganizerRole(S.role()) ? '<button class="btn" data-act="theme-set-default"' + (E.defaultTheme(S.state) === cur ? ' disabled' : '') + '>Set as Default Theme</button>' : '') +
      '<span class="muted">Current theme: <b>' + esc(META[cur].label) + '</b></span></div>' +
      (E.isOrganizerRole(S.role()) ? '<p class="muted small">Default for new tournaments: <b>' + esc(META[E.defaultTheme(S.state)].label) + '</b>. Pick a theme above, then press Set as Default Theme: every tournament you create from now on starts with it. Existing tournaments keep their theme, and players who chose their own theme keep it.</p>' : '') + '</div>';
  };

  function save(theme, msg) {
    var before = current();
    UI.applyTheme(theme);                       // live preview first, so the change feels instant
    return S.act('setPreferredTheme', { theme: theme }).then(function (r) {
      if (!r.ok) { UI.applyTheme(before); UI.toast(r.error, true); return; }
      UI.toast(msg); UI.render(true);
    });
  }
  A['theme-pick'] = function (el) {
    var k = valid(el.dataset.themeKey);
    if (k === current()) return;
    save(k, 'Theme saved successfully.');
  };
  A['theme-set-default'] = function () {
    var t = current();
    S.act('setDefaultTheme', { theme: t }).then(function (r) { if (!r.ok) { UI.toast(r.error, true); return; } UI.toast(META[t].label + ' is now the default theme for new tournaments.'); UI.render(true); });
  };
  A['theme-reset'] = function () { save('default', 'Theme reset to default.'); };
})();
