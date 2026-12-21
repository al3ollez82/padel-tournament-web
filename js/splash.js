/* Splash screen: shown for 2.5 seconds on a fresh visit, before the sign-in page. Skipped when already signed in. */
(function () {
  'use strict';
  var el = document.getElementById('splash');
  if (!el) return;
  var signedIn = false, seen = false;
  try { signedIn = !!(window.sessionStorage.getItem('padel.session') || window.localStorage.getItem('padel.session')); } catch (e) { /* ignore */ }
  try { seen = window.sessionStorage.getItem('padel.splash') === '1'; } catch (e) { /* ignore */ }
  if (signedIn || seen || /[?&]nosplash\b/.test(location.search)) { el.parentNode.removeChild(el); return; }
  try { window.sessionStorage.setItem('padel.splash', '1'); } catch (e) { /* ignore */ }
  var done = false;
  function finish() {
    if (done) return; done = true;
    el.classList.add('out');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); document.body.classList.remove('splashing'); }, 550);
  }
  document.body.classList.add('splashing');
  var skip = el.querySelector('.skip');
  if (skip) skip.addEventListener('click', finish);
  setTimeout(finish, 2200);   // 26db: 2.2s on screen + 0.5s fade (was 5s)
})();
