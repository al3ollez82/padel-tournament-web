/* PWA (v24): service worker registration with the "New version available" notice, the Install App page (#/install),
 * the Android install prompt, iPhone instructions, and an offline indicator. */
(function () {
  'use strict';
  var UI = window.PadelUI, S = UI.S, esc = UI.esc, V = UI.views, A = UI.acts;
  var deferredPrompt = null;

  function standalone() { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function isAndroid() { return /android/i.test(navigator.userAgent); }
  /** On iPhone only Safari can add to the Home Screen (Chrome, Firefox and in-app browsers cannot, before iOS 16.4). */
  function iosSafari() { return isIOS() && /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios|opios|gsa|instagram|fban|fbav|line/i.test(navigator.userAgent); }
  UI.pwa = { standalone: standalone, canPrompt: function () { return !!deferredPrompt; } };
  if (standalone()) document.documentElement.classList.add('standalone');

  // ---- Android / desktop Chrome install prompt
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    showInstallButton();
  });
  window.addEventListener('appinstalled', function () { deferredPrompt = null; UI.toast('App installed. Open it from your home screen.'); if (UI.route && UI.route.parts[0] === 'install') UI.render(true); });
  function showInstallButton() { if (UI.route && UI.route.parts[0] === 'install') UI.render(true); }
  function promptInstall() {
    if (!deferredPrompt) return Promise.resolve('unavailable');
    var p = deferredPrompt; deferredPrompt = null;
    p.prompt();
    return p.userChoice.then(function (c) { if (c.outcome !== 'accepted') UI.toast('Installation cancelled.'); return c.outcome; });
  }

  // ---- offline indicator
  function offlineBar() {
    var el = document.getElementById('offline-bar');
    if (navigator.onLine) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement('div'); el.id = 'offline-bar'; el.setAttribute('role', 'status');
    el.textContent = 'You are offline. Showing the last saved information.';
    document.body.appendChild(el);
  }
  window.addEventListener('online', function () { offlineBar(); if (S.refresh) S.refresh(); });
  window.addEventListener('offline', offlineBar);
  offlineBar();

  // ---- service worker + auto-update
  var waiting = null, reloading = false, pendingReload = false;
  // never reload while someone is typing or entering a score; do it as soon as it is safe
  function safeToReload() {
    var a = document.activeElement, typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
    return !typing && !/^#\/(match|score)\//.test(location.hash);
  }
  function reloadWhenSafe() {
    if (reloading) return;
    if (safeToReload() || document.hidden) { reloading = true; location.reload(); return; }
    pendingReload = true;
    if (!document.getElementById('update-banner')) {
      var el = document.createElement('div'); el.id = 'update-banner'; el.setAttribute('role', 'alert');
      el.innerHTML = '<span>New version ready — updating when you finish</span><button type="button" class="btn sm" id="update-now">Update now</button>';
      document.body.appendChild(el);
      document.getElementById('update-now').onclick = function () { reloading = true; location.reload(); };
    }
  }
  setInterval(function () { if (pendingReload) reloadWhenSafe(); }, 4000);
  window.addEventListener('hashchange', function () { if (pendingReload) reloadWhenSafe(); });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (hadController) reloadWhenSafe(); hadController = true; });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('service-worker.js', { updateViaCache: 'none' }).then(function (reg) {
        if (reg.waiting && navigator.serviceWorker.controller) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        reg.update().catch(function () {});
        // look for a new version at start, whenever the app is reopened or comes back online, and every 10 minutes while open
        document.addEventListener('visibilitychange', function () { if (!document.hidden) reg.update().catch(function () {}); });
        window.addEventListener('online', function () { reg.update().catch(function () {}); });
        setInterval(function () { reg.update().catch(function () {}); }, 10 * 60 * 1000);
      }).catch(function (e) { console.warn('Service worker not registered', e); });
    });
  }

  // ---- Install App page
  function steps(list) { return '<ol class="inst-steps">' + list.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>'; }
  V.install = function () {
    var inst = standalone();
    var top;
    if (inst) top = '<div class="card inst-state"><b>The app is installed.</b><p class="muted">You are using JVT Padel Community as an app from your home screen.</p></div>';
    else if (deferredPrompt) top = '<div class="card inst-state"><b>Install JVT Padel Community on this device</b><p class="muted">One tap. No App Store or Google Play needed.</p><button class="btn" data-act="install-app">Install App</button></div>';
    else if (isIOS()) top = '<div class="card inst-state"><b>' + (iosSafari() ? 'Add the app to your iPhone' : 'Open this page in Safari') + '</b><p class="muted">' + (iosSafari() ? 'Apple has no install button; follow the three steps below.' : 'iPhone can only install from Safari. Open this address in Safari, then follow the steps below.') + '</p></div>';
    else top = '<div class="card inst-state"><b>Install JVT Padel Community</b><p class="muted">Use Chrome on Android: if the Install App button does not appear, follow the steps below.</p></div>';
    var iphone = '<section class="card inst-card' + (isIOS() ? ' on' : '') + '"><h3>iPhone (Safari, iOS 15 or newer)</h3>' + steps([
      'Open this app in <b>Safari</b>.',
      'Tap the <b>Share</b> button (the square with an arrow pointing up) at the bottom of the screen.',
      'Scroll down and tap <b>Add to Home Screen</b>.',
      'Tap <b>Add</b>. The JVT Padel icon appears on your home screen and opens full screen.'
    ]) + '</section>';
    var android = '<section class="card inst-card' + (isAndroid() ? ' on' : '') + '"><h3>Android (Chrome)</h3>' + steps([
      'Open this app in <b>Chrome</b>.',
      'Tap the <b>Install App</b> button on this page. If you do not see it, tap the <b>⋮ menu</b> at the top right.',
      'Choose <b>Install app</b> (or <b>Add to Home screen</b>) and confirm.',
      'Open <b>JVT Padel</b> from your home screen or app drawer.'
    ]) + '</section>';
    var offline = '<section class="card inst-card"><h3>Offline</h3><p class="muted">After the first visit the app opens without internet and shows the dashboard, tournaments, league, history and profile as they were last time you were online. Joining, scoring and other changes need a connection.</p></section>';
    return '<div class="stack">' + (S.session ? '' : UI.back('#/login', 'Sign in')) + '<div><h1>Install App</h1><p class="muted">Put JVT Padel Community on your home screen. It opens full screen like any other app.</p></div>' + top + '<div class="inst-grid">' + (isAndroid() ? android + iphone : iphone + android) + '</div>' + offline + '</div>';
  };
  A['install-app'] = function () { promptInstall().then(function () { UI.render(true); }); };
})();
