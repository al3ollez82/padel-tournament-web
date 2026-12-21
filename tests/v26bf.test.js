// Run with: node tests/v26bf.test.js   (v26bf: WhatsApp notifications. Providers, templates, event detection, reminders, UI.)
// No network: every provider test uses a fake fetch, and the mock provider never sends anything.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../js/engine.js'); require('./_autoconfirm')(E);
const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
const N = '../supabase/functions/api/notifications/';
// the notification modules are ES modules shared with Deno (no package.json "type" there): keep Node's one-line notice out of the summary
const emit = process.emitWarning; process.emitWarning = function (w) { if (/Module type of file/.test(String(w && w.message || w))) return; return emit.apply(process, arguments); };
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } finally { E.setClock(null); } }
const clone = (x) => JSON.parse(JSON.stringify(x));

/** A fake fetch that records calls and answers from a script. */
function fakeFetch(answer) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init: init || {} }); const a = typeof answer === 'function' ? answer(url, init, calls.length) : answer; if (a instanceof Error) throw a; return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.json }; };
  f.calls = calls; return f;
}

function world() {
  const s = E.emptyState();
  const mk = (id, first, phone, extra) => s.players.push(Object.assign({ id, username: id, firstName: first, lastName: 'Zed', gender: 'MALE', level: 'ADVANCED', role: 'player', is_jvt_resident: true, phone, approval_status: 'APPROVED', is_approved: true }, extra || {}));
  mk('p1', 'Ahmed', '+971 50 111 1111'); mk('p2', 'Bilal', '050 222 2222'); mk('p3', 'Carlos', '+971502223333'); mk('p4', 'Dan', '00971504444444');
  mk('tp', 'Tess', '+971505555555', { is_test_player: true });
  s.courts.push({ id: 'c1', name: 'Court 1', isActive: true });
  const t = E.createTournament(s, { type: 'GROUP_STAGE', name: 'Winter Cup', category: 'MEN', level: 'ADVANCED', date: '2027-01-10', location: 'JVT', capacity: 8, isActive: true, fees: 0, enrollmentType: 'TEAM' }).tournament;
  return { s, t };
}

(async () => {
  const P = await import(N + 'providers.js');
  const T = await import(N + 'templates.js');
  const Ev = await import(N + 'events.js');
  const Sv = await import(N + 'service.js');

  test('version is 26bf-1 or later', () => assert.ok(/^26b[f-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

  // ------------------------------------------------------------ providers
  await test('UltraMsg: posts token, to (+digits), body and referenceId to /{instance}/messages/chat', async () => {
    const f = fakeFetch({ status: 200, json: { sent: 'true', message: 'ok', id: 77 } });
    const p = P.makeUltraMsgProvider({ instanceId: 'instance123', token: 'tok-secret', fetch: f });
    const r = await p.send({ to: '971501111111', body: 'Hello 🎾', referenceId: 'nq_1' });
    assert.strictEqual(r.id, '77');
    assert.strictEqual(f.calls[0].url, 'https://api.ultramsg.com/instance123/messages/chat');
    const form = new URLSearchParams(f.calls[0].init.body);
    assert.deepStrictEqual([form.get('token'), form.get('to'), form.get('body'), form.get('referenceId')], ['tok-secret', '+971501111111', 'Hello 🎾', 'nq_1']);
  });
  await test('UltraMsg: errors say whether to retry, and never contain the token', async () => {
    const e1 = await P.makeUltraMsgProvider({ instanceId: 'i', token: 'tok-secret', fetch: fakeFetch({ status: 502, json: null }) }).send({ to: '9715', body: 'x' }).catch((e) => e);
    assert.ok(e1 instanceof P.ProviderError && e1.retryable === true, 'server trouble: retry');
    const e2 = await P.makeUltraMsgProvider({ instanceId: 'i', token: 'tok-secret', fetch: fakeFetch({ status: 200, json: { error: 'Wrong token tok-secret. Please provide a valid token' } }) }).send({ to: '9715', body: 'x' }).catch((e) => e);
    assert.ok(e2.retryable === false, 'wrong token: final'); assert.ok(!e2.message.includes('tok-secret'), 'token scrubbed: ' + e2.message);
    const e3 = await P.makeUltraMsgProvider({ instanceId: 'i', token: 'tok-secret', fetch: fakeFetch(new Error('connect ECONNRESET tok-secret')) }).send({ to: '9715', body: 'x' }).catch((e) => e);
    assert.ok(e3.retryable === true && !e3.message.includes('tok-secret'), 'network: retry, scrubbed');
    const e4 = await P.makeUltraMsgProvider({}).send({ to: '9715', body: 'x' }).catch((e) => e);
    assert.ok(e4.retryable === false && e4.code === 'not_configured');
  });
  await test('UltraMsg: connection status reads accountStatus', async () => {
    const f = fakeFetch({ status: 200, json: { status: { accountStatus: { status: 'authenticated', substatus: 'connected' } } } });
    const st = await P.makeUltraMsgProvider({ instanceId: 'i9', token: 'tok', fetch: f }).status();
    assert.deepStrictEqual(st, { connected: true, state: 'authenticated', detail: 'connected' });
    assert.ok(f.calls[0].url.startsWith('https://api.ultramsg.com/i9/instance/status?token='));
    const qr = await P.makeUltraMsgProvider({ instanceId: 'i9', token: 'tok', fetch: fakeFetch({ status: 200, json: { status: { accountStatus: { status: 'qr' } } } }) }).status();
    assert.strictEqual(qr.connected, false); assert.strictEqual(qr.state, 'qr');
  });
  await test('Meta Cloud API provider: same interface, Graph API request, message id back', async () => {
    const f = fakeFetch({ status: 200, json: { messages: [{ id: 'wamid.X' }] } });
    const p = P.makeMetaCloudProvider({ phoneNumberId: '1234', accessToken: 'EAAG-secret', fetch: f });
    assert.strictEqual((await p.send({ to: '971501111111', body: 'Hi' })).id, 'wamid.X');
    assert.strictEqual(f.calls[0].url, 'https://graph.facebook.com/v21.0/1234/messages');
    assert.deepStrictEqual(JSON.parse(f.calls[0].init.body), { messaging_product: 'whatsapp', recipient_type: 'individual', to: '971501111111', type: 'text', text: { preview_url: false, body: 'Hi' } });
    assert.strictEqual(f.calls[0].init.headers.Authorization, 'Bearer EAAG-secret');
    const e = await P.makeMetaCloudProvider({ phoneNumberId: '1', accessToken: 'EAAG-secret', fetch: fakeFetch({ status: 401, json: { error: { message: 'bad EAAG-secret' } } }) }).send({ to: '1', body: 'x' }).catch((x) => x);
    assert.ok(e.retryable === false && !e.message.includes('EAAG-secret'));
  });
  await test('providerFromEnv: UltraMsg when its keys are set, Meta or mock on request, otherwise none', () => {
    assert.strictEqual(P.providerFromEnv({ ULTRAMSG_INSTANCE_ID: 'i', ULTRAMSG_TOKEN: 't' }).name, 'ultramsg');
    assert.strictEqual(P.providerFromEnv({ WHATSAPP_PROVIDER: 'meta', META_WA_PHONE_NUMBER_ID: '1', META_WA_ACCESS_TOKEN: 'x' }).name, 'meta');
    assert.strictEqual(P.providerFromEnv({ WHATSAPP_PROVIDER: 'mock', ULTRAMSG_INSTANCE_ID: 'i' }).name, 'mock');
    const none = P.providerFromEnv({}); assert.strictEqual(none.name, 'none'); assert.strictEqual(none.configured, false);
  });
  await test('mock provider records messages and never uses the network', async () => {
    const m = P.makeMockProvider();
    const saved = global.fetch; global.fetch = () => { throw new Error('network used'); };
    try { assert.strictEqual((await m.send({ to: '1', body: 'b' })).id, 'mock-1'); } finally { global.fetch = saved; }
    assert.strictEqual(m.sent.length, 1);
  });

  // ------------------------------------------------------------ templates and phone numbers
  await test('every event has a template with the event name; unknown events throw', () => {
    const d = { eventName: 'Winter Cup', dateLabel: 'Sun, 10 Jan 2027', fromName: 'Bilal Zed', partnerName: 'Bilal Zed', us: 'A & B', them: 'C & D', scoreUs: 6, scoreThem: 3, won: true, place: 1 };
    for (const e of T.EVENTS) { const txt = T.render(e, d, { name: 'Ahmed', brand: 'JVT Padel Community' }); assert.ok(txt.includes('Winter Cup') && txt.startsWith('Hi Ahmed') || /Winter Cup/.test(txt), e); assert.ok(txt.includes('JVT Padel Community'), e + ' footer'); }
    assert.ok(/won/i.test(T.render('results', d, {})));
    assert.ok(/registration .*confirmed/.test(T.render('registration', { kind: 'tournament', eventName: 'X' }, {})));
    assert.ok(/accept or decline/.test(T.render('partner_invitation', d, {})));
    assert.ok(/please confirm/i.test(T.render('attendance', { mode: 'request', eventName: 'L' }, {})));
    assert.throws(() => T.render('nope', {}, {}));
  });
  await test('phone numbers: local UAE numbers get 971, 00 becomes international, junk is refused; logs are masked', () => {
    assert.strictEqual(Sv.phoneDigits('050 123 4567'), '971501234567');
    assert.strictEqual(Sv.phoneDigits('+971 54 118 2260'), '971541182260');
    assert.strictEqual(Sv.phoneDigits('00971501234567'), '971501234567');
    assert.strictEqual(Sv.phoneDigits('12345'), '');
    assert.strictEqual(Sv.phoneDigits(''), '');
    assert.strictEqual(Sv.maskPhone('971501234567'), '+9715*****567');
  });

  // ------------------------------------------------------------ event detection
  await test('registration: a new team gets one confirmation per player; test players and test tournaments get none', () => {
    const { s, t } = world(); const before = clone(s);
    assert.ok(E.addPair(s, t.id, 'p1', 'p2').ok);
    const ev = Ev.detectEvents(E, before, s);
    assert.deepStrictEqual(ev.map((x) => [x.method, x.recipient.id]), [['sendRegistrationConfirmation', 'p1'], ['sendRegistrationConfirmation', 'p2']]);
    assert.strictEqual(ev[0].data.partner, 'Bilal Zed'); assert.strictEqual(ev[0].data.eventName, 'Winter Cup');
    const b2 = clone(s); assert.ok(E.addPair(s, t.id, 'p3', 'tp').ok);
    assert.deepStrictEqual(Ev.detectEvents(E, b2, s).map((x) => x.recipient.id), ['p3'], 'test player skipped');
    const b3 = clone(s); s.tournaments[0].isTestTournament = true; E.addPair(s, t.id, 'p4', 'p2');
    assert.strictEqual(Ev.detectEvents(E, b3, s).filter((x) => x.method === 'sendRegistrationConfirmation').length, 0, 'test tournament skipped');
  });
  await test('account approval sends one registration confirmation', () => {
    const { s } = world(); s.players[0].approval_status = 'PENDING'; const before = clone(s);
    s.players[0].approval_status = 'APPROVED';
    const ev = Ev.detectEvents(E, before, s); assert.strictEqual(ev.length, 1); assert.strictEqual(ev[0].data.kind, 'account'); assert.strictEqual(ev[0].key, 'reg:account:p1');
  });
  await test('partner requests: a new request invites the other player; approval tells the one who asked', () => {
    const { s, t } = world(); const before = clone(s);
    s.tournaments[0].partnerRequests = ['p1>p3>PENDING>2027-01-01T10:00:00Z'];
    const inv = Ev.detectEvents(E, before, s);
    assert.deepStrictEqual(inv.map((x) => [x.method, x.recipient.id, x.data.fromName]), [['sendPartnerInvitation', 'p3', 'Ahmed Zed']]);
    const b2 = clone(s); s.tournaments[0].partnerRequests = ['p1>p3>APPROVED>2027-01-01T11:00:00Z'];
    const acc = Ev.detectEvents(E, b2, s);
    assert.deepStrictEqual(acc.map((x) => [x.method, x.recipient.id, x.data.partnerName]), [['sendPartnerAccepted', 'p1', 'Carlos Zed']]);
    assert.strictEqual(Ev.detectEvents(E, clone(s), s).length, 0, 'nothing changed, nothing sent');
    assert.ok(t);
  });
  await test('draw released: groups published tells every player their group; results and winners follow', () => {
    const { s, t } = world();
    E.addPair(s, t.id, 'p1', 'p2'); E.addPair(s, t.id, 'p3', 'p4');
    const before = clone(s);
    assert.ok(E.runAction(s, { userId: 'o', role: 'admin' }, 'createGroups', { tid: t.id, count: 1 }).ok);
    const ev = Ev.detectEvents(E, before, s).filter((x) => x.method === 'sendDrawReleased');
    assert.deepStrictEqual(ev.map((x) => x.recipient.id).sort(), ['p1', 'p2', 'p3', 'p4']);
    assert.ok(ev.every((x) => x.data.kind === 'groups' && x.data.group), 'group name included');
    // a result
    if (!s.matches.some((m) => m.tournamentId === t.id)) E.runAction(s, { userId: 'o', role: 'admin' }, 'generateMatches', { tid: t.id });
    const m = s.matches.find((x) => x.tournamentId === t.id); assert.ok(m, 'a group match');
    const b2 = clone(s); m.homeScore = 6; m.awayScore = 3; m.status = 'FINISHED';
    const res = Ev.detectEvents(E, b2, s).filter((x) => x.method === 'sendResultsNotification');
    assert.strictEqual(res.length, 4); assert.strictEqual(res.filter((x) => x.data.won === true).length, 2);
    assert.strictEqual(Ev.detectEvents(E, clone(s), s).length, 0, 'saving the same score again sends nothing');
    const b3 = clone(s); m.awayScore = 4;
    assert.strictEqual(Ev.detectEvents(E, b3, s).filter((x) => x.method === 'sendResultsNotification').length, 4, 'a corrected score is sent again');
    // a champion
    const team = s.teams.find((x) => x.tournamentId === t.id);
    s.draws.push({ id: 'd1', tournamentId: t.id, kind: 'MAIN', size: 2, entries: 2, manual: false, status: 'ACTIVE', championId: '', createdAt: '' });
    const b4 = clone(s); s.draws[s.draws.length - 1].championId = team.id; s.draws[s.draws.length - 1].status = 'FINISHED';
    const win = Ev.detectEvents(E, b4, s).filter((x) => x.method === 'sendWinnerNotification');
    assert.deepStrictEqual(win.map((x) => x.recipient.id).sort(), team.playerIds.slice().sort());
  });
  await test('league: opening a day asks for attendance; answers are confirmed; generated matches and the podium are sent', () => {
    const { s } = world();
    s.leagues.push({ id: 'L1', name: 'Men League', status: 'active', podium: '' });
    s.leagueDivisions.push({ id: 'D1', leagueId: 'L1', name: 'Division 1', startTime: '19:00' });
    s.leagueWeeks.push({ id: 'W1', leagueId: 'L1', divisionId: 'D1', weekNo: 2, date: '2027-01-12', status: 'SCHEDULED' });
    s.leagueEntries.push({ id: 'e1', leagueId: 'L1', divisionId: 'D1', weekId: 'W1', playerId: 'p1', confirmed: '' }, { id: 'e2', leagueId: 'L1', divisionId: 'D1', weekId: 'W1', playerId: 'p2', confirmed: '' });
    let b = clone(s); s.leagueWeeks[0].status = 'OPEN';
    assert.deepStrictEqual(Ev.detectEvents(E, b, s).map((x) => [x.method, x.recipient.id, x.data.mode]), [['sendAttendanceConfirmation', 'p1', 'request'], ['sendAttendanceConfirmation', 'p2', 'request']]);
    b = clone(s); s.leagueEntries[0].confirmed = 'YES'; s.leagueEntries[0].changedAt = 't1';
    assert.deepStrictEqual(Ev.detectEvents(E, b, s).map((x) => [x.recipient.id, x.data.mode, x.data.answer]), [['p1', 'answer', 'YES']]);
    b = clone(s); s.leagueWeeks[0].status = 'GENERATED';
    s.leagueMatches.push({ id: 'lm1', leagueId: 'L1', divisionId: 'D1', weekId: 'W1', weekNo: 2, round: 1, slot: 1, date: '2027-01-12', time: '19:00', courtId: 'c1', homePlayerIds: ['p1', 'p2'], awayPlayerIds: ['p3', 'p4'], homeScore: null, awayScore: null, status: 'NOT_STARTED' });
    const dr = Ev.detectEvents(E, b, s).filter((x) => x.method === 'sendDrawReleased');
    assert.strictEqual(dr.length, 4); assert.strictEqual(dr[0].data.court, 'Court 1'); assert.strictEqual(dr[0].data.time, '19:00');
    b = clone(s); s.leagues[0].status = 'closed'; s.leagues[0].podium = JSON.stringify({ gold: 'p3', silver: 'p1', bronze: '' });
    assert.deepStrictEqual(Ev.detectEvents(E, b, s).map((x) => [x.recipient.id, x.data.place]), [['p3', 1], ['p1', 2]]);
  });
  await test('match reminders: only matches starting within the window, not played, not in test tournaments', () => {
    const { s } = world();
    s.leagues.push({ id: 'L1', name: 'Men League', status: 'active' });
    const base = { leagueId: 'L1', divisionId: 'D1', weekId: 'W1', weekNo: 1, round: 1, slot: 1, courtId: 'c1', homePlayerIds: ['p1', 'p2'], awayPlayerIds: ['p3', 'p4'], homeScore: null, awayScore: null, status: 'NOT_STARTED' };
    s.leagueMatches.push(Object.assign({}, base, { id: 'soon', date: '2027-01-12', time: '19:00' }), Object.assign({}, base, { id: 'later', date: '2027-01-12', time: '23:00' }), Object.assign({}, base, { id: 'done', date: '2027-01-12', time: '19:00', homeScore: 4, awayScore: 2, status: 'FINISHED' }));
    const now = Date.parse('2027-01-12T18:00:00+04:00');
    const r = Ev.dueReminders(E, s, now, 120, '+04:00');
    assert.deepStrictEqual([...new Set(r.map((x) => x.key.split(':')[1]))], ['soon']);
    assert.strictEqual(r.length, 4); assert.strictEqual(r[0].data.opponents, 'Carlos Zed & Dan Zed'); assert.strictEqual(r[0].data.court, 'Court 1');
    assert.strictEqual(Ev.dueReminders(E, s, Date.parse('2027-01-12T19:30:00+04:00'), 120, '+04:00').filter((x) => x.key.includes(':soon:')).length, 0, 'started: no reminder');
    assert.ok(Number.isNaN(Ev.startMs('', '19:00')));
  });

  // ------------------------------------------------------------ wiring and UI
  await test('server wiring: secrets only on the server, routes in core.js, admin-only, new tables in the SQL file', () => {
    const idx = rd('supabase/functions/api/index.ts'), core = rd('supabase/functions/api/core.js'), cfg = rd('js/config.js'), sql = rd('supabase/42_whatsapp_notifications.sql');
    assert.ok(/providerFromEnv\(ENV\)/.test(idx) && /ULTRAMSG_INSTANCE_ID/.test(idx) && /WHATSAPP_CRON_SECRET/.test(idx));
    assert.ok(!/ULTRAMSG|ultramsg/i.test(cfg) && !/api\.ultramsg\.com|graph\.facebook\.com/.test(rd('js/whatsapp.js') + rd('js/store.js')), 'the browser never talks to the provider');
    ['status', 'settings', 'test', 'logs', 'failed', 'audit', 'retry', 'process', 'tick', 'prefs', 'prefs/set'].forEach((r) => assert.ok(core.includes("case 'whatsapp/" + r + "'"), r));
    assert.ok(/who\.role !== 'admin'/.test(core));
    assert.ok(/await notifyChanges\(before, state, who\)/.test(core), 'every action goes through the NotificationService');
    ['notification_queue', 'notification_audit', 'notification_prefs', 'notification_settings'].forEach((tb) => assert.ok(sql.includes('public.' + tb + ' enable row level security'), tb));
    assert.ok(rd('supabase/tests/run.mjs').includes("'42_whatsapp_notifications.sql'") && rd('supabase/tests/api.test.mjs').includes("'42_whatsapp_notifications.sql'"));
    assert.ok(!/makeUltraMsgProvider|makeMetaCloudProvider|api\.ultramsg|graph\.facebook/.test(rd('supabase/functions/api/notifications/service.js') + rd('supabase/functions/api/notifications/events.js')), 'business logic never names the provider');
  });
  await test('the app loads js/whatsapp.js and caches it offline', () => {
    assert.ok(rd('index.html').includes('<script src="js/whatsapp.js"></script>'));
    assert.ok(rd('service-worker.js').includes("'js/whatsapp.js'"));
  });

  function loadUi(state, userId, mode, calls) {
    const el = () => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, setAttribute() {}, appendChild() {} });
    const doc = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, documentElement: el(), body: el() };
    const me = () => E.playerById(state, userId);
    const pending = () => new Promise(() => {});
    const store = { state, mode, session: { userId, token: 't' }, me, role: () => (me() || {}).role || 'player', isOrganizer: () => E.isOrganizerRole((me() || {}).role), isRemote: () => mode !== 'demo', act: () => Promise.resolve({ ok: true }), subscribe() {},
      whatsapp: (w, a) => { calls.push([w, a]); return pending(); }, whatsappPref: () => { calls.push(['pref']); return pending(); }, setWhatsappPref: () => pending() };
    const win = { PadelEngine: E, PadelStore: store, PADEL_CONFIG: {}, addEventListener() {}, location: { hash: '' },
      matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} } };
    win.window = win; win.document = doc;
    const ctx = vm.createContext(Object.assign(win, { console, setTimeout: () => 0, clearTimeout() {}, navigator: { userAgent: '' } }));
    ['ui.js', 'profile.js', 'player.js', 'menu.js', 'whatsapp.js'].forEach((f) => vm.runInContext(rd('js/' + f), ctx, { filename: f }));
    return win.PadelUI;
  }
  await test('admin page: admins only; loads the Connection tab first; every tab is reachable', () => {
    const { s } = world();
    s.players.push({ id: 'adm', username: 'adm', firstName: 'Ali', lastName: 'Admin', gender: 'MALE', level: 'ADVANCED', role: 'admin', phone: '+971500000000', is_jvt_resident: true });
    s.players.push({ id: 'org', username: 'org', firstName: 'Olga', lastName: 'Org', gender: 'MALE', level: 'ADVANCED', role: 'organizer', is_jvt_resident: true });
    const calls = [];
    const UI = loadUi(s, 'adm', 'supabase', calls);
    UI.route = { parts: ['coach', 'whatsapp'], query: {} };
    const html = UI.views.coach_whatsapp();
    ['Connection', 'Send test', 'Notification logs', 'Failed messages', 'Audit log'].forEach((t) => assert.ok(html.includes(t), t));
    assert.deepStrictEqual(calls[0], ['status', undefined]);
    UI.route = { parts: ['coach', 'whatsapp'], query: { tab: 'test' } };
    assert.ok(UI.views.coach_whatsapp().includes('data-form="waTest"') && UI.forms.waTest);
    UI.route = { parts: ['coach', 'whatsapp'], query: { tab: 'failed' } }; UI.views.coach_whatsapp();
    assert.deepStrictEqual(calls[calls.length - 1][0], 'failed');
    const UO = loadUi(s, 'org', 'supabase', []); UO.route = { parts: ['coach', 'whatsapp'], query: {} };
    assert.ok(/Admins only/.test(UO.views.coach_whatsapp()), 'an organizer is turned away');
    const UD = loadUi(s, 'adm', 'demo', []); UD.route = { parts: ['coach', 'whatsapp'], query: {} };
    assert.ok(/need the Supabase server/.test(UD.views.coach_whatsapp()));
  });
  await test('profile: the player has a WhatsApp on/off switch', () => {
    const { s } = world(); const calls = [];
    const UI = loadUi(s, 'p1', 'supabase', calls);
    UI.route = { parts: ['profile'], query: {} };
    assert.ok(/WhatsApp notifications/.test(UI.views.profile()));
    assert.deepStrictEqual(calls, [['pref']], 'the switch state is read from the server');
    assert.ok(typeof UI.changes['wa-pref'] === 'function');
    const UD = loadUi(s, 'p1', 'demo', []); UD.route = { parts: ['profile'], query: {} };
    assert.ok(/Available when the app is connected/.test(UD.views.profile()));
  });

  console.log(passed + ' v26bf tests passed');
})();
