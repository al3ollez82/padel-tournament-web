'use strict';
// v26cu: the AI answer schema must stay small. 26ct added a separate "knockouts" list to EXTRACT_SCHEMA and the API refused it
// ("The compiled grammar is too large"). Knockout matches now come back in "matches" and analyse() moves them to the knockouts.
const assert = require('assert');
const path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
let n = 0;

(async () => {
  const I = await import(path.join(root, 'supabase/functions/api/events/importer.js'));
  assert.ok(/^26(c[u-z]|d[a-z])-1$/.test(E.APP_VERSION), 'version 26cu-1 or later'); n++;
  const keys = Object.keys(I.EXTRACT_SCHEMA.properties);
  assert.deepStrictEqual(keys, ['fields', 'courts', 'groups', 'players', 'teams', 'squads', 'matches', 'missing'], 'no new top-level list in the AI schema'); n++;
  const size = JSON.stringify(I.EXTRACT_SCHEMA).length;
  assert.ok(size <= 3000, 'the AI schema stays as small as before 26ct (' + size + ' characters)'); n++;
  assert.ok(/6b\. Knockout matches[^\n]*also go in matches/.test(I.SYSTEM_PROMPT), 'the prompt puts knockout matches in matches'); n++;
  // a knockout reply in matches becomes a knockout, not a group match
  const raw = { fields: [{ field: 'name', value: 'Cup', quote: 'Cup' }], courts: [], groups: [], players: [], teams: [], missing: [],
    squads: [{ name: 'Reds', captain: '', players: ['A One', 'B Two'], quote: 'Reds' }, { name: 'Blues', captain: '', players: ['C Three', 'D Four'], quote: 'Blues' }],
    matches: [{ number: '1', round: 'R1', group: 'Flight One', side1: ['A One', 'B Two'], side2: ['C Three', 'D Four'], court: '', date: '', start: '', end: '', format: '', notes: '', quote: 'Match 1' },
      { number: '2', round: 'Final', group: 'Cup', side1: ['Flight One Reds 1'], side2: ['Flight One Blues 1'], court: '', date: '', start: '', end: '', format: '', notes: '', quote: 'Match 2' }] };
  const text = '# Cup\nReds: A One, B Two\nBlues: C Three, D Four\nMatch 1 | R1 | Flight One | A One & B Two vs C Three & D Four\nMatch 2 | Final | Cup | Flight One Reds 1 vs Flight One Blues 1';
  const { draft } = I.analyse(raw, text);
  assert.deepStrictEqual([draft.matches.length, draft.knockouts.length, draft.knockouts[0].bracket], [1, 1, 'Cup']); n++;
  // 26cv: the AI leaves the flight out of the flight matches ("a flight is not a group"): the flights come from the knockout
  // positions ("Men's C Grinch 1") and each flight match takes the flight its line names, so the positions are never players
  const sq = { Santa: ['S1', 'S2', 'S3', 'S4'], Grinch: ['G1', 'G2', 'G3', 'G4'] };
  for (const how of ['', 'Team Santa vs Team Grinch']) {
    const fm = (no, s1, s2) => ({ number: String(no), round: 'Round 1', group: how, side1: s1, side2: s2, court: '', date: '', start: '', end: '', format: '', notes: '', quote: 'Match ' + no + ' | Round 1 | Men\'s C | Court 1' });
    const ko = (no, a, b) => ({ number: String(no), round: 'QF', group: 'Men\'s Plate', side1: [a], side2: [b], court: '', date: '', start: '', end: '', format: '', notes: '', quote: 'Match ' + no });
    const r2 = { fields: [], courts: [], groups: [], players: [], teams: [], missing: [],
      squads: [{ name: 'Team Santa', captain: '', players: sq.Santa, quote: '' }, { name: 'Team Grinch', captain: '', players: sq.Grinch, quote: '' }],
      matches: [fm(1, ['S1', 'S2'], ['G1', 'G2']), fm(2, ['S3', 'S4'], ['G3', 'G4']), ko(3, 'Men\'s C Grinch 1', 'Men\'s C Santa 2'), ko(4, 'Winner Match 3', 'Men\'s C Santa 1')] };
    const t2 = "Team Santa: S1, S2, S3, S4\nTeam Grinch: G1, G2, G3, G4\nMatch 1 | Round 1 | Men's C | Court 1 | S1 & S2 vs G1 & G2\nMatch 2 | Round 1 | Men's C | Court 1 | S3 & S4 vs G3 & G4\nMatch 3 | QF | Men's Plate | Men's C Grinch 1 vs Men's C Santa 2\nMatch 4 | QF | Men's Plate | Winner Match 3 vs Men's C Santa 1";
    const d2 = I.analyse(r2, t2).draft;
    assert.deepStrictEqual([d2.matches.length, d2.knockouts.length, d2.matches[0].group, d2.knockouts[0].bracket], [2, 2, "Men's C", "Men's Plate"], 'flight read from the match line (' + (how || 'empty group') + ')'); n++;
  }
  assert.ok(/group is the group, pool or flight the match line names/.test(I.SYSTEM_PROMPT)); n++;
  console.log(n + ' v26cu tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
