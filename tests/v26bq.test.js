// Run with: node tests/v26bq.test.js   (v26bq: carousels publish every photo in order, cover first; Reel renders never wait forever.)
// The server side (payload check, audit trail, worker start, time limits, stop and retry) is tested in supabase/tests/api.test.mjs.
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

const asset = (id, kind) => ({ id, kind: kind || 'PHOTO', mime: kind === 'VIDEO' ? 'video/mp4' : 'image/jpeg', title: 'Photo ' + id, url: 'https://x.test/' + id + '.jpg', thumbUrl: 'https://x.test/' + id + '.jpg' });
const ASSETS = ['a1', 'a2', 'a3', 'a4'].map((id) => asset(id));
const post = (o) => Object.assign({ id: 'pst_1', campaignId: 'cmp_1', kind: 'CAROUSEL', title: 'Cup', caption: 'Hi', hashtags: ['JVTPadel'], altText: '', items: ['a1', 'a2', 'a3', 'a4'], coverId: 'a1',
  storyboard: null, musicId: '', issues: [], blocked: false, status: 'DRAFT', contentHash: 'h1', ready: [], review: { last: null, submitted: null, count: 0 }, publish: null, permalink: '', publishedAt: null }, o || {});
const WORKER = (o) => Object.assign({ ready: true, secretSet: true, via: 'GITHUB', problem: '', alive: false, lastSeen: null, lastWorker: '', missing: [], message: '' }, o || {});
const server = (role, p, extra) => (a, args) => {
  extra = extra || {};
  if (a === 'smm/me') return { ok: true, role, can: {} };
  if (a === 'posts/get') return { ok: true, post: p || post(), campaign: { id: 'cmp_1', title: 'Winter Cup' }, assets: ASSETS, music: [] };
  if (a === 'posts/update') return { ok: true, post: Object.assign(p || post(), args.fields) };
  if (a === 'worker/health') return { ok: true, worker: extra.worker || WORKER() };
  if (a === 'reel/render') return extra.render || { ok: true, started: true, job: { id: 'job_1', status: 'QUEUED', startedVia: 'GITHUB' } };
  if (a === 'reel/cancel') return { ok: true, post: p };
  if (a === 'ig/status') return { ok: true, instagram: { configured: true, missing: [], connected: true } };
  if (a === 'settings/get') return { ok: true, brand: { account: '@JVT.PAdel.Lovers', colors: {} }, approval: { selfApprove: true } };
  if (a === 'settings/access') return { ok: true, items: [] };
  if (a === 'music/list') return { ok: true, items: [] };
  if (a === 'publish/history') return { ok: true, instagram: { connected: true, username: 'jvt' }, items: extra.items || [] };
  if (a === 'approval/queue') return { ok: true, selfApprove: true, items: [Object.assign(post({ status: 'IN_REVIEW', campaignTitle: 'Winter Cup' }), { media: ASSETS })], approved: [] };
  if (a === 'approval/history') return { ok: true, items: [] };
  return { ok: true };
};

test('version is 26bq-1 or later', () => assert.ok(/^26b[q-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('Post Studio: a carousel says all photos are published in order, number 1 is the cover; Cover moves a photo to the front and saves that order', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const h = at(UI, ['post', 'pst_1']);
  assert.ok(/All 4 are published as one carousel, in this order/.test(h) && /1 · Cover/.test(h));
  assert.ok(!h.includes('data-act="smm-cover" data-id="pst_1" data-asset="a1"') && h.includes('data-act="smm-cover" data-id="pst_1" data-asset="a3"'));
  UI.acts['smm-cover']({ dataset: { id: 'pst_1', asset: 'a3' } });
  UI.acts['smm-save']({ dataset: { id: 'pst_1' } });
  const f = last(calls, 'posts/update').fields; assert.deepStrictEqual(f.items, ['a3', 'a1', 'a2', 'a4']); assert.strictEqual(f.coverId, 'a3');
});
test('Post Studio: moving a photo to the front makes it the cover; an old draft with the cover elsewhere is flagged', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['post', 'pst_1']);
  UI.acts['smm-move']({ dataset: { id: 'pst_1', i: '1', d: '-1' } });
  UI.acts['smm-save']({ dataset: { id: 'pst_1' } });
  const f = last(calls, 'posts/update').fields; assert.deepStrictEqual(f.items, ['a2', 'a1', 'a3', 'a4']); assert.strictEqual(f.coverId, 'a2');
  const old = loadUi(world(), 'org', 'supabase', server('organizer', post({ coverId: 'a3' }))).UI;
  assert.ok(/The cover must be the first photo/.test(at(old, ['post', 'pst_1'])));
});
test('Post Studio: a photo post says it publishes one photo and offers to become a carousel', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer', post({ kind: 'POST', items: ['a2'], coverId: 'a2' })));
  const h = at(UI, ['post', 'pst_1']);
  assert.ok(/A photo post publishes exactly one photo/.test(h) && /This campaign has 4 photos/.test(h) && h.includes('data-act="smm-to-carousel"') && !/· Cover/.test(h));
  UI.acts['smm-to-carousel']({ dataset: { id: 'pst_1' }, disabled: false });
  const f = last(calls, 'posts/update').fields; assert.strictEqual(f.kind, 'CAROUSEL'); assert.deepStrictEqual(f.items, ['a2']);
});
test('Approval Centre: the reviewer sees that every photo is published, in order', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer'));
  assert.ok(/All 4 are published as one carousel, in this order. Number 1 is the cover./.test(at(UI, ['approvals'])));
});
const reel = (job) => post({ id: 'pst_r', kind: 'REEL', items: [], coverId: '', storyboard: { scenes: [{ assetId: 'a1', duration: 8 }, { assetId: 'a2', duration: 8 }], musicId: '', endText: '' }, job });
test('Reel Studio: waiting shows the minutes, how the worker was started, a Stop button and the render log', () => {
  const job = { id: 'job_1', status: 'QUEUED', createdAt: new Date(Date.now() - 3 * 60000).toISOString(), startedVia: 'GITHUB', events: [{ at: '2026-12-08T10:00:00Z', step: 'QUEUED' }, { at: '2026-12-08T10:00:01Z', step: 'WORKER_STARTED', via: 'GITHUB' }] };
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer', reel(job)));
  const h = at(UI, ['reel', 'pst_r']);
  assert.ok(/Waiting for the render worker \(started on GitHub Actions/.test(h) && /3 min so far/.test(h) && /within 10 minutes/.test(h) && h.includes('data-act="smm-render-stop"') && /Render log \(2 steps\)/.test(h));
  UI.acts['smm-render-stop']({ dataset: { id: 'pst_r' } }); assert.deepStrictEqual(last(calls, 'reel/cancel'), { id: 'pst_r' });
});
test('Reel Studio: a failed render shows the reason and Render again; no worker set up is said before rendering', () => {
  const failed = { id: 'job_1', status: 'FAILED', createdAt: '2026-12-08T10:00:00Z', log: 'No render worker picked this Reel up within 10 minutes. Check <secrets>.', events: [] };
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer', reel(failed)));
  const h = at(UI, ['reel', 'pst_r']);
  assert.ok(h.includes('Rendering failed: No render worker picked this Reel up within 10 minutes. Check &lt;secrets&gt;.') && /Render again|Render the Reel/.test(h) && !h.includes('smm-render-stop'));
  const none = loadUi(world(), 'org', 'supabase', server('organizer', reel(null), { worker: WORKER({ ready: false, via: '', message: 'No render worker is set up. Add SMM_GITHUB_TOKEN.' }) })).UI;
  assert.ok(/No render worker is set up. Add SMM_GITHUB_TOKEN./.test(at(none, ['reel', 'pst_r'])));
});
test('Reel Studio: a render that could not reach a worker says so at once', () => {
  const r = loadUi(world(), 'org', 'supabase', server('organizer', reel(null), { render: { ok: true, started: false, job: { id: 'job_1', status: 'FAILED', log: 'x' } } }));
  let toast = '', bad = false; r.UI.toast = (m, b) => { toast = m; bad = b; };
  at(r.UI, ['reel', 'pst_r']); r.UI.acts['smm-render']({ dataset: { id: 'pst_r' } });
  assert.ok(/could not be sent to a render worker/.test(toast) && bad === true);
});
test('Settings: the render worker card says whether it is ready, when it was last seen, and what is missing', () => {
  const a = loadUi(world(), 'adm', 'supabase', server('admin', null, { worker: WORKER({ ready: false, via: '', message: 'No render worker is set up.', missing: ['SMM_GITHUB_TOKEN and SMM_GITHUB_REPO (smm function secrets)'] }) })).UI;
  const h = at(a, ['settings']); assert.ok(/Reel render worker/.test(h) && /Worker last seen: never/.test(h) && /Missing: SMM_GITHUB_TOKEN and SMM_GITHUB_REPO/.test(h) && /SMM_URL and the worker secret/.test(h));
  const ok = loadUi(world(), 'adm', 'supabase', server('admin', null, { worker: WORKER({ alive: true, lastSeen: '2026-12-08T10:00:00Z', lastWorker: 'gh' }) })).UI;
  assert.ok(/Ready: Reels start a worker on GitHub Actions/.test(at(ok, ['settings'])));
});
test('Publishing History: the steps show what was sent and in which order', () => {
  const items = [{ id: 'pub_1', postId: 'pst_1', postTitle: 'Cup', kind: 'CAROUSEL', status: 'PUBLISHED', permalink: '', error: '', by: 'O', startedAt: '2026-12-08T10:00:00Z',
    detail: [{ at: '2026-12-08T10:00:00Z', step: 'PAYLOAD', kind: 'CAROUSEL', totalChosen: 4, cover: 'a3', coverPosition: 1, included: [{ n: 1, id: 'a3' }, { n: 2, id: 'a1' }, { n: 3, id: 'a2' }, { n: 4, id: 'a4' }] },
      { at: '2026-12-08T10:00:02Z', step: 'CAROUSEL_CONTAINER', children: 4, container: 'c9' }, { at: '2026-12-08T10:00:09Z', step: 'PUBLISHED', mediaId: 'm1' }] }];
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer', null, { items }));
  const h = at(UI, ['history']);
  assert.ok(/Steps \(3\)/.test(h) && /4 chosen, 4 sent, cover is number 1: 1. a3, 2. a1, 3. a2, 4. a4/.test(h) && /4 items → c9/.test(h) && /media m1/.test(h));
});

console.log(passed + ' v26bq tests passed');
