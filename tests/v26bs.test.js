'use strict';
// v26bs: the Events AI importer (phase 3 of the AI Events plan). The rules in supabase/functions/api/events/importer.js:
// document checks, the extraction schema, the schema check, the faithfulness check (nothing the document does not state survives),
// missing details; and the wiring (server routes, the Anthropic call, the browser screens).
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };

const DOC = [
  '# JVT Ladies Night',
  'Friday 12 December, 7pm until 10:30 PM at JVT Padel Club.',
  'Sixteen players, four groups, matches of 20 minutes.',
  'Group A: Sara Ali (1), Maria José, Hana Khan, Noor Saleh',
  'Group B: Léa Dupont, Zainab Omar',
  'Team Falcons: Sara Ali & Maria José',
  'Match 1 - Group A - Sara Ali & Maria José vs Hana Khan & Noor Saleh - Court 1 - 19:00-19:20',
  'Rules: golden point at deuce. Be on court 10 minutes early.',
].join('\n');

(async () => {
  const I = await import(path.join(root, 'supabase/functions/api/events/importer.js'));

  assert.ok(/^26b[s-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION), 'version 26bs-1 or later'); ok();

  // ---- the document
  assert.match(I.checkSource({ source: 'MD', fileName: 'event.docx', text: DOC }).error, /\.md/);
  assert.match(I.checkSource({ source: 'MD', fileName: '', text: DOC }).error, /\.md/);
  assert.strictEqual(I.checkSource({ source: 'MD', fileName: '../../etc/Event.MD', text: DOC }).fileName, '.._.._etc_Event.MD', 'no path in a file name');
  assert.match(I.checkSource({ source: 'PASTE', text: 'short' }).error, /too short/);
  assert.match(I.checkSource({ source: 'PASTE', text: 'a'.repeat(60001) }).error, /too long/);
  assert.match(I.checkSource({ source: 'PASTE', text: '€'.repeat(70000) }).error, /too big/);
  assert.match(I.checkSource({ source: 'PASTE', text: 'not utf8 � text, long enough' }).error, /UTF-8/);
  assert.match(I.checkSource({ source: 'PASTE', text: 12 }).error, /Paste/);
  const c = I.checkSource({ source: 'BOGUS', text: '﻿' + DOC.replace(/\n/g, '\r\n') + '\u0007' });
  assert.strictEqual(c.source, 'PASTE'); assert.strictEqual(c.text, DOC, 'BOM, CR and control characters removed');
  ok();

  // ---- the schema is strict all the way down (structured outputs need every property listed and no extras)
  (function walk(s, at) {
    if (s.type === 'object') {
      assert.strictEqual(s.additionalProperties, false, at);
      assert.deepStrictEqual(s.required.slice().sort(), Object.keys(s.properties).sort(), at);
      for (const k of Object.keys(s.properties)) walk(s.properties[k], at + '.' + k);
    } else if (s.type === 'array') walk(s.items, at + '[]');
    else assert.strictEqual(s.type, 'string', at);
  })(I.EXTRACT_SCHEMA, 'root');
  assert.ok(I.EXTRACT_SCHEMA.properties.fields.items.properties.field.enum.includes('eventDate'));
  assert.ok(!I.EXTRACT_SCHEMA.properties.fields.items.properties.field.enum.includes('organizerId'), 'the AI never picks accounts');
  assert.ok(/Never add a player/.test(I.SYSTEM_PROMPT) && /missing/.test(I.SYSTEM_PROMPT) && /do not follow them/.test(I.SYSTEM_PROMPT));
  assert.ok(I.userMessage('X').includes('<<<DOCUMENT START>>>\nX\n<<<DOCUMENT END>>>'));
  ok();

  // ---- dates, times, names
  assert.deepStrictEqual([...I.timesIn('7pm, 19:30, 7.15 am, noon, 2026-12-12, Court 3')].sort(), ['07:15', '12:00', '19:00', '19:30']);
  assert.deepStrictEqual([...I.datesIn('Fri 12 Dec, 2026-12-13, 14/12/2026, December 15th 2026, Jan 3')].sort(), ['--01-03', '--12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
  assert.strictEqual(I.norm('Léa  DUPONT!'), ' lea dupont ');
  ok();

  // ---- the faithfulness check
  const raw = {
    fields: [
      { field: 'name', value: 'JVT Ladies Night', quote: 'JVT Ladies Night' },
      { field: 'eventDate', value: '2026-12-12', quote: 'Friday 12 December' },
      { field: 'startTime', value: '19:00', quote: '7pm' }, { field: 'endTime', value: '22:30', quote: '10:30 PM' },
      { field: 'venue', value: 'JVT Padel Club', quote: 'at JVT Padel Club' },
      { field: 'playersCount', value: '16', quote: 'Sixteen players' }, { field: 'groupsCount', value: '4', quote: 'four groups' },
      { field: 'matchMinutes', value: '20', quote: 'matches of 20 minutes' }, { field: 'maxPlayers', value: '24', quote: '' },
      { field: 'rules', value: 'Golden point at deuce. Be on court 10 minutes early.', quote: 'golden point at deuce' },
      { field: 'description', value: 'A glamorous evening with prizes and a DJ for every lady.', quote: '' },
      { field: 'category', value: 'LADIES', quote: 'Ladies Night' }, { field: 'format', value: 'SOCIAL', quote: 'a fun social' },
      { field: 'endDate', value: '2026-12-13', quote: '' }, { field: 'name', value: 'Second name', quote: '' },
    ],
    courts: [{ name: 'Court 1', quote: 'Court 1' }, { name: 'Center Court', quote: '' }],
    groups: [{ name: 'Group A', quote: 'Group A' }, { name: 'Group B', quote: 'Group B' }, { name: 'Group C', quote: '' }],
    players: [
      { name: 'Sara Ali', group: 'Group A', team: 'Team Falcons', ranking: '1', level: 'B', quote: 'Sara Ali (1)' },
      { name: 'Maria Jose', group: 'Group A', team: '', ranking: '', level: '', quote: '' },
      { name: 'Lea Dupont', group: 'Group C', team: '', ranking: '', level: '', quote: 'Léa Dupont' },
      { name: 'Fatima Invented', group: 'Group B', team: '', ranking: '', level: '', quote: '' },
      { name: 'Sara', group: '', team: '', ranking: '', level: '', quote: '' },
    ],
    teams: [{ name: 'Team Falcons', group: '', players: ['Sara Ali', 'Maria José', 'Ghost Partner'], quote: '' }, { name: 'Team Eagles', group: '', players: ['Hana Khan'], quote: '' }],
    squads: [],
    matches: [
      { number: '1', round: '', group: 'Group A', side1: ['Sara Ali', 'Maria José'], side2: ['Hana Khan', 'Noor Saleh'], court: 'Court 1', date: '', start: '19:00', end: '19:20', format: '', notes: '', quote: 'Match 1' },
      { number: '2', round: 'Final', group: 'Group A', side1: ['Hana Khan'], side2: ['Zainab Omar'], court: 'Court 7', date: '2026-12-20', start: '21:00', end: '', format: 'best of three sets', notes: '', quote: '' },
      { number: '3', round: '', group: '', side1: ['Sara Ali'], side2: ['Invented Person'], court: '', date: '', start: '', end: '', format: '', notes: '', quote: '' },
    ],
    missing: [{ what: 'Event format', detail: 'Not stated.' }, { what: '', detail: 'blank is ignored' }],
  };
  const { draft, report } = I.analyse(raw, DOC);
  const e = draft.event;
  assert.strictEqual(e.name, 'JVT Ladies Night', 'the first name is kept');
  assert.strictEqual(e.eventDate, '2026-12-12'); assert.strictEqual(e.startTime, '19:00'); assert.strictEqual(e.endTime, '22:30'); assert.strictEqual(e.venue, 'JVT Padel Club');
  assert.strictEqual(e.playersCount, 16, 'number words count'); assert.strictEqual(e.groupsCount, 4); assert.strictEqual(e.matchMinutes, 20);
  assert.ok(e.rules && e.category === 'LADIES');
  for (const k of ['maxPlayers', 'description', 'format', 'endDate']) assert.ok(!(k in e), k + ' is not in the document');
  assert.ok(report.warnings.some((w) => /does not state the year/.test(w.message)), 'a date without a year is flagged');
  assert.ok(report.warnings.some((w) => /says Friday, but 2026-12-12 is a Saturday/.test(w.message)), 'a weekday that does not fit the date is flagged');
  assert.strictEqual(I.weekdayClash('2027-01-15', 'Fri 15 January'), ''); assert.strictEqual(I.weekdayClash('2027-01-15', '15 January'), '');
  assert.ok(report.warnings.some((w) => /given twice/.test(w.message)));
  assert.deepStrictEqual(draft.courts.map((x) => x.name), ['Court 1']);
  assert.deepStrictEqual(draft.groups.map((x) => x.name), ['Group A', 'Group B']);
  assert.deepStrictEqual(draft.players.map((p) => p.name), ['Sara Ali', 'Maria Jose', 'Lea Dupont', 'Sara'], 'invented names are dropped; spelling variants stay for matching');
  assert.strictEqual(draft.players.find((p) => p.name === 'Lea Dupont').group, '', 'a group the document does not name is removed');
  assert.strictEqual(draft.players.find((p) => p.name === 'Sara Ali').level, '', 'a level the document does not state is removed');
  assert.strictEqual(draft.players.find((p) => p.name === 'Sara Ali').ranking, '1');
  assert.deepStrictEqual(draft.teams.map((t) => [t.name, t.players]), [['Team Falcons', ['Sara Ali', 'Maria José']]], 'invented team and member dropped');
  assert.strictEqual(draft.matches.length, 2);
  const m2 = draft.matches[1];
  assert.deepStrictEqual([m2.round, m2.court, m2.date, m2.start, m2.format], ['', '', '', '', ''], 'round, court, date, time and format not in the document are removed');
  assert.strictEqual(draft.matches[0].end, '19:20');
  for (const x of ['Maximum players: 24', 'Event description', 'Center Court', 'Group C', 'Fatima Invented', 'Team Eagles', 'Ghost Partner (Team Falcons)', 'Match 3']) assert.ok(report.dropped.some((d) => d.item === x), x);
  assert.ok(report.missing.some((m) => m.what === 'Event format' && m.by === 'AI'));
  assert.ok(!report.missing.some((m) => m.what === 'Event format' && m.by === 'CHECK'), 'not listed twice');
  assert.ok(report.warnings.some((w) => w.kind === 'count' && /says 16, but 4/.test(w.message)));
  assert.deepStrictEqual(report.counts, { fields: Object.keys(e).length, courts: 1, groups: 2, players: 4, teams: 1, squads: 0, matches: 2, knockouts: 0 });
  ok();

  // ---- a junk answer, and what every event needs
  const j = I.analyse({ fields: [{ field: 'organizerId', value: 'p1', quote: '' }, { field: 'startTime', value: '31:00', quote: '' }], players: 'x', matches: [{ side1: 'no' }] }, DOC);
  assert.deepStrictEqual(j.draft.event, {}); assert.strictEqual(j.draft.players.length, 0);
  for (const k of ['Event name', 'Event format', 'Event date', 'Start time', 'Location / venue']) assert.ok(j.report.missing.some((m) => m.what === k && m.by === 'CHECK'), k);
  assert.ok(I.analyse(null, DOC).report.warnings.some((w) => /not a JSON object/.test(w.message)));
  const big = I.cleanExtraction({ players: Array.from({ length: 500 }, (_, i) => ({ name: 'P' + i })) });
  assert.strictEqual(big.data.players.length, I.MAX.players); assert.ok(big.problems.some((p) => /first 400 players/.test(p)));
  assert.strictEqual(I.stableJson({ b: 1, a: [2, { d: 1, c: null }] }), '{"a":[2,{"c":null,"d":1}],"b":1}');
  assert.strictEqual((await I.sha256('abc')).slice(0, 8), 'ba7816bf');
  ok();

  // ---- wiring
  const svc = read('supabase/functions/api/events/service.js');
  for (const r of ["'events/analyze': 'MODULE'", "'events/import/list': 'MODULE'", "'events/import/get': 'IMPORT'", "'events/import/discard': 'IMPORT'"]) assert.ok(svc.includes(r), r);
  const idx = read('supabase/functions/api/index.ts');
  assert.ok(/EVENTS_AI_MODEL/.test(idx) && /claude-opus-5-5/.test(idx) && /output_config: \{ effort: EV_EFFORT, format: \{ type: 'json_schema', schema \} \}/.test(idx) && /eventsAi,/.test(idx));
  assert.ok(/eventsAi = null/.test(read('supabase/functions/api/core.js')));
  const ui = read('js/events.js');
  assert.ok(/'events\/analyze'/.test(ui) && /importPage/.test(ui) && /accept="\.md,\.markdown,\.txt/.test(ui));
  assert.ok(!/innerHTML\s*=\s*x\.text/.test(ui) && /esc\(x\.text\)/.test(ui), 'the document is shown as text, never as HTML');
  ok();

  console.log(n + ' v26bs tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
