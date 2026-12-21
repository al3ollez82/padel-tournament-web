// Run with: node tests/v26bh.test.js   (v26bh: Social Media Manager, phase 3. Dashboard and campaign pages.)
// The server side (validation, links to tournaments and leagues, 403 for players) is tested in supabase/tests/api.test.mjs.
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

const camp = (o) => Object.assign({ id: 'cmp_1', kind: 'TOURNAMENT', title: 'Winter Cup', eventDate: '2026-12-20', notes: '', status: 'ACTIVE', tournamentId: 't1', leagueId: '', event: { kind: 'tournament', id: 't1', name: 'Winter Cup', category: 'MEN' }, linkLost: false, createdBy: 'Olga Org', updatedBy: 'Olga Org' }, o || {});
const server = (role, extra) => (a, args) => {
  if (a === 'smm/me') return { ok: true, role, can: {} };
  if (a === 'dashboard') return { ok: true, campaigns: { active: 2, archived: 1, byKind: { TOURNAMENT: 1, TRAINING: 1 } }, recent: [camp(), camp({ id: 'cmp_2', kind: 'TRAINING', title: 'Monday <drills>', event: null, tournamentId: '' })], instagram: { connected: false }, approvals: { waiting: 0 } };
  if (a === 'campaigns/list') return { ok: true, items: [camp()], total: 1 };
  if (a === 'campaigns/get') return { ok: true, campaign: camp(extra && extra.campaign) };
  if (a === 'events/search') return { ok: true, tournaments: [{ id: 't1', name: 'Winter Cup', date: '2026-12-20' }], leagues: [{ id: 'l1', name: 'Ladies League', season: 'Winter', days: [{ date: '2027-01-05', weekNo: 1 }, { date: '2027-01-12', weekNo: 2 }] }] };
  if (a === 'campaigns/create' || a === 'campaigns/update') return { ok: true, campaign: camp({ id: 'cmp_new' }) };
  return { ok: true };
};
const J = (x) => JSON.parse(JSON.stringify(x));      // objects made inside the sandbox have another Object prototype
const at = (UI, parts, query) => { UI.route = { parts: ['coach', 'social'].concat(parts), query: query || {} }; return UI.views.coach_social(); };

test('version is 26bh-1 or later', () => assert.ok(/^26b[h-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('dashboard: counts, recent campaigns (escaped) and a New campaign button', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, []);
  assert.ok(calls.some((c) => c[0] === 'dashboard'));
  assert.ok(/Active campaigns/.test(html) && />2</.test(html) && /Not connected/.test(html) && /Waiting for approval/.test(html));
  assert.ok(html.includes('Monday &lt;drills&gt;') && !html.includes('<drills>'), 'titles are escaped');
  assert.ok(html.includes('href="#/coach/social/campaigns/new"') && html.includes('href="#/coach/social/campaigns/cmp_1"'));
});

test('campaigns: list with filters; the filter form builds the address', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, ['campaigns'], { kind: 'TRAINING', q: 'cup' });
  assert.deepStrictEqual(J(calls.find((c) => c[0] === 'campaigns/list')[1]), { status: 'ACTIVE', kind: 'TRAINING', q: 'cup' });
  assert.ok(html.includes('data-form="smmFilter"') && html.includes('Winter Cup'));
  let went = ''; UI.go = (h) => { went = h; };
  UI.forms.smmFilter(null, { status: 'ARCHIVED', kind: 'LEAGUE', q: 'a b' });
  assert.strictEqual(went, '#/coach/social/campaigns?status=ARCHIVED&kind=LEAGUE&q=a%20b');
});

test('new campaign: tournament picker first; league day shows the league\'s days; training needs title and date', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer'));
  let html = at(UI, ['campaigns', 'new']);
  assert.ok(html.includes('data-form="smmCampaign"') && html.includes('name="tournamentId"') && html.includes('Winter Cup (2026-12-20)'));
  UI.changes['smm-kind']({ value: 'LEAGUE_DAY' });
  UI.changes['smm-draft']({ value: 'l1', dataset: { k: 'leagueId' } });
  html = at(UI, ['campaigns', 'new']);
  assert.ok(html.includes('name="leagueId"') && html.includes('Week 2') && !html.includes('name="tournamentId"'));
  UI.changes['smm-kind']({ value: 'TRAINING' });
  html = at(UI, ['campaigns', 'new']);
  assert.ok(!html.includes('name="leagueId"') && /name="title"[^>]*required/.test(html) && /type="date" name="eventDate"[^>]*required/.test(html));
});

test('new campaign: submitting sends only the fields of that kind and opens the new campaign', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['campaigns', 'new']);
  UI.changes['smm-kind']({ value: 'LEAGUE_DAY' });
  let went = ''; UI.go = (h) => { went = h; };
  UI.forms.smmCampaign(null, { leagueId: 'l1', eventDate: '2027-01-12', title: '', notes: 'Bring the banner' });
  const c = calls.find((x) => x[0] === 'campaigns/create');
  assert.deepStrictEqual(J(c[1]), { fields: { kind: 'LEAGUE_DAY', title: '', notes: 'Bring the banner', eventDate: '2027-01-12', leagueId: 'l1' } });
  assert.strictEqual(went, '#/coach/social/campaigns/cmp_new');
});

test('campaign page: details, edit form with the kind locked, archive and restore', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  let html = at(UI, ['campaigns', 'cmp_1']);
  assert.ok(calls.some((c) => c[0] === 'campaigns/get' && c[1].id === 'cmp_1'));
  assert.ok(/Tournament: Winter Cup \(MEN\)/.test(html) && /Olga Org/.test(html) && html.includes('data-act="smm-archive"') && html.includes('data-v="archive"'));
  html = at(UI, ['campaigns', 'cmp_1'], { edit: '1' });
  assert.ok(html.includes('Edit campaign') && /name="kind"[^>]*disabled/.test(html));
  UI.forms.smmCampaign(null, { tournamentId: 't1', title: 'Winter Cup 2026', notes: '', eventDate: '2026-12-20' });
  assert.deepStrictEqual(J(calls.find((x) => x[0] === 'campaigns/update')[1]), { id: 'cmp_1', fields: { kind: 'TOURNAMENT', title: 'Winter Cup 2026', notes: '', eventDate: '2026-12-20', tournamentId: 't1' } });
  UI.acts['smm-archive']({ dataset: { id: 'cmp_1', v: 'archive' } });
  assert.deepStrictEqual(J(calls.find((x) => x[0] === 'campaigns/archive')[1]), { id: 'cmp_1', archived: true });
  const L = loadUi(world(), 'org', 'supabase', server('organizer', { campaign: { linkLost: true, event: null, tournamentId: '', status: 'ARCHIVED' } })).UI;
  const h2 = at(L, ['campaigns', 'cmp_1']);
  assert.ok(/linked event was deleted/.test(h2) && h2.includes('data-v="restore"'));
});

test('players still get Access denied on the new pages and no server call', () => {
  const { UI, calls } = loadUi(world(), 'pl', 'supabase', server('player'));
  [[], ['campaigns'], ['campaigns', 'new'], ['campaigns', 'cmp_1']].forEach((p) => assert.ok(/Access denied/.test(at(UI, p)), p.join('/')));
  assert.deepStrictEqual(calls, []);
});

test('migration 44 links campaigns to existing tournaments and leagues without changing them', () => {
  const sql = rd('supabase/44_social_campaigns.sql');
  assert.ok(/references public\.tournaments\(id\) on delete set null/.test(sql) && /references public\.leagues\(id\) on delete set null/.test(sql));
  assert.ok(!/alter table public\.(players|tournaments|leagues|"leagueWeeks")/.test(sql) && /enable row level security/.test(sql));
  assert.ok(rd('supabase/tests/run.mjs').includes("'44_social_campaigns.sql'") && rd('supabase/tests/api.test.mjs').includes("'44_social_campaigns.sql'"));
});

console.log(passed + ' v26bh tests passed');
