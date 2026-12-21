'use strict';
// v26bv: the validation report and the approval rules (supabase/functions/api/events/validate.js): names that need a decision,
// groups, rankings, duplicate matches, court and player clashes, dates and times, totals, corrections by hand, approval.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };
const acct = (id, firstName, lastName, gender) => ({ id, firstName, lastName, username: id, role: 'player', is_approved: true, gender: gender || 'FEMALE' });
const COURTS = [{ id: 'c1', name: 'Court 1', isActive: true }, { id: 'c2', name: 'Court 2', isActive: true }];

(async () => {
  const T = await import(path.join(root, 'supabase/functions/api/events/structure.js'));
  const X = await import(path.join(root, 'supabase/functions/api/events/matching.js'));
  const V = await import(path.join(root, 'supabase/functions/api/events/validate.js'));
  assert.ok(/^26(b[v-z]|c[a-z]|d[a-z])-1$/.test(E.APP_VERSION), 'version 26bv-1 or later'); ok();

  const A = ['Sara Ali', 'Maria Jose', 'Hana Khan', 'Noor Saleh', 'Lea Dupont', 'Zainab Omar', 'Amal Aziz', 'Rana Sami'].map((nm, i) => acct('a' + i, ...nm.split(' ')));
  A.push(acct('m1', 'Omar', 'Faris', 'MALE'));
  const run = (draft, opts) => { if (!draft.people) draft.people = X.matchDraft(draft, A); const plan = T.buildPlan(draft, COURTS, draft.courtMap); return { plan, v: V.validate(draft, plan, Object.assign({ today: '2027-01-01', accounts: A }, opts || {})) }; };
  const find = (v, check, re) => v.issues.filter((i) => i.check === check && re.test(i.item + ' ' + i.message));

  // ---- a clean fixed-pairs event: nothing to fix
  const base = () => ({
    event: { name: 'Pairs Cup', eventDate: '2027-01-23', startTime: '18:00', venue: 'JVT', category: 'LADIES', format: 'TOURNAMENT', matchMinutes: 30 },
    courts: [{ name: 'Court 1' }, { name: 'Court 2' }], groups: [{ name: 'Group A' }], squads: [], players: [],
    teams: [{ name: 'Falcons', group: 'Group A', players: ['Sara Ali', 'Maria Jose'] }, { name: 'Eagles', group: 'Group A', players: ['Hana Khan', 'Noor Saleh'] }, { name: 'Owls', group: 'Group A', players: ['Lea Dupont', 'Zainab Omar'] }],
    matches: [
      { number: '1', group: 'Group A', side1: ['Falcons'], side2: ['Eagles'], court: 'Court 1', date: '', start: '18:00', end: '' },
      { number: '2', group: 'Group A', side1: ['Owls'], side2: ['Falcons'], court: 'Court 1', date: '', start: '18:30', end: '' },
      { number: '3', group: 'Group A', side1: ['Eagles'], side2: ['Owls'], court: 'Court 2', date: '', start: '19:00', end: '' },
    ],
  });
  const c = run(base());
  // 26ca: the pairs of a pool are each their own group; that is the one note to tick
  assert.deepStrictEqual(c.v.counts, { error: 0, warning: 1, info: 0 }, JSON.stringify(c.v.issues));
  assert.match(c.v.issues[0].message, /Each pair is ranked as its own group/);
  const pairsAck = c.v.issues.map((i) => i.key);
  assert.ok(find(c.v, 'schedule', /Falcons|Sara Ali/).length === 0, 'back to back is not a clash');
  assert.strictEqual(c.v.overview.matches, 3); assert.strictEqual(c.v.overview.teams, 3); assert.strictEqual(c.v.overview.enrolled, 6);
  assert.strictEqual(c.v.minutes, 30); assert.strictEqual(c.v.minutesKnown, true);
  assert.strictEqual(V.approvalError(c.v, pairsAck), '');
  const w = base(); w.matches[0].court = ''; const cw = run(w).v;
  assert.deepStrictEqual(cw.counts, { error: 0, warning: 2, info: 0 }, JSON.stringify(cw.issues));
  assert.strictEqual(V.approvalError(cw, pairsAck), 'Tick each warning as checked first (1 left).');
  assert.strictEqual(V.approvalError(cw, cw.issues.map((i) => i.key)), '');
  assert.deepStrictEqual(run(w).v.issues.map((i) => i.key), cw.issues.map((i) => i.key), 'the same problem keeps the same key');
  ok();

  // ---- court and player clashes
  const d1 = base(); d1.matches[2].court = 'Court 1'; d1.matches[2].start = '18:45';
  const r1 = run(d1);
  assert.ok(find(r1.v, 'courts', /Court 1: overlaps Match 2/).some((i) => i.level === 'error'), 'two matches on one court');
  assert.ok(find(r1.v, 'schedule', /Lea Dupont and Zainab Omar: overlaps Match 2/).length === 1, 'Owls play two matches at once, reported once');
  const d2 = base(); delete d2.event.matchMinutes; d2.matches[2].start = '19:15'; d2.matches[2].court = 'Court 1';
  const r2 = run(d2);
  const cl = find(r2.v, 'courts', /overlaps/);
  assert.ok(cl.length && cl.every((i) => i.level === 'warning') && /60 minutes was assumed/.test(cl[0].message), 'unknown length: a warning');
  const d3 = base(); d3.matches[2].start = '18:00';
  assert.ok(find(run(d3).v, 'schedule', /same start/).some((i) => i.level === 'error'), 'Eagles at 18:00 twice');
  ok();

  // ---- duplicates, a player twice, invalid times, dates outside the event
  const d4 = base();
  d4.matches.push(Object.assign({}, d4.matches[0], { number: '4' }));
  d4.matches.push({ number: '5', group: 'Group A', side1: ['Sara Ali', 'Hana Khan'], side2: ['Sara Ali', 'Noor Saleh'], court: '', date: '2027-01-30', start: '20:00', end: '19:00' });
  const r4 = run(d4);
  assert.ok(find(r4.v, 'matches', /Match 4.*Repeats Match 1/).some((i) => i.level === 'error'));
  assert.ok(find(r4.v, 'matches', /same player is in this match twice/).length);
  assert.ok(find(r4.v, 'schedule', /Ends \(19:00\) before it starts/).length);
  assert.ok(find(r4.v, 'schedule', /after the event ends/).length);
  assert.ok(V.approvalError(r4.v, r4.v.issues.map((i) => i.key)).startsWith('Fix the'), 'errors block, ticks or not');
  ok();

  // ---- players: possible match (error), not found (warning), unassigned (note), Ladies event with a man's account
  const d5 = { event: { name: 'Social', eventDate: '2027-02-01', venue: 'JVT', startTime: '19:00', category: 'LADIES', format: 'SOCIAL' }, courts: [], groups: [], teams: [], matches: [], squads: [],
    players: [{ name: 'Sara' }, { name: 'Ghost Name' }, { name: 'Omar Faris' }, { name: 'Nobody Else' }] };
  d5.people = X.matchDraft(d5, A);
  const nobody = d5.people.find((p) => p.name === 'Nobody Else');
  d5.people = X.resolve(d5.people, nobody.id, { unassign: true }, A, false).people;
  const r5 = run(d5);
  assert.strictEqual(find(r5.v, 'players', /^Sara Could be/)[0].level, 'error');
  assert.strictEqual(find(r5.v, 'players', /^Ghost Name/)[0].level, 'warning');
  assert.strictEqual(find(r5.v, 'players', /^Nobody Else/)[0].level, 'info');
  assert.ok(find(r5.v, 'players', /Ladies event/).length);
  ok();

  // ---- groups and rankings, totals, the event's own information
  const d6 = { event: { name: 'Americano', eventDate: '2026-12-01', format: 'TOURNAMENT', playersCount: 10, rankingSystem: 'Seeds by level' }, courts: [], teams: [], squads: [],
    groups: [{ name: 'A' }, { name: 'B' }], players: [{ name: 'Sara Ali', group: 'A', ranking: '1' }, { name: 'Maria Jose', group: 'A', ranking: '1' }, { name: 'Hana Khan', group: 'A' }, { name: 'Noor Saleh', group: 'B' }],
    matches: [{ number: '1', group: 'B', side1: ['Sara Ali', 'Noor Saleh'], side2: ['Maria Jose', 'Hana Khan'], court: '', start: '' }, { number: '2', group: 'A', side1: ['Sara Ali', 'Hana Khan'], side2: ['Maria Jose', 'Noor Saleh'], court: '', start: '' }] };
  const r6 = run(d6, { report: { fieldErrors: [{ field: 'endTime', message: 'End time must be a time such as 19:30.' }], missing: [{ what: 'Scoring', detail: 'not stated', by: 'AI' }] } });
  assert.ok(find(r6.v, 'matches', /two players of a pair are in different groups/).some((i) => i.level === 'error'), 'a pair plays for one group');
  assert.ok(find(r6.v, 'players', /rankings .* not used/).length, 'individual rankings are ignored');
  assert.strictEqual(r6.v.issues.filter((i) => i.check === 'rankings').length, 0, '26ca: events never use player rankings');
  assert.ok(find(r6.v, 'counts', /says 10, but 4 players/).length);
  assert.ok(find(r6.v, 'event', /in the past/).length && find(r6.v, 'event', /no location/).length && find(r6.v, 'event', /not usable/).length);
  assert.ok(find(r6.v, 'event', /AI noted/).every((i) => i.level === 'info'));
  ok();

  // ---- corrections by hand
  const d7 = base(); d7.people = X.matchDraft(d7, A);
  const e1 = V.editEvent(d7, { venue: 'JVT Club', matchMinutes: '', name: 'Pairs Cup' });
  assert.deepStrictEqual(e1.changes, { venue: { from: 'JVT', to: 'JVT Club' }, matchMinutes: { from: 30, to: '' } });
  assert.ok(!('matchMinutes' in e1.event) && e1.event.name === 'Pairs Cup' && d7.event.venue === 'JVT', 'the draft itself is untouched');
  assert.match(V.editEvent(d7, { endTime: '17:00' }).errors[0].message, /after the start time/);
  assert.match(V.editEvent(d7, { format: 'NOPE' }).errors[0].message, /not one of the allowed/);
  assert.ok(V.editEvent(d7, { organizerId: 'x' }).errors.length, 'only the document fields');
  const plan7 = T.buildPlan(d7, COURTS, {});
  const names = plan7.courts.map((x) => x.name).concat(COURTS.map((x) => x.name));
  const m1 = V.editMatch(d7, plan7, 2, { court: 'court 1', start: '7:15 pm', date: '2027-01-23' }, names);
  assert.deepStrictEqual(m1.changes, { date: { from: '', to: '2027-01-23' }, start: { from: '19:00', to: '19:15' }, court: { from: 'Court 2', to: 'court 1' } });
  assert.strictEqual(m1.match.edited, true);
  assert.match(V.editMatch(d7, plan7, 2, { court: 'Court 7' }, names).error, /Choose one of the courts/);
  assert.match(V.editMatch(d7, plan7, 2, { group: 'Group Z' }, names).error, /groups/);
  assert.match(V.editMatch(d7, plan7, 2, { start: '20:00', end: '19:00' }, names).error, /after the start/);
  assert.match(V.editMatch(d7, plan7, 9, { start: '20:00' }, names).error, /not in this import/);
  const rm = V.editMatch(d7, plan7, 1, { remove: true }, names);
  d7.matches[1] = rm.match;
  const p7 = T.buildPlan(d7, COURTS, {});
  assert.strictEqual(p7.matches.length, 2); assert.deepStrictEqual(p7.matches.map((m) => m.index), [0, 2], 'indexes stay those of the document');
  assert.strictEqual(p7.removed[0].label, 'Match 2');
  assert.strictEqual(V.editMatch(d7, p7, 1, { restore: true }, names).match.removed, undefined);
  assert.ok(T.toCommit(p7, { newId: (p) => p + Math.random() }).ops.filter((o) => o.table === 'event_matches').length === 2, 'a removed match is not created');
  ok();

  // ---- wiring
  const svc = read('supabase/functions/api/events/service.js');
  for (const r of ['validate', 'edit', 'approve']) assert.ok(svc.includes("'events/import/" + r + "': 'IMPORT'"), r);
  assert.ok(svc.includes("'IMPORT_EDITED'") && svc.includes("'IMPORT_APPROVED'"));
  const ui = read('js/events.js');
  assert.ok(/validateStep/.test(ui) && /step=validate/.test(ui) && /'events\/import\/approve'/.test(ui) && /data-change="ev-ack"/.test(ui));
  ok();
  console.log(n + ' v26bv tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
