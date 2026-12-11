'use strict';
// v26bz: Events notifications through the existing WhatsApp NotificationService (who hears what, once), step 8 of the
// importer, announcements, the setup check, and the permission rules. Pure functions; the routes are tested in supabase/tests.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };
const fmt = { day: (d) => E.longDay(d), time: (t) => E.timeLabel(t) };

(async () => {
  const N = await import(path.join(root, 'supabase/functions/api/events/notify.js'));
  const T = await import(path.join(root, 'supabase/functions/api/notifications/templates.js'));
  assert.strictEqual(E.APP_VERSION, '26bz-1'); ok();

  // ---- a published event, as monitor.live builds it
  const names = { a: 'Sara Ali', b: 'Maria Jose', c: 'Hana Khan', d: 'Noor Saleh' };
  const L = { event: { id: 'ev1', name: 'Pairs Night', event_date: '2027-02-06', venue: 'JVT' }, rotating: false, nameOf: (id) => names[id] || '',
    teams: [{ id: 't1', playerIds: ['a', 'b'] }, { id: 't2', playerIds: ['c', 'd'] }],
    matches: [{ id: 'm2', home: ['a', 'b'], away: ['c', 'd'], date: '2027-02-06', time: '20:00', court: 'Court 2' }, { id: 'm1', home: ['a', 'b'], away: ['c', 'd'], date: '2027-02-06', time: '19:00', court: 'Court 1' }] };
  const eps = [{ player_id: 'a', status: 'ENROLLED', group_name: 'A' }, { player_id: 'b', status: 'ENROLLED', group_name: 'A' }, { player_id: 'c', status: 'ENROLLED', group_name: 'A' }, { player_id: 'd', status: 'ENROLLED', group_name: 'A' },
    { player_id: null, source_name: 'Ghost', status: 'UNRESOLVED' }, { player_id: 'x', status: 'REMOVED' }];
  const pub = N.published(L, eps, fmt);
  assert.deepStrictEqual(pub.map((p) => p.playerId), ['a', 'b', 'c', 'd'], 'enrolled players only');
  assert.strictEqual(pub[0].key, 'ev:pub:ev1:a');
  assert.deepStrictEqual([pub[0].data.partner, pub[0].data.group], ['Maria Jose', 'A']);
  assert.match(pub[0].data.first, /7:00 PM on Court 1/, 'the earliest match');
  const txt = T.render('event_update', pub[0].data, { name: 'Sara', brand: 'JVT Padel Community' });
  assert.match(txt, /^🎾 Hi Sara, you are in \*Pairs Night\*/); assert.match(txt, /Partner: Maria Jose/); assert.match(txt, /My Events/);
  ok();

  // ---- changes: each player hears only what concerns them; a change of place reaches everyone; one message per player
  const C = { event: { id: 'ev1', name: 'Pairs Night' }, names: new Map(Object.entries(names)), courts: [{ id: 'c1', name: 'Court 1' }, { id: 'c2', name: 'Court 2' }],
    teams: [{ id: 't1', playerIds: ['a', 'b'] }, { id: 't2', playerIds: ['c', 'd'] }],
    matches: [{ id: 'm1', homeTeamId: 't1', awayTeamId: 't2' }, { id: 'm9', homePlayerIds: ['a'], awayPlayerIds: ['c'] }],
    players: eps.map((p, i) => Object.assign({ id: 'ep' + i }, p)) };
  const changes = [
    { key: 'k1', kind: 'MATCH_TIME', item: 'Match 1', data: { matchId: 'm1', date: '2027-02-06', time: '21:00' } },
    { key: 'k2', kind: 'MATCH_COURT', item: 'Match 1', data: { matchId: 'm1', courtId: 'c2' } },
    { key: 'k3', kind: 'RANKING', item: 'Sara Ali', data: { epId: 'ep0', to: '2' } },
    { key: 'k4', kind: 'EVENT_FIELD', item: 'Location', data: { col: 'venue', value: 'JVT Padel Club' } },
    { key: 'k5', kind: 'EVENT_FIELD', item: 'Description', data: { col: 'description', value: 'x' } },
    { key: 'k6', kind: 'MATCH_TIME', item: 'Match 2', data: { matchId: 'm9', time: '22:00' }, locked: 'played' },
    { key: 'k7', kind: 'PLAYER_GROUP', item: 'Hana Khan', data: { playerId: 'c', to: 'B' } },
  ];
  let out = N.changed(C, changes, ['k1', 'k2', 'k3', 'k5', 'k6', 'k7'], { importId: 'imp1', enrolledAfter: ['a', 'b', 'c', 'd'] }, fmt);
  const by = Object.fromEntries(out.map((x) => [x.playerId, x.data.lines]));
  assert.deepStrictEqual(Object.keys(by).sort(), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(by.a, ['Match 1 is now Sat, 6 Feb 2027 at 9:00 PM'.replace('Sat, 6 Feb 2027', fmt.day('2027-02-06')), 'Match 1 is now on Court 2', 'Your ranking is now 2']);
  assert.ok(!by.b.some((l) => /ranking/.test(l)), 'only Sara hears about her ranking');
  assert.ok(by.c.includes('Your group is now B'));
  assert.ok(!Object.values(by).flat().some((l) => /22:00|10:00 PM|Description/.test(l)), 'a locked change and a description change are not announced');
  assert.strictEqual(out[0].key, 'ev:chg:imp1:' + out[0].playerId);
  out = N.changed(C, changes, ['k4'], { importId: 'imp2', enrolledAfter: ['a', 'b', 'c', 'd'] }, fmt);
  assert.strictEqual(out.length, 4); assert.deepStrictEqual(out[0].data.lines, ['Location: now JVT Padel Club']);
  assert.match(T.render('event_update', out[0].data, { name: 'Noor' }), /has changed:\n• Location: now JVT Padel Club/);
  assert.deepStrictEqual(N.changed(C, changes, [], { importId: 'imp3' }, fmt), [], 'nothing accepted, nobody messaged');
  ok();

  // ---- announcements: everyone, or the ticked groups only
  const eps2 = eps.concat([{ player_id: 'e', status: 'ENROLLED', group_name: 'B' }]);
  assert.strictEqual(N.announced({ id: 'u1', title: 'Hi', audience: [] }, eps2).length, 5);
  assert.deepStrictEqual(N.announced({ id: 'u1', title: 'Hi', audience: ['B'] }, eps2).map((x) => x.playerId), ['e']);
  assert.match(T.render('event_update', { kind: 'announcement', eventName: 'Pairs Night', title: 'Water', body: 'Bring it' }, { name: 'E' }), /📣 Hi E, news from \*Pairs Night\*: \*Water\*\nBring it/);
  assert.ok(T.EVENTS.includes('event_update') && T.EVENT_LABEL.event_update, 'the admin can switch Events messages on and off');
  ok();

  // ---- wiring
  const svc = read('supabase/functions/api/events/service.js'), ui = read('js/events.js'), core = read('supabase/functions/api/core.js'), ns = read('supabase/functions/api/notifications/service.js');
  assert.ok(/sendEventUpdate: add\('event_update'\)/.test(ns));
  assert.ok(/makeEvents\(\{[^}]*notify, defer/.test(core));
  assert.ok(svc.includes("'events/announce': 'MANAGER'") && svc.includes("'events/health': 'ADMIN'"));
  assert.ok(/e\.is_test \|\| !LOUD\.includes\(e\.status\)/.test(svc), 'a test, draft or pending event never messages');
  assert.ok(/You no longer manage this event/.test(svc), 'the change report and apply check the manager again');
  assert.ok(/LIVE_STEPS = 8/.test(ui) && /function publishStep/.test(ui) && /function announcementsCard/.test(ui) && /function healthCard/.test(ui));
  ok();
  console.log(n + ' v26bz tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
