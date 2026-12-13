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

assert.ok(/^26(b[x-z]|c[a-z])-1$/.test(E.APP_VERSION), 'version 26bx-1 or later'); ok();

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
assert.ok(svc.includes("'events/mine/get': 'ANY'") && svc.includes("'events/view': 'ANY'"));
const play = read('supabase/functions/api/events/play.js');
assert.ok(/function canSee/.test(play) && /event_group_members/.test(svc), '26ca: My Events follows group membership');
assert.ok(/makeEvents\(\{[^}]*readState/.test(core));
ok();
console.log(n + ' v26bx tests passed');
