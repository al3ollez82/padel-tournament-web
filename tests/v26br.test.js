'use strict';
// v26br: Events module core. Draft tournaments (behind an unpublished event) are hidden from players, quiet and unlisted;
// the Events rules in supabase/functions/api/events/model.js; the browser wiring.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0; const tests = [];
const t = (name, fn) => tests.push([name, fn]);

function base() {
  const s = E.emptyState();
  s.players.push({ id: 'org1', username: 'org', firstName: 'Olga', lastName: 'Org', role: 'organizer', gender: 'FEMALE', level: 'C' });
  for (let i = 1; i <= 4; i++) s.players.push({ id: 'p' + i, username: 'pl' + i, firstName: 'P' + i, lastName: 'Player', role: 'player', gender: 'MALE', level: 'C', phone: '+9715000000' + i });
  s.courts.push({ id: 'c1', name: 'Court 1', isActive: true });
  s.tournaments.push({ id: 'pub', name: 'Public Cup', level: 'C', date: '2099-01-01', location: 'L', fixedPairs: true, capacity: 8, isActive: true, stage: 'REGISTRATION', type: 'GROUP_STAGE', category: 'MIX', enrollmentType: 'TEAM' });
  s.tournaments.push({ id: 'drf', name: 'Draft Event Cup', level: 'C', date: '2099-01-01', location: 'L', fixedPairs: true, capacity: 8, isActive: true, stage: 'REGISTRATION', type: 'GROUP_STAGE', category: 'MIX', enrollmentType: 'TEAM', isDraft: true, eventId: 'ev1' });
  s.teams.push({ id: 'tm1', tournamentId: 'drf', playerIds: ['p1', 'p2'] }, { id: 'tm2', tournamentId: 'drf', playerIds: ['p3', 'p4'] });
  s.groups.push({ id: 'g1', tournamentId: 'drf', name: 'Group A', teamIds: ['tm1', 'tm2'] });
  s.matches.push({ id: 'm1', tournamentId: 'drf', stage: 'GROUP', groupId: 'g1', homeTeamId: 'tm1', awayTeamId: 'tm2', date: '2099-01-01', time: '19:00', courtId: 'c1', homeScore: null, awayScore: null, status: 'NOT_STARTED' });
  return E.normalise(s);
}

t('version is 26br-1 or later', () => assert.ok(/^26b[r-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));
t('normalise: every tournament gets isDraft (false) and eventId (empty) unless set', () => {
  const s = base();
  assert.strictEqual(s.tournaments.find((x) => x.id === 'pub').isDraft, false);
  assert.strictEqual(s.tournaments.find((x) => x.id === 'pub').eventId, '');
  assert.strictEqual(s.tournaments.find((x) => x.id === 'drf').isDraft, true);
  const s2 = E.emptyState(); s2.tournaments.push({ id: 'x', name: 'X', isDraft: 'TRUE' }); E.normalise(s2);
  assert.strictEqual(s2.tournaments[0].isDraft, true, 'a Google Sheet TRUE string');
});
t('a draft is visible to organizers and admins only, and stripped from a player\'s state with all its rows', () => {
  const s = base(), d = s.tournaments.find((x) => x.id === 'drf');
  assert.strictEqual(E.tournamentVisible(s, d, 'p1', 'player'), false, 'not even for its own players');
  assert.strictEqual(E.tournamentVisible(s, d, 'org1', 'organizer'), true);
  assert.strictEqual(E.tournamentVisible(s, d, 'a', 'admin'), true);
  const ps = E.stripHiddenTests(s, 'p1', 'player');
  assert.ok(!ps.tournaments.some((x) => x.id === 'drf') && !ps.teams.length && !ps.groups.length && !ps.matches.length);
  assert.ok(ps.tournaments.some((x) => x.id === 'pub'), 'other tournaments stay');
});
t('a draft is in no tournament list, history or enrolment, even for organizers', () => {
  const s = base(), org = { userId: 'org1', role: 'organizer' };
  const act = E.activeTournaments(s, org); assert.ok(!act.active.concat(act.coming).some((r) => r.id === 'drf'));
  assert.ok(act.active.concat(act.coming).some((r) => r.id === 'pub'));
  assert.ok(!E.tournamentsByStatus(s, 'active', org).some((x) => x.id === 'drf'));
  assert.ok(!E.browsableTournaments(s).some((x) => x.id === 'drf'));
  assert.strictEqual(E.isOpenForEnrollment(s.tournaments.find((x) => x.id === 'drf')), false);
  s.tournaments.find((x) => x.id === 'drf').status = 'closed';
  assert.ok(!E.closedHistory(s, org, {}).items.some((x) => x.id === 'drf'));
});
t('no player alert is created for a draft; the same change alerts once published', () => {
  const s = base();
  assert.ok(E.scheduleMatch(s, 'm1', '2099-01-01', '20:00').ok);
  assert.ok(!s.alerts.some((a) => a.audience === 'PLAYER' && a.tournamentId === 'drf'), JSON.stringify(s.alerts));
  s.tournaments.find((x) => x.id === 'drf').isDraft = false;
  assert.ok(E.scheduleMatch(s, 'm1', '2099-01-01', '21:00').ok);
  assert.ok(s.alerts.some((a) => a.audience === 'PLAYER' && a.tournamentId === 'drf' && a.userId === 'p1'), 'published tournaments alert as before');
});
t('the existing public tournament behaves exactly as before', () => {
  const s = base(), p = s.tournaments.find((x) => x.id === 'pub');
  assert.strictEqual(E.tournamentVisible(s, p, 'p1', 'player'), true);
  assert.strictEqual(E.isOpenForEnrollment(p), true);
});

t('browser wiring: Events tab for organizers, Tournaments keeps its name, script loaded, store call', () => {
  const menu = read('js/menu.js'), html = read('index.html'), store = read('js/store.js'), js = read('js/events.js');
  assert.ok(/\['#\/coach\/events', 'Events', 'events'/.test(menu));
  assert.ok(/\['#\/tournaments', 'Tournaments', 'cup', events, ''\]/.test(menu));
  assert.ok(!/\['#\/tournaments', 'Events'/.test(menu), 'the old Events label is gone');
  assert.ok(html.indexOf('js/events.js') > html.indexOf('js/menu.js'));
  assert.ok(/store\.events = function/.test(store));
  assert.ok(/V\.coach_events = function/.test(js) && /data-form="' \+ formName/.test(js));
  assert.ok(!/innerHTML/.test(js), 'events.js renders through UI.render only');
  assert.ok(read('service-worker.js').indexOf('js/events.js') >= 0, 'the app works offline with the new file');
});
t('schema: the four places know the new tournament columns', () => {
  assert.ok(/'eventId', 'isDraft'\]/.test(read('supabase/functions/api/core.js')));
  const gs = read('apps-script/Code.template.gs');
  assert.ok(/\['eventId', 's'\], \['isDraft', 'b'\]/.test(gs) && /SCHEMA_VERSION = '3[1-9]'/.test(gs));
  const sql = read('supabase/51_events.sql');
  assert.ok(/add column if not exists "eventId"/.test(sql) && /add column if not exists "isDraft"/.test(sql));
  assert.ok(read('supabase/tests/run.mjs').indexOf("'51_events.sql'") > 0 && read('supabase/tests/api.test.mjs').indexOf("'51_events.sql'") > 0);
});

(async () => {
  for (const [name, fn] of tests) { await fn(); n++; }
  // ---- WhatsApp event detection (ESM)
  const { detectEvents } = await import(path.join(root, 'supabase/functions/api/notifications/events.js'));
  const before = base(), after = base();
  before.teams = []; before.tournaments.find((x) => x.id === 'drf').partnerRequests = [];
  after.matches[0].time = '20:30';
  assert.strictEqual(detectEvents(E, before, after).filter((x) => x.related === 'drf').length, 0, 'a draft sends no WhatsApp message');
  const b2 = base(), a2 = base(); b2.teams = []; b2.tournaments.forEach((x) => { x.isDraft = false; }); a2.tournaments.forEach((x) => { x.isDraft = false; });
  assert.ok(detectEvents(E, b2, a2).some((x) => x.related === 'drf'), 'the same change on a published tournament does');
  n++;

  // ---- Events rules (supabase/functions/api/events/model.js)
  const M = await import(path.join(root, 'supabase/functions/api/events/model.js'));
  let r = M.cleanEventFields({ name: '  Spring  Social ', format: 'social', category: 'mixed', eventDate: '2027-03-05', startTime: '7:30 PM', endTime: '9pm', playersCount: '16', maxPlayers: '', courtIds: 'c1, c2, c1', isTest: 'on' });
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.row.name, 'Spring Social'); assert.strictEqual(r.row.format, 'SOCIAL'); assert.strictEqual(r.row.category, 'MIXED');
  assert.strictEqual(r.row.start_time, '19:30'); assert.strictEqual(r.row.end_time, '21:00'); assert.strictEqual(r.row.players_count, 16); assert.strictEqual(r.row.max_players, null);
  assert.deepStrictEqual(r.row.court_ids, ['c1', 'c2']); assert.strictEqual(r.row.is_test, true);
  r = M.cleanEventFields({ name: '', eventDate: '2027-02-29', startTime: '24:10', format: 'X', category: 'Y', playersCount: 1.5, imageUrl: 'javascript:alert(1)', registrationDeadline: '2027-13-01' });
  assert.deepStrictEqual(r.errors.map((e) => e.field).sort(), ['category', 'eventDate', 'format', 'imageUrl', 'name', 'playersCount', 'registrationDeadline', 'startTime'].sort());
  assert.ok(M.cleanEventFields({}).errors.some((e) => e.field === 'name'), 'a new event needs a name');
  assert.deepStrictEqual(M.cleanEventFields({ venue: 'X' }, { partial: true }).errors, [], 'an edit only checks what it sends');
  assert.ok(M.cleanEventFields({ endDate: '2027-01-01' }, { partial: true, current: { event_date: '2027-01-05' } }).errors.length, 'checked against the stored date');
  assert.ok(M.cleanEventFields({ name: 'x', eventDate: '2027-01-05', registrationDeadline: '2027-01-06' }).errors.length, 'deadline after the event');
  assert.strictEqual(M.cleanEventFields({ name: 'a\u0000b\u0007c' }).row.name, 'abc', 'control characters removed');
  assert.strictEqual(M.normTime('12am'), '00:00'); assert.strictEqual(M.normTime('12:15pm'), '12:15'); assert.strictEqual(M.normTime('13pm'), null); assert.strictEqual(M.normTime('19.45'), '19:45');
  // lists
  const e = (o) => Object.assign({ status: 'PUBLISHED', event_date: '2027-01-10', end_date: '' }, o);
  assert.strictEqual(M.phaseOf(e({}), '2027-01-09'), 'upcoming'); assert.strictEqual(M.phaseOf(e({}), '2027-01-10'), 'active');
  assert.strictEqual(M.phaseOf(e({ end_date: '2027-01-12' }), '2027-01-11'), 'active'); assert.strictEqual(M.phaseOf(e({}), '2027-01-11'), 'past');
  assert.strictEqual(M.phaseOf(e({ status: 'DRAFT' }), '2027-01-10'), 'upcoming', 'a draft on its day is not active');
  assert.strictEqual(M.phaseOf(e({ status: 'CANCELLED' }), '2027-01-01'), 'cancelled');
  assert.ok(M.inScope(e({ status: 'CANCELLED' }), 'history', '2027-01-01') && M.inScope(e({ status: 'COMPLETED' }), 'history', '2027-01-01') && M.inScope(e({}), 'history', '2027-02-01'));
  assert.ok(M.inScope(e({ status: 'DRAFT', event_date: '' }), 'upcoming', '2027-01-01'), 'no date yet: upcoming');
  // permissions
  assert.strictEqual(M.canUseModule('player', true), false); assert.strictEqual(M.canUseModule('organizer', false), false); assert.strictEqual(M.canUseModule('organizer', true), true);
  assert.strictEqual(M.canManage('organizer', true, false), false); assert.strictEqual(M.canManage('admin', false, false), true);
  const draft = { status: 'DRAFT', event_date: '2027-01-10' };
  assert.deepStrictEqual(M.allowedTransitions(draft, 'organizer', true, true), ['submit']);
  assert.deepStrictEqual(M.allowedTransitions(draft, 'admin', true, false), ['submit', 'publish', 'cancel']);
  assert.ok(/date/.test(M.transitionError('publish', { status: 'DRAFT', event_date: '' }, 'admin', true, true)), 'no publish without a date');
  assert.deepStrictEqual(M.allowedTransitions({ status: 'COMPLETED' }, 'admin', true, true), []);
  assert.strictEqual(M.editable({ status: 'CANCELLED' }), false); assert.strictEqual(M.deletable({ status: 'PUBLISHED' }), false);
  // tabs
  assert.deepStrictEqual(M.tabsFor({ format: 'SOCIAL' }), ['overview', 'groups', 'players', 'history', 'settings', 'assistant', 'activity']);      // 26ca
  assert.deepStrictEqual(M.tabsFor({ format: 'TOURNAMENT' }), ['overview', 'groups', 'players', 'schedule', 'results', 'standings', 'final', 'history', 'settings', 'assistant', 'activity']);
  assert.deepStrictEqual(M.tabsFor({ format: 'CUSTOM', settings: { tabs: ['schedule', 'bogus', 'players'] } }), ['overview', 'schedule', 'players', 'settings', 'activity']);
  assert.deepStrictEqual(M.diffRow({ venue: 'A', max_players: 4 }, { venue: 'A', max_players: 8 }), { maxPlayers: { from: 4, to: 8 } });
  assert.strictEqual(M.dubaiToday(new Date('2027-01-01T21:00:00Z')), '2027-01-02', 'Dubai is UTC+4');
  n++;
  console.log(n + ' v26br tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
