'use strict';
// v26bt: matching the names in an event document with player accounts (supabase/functions/api/events/matching.js):
// the four statuses, who can be matched, admin decisions, duplicates; and the browser wiring.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };
const acct = (id, firstName, lastName, username, extra) => Object.assign({ id, firstName, lastName, username, role: 'player', level: 'C', is_approved: true, approval_status: 'APPROVED', blocked: false, is_test_player: false, phone: '+971500000000' }, extra || {});

(async () => {
  const X = await import(path.join(root, 'supabase/functions/api/events/matching.js'));
  assert.ok(/^26b[t-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION), 'version 26bt-1 or later'); ok();

  const A = [acct('a1', 'Sara', 'Ali', 'sara.ali'), acct('a2', 'Maria', 'José', 'mjose'), acct('a3', 'Hana', 'Khan', 'hana'), acct('a4', 'Noor', 'Saleh', 'noor1'), acct('a5', 'Noor', 'Hassan', 'noorh'),
    acct('a6', 'Lea', 'Dupont', 'lea'), acct('a7', 'Omar', 'Farouk', 'omarf'), acct('b1', 'Blocked', 'Person', 'blk', { blocked: true }), acct('b2', 'Pending', 'Person', 'pnd', { is_approved: false, approval_status: 'PENDING' }),
    acct('t1', 'Sara', 'Ali', 'test.sara', { is_test_player: true }), acct('o1', 'Olga', 'Org', 'olga', { role: 'organizer' })];

  // ---- who may be matched
  assert.deepStrictEqual(X.eligible(A, false).map((p) => p.id), ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'o1']);
  assert.deepStrictEqual(X.eligible(A, true).map((p) => p.id), ['t1'], 'a test event: test players only');
  ok();

  // ---- levels
  const L = (w, id) => X.matchLevel(w, A.find((p) => p.id === id));
  assert.strictEqual(L('sara  ALI', 'a1'), 'EXACT'); assert.strictEqual(L('@sara.ali', 'a1'), 'USERNAME'); assert.strictEqual(L('Ali Sara', 'a1'), 'LOOSE');
  assert.strictEqual(L('Maria Jose', 'a2'), 'LOOSE', 'accents'); assert.strictEqual(L('Maria José', 'a2'), 'EXACT');
  assert.strictEqual(L('Lea Dupnot', 'a6'), 'CLOSE', 'swapped letters'); assert.strictEqual(L('Omer Farouq', 'a7'), 'CLOSE', 'one letter per word');
  assert.strictEqual(L('Sara A.', 'a1'), 'PARTIAL'); assert.strictEqual(L('S. Ali', 'a1'), 'PARTIAL'); assert.strictEqual(L('Noor', 'a4'), 'PARTIAL');
  assert.strictEqual(L('Sam Ali', 'a1'), '', 'a different first name is not a typo'); assert.strictEqual(L('Al', 'a1'), ''); assert.strictEqual(L('Ali Khan', 'a3'), '');
  assert.strictEqual(X.editDistance('dupont', 'dupnot'), 1); assert.strictEqual(X.editDistance('abc', 'abcdefgh', 3), 4);
  ok();

  // ---- a whole draft
  const draft = {
    players: [{ name: 'Sara Ali', group: 'Group A' }, { name: 'Maria Jose', group: 'Group A' }, { name: 'Noor', group: 'Group B' }, { name: 'Lea Dupnot', group: 'Group B' }, { name: 'Zainab Omar', group: 'Group B' }, { name: 'Sara Ali', group: 'Group B' }],
    teams: [{ name: 'Falcons', group: '', players: ['Hana Khan', 'Noor Saleh'] }],
    squads: [{ name: 'Red', captain: 'Omar Farouk', players: ['Sara Ali'] }],
    matches: [{ number: '1', side1: ['Falcons'], side2: ['Maria José', '@mjose'] }],
  };
  const people = X.matchDraft(draft, A);
  const by = (name, i) => people.filter((p) => p.name === name)[i || 0];
  assert.deepStrictEqual(people.map((p) => p.name), ['Sara Ali', 'Maria Jose', 'Noor', 'Lea Dupnot', 'Zainab Omar', 'Sara Ali', 'Hana Khan', 'Noor Saleh', 'Omar Farouk', '@mjose'], 'player list first; a team name in a match is not a player');
  assert.strictEqual(by('Sara Ali').status, 'MATCHED'); assert.strictEqual(by('Sara Ali').playerId, 'a1'); assert.deepStrictEqual(by('Sara Ali').where, ['Player list, Group A', 'Red']);
  assert.strictEqual(by('Sara Ali', 1).status, 'DUPLICATE', 'listed twice'); assert.strictEqual(by('Sara Ali', 1).duplicateOf, by('Sara Ali').id);
  assert.strictEqual(by('Maria Jose').status, 'POSSIBLE'); assert.deepStrictEqual(by('Maria Jose').spellings, ['Maria Jose', 'Maria José'], 'spellings of one name are one reference');
  assert.strictEqual(by('Noor').status, 'POSSIBLE'); assert.deepStrictEqual(by('Noor').candidates.map((c) => c.id), ['a5', 'a4']);
  assert.strictEqual(by('Lea Dupnot').status, 'POSSIBLE'); assert.strictEqual(by('Zainab Omar').status, 'NOT_FOUND');
  assert.strictEqual(by('Noor Saleh').status, 'MATCHED'); assert.strictEqual(by('Omar Farouk').status, 'MATCHED');
  assert.strictEqual(by('@mjose').status, 'MATCHED', 'username'); assert.strictEqual(by('@mjose').how, 'USERNAME');
  assert.ok(!JSON.stringify(people).includes('+9715'), 'no contact details in a match');
  assert.deepStrictEqual(X.summary(people).counts, { MATCHED: 5, POSSIBLE: 3, NOT_FOUND: 1, DUPLICATE: 1 });
  ok();

  // ---- the admin decides
  let r = X.resolve(people, by('Maria Jose').id, { playerId: 'a2' }, A, false);
  assert.strictEqual(by('Maria Jose').status, 'MATCHED', 'the earlier reference keeps the account');
  assert.strictEqual(by('@mjose').status, 'DUPLICATE'); assert.strictEqual(by('@mjose').duplicateOf, by('Maria Jose').id);
  r = X.resolve(people, by('Noor').id, { playerId: 'a4' }, A, false);
  assert.strictEqual(by('Noor').status, 'MATCHED'); assert.strictEqual(by('Noor').kind, 'CONFIRMED'); assert.strictEqual(by('Noor Saleh').status, 'DUPLICATE');
  r = X.resolve(people, by('Zainab Omar').id, { playerId: 'a7' }, A, false);
  assert.strictEqual(by('Zainab Omar').kind, 'MANUAL'); assert.strictEqual(by('Omar Farouk').status, 'DUPLICATE');
  assert.match(X.resolve(people, by('Zainab Omar').id, { playerId: 'b1' }, A, false).error, /approved, active/);
  assert.match(X.resolve(people, by('Zainab Omar').id, { playerId: 't1' }, A, false).error, /approved, active player/);
  assert.match(X.resolve(people, 'r999', { unassign: true }, A, false).error, /not in this import/);
  r = X.resolve(people, by('Zainab Omar').id, { unassign: true }, A, false);
  assert.strictEqual(by('Zainab Omar').status, 'NOT_FOUND'); assert.strictEqual(by('Zainab Omar').decided, 'ADMIN'); assert.strictEqual(by('Omar Farouk').status, 'MATCHED', 'the duplicate clears');
  X.resolve(people, by('Noor').id, { reset: true }, A, false);
  assert.strictEqual(by('Noor').status, 'POSSIBLE'); assert.strictEqual(by('Noor').decided, 'AUTO');
  ok();

  // ---- matching again keeps the admin's decisions that are still possible
  const again = X.matchDraft(draft, A, { previous: people });
  assert.strictEqual(again.find((p) => p.name === 'Zainab Omar').decided, 'ADMIN');
  assert.strictEqual(X.matchDraft(draft, A.filter((p) => p.id !== 'a2'), { previous: people }).find((p) => p.name === 'Maria Jose').status, 'NOT_FOUND', 'an account that is gone is not kept');
  // ---- search
  assert.deepStrictEqual(X.search(A, 'noor', false).map((c) => c.id), ['a5', 'a4']);
  assert.deepStrictEqual(X.search(A, 'sara', true).map((c) => c.id), ['t1']);
  assert.deepStrictEqual(X.search(A, 'blk', false), []); assert.deepStrictEqual(X.search(A, 's', false), []);
  assert.deepStrictEqual(Object.keys(X.search(A, 'sara', false)[0]).sort(), ['gender', 'how', 'id', 'level', 'name', 'role', 'username']);
  ok();

  // ---- wiring
  const svc = read('supabase/functions/api/events/service.js');
  for (const k of ["'events/import/resolve': 'IMPORT'", "'events/import/rematch': 'IMPORT'", "'events/import/search': 'IMPORT'", 'P.matchDraft(draft, await accounts()', ".eq('draft_hash', imp.draft_hash)"]) assert.ok(svc.includes(k), k);
  const ui = read('js/events.js');
  assert.ok(/playersStep/.test(ui) && /'events\/import\/resolve'/.test(ui) && /Leave unassigned/.test(ui) && /No account is ever created/.test(ui));
  ok();
  console.log(n + ' v26bt tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
