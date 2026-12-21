// Run with: node tests/v26bl.test.js   (v26bl: Social Media Manager, phase 7. Approval Centre and the review box in every studio.)
// The server side (content fingerprint, invalidation, 409, append-only history, self-approval rule, 403 for players) is tested in supabase/tests/api.test.mjs.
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

const asset = (id, kind) => ({ id, kind: kind || 'PHOTO', mime: 'image/jpeg', title: id, url: 'https://x.test/' + id + '.jpg', thumbUrl: 'https://x.test/' + id + '.t.jpg' });
const post = (o) => Object.assign({ id: 'pst_1', campaignId: 'cmp_1', kind: 'CAROUSEL', title: 'Cup <carousel>', caption: 'Hello <JVT>', hashtags: ['JVTPadel'], altText: 'Court', items: ['ast_1', 'ast_2'], coverId: 'ast_1',
  storyboard: null, musicId: '', issues: [], blocked: false, status: 'DRAFT', contentHash: 'hash1', ready: [], review: { last: null, submitted: null, count: 0 } }, o || {});
const sub = (o) => Object.assign({ id: 'apr_1', decision: 'SUBMITTED', note: 'Please <look>', by: 'Olga Zed', byId: 'org', at: '2026-12-07T10:00:00Z', contentHash: 'hash1' }, o || {});
const server = (role, p, extra) => (a, args) => {
  extra = extra || {};
  if (a === 'smm/me') return { ok: true, role, can: {} };
  if (a === 'campaigns/list') return { ok: true, items: [{ id: 'cmp_1', title: 'Winter Cup', kind: 'TOURNAMENT' }], total: 1 };
  if (a === 'posts/list') return { ok: true, items: [post({ status: 'IN_REVIEW', campaignTitle: 'Winter Cup' }), post({ id: 'pst_2', status: 'CHANGES_REQUESTED' })], total: 2 };
  if (a === 'posts/get') return { ok: true, post: p || post(), campaign: { id: 'cmp_1', title: 'Winter Cup' }, assets: [asset('ast_1'), asset('ast_2')], music: [] };
  if (a === 'approval/submit' || a === 'approval/approve' || a === 'approval/reject' || a === 'approval/requestChanges') return extra.conflict ? { ok: false, conflict: true, error: 'This draft changed after you opened it.' } : { ok: true, post: post({ status: 'IN_REVIEW' }) };
  if (a === 'approval/queue') return { ok: true, selfApprove: extra.selfApprove !== false, items: extra.queue || [post({ status: 'IN_REVIEW', campaignTitle: 'Winter Cup', media: [asset('ast_1'), asset('ast_2', 'VIDEO')], review: { last: sub(), submitted: sub() } })],
    approved: [post({ id: 'pst_ok', title: 'Approved <one>', status: 'APPROVED' })] };
  if (a === 'approval/history') return { ok: true, items: [Object.assign(sub({ decision: 'INVALIDATED', note: 'Changed after it was approved.', by: 'Ali Zed' }), { postTitle: 'Cup <carousel>', kind: 'CAROUSEL' })] };
  if (a === 'settings/get') return { ok: true, brand: { account: '@JVT.PAdel.Lovers', colors: {} }, approval: { selfApprove: extra.selfApprove !== false } };
  if (a === 'settings/access') return { ok: true, items: [] };
  if (a === 'music/list') return { ok: true, items: [] };
  return { ok: true };
};

test('version is 26bl-1 or later', () => assert.ok(/^26b[l-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('studio: a draft shows the approval box; submit sends the fingerprint it shows and the note', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, ['post', 'pst_1']);
  assert.ok(/<h2[^>]*>Approval<\/h2>/.test(html) && html.includes('data-form="smmSubmit" data-id="pst_1"') && /Not submitted yet/.test(html) && html.includes('<button class="btn" type="submit">Submit for approval</button>'));
  let toast = ''; UI.toast = (m) => { toast = m; };
  UI.forms.smmSubmit({ dataset: { id: 'pst_1' } }, { note: 'Ready' });
  assert.deepStrictEqual(last(calls, 'approval/submit'), { id: 'pst_1', contentHash: 'hash1', note: 'Ready' }); assert.strictEqual(toast, 'Sent for approval.');
});

test('studio: unsaved edits must be saved before submitting; missing parts disable the button', () => {
  const { UI, calls } = loadUi(world(), 'org', 'supabase', server('organizer', post({ ready: ['Write a caption.', 'Render <it>'] })));
  const html = at(UI, ['post', 'pst_1']);
  assert.ok(/Before it can be submitted/.test(html) && html.includes('Render &lt;it&gt;') && /type="submit" disabled>Submit for approval/.test(html));
  UI.changes['smm-ed']({ dataset: { id: 'pst_1', k: 'caption' }, value: 'Changed' });
  let toast = ''; UI.toast = (m) => { toast = m; };
  UI.forms.smmSubmit({ dataset: { id: 'pst_1' } }, { note: '' });
  assert.strictEqual(toast, 'Save your changes first.'); assert.ok(!calls.some((c) => c[0] === 'approval/submit'));
});

test('studio: waiting, approved and changes-requested states, with the last decision escaped', () => {
  const w = loadUi(world(), 'org', 'supabase', server('organizer', post({ status: 'IN_REVIEW', review: { last: sub(), submitted: sub() } }))).UI;
  const hw = at(w, ['post', 'pst_1']);
  assert.ok(/Waiting for approval in the/.test(hw) && hw.includes('href="#/coach/social/approvals"') && hw.includes('Please &lt;look&gt;') && !hw.includes('data-form="smmSubmit"'));
  const a = loadUi(world(), 'org', 'supabase', server('organizer', post({ kind: 'REEL', status: 'APPROVED', storyboard: { scenes: [], musicId: '', endText: '', total: 0 }, review: { last: sub({ decision: 'APPROVED', note: '' }) } }))).UI;
  assert.ok(/Approved\. Changing what would be published cancels the approval/.test(at(a, ['reel', 'pst_1'])));
  const c = loadUi(world(), 'org', 'supabase', server('organizer', post({ kind: 'STORY', story: { template: 'RESULTS', headline: 'H', lines: [], backgroundId: '', accent: 'yellow' }, status: 'CHANGES_REQUESTED', review: { last: sub({ decision: 'CHANGES_REQUESTED', note: 'Red <headline>' }) } }))).UI;
  const hc = at(c, ['stories', 'pst_1']);
  assert.ok(hc.includes('Changes requested') && hc.includes('Red &lt;headline&gt;') && hc.includes('data-form="smmSubmit"'), 'a story can be resubmitted after changes');
});

test('lists show each draft\'s approval status', () => {
  const { UI } = loadUi(world(), 'org', 'supabase', server('organizer'));
  const html = at(UI, ['post']);
  assert.ok(/Winter Cup · Waiting for approval/.test(html) && /Changes requested/.test(html));
});

test('Approval Centre: the queue shows exactly what would be published, escaped, with approve / request changes / reject', () => {
  const { UI, calls } = loadUi(world(), 'adm', 'supabase', server('admin'));
  const html = at(UI, ['approvals']);
  assert.ok(html.includes('Cup &lt;carousel&gt;') && html.includes('Hello &lt;JVT&gt;') && !html.includes('Hello <JVT>') && html.includes('#JVTPadel') && /Alt text: Court/.test(html));
  assert.ok(html.includes('src="https://x.test/ast_1.t.jpg"') && /2 · Video/.test(html) && /1 · Cover/.test(html) && html.includes('Please &lt;look&gt;'));
  assert.ok(html.includes('data-act="smm-approve" data-id="pst_1" data-hash="hash1">') && html.includes('data-v="changes"') && html.includes('data-v="reject"'));
  assert.ok(html.includes('Approved &lt;one&gt;') && /Decision history/.test(html) && /Approval cancelled/.test(html) && html.includes('href="#/coach/social/post/pst_1"'));
  UI.acts['smm-approve']({ dataset: { id: 'pst_1', hash: 'hash1' } });
  assert.deepStrictEqual(last(calls, 'approval/approve'), { id: 'pst_1', contentHash: 'hash1', note: '' });
  let toast = ''; UI.toast = (m) => { toast = m; };
  UI.acts['smm-decide']({ dataset: { id: 'pst_1', hash: 'hash1', v: 'reject' } });
  assert.ok(/Write a note/.test(toast) && !calls.some((c) => c[0] === 'approval/reject'), 'a note is needed');
  UI.changes['smm-note']({ dataset: { id: 'pst_1' }, value: 'Wrong photo' });
  UI.acts['smm-decide']({ dataset: { id: 'pst_1', hash: 'hash1', v: 'changes' } });
  assert.deepStrictEqual(last(calls, 'approval/requestChanges'), { id: 'pst_1', contentHash: 'hash1', note: 'Wrong photo' });
  UI.changes['smm-note']({ dataset: { id: 'pst_1' }, value: 'Not this one' });
  UI.acts['smm-decide']({ dataset: { id: 'pst_1', hash: 'hash1', v: 'reject' } });
  assert.deepStrictEqual(last(calls, 'approval/reject'), { id: 'pst_1', contentHash: 'hash1', note: 'Not this one' });
});

test('Approval Centre: a changed draft (409) reloads; your own submission is not approvable when the rule says so', () => {
  const c = loadUi(world(), 'org', 'supabase', server('organizer', null, { conflict: true }));
  at(c.UI, ['approvals']);
  let toast = ''; c.UI.toast = (m) => { toast = m; };
  const before = c.calls.filter((x) => x[0] === 'approval/queue').length;
  c.UI.acts['smm-approve']({ dataset: { id: 'pst_1', hash: 'hash1' } });
  at(c.UI, ['approvals']);
  assert.ok(/changed after you opened it/.test(toast) && c.calls.filter((x) => x[0] === 'approval/queue').length === before + 1, 'the queue is read again');
  const own = loadUi(world(), 'org', 'supabase', server('organizer', null, { selfApprove: false })).UI;
  const h = at(own, ['approvals']);
  assert.ok(/data-act="smm-approve"[^>]*disabled/.test(h) && /Someone else has to approve your own submission/.test(h));
  const other = loadUi(world(), 'adm', 'supabase', server('admin', null, { selfApprove: false })).UI;
  assert.ok(!/data-act="smm-approve"[^>]*disabled/.test(at(other, ['approvals'])), 'someone else may approve');
  const empty = loadUi(world(), 'org', 'supabase', server('organizer', null, { queue: [] })).UI;
  assert.ok(/Nothing is waiting for approval/.test(at(empty, ['approvals'])));
});

test('Settings: the approval rule switch is for admins; organizers see the rule', () => {
  const a = loadUi(world(), 'adm', 'supabase', server('admin'));
  const ha = at(a.UI, ['settings']);
  assert.ok(ha.includes('data-change="smm-self" checked') && /Approval rules/.test(ha));
  a.UI.changes['smm-self']({ checked: false });
  assert.deepStrictEqual(last(a.calls, 'settings/approval/set'), { selfApprove: false });
  const o = loadUi(world(), 'org', 'supabase', server('organizer', null, { selfApprove: false })).UI;
  const ho = at(o, ['settings']);
  assert.ok(!ho.includes('data-change="smm-self"') && /Someone else has to approve your own submissions/.test(ho));
});

test('alerts: "Content waiting for approval" leads organizers to the Approval Centre; players never get a link', () => {
  const s = world(), al = { id: 'alsmm_pst_1_ab', audience: 'ADMIN', userId: '', kind: 'SOCIAL', title: 'Content waiting for approval', body: 'Carousel: Cup', at: '2026-12-07T10:00:00Z', isRead: false, tournamentId: '', matchId: '' };
  assert.deepStrictEqual(E.alertLink(s, al, '', true), { href: '#/coach/social/approvals', label: 'Open Approval Centre', state: 'ok' });
  assert.strictEqual(E.alertLink(s, al, 'pl', false).state, 'none');
  s.alerts.push(al); assert.deepStrictEqual(E.alertsFor(s, 'pl'), [], 'players never see it');
});

test('players get Access denied on the Approval Centre and no server call', () => {
  const { UI, calls } = loadUi(world(), 'pl', 'supabase', server('player'));
  assert.ok(/Access denied/.test(at(UI, ['approvals']))); assert.deepStrictEqual(calls, []);
});

test('migration 48: append-only history, publish guard, closed table, in both test lists', () => {
  const sql = rd('supabase/48_social_approvals.sql');
  assert.ok(/before update or delete on public\.smm_approvals/.test(sql) && /smm_posts_publish_guard/.test(sql) && /'PUBLISHING', 'PUBLISHED'/.test(sql));
  assert.ok(/enable row level security/.test(sql) && !/create policy/i.test(sql) && /revoke all on public\.smm_approvals/.test(sql) && !/alter table public\.(?!smm_)/.test(sql));
  assert.ok(rd('supabase/tests/run.mjs').includes("'48_social_approvals.sql'") && rd('supabase/tests/api.test.mjs').includes("'48_social_approvals.sql'"));
});

console.log(passed + ' v26bl tests passed');
