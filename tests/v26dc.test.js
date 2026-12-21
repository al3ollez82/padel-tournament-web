// Run with: node tests/v26dc.test.js   (v26dc: private player profiles. The five switches, the player card and the players list.)
// The rules are tested in v26da.test.js, the server routes and the SQL in supabase/tests. No network here.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

function load(privacyAnswer, mode) {
  const s = E.emptyState(), pl = (id, first, x) => s.players.push(Object.assign({ id, username: id, firstName: first, lastName: 'Test', gender: 'MALE', level: 'C', role: 'player', is_jvt_resident: true, phone: '', approval_status: 'APPROVED', is_approved: true, joinedOn: '2026-01-01' }, x));
  pl('p1', 'Me', { phone: '+971501111111' }); pl('p2', 'Open', { canWhatsapp: true, statsHidden: false }); pl('p3', 'Closed', { canWhatsapp: false, statsHidden: true });
  const hosts = [], calls = [], out = { profile: null };
  const el = () => { const e = { dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], innerHTML: '' }; hosts.push(e); return e; };
  const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: Object.assign(el(), { contains: () => true }) };
  const store = { state: s, mode: mode || 'supabase', session: { userId: 'p1', token: 't' }, me: () => s.players[0], role: () => 'player', isOrganizer: () => false, isRemote: () => true, act: () => Promise.resolve({ ok: true }), subscribe() {},
    privacy: (a, args) => { calls.push([a, args]); return Promise.resolve(privacyAnswer(a, args)); }, profile: () => Promise.resolve({ ok: true, profile: out.profile }) };
  const win = { PadelEngine: E, PadelStore: store, PADEL_CONFIG: {}, addEventListener() {}, location: { hash: '' }, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
  win.window = win; win.document = doc;
  const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
  ['ui.js', 'profile.js', 'privacy.js'].forEach((f) => vm.runInContext(rd('js/' + f), ctx, { filename: f }));
  const UI = win.PadelUI; UI.render = () => {}; UI.toast = (t, bad) => { out.toast = [t, !!bad]; }; UI.route = { parts: ['profile'], query: {} };
  return { UI, calls, hosts, out, store };
}
const PREFS = { showPhone: false, showEmail: false, showPhoto: true, showStats: false, allowWhatsapp: false, marketingWhatsapp: false };
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
  await test('Profile card: five switches showing the saved choices; one tap saves that switch only', async () => {
    const w = load((a, args) => (a === 'overview' ? { ok: true, prefs: PREFS } : { ok: true, prefs: Object.assign({}, PREFS, args) }));
    assert.match(w.UI.visibilityCard(), /Loading/); await tick();
    const h = w.UI.visibilityCard(), on = (k) => new RegExp('data-key="' + k + '" checked').test(h);
    assert.strictEqual((h.match(/data-change="pv-vis"/g) || []).length, 5);
    assert.deepStrictEqual(['showPhone', 'showEmail', 'showPhoto', 'showStats', 'allowWhatsapp'].map(on), [false, false, true, false, false]);
    w.UI.changes['pv-vis']({ checked: true, dataset: { key: 'showEmail' } }); await tick();
    assert.strictEqual(JSON.stringify(w.calls.pop()), '["prefs/set",{"showEmail":true}]');
    assert.match(w.UI.visibilityCard(), /data-key="showEmail" checked/);
  });
  await test('a switch that could not be saved goes back and says why; no card without the Supabase server', async () => {
    const w = load((a) => (a === 'overview' ? { ok: true, prefs: PREFS } : { ok: false, error: 'Nope' })); w.UI.visibilityCard(); await tick();
    const box = { checked: true, dataset: { key: 'showStats' } }; w.UI.changes['pv-vis'](box); await tick();
    assert.strictEqual(box.checked, false); assert.deepStrictEqual(w.out.toast, ['Nope', true]);
    assert.strictEqual(load(() => ({}), 'demo').UI.visibilityCard(), '');
  });
  const base = { id: 'p3', name: 'Closed Test', firstName: 'Closed', lastName: 'Test', phone: '', email: '', whatsappUrl: '', photoUrl: '', levelLabel: 'C', stats: null, achievements: null, tournaments: [] };
  async function card(profile) { const w = load(() => ({})); w.out.profile = profile; w.UI.openProfile(profile.id); await tick(); return w.hosts.map((x) => x.innerHTML).join(''); }
  await test('player card: everything private opens without errors and shows no contact, statistics or tournaments', async () => {
    const h = await card(Object.assign({}, base, { hidden: { phone: true, email: true, photo: true, stats: true, whatsapp: true } }));
    assert.match(h, /WhatsApp contact is switched off/); assert.match(h, /keeps their statistics, achievements and tournaments private/);
    assert.strictEqual((h.match(/Private</g) || []).length, 2); assert.ok(!/wa\.me|Career statistics|Times champion|Tournaments participated/.test(h));
  });
  await test('player card: a visible number without WhatsApp permission is text only', async () => {
    const h = await card(Object.assign({}, base, { phone: '+971501234567', hidden: { phone: false, email: true, photo: true, stats: true, whatsapp: true } }));
    assert.match(h, /\+971501234567/); assert.ok(!/wa\.me/.test(h));
  });
  await test('players list: the WhatsApp icon only for players who allow it', () => {
    const h = load(() => ({})).UI.views.players();
    assert.match(h, /data-act="wa-player" data-id="p2"/); assert.ok(!/data-act="wa-player" data-id="p3"/.test(h));
  });
  console.log(passed + ' tests passed');
})();
