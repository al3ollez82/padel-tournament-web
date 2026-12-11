'use strict';
// v26bx: My Events for players: the route is open to every signed-in player (also non-JVT, whom an admin may enrol),
// Home shows the section, and the player's event page and its server route are wired.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let n = 0;
const ok = () => { n++; };

assert.ok(/^26b[x-z]-1$/.test(E.APP_VERSION), 'version 26bx-1 or later'); ok();

// a non-JVT player may open My Events; nothing else changes for them
const s = E.emptyState();
s.players.push({ id: 'p1', username: 'p1', firstName: 'A', lastName: 'B', role: 'player', is_jvt_resident: false, is_approved: true, approval_status: 'APPROVED' });
const a = E.accessFor(s, 'p1');
assert.strictEqual(a.resident, false);
assert.strictEqual(E.routeAllowed(a, 'myevents', ['myevents', 'ev_1']), true);
assert.strictEqual(E.routeAllowed(a, 'players', ['players']), false, 'other pages stay closed');
ok();

const app = read('js/app.js'), player = read('js/player.js'), ui = read('js/events.js'), svc = read('supabase/functions/api/events/service.js'), core = read('supabase/functions/api/core.js');
assert.ok(/'settings', 'myevents'\]\.indexOf\(name\)/.test(app), 'organizers may open My Events too');
assert.ok((player.match(/myEvents/g) || []).length >= 3 && /UI\.myEventsSection/.test(player), 'Home shows the section in both layouts');
assert.ok(/V\.myevents = function/.test(ui) && /UI\.myEventsSection = function/.test(ui) && /'events\/mine\/get'/.test(ui));
assert.ok(svc.includes("'events/mine/get': 'ANY'") && /readState\(\['tournaments', 'courts', 'teams', 'groups', 'matches'\]\)/.test(svc));
assert.ok(/eq\('player_id', who\.userId\)\.eq\('status', 'ENROLLED'\)/.test(svc), 'only the enrolled player');
assert.ok(/makeEvents\(\{[^}]*readState/.test(core));
ok();
console.log(n + ' v26bx tests passed');
