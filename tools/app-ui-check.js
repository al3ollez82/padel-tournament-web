// App-wide layout check (26cq, premium SaaS redesign phase 7). Not part of `npm run check`: it needs Playwright and Chromium.
//   node tools/app-ui-check.js [shotsFolder]
// Serves this folder in demo mode (no server, no network), signs in as a guest, a player (maya) and the admin, and opens
// every main page at 1920, 1440, 1280, 768, 390 and 360 px wide in the Default (light) and Dark themes. It fails when a page
//   - throws a JavaScript error,
//   - is wider than the screen (sideways scrolling),
//   - has a button or link button under 28 px high on a phone (too small to tap).
// It also checks that the desktop sidebar holds exactly the links of the top tabs, the side panel and the bottom bar.
// With a folder name it also saves a screenshot of each page there. The Events, Social Media, WhatsApp and Marketplace pages
// need the Supabase server and only show their "needs the server" notice here (the marketplace has its own tools/market-ui-check.js).
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/js/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.PADEL_CONFIG={supabaseUrl:'',supabaseAnonKey:'',sheetsUrl:''};"); }
  if (p === '/service-worker.js') { res.writeHead(404); return res.end(); }
  const f = path.join(ROOT, p); if (f.indexOf(ROOT) !== 0) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b); });
}).listen(0);
const port = srv.address().port;
const SIZES = [['1920', 1920, 1080], ['1440', 1440, 900], ['1280', 1280, 800], ['768', 768, 1024], ['390', 390, 844], ['360', 360, 740]];
const ROUTES = {
  guest: ['login', 'register', 'forgot'],
  player: ['home', 'tournaments', 'T', 'T?tab=standings', 'live', 'rankings', 'games', 'history', 'profile', 'alerts', 'requests', 'players', 'league', 'settings', 'themes', 'privacy'],
  admin: ['coach', 'coach/new', 'coach/T', 'coach/T?tab=matches', 'coach/T?tab=standings', 'coach/registrations', 'coach/players', 'coach/alerts', 'coach/organizers', 'results', 'live', 'league', 'settings', 'privacy', 'coach/privacy']
};
(async () => {
  const b = await chromium.launch(), problems = []; let pages = 0;
  for (const theme of ['default', 'dark']) for (const who of Object.keys(ROUTES)) for (const [tag, w, h] of SIZES) {
    const pg = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await pg.addInitScript(() => { try { sessionStorage.setItem('padel.splash', '1'); } catch (e) {} });
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`http://localhost:${port}/#/login`); await pg.waitForTimeout(400);
    const tid = await pg.evaluate(({ who, theme }) => {
      const UI = window.PadelUI, S = UI.S;
      document.documentElement.setAttribute('data-theme', theme); UI.applyTheme = function () { return theme; };
      const ts = S.state.tournaments, t = ts.find((x) => x.stage === 'GROUPS') || ts.find((x) => x.stage !== 'REGISTRATION') || ts[0];
      if (who !== 'guest') { const me = S.state.players.find((p) => p.username === (who === 'admin' ? 'admin' : 'maya')); me.email = me.email || 'player@example.com'; S.setSession({ userId: me.id, token: 'demo', name: me.firstName }); }
      return t.id;
    }, { who, theme });
    await pg.waitForTimeout(500);      // let the theme's colour transitions settle
    for (const r0 of ROUTES[who]) {
      const r = r0.replace('T', 't/' + tid);
      await pg.evaluate((r) => { location.hash = '#/' + r; }, r); await pg.waitForTimeout(350);
      const m = await pg.evaluate((phone) => {
        const out = { wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, small: [], nav: null };
        if (phone) document.querySelectorAll('.page button, .page a.btn, .page .btn').forEach((e) => {
          const b = e.getBoundingClientRect(); if (b.width && b.height && b.height < 28 && !e.closest('.wa-ico, .pill, .linklike')) out.small.push((e.className || e.tagName) + ' "' + (e.textContent || '').trim().slice(0, 24) + '"');
        });
        const side = document.querySelector('.sidenav');
        if (side && getComputedStyle(side).display !== 'none') {
          const hs = (sel) => [...document.querySelectorAll(sel)].map((a) => a.getAttribute('href'));
          const s = hs('.sidenav a.sn-link'), o = [...new Set(hs('.drawer a.drawer-link').concat(hs('.tabnav a'), hs('.tabbar a')))];
          out.nav = { missing: o.filter((x) => s.indexOf(x) < 0), extra: s.filter((x) => o.indexOf(x) < 0) };
        }
        return out;
      }, w <= 400);
      const where = `${theme} ${who} ${tag} #/${r}`;
      pages++;
      if (errs.length) problems.push(where + ': JavaScript error: ' + errs.splice(0).join(' | '));
      if (m.wide) problems.push(where + ': wider than the screen');
      if (m.small.length) problems.push(where + ': small tap targets: ' + m.small.slice(0, 4).join(', ') + (m.small.length > 4 ? ' and ' + (m.small.length - 4) + ' more' : ''));
      if (m.nav && (m.nav.missing.length || m.nav.extra.length)) problems.push(where + ': sidebar links differ: missing ' + m.nav.missing.join(' ') + ' extra ' + m.nav.extra.join(' '));
      if (OUT) await pg.screenshot({ path: path.join(OUT, `${theme}-${who}-${tag}-${r.replace(/[\/?=&]/g, '_')}.png`) });
    }
    await pg.close();
  }
  await b.close(); srv.close();
  if (problems.length) { console.log(problems.join('\n')); console.log('\n' + problems.length + ' problems on ' + pages + ' pages'); process.exitCode = 1; }
  else console.log(pages + ' pages checked: no errors, no sideways scrolling, no small tap targets on phones, sidebar matches the menus');
})();
