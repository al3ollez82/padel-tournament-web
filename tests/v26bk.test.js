// Run with: node tests/v26bk.test.js   (v26bk: Social Media Manager, phase 6. Stories and Highlights.)
// The server side (story checks, JPEG size check, highlights, pack, 403 for players) is tested in supabase/tests/api.test.mjs.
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

const ASSETS = [{ id: 'ast_1', kind: 'PHOTO', mime: 'image/jpeg', title: 'Final', url: 'https://x.test/a.jpg', thumbUrl: 'https://x.test/a.t.jpg' },
  { id: 'ast_h', kind: 'PHOTO', mime: 'image/heic', title: 'iPhone', url: 'https://x.test/h.heic', thumbUrl: '' },
  { id: 'ast_v', kind: 'VIDEO', mime: 'video/mp4', title: 'Rally', url: 'https://x.test/v.mp4', thumbUrl: 'https://x.test/v.jpg' }];
const STORY = { template: 'WINNERS', headline: 'Winter <Cup> champions', lines: ['Ali & Sam', 'Final 6-4 6-3'], backgroundId: '', accent: 'yellow' };
const story = (o) => Object.assign({ id: 'pst_s', campaignId: 'cmp_1', kind: 'STORY', title: 'Cup <story>', caption: '', hashtags: [], items: [], story: STORY, issues: [], blocked: false, status: 'DRAFT', contentHash: 'h1', imageUrl: '', imageStale: false }, o || {});
const HL = { id: 'hl_1', name: 'Results', glyph: '🏆', color: '#F5C928', storyIds: ['pst_s'], coverUrl: '' };
const server = (role, p, extra) => (a, args) => {
  extra = extra || {};
  if (a === 'smm/me') return { ok: true, role, can: {} };
  if (a === 'campaigns/list') return { ok: true, items: [{ id: 'cmp_1', title: 'Winter Cup', kind: 'TOURNAMENT' }], total: 1 };
  if (a === 'posts/list') return { ok: true, items: [story({ campaignTitle: 'Winter Cup' })], total: 1 };
  if (a === 'posts/get') return { ok: true, post: p || story(), campaign: { id: 'cmp_1', title: 'Winter Cup' }, assets: ASSETS, music: [] };
  if (a === 'posts/create') return { ok: true, post: story({ id: 'pst_new', story: null }) };
  if (a === 'posts/update') return { ok: true, post: story({ contentHash: 'h2' }) };
  if (a === 'stories/suggest') return extra.noFacts ? { ok: false, error: 'No results yet.' } : { ok: true, story: { template: args.kind, headline: 'Fact headline', lines: ['From the app'], accent: 'red', backgroundId: '' } };
  if (a === 'highlights/list') return { ok: true, items: extra.hl || [HL], glyphs: ['🏆', 'J'], colors: ['#171717', '#D92532', '#F5C928', '#FFFFFF'] };
  if (a === 'highlights/suggest') return { ok: true, names: [{ name: 'Leagues', glyph: 'J' }] };
  if (a === 'stories/pack') return { ok: true, stories: [{ file: 'story-1.jpg', url: 'https://x.test/s1.jpg', title: 'Cup <story>', blocked: false, stale: true }], highlights: [{ file: 'cover-results.jpg', url: 'https://x.test/c.jpg', name: 'Results', stories: ['Cup <story>'] }], steps: ['Open <Instagram>'] };
  if (a === 'settings/get') return { ok: true, brand: { account: '@JVT.PAdel.Lovers', colors: {}, logoUrl: '' } };
  return { ok: true };
};
/** A canvas context that records what is drawn. */
function fakeCtx() {
  const log = [];
  const ctx = { log, font: '', fillStyle: '', textAlign: '', textBaseline: '',
    fillRect: (...a) => log.push(['rect', ctx.fillStyle].concat(a)), fillText: (t, x, y) => log.push(['text', t, ctx.fillStyle, ctx.font]),
    measureText: (t) => ({ width: String(t).length * 50 }), drawImage: (...a) => log.push(['image'].concat(a.slice(1))),
    createLinearGradient: () => ({ addColorStop() {} }), beginPath() {}, arc: (...a) => log.push(['arc'].concat(a)), fill: () => log.push(['fill', ctx.fillStyle]) };
  return ctx;
}

test('version is 26bk-1 or later', () => assert.ok(/^26b[k-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('stories page: new-story form, story list, highlights and the pack button', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, ['stories']);
  assert.deepStrictEqual(last(calls, 'posts/list'), { kinds: ['STORY'], campaignId: '', archived: false });
  assert.ok(html.includes('data-form="smmNewStory"') && html.includes('League update') && html.includes('Cup &lt;story&gt;') && !html.includes('Cup <story>'));
  assert.ok(html.includes('data-form="smmHighlight"') && html.includes('id="smm-cover-hl_1"') && html.includes('maxlength="15"') && html.includes('No cover picture saved yet'));
  assert.ok(html.includes('data-act="smm-hl-add" data-name="Leagues" data-glyph="J"') && html.includes('data-act="smm-pack"'));
});

test('new story: create, fill in from facts, open the editor; without facts it still opens', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  let went = ''; UI.go = (h) => { went = h; };
  at(UI, ['stories']);
  UI.forms.smmNewStory({ dataset: {} }, { campaignId: 'cmp_1', kind: 'RESULTS' });
  assert.deepStrictEqual(last(calls, 'posts/create'), { campaignId: 'cmp_1', kind: 'STORY' });
  assert.deepStrictEqual(last(calls, 'stories/suggest'), { campaignId: 'cmp_1', kind: 'RESULTS' });
  assert.strictEqual(last(calls, 'posts/update').fields.story.headline, 'Fact headline'); assert.strictEqual(went, '#/coach/social/stories/pst_new');
  const b = loadUi(world(), 'org', 'supabase', server('organizer', null, { noFacts: true }));
  let toast = ''; b.UI.toast = (m) => { toast = m; }; let went2 = ''; b.UI.go = (h) => { went2 = h; };
  b.UI.forms.smmNewStory({ dataset: {} }, { campaignId: 'cmp_1', kind: 'RESULTS' });
  assert.ok(!b.calls.some((c) => c[0] === 'posts/update') && toast === 'No results yet.' && went2 === '#/coach/social/stories/pst_new');
});

test('story editor: escaped fields, photos only (no HEIC, no video), canvas, save sends the words', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, ['stories', 'pst_s']);
  assert.ok(html.includes('value="Winter &lt;Cup&gt; champions"') && html.includes('Ali &amp; Sam\nFinal 6-4 6-3') && html.includes('id="smm-story-canvas"'));
  assert.ok(html.includes('data-act="smm-st-bg" data-id="pst_s" data-asset="ast_1"') && !html.includes('data-asset="ast_h"') && !html.includes('data-asset="ast_v"'));
  assert.ok(/No picture yet/.test(html) && html.includes('data-act="smm-st-make"'));
  UI.changes['smm-st']({ dataset: { id: 'pst_s', k: 'headline' }, value: 'New headline' });
  UI.changes['smm-st']({ dataset: { id: 'pst_s', k: 'lines' }, value: ' One \n\n Two ' });
  UI.acts['smm-st-bg']({ dataset: { id: 'pst_s', asset: 'ast_1' } });
  let toast = ''; UI.toast = (m) => { toast = m; };
  UI.acts['smm-st-make']({ dataset: { id: 'pst_s' } });
  assert.strictEqual(toast, 'Save the story first.');
  UI.acts['smm-st-save']({ dataset: { id: 'pst_s' } });
  assert.deepStrictEqual(last(calls, 'posts/update'), { id: 'pst_s', fields: { title: 'Cup <story>', story: { template: 'WINNERS', headline: 'New headline', lines: ['One', 'Two'], backgroundId: 'ast_1', accent: 'yellow' } } });
});

test('story editor: fill in from facts; stale and blocked states', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['stories', 'pst_s']);
  UI.acts['smm-st-suggest']({ dataset: { id: 'pst_s' } });
  assert.deepStrictEqual(last(calls, 'stories/suggest'), { campaignId: 'cmp_1', kind: 'WINNERS' });
  assert.ok(at(UI, ['stories', 'pst_s']).includes('value="Fact headline"'));
  const st = loadUi(world(), 'org', 'supabase', server('organizer', story({ imageUrl: 'https://x.test/s.jpg', imageStale: true }))).UI;
  assert.ok(/words changed after the picture was made/.test(at(st, ['stories', 'pst_s'])));
  const ok = loadUi(world(), 'org', 'supabase', server('organizer', story({ imageUrl: 'https://x.test/s.jpg' }))).UI;
  assert.ok(/Picture saved \(1080x1920 JPEG\)/.test(at(ok, ['stories', 'pst_s'])));
  const bl = loadUi(world(), 'org', 'supabase', server('organizer', story({ blocked: true, issues: [{ by: 'check', kind: 'name', message: 'Unknown <name>' }] }))).UI;
  const hb = at(bl, ['stories', 'pst_s']);
  assert.ok(/data-act="smm-st-make"[^>]*disabled/.test(hb) && hb.includes('Unknown &lt;name&gt;'));
});

test('smmDrawStory: 1080x1920, JVT colours, label, headline, lines and handle', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const ctx = fakeCtx();
  UI.smmDrawStory(ctx, STORY, null, null, '@JVT.PAdel.Lovers');
  assert.deepStrictEqual(ctx.log[0], ['rect', '#171717', 0, 0, 1080, 1920]);
  const texts = ctx.log.filter((l) => l[0] === 'text');
  assert.ok(texts.some((t) => t[1] === 'WINNERS') && texts.some((t) => t[1] === 'Ali & Sam') && texts.some((t) => t[1] === '@JVT.PAdel.Lovers'));
  const head = texts.filter((t) => t[3].includes('104px'));
  assert.ok(head.length >= 2 && head.every((t) => t[2] === '#F5C928'), 'long headlines wrap, in JVT yellow');
  assert.strictEqual(head.map((t) => t[1]).join(' '), 'Winter <Cup> champions');
  const red = fakeCtx(); UI.smmDrawStory(red, Object.assign({}, STORY, { accent: 'red' }), { width: 2000, height: 1000 }, { width: 400, height: 200 });
  assert.ok(red.log.filter((l) => l[0] === 'text' && l[3].includes('104px')).every((t) => t[2] === '#D92532'));
  const imgs = red.log.filter((l) => l[0] === 'image');
  assert.strictEqual(imgs.length, 2); assert.deepStrictEqual(imgs[0].slice(3), [3840, 1920], 'the background covers the whole story');
});

test('smmDrawCover: brand circle with the symbol in a readable colour', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const y = fakeCtx(); UI.smmDrawCover(y, { glyph: '🏆', color: '#F5C928' });
  assert.ok(y.log.some((l) => l[0] === 'fill' && l[1] === '#F5C928'));
  assert.deepStrictEqual(y.log.filter((l) => l[0] === 'text').map((t) => [t[1], t[2]]), [['🏆', '#171717']]);
  const r = fakeCtx(); UI.smmDrawCover(r, { glyph: 'J', color: '#D92532' });
  assert.deepStrictEqual(r.log.filter((l) => l[0] === 'text').map((t) => [t[1], t[2]]), [['J', '#FFFFFF']]);
});

test('highlights: add, save with chosen stories, remove', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['stories']);
  UI.acts['smm-hl-add']({ dataset: { name: 'Leagues', glyph: 'J' } });
  assert.deepStrictEqual(last(calls, 'highlights/create'), { fields: { name: 'Leagues', glyph: 'J' } });
  UI.forms.smmHighlightNew({ dataset: {} }, { name: 'Training' });
  assert.deepStrictEqual(last(calls, 'highlights/create'), { fields: { name: 'Training' } });
  const sel = { options: [{ value: 'pst_s', selected: true }, { value: 'pst_x', selected: false }] };
  UI.forms.smmHighlight({ dataset: { id: 'hl_1' }, querySelector: () => sel }, { name: 'Results', glyph: '🏆', color: '#D92532' });
  assert.deepStrictEqual(last(calls, 'highlights/update'), { id: 'hl_1', fields: { name: 'Results', glyph: '🏆', color: '#D92532', storyIds: ['pst_s'] } });
  UI.acts['smm-hl-archive']({ dataset: { id: 'hl_1' } });
  assert.deepStrictEqual(last(calls, 'highlights/archive'), { id: 'hl_1', archived: true });
});

test('download pack: files, stale flag and steps, all escaped', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['stories']);
  UI.acts['smm-pack']();
  assert.ok(calls.some((c) => c[0] === 'stories/pack'));
  const html = at(UI, ['stories']);
  assert.ok(html.includes('download="story-1.jpg"') && html.includes('download="cover-results.jpg"') && /make the picture again/.test(html));
  assert.ok(html.includes('Open &lt;Instagram&gt;') && !html.includes('Open <Instagram>') && html.includes('Results: Cup &lt;story&gt;'));
});

test('players get Access denied on stories and no server call', () => {
  const { UI, calls } = loadUi(world(), 'pl', 'supabase', server('player'));
  [['stories'], ['stories', 'pst_s']].forEach((p) => assert.ok(/Access denied/.test(at(UI, p)), p.join('/')));
  assert.deepStrictEqual(calls, []);
});

test('migration 47: closed table, only the module\'s own tables change, in both test lists', () => {
  const sql = rd('supabase/47_social_stories.sql');
  assert.ok(/enable row level security/.test(sql) && !/create policy/i.test(sql) && /revoke all on public\.smm_highlights/.test(sql));
  assert.ok(!/alter table public\.(?!smm_)/.test(sql), 'no existing app table changed');
  assert.ok(rd('supabase/tests/run.mjs').includes("'47_social_stories.sql'") && rd('supabase/tests/api.test.mjs').includes("'47_social_stories.sql'"));
});

console.log(passed + ' v26bk tests passed');
