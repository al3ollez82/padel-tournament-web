// supabase-core.js - every database operation of the app, written against a supabase-js client that is PASSED IN.
// (supabase.js creates the real client; the tests pass a fake one. No browser or network is needed to test this file.)
//
// Conventions
//  * Every function returns plain data (arrays/objects) and THROWS an Error with a readable message on failure.
//  * Column names are camelCase and quoted in SQL; supabase-js takes them as plain strings: .eq('tournamentId', id).
//  * select('*') is refused on players (private columns are hidden by GRANTs), so players are always selected by name.

export const PLAYER_COLS = 'id,username,firstName,lastName,gender,level,joinedOn,role,preferredSide,photoUrl,ranking,is_jvt_resident,allow_players_create_match';

// Columns a browser user may write (must match the GRANTs in supabase/04_rls.sql).
export const WRITABLE = {
  players: ['firstName', 'lastName', 'gender', 'level', 'phone', 'email', 'address', 'preferredSide', 'photoUrl'],
  tournaments: ['name', 'level', 'date', 'location', 'fixedPairs', 'capacity', 'isActive', 'fees', 'stage', 'type',
    'scoringMode', 'scoringTarget', 'drawOption', 'imageUrl', 'status', 'closedAt', 'whatsappGroupLink', 'category', 'leagueId', 'waitingList'],
  matches: ['stage', 'groupId', 'slot', 'homeTeamId', 'awayTeamId', 'date', 'time', 'courtId', 'round', 'homePlayerIds',
    'awayPlayerIds', 'draw', 'nextMatchId', 'nextSide'],
};
const pick = (obj, keys) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => keys.includes(k)));
const newId = (prefix) => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function makeService(sb, { functionsUrl = '' } = {}) {
  // unwrap({data, error}) -> data, or throw
  const unwrap = ({ data, error }) => {
    if (error) { const e = new Error(error.message || String(error)); e.code = error.code; e.details = error.details; throw e; }
    return data;
  };
  const one = (r) => { const d = unwrap(r); return Array.isArray(d) ? d[0] || null : d; };

  // ---------------------------------------------------------------- auth
  // All server calls go to the Edge Function "api" (see supabase/functions/api).
  async function callApi(body) {
    const { data, error } = await sb.functions.invoke('api', { body });
    if (error) throw new Error(error.message);
    if (!data || data.ok === false) throw new Error((data && data.error) || 'Request failed.');
    return data;
  }
  const accessToken = async () => { const s = await getSession(); return s ? s.access_token : ''; };
  async function startSession(res) {
    unwrap(await sb.auth.setSession({ access_token: res.token, refresh_token: res.refreshToken }));
    return { id: res.userId, role: res.role, name: res.name };
  }
  /** Sign in with the same username + password as before. Old Google-Sheet passwords are migrated automatically. */
  const signIn = async (username, password) => startSession(await callApi({ action: 'login', username, password }));
  /** createPlayer(data): self-registration. Creates the login AND the players row, then signs the user in. */
  async function createPlayer(data) {
    await callApi({ action: 'register', fields: { confirmPassword: data.password, ...data } });
    return signIn(data.username, data.password);
  }
  const signOut = async () => { unwrap({ error: (await sb.auth.signOut()).error }); };
  const getSession = async () => unwrap(await sb.auth.getSession()).session;
  /** The signed-in player's FULL profile (phone and address included). null when signed out. */
  async function getMyProfile() {
    const s = await getSession();
    if (!s) return null;
    return one(await sb.rpc('get_my_profile'));
  }
  const adminResetPassword = async (playerId, newPassword) => { await callApi({ action: 'resetPassword', token: await accessToken(), playerId, newPassword }); };

  // ---------------------------------------------------------------- players
  const getPlayers = async () => unwrap(await sb.from('players').select(PLAYER_COLS).order('firstName'));
  const getPlayer = async (id) => one(await sb.from('players').select(PLAYER_COLS).eq('id', id).maybeSingle());
  /** Organizers only: includes phone + address. */
  const getPlayersWithContact = async () => unwrap(await sb.rpc('players_with_contact'));
  /** Partner search: 3+ characters, matches name or phone; phones come back masked. */
  const searchPlayers = async (q, tournamentId = null) => unwrap(await sb.rpc('search_players', { q, tid: tournamentId }));
  /** updatePlayer(id, patch): only the profile columns are sent; role/password can never be written from here. */
  async function updatePlayer(id, patch) {
    const row = pick(patch, WRITABLE.players);
    if (!Object.keys(row).length) throw new Error('Nothing to update.');
    const d = unwrap(await sb.from('players').update(row).eq('id', id).select(PLAYER_COLS));
    if (!d.length) throw new Error('You can only edit your own profile.');
    return d[0];
  }
  const setPlayerRole = async (playerId, role) => { unwrap(await sb.rpc('set_player_role', { p_player_id: playerId, p_role: role })); };
  /** Admin only. Removes the row; teams that contain the player are cleaned up by the app (see MIGRATION.md, Phase 2). */
  const deletePlayer = async (id) => { unwrap(await sb.from('players').delete().eq('id', id)); };

  // ---------------------------------------------------------------- tournaments
  async function getTournaments({ activeOnly = false } = {}) {
    let q = sb.from('tournaments').select('*').order('date', { ascending: true });
    if (activeOnly) q = q.eq('status', 'active');
    return unwrap(await q);
  }
  const getTournament = async (id) => one(await sb.from('tournaments').select('*').eq('id', id).maybeSingle());
  async function createTournament(data) {
    const row = { id: data.id || newId('t'), ...pick(data, WRITABLE.tournaments) };
    return one(await sb.from('tournaments').insert(row).select('*'));
  }
  async function updateTournament(id, patch) {
    const d = unwrap(await sb.from('tournaments').update(pick(patch, WRITABLE.tournaments)).eq('id', id).select('*'));
    if (!d.length) throw new Error('Tournament not found, or it is closed (read-only).');
    return d[0];
  }
  /** Teams, groups, matches, media and draws of the tournament are removed by ON DELETE CASCADE. */
  const deleteTournament = async (id) => { unwrap(await sb.from('tournaments').delete().eq('id', id)); };

  // ---------------------------------------------------------------- teams
  const getTeams = async (tournamentId) => unwrap(await sb.from('teams').select('*').eq('tournamentId', tournamentId).order('enrolledOn'));
  /** createTeam: a player enters themselves (and optionally a partner). The database enforces capacity, stage and duplicates. */
  async function createTeam({ tournamentId, playerIds }) {
    return one(await sb.from('teams').insert({ id: newId('tm'), tournamentId, playerIds }).select('*'));
  }
  /** A second player joins a team that is waiting for a partner. */
  async function joinTeam(teamId, playerId) {
    const t = one(await sb.from('teams').select('*').eq('id', teamId).maybeSingle());
    if (!t) throw new Error('Team not found.');
    const playerIds = t.playerIds.includes(playerId) ? t.playerIds : [...t.playerIds, playerId];
    const d = unwrap(await sb.from('teams').update({ playerIds }).eq('id', teamId).select('*'));
    if (!d.length) throw new Error('You cannot join this team.');
    return d[0];
  }
  const deleteTeam = async (id) => { unwrap(await sb.from('teams').delete().eq('id', id)); };
  /** All teams that contain a player (uses the GIN index on playerIds). */
  const getTeamsOfPlayer = async (playerId) => unwrap(await sb.from('teams').select('*').contains('playerIds', [playerId]));

  // ---------------------------------------------------------------- groups
  const getGroups = async (tournamentId) => unwrap(await sb.from('groups').select('*').eq('tournamentId', tournamentId).order('name'));

  // ---------------------------------------------------------------- matches
  const getMatches = async (groupId) => unwrap(await sb.from('matches').select('*').eq('groupId', groupId).order('round').order('slot'));
  const getTournamentMatches = async (tournamentId) =>
    unwrap(await sb.from('matches').select('*').eq('tournamentId', tournamentId).order('stage').order('round').order('slot'));
  const getMatch = async (id) => one(await sb.from('matches').select('*').eq('id', id).maybeSingle());
  /**
   * updateMatchScore(id, home, away, finish = true): organizers only.
   * finish=false saves a LIVE score; finish=true saves the final result. The database validates the score, advances the
   * winner in the bracket, stores the draw champion and closes the tournament after the last final.
   */
  async function updateMatchScore(id, homeScore, awayScore, finish = true) {
    return one(await sb.rpc('save_match_result', { p_match_id: id, p_home: Number(homeScore), p_away: Number(awayScore), p_finish: !!finish }));
  }
  /** Court, date, time and sides (no score, no status: those only change through updateMatchScore). */
  async function updateMatchDetails(id, patch) {
    const d = unwrap(await sb.from('matches').update(pick(patch, WRITABLE.matches)).eq('id', id).select('*'));
    if (!d.length) throw new Error('Match not found, or the tournament is closed.');
    return d[0];
  }
  const deleteMatch = async (id) => { unwrap(await sb.from('matches').delete().eq('id', id)); };

  // ---------------------------------------------------------------- courts, media, alerts
  const getCourts = async () => unwrap(await sb.from('courts').select('*').order('name'));
  const getMedia = async (tournamentId) => unwrap(await sb.from('media').select('*').eq('tournamentId', tournamentId).order('uploadedAt', { ascending: false }));
  /** RLS returns the player's own alerts + broadcasts (organizers also get the ADMIN ones). */
  const getAlerts = async () => unwrap(await sb.from('alerts').select('*').order('at', { ascending: false }));
  const markAlertRead = async (id) => { unwrap(await sb.from('alerts').update({ isRead: true }).eq('id', id)); };

  // ---------------------------------------------------------------- pictures (Storage bucket "images")
  /** uploadImage('players/p3.jpg', file) -> public URL. Save that URL in players.photoUrl / tournaments.imageUrl. */
  async function uploadImage(path, file) {
    unwrap(await sb.storage.from('images').upload(path, file, { upsert: true, contentType: file && file.type ? file.type : 'image/jpeg' }));
    return sb.storage.from('images').getPublicUrl(path).data.publicUrl + '?v=' + Date.now();
  }

  // ---------------------------------------------------------------- live updates
  /** Calls onChange(payload) whenever a match of the tournament changes. Returns a function that unsubscribes. */
  function subscribeToMatches(tournamentId, onChange) {
    const ch = sb.channel('matches-' + tournamentId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches', filter: `tournamentId=eq.${tournamentId}` }, onChange)
      .subscribe();
    return () => sb.removeChannel(ch);
  }

  return {
    signIn, createPlayer, signOut, getSession, getMyProfile, adminResetPassword,
    getPlayers, getPlayer, getPlayersWithContact, searchPlayers, updatePlayer, setPlayerRole, deletePlayer,
    getTournaments, getTournament, createTournament, updateTournament, deleteTournament,
    getTeams, createTeam, joinTeam, deleteTeam, getTeamsOfPlayer,
    getGroups, getMatches, getTournamentMatches, getMatch, updateMatchScore, updateMatchDetails, deleteMatch,
    getCourts, getMedia, getAlerts, markAlertRead, uploadImage, subscribeToMatches,
  };
}
