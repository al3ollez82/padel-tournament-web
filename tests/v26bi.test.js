// Run with: node tests/v26bi.test.js   (v26bi: Social Media Manager, phase 4. Media Library and the AI assistant on campaign pages.)
// The server side (signed uploads, duplicates, fact sheet, fact check, AI roles, 403 for players) is tested in supabase/tests/api.test.mjs.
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
const asset = (o) => Object.assign({ id: 'ast_1', campaignId: 'cmp_1', kind: 'PHOTO', source: 'UPLOAD', title: 'Final <point>', tags: ['final'], mime: 'image/jpeg', bytes: 2097152, width: 4000, height: 3000, duration: 0, url: 'https://x.test/sign/a.jpg', thumbUrl: 'https://x.test/sign/a.jpg.thumb.jpg', aiScore: 8.5, aiNotes: 'Sharp action shot.', aiUse: 'COVER', archived: false }, o || {});
const server = (role, extra) => (a, args) => {
  extra = extra || {};
  if (a === 'smm/me') return { ok: true, role, can: {} };
  if (a === 'dashboard') return { ok: true, campaigns: { active: 1, archived: 0, byKind: {} }, recent: [], media: { photos: 3, videos: 1 }, ai: { on: true }, instagram: { connected: false }, approvals: { waiting: 0 } };
  if (a === 'campaigns/list') return { ok: true, items: [camp()], total: 1 };
  if (a === 'campaigns/get') return { ok: true, campaign: camp(extra.campaign) };
  if (a === 'media/list') return { ok: true, items: extra.media || [asset(), asset({ id: 'ast_2', kind: 'VIDEO', title: 'Rally', thumbUrl: '', url: 'https://x.test/sign/b.mp4', duration: 21.4, aiScore: null, tags: [] })], total: 2 };
  if (a === 'ai/facts') return { ok: true, aiOn: extra.aiOff ? false : true, facts: [{ key: 'event', label: 'Tournament', value: 'Winter <Cup>', source: 'app' }, { key: 'a', label: 'Prize?', value: 'Rackets', source: 'organizer' }], names: [], questions: ['Who won, if anyone?'], answers: { 'Prize?': 'Rackets' } };
  if (a === 'ai/caption') return { ok: true, format: 'POST', draft: { caption: 'Champion <b>Ali</b>!', hashtags: ['JVTPadel'], altText: 'Players.' }, issues: [{ by: 'check', kind: 'result', message: 'The app has no result for this event.' }], blocked: true, qc: 'FAIL', questions: [] };
  if (a === 'ai/analyse') return { ok: true, summary: 'A cup is coming.', highlights: ['New season'], angles: ['Countdown'], issues: [], questions: ['How many courts?'] };
  return { ok: true };
};
const J = (x) => JSON.parse(JSON.stringify(x));
const at = (UI, parts, query) => { UI.route = { parts: ['coach', 'social'].concat(parts), query: query || {} }; return UI.views.coach_social(); };

test('version is 26bi-1 or later', () => assert.ok(/^26b[i-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('media library: upload box, filters, tiles (escaped) with AI score, video and archive buttons', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, ['media'], { campaign: 'cmp_1', kind: 'PHOTO' });
  assert.deepStrictEqual(J(calls.find((c) => c[0] === 'media/list')[1]), { campaignId: 'cmp_1', kind: 'PHOTO', q: '', archived: false });
  assert.ok(html.includes('data-change="smm-files"') && html.includes('accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime"'));
  assert.ok(html.includes('data-smm-upcid') && html.includes('data-form="smmMediaFilter"'));
  assert.ok(html.includes('Final &lt;point&gt;') && !html.includes('Final <point>'), 'titles are escaped');
  assert.ok(/AI 8\.5\/10/.test(html) && /Best cover/.test(html) && html.includes('<video src="https://x.test/sign/b.mp4"'));
  assert.ok(html.includes('data-act="smm-asset-archive"') && html.includes('data-act="smm-asset-edit"'));
  let went = ''; UI.go = (h) => { went = h; };
  UI.forms.smmMediaFilter(null, { q: 'final', campaign: 'none', kind: '', archived: '1' });
  assert.strictEqual(went, '#/coach/social/media?q=final&campaign=none&archived=1');
});

test('media library: edit a file (title, tags, campaign) and archive it', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['media']);
  UI.acts['smm-asset-edit']({ dataset: { id: 'ast_1' } });
  const html = at(UI, ['media']);
  assert.ok(html.includes('data-form="smmAsset"') && html.includes('value="final"'));
  UI.forms.smmAsset({ dataset: { id: 'ast_1' } }, { title: 'Final', tags: 'a, b', campaignId: '' });
  assert.deepStrictEqual(J(calls.find((c) => c[0] === 'media/update')[1]), { id: 'ast_1', fields: { title: 'Final', tags: 'a, b', campaignId: '' } });
  UI.acts['smm-asset-archive']({ dataset: { id: 'ast_1', v: 'archive' } });
  assert.deepStrictEqual(J(calls.find((c) => c[0] === 'media/archive')[1]), { id: 'ast_1', archived: true });
});

test('campaign page: its media, the event-pictures button and the AI assistant with facts and questions', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, ['campaigns', 'cmp_1']);
  assert.ok(calls.some((c) => c[0] === 'media/list' && c[1].campaignId === 'cmp_1') && calls.some((c) => c[0] === 'ai/facts' && c[1].campaignId === 'cmp_1'));
  assert.ok(html.includes('data-act="smm-import"') && html.includes('data-cid="cmp_1"'));
  assert.ok(html.includes('Winter &lt;Cup&gt;') && /\(organizer\)/.test(html) && html.includes('Who won, if anyone?') && html.includes('data-form="smmAnswers"'));
  assert.ok(html.includes('data-v="analyse"') && html.includes('data-v="curate"') && html.includes('data-form="smmCaption"'));
  UI.acts['smm-import']({ dataset: { id: 'cmp_1' } });
  assert.deepStrictEqual(J(calls.find((c) => c[0] === 'media/importEvent')[1]), { campaignId: 'cmp_1' });
  const T = loadUi(world(), 'org', 'supabase', server('organizer', { campaign: { kind: 'TRAINING', tournamentId: '', event: null } })).UI;
  assert.ok(!at(T, ['campaigns', 'cmp_1']).includes('data-act="smm-import"'), 'training has no event pictures');
});

test('AI assistant: a blocked caption shows the issues; the draft is escaped and not saved', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['campaigns', 'cmp_1']);
  UI.forms.smmCaption({ dataset: { id: 'cmp_1' } }, { format: 'POST', tone: 'HYPE', extra: '' });
  assert.deepStrictEqual(J(calls.find((c) => c[0] === 'ai/caption')[1]), { campaignId: 'cmp_1', format: 'POST', tone: 'HYPE', extra: '' });
  const html = at(UI, ['campaigns', 'cmp_1']);
  assert.ok(/Check before using/.test(html) && /no result for this event/.test(html) && !/Passed the fact check/.test(html));
  assert.ok(html.includes('Champion &lt;b&gt;Ali&lt;/b&gt;!') && html.includes('#JVTPadel'));
  assert.ok(!calls.some((c) => /^(post|publish|approve)/.test(c[0])), 'nothing is saved or published');
  UI.acts['smm-ai']({ dataset: { id: 'cmp_1', v: 'analyse' } });
  const h2 = at(UI, ['campaigns', 'cmp_1']);
  assert.ok(/A cup is coming/.test(h2) && h2.includes('How many courts?'));
});

test('AI assistant: answers are sent by question; with the AI off the buttons are replaced by a note', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  at(UI, ['campaigns', 'cmp_1']);
  const inputs = [{ dataset: { q: 'Who won, if anyone?' }, value: 'Nobody yet' }];
  UI.forms.smmAnswers({ dataset: { id: 'cmp_1' }, querySelectorAll: () => inputs });
  assert.deepStrictEqual(J(calls.find((c) => c[0] === 'ai/answer')[1]), { campaignId: 'cmp_1', answers: { 'Who won, if anyone?': 'Nobody yet' } });
  const O = loadUi(world(), 'org', 'supabase', server('organizer', { aiOff: true })).UI;
  const html = at(O, ['campaigns', 'cmp_1']);
  assert.ok(/AI is not switched on/.test(html) && !html.includes('data-form="smmCaption"'));
});

test('dashboard shows the media count and whether the AI is on', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, []);
  assert.ok(/Photos and videos/.test(html) && />4</.test(html) && /AI assistant/.test(html) && />On</.test(html));
});

test('players still get Access denied on the media pages and no server call', () => {
  const { UI, calls } = loadUi(world(), 'pl', 'supabase', server('player'));
  [['media'], ['campaigns', 'cmp_1']].forEach((p) => assert.ok(/Access denied/.test(at(UI, p)), p.join('/')));
  assert.deepStrictEqual(calls, []);
});

test('no secret or key in the browser code; the AI key and bucket stay on the server', () => {
  const js = rd('js/social.js');
  assert.ok(!/ANTHROPIC_API_KEY|sk-ant|service_role|SERVICE_ROLE|x-api-key/.test(js));
  const idx = rd('supabase/functions/smm/index.ts');
  assert.ok(idx.includes("Deno.env.get('ANTHROPIC_API_KEY')") && idx.includes("'claude-opus-5-5'") && idx.includes("fallbacks: 'default'") && idx.includes("json_schema"));
});

test('migration 45: private bucket, no browser policies, no change to existing tables, in both test lists', () => {
  const sql = rd('supabase/45_social_media_assets.sql');
  assert.ok(/'social-media', 'social-media', false/.test(sql) && !/create policy/i.test(sql));
  assert.ok(!/alter table public\.(players|tournaments|leagues|media)\b/.test(sql) && /enable row level security/.test(sql));
  assert.ok(rd('supabase/tests/run.mjs').includes("'45_social_media_assets.sql'") && rd('supabase/tests/api.test.mjs').includes("'45_social_media_assets.sql'"));
});

(async () => {
  const { checkFacts, _test } = await import('../supabase/functions/smm/facts.js');
  const sheet = { names: ['Ali Kasem'], scores: ['6-4', '4-6'], dates: ['2026-12-20'], date: '2026-12-20', hasResult: false, hasRanking: false, organizerText: '' };
  const kinds = (t) => checkFacts(t, sheet, ['Ali Kasem', 'Omar Khalid']).map((i) => i.kind).sort();
  const run = (name, fn) => { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } };
  run('fact check: names, scores, dates, winner and ranking words', () => {
    assert.deepStrictEqual(kinds('See you on 20 December, Ali Kasem!'), []);
    assert.deepStrictEqual(kinds('Omar Khalid joins us'), ['name']);
    assert.deepStrictEqual(kinds('A 6-4 thriller'), []);
    assert.deepStrictEqual(kinds('A 7-5 thriller'), ['score']);
    assert.deepStrictEqual(kinds('Join us on December 21st'), ['date']);
    assert.deepStrictEqual(kinds('Our champions lifted the trophy'), ['result']);
    assert.deepStrictEqual(kinds('Who will be crowned champion? Find out on 20 December.'), [], 'a question about the future is fine');
    assert.deepStrictEqual(kinds('Finished in 2nd place'), ['ranking']);
    assert.deepStrictEqual(checkFacts('Our champions!', Object.assign({}, sheet, { hasResult: true }), []), []);
    assert.deepStrictEqual(_test.extractScores('10:30 start, 6-3 6-4 and 2026-12-20'), ['6-3', '6-4']);
  });
  console.log(passed + ' v26bi tests passed');
})();
