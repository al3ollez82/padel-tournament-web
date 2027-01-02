// League screens check (26dh). Not part of `npm run check`: it needs Playwright and Chromium.
//   node tools/league-ui-check.js [shotsFolder]
// Demo mode, no server: creates a league with four divisions (4 games, 6 games, 16 and 21 points), guests and results through the real forms and
// actions, then opens every league page of the organizer, a permanent player and a guest at 1440, 768 and 390 px in light and dark. Fails on a
// JavaScript error, sideways scrolling, a missing GUEST label / home division, or when a day opens without the review being confirmed.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/js/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.PADEL_CONFIG={supabaseUrl:'',supabaseAnonKey:'',sheetsUrl:''};"); }
  const f = path.join(ROOT, p); if (p === '/service-worker.js' || f.indexOf(ROOT) !== 0) { res.writeHead(404); return res.end(); }
  fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b); });
}).listen(0);
const SIZES = [['1440', 1440, 900], ['768', 768, 1024], ['390', 390, 844]], problems = [];
(async () => {
  const b = await chromium.launch(); let pages = 0;
  await Promise.all(SIZES.flatMap((z) => ['default', 'dark'].map((t) => [z, t])).map(async ([[tag, w, h], theme]) => {
    const pg = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: OUT ? 2 : 1 }), at = (m) => problems.push(tag + ' ' + theme + ' ' + m);
    await pg.addInitScript(() => { try { sessionStorage.setItem('padel.splash', '1'); } catch (e) {} });
    pg.on('pageerror', (e) => at('error: ' + e.message)); pg.on('dialog', (d) => d.accept());
    await pg.goto(`http://localhost:${srv.address().port}/#/login`); await pg.waitForTimeout(500);
    const as = (name) => pg.evaluate(({ name, theme }) => { const UI = window.PadelUI, S = UI.S; document.documentElement.setAttribute('data-theme', theme); UI.applyTheme = () => theme;
      const me = S.state.players.find((p) => p.username === name || p.id === name); me.email = me.email || 'player@example.com'; S.setSession({ userId: me.id, token: 'x', role: me.role }); UI.render(true); }, { name, theme });
    const go = async (r) => { await pg.evaluate((r) => { location.hash = '#/' + r; }, r); await pg.waitForTimeout(60); await pg.evaluate(() => window.PadelUI.render(true)); await pg.waitForTimeout(200); };
    const look = async (name, must) => {
      pages++;
      const m = await pg.evaluate(() => ({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, text: document.body.innerText, inner: [...document.querySelectorAll('.lg-review, .modal')].some((e) => e.scrollWidth > e.clientWidth + 2) }));
      if (m.wide || m.inner) at(name + ': wider than the screen');
      if (await pg.evaluate(() => document.body.classList.contains('combo-open'))) at(name + ': the page stays dimmed after a player was picked');
      (must || []).forEach((t) => { if (!m.text.toLowerCase().includes(t.toLowerCase())) at(name + ': missing "' + t + '"'); });
      if (OUT) await pg.screenshot({ path: path.join(OUT, name + '-' + tag + '-' + theme + '.jpg'), type: 'jpeg', quality: 85, fullPage: !/review/.test(name) });
    };
    await as('admin'); await go('league');
    // the create form: the number of divisions draws one block per division and keeps what was typed
    await pg.click('details.card summary:has-text("Add another league")');
    await pg.fill('[data-form="league-new"] [name=name]', 'Demo Cup'); await pg.selectOption('[data-form="league-new"] [name=gender]', 'FEMALE'); await pg.fill('[name=divName_1]', 'Premier');      await pg.fill('[name=divisions]', '4'); await pg.waitForTimeout(80);
    if (await pg.inputValue('[name=divName_1]') !== 'Premier' || await pg.locator('.lg-divcfg').count() !== 4) at('create form: division rows');
    await pg.fill('[name=divName_1]', 'Division 1');
    for (const [i, sys, t] of [[1, 'GAMES', 4], [2, 'GAMES', 6], [3, 'POINTS', 16], [4, 'POINTS', 21]]) { await pg.selectOption(`[name=scoringSystem_${i}]`, sys); await pg.fill(`[name=scoringTarget_${i}]`, String(t)); }
    await pg.fill('[data-form="league-new"] [name=startTime]', '08:00'); await pg.check('[data-form="league-new"] [name=court] >> nth=0', { force: true }); await pg.check('[data-form="league-new"] [name=court] >> nth=1', { force: true });
    await look('create', ['Division Configuration', 'Division 4']);
    await pg.click('[data-form="league-new"] button[type=submit]'); await pg.waitForTimeout(500);
    const ids = await pg.evaluate(async () => {
      const UI = window.PadelUI, S = UI.S, E = UI.E, l = S.state.leagues.find((x) => x.name === 'Demo Cup'), ds = E.divisionsOfLeague(S.state, l.id), act = async (n, a) => { const r = await S.act(n, a); if (!r.ok) throw new Error(n + ': ' + r.error); return r; };
      for (let i = 1; i <= 30; i++) S.state.players.push(Object.assign({}, S.state.players.find((p) => p.role === 'player'), { id: 'demo' + i, username: 'demo' + i, firstName: i === 1 ? 'Reine' : 'Player' + i, lastName: 'Demo', gender: 'FEMALE', email: 'x@example.com', photoUrl: '', authId: '' }));
      const N = [8, 8, 7, 6]; let k = 1; for (let d = 0; d < 4; d++) for (let i = 0; i < N[d]; i++) await act('addLeagueMember', { leagueId: l.id, divisionId: ds[d].id, playerId: 'demo' + k++ });
      await act('addLeagueWaiting', { leagueId: l.id, playerId: 'demo16' });
      return { l: l.id, d: ds.map((d) => d.id) };
    });
    // the guest is added with the picker on the screen
    await go(`league/${ids.l}?tab=divisions&div=${ids.d[3]}`); await pg.click('summary:has-text("Add guest for week 1")'); await pg.click('[data-act="lg-guest-add"][data-value="demo1"]'); await pg.waitForTimeout(400);
    await look('division4', ['GUEST', 'Home Division: Division 1', 'Guest In: Division 4', 'Make permanent here', 'Division 4\n7/8', '7 / 8', '6 permanent + 1 guest (week 1)']);
    await go(`league/${ids.l}?tab=weekly&week=1`); await pg.click('[data-act="lg-open-week"]'); await pg.waitForTimeout(400);
    await go(`league/${ids.l}?tab=weekly&week=1&div=${ids.d[3]}&sec=confirm`); await look('confirm', ['GUEST', 'Home Division: Division 1']);
    await as('demo1'); await go('league?league=' + ids.l); await look('guest-player-open', ['Guest day', 'Home Division: Division 1', 'Yes, I play']);
    await as('admin');
    const half = await pg.evaluate(async ({ l, d }) => {
      const UI = window.PadelUI, S = UI.S, E = UI.E, act = async (n, a) => { const r = await S.act(n, a); if (!r.ok) throw new Error(n + ': ' + r.error); };
      for (const did of d) { const w = E.weeksOf(S.state, did)[0]; for (const e of E.entriesOfWeek(S.state, w.id).slice()) await act('setLeagueAttendance', { entryId: e.id, confirmed: 'YES' }); await act('generateLeagueMatches', { weekId: w.id, allowShort: true }); }
    }, ids).catch((e) => at('play: ' + e.message)); void half;
    await go(`league/${ids.l}?tab=weekly&week=1&div=${ids.d[3]}&sec=matches`);
    await pg.fill('.lg-match [data-side=home] >> nth=0', '12'); const other = await pg.inputValue('.lg-match [data-side=away] >> nth=0'); if (other !== '9') at('score entry: 12 of 21 should give 9, got ' + other);
    await look('scores', ['21 points']);
    await pg.evaluate(async ({ d }) => {
      const UI = window.PadelUI, S = UI.S, E = UI.E;
      for (const did of d) { const w = E.weeksOf(S.state, did)[0], T = E.weekTotalGames(S.state, w); for (const m of E.leagueMatchesOfWeek(S.state, w.id).slice()) { const g = m.homePlayerIds.includes('demo1') ? T : m.awayPlayerIds.includes('demo1') ? 0 : (m.slot * 5) % (T + 1); const r = await S.act('saveLeagueMatch', { matchId: m.id, home: g }); if (!r.ok) throw new Error(r.error); } }
    }, ids);
    await go(`league/${ids.l}?tab=weekly&week=1&div=${ids.d[3]}&sec=matches`); await look('day-done', ['GUEST', 'no points', 'permanent relegations']);
    await go(`league/${ids.l}?tab=rankings&div=${ids.d[3]}`); await look('ranking', ['GUEST', 'Home Division: Division 1', 'no ranking points']);
    await go(`league/${ids.l}?tab=overview`); await look('overview', ['Review promotion and relegation', '21 points', 'Permanent relegations this week']);
    await pg.click('[data-act="lg-review"]'); await pg.waitForTimeout(250); await look('review', ['Review before week 2', 'Guests leaving', 'Free places', 'Waiting list']);
    const open = () => pg.evaluate(({ d }) => window.PadelUI.E.weeksOf(window.PadelUI.S.state, d[0])[1].status, ids);
    if (await open() !== 'SCHEDULED') at('the day opened before the review was confirmed');
    await pg.click('[data-act="lg-review-yes"]'); await pg.waitForTimeout(500); if (await open() !== 'OPEN') at('the confirmed day did not open');
    await go(`league/${ids.l}?tab=log`); await look('log', ['Guest assigned', 'Promoted', 'By']);
    await go(`league/${ids.l}?tab=settings`); await look('settings', ['Division Configuration', 'Add a division']);
    await go(`league/${ids.l}?tab=stats`); await look('stats', ['do not all count the same way']);
    await go(`league/${ids.l}?tab=divisions&div=waiting`); await look('waiting');
    await as('demo1'); await go('league?league=' + ids.l); await look('guest-player', ['Guest appearances', 'Guest In: Division 4', 'Official league statistics']);
    // a player of Division 4 who is still in the league (the draw is random; whoever dropped to the waiting list no longer sees it)
    const stay = await pg.evaluate(({ l, d }) => { const UI = window.PadelUI, st = UI.S.state, w = UI.E.weeksOf(st, d[3])[0], here = UI.E.entriesOfWeek(st, w.id).map((e) => e.playerId);
      return st.leagueMembers.find((m) => m.leagueId === l && m.kind === 'MEMBER' && m.playerId !== 'demo1' && here.includes(m.playerId)).playerId; }, ids);
    await as(stay); await go('league?league=' + ids.l + '&week=1&div=' + ids.d[3]); await look('player', ['GUEST', '21 points']);
    await pg.close();
  }));
  await b.close(); srv.close();
  problems.forEach((p) => console.log('PROBLEM ' + p)); console.log(pages + ' pages checked, ' + problems.length + ' problems'); process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
