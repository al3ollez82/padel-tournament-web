// Run with: node tests/v26bg.test.js   (v26bg: Social Media Manager, phase 2. Menu section, pages, access denied, no secrets in the browser.)
// The server side (HTTP 401 / 403 / 404 / 422 from the "smm" edge function) is tested in supabase/tests/api.test.mjs.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

function world() {
  const s = E.emptyState();
  const mk = (id, role, extra) => s.players.push(Object.assign({ id, username: id, firstName: id, lastName: 'Zed', gender: 'MALE', level: 'ADVANCED', role, is_jvt_resident: true, approval_status: 'APPROVED', is_approved: true }, extra || {}));
  mk('adm', 'admin'); mk('org', 'organizer'); mk('pl', 'player');
  return s;
}
/** Loads the browser modules in a sandbox. answers(action) decides what the fake server replies to S.smm. */
function loadUi(state, userId, mode, answers) {
  const calls = [];
  const el = () => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {} });
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: el() };
  const me = () => E.playerById(state, userId);
  const now = (v) => ({ then(f) { f(v); return now(v); } });      // a promise that settles at once, so a render sees the reply
  const store = { state, mode, session: { userId, token: 't' }, me, role: () => (me() || {}).role || 'player', isOrganizer: () => E.isOrganizerRole((me() || {}).role), isRemote: () => mode !== 'demo', act: () => Promise.resolve({ ok: true }), subscribe() {},
    whatsapp: () => new Promise(() => {}), whatsappPref: () => new Promise(() => {}), setWhatsappPref: () => new Promise(() => {}),
    smm: (a, args) => { calls.push([a, args]); return now(answers ? answers(a, args) : { ok: false, error: 'x' }); } };
  const win = { PadelEngine: E, PadelStore: store, PADEL_CONFIG: {}, addEventListener() {}, location: { hash: '' },
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
  win.window = win; win.document = doc;
  const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
  ['ui.js', 'profile.js', 'player.js', 'menu.js', 'whatsapp.js', 'social.js'].forEach((f) => vm.runInContext(rd('js/' + f), ctx, { filename: f }));
  const UI = win.PadelUI; UI.render = () => {};
  UI.route = { parts: ['coach'], query: {} };
  return { UI, calls };
}
const PAGES = ['Dashboard', 'Campaigns', 'Media Library', 'Post Studio', 'Reel Studio', 'Stories &amp; Highlights', 'Approval Centre', 'Publishing History', 'Settings'];
const meOk = (role) => (a) => a === 'smm/me' ? { ok: true, role, can: {} } : a === 'settings/get' ? { ok: true, brand: { account: '@JVT.PAdel.Lovers', colors: { red: '#D92532' } } } :
  a === 'settings/access' ? { ok: true, items: [{ playerId: 'adm', name: 'Ali', role: 'admin', enabled: true }, { playerId: 'org', name: 'Olga', role: 'organizer', enabled: false }] } : { ok: true };

test('version is 26bg-1 or later', () => assert.ok(/^26b[g-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('the app loads js/social.js after the menu and caches it offline', () => {
  const html = rd('index.html');
  assert.ok(html.includes('<script src="js/social.js"></script>'));
  assert.ok(html.indexOf('js/menu.js') < html.indexOf('js/social.js') && html.indexOf('js/social.js') < html.indexOf('js/app.js'));
  assert.ok(rd('service-worker.js').includes("'js/social.js'"));
});

test('menu: admins and organizers on Supabase see the Social Media Manager section with all nine pages', () => {
  for (const id of ['adm', 'org']) {
    const { UI } = loadUi(world(), id, 'supabase', meOk(id === 'adm' ? 'admin' : 'organizer'));
    const html = UI.menuPanel(true);
    assert.ok(html.includes('<span>Social Media Manager</span>'), id);
    PAGES.forEach((p) => assert.ok(html.includes('<span>' + p + '</span>'), id + ' ' + p));
    assert.ok(html.includes('href="#/coach/social"') && html.includes('href="#/coach/social/approvals"'));
  }
});

test('menu: players never see the section, and nothing is asked of the server for them', () => {
  const { UI, calls } = loadUi(world(), 'pl', 'supabase', meOk('player'));
  const html = UI.menuPanel(false);
  assert.ok(!/Social Media Manager|coach\/social/.test(html));
  assert.ok(!/Social Media Manager/.test(UI.menuPanel(true)), 'even if a caller passes org = true, the role decides');
  assert.deepStrictEqual(calls, []);
});

test('menu: hidden in demo mode, and hidden for an organizer the server refuses (403)', () => {
  assert.ok(!/Social Media Manager/.test(loadUi(world(), 'adm', 'demo').UI.menuPanel(true)));
  const { UI } = loadUi(world(), 'org', 'supabase', () => ({ ok: false, error: 'switched off', forbidden: true }));
  assert.ok(!/Social Media Manager/.test(UI.menuPanel(true)));
});

test('menu: the existing entries are unchanged for players and organizers', () => {
  const p = loadUi(world(), 'pl', 'supabase').UI.menuPanel(false);
  ['Alerts', 'Partner requests', 'Settings', 'Logout'].forEach((t) => assert.ok(p.includes(t), t));
  const o = loadUi(world(), 'org', 'supabase', meOk('organizer')).UI.menuPanel(true);
  ['Organizer alerts', 'Registrations', 'Players', 'Organizers', 'Settings', 'Logout'].forEach((t) => assert.ok(o.includes(t), t));
  assert.ok(!o.includes('WhatsApp'), 'WhatsApp stays admin-only');
});

test('pages: a player opening a #/coach/social address gets Access denied and no server call', () => {
  const { UI, calls } = loadUi(world(), 'pl', 'supabase', meOk('player'));
  ['', 'settings', 'approvals'].forEach((p) => {
    UI.route = { parts: ['coach', 'social'].concat(p ? [p] : []), query: {} };
    const html = UI.views.coach_social();
    assert.ok(/Access denied/.test(html) && !/Organizer access/.test(html), p);
  });
  assert.deepStrictEqual(calls, []);
});

test('pages: the router already sends non-organizers away from every #/coach address', () => {
  assert.ok(/if \(session && !org && \(name\.indexOf\('coach'\) === 0/.test(rd('js/app.js')));
});

test('pages: every page opens for an organizer, with the sub-navigation; an unknown page is not found', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', meOk('organizer'));
  ['', 'campaigns', 'media', 'post', 'reel', 'stories', 'approvals', 'history', 'settings'].forEach((p) => {
    UI.route = { parts: ['coach', 'social'].concat(p ? [p] : []), query: {} };
    const html = UI.views.coach_social();
    assert.ok(html.includes('smm-nav') && !/Access denied/.test(html), p);
    PAGES.forEach((t) => assert.ok(html.includes('>' + t + '</a>'), p + ' ' + t));
  });
  UI.route = { parts: ['coach', 'social', 'nope'], query: {} };
  assert.ok(/Page not found/.test(UI.views.coach_social()));
});

test('settings: only admins see and change organizer access; organizers see the brand only', () => {
  const a = loadUi(world(), 'adm', 'supabase', meOk('admin'));
  a.UI.route = { parts: ['coach', 'social', 'settings'], query: {} };
  const ha = a.UI.views.coach_social();
  assert.ok(/Organizer access/.test(ha) && ha.includes('data-change="smm-access"') && ha.includes('#D92532'));
  assert.ok(a.calls.some((c) => c[0] === 'settings/access'));
  const o = loadUi(world(), 'org', 'supabase', meOk('organizer'));
  o.UI.route = { parts: ['coach', 'social', 'settings'], query: {} };
  const ho = o.UI.views.coach_social();
  assert.ok(!/Organizer access/.test(ho) && !ho.includes('smm-access') && /Brand/.test(ho));
  assert.ok(!o.calls.some((c) => c[0] === 'settings/access'), 'an organizer never asks for the access list');
});

test('settings: switching an organizer off sends one call and re-reads the list', () => {
  const a = loadUi(world(), 'adm', 'supabase', meOk('admin'));
  a.UI.route = { parts: ['coach', 'social', 'settings'], query: {} }; a.UI.views.coach_social();
  a.UI.changes['smm-access']({ checked: false, dataset: { id: 'org' } });
  const set = a.calls.filter((c) => c[0] === 'settings/access/set');
  assert.deepStrictEqual(set.map((c) => [c[1].playerId, c[1].enabled]), [['org', false]]);
});

test('pages: an organizer switched off by an admin gets Access denied; demo mode explains the server is needed', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', () => ({ ok: false, error: 'off', forbidden: true }));
  UI.route = { parts: ['coach', 'social'], query: {} };
  assert.ok(/Access denied/.test(UI.views.coach_social()) && /switched off/.test(UI.views.coach_social()));
  const d = loadUi(world(), 'adm', 'demo'); d.UI.route = { parts: ['coach', 'social'], query: {} };
  assert.ok(/needs the Supabase server/.test(d.UI.views.coach_social()));
});

test('no Instagram, Meta or Anthropic secrets or endpoints in the browser code', () => {
  const browser = rd('js/social.js') + rd('js/store.js') + rd('js/config.js');
  assert.ok(!/graph\.instagram\.com|graph\.facebook\.com|api\.anthropic\.com|access_token|META_APP_SECRET|service_role/i.test(browser.replace(/NEVER paste the service_role key here/, '')));
  assert.ok(rd('js/store.js').includes("'/functions/v1/' + (fn || 'api')"), 'store talks to the smm function through the same client');
});

test('server: every smm action is in the permission table, and the migration is in both SQL test lists', () => {
  const core = rd('supabase/functions/smm/core.js');
  const perms = [...core.matchAll(/^\s+'([a-zA-Z/]+)': ROLE\.(ORG|ADMIN|PUBLIC|WORKER|CRON),/gm)].map((m) => m[1]);
  const acts = [...core.slice(core.indexOf('const actions = {')).matchAll(/^\s{4}'([a-zA-Z/]+)': async/gm)].map((m) => m[1]);
  assert.deepStrictEqual(acts.slice().sort(), perms.slice().sort());
  assert.ok(rd('supabase/tests/run.mjs').includes("'43_social_media.sql'") && rd('supabase/tests/api.test.mjs').includes("'43_social_media.sql'"));
  assert.ok(!/alter table public\.(players|tournaments|leagues|media)\b/.test(rd('supabase/43_social_media.sql')), 'no existing table is changed');
});

console.log(passed + ' v26bg tests passed');
