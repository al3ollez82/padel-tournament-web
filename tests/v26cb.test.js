'use strict';
// v26cb: an event can hide each round's matches and results from players until the round ends (events.settings.hideRounds).
// Pure rules (groups.js), the importer flag (importer.js) and the screens' wiring. Routes and the database: supabase/tests/api.test.mjs.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };

(async () => {
  const G = await import(path.join(root, 'supabase/functions/api/events/groups.js'));
  const I = await import(path.join(root, 'supabase/functions/api/events/importer.js'));
  const V = await import(path.join(root, 'supabase/functions/api/events/validate.js'));
  assert.ok(/^26c[b-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION), 'version 26cb-1 or later'); ok();

  // ---- a round is finished when every match of it that is not cancelled is confirmed; the final is never hidden
  const m = (round, status, stage) => ({ round_id: round, status, stage: stage || 'GROUP' });
  const list = [m('r1', 'CONFIRMED'), m('r1', 'CANCELLED'), m('r1', 'CONFIRMED'), m('r2', 'CONFIRMED'), m('r2', 'PLAYED'), m('r3', 'SCHEDULED'), m('r4', 'CANCELLED'), m('', 'CONFIRMED'), m('rf', 'SCHEDULED', 'FINAL')];
  const f = G.finishedRounds(list);
  assert.deepStrictEqual([...f].sort(), ['', 'r1'], 'r2 has a result not confirmed yet, r3 is not played, r4 has no match left');
  assert.strictEqual(G.shownToPlayers(list[0], f), true);
  assert.strictEqual(G.shownToPlayers(list[3], f), false);
  assert.strictEqual(G.shownToPlayers(list[8], f), true, 'the final');
  assert.strictEqual(G.hidesRounds({ settings: { hideRounds: true } }), true);
  assert.strictEqual(G.hidesRounds({ settings: {} }), false);
  assert.strictEqual(G.hidesRounds({ settings: { hideRounds: 'true' } }), false, 'only a real true');
  ok();

  // ---- the importer: hideRounds is YES only when the document says so (with a quote); it is not an editable event field
  const doc = '# Night\nSunday 13 December 2026, 7:30 PM, at Court 1.\n## Visibility for players\nA round\'s matches and results become visible to players only when that round is finished.';
  const base = { courts: [], groups: [], players: [], teams: [], squads: [], matches: [], missing: [] };
  const field = (value, quote) => Object.assign({}, base, { fields: [{ field: 'name', value: 'Night', quote: 'Night' }, { field: 'hideRounds', value, quote }] });
  assert.strictEqual(I.analyse(field('YES', 'visible to players only when that round is finished'), doc).draft.event.hideRounds, 'YES');
  assert.strictEqual(I.analyse(field('YES', ''), doc).draft.event.hideRounds, undefined, 'no quote: dropped');
  assert.ok(I.analyse(field('YES', ''), doc).report.dropped.some((d) => /Hide rounds/.test(d.item)));
  assert.strictEqual(I.analyse(field('YES', 'players never see anything'), doc).draft.event.hideRounds, undefined, 'a quote not in the document');
  assert.strictEqual(I.analyse(field('NO', 'Visibility for players'), doc).draft.event.hideRounds, undefined, 'NO leaves it off');
  assert.ok(I.AI_FIELDS.includes('hideRounds') && I.EXTRACT_SCHEMA.properties.fields.items.properties.field.enum.includes('hideRounds'));
  assert.ok(/hideRounds: write YES only when/.test(I.SYSTEM_PROMPT));
  assert.ok(!V.EDIT_FIELDS.includes('hideRounds'), 'not in the preview edit form');
  ok();

  // ---- the server and the screens
  const play = read('supabase/functions/api/events/play.js'), sv = read('supabase/functions/api/events/service.js'), ui = read('js/eventplay.js'), css = read('css/styles.css');
  assert.ok(/R\['events\/rounds\/hide'\]/.test(play) && /'events\/rounds\/hide': 'MANAGER'/.test(sv), 'route, managers only');
  assert.ok(/forPlayer: !\(await manages\(e, who\)\)/.test(play), 'events/view hides for players, never for managers');
  assert.ok(/forPlayer: true/.test(sv) && /G\.hidesRounds\(e\) && !G\.shownToPlayers/.test(sv), 'WhatsApp messages do not tell a hidden match');
  assert.ok(/function hiddenCard\(/.test(ui) && /function visibilityCard\(/.test(ui) && ui.includes("'events/rounds/hide'") && /\.ev-hidden \.ev-blur \{ filter: blur/.test(css));
  ok();
  console.log(n + ' v26cb tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
