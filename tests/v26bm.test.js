// Run with: node tests/v26bm.test.js   (v26bm: Social Media Manager, phase 8. Instagram connection, Publish buttons, Publishing History.)
// The server side (sign-in, encrypted token, approval gate, carousel processing, retries, schedule, 403 for players) is tested in supabase/tests/api.test.mjs.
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
const J = (x) => JSON.parse(JSON.stringify(x));
const at = (UI, parts, query) => { UI.route = { parts: ['coach', 'social'].concat(parts), query: query || {} }; return UI.views.coach_social(); };
const last = (calls, a) => J(calls.filter((c) => c[0] === a).pop()[1]);

const post = (o) => Object.assign({ id: 'pst_1', campaignId: 'cmp_1', kind: 'POST', title: 'Cup <post>', caption: 'Hi', hashtags: ['JVTPadel'], altText: '', items: ['ast_1'], coverId: 'ast_1',
  storyboard: null, musicId: '', issues: [], blocked: false, status: 'APPROVED', contentHash: 'hash1', ready: [], review: { last: null, submitted: null, count: 0 }, publish: null, permalink: '', publishedAt: null }, o || {});
const IG = (o) => Object.assign({ configured: true, missing: [], connected: false, status: 'DISCONNECTED', username: '', accountType: '', expiresAt: '', daysLeft: 0, lastError: '' }, o || {});
const server = (role, p, extra) => (a, args) => {
  extra = extra || {};
  if (a === 'smm/me') return { ok: true, role, can: {} };
  if (a === 'posts/get') return { ok: true, post: p || post(), campaign: { id: 'cmp_1', title: 'Winter Cup' }, assets: [{ id: 'ast_1', kind: 'PHOTO', mime: 'image/jpeg', title: 'a', url: 'https://x.test/a.jpg', thumbUrl: 'https://x.test/a.jpg' }], music: [] };
  if (a === 'ig/status') return { ok: true, instagram: extra.ig || IG() };
  if (a === 'ig/connectUrl') return { ok: true, url: 'https://www.instagram.com/oauth/authorize?client_id=1&state=s' };
  if (a === 'ig/disconnect' || a === 'ig/refresh') return { ok: true, instagram: IG() };
  if (a === 'publish/now') return extra.publish || { ok: true, publish: { status: 'PUBLISHED' }, post: post({ status: 'PUBLISHED' }) };
  if (a === 'publish/history') return { ok: true, instagram: extra.ig || IG({ connected: true, username: 'jvt.padel.lovers' }), items: extra.items || [
    { id: 'pub_2', postId: 'pst_1', postTitle: 'Cup <post>', kind: 'POST', status: 'PUBLISHED', permalink: 'https://www.instagram.com/p/X/', error: '', by: 'Olga Zed', startedAt: '2026-12-07T10:00:00Z' },
    { id: 'pub_1', postId: 'pst_r', postTitle: 'Reel', kind: 'REEL', status: 'FAILED', permalink: '', error: 'Format <bad>', by: 'Ali Zed', startedAt: '2026-12-07T09:00:00Z' }] };
  if (a === 'approval/queue') return { ok: true, selfApprove: true, items: [], approved: [post({ campaignTitle: 'Winter Cup' })] };
  if (a === 'approval/history') return { ok: true, items: [] };
  if (a === 'settings/get') return { ok: true, brand: { account: '@JVT.PAdel.Lovers', colors: {} }, approval: { selfApprove: true } };
  if (a === 'settings/access') return { ok: true, items: [] };
  if (a === 'music/list') return { ok: true, items: [] };
  return { ok: true };
};

test('version is 26bm-1 or later', () => assert.ok(/^26b[m-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('settings: admins connect Instagram; the sign-in page opens; organizers only see the status', () => {
  const a = loadUi(world(), 'adm', 'supabase', server('admin'));
  const h = at(a.UI, ['settings']);
  assert.ok(/Instagram connection/.test(h) && h.includes('data-act="smm-ig-connect"') && /official Instagram API/.test(h));
  a.UI.acts['smm-ig-connect']({ dataset: {} });
  assert.ok(a.calls.some((c) => c[0] === 'ig/connectUrl'));
  const o = loadUi(world(), 'org', 'supabase', server('organizer')).UI;
  const ho = at(o, ['settings']); assert.ok(!ho.includes('smm-ig-connect') && /An admin connects the account/.test(ho));
});

test('settings: connected account, expiry, renew and disconnect (admin); missing secrets are named; the sign-in result is shown', () => {
  const ig = IG({ connected: true, status: 'CONNECTED', username: 'jvt<padel>', accountType: 'BUSINESS', expiresAt: '2027-02-05T00:00:00Z', daysLeft: 60, lastError: 'Old <error>' });
  const a = loadUi(world(), 'adm', 'supabase', server('admin', null, { ig }));
  const h = at(a.UI, ['settings'], { ig: 'connected' });
  assert.ok(h.includes('@jvt&lt;padel&gt;') && /2027-02-05 \(60 days\)/.test(h) && h.includes('data-act="smm-ig-disconnect"') && h.includes('data-act="smm-ig-refresh"') && /Instagram is connected\./.test(h) && h.includes('Old &lt;error&gt;'));
  a.UI.acts['smm-ig-disconnect']({ dataset: {} }); a.UI.acts['smm-ig-refresh']({ dataset: {} });
  assert.ok(a.calls.some((c) => c[0] === 'ig/disconnect') && a.calls.some((c) => c[0] === 'ig/refresh'));
  const o = loadUi(world(), 'org', 'supabase', server('organizer', null, { ig })).UI;
  const ho = at(o, ['settings']); assert.ok(/Connected to/.test(ho) && !ho.includes('smm-ig-disconnect') && !ho.includes('Old &lt;error&gt;'), 'errors and controls are for admins');
  const m = loadUi(world(), 'adm', 'supabase', server('admin', null, { ig: IG({ configured: false, missing: ['SMM_META_APP_ID', 'SMM_TOKEN_KEY'] }) })).UI;
  assert.ok(/SMM_META_APP_ID, SMM_TOKEN_KEY/.test(at(m, ['settings'])));
  const d = loadUi(world(), 'adm', 'supabase', server('admin')).UI;
  assert.ok(/sign-in was cancelled/.test(at(d, ['settings'], { ig: 'denied' })));
});

test('studio: approved content has a Publish button that sends only the id; publishing, published and failed states', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const h = at(UI, ['post', 'pst_1']);
  assert.ok(h.includes('data-act="smm-publish" data-id="pst_1" data-title="Cup &lt;post&gt;"'));
  let toast = ''; UI.toast = (m) => { toast = m; };
  UI.acts['smm-publish']({ dataset: { id: 'pst_1', title: 'Cup' } });
  assert.deepStrictEqual(last(calls, 'publish/now'), { id: 'pst_1' }); assert.strictEqual(toast, 'Published on Instagram.');
  const ing = loadUi(world(), 'org', 'supabase', server('organizer', post({ status: 'PUBLISHING' }))).UI;
  const hi = at(ing, ['post', 'pst_1']); assert.ok(/Instagram is processing it/.test(hi) && !hi.includes('data-act="smm-publish"'));
  const done = loadUi(world(), 'org', 'supabase', server('organizer', post({ status: 'PUBLISHED', permalink: 'https://www.instagram.com/p/Z/', publishedAt: '2026-12-07T10:00:00Z' }))).UI;
  const hd = at(done, ['post', 'pst_1']); assert.ok(hd.includes('href="https://www.instagram.com/p/Z/"') && /locked/.test(hd) && !hd.includes('data-form="smmSubmit"'));
  const bad = loadUi(world(), 'org', 'supabase', server('organizer', post({ status: 'FAILED', publish: { status: 'FAILED', error: 'Format <bad>' } }))).UI;
  const hb = at(bad, ['post', 'pst_1']); assert.ok(hb.includes('Publishing failed: Format &lt;bad&gt;') && /Try publishing again/.test(hb));
  const draft = loadUi(world(), 'org', 'supabase', server('organizer', post({ status: 'DRAFT' }))).UI;
  assert.ok(!at(draft, ['post', 'pst_1']).includes('data-act="smm-publish"'), 'drafts have no Publish button');
});

test('publish refused or processing: the message is shown', () => {
  const r = loadUi(world(), 'org', 'supabase', server('organizer', null, { publish: { ok: false, error: 'Instagram is not connected.' } }));
  let toast = ''; r.UI.toast = (m) => { toast = m; };
  at(r.UI, ['post', 'pst_1']); r.UI.acts['smm-publish']({ dataset: { id: 'pst_1' } }); assert.strictEqual(toast, 'Instagram is not connected.');
  const p = loadUi(world(), 'org', 'supabase', server('organizer', null, { publish: { ok: true, publish: { status: 'PROCESSING' } } }));
  let t2 = ''; p.UI.toast = (m) => { t2 = m; };
  at(p.UI, ['post', 'pst_1']); p.UI.acts['smm-publish']({ dataset: { id: 'pst_1' } }); assert.ok(/processing/.test(t2));
});

test('Approval Centre: approved items can be published from the list', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const h = at(UI, ['approvals']); assert.ok(/Approved, ready to publish/.test(h) && h.includes('data-act="smm-publish" data-id="pst_1"'));
});

test('Publishing History: every attempt with its status, link and error (escaped)', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const h = at(UI, ['history']);
  assert.ok(calls.some((c) => c[0] === 'publish/history') && /Publishing to <b>@jvt\.padel\.lovers<\/b>/.test(h));
  assert.ok(h.includes('Cup &lt;post&gt;') && h.includes('href="https://www.instagram.com/p/X/"') && h.includes('Format &lt;bad&gt;') && /Failed/.test(h) && h.includes('href="#/coach/social/reel/pst_r"'));
  assert.ok(!/Coming in phase/.test(h));
  const e = loadUi(world(), 'org', 'supabase', server('organizer', null, { items: [], ig: IG() })).UI;
  assert.ok(/Nothing has been published yet/.test(at(e, ['history'])) && /An admin connects it in Settings/.test(at(e, ['history'])));
});

test('players get Access denied on history and settings and no server call', () => {
  const { UI, calls } = loadUi(world(), 'pl', 'supabase', server('player'));
  [['history'], ['settings']].forEach((x) => assert.ok(/Access denied/.test(at(UI, x)), x[0])); assert.deepStrictEqual(calls, []);
});

test('no Instagram or Meta secret in the browser code; only official endpoints in the server', () => {
  const js = rd('js/social.js'), ig = rd('supabase/functions/smm/instagram.js');
  assert.ok(!/SMM_IG_APP_SECRET|SMM_META_APP_SECRET|SMM_TOKEN_KEY|access_token|client_secret/.test(js), 'the browser never handles secrets or tokens');
  const hosts = [...ig.matchAll(/https:\/\/([a-z.]+)\//g)].map((m) => m[1]).filter((h) => h !== 'developers.facebook.com');
  assert.deepStrictEqual([...new Set(hosts)].sort(), ['graph.facebook.com', 'www.facebook.com']);      // v26bo: Facebook Login for Business
});

test('migration 49: closed tables, one account row, nothing outside the module changed, in both test lists', () => {
  const sql = rd('supabase/49_social_instagram.sql');
  assert.ok(/check \(id = 'main'\)/.test(sql) && /token_encrypted/.test(sql) && !/token text|access_token/.test(sql));
  assert.ok(/enable row level security/.test(sql) && !/create policy/i.test(sql) && /revoke all on public\.smm_instagram_account, public\.smm_oauth_states, public\.smm_publish_log/.test(sql) && !/alter table public\.(?!smm_)/.test(sql));
  assert.ok(rd('supabase/tests/run.mjs').includes("'49_social_instagram.sql'") && rd('supabase/tests/api.test.mjs').includes("'49_social_instagram.sql'"));
});

console.log(passed + ' v26bm tests passed');
