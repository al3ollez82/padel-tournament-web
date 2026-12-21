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
  assert.ok(/^26(bz|c[a-z]|d[a-z])-1$/.test(E.APP_VERSION)); ok();

  // ---- 26ca: a published event of groups, as play.modelOut returns it: one message per group member, with group, partner, first match
  const P = (playerId, name) => ({ playerId, name });
  const red = { id: 'g1', name: 'Red', members: [Object.assign(P('a', 'Sara Ali'), { captain: true }), P('b', 'Maria Jose')] }, blue = { id: 'g2', name: 'Blue', pool: '', members: [P('c', 'Hana Khan'), P('d', 'Noor Saleh'), P('e', 'Lea Dupont')] };
  const play = { groups: [red, blue], matches: [
    { id: 'm2', status: 'SCHEDULED', date: '2027-02-06', start: '20:00', court: 'Court 2', groupA: red, groupB: blue, pairA: [P('a', 'Sara Ali'), P('b', 'Maria Jose')], pairB: [P('c', 'Hana Khan'), P('d', 'Noor Saleh')] },
    { id: 'm1', status: 'SCHEDULED', date: '2027-02-06', start: '19:00', court: 'Court 1', groupA: red, groupB: blue, pairA: [P('a', 'Sara Ali'), P('b', 'Maria Jose')], pairB: [P('c', 'Hana Khan'), P('d', 'Noor Saleh')] },
    { id: 'm3', status: 'CANCELLED', date: '2027-02-06', start: '18:00', court: 'Court 1', groupA: red, groupB: blue, pairA: [P('a', 'Sara Ali'), P('b', 'Maria Jose')], pairB: [P('e', 'Lea Dupont'), P('d', 'Noor Saleh')] }] };
  const ev = { id: 'ev1', name: 'Team Night', event_date: '2027-02-06', venue: 'JVT' };
  const pub = N.published(play, ev, fmt);
  assert.deepStrictEqual(pub.map((p) => p.playerId), ['a', 'b', 'c', 'd', 'e'], 'every member once');
  assert.strictEqual(pub[0].key, 'ev:pub:ev1:a');
  assert.deepStrictEqual([pub[0].data.partner, pub[0].data.group], ['Maria Jose', 'Red (captain)']);
  assert.match(pub[0].data.first, /7:00 PM on Court 1 v Blue/, 'the earliest match that is not cancelled, against the other group');
  assert.deepStrictEqual([pub[4].data.partner, pub[4].data.first], ['', ''], 'a member without a match yet');
  const pool = N.published({ groups: [{ id: 'g9', name: 'Sara Ali & Maria Jose', pool: 'Group A', members: [P('a', 'Sara Ali')] }], matches: [] }, ev, fmt);
  assert.strictEqual(pool[0].data.group, 'Sara Ali & Maria Jose, Group A', 'a pair-group keeps its pool');
  const txt = T.render('event_update', pub[0].data, { name: 'Sara', brand: 'JVT Padel Community' });
  assert.match(txt, /^🎾 Hi Sara, you are in \*Team Night\*/); assert.match(txt, /Partner: Maria Jose/); assert.match(txt, /My Events/);
  ok();

  // ---- changes: each player hears only what concerns them; a change of place reaches everyone; one message per player
  const names = { a: 'Sara Ali', b: 'Maria Jose', c: 'Hana Khan', d: 'Noor Saleh', e: 'Lea Dupont' };
  const C = { event: { id: 'ev1', name: 'Team Night' }, names: new Map(Object.entries(names)), courts: [{ id: 'c1', name: 'Court 1' }, { id: 'c2', name: 'Court 2' }],
    members: ['a', 'b', 'c', 'd', 'e'].map((player_id) => ({ player_id })),
    matches: [{ id: 'm1', players: ['a', 'b', 'c', 'd'].map((player_id) => ({ player_id })) }, { id: 'm9', players: [{ player_id: 'a' }, { player_id: 'e' }] }] };
  const changes = [
    { key: 'k1', kind: 'MATCH_TIME', item: 'Match 1', data: { matchId: 'm1', date: '2027-02-06', time: '21:00' } },
    { key: 'k2', kind: 'MATCH_COURT', item: 'Match 1', data: { matchId: 'm1', courtId: 'c2' } },
    { key: 'k3', kind: 'CAPTAIN', item: 'Maria Jose', data: { playerId: 'b', group: 'Red' } },
    { key: 'k4', kind: 'EVENT_FIELD', item: 'Location', data: { col: 'venue', value: 'JVT Padel Club' } },
    { key: 'k5', kind: 'EVENT_FIELD', item: 'Description', data: { col: 'description', value: 'x' } },
    { key: 'k6', kind: 'MATCH_TIME', item: 'Match 2', data: { matchId: 'm9', time: '22:00' }, locked: 'played' },
    { key: 'k7', kind: 'MEMBER_GROUP', item: 'Hana Khan', data: { playerId: 'c', from: 'Blue', to: 'Red' } },
  ];
  let out = N.changed(C, changes, ['k1', 'k2', 'k3', 'k5', 'k6', 'k7'], { importId: 'imp1', membersAfter: [] }, fmt);
  const by = Object.fromEntries(out.map((x) => [x.playerId, x.data.lines]));
  assert.deepStrictEqual(Object.keys(by).sort(), ['a', 'b', 'c', 'd'], 'Lea is in no changed match');
  assert.deepStrictEqual(by.a, ['Match 1 is now ' + fmt.day('2027-02-06') + ' at 9:00 PM', 'Match 1 is now on Court 2']);
  assert.ok(by.b.includes('You are now the captain of Red') && !by.a.some((l) => /captain/.test(l)), 'only the new captain hears it');
  assert.ok(by.c.includes('Your group is now Red'));
  assert.ok(!Object.values(by).flat().some((l) => /22:00|10:00 PM|Description/.test(l)), 'a locked change and a description change are not announced');
  assert.strictEqual(out[0].key, 'ev:chg:imp1:' + out[0].playerId);
  out = N.changed(C, changes, ['k4'], { importId: 'imp2', membersAfter: [] }, fmt);
  assert.strictEqual(out.length, 5); assert.deepStrictEqual(out[0].data.lines, ['Location: now JVT Padel Club']);
  assert.match(T.render('event_update', out[0].data, { name: 'Noor' }), /has changed:\n• Location: now JVT Padel Club/);
  assert.deepStrictEqual(N.changed(C, changes, [], { importId: 'imp3' }, fmt), [], 'nothing accepted, nobody messaged');
  // a match changed by hand: the four players, and anyone taken out of it
  const mc = N.matchChanged('m1', { date: '2027-02-06', start: '19:00', court: 'c1', pairA: ['a', 'b'], pairB: ['c', 'd'] }, { date: '2027-02-06', start: '19:00', court: 'c1', pairA: ['a', 'b'], pairB: ['c', 'e'] },
    { eventName: 'Team Night', label: 'Match 1', version: 2, courtName: (id) => (id === 'c1' ? 'Court 1' : ''), nameOf: (id) => names[id] }, fmt);
  assert.deepStrictEqual(mc.map((x) => x.playerId).sort(), ['a', 'b', 'c', 'd', 'e']);
  assert.deepStrictEqual(mc.find((x) => x.playerId === 'd').data.lines, ['Match 1: you are no longer in this match']);
  assert.strictEqual(mc[0].key, 'ev:mt:m1:2:' + mc[0].playerId);
  ok();

  // ---- announcements: everyone, or the ticked groups (or pools) only
  const mem = [{ playerId: 'a', group: 'Red' }, { playerId: 'b', group: 'Red' }, { playerId: 'e', group: 'Blue' }, { playerId: 'f', group: 'Sara & Mia', pool: 'Group A' }];
  assert.strictEqual(N.announced({ id: 'u1', title: 'Hi', audience: [] }, mem).length, 4);
  assert.deepStrictEqual(N.announced({ id: 'u1', title: 'Hi', audience: ['Blue'] }, mem).map((x) => x.playerId), ['e']);
  assert.deepStrictEqual(N.announced({ id: 'u1', title: 'Hi', audience: ['Group A'] }, mem).map((x) => x.playerId), ['f']);
  assert.match(T.render('event_update', { kind: 'announcement', eventName: 'Team Night', title: 'Water', body: 'Bring it' }, { name: 'E' }), /📣 Hi E, news from \*Team Night\*: \*Water\*\nBring it/);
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
