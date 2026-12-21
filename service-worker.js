/* JVT Padel Community service worker (v24).
 * - install: pre-caches the app shell (HTML, CSS, JS, icons) so the app opens with no internet
 * - activate: deletes every cache of an older version, then takes control of open pages
 * - fetch:  pages  → network first, saved copy when offline (index.html is the app; every #/route lives inside it)
 *           own files (css/js/icons/images) → stale-while-revalidate
 *           fonts and other cross-site static files → cache first, filled at runtime
 *           data calls (Supabase / Google Apps Script / any POST) → never cached here; the app keeps its own last-seen data
 * - update: a new service worker activates immediately; the page reloads itself when it is safe (not while a score is being entered).
 * BUILD is rewritten by `node tools/build-pwa.js` (a hash of the shell files), so a changed file always means a new cache. */
'use strict';
var BUILD = 'v24-1db3e7a87b';
var PREFIX = 'jvt-padel-';
var SHELL_CACHE = PREFIX + 'shell-' + BUILD;
var RUNTIME_CACHE = PREFIX + 'runtime-' + BUILD;
var MAX_RUNTIME = 80;
var SHELL = [
  './', 'index.html', 'offline.html', 'manifest.json',
  'css/themes.css', 'css/styles.css', 'css/baseline.css', 'css/dash.css', 'css/splash.css', 'css/fonts.css', 'fonts/Geist-Variable.woff2', 'fonts/GeistMono-Variable.woff2',
  'js/splash.js', 'js/config.js', 'js/engine.js', 'js/stats.js', 'js/store.js', 'js/ui.js', 'js/profile.js', 'js/facts.js', 'js/dash.js', 'js/player.js', 'js/coach.js', 'js/league.js', 'js/match.js', 'js/menu.js', 'js/whatsapp.js', 'js/privacy.js', 'js/privacyadmin.js', 'js/events.js', 'js/market.js', 'js/marketpost.js', 'js/marketlf.js', 'js/marketadmin.js', 'js/eventplay.js', 'js/social.js', 'js/themes.js', 'js/pwa.js', 'js/app.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'
];

self.addEventListener('install', function (event) {
  // skipWaiting: a new version takes over at once, so phones never keep showing an old one (the page reloads itself, see js/pwa.js)
  self.skipWaiting();
  event.waitUntil(caches.open(SHELL_CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(new Request(u, { cache: 'reload' })).catch(function () { /* one missing optional file must not block the install */ }); }));
  }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== SHELL_CACHE && k !== RUNTIME_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('message', function (event) {
  if (event.data === 'SKIP_WAITING' || (event.data && event.data.type === 'SKIP_WAITING')) self.skipWaiting();
  if (event.data && event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage({ build: BUILD });
});

function trim(cache) {
  return cache.keys().then(function (keys) { if (keys.length > MAX_RUNTIME) return cache.delete(keys[0]).then(function () { return trim(cache); }); });
}
function put(cacheName, req, res) {
  if (!res || !(res.ok || res.type === 'opaque')) return res;
  var copy = res.clone();
  caches.open(cacheName).then(function (c) { return c.put(req, copy).then(function () { return trim(c); }); }).catch(function () { /* storage full: ignore */ });
  return res;
}

function pageRequest(event) {
  var req = event.request;
  return fetch(req).then(function (res) { return put(SHELL_CACHE, new Request('index.html'), res.clone()) && res; })
    .catch(function () {
      return caches.match('index.html', { ignoreSearch: true }).then(function (hit) { return hit || caches.match('offline.html'); });
    });
}
function staleWhileRevalidate(event) {
  var req = event.request;
  return caches.match(req, { ignoreSearch: true }).then(function (hit) {
    var net = fetch(req).then(function (res) { return put(SHELL_CACHE, req, res); }).catch(function () { return hit; });
    return hit || net;
  });
}
// own css/js: network first (a new upload shows up straight away), saved copy when offline or the network is slow
function networkFirst(event) {
  var req = event.request;
  return new Promise(function (resolve) {
    var done = false;
    var fallback = function () { return caches.match(req, { ignoreSearch: true }); };
    var timer = setTimeout(function () { fallback().then(function (hit) { if (hit && !done) { done = true; resolve(hit); } }); }, 4000);
    fetch(new Request(req, { cache: 'no-cache' })).then(function (res) {
      clearTimeout(timer); put(SHELL_CACHE, req, res.clone());
      if (!done) { done = true; resolve(res); }
    }).catch(function () { clearTimeout(timer); fallback().then(function (hit) { if (!done) { done = true; resolve(hit || Response.error()); } }); });
  });
}
function cacheFirst(event) {
  var req = event.request;
  return caches.match(req).then(function (hit) { return hit || fetch(req).then(function (res) { return put(RUNTIME_CACHE, req, res); }); });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;                                     // saves, logins and every API write go straight to the network
  var url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin === self.location.origin) {
    if (url.pathname.slice(-17) === 'service-worker.js') return;       // always fetched fresh so updates are noticed
    if (/^\/(privacy-policy|data-deletion|terms-and-conditions|cookie-policy|data-protection|contact-privacy)(\.html|\/)?$/.test(url.pathname)) return;   // 26bn / 26da: public legal pages load straight from the site, never replaced by the app
    if (req.mode === 'navigate') { event.respondWith(pageRequest(event)); return; }
    if (/\.(js|css|json|html)$/.test(url.pathname)) event.respondWith(networkFirst(event)); else event.respondWith(staleWhileRevalidate(event));
    return;
  }
  if (/(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname)) { event.respondWith(cacheFirst(event)); return; }
  // everything else cross-site (Supabase, Apps Script, images on other hosts) is left to the network
});

// A tap on a notification (for example "Your match is now full") opens the app on the right page.
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var hash = (event.notification.data && event.notification.data.url) || '#/alerts';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if ('focus' in c) { if ('navigate' in c) c.navigate(c.url.split('#')[0] + hash); return c.focus(); }
    }
    return self.clients.openWindow(self.registration.scope + 'index.html' + hash);
  }));
});
