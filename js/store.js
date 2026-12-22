/*
 * Store: holds the app state and talks to wherever the data lives.
 *   demo mode   : state lives in this browser (localStorage). No setup needed.
 *   sheets mode : state lives in your Google Sheet, through the Apps Script web app.
 *   supabase mode: state lives in your Supabase database, through the "api" Edge Function (same rules, same calls).
 *
 * Every change is a named engine action (S.act). In demo mode it runs here, in sheets mode it
 * runs on the server with the same engine, and the server decides who is allowed to do what.
 * Live scores: in sheets mode the open tournament is polled every few seconds ("live" call);
 * in demo mode other tabs of the same browser are kept in step through the storage event.
 */
(function () {
  'use strict';
  var E = window.PadelEngine;
  var K = { cache: 'padel.cache.state', url: 'padel.sheetsUrl', session: 'padel.session', demo: 'padel.demo.state', pw: 'padel.demo.pw', mode: 'padel.mode' };
  var DEMO_PASSWORD = 'padel';
  var DEMO_ADMIN = { id: 'u_admin', username: 'admin', password: 'admin' };
  var LIVE_MS = 4000, FULL_MS = 30000;

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function ssGet(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function ssDel(k) { try { window.sessionStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  var listeners = [];
  var store = {
    state: E.emptyState(),
    session: null,          // { userId, token, name }
    mode: 'demo',
    sheetsUrl: '',
    supabaseUrl: '',
    supabaseKey: '',
    apiUrl: '',             // v26de: where the server functions run (empty in js/config.js = in Supabase)
    status: 'idle',         // idle | loading | ready | error
    lastError: '',
    lastSync: null,
    watching: []            // tournament ids whose live board is on screen
  };
  var queue = Promise.resolve();
  var liveTimer = null, fullTimer = null, liveBusy = false, lastKey = '';

  function isRemote() { return store.mode === 'sheets' || store.mode === 'supabase'; }
  store.isRemote = isRemote;
  store.remoteConfigured = function () { return !!(store.sheetsUrl || (store.supabaseUrl && store.supabaseKey)); };

  function emit() { listeners.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } }); }
  store.subscribe = function (fn) { listeners.push(fn); };
  function keyOf(state) { return JSON.stringify(state); }

  // ----------------------------------------------------------- session
  function readSession() {
    var raw = store.mode === 'demo' ? ssGet(K.session) : lsGet(K.session);
    try { return JSON.parse(raw || 'null'); } catch (e) { return null; }
  }
  store.setSession = function (s) {
    store.session = s;
    if (s) { (store.mode === 'demo' ? ssSet : lsSet)(K.session, JSON.stringify(s)); }
    else { ssDel(K.session); lsDel(K.session); lsDel(K.cache); }
    if (isRemote()) { if (s) startPolling(); else stopPolling(); }
  };
  store.me = function () { return store.session ? E.playerById(store.state, store.session.userId) : null; };
  /** The role always comes from the player record, so a promotion shows up without signing in again. */
  store.role = function () { var p = store.me(); return p ? (p.role || 'player') : null; };
  store.isOrganizer = function () { return E.isOrganizerRole(store.role()); };

  // ------------------------------------------------------------ config
  function ensureDemoAdmin(state) {
    if (state.players.some(function (p) { return p.role === 'admin'; })) return state;
    state.players.push({ id: DEMO_ADMIN.id, username: DEMO_ADMIN.username, firstName: 'Admin', lastName: 'JVT', gender: 'OTHER', level: 'C_PLUS',
      phone: '', address: '', joinedOn: E.todayIso(), role: 'admin', preferredSide: '', is_jvt_resident: true, allow_players_create_match: false });
    return state;
  }
  function loadDemo() {
    var saved = lsGet(K.demo), st = null;
    if (saved) { try { st = E.normalise(JSON.parse(saved)); } catch (e) { st = null; } }
    if (!st) st = E.buildDemoState({ visitors: true });
    ensureDemoAdmin(st);
    E.seedTestPlayers(st); E.normalise(st);      // v26av: the 32 hidden test players (organizers only)
    return st;
  }
  function saveDemo() { lsSet(K.demo, JSON.stringify(store.state)); lastKey = keyOf(store.state); }

  store.init = function () {
    var cfg = (window.PADEL_CONFIG || {});
    store.sheetsUrl = (lsGet(K.url) || cfg.sheetsUrl || '').trim();
    store.supabaseUrl = String(cfg.supabaseUrl || '').trim().replace(/\/+$/, '');
    store.supabaseKey = String(cfg.supabaseAnonKey || '').trim();
    store.apiUrl = String(cfg.apiUrl || '').trim().replace(/\/+$/, '') || store.supabaseUrl;      // v26de: the server's address when it does not run in Supabase
    var savedMode = lsGet(K.mode);
    // When Supabase is configured in js/config.js the site always uses it (demo mode is for sites without a backend).
    store.mode = (store.supabaseUrl && store.supabaseKey) ? 'supabase'
      : savedMode === 'demo' ? 'demo'
      : store.sheetsUrl ? 'sheets' : 'demo';
    store.session = readSession();
    if (store.mode === 'demo') {
      store.state = loadDemo(); saveDemo();
      store.status = 'ready';
      if (store.session && store.session.token !== 'demo') store.setSession(null);
      if (store.session && !store.me()) store.setSession(null);
      window.addEventListener('storage', function (ev) {
        if (store.mode !== 'demo' || ev.key !== K.demo || !ev.newValue) return;
        try { store.state = E.normalise(JSON.parse(ev.newValue)); lastKey = keyOf(store.state); emit(); } catch (e) { /* ignore */ }
      });
      return Promise.resolve();
    }
    if (store.session && store.session.token === 'demo') store.setSession(null);
    if (store.session) { startPolling(); return store.refresh(); }
    store.status = 'ready';
    return Promise.resolve();
  };

  store.useDemo = function () {
    lsSet(K.mode, 'demo'); store.mode = 'demo'; store.setSession(null); stopPolling();
    store.state = loadDemo(); saveDemo();
    store.status = 'ready'; store.lastError = ''; emit();
  };
  store.resetDemo = function () {
    store.state = ensureDemoAdmin(E.buildDemoState({ visitors: true })); lsDel(K.pw); saveDemo();
    if (store.session && !store.me()) store.setSession(null);
    emit();
  };
  store.useSheets = function (url) {
    store.sheetsUrl = String(url || '').trim();
    lsSet(K.url, store.sheetsUrl); lsSet(K.mode, 'sheets'); store.mode = 'sheets';
    store.setSession(null); store.state = E.emptyState(); store.status = 'ready'; emit();
  };

  // --------------------------------------------------------------- api
  function rawApi(body, fn) {
    if (store.mode === 'supabase') {
      return fetch((store.apiUrl || store.supabaseUrl) + '/functions/v1/' + (fn || 'api'), {      // v26bg: fn 'smm' = the Social Media Manager function
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // plain text keeps this a "simple" request: no CORS pre-flight
        body: JSON.stringify(body)
      }).then(function (r) { return r.json(); });
    }
    return fetch(store.sheetsUrl, {
      method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // plain text keeps this a "simple" request: no CORS pre-flight
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
  }
  function api(body, fn) {
    if (store.mode === 'supabase' ? !(store.supabaseUrl && store.supabaseKey) : !store.sheetsUrl) {
      return Promise.resolve({ ok: false, error: store.mode === 'supabase' ? 'Supabase is not configured.' : 'No Google Sheet is connected yet.' });
    }
    return rawApi(body, fn).then(function (j) {
      // Supabase sign-in tokens last about an hour: renew with the refresh token and retry once.
      if (j && j.auth && store.mode === 'supabase' && store.session && store.session.refreshToken && body.action !== 'refresh' && !body.retried) {
        return rawApi({ action: 'refresh', refreshToken: store.session.refreshToken }).then(function (r) {
          if (!r || !r.ok) return j;
          store.setSession({ userId: store.session.userId, name: store.session.name, token: r.token, refreshToken: r.refreshToken });
          var again = {}; Object.keys(body).forEach(function (k) { again[k] = body[k]; });
          again.token = r.token; again.retried = true;
          return rawApi(again, fn);
        });
      }
      return j;
    }).then(function (j) {
      if (j && j.auth) { store.setSession(null); emit(); }
      return j;
    }).catch(function () {
      return { ok: false, error: store.mode === 'supabase' ? 'Cannot reach the server. Check your connection.' : 'Cannot reach the Google Sheet. Check your connection and the web app link.' };
    });
  }
  /** 26db: upcoming tournaments for visitors who are not signed in (tournament facts only). Demo mode works it out in the browser. */
  store.publicUpcoming = function () {
    if (store.mode === 'demo') return Promise.resolve({ ok: true, tournaments: E.publicUpcoming(store.state, 6) });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: true, tournaments: [] });
    return api({ action: 'public/upcoming' });
  };
  store.ping = function (url) {
    if (store.mode === 'supabase') return api({ action: 'ping' });
    var u = String(url || store.sheetsUrl || '').trim();
    if (!/^https:\/\/script\.google\.com\/.+\/exec/.test(u)) {
      return Promise.resolve({ ok: false, error: 'That does not look like an Apps Script web app link. It should start with https://script.google.com/ and end with /exec.' });
    }
    return fetch(u, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'ping' }) })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: 'Could not reach that link. Check that the deployment is set to "Anyone" and that you copied the /exec link.' }; });
  };

  function setState(next) {
    var st = E.normalise(next);
    var k = keyOf(st);
    store.state = st; store.lastSync = new Date();
    if (k !== lastKey) { lastKey = k; return true; }
    return false;
  }

  store.refresh = function () {
    if (store.mode === 'demo' || !store.session) return Promise.resolve();
    if (!store.lastSync) store.status = 'loading';
    return api({ action: 'snapshot', token: store.session.token }).then(function (r) {
      if (r.ok) {
        setState(r.state); store.status = 'ready'; store.lastError = ''; store.offline = false; emit();
        try { lsSet(K.cache, JSON.stringify({ userId: store.session && store.session.userId, state: r.state })); } catch (e) { /* storage full */ }
      } else if (!r.auth) {
        var cached = null;   // offline: show what the phone saw last time (read only; changes still need a connection)
        try { cached = JSON.parse(lsGet(K.cache) || 'null'); } catch (e) { cached = null; }
        if (!store.lastSync && cached && cached.state && store.session && cached.userId === store.session.userId) { setState(cached.state); store.status = 'ready'; store.offline = true; store.lastError = ''; emit(); }
        else { store.status = 'error'; store.lastError = r.error || 'Could not load the data.'; emit(); }
      }
    });
  };

  /** Live board: fetch only the open tournaments' matches, groups and status. */
  function pollLive() {
    if (!isRemote() || !store.session || !store.watching.length || liveBusy || document.hidden) return;
    var ids = store.watching.slice();
    liveBusy = true;
    Promise.all(ids.map(function (tid) {
      return api({ action: 'live', token: store.session && store.session.token, tid: tid });
    })).then(function (list) {
      liveBusy = false;
      if (!store.session) return;
      var next = clone(store.state);
      list.forEach(function (r, i) {
        var tid = ids[i];
        if (!r || !r.ok) return;
        next.matches = next.matches.filter(function (m) { return m.tournamentId !== tid; }).concat(r.matches);
        next.groups = next.groups.filter(function (g) { return g.tournamentId !== tid; }).concat(r.groups);
        next.draws = (next.draws || []).filter(function (d) { return d.tournamentId !== tid; }).concat(r.draws || []);
        next.drawTeams = (next.drawTeams || []).filter(function (d) { return d.tournamentId !== tid; }).concat(r.drawTeams || []);
        next.tournaments = next.tournaments.map(function (t) { return t.id === tid ? r.tournament : t; });
      });
      if (setState(next)) emit();
    });
  }
  function startPolling() {
    stopPolling();
    liveTimer = setInterval(pollLive, LIVE_MS);
    fullTimer = setInterval(function () { if (!document.hidden) store.refresh(); }, FULL_MS);
  }
  function stopPolling() { if (liveTimer) clearInterval(liveTimer); if (fullTimer) clearInterval(fullTimer); liveTimer = fullTimer = null; }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && isRemote() && store.session) { store.refresh(); pollLive(); }
  });
  /** Tells the store which tournaments' live boards are on screen (a list of ids, or nothing). */
  store.watch = function (ids) {
    ids = (ids || []).filter(Boolean);
    if (ids.join(',') === store.watching.join(',')) return;
    store.watching = ids;
    if (ids.length) pollLive();
  };

  // ------------------------------------------------------------- auth
  function demoPasswords() { try { return JSON.parse(lsGet(K.pw) || '{}'); } catch (e) { return {}; } }
  store.login = function (username, password) {
    username = String(username || '').trim().toLowerCase();
    if (!username || !password) return Promise.resolve({ ok: false, error: 'Enter your username and password.' });
    if (store.mode === 'demo') {
      var p = E.playerByUsername(store.state, username);
      if (!p) return Promise.resolve({ ok: false, error: 'No account with that username.' });
      var expected = demoPasswords()[p.id] || (p.id === DEMO_ADMIN.id ? DEMO_ADMIN.password : E.isTestPlayer(p) ? E.TEST_PASSWORD : DEMO_PASSWORD);
      if (expected !== password) return Promise.resolve({ ok: false, error: 'Incorrect password.' });
      var gate = E.accessMessage(p);      // v26af / v26av: blocked, or the account is waiting for / was refused approval
      if (gate) return Promise.resolve({ ok: false, error: gate });
      store.setSession({ userId: p.id, token: 'demo', name: E.fullName(p) });
      emit(); return Promise.resolve({ ok: true, role: p.role });
    }
    return api({ action: 'login', username: username, password: password }).then(function (r) {
      if (!r.ok) return r;
      store.setSession({ userId: r.userId, token: r.token, refreshToken: r.refreshToken || '', name: r.name || '' });
      return store.refresh().then(function () { return { ok: true, role: r.role }; });
    });
  };
  store.register = function (f) {
    var local = E.validateRegistration(store.mode === 'demo' ? store.state : null, f);
    if (local) return Promise.resolve({ ok: false, error: local });
    if (!(f.confirmAge === true || f.confirmAge === 'true' || f.confirmAge === 'on')) return Promise.resolve({ ok: false, error: 'You must be 14 or older to create an account.' });      // 26da (the server checks it too)
    if (!(f.acceptPrivacy === true || f.acceptPrivacy === 'true' || f.acceptPrivacy === 'on')) return Promise.resolve({ ok: false, error: 'Please confirm that you have read the Privacy Policy and accept the Terms and Conditions.' });      // 26da (the server checks it too)
    if (store.mode === 'demo') {
      var id = E.newId('u');
      store.state.players.push({
        id: id, username: f.username.trim().toLowerCase(), firstName: f.firstName.trim(), lastName: f.lastName.trim(),
        gender: f.gender, level: E.levelKey(f.level), phone: f.phone.trim(), address: f.address.trim(), preferredSide: f.preferredSide,
        role: 'player', joinedOn: E.todayIso(), photoUrl: f.photoUrl || '', ranking: null, is_jvt_resident: E.NEW_PLAYER_RESIDENT, allow_players_create_match: false, blocked: false,
        is_test_player: false, is_approved: false, approval_status: 'PENDING', approved_by: '', approved_at: ''      // v26av: inactive until an organizer approves
      });
      var np = store.state.players[store.state.players.length - 1]; store.state.alerts.push(E.registrationAlertRow(np));
      var pw = demoPasswords(); pw[id] = f.password; lsSet(K.pw, JSON.stringify(pw));
      saveDemo();
      return Promise.resolve({ ok: true, username: f.username.trim().toLowerCase() });
    }
    return api({ action: 'register', fields: f });
  };
  store.logout = function () { store.watching = []; store.setSession(null); emit(); };

  store.resetPassword = function (playerId, newPassword) {
    if (String(newPassword || '').length < 6) return Promise.resolve({ ok: false, error: 'Use a password of at least 6 characters.' });
    if (store.mode === 'demo') {
      var pw = demoPasswords(); pw[playerId] = newPassword; lsSet(K.pw, JSON.stringify(pw)); return Promise.resolve({ ok: true });
    }
    return api({ action: 'resetPassword', token: store.session.token, playerId: playerId, newPassword: newPassword });
  };

  // v26x: e-mail capture, forgot password (new password by e-mail), change password, partner requests
  store.setEmail = function (email) { return store.act('setMyEmail', { email: email }); };
  store.forgotPassword = function (username) {
    username = String(username || '').trim().toLowerCase();
    if (!username) return Promise.resolve({ ok: false, error: 'Enter your username.' });
    if (store.mode === 'demo') {
      var p = E.playerByUsername(store.state, username), temp = 'Demo' + Math.floor(1000 + Math.random() * 9000);
      if (!p || E.validateEmail(p.email)) return Promise.resolve({ ok: true, message: 'If that username has an email address on file, a new password was just sent to it. No email? Ask an organizer to reset it.' });
      var pw = demoPasswords(); pw[p.id] = temp; lsSet(K.pw, JSON.stringify(pw));
      return Promise.resolve({ ok: true, message: 'Demo mode: no email is sent. The new password for ' + p.username + ' is ' + temp + '.' });
    }
    return api({ action: 'forgotPassword', username: username });
  };
  store.sendPasswordEmail = function (playerId) {
    if (store.mode === 'demo') {
      var p = E.playerById(store.state, playerId); if (!p) return Promise.resolve({ ok: false, error: 'Player not found.' });
      if (E.validateEmail(p.email)) return Promise.resolve({ ok: false, error: 'This player has no valid email address yet.' });
      var pw = demoPasswords(), temp = 'Demo' + Math.floor(1000 + Math.random() * 9000); pw[p.id] = temp; lsSet(K.pw, JSON.stringify(pw));
      return Promise.resolve({ ok: true, sentTo: E.maskEmail(p.email), demoPassword: temp });
    }
    return api({ action: 'sendPasswordEmail', token: store.session.token, playerId: playerId });
  };
  store.changePassword = function (oldPassword, newPassword) {
    var bad = E.validNewPassword(newPassword); if (bad) return Promise.resolve({ ok: false, error: bad });
    if (store.mode === 'demo') {
      var me = store.me(), pw = demoPasswords();
      if ((pw[me.id] || (me.id === DEMO_ADMIN.id ? DEMO_ADMIN.password : DEMO_PASSWORD)) !== oldPassword) return Promise.resolve({ ok: false, error: 'Your current password is not correct.' });
      pw[me.id] = newPassword; lsSet(K.pw, JSON.stringify(pw)); return Promise.resolve({ ok: true });
    }
    return api({ action: 'changePassword', token: store.session.token, oldPassword: oldPassword, newPassword: newPassword });
  };
  store.selectPartner = function (tid, partnerId) { return store.act('selectPartner', { tid: tid, partnerId: partnerId || '' }); };
  store.respondPartner = function (tid, fromId, decision) { return store.act('respondPartnerRequest', { tid: tid, fromId: fromId, decision: decision }); };

  // ------------------------------------------------------------- actions
  /**
   * Runs one named engine action for the signed-in person. Resolves { ok, error?, result? }.
   * Calls are queued so two quick taps never overlap.
   */
  store.act = function (name, args) {
    var job = queue.then(function () {
      if (!store.session) return { ok: false, error: 'Please sign in again.' };
      if (store.mode === 'demo') {
        var me = store.me();
        if (!me) return { ok: false, error: 'Please sign in again.' };
        var draft = clone(store.state);
        var res = E.runAction(draft, { userId: me.id, role: me.role || 'player' }, name, clone(args || {}));
        if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'Nothing happened.' };
        store.state = draft; saveDemo(); emit();
        var result = {};
        Object.keys(res).forEach(function (k) {
          var v = res[k];
          if (k === 'ok') return;
          if (v && typeof v === 'object' && v.id) result[(k === 'player' ? 'player' : k) + 'Id'] = v.id; else result[k] = v;
        });
        return { ok: true, result: result };
      }
      return api({ action: 'act', token: store.session.token, name: name, args: args || {} }).then(function (r) {
        if (!r.ok) return { ok: false, error: r.error || 'The change could not be saved.' };
        setState(r.state); store.status = 'ready'; emit();
        return { ok: true, result: r.result || {} };
      });
    });
    queue = job.catch(function () { /* keep the queue alive */ });
    return job;
  };

  /** Partner search: partial match on first name, last name or phone (3+ characters). Resolves { ok, players }. */
  store.searchPlayers = function (q, tid, source) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode === 'demo') return Promise.resolve(E.searchPlayers(store.state, store.session.userId, q, tid, source));      // v26av: source (organizers only): REAL | TEST | ALL
    return api({ action: 'players/search', token: store.session.token, q: q, tid: tid || '', source: source || '' });
  };

  /** Create Match: the player pop-up search (name or phone) and the public invite basics of a shared match. */
  store.searchMatchPlayers = function (q, matchId, scope) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode === 'demo') return Promise.resolve(E.searchMatchPlayers(store.state, store.session.userId, q, matchId || '', scope || ''));
    return api({ action: 'pmatches/players', token: store.session.token, q: q, matchId: matchId || '', scope: scope || '' });
  };
  store.matchInvite = function (id) {
    if (store.mode === 'demo') return Promise.resolve(E.matchInvite(store.state, id));
    return api({ action: 'pmatches/invite', id: id });
  };

  /** Profile popup data (API /players/profile). Phone + WhatsApp link for everyone; address only for organizers. */
  store.profile = function (id) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode === 'demo') return Promise.resolve(E.playerProfile(store.state, { userId: store.session.userId, role: (store.me() || {}).role || 'player' }, id));
    return api({ action: 'players/profile', token: store.session.token, id: id });
  };
  /**
   * Organizer: Excel export of the registered players (API /exportPlayersExcel).
   * Resolves { ok, filename, mime, base64, count } - the file is built on the server, or by the same engine in demo mode.
   */
  store.exportPlayers = function (opts) {
    opts = opts || {};
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode === 'demo') return Promise.resolve(E.exportPlayers(store.state, { userId: store.session.userId, role: (store.me() || {}).role || 'player' }, opts));
    return api({ action: 'exportPlayersExcel', token: store.session.token, tournamentId: opts.tournamentId || '' });
  };
  /** v26au: Organizer: ask the AI (on the server) to turn prompt-file instructions into a schedule / draw plan. Resolves { ok, plan, preview } or { ok:false, error }. */
  store.aiPlan = function (tid, kind, prompt) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: false, error: 'The AI planner needs the Supabase server. It is not available in demo or Google Sheet mode.' });
    return api({ action: 'ai/plan', token: store.session.token, tid: tid, kind: kind, prompt: prompt });
  };
  /**
   * v26bf: WhatsApp notifications. Only the Supabase server sends WhatsApp messages (the UltraMsg keys live there, never here).
   *   store.whatsapp('status' | 'settings' | 'test' | 'logs' | 'failed' | 'audit' | 'retry' | 'process' | 'tick', args)  admin only (checked on the server)
   *   store.whatsappPref() / store.setWhatsappPref(on)   the signed-in player's own switch
   */
  var WA_OFF = 'WhatsApp notifications need the Supabase server. They are not available in demo or Google Sheet mode.';
  store.whatsapp = function (what, args) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: false, error: WA_OFF, unavailable: true });
    var body = { action: 'whatsapp/' + what, token: store.session.token };
    Object.keys(args || {}).forEach(function (k) { body[k] = args[k]; });
    return api(body);
  };
  store.whatsappPref = function () {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: false, error: WA_OFF, unavailable: true });
    return api({ action: 'whatsapp/prefs', token: store.session.token });
  };
  store.setWhatsappPref = function (on) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: false, error: WA_OFF, unavailable: true });
    return api({ action: 'whatsapp/prefs/set', token: store.session.token, enabled: !!on });
  };
  /**
   * v26br: Events module. Admins and organizers (the server checks the role and the admin's per-organizer switch on every call);
   * events/mine is for any signed-in player. Needs the Supabase server.
   *   store.events(action, args)   actions: see ROUTES in supabase/functions/api/events/service.js
   */
  store.events = function (action, args) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: false, error: 'Events need the Supabase server. They are not available in demo or Google Sheet mode.', unavailable: true });
    var body = { action: String(action || ''), token: store.session.token };
    Object.keys(args || {}).forEach(function (k) { body[k] = args[k]; });
    return api(body);
  };
  /**
   * v26ce: Padel Community Marketplace. JVT residents, organizers and admins (the server checks on every call).
   *   store.market(action, args)   actions: see ROUTES in supabase/functions/api/market/service.js (sub-actions go in `op`)
   */
  store.marketAvailable = function () { return store.mode === 'supabase'; };
  store.market = function (action, args) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: false, error: 'The marketplace needs the Supabase server. It is not available in demo or Google Sheet mode.', unavailable: true });
    var body = { action: String(action || ''), token: store.session.token };
    Object.keys(args || {}).forEach(function (k) { if (k !== 'action' && k !== 'token') body[k] = args[k]; });
    return api(body);
  };
  /**
   * v26da: Data protection. privacy/... routes in supabase/functions/api/privacy/service.js: the Privacy Center for every
   * signed-in person, privacy/admin/... for admins only (checked on the server). Needs the Supabase server.
   *   store.privacy(action, args)   action without the "privacy/" prefix, e.g. 'overview', 'admin/requests'
   */
  store.privacyAvailable = function () { return store.mode === 'supabase'; };
  store.privacy = function (action, args) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: false, error: 'Privacy requests need the Supabase server. They are not available in demo or Google Sheet mode.', unavailable: true });
    var body = { action: 'privacy/' + String(action || ''), token: store.session.token };
    Object.keys(args || {}).forEach(function (k) { if (k !== 'action' && k !== 'token') body[k] = args[k]; });
    return api(body);
  };
  /**
   * v26bg: Social Media Manager (Instagram). Admins and organizers only; the "smm" edge function checks the role on every call
   * and answers 401 / 403 itself. Needs the Supabase server: in demo and Google Sheet mode the module is not offered.
   *   store.smm(action, args)   actions: see PERMISSIONS in supabase/functions/smm/core.js
   */
  store.smmAvailable = function () { return store.mode === 'supabase'; };
  store.smm = function (action, args) {
    if (!store.session) return Promise.resolve({ ok: false, error: 'Please sign in again.' });
    if (store.mode !== 'supabase') return Promise.resolve({ ok: false, error: 'The Social Media Manager needs the Supabase server. It is not available in demo or Google Sheet mode.', unavailable: true });
    var body = { action: action, token: store.session.token };
    Object.keys(args || {}).forEach(function (k) { body[k] = args[k]; });
    return api(body, 'smm');
  };
  /** Organizer: edit or delete a user (API /user/edit and /user/delete). The server checks the role again. */
  /** Sets or removes the signed-in player's own profile picture (a JPG/PNG data URL, or '' to remove). */
  store.setProfilePhoto = function (dataUrl) { return store.act('setProfilePhoto', { photoUrl: dataUrl || '' }); };
  store.editUser = function (fields) { return store.act('editUser', fields); };
  store.deleteUser = function (id) { return store.act('deleteUser', { userId: id }); };

  /** Player dashboard: computed from the synced state (the server offers the same call as action "dashboard"). */
  /** My Games: the groups (tournaments and leagues the player is in) and the matches of one group. Server actions: games, games/matches. */
  store.games = function () { return store.session ? E.myGames(store.state, store.session.userId) : { groups: [] }; };
  store.gameMatches = function (kind, id) { return store.session ? E.myGameMatches(store.state, store.session.userId, { kind: kind, id: id }) : { ok: false, error: 'Please sign in again.' }; };
  /** Active / Closed tabs. Server action: tournaments/byStatus. */
  store.tournamentsByStatus = function (status) { return E.tournamentsByStatus(store.state, status, { userId: store.session ? store.session.userId : '', role: store.role() }); };
  store.dashboard = function (tid) { return store.session ? E.playerDashboard(store.state, store.session.userId, tid) : null; };

  /** Organizer: copies the demo dataset into the connected Google Sheet. */
  store.seedSheet = function () {
    if (!isRemote()) return Promise.resolve({ ok: false, error: 'Connect a Google Sheet or Supabase first.' });
    var demo = E.buildDemoState();
    demo.players.forEach(function (p) { p.password = DEMO_PASSWORD; });
    return api({ action: 'seed', token: store.session.token, state: demo }).then(function (r) {
      return r.ok ? store.refresh().then(function () { return r; }) : r;
    });
  };

  window.PadelStore = store;
})();
