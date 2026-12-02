// services/supabase.js - the file the rest of the app imports.
//
//   <script type="module">
//     import { getPlayers, getTournament, getTeams, getMatches, createPlayer, updateMatchScore } from './services/supabase.js';
//   </script>
//
// Needs js/config.js to define:  window.PADEL_CONFIG = { supabaseUrl: 'https://xxxx.supabase.co', supabaseAnonKey: 'eyJ...' }
// The anon key is meant to be public. Never put the service_role key in a browser file.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { makeService } from './supabase-core.js';

const cfg = (typeof window !== 'undefined' && window.PADEL_CONFIG) || {};
if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
  console.warn('Supabase is not configured: set supabaseUrl and supabaseAnonKey in js/config.js');
}

export const supabase = createClient(cfg.supabaseUrl || 'http://localhost', cfg.supabaseAnonKey || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'padel.supabase.auth' },
  realtime: { params: { eventsPerSecond: 5 } },
});

const api = makeService(supabase);

export const {
  signIn, createPlayer, signOut, getSession, getMyProfile, adminResetPassword,
  getPlayers, getPlayer, getPlayersWithContact, searchPlayers, updatePlayer, setPlayerRole, deletePlayer,
  getTournaments, getTournament, createTournament, updateTournament, deleteTournament,
  getTeams, createTeam, joinTeam, deleteTeam, getTeamsOfPlayer,
  getGroups, getMatches, getTournamentMatches, getMatch, updateMatchScore, updateMatchDetails, deleteMatch,
  getCourts, getMedia, getAlerts, markAlertRead, uploadImage, subscribeToMatches,
} = api;
export default api;
