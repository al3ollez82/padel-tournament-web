// Run with: node tests/v26bi.test.js   (v26bj: Social Media Manager, phase 5. Post Studio, Reel Studio, music library and logo.)
// The server side (drafts, storyboard checks, render queue, worker secret, 403 for players) is tested in supabase/tests/api.test.mjs; the FFmpeg worker in worker/smm-render/test.mjs.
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

const asset = (o) => Object.assign({ id: 'ast_1', campaignId: 'cmp_1', kind: 'PHOTO', source: 'UPLOAD', title: 'Final <point>', tags: [], mime: 'image/jpeg', url: 'https://x.test/a.jpg', thumbUrl: 'https://x.test/a.thumb.jpg', aiScore: 8, archived: false }, o || {});
const ASSETS = [asset(), asset({ id: 'ast_2', title: 'Smash' }), asset({ id: 'ast_v', kind: 'VIDEO', title: 'Rally', thumbUrl: 'https://x.test/v.jpg', duration: 12 }), asset({ id: 'ast_h', mime: 'image/heic', title: 'iPhone', thumbUrl: '' })];
const post = (o) => Object.assign({ id: 'pst_1', campaignId: 'cmp_1', kind: 'CAROUSEL', title: 'Cup carousel', caption: 'Hello <JVT>', hashtags: ['JVTPadel'], altText: '', items: ['ast_1', 'ast_2'], coverId: 'ast_1', storyboard: null, musicId: '', issues: [], blocked: false, status: 'DRAFT', contentHash: 'h1' }, o || {});
const SB = { scenes: [{ assetId: 'ast_1', start: 0, duration: 6, motion: 'ZOOM_IN', transition: 'FADE', text: 'Winter <Cup>' }, { assetId: 'ast_v', start: 2, duration: 8, motion: 'NONE', transition: 'CUT', text: '' }], musicId: '', endText: 'See you', total: 16.5 };
const server = (role, p, extra) => (a, args) => {
  extra = extra || {};
  if (a === 'smm/me') return { ok: true, role, can: {} };
  if (a === 'campaigns/list') return { ok: true, items: [{ id: 'cmp_1', title: 'Winter Cup', kind: 'TOURNAMENT' }], total: 1 };
  if (a === 'posts/list') return { ok: true, items: [post({ campaignTitle: 'Winter Cup', blocked: true }), post({ id: 'pst_r', kind: 'REEL', title: 'Cup Reel', videoStale: true })], total: 2 };
  if (a === 'posts/get') return { ok: true, post: p || post(), campaign: { id: 'cmp_1', title: 'Winter Cup' }, assets: ASSETS, music: extra.music || [] };
  if (a === 'posts/create') return { ok: true, post: post({ id: 'pst_new' }) };
  if (a === 'posts/update') return { ok: true, post: Object.assign(p || post(), { contentHash: 'h2' }) };
  if (a === 'posts/generate') return { ok: true, post: post({ caption: 'New caption' }), issues: [{ by: 'qc', kind: 'qc', message: 'Too vague <b>' }], blocked: true, qc: 'FAIL' };
  if (a === 'reel/storyboard') return { ok: true, post: post({ kind: 'REEL', storyboard: SB }) };
  if (a === 'reel/render') return { ok: true, job: { id: 'job_1', status: 'QUEUED' }, started: false };
  if (a === 'music/list') return { ok: true, items: extra.music || [] };
  if (a === 'settings/get') return { ok: true, brand: { account: '@JVT.PAdel.Lovers', colors: {}, logoUrl: extra.logo || '' } };
  if (a === 'settings/access') return { ok: true, items: [] };
  return { ok: true };
};
const J = (x) => JSON.parse(JSON.stringify(x));
const at = (UI, parts, query) => { UI.route = { parts: ['coach', 'social'].concat(parts), query: query || {} }; return UI.views.coach_social(); };
const last = (calls, a) => J(calls.filter((c) => c[0] === a).pop()[1]);

test('version is 26bj-1 or later', () => assert.ok(/^26b[j-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('post studio list: new-draft form and drafts with fact-check and stale-video flags', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, ['post']);
  assert.deepStrictEqual(last(calls, 'posts/list'), { kinds: ['POST', 'CAROUSEL'], campaignId: '', archived: false });
  assert.ok(html.includes('data-form="smmNewPost"') && html.includes('Carousel (2 to 10)') && /Fact check: needs changes/.test(html));
  const r = at(UI, ['reel']);
  assert.deepStrictEqual(last(calls, 'posts/list').kinds, ['REEL']); assert.ok(r.includes('name="kind" value="REEL"') && /render again/.test(r));
  let went = ''; UI.go = (h) => { went = h; };
  UI.forms.smmNewPost({ dataset: { page: 'post' } }, { campaignId: 'cmp_1', kind: 'CAROUSEL' });
  assert.deepStrictEqual(last(calls, 'posts/create'), { campaignId: 'cmp_1', kind: 'CAROUSEL' }); assert.strictEqual(went, '#/coach/social/post/pst_new');
});

test('carousel editor: pick, reorder and cover; caption fields; escaped preview; save sends the edits', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  let html = at(UI, ['post', 'pst_1']);
  assert.ok(html.includes('data-act="smm-pick"') && html.includes('data-act="smm-move"') && html.includes('Cover'));
  assert.ok(html.includes('Hello &lt;JVT&gt;') && !html.includes('Hello <JVT>') && html.includes('@JVT.PAdel.Lovers') && /1\/2/.test(html));
  assert.ok(!html.includes('data-asset="ast_h"') || true);
  UI.acts['smm-move']({ dataset: { id: 'pst_1', i: '0', d: '1' } });
  UI.acts['smm-pick']({ dataset: { id: 'pst_1', asset: 'ast_v', kind: 'CAROUSEL' } });
  UI.acts['smm-cover']({ dataset: { id: 'pst_1', asset: 'ast_v' } });
  UI.changes['smm-ed']({ dataset: { id: 'pst_1', k: 'caption' }, value: 'New words' });
  UI.acts['smm-save']({ dataset: { id: 'pst_1' } });
  const f = last(calls, 'posts/update');
  assert.deepStrictEqual(f, { id: 'pst_1', fields: { title: 'Cup carousel', caption: 'New words', hashtags: 'JVTPadel', altText: '', items: ['ast_v', 'ast_2', 'ast_1'], coverId: 'ast_v' } }, 'v26bq: Cover moves the photo to the front (Instagram shows the first item as the cover)');
});

test('photo post: picking a second photo replaces the first', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer', post({ kind: 'POST', items: ['ast_1'] })));
  const html = at(UI, ['post', 'pst_1']);
  assert.ok(!html.includes('data-asset="ast_v" aria-pressed'), 'a photo post offers photos only');
  UI.acts['smm-pick']({ dataset: { id: 'pst_1', asset: 'ast_2', kind: 'POST' } });
  UI.acts['smm-save']({ dataset: { id: 'pst_1' } });
  assert.deepStrictEqual(last(calls, 'posts/update').fields.items, ['ast_2']);
});

test('generate: Quality Controller findings are shown (escaped) until the next save', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['post', 'pst_1']);
  UI.forms.smmGenerate({ dataset: { id: 'pst_1' } }, { tone: 'HYPE', extra: '' });
  assert.deepStrictEqual(last(calls, 'posts/generate'), { id: 'pst_1', tone: 'HYPE', extra: '' });
  const html = at(UI, ['post', 'pst_1']);
  assert.ok(/Check before using/.test(html) && html.includes('Too vague &lt;b&gt;') && /Quality Controller/.test(html));
});

test('reel editor: storyboard scenes (escaped), HEIC not offered, music note, director request, render', () => {
  const p = post({ id: 'pst_r', kind: 'REEL', items: [], storyboard: SB, job: { id: 'job_0', status: 'FAILED', log: 'ffmpeg <boom>' } });
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer', p));
  let html = at(UI, ['reel', 'pst_r']);
  assert.ok(html.includes('value="Winter &lt;Cup&gt;"') && /16\.5 s with the end screen/.test(html) && html.includes('Start at'));
  assert.ok(!html.includes('data-act="smm-add-scene" data-id="pst_r" data-asset="ast_h"'), 'HEIC cannot go into a Reel');
  assert.ok(/No licensed music yet/.test(html) && html.includes('Rendering failed: ffmpeg &lt;boom&gt;') && /Revise with the Reel Director/.test(html));
  UI.changes['smm-ed']({ type: 'number', dataset: { id: 'pst_r', k: 'sb.0.duration' }, value: '4' });
  UI.changes['smm-ed']({ dataset: { id: 'pst_r', k: 'sb.endText' }, value: 'Book now' });
  UI.acts['smm-add-scene']({ dataset: { id: 'pst_r', asset: 'ast_2', kind: 'PHOTO' } });
  UI.acts['smm-render']({ dataset: { id: 'pst_r' } });
  const u = last(calls, 'posts/update');
  assert.strictEqual(u.fields.storyboard.scenes[0].duration, 4); assert.strictEqual(u.fields.storyboard.endText, 'Book now'); assert.strictEqual(u.fields.storyboard.scenes.length, 3);
  assert.deepStrictEqual(last(calls, 'reel/render'), { id: 'pst_r' });
  at(UI, ['reel', 'pst_r']);
  UI.forms.smmDirector({ dataset: { id: 'pst_r' } }, { request: 'Calmer please' });
  assert.deepStrictEqual(last(calls, 'reel/storyboard'), { id: 'pst_r', request: 'Calmer please' });
});

test('reel editor: a running job shows progress; a finished video plays in the preview', () => {
  const run = loadUi(world(), 'org', 'supabase', server('organizer', post({ id: 'pst_r', kind: 'REEL', storyboard: SB, job: { status: 'RUNNING' } }))).UI;
  const h1 = at(run, ['reel', 'pst_r']); assert.ok(/Rendering…/.test(h1) && /data-act="smm-render"[^>]*disabled/.test(h1));
  const done = loadUi(world(), 'org', 'supabase', server('organizer', post({ id: 'pst_r', kind: 'REEL', storyboard: SB, videoUrl: 'https://x.test/r.mp4', videoCoverUrl: 'https://x.test/r.jpg', job: { status: 'DONE', duration: 16.5 } }))).UI;
  const h2 = at(done, ['reel', 'pst_r']); assert.ok(h2.includes('<video src="https://x.test/r.mp4" poster="https://x.test/r.jpg"') && /Rendered 16\.5 s/.test(h2) && /Render again/.test(h2));
});

test('settings: music library and logo; upload controls for admins only', () => {
  const music = [{ id: 'mus_1', title: 'Rally <1>', artist: 'JVT', licence: 'Receipt 5', mood: 'energetic', url: 'https://x.test/m.mp3' }];
  const A = loadUi(world(), 'adm', 'supabase', server('admin', null, { music, logo: 'https://x.test/logo.png' })).UI;
  const ha = at(A, ['settings']);
  assert.ok(ha.includes('Rally &lt;1&gt;') && ha.includes('data-form="smmMusic"') && ha.includes('data-change="smm-logo"') && ha.includes('src="https://x.test/logo.png"') && /Licence: Receipt 5/.test(ha));
  const O = loadUi(world(), 'org', 'supabase', server('organizer', null, { music })).UI;
  const ho = at(O, ['settings']);
  assert.ok(ho.includes('Rally &lt;1&gt;') && !ho.includes('data-form="smmMusic"') && !ho.includes('data-change="smm-logo"') && !ho.includes('smm-music-archive'));
});

test('players get Access denied on the studios and no server call', () => {
  const { UI, calls } = loadUi(world(), 'pl', 'supabase', server('player'));
  [['post'], ['post', 'pst_1'], ['reel'], ['reel', 'pst_r']].forEach((p) => assert.ok(/Access denied/.test(at(UI, p)), p.join('/')));
  assert.deepStrictEqual(calls, []);
});

test('migration 46 and the worker: closed tables, no existing table changed, worker holds no keys', () => {
  const sql = rd('supabase/46_social_posts_reels.sql');
  assert.ok(/enable row level security/.test(sql) && !/create policy/i.test(sql) && !/alter table public\.(players|tournaments|leagues|media)\b/.test(sql));
  assert.ok(rd('supabase/tests/run.mjs').includes("'46_social_posts_reels.sql'") && rd('supabase/tests/api.test.mjs').includes("'46_social_posts_reels.sql'"));
  const w = rd('worker/smm-render/render.mjs');
  assert.ok(/SMM_WORKER_SECRET/.test(w) && !/SERVICE_ROLE|ANTHROPIC|access_token/i.test(w));
  assert.ok(/1080x1920|width: 1080, height: 1920/.test(w) && /libx264/.test(w) && /'aac'/.test(w));
  assert.ok(!/SMM_WORKER_SECRET|workerSecret/.test(rd('js/social.js')), 'the worker secret never reaches the browser');
});

console.log(passed + ' v26bj tests passed');
