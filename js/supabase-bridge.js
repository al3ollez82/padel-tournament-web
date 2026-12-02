// js/supabase-bridge.js - makes the Supabase functions available to the existing (non-module) scripts as window.PadelDB.
// Add to index.html AFTER js/config.js:
//     <script type="module" src="js/supabase-bridge.js"></script>
// Then, in any of your scripts (store.js, player.js, coach.js ...):
//     const players = await window.PadelDB.getPlayers();
// Module scripts run after the page has parsed, so use the event below if you need PadelDB at start-up.
import api from '../services/supabase.js';

window.PadelDB = api;
window.dispatchEvent(new Event('padeldb-ready'));
