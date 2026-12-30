/**
 * JVT Padel Community: tournaments. Google Sheets backend (Apps Script web app).
 *
 * The Google Sheet this script is attached to IS the database: one tab per table.
 * The website talks to this script over HTTPS. The script runs the SAME tournament rules
 * as the website's demo mode (the engine is bundled below), so every change is checked and
 * made on the server, and the role of the person asking comes from the Players tab.
 *
 * SETUP (once):
 *   1. Open your Google Sheet -> Extensions -> Apps Script, paste this whole file.
 *      (Created the script elsewhere? Put the sheet's ID in SPREADSHEET_ID below.)
 *   2. Change ADMIN_USERNAME / ADMIN_PASSWORD below (the first admin login).
 *   3. Select the function "setup" and press Run (accept the permissions prompt).
 *   4. Deploy -> New deployment -> type "Web app"
 *        Execute as: Me        Who has access: Anyone
 *      Copy the Web app URL (ends in /exec) into the website's Connection screen.
 *   5. After you edit this file later: Deploy -> Manage deployments -> edit -> New version.
 *
 * API (all calls are POST with a text/plain JSON body {action, token, ...}):
 *   ping, login, register, snapshot, act {name,args}, live {tid}, dashboard {tid}, seed, resetPassword,
 *   tournament/close {tid}, tournament/finish {tid}, tournament/withdrawPlayer {tid, playerId}, players/history {tournamentId|leagueId}, players/search, players/profile, user/edit, user/delete, uploadImage {kind, data}, matches/active {tid}, draw/top8 {tid}, draw/assignPartner {tid, seedId, partnerId}, draw/autoPartners {tid, mode}, draw/generateMain {tid}, draw/generatePlate {tid}, tournament/matchCounts {tid}, plate/partners {tid}, plate/mode {tid, mode}, plate/assignPartner {tid, playerId, partnerId}, plate/clear {tid}, plate/generateTeams {tid}, plate/generateBracket {tid}, plate/generate {tid}, ranking/fetch {tid|leagueId}, ranking/type {tid|leagueId, type}, enrollment/type {tid, type}, enrollment/partners {tid}, enrollment/assignPartner {tid, playerId, partnerId}, enrollment/generateTeams {tid}
 *   act names: enroll, withdraw, createTournament, createAmericanoGroups, assignPlayerToGroup,
 *   generateMatches, updateScore, saveMatch, addOrganizer, removeOrganizer, ... (see ACTIONS in the engine)
 */

var ADMIN_USERNAME = 'admin';
var ADMIN_PASSWORD = 'change-me-now';   // CHANGE THIS before sharing the site
// Only needed if the script was created at script.google.com instead of from the sheet's Extensions menu:
// paste the sheet's ID (the long text between /d/ and /edit in its address).
var SPREADSHEET_ID = '';
var TOKEN_DAYS = 7;
var SCHEMA_VERSION = '32';
var IMAGE_FOLDER = 'JVT Padel Community Images';   // Google Drive folder that receives uploaded pictures
var MAX_IMAGE_BYTES = 2000000;

// Column definitions. Types: s=text, n=number, nn=number or empty, b=boolean, l=list (comma separated).
// New columns are always added at the END so an existing sheet keeps working.
var TABLES = {
  Players: [['id', 's'], ['username', 's'], ['firstName', 's'], ['lastName', 's'], ['gender', 's'], ['level', 's'],
    ['phone', 's'], ['address', 's'], ['joinedOn', 's'], ['passwordHash', 's'], ['salt', 's'],
    ['role', 's'], ['preferredSide', 's'], ['photoUrl', 's'], ['ranking', 'nn'], ['email', 's'], ['preferredTheme', 's'],
    ['is_jvt_resident', 'bt'], ['allow_players_create_match', 'b'], ['blocked', 'b'],
    ['is_test_player', 'b'], ['is_approved', 'bt'], ['approval_status', 's'], ['approved_by', 's'], ['approved_at', 's']],      // v26av: bt = an empty cell counts as approved, so every older account stays approved   // v26g: bt = true / false, an empty cell counts as TRUE (so every older account stays a resident)
  Tournaments: [['id', 's'], ['name', 's'], ['level', 's'], ['date', 's'], ['location', 's'], ['fixedPairs', 'b'],
    ['capacity', 'n'], ['isActive', 'b'], ['fees', 'n'], ['stage', 's'],
    ['type', 's'], ['scoringMode', 's'], ['scoringTarget', 'n'], ['drawOption', 's'], ['imageUrl', 's'], ['status', 's'], ['closedAt', 's'], ['whatsappGroupLink', 's'],
    ['category', 's'], ['leagueId', 's'], ['waitingList', 'b'], ['isTestTournament', 'b'], ['drawMethod', 's'], ['partnerPicks', 'l'], ['partnerRequests', 'l'], ['platePartnerMode', 's'], ['platePicks', 'l'], ['rankingType', 's'], ['enrollmentType', 's'], ['theme', 's'], ['knockoutSize', 's'], ['bracketConfirmed', 's'], ['bracketMap', 's'], ['koRecorders', 's'], ['koFormats', 's'], ['qualSeeding', 's'], ['poolConfig', 's'], ['rankOverrides', 's'], ['eventId', 's'], ['isDraft', 'b']],   // v11: category = MEN | LADIES | MIX (Tournament Type); leagueId links a tournament to a league
  // v11/v12: leagues. League A / League B / Ladies Beginners, each with divisions of 8, weekly league days, a confirmation list
  // per day, Americano matches and a ranking stored per week and division. weekday: 0 = Sunday ... 6 = Saturday.
  Leagues: [['id', 's'], ['name', 's'], ['season', 's'], ['status', 's'], ['createdAt', 's'],
    ['code', 's'], ['gender', 's'], ['startDate', 's'], ['weeks', 'n'], ['totalGames', 'n'], ['weekday', 'n'], ['startTime', 's'], ['endTime', 's'], ['courtIds', 'l'], ['movedWeek', 'nn'], ['movementWeek', 'nn'], ['imageUrl', 's'], ['rankingType', 's'], ['closedAt', 's'], ['podium', 's'], ['maxGuestsPerDivision', 'n'], ['maxGuestAppearances', 'n']],
  LeagueDivisions: [['id', 's'], ['leagueId', 's'], ['name', 's'], ['number', 'n'], ['startTime', 's'], ['endTime', 's'], ['size', 'n'], ['courtIds', 'l'], ['promote', 'nn'], ['demote', 'nn'], ['scoringSystem', 's'], ['scoringTarget', 'n']],   // 26dh: own scoring format; v19: promotion / demotion per week
  LeagueMembers: [['id', 's'], ['leagueId', 's'], ['divisionId', 's'], ['playerId', 's'], ['kind', 's'], ['joinedOn', 's'], ['seed', 'n']],   // v19: kind MEMBER | REPLACEMENT (sub list) | WAITING (waiting list; seed = queue place)
  LeagueWeeks: [['id', 's'], ['leagueId', 's'], ['divisionId', 's'], ['weekNo', 'n'], ['date', 's'], ['status', 's'], ['courtIds', 'l'], ['totalGames', 'n'], ['divOrganizerId', 's'], ['regeneratedAt', 's'], ['regeneratedBy', 's'], ['scoringSystem', 's'], ['pointsTop', 'n']],
  LeagueGuests: [['id', 's'], ['leagueId', 's'], ['divisionId', 's'], ['weekId', 's'], ['weekNo', 'n'], ['playerId', 's'], ['homeLeagueId', 's'], ['homeDivisionId', 's'], ['createdBy', 's'], ['createdAt', 's']],   // 26dh
  LeagueAudit: [['id', 's'], ['leagueId', 's'], ['leagueName', 's'], ['at', 's'], ['byId', 's'], ['action', 's'], ['divisionId', 's'], ['playerId', 's'], ['detail', 's']],
  LeagueEntries: [['id', 's'], ['leagueId', 's'], ['divisionId', 's'], ['weekId', 's'], ['playerId', 's'], ['confirmed', 's'], ['replacementId', 's'], ['lastPosition', 'n'], ['outAt', 's'], ['changedBy', 's'], ['changedAt', 's']],
  LeagueMatches: [['id', 's'], ['leagueId', 's'], ['divisionId', 's'], ['weekId', 's'], ['weekNo', 'n'], ['round', 'n'], ['slot', 'n'], ['date', 's'], ['time', 's'], ['courtId', 's'],
    ['homePlayerIds', 'l'], ['awayPlayerIds', 'l'], ['homeScore', 'nn'], ['awayScore', 'nn'], ['status', 's']],
  LeagueRankings: [['id', 's'], ['leagueId', 's'], ['divisionId', 's'], ['weekId', 's'], ['weekNo', 'n'], ['playerId', 's'], ['playedBy', 's'], ['position', 'n'], ['weekPosition', 'n'],
    ['played', 'n'], ['wins', 'n'], ['losses', 'n'], ['ties', 'n'], ['gamesFor', 'n'], ['gamesAgainst', 'n'], ['points', 'n'], ['totalPoints', 'n'], ['totalDiff', 'n'], ['totalGamesFor', 'n'],
    ['kind', 's'], ['forId', 's'], ['out', 'b'], ['dayPosition', 'n'], ['awardPosition', 'n'], ['awardPoints', 'n'], ['totalAward', 'n']],   // v13: MEMBER | SUB | GUEST rows, forced positions, league points
  Teams: [['id', 's'], ['tournamentId', 's'], ['playerIds', 'l'], ['enrolledOn', 's']],
  // v13: tournament waiting list, ordered by seq (enrolment time)
  PlayerMatches: [['id', 's'], ['type', 's'], ['date', 's'], ['time', 's'], ['courtId', 's'], ['teamA', 'l'], ['teamB', 'l'], ['result', 's'], ['resultBlocks', 'l'], ['winner', 's'], ['winnerId', 's'], ['loserId', 's'], ['gamesA', 'n'], ['gamesB', 'n'], ['createdBy', 's'], ['createdAt', 's'], ['sharedLink', 's'], ['isLocked', 'b'], ['lockedAt', 's'], ['lockedBy', 's']],   // v26c: Create Match
  WaitingList: [['id', 's'], ['tournamentId', 's'], ['playerIds', 'l'], ['at', 's'], ['seq', 'n']],
  // A pair is a team of two players. pair_id is the team id.
  Pairs: [['pair_id', 's'], ['player1_id', 's'], ['player2_id', 's'], ['tournament_id', 's'], ['created_at', 's']],
  Groups: [['id', 's'], ['tournamentId', 's'], ['name', 's'], ['teamIds', 'l'], ['playerIds', 'l'], ['capacity', 'n'], ['courtId', 's'], ['startTime', 's'], ['roundMinutes', 'n'], ['organizerId', 's'], ['courtIds', 'l'], ['fromTime', 's'], ['toTime', 's'], ['finishedAt', 's'], ['organizerExpiresAt', 's']],
  Matches: [['id', 's'], ['tournamentId', 's'], ['stage', 's'], ['groupId', 's'], ['slot', 'n'], ['homeTeamId', 's'],
    ['awayTeamId', 's'], ['date', 's'], ['time', 's'], ['courtId', 's'], ['homeScore', 'nn'], ['awayScore', 'nn'],
    ['round', 'n'], ['homePlayerIds', 'l'], ['awayPlayerIds', 'l'], ['status', 's'],
    ['draw', 's'], ['nextMatchId', 's'], ['nextSide', 's'], ['setScores', 's'], ['loserNextMatchId', 's'], ['loserNextSide', 's']],
  // A draw is the Main or the Plate bracket of a tournament; its matches carry draw=MAIN|PLATE and a link to the next match.
  Draws: [['id', 's'], ['tournamentId', 's'], ['kind', 's'], ['size', 'n'], ['entries', 'n'], ['manual', 'b'], ['status', 's'], ['championId', 's'], ['createdAt', 's']],
  // The pairs of an Americano draw (players are individuals in the group stage, so the draw forms new pairs).
  DrawTeams: [['id', 's'], ['drawId', 's'], ['tournamentId', 's'], ['playerIds', 'l'], ['seed', 'n']],
  Media: [['id', 's'], ['tournamentId', 's'], ['uri', 's'], ['caption', 's'], ['stage', 's'], ['date', 's'],
    ['courtId', 's'], ['uploadedAt', 's'], ['path', 's']],
  Alerts: [['id', 's'], ['audience', 's'], ['userId', 's'], ['kind', 's'], ['title', 's'], ['body', 's'], ['at', 's'],
    ['isRead', 'b'], ['tournamentId', 's'], ['matchId', 's']],
  ApprovalLog: [['id', 's'], ['at', 's'], ['action', 's'], ['organizerId', 's'], ['organizerName', 's'], ['playerId', 's'], ['playerName', 's']],      // v26av
  Courts: [['id', 's'], ['name', 's'], ['surface', 's'], ['isActive', 'b']],
  Settings: [['id', 's'], ['value', 's']]
};
// state key -> sheet name (Players is handled separately: it also holds password hashes)
var DATA_TABLES = { leagues: 'Leagues', leagueDivisions: 'LeagueDivisions', leagueMembers: 'LeagueMembers', leagueWeeks: 'LeagueWeeks', leagueGuests: 'LeagueGuests', leagueAudit: 'LeagueAudit', leagueEntries: 'LeagueEntries', leagueMatches: 'LeagueMatches', leagueRankings: 'LeagueRankings', tournaments: 'Tournaments', teams: 'Teams', waitingList: 'WaitingList', playerMatches: 'PlayerMatches', pairs: 'Pairs', groups: 'Groups', matches: 'Matches', draws: 'Draws', drawTeams: 'DrawTeams', media: 'Media', alerts: 'Alerts', approvalLog: 'ApprovalLog', courts: 'Courts', settings: 'Settings' };

/*__ENGINE__*/

var E = PadelEngine;

// --------------------------------------------------------------- entry points
function doGet(e) {
  try {
    ensureSetup_();
    var p = (e && e.parameter) || {};
    if (p.path === 'players/search') return json_(search_({ token: p.token, q: p.q, tid: p.tid }));   // GET /exec?path=players/search&q=abc&tid=...&token=...
    if (p.path === 'matches/active') return json_(dashboard_({ token: p.token, tid: p.tid }));          // GET /exec?path=matches/active&tid=...&token=...
    if (p.path === 'players/profile') return json_(profile_({ token: p.token, id: p.id }));          // GET /exec?path=players/profile&id=u_123&token=...
    return json_({ ok: true, service: 'jvt-padel-community', seeded: readTable_('Tournaments').length > 0 });
  } catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
}

var READ_ONLY = { 'tournaments/active': 1, 'tournaments/history': 1, 'leagues/active': 1, 'leagues/history': 1, 'history/detail': 1, 'partners/search-all': 1, 'partners/assignable': 1, 'theme/uae-national-day': 1, 'pmatches/dashboard': 1, ping: 1, login: 1, snapshot: 1, live: 1, dashboard: 1, 'matches/active': 1, 'draw/top8': 1, 'plate/partners': 1, 'ranking/fetch': 1, 'enrollment/partners': 1, 'partners/available': 1, 'partners/waiting-list': 1, 'partners/search': 1, 'requests/by-tournament': 1, 'requests/tabs': 1, 'themes/list': 1, 'tournament/matchCounts': 1, searchPlayers: 1, 'players/search': 1, playerProfile: 1, 'players/profile': 1, 'pmatches/list': 1, 'pmatches/get': 1, 'pmatches/stats': 1, 'pmatches/players': 1, 'pmatches/history': 1, 'pmatches/invite': 1 };

function doPost(e) {
  var lock = LockService.getScriptLock();
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  var writes = !READ_ONLY[req.action];
  if (writes) {
    try { lock.waitLock(25000); } catch (err) { return json_({ ok: false, error: 'The server is busy. Please try again.' }); }
  }
  try {
    ensureSetup_();
    var byTid = /^requests\/by-tournament\/(.+)$/.exec(String(req.action || ''));      // /api/requests/by-tournament/:id
    if (byTid) { req.tid = decodeURIComponent(byTid[1]); req.action = 'requests/by-tournament'; }
    switch (req.action) {
      case 'ping': return json_({ ok: true, seeded: readTable_('Tournaments').length > 0, brand: E.BRAND });
      case 'login': return json_(login_(req));
      case 'register': return json_(register_(req));
      case 'snapshot': return json_(snapshot_(req));
      case 'act': return json_(act_(req));
      case 'live': return json_(live_(req));
      case 'matches/active':
      case 'dashboard': return json_(dashboard_(req));
      case 'ranking/fetch': return json_(readTop_(req, 'ranking'));
      case 'ranking/type': return json_(act_({ token: req.token, name: 'setRankingType', args: { tid: req.tid || (req.args && req.args.tid), leagueId: req.leagueId || (req.args && req.args.leagueId), type: req.type || req.rankingType || (req.args && (req.args.type || req.args.rankingType)) } }));
      case 'enrollment/type': return json_(act_({ token: req.token, name: 'setEnrollmentType', args: { tid: req.tid || (req.args && req.args.tid), type: req.type || req.enrollmentType || (req.args && (req.args.type || req.args.enrollmentType)) } }));
      case 'enrollment/partners': return json_(readTop_(req, 'partners'));
      case 'enrollment/assignPartner': return json_(act_({ token: req.token, name: 'assignPartner', args: { tid: req.tid || (req.args && req.args.tid), playerId: req.playerId || (req.args && req.args.playerId), partnerId: req.partnerId || (req.args && req.args.partnerId) || '' } }));
      case 'enrollment/generateTeams': return json_(act_({ token: req.token, name: 'generateTeams', args: { tid: req.tid || (req.args && req.args.tid) } }));
      case 'plate/partners': return json_(readTop_(req, 'plate'));
      case 'plate/mode': return json_(act_({ token: req.token, name: 'setPlateMode', args: { tid: req.tid || (req.args && req.args.tid), mode: req.mode || (req.args && req.args.mode) } }));
      case 'plate/assignPartner': return json_(act_({ token: req.token, name: 'setPlatePartner', args: { tid: req.tid || (req.args && req.args.tid), playerId: req.playerId || (req.args && req.args.playerId), partnerId: req.partnerId || (req.args && req.args.partnerId) || '' } }));
      case 'plate/clear': return json_(act_({ token: req.token, name: 'clearPlatePartners', args: { tid: req.tid || (req.args && req.args.tid) } }));
      case 'plate/generateTeams': return json_(act_({ token: req.token, name: 'prepareDraftTeams', args: { tid: req.tid || (req.args && req.args.tid), kind: 'PLATE' } }));
      case 'plate/generateBracket': return json_(act_({ token: req.token, name: 'generateDraw', args: { tid: req.tid || (req.args && req.args.tid), kind: 'PLATE' } }));
      case 'plate/generate': return json_(act_({ token: req.token, name: 'generatePlateDraw', args: { tid: req.tid || (req.args && req.args.tid) } }));
      case 'draw/top8': return json_(readTop_(req, 'top8'));
      case 'tournament/matchCounts': return json_(readTop_(req, 'counts'));
      case 'draw/assignPartner': return json_(act_({ token: req.token, name: 'setPartnerPick', args: { tid: req.tid || (req.args && req.args.tid), seedId: req.seedId || (req.args && req.args.seedId), partnerId: req.partnerId || (req.args && req.args.partnerId) || '' } }));   // organizer only
      case 'draw/autoPartners': return json_(act_({ token: req.token, name: 'autoPartnerPicks', args: { tid: req.tid || (req.args && req.args.tid), mode: req.mode || (req.args && req.args.mode) || 'fill' } }));
      case 'draw/generateMain': return json_(act_({ token: req.token, name: 'generateDraw', args: { tid: req.tid || (req.args && req.args.tid), kind: 'MAIN' } }));
      case 'draw/generatePlate': return json_(act_({ token: req.token, name: 'generateDraw', args: { tid: req.tid || (req.args && req.args.tid), kind: 'PLATE' } }));
      case 'tournament/close': return json_(act_({ token: req.token, name: 'closeTournament', args: { tid: req.tid || req.id || (req.args && (req.args.tid || req.args.id)) } }));   // organizer only; also runs automatically after the last final
      case 'tournament/finish': return json_(act_({ token: req.token, name: 'finishTournament', args: { tid: req.tid || req.id || (req.args && (req.args.tid || req.args.id)) } }));   // "Mark as Closed / Finished", organizer only
      case 'tournament/withdrawPlayer': return json_(act_({ token: req.token, name: 'withdrawPlayer', args: { tid: req.tid || (req.args && req.args.tid), playerId: req.playerId || (req.args && req.args.playerId) } }));   // organizer only
      // ---- League module: every route runs the matching engine action; organizer-only ones are refused by the engine's role check
      case 'league/create': return json_(act_({ token: req.token, name: 'createLeague', args: req.fields || req.args || {} }));
      case 'league/setup': return json_(act_({ token: req.token, name: 'setupLeagues', args: req.fields || req.args || {} }));
      case 'league/update': return json_(act_({ token: req.token, name: 'updateLeague', args: req.fields || req.args || {} }));
      case 'league/delete': return json_(act_({ token: req.token, name: 'deleteLeague', args: { leagueId: req.leagueId || (req.args && req.args.leagueId), confirmName: req.confirmName || (req.args && req.args.confirmName) } }));
      case 'league/division/add': return json_(act_({ token: req.token, name: 'addLeagueDivision', args: req.fields || req.args || {} }));   // 26dh
      case 'league/division/remove': return json_(act_({ token: req.token, name: 'removeLeagueDivision', args: req.fields || req.args || {} }));
      case 'league/guest/add': return json_(act_({ token: req.token, name: 'addLeagueGuest', args: req.args || req.fields || {} }));
      case 'league/guest/remove': return json_(act_({ token: req.token, name: 'removeLeagueGuest', args: req.args || req.fields || {} }));
      case 'league/division/update': return json_(act_({ token: req.token, name: 'updateLeagueDivision', args: req.fields || req.args || {} }));
      case 'league/member/add': return json_(act_({ token: req.token, name: 'addLeagueMember', args: req.args || req.fields || {} }));
      case 'league/member/remove': return json_(act_({ token: req.token, name: 'removeLeagueMember', args: req.args || req.fields || {} }));
      case 'league/member/move': return json_(act_({ token: req.token, name: 'moveLeagueMember', args: req.args || req.fields || {} }));
      case 'league/replacement/add': return json_(act_({ token: req.token, name: 'addLeagueReplacement', args: req.args || req.fields || {} }));
      case 'league/replacement/remove': return json_(act_({ token: req.token, name: 'removeLeagueReplacement', args: req.args || req.fields || {} }));
      case 'league/week/open': return json_(act_({ token: req.token, name: 'openLeagueWeek', args: req.args || req.fields || {} }));
      case 'league/attendance': return json_(act_({ token: req.token, name: 'setLeagueAttendance', args: req.args || req.fields || {} }));   // a player answers Yes/No for themselves; replacements: organizer only
      case 'league/generate': return json_(act_({ token: req.token, name: 'generateLeagueMatches', args: req.args || req.fields || {} }));
      case 'league/regenerate': return json_(act_({ token: req.token, name: 'regenerateLeagueMatches', args: req.args || req.fields || {} }));   // organizer only, before the division starts
      case 'league/week/courts': return json_(act_({ token: req.token, name: 'setLeagueWeekCourts', args: req.args || req.fields || {} }));
      case 'league/court': return json_(act_({ token: req.token, name: 'assignLeagueCourt', args: req.args || req.fields || {} }));
      case 'league/score': return json_(act_({ token: req.token, name: 'saveLeagueMatch', args: req.args || req.fields || {} }));
      case 'league/dashboard': return json_(leagueDash_(req));
      case 'history':
      case 'players/history': return json_(history_(req));
      case 'uploadImage': return json_(upload_(req));
      case 'tournaments/active': return json_(eventsApi_(req, 'tournament', 'active'));
      case 'tournaments/history': return json_(eventsApi_(req, 'tournament', 'history'));
      case 'leagues/active': return json_(eventsApi_(req, 'league', 'active'));
      case 'leagues/history': return json_(eventsApi_(req, 'league', 'history'));
      case 'history/detail': return json_(historyDetail_(req));
      case 'tournaments/byStatus': return json_(tournamentsByStatus_(req));
      case 'pmatches/list': return json_(pmatchesList_(req));
      case 'pmatches/get': return json_(pmatchesGet_(req));
      case 'pmatches/stats': return json_(pmatchesStats_(req));
      case 'pmatches/dashboard': return json_(pmatchesDashboard_(req));
      case 'pmatches/players': return json_(pmatchesPlayers_(req));
      case 'pmatches/history': return json_(pmatchesHistory_(req));
      case 'pmatches/invite': return json_(pmatchesInvite_(req));
      case 'games': return json_(games_(req));
      case 'games/matches': return json_(gameMatches_(req));
      case 'searchPlayers':
      case 'players/search': return json_(search_(req));
      case 'playerProfile':
      case 'players/profile': return json_(profile_(req));
      case 'user/edit': return json_(act_({ token: req.token, name: 'editUser', args: req.fields || req.args || {} }));      // organizer only
      case 'user/delete': return json_(act_({ token: req.token, name: 'deleteUser', args: { userId: req.userId || (req.args && req.args.userId) } }));   // organizer only
      case 'exportPlayersExcel':
      case 'players/export': return json_(exportPlayersExcel_(req));   // organizer only; returns the .xlsx as base64
      case 'seed': return json_(seed_(req));
      case 'resetPassword': return json_(resetPassword_(req));
      case 'forgotPassword': return json_(forgotPassword_(req));                     // v26x: public; mails a new password to the address on file
      case 'sendPasswordEmail':
      case 'password/sendEmail': return json_(sendPasswordEmail_(req));           // v26x: send_password_email(player_id): the player themself or an organizer
      case 'changePassword': return json_(changePassword_(req));
      case 'email/update': return json_(act_({ token: req.token, name: 'setMyEmail', args: { email: req.email } }));
      case 'partner/select': return json_(act_({ token: req.token, name: 'selectPartner', args: { tid: req.tid, partnerId: req.partnerId || '' } }));
      case 'partners/available': case 'partners/waiting-list': return json_(readTop_(req, 'available'));
      case 'partners/search': return json_(readTop_(req, 'search'));
      case 'partners/search-all': return json_(readTop_(req, 'searchAll'));
      case 'partners/assignable': return json_(readTop_(req, 'assignable'));
      case 'theme/uae-national-day': return json_({ ok: true, theme: E.themeConfig('uae-national-day') });
      case 'partners/select': return json_(act_({ token: req.token, name: 'selectPartner', args: { tid: req.tid, partnerId: req.receiverId || req.partnerId || '' } }));
      case 'partners/confirm': return json_(act_({ token: req.token, name: 'respondPartnerRequest', args: { tid: req.tid, fromId: req.senderId || req.fromId, decision: 'APPROVE' } }));
      case 'requests/by-tournament': return json_(readTop_(req, 'requests'));
      case 'requests/tabs': return json_(requestTabs_(req));
      case 'themes/list': return json_(themeList_(req));
      case 'partners/request': return json_(act_({ token: req.token, name: 'selectPartner', args: { tid: req.tid, partnerId: req.receiverId || req.partnerId || '' } }));
      case 'partners/approve': return json_(act_({ token: req.token, name: 'respondPartnerRequest', args: { tid: req.tid, fromId: req.senderId || req.fromId, decision: 'APPROVE' } }));
      case 'partners/reject': return json_(act_({ token: req.token, name: 'respondPartnerRequest', args: { tid: req.tid, fromId: req.senderId || req.fromId, decision: 'REJECT' } }));
      case 'partners/withdraw': return json_(act_({ token: req.token, name: 'withdrawPartnerRequest', args: { tid: req.tid, toId: req.receiverId || req.toId } }));
      case 'partners/assign': return json_(act_({ token: req.token, name: 'addPair', args: { tid: req.tid, a: req.playerA || req.a, b: req.playerB || req.b } }));
      case 'partners/reset': return json_(act_({ token: req.token, name: 'resetPartner', args: { tid: req.tid, playerId: req.playerId } }));
      case 'partner/respond': return json_(act_({ token: req.token, name: 'respondPartnerRequest', args: { tid: req.tid, fromId: req.fromId, decision: req.decision } }));
      default: return json_({ ok: false, error: 'Unknown action.' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    if (writes) lock.releaseLock();
  }
}

// ------------------------------------------------------------------- state
function readState_(only) {
  var s = E.emptyState();
  s.players = readTable_('Players');
  Object.keys(DATA_TABLES).forEach(function (key) {
    if (!only || only.indexOf(key) >= 0) s[key] = readTable_(DATA_TABLES[key]);
  });
  // alerts live for 24 hours: expired rows are removed from the sheet
  if ((!only || only.indexOf('alerts') >= 0) && s.alerts) {
    var live = E.liveAlerts(s.alerts);
    if (live.length !== s.alerts.length) {
      s.alerts = live;
      var lk = LockService.getScriptLock();
      if (lk.tryLock(3000)) { try { writeTable_('Alerts', live); } finally { lk.releaseLock(); } }
    }
  }
  return E.normalise(s);
}

/** Who is asking? The role always comes from the Players tab, so a promotion takes effect at once. */
function whoIs_(token, state) {
  var t = verifyToken_(token);
  if (!t) return null;
  var players = state ? state.players : readTable_('Players');
  for (var i = 0; i < players.length; i++) {
    if (players[i].id === t.userId && E.accessMessage(players[i])) return null;      // v26af / v26av: blocked, or not approved
    if (players[i].id === t.userId) return { userId: t.userId, role: players[i].role || 'player', player: players[i] };
  }
  return null;
}

/** What a given person may see. Players get no one else's phone or address and no organizer alerts. */
function publicState_(state, who) {
  var isOrg = E.isOrganizerRole(who.role);
  if (!isOrg) state = E.stripHiddenPlayers(E.stripHiddenTests(state, who.userId, who.role), who.userId, who.role);      // v26av: no test / pending players   // test tournaments reach only the people an organizer entered
  var out = JSON.parse(JSON.stringify(state));
  out.players = out.players.map(function (p) {
    delete p.passwordHash; delete p.salt;
    if (!isOrg && p.id !== who.userId) { p.phone = ''; p.email = ''; p.address = ''; p.joinedOn = ''; }
    return p;
  });
  if (!isOrg) {
    out.alerts = out.alerts.filter(function (a) { return a.audience === 'PLAYER' && (!a.userId || a.userId === who.userId); });
    // league data: only what the league visibility rules allow (members: their league; a replacement: their own league day)
    var lv = E.leagueStateFor(state, who.userId, who.role);
    Object.keys(lv).forEach(function (k) { out[k] = lv[k]; });
  }
  out.leagueDirectory = E.leagueDirectory(state);   // every league with its picture, for the Leagues tab (no member data)
  return out;
}

// ------------------------------------------------------------------- actions
function login_(req) {
  var username = String(req.username || '').trim().toLowerCase();
  var password = String(req.password || '');
  if (!username || !password) return { ok: false, error: 'Enter your username and password.' };
  var p = readTable_('Players').filter(function (x) { return String(x.username).toLowerCase() === username; })[0];
  if (!p) return { ok: false, error: 'No account with that username.' };
  if (hash_(p.salt, password) !== p.passwordHash) return { ok: false, error: 'Incorrect password.' };
  var gate = E.accessMessage(p);      // v26af / v26av: blocked, or waiting for approval
  if (gate) return { ok: false, error: gate };
  return { ok: true, userId: p.id, role: p.role || 'player', name: (p.firstName + ' ' + p.lastName).trim(), token: makeToken_(p.id) };
}

function register_(req) {
  var f = req.fields || {};
  var players = readTable_('Players');
  var err = E.validateRegistration({ players: players }, f);
  if (err) return { ok: false, error: err };
  var user = String(f.username || '').trim().toLowerCase();
  var salt = Utilities.getUuid();
  var gender = f.gender;
  var level = E.levelKey(f.level);
  var photoUrl = f.photoUrl ? saveImage_(f.photoUrl, 'player') : '';   // optional; validated above, stored as a Drive link
  players.push({
    id: 'u_' + Utilities.getUuid().slice(0, 8), username: user, firstName: String(f.firstName).trim(),
    lastName: String(f.lastName).trim(), gender: gender, level: level, phone: String(f.phone).trim(),
    address: String(f.address).trim(), joinedOn: today_(), passwordHash: hash_(salt, String(f.password)), salt: salt,
    role: 'player',                       // nobody can register as an organizer or admin
    preferredSide: f.preferredSide, photoUrl: photoUrl, ranking: null,
    is_jvt_resident: E.NEW_PLAYER_RESIDENT, allow_players_create_match: false,   // v26i: a new account starts as a JVT resident; only an organizer can change it
    is_test_player: false, is_approved: false, approval_status: 'PENDING', approved_by: '', approved_at: ''      // v26av: inactive until an organizer approves
  });
  writeTable_('Players', players);
  var alerts = readTable_('Alerts'); alerts.push(E.registrationAlertRow(players[players.length - 1])); writeTable_('Alerts', alerts);
  return { ok: true, username: user };
}

function snapshot_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return { ok: true, state: publicState_(state, who), role: who.role, serverTime: new Date().toISOString() };
}

/** Runs one named engine action for the signed-in person and stores whatever changed. */
function act_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var before = {};
  Object.keys(DATA_TABLES).forEach(function (k) { before[k] = JSON.stringify(state[k]); });
  var playersBefore = JSON.stringify(state.players);

  var name = String(req.name || ''), args = req.args || {};
  var def = E.ACTIONS[name];
  if (def && E.allowed(def.roles, who.role)) {
    // Pictures arrive as small JPG/PNG data URLs; only the Drive link is stored in the sheet.
    if (name === 'createTournament' || name === 'updateTournament') { if (isDataUrl_(args.imageUrl)) args.imageUrl = saveImage_(args.imageUrl, 'tournament'); }
    if (name === 'createLeague' || name === 'updateLeague' || name === 'setLeagueImage') { if (isDataUrl_(args.imageUrl)) args.imageUrl = saveImage_(args.imageUrl, 'league'); }
    if (name === 'setProfilePhoto') { if (isDataUrl_(args.photoUrl)) args.photoUrl = saveImage_(args.photoUrl, 'player'); }
  }
  var res = E.runAction(state, { userId: who.userId, role: who.role }, name, args);
  if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'Nothing happened.' };
  if (name === 'deleteTournament' && res.files) deleteTournamentFiles_(res.files);   // the picture in Drive goes too

  Object.keys(DATA_TABLES).forEach(function (k) {
    if (JSON.stringify(state[k]) !== before[k]) writeTable_(DATA_TABLES[k], state[k]);
  });
  // Promotions, profile edits and deletions change the Players tab; rows keep their password hash and salt,
  // and a deleted user's row disappears.
  if (JSON.stringify(state.players) !== playersBefore) writeTable_('Players', state.players);

  var result = {};
  Object.keys(res).forEach(function (k) {
    var v = res[k];
    if (k === 'ok') return;
    if (v && typeof v === 'object' && v.id && (k === 'player')) result.playerId = v.id;
    else if (v && typeof v === 'object' && v.id) result[k + 'Id'] = v.id;
    else result[k] = v;
  });
  return { ok: true, result: result, state: publicState_(state, who) };
}

/** Live board for one tournament: cheap enough to poll every few seconds. */
function live_(req) {
  var state = readState_(['tournaments', 'teams', 'groups', 'matches', 'courts', 'draws', 'drawTeams']);
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var t = E.tournamentById(state, req.tid);
  if (!t || !E.tournamentVisible(state, t, who.userId, who.role)) return { ok: false, error: 'Tournament not found.' };
  return {
    ok: true, tournament: t, groups: E.groupsOf(state, t.id), matches: E.matchesOf(state, t.id),
    draws: E.drawsOf(state, t.id), drawTeams: state.drawTeams.filter(function (d) { return d.tournamentId === t.id; }),
    board: E.liveMatches(state, t.id), groupTabs: E.liveGroupTabs(state, t.id),
    selected: E.liveByGroup(state, t.id, String(req.groupId || E.defaultLiveGroup(state, t.id, who.userId)), req.status), serverTime: new Date().toISOString()
  };
}

/** The caller's own league dashboard (league, division, ranking per league day, stats, best partner, history). */
function leagueDash_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return { ok: true, league: E.leagueDashboard(state, who.userId, { leagueId: req.leagueId || '', divisionId: req.divisionId || '', weekNo: req.weekNo || 0 }), serverTime: new Date().toISOString() };
}

function dashboard_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return { ok: true, dashboard: E.playerDashboard(state, who.userId, req.tid || ''), serverTime: new Date().toISOString() };
}

/** v26t: 'draw/top8' (Top 8 ranking + partner picks) and 'tournament/matchCounts' (matches per player in every group). */
function readTop_(req, what) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var tid = req.tid || req.id || (req.args && (req.args.tid || req.args.id));
  var leagueId = req.leagueId || (req.args && req.args.leagueId);
  if (what === 'ranking' && leagueId) {
    var lg = E.leagueById(state, leagueId);
    if (!lg) return { ok: false, error: 'League not found.' };
    return { ok: true, leagueId: leagueId, rankingType: E.rankingTypeOf(lg), label: E.RANKING_LABEL[E.rankingTypeOf(lg)], grid: E.leagueRankingGrid(state, { leagueId: leagueId, scope: req.scope || 'OVERALL', divisionId: req.divisionId || '' }) };
  }
  if (!E.tournamentById(state, tid)) return { ok: false, error: 'Tournament not found.' };
  if (what === 'ranking') return E.rankingTable(state, tid);
  if (what === 'partners') return E.partnerAssignmentView(state, tid);
  if (what === 'available') return E.availablePartners(state, tid, who.userId);
  if (what === 'assignable') return E.assignablePartners(state, tid, req.playerId || '', req.q || req.query || req.name || '', who.role, req.source || '');
  if (what === 'searchAll') return E.searchAllPartners(state, tid, who.userId, req.q || req.query || req.name || '');
  if (what === 'search') return E.searchPartners(state, tid, who.userId, req.q || req.query || req.name || '');
  if (what === 'requests') return E.requestsByTournament(state, tid, who.userId);
  return what === 'top8' ? E.topSeeds(state, tid) : what === 'plate' ? E.plateView(state, tid) : E.americanoMatchCounts(state, tid);
}

/** v26z: the tabs of the Requests page (one per tournament) and the theme catalogue. */
function requestTabs_(req) {
  var state = readState_(), who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return { ok: true, tabs: E.requestTabs(state, who.userId) };
}
function themeList_(req) {
  var state = readState_(), who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return { ok: true, themes: E.themeList(state), defaultTheme: E.defaultTheme(state) };
}

/** Active / Closed tabs: { status: 'active' | 'closed' }. */
/** v26ab: dashboard lists (active + coming only) and History (closed only), for tournaments and leagues. */
function eventsApi_(req, kind, mode) {
  var state = readState_(), who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var viewer = { userId: who.userId, role: who.role };
  if (mode === 'active') {
    var r = kind === 'league' ? E.activeLeagues(state) : E.activeTournaments(state, viewer);
    return { ok: true, kind: kind, active: r.active, coming: r.coming, count: r.active.length + r.coming.length };
  }
  var h = E.closedHistory(state, viewer, { kind: kind, q: req.q, name: req.name, date: req.date, from: req.from, to: req.to, category: req.category, champion: req.champion });
  return { ok: true, kind: kind, items: h.items, count: h.count };
}
function historyDetail_(req) {
  var state = readState_(), who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return E.historyDetail(state, { userId: who.userId, role: who.role }, req.kind === 'league' ? 'league' : 'tournament', req.id);
}
function tournamentsByStatus_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var status = req.status === 'closed' ? 'closed' : 'active';
  return { ok: true, status: status, tournaments: E.tournamentsByStatus(state, status, { userId: who.userId, role: who.role }).map(function (t) { return { id: t.id, name: t.name, type: t.type, category: E.categoryOf(t), level: t.level, date: t.date, location: t.location, imageUrl: t.imageUrl || '', status: E.tournamentStatus(t) }; }) };
}
/** Create Match module: list / search, one match, a player's statistics + history (public to every signed-in player). */
function pmatchesList_(req) {
  var state = readState_(); var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return { ok: true, matches: E.playerMatchesList(state, { userId: who.userId, role: who.role }, { q: req.q, playerId: req.playerId, status: req.status, type: req.type, from: req.from, to: req.to, result: req.result }), players: E.matchPlayerSearch(state, req.q) };
}
function pmatchesGet_(req) {
  var state = readState_(); var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var m = E.pmById(state, String(req.id || ''));
  if (!m) return { ok: false, error: 'Match not found.' };
  return { ok: true, match: E.matchView(state, m, { userId: who.userId, role: who.role }), enrollments: E.matchEnrollments(state, m.id) };
}
/** Player pop-up search by name or phone (the phone is matched but never returned). */
function pmatchesPlayers_(req) {
  var state = readState_(); var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return E.searchMatchPlayers(state, who.userId, req.q, String(req.matchId || ''), String(req.scope || ''));
}
/** MatchHistory for the History tabs: { type: 'TEAM' | 'INDIVIDUAL' }. */
function pmatchesHistory_(req) {
  var state = readState_(); var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var type = (req.type === 'INDIVIDUAL' || req.type === 'individual') ? 'INDIVIDUAL' : (req.type === 'TEAM' || req.type === 'team') ? 'TEAM' : '';
  return { ok: true, history: E.matchHistoryRows(state, { type: type }), matches: E.playerMatchesList(state, { userId: who.userId, role: who.role }, { type: type }) };
}
/** Public (no sign-in): the basics of a shared match, shown on the Create Account page of an invited person. */
function pmatchesInvite_(req) {
  var state = readState_(['playerMatches', 'courts']);
  return E.matchInvite(state, String(req.id || ''));
}
/** Dashboard: only the active game, else the last completed one. */
function pmatchesDashboard_(req) {
  var state = readState_(); var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var d = E.dashboardMatch(state, who.userId, { userId: who.userId, role: who.role }); d.ok = true; return d;
}
function pmatchesStats_(req) {
  var state = readState_(); var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var pid = String(req.playerId || who.userId);
  return { ok: true, stats: E.playerMatchStats(state, pid), history: E.playerMatchHistory(state, pid, { userId: who.userId, role: who.role }) };
}
/** My Games: the groups the caller plays in (tournaments and leagues), and the matches of one group { kind, id }. */
function games_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var r = E.myGames(state, who.userId); r.ok = true; return r;
}
function gameMatches_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return E.myGameMatches(state, who.userId, { kind: req.kind === 'LEAGUE' ? 'LEAGUE' : 'TOURNAMENT', id: String(req.id || '') });
}

/** The signed-in player's permanent archive; filter with tournamentId or leagueId. */
function history_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return { ok: true, history: E.playerHistory(state, who.userId, { tournamentId: req.tournamentId || req.tid || '', leagueId: req.leagueId || '' }), serverTime: new Date().toISOString() };
}

// ------------------------------------------------------------------- pictures
function isDataUrl_(u) { return typeof u === 'string' && u.indexOf('data:image/') === 0; }

/** Saves a JPG/PNG data URL into the Drive folder and returns a link the website can show. */
function saveImage_(dataUrl, prefix) {
  var m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Use a JPG or PNG picture.');
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('That picture is too large. Use one under 2 MB.');
  var png = m[1] === 'png';
  var blob = Utilities.newBlob(bytes, png ? 'image/png' : 'image/jpeg', prefix + '-' + Utilities.getUuid() + (png ? '.png' : '.jpg'));
  var it = DriveApp.getFoldersByName(IMAGE_FOLDER);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(IMAGE_FOLDER);
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1000';
}

/** Moves the Drive picture of a deleted tournament to the bin (the sheet rows are already gone). Gallery pictures are links, not Drive files. */
function deleteTournamentFiles_(files) {
  var urls = [files.imageUrl].concat(files.mediaUris || []);
  urls.forEach(function (u) {
    var m = /drive\.google\.com\/thumbnail\?id=([\w-]+)/.exec(String(u || ''));
    if (!m) return;
    try { DriveApp.getFileById(m[1]).setTrashed(true); } catch (e) { /* already gone or not ours */ }
  });
}

/** Upload API: { action:'uploadImage', token, kind:'tournament'|'profile', data:'data:image/jpeg;base64,...' } -> { ok, url }. */
function upload_(req) {
  var who = whoIs_(req.token);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var kind = req.kind === 'tournament' ? 'tournament' : req.kind === 'league' ? 'league' : 'profile';
  if (kind !== 'profile' && !E.isOrganizerRole(who.role)) return { ok: false, error: 'Only an organizer can upload a ' + kind + ' picture.' };
  var err = E.validateImageUrl(req.data, kind === 'league' ? 'tournament' : kind);
  if (err) return { ok: false, error: err };
  return { ok: true, url: saveImage_(req.data, kind === 'tournament' ? 'tournament' : kind === 'league' ? 'league' : 'player') };
}

/**
 * Partner search (/players/search?q=). Partial match on first name, last name or phone, from 3 characters.
 * Only players who can still join a pair in tournament `tid` are returned, and phone numbers come back masked.
 */
function search_(req) {
  var state = readState_(['tournaments', 'teams']);
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return E.searchPlayers(state, who.userId, req.q, req.tid || '', req.source || '');
}

/** Profile popup data (/players/profile?id=). Full phone and WhatsApp link for any signed-in user; address only for organizers. */
function profile_(req) {
  var state = readState_();
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  return E.playerProfile(state, { userId: who.userId, role: who.role }, String(req.id || req.playerId || ''));
}

/** POST exportPlayersExcel: builds the Excel file of the registered players (organizers only). */
function exportPlayersExcel_(req) {
  var state = readState_(['tournaments', 'teams']);
  var who = whoIs_(req.token, state);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  if (!E.isOrganizerRole(who.role)) return { ok: false, error: 'Only organizers can export players.' };
  var res = E.exportPlayers(state, { userId: who.userId, role: who.role }, { tournamentId: String(req.tournamentId || req.tid || '') });
  if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'The export failed.' };
  return { ok: true, filename: res.filename, mime: res.mime, base64: res.base64, count: res.count };
}

/** Organizer/admin: copies the demo data into the sheet. Existing admins stay; demo players are added. */
function seed_(req) {
  var who = whoIs_(req.token);
  if (!who || !E.isOrganizerRole(who.role)) return { ok: false, error: 'Only an organizer can load the demo data.' };
  var s = req.state || {};
  var keep = readTable_('Players').filter(function (p) { return p.role === 'admin' || p.id === who.userId; });
  var taken = {};
  keep.forEach(function (p) { taken[String(p.username).toLowerCase()] = true; });
  (s.players || []).forEach(function (p) {
    if (taken[String(p.username).toLowerCase()] || keep.some(function (k) { return k.id === p.id; })) return;
    var salt = Utilities.getUuid();
    p.salt = salt;
    p.passwordHash = hash_(salt, String(p.password || 'padel'));
    delete p.password;
    if (p.role === 'admin') p.role = 'organizer';
    keep.push(p);
  });
  writeTable_('Players', keep);
  Object.keys(DATA_TABLES).forEach(function (k) { writeTable_(DATA_TABLES[k], s[k] || []); });
  return { ok: true };
}

function resetPassword_(req) {
  var who = whoIs_(req.token);
  if (!who || !E.isOrganizerRole(who.role)) return { ok: false, error: 'Only an organizer can reset passwords.' };
  var pw = String(req.newPassword || '');
  if (pw.length < 6) return { ok: false, error: 'Use a password of at least 6 characters.' };
  var players = readTable_('Players');
  var p = players.filter(function (x) { return x.id === req.playerId; })[0];
  if (!p) return { ok: false, error: 'Player not found.' };
  if (p.role === 'admin' && who.role !== 'admin') return { ok: false, error: 'Only an admin can reset an admin password.' };
  p.salt = Utilities.getUuid();
  p.passwordHash = hash_(p.salt, pw);
  writeTable_('Players', players);
  return { ok: true };
}

// ------------------------------------------------------------------ v26x: password e-mail
/** A stored password is only a hash and cannot be read back, so the mail carries a NEW temporary password. */
function randomPassword_() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), out = '';
  for (var i = 0; i < 10; i++) out += chars.charAt(parseInt(hex.substr(i * 2, 2), 16) % chars.length);
  return out;
}
function mailPassword_(players, p) {
  var email = String(p.email || '').trim();
  if (E.validateEmail(email)) return { ok: false, error: 'This player has no valid email address yet.' };
  var cache = CacheService.getScriptCache();
  if (cache.get('pwmail_' + p.id)) return { ok: false, error: 'A password email was sent a moment ago. Wait one minute and try again.' };
  var oldSalt = p.salt, oldHash = p.passwordHash, temp = randomPassword_();
  p.salt = Utilities.getUuid(); p.passwordHash = hash_(p.salt, temp);
  writeTable_('Players', players);
  try {
    var m = E.passwordEmail(p, temp);
    MailApp.sendEmail({ to: email, subject: m.subject, body: m.text, htmlBody: m.html, name: E.BRAND });
  } catch (err) {
    p.salt = oldSalt; p.passwordHash = oldHash; writeTable_('Players', players);          // the mail failed: keep the old password
    return { ok: false, error: 'The email could not be sent. Please try again later or ask an organizer.' };
  }
  cache.put('pwmail_' + p.id, '1', 60);
  return { ok: true, sentTo: E.maskEmail(email) };
}
function forgotPassword_(req) {
  var username = String(req.username || '').trim().toLowerCase();
  var generic = { ok: true, message: 'If that username has an email address on file, a new password was just sent to it. No email? Ask an organizer to reset it.' };
  if (!username) return { ok: false, error: 'Enter your username.' };
  var players = readTable_('Players');
  var p = players.filter(function (x) { return String(x.username).toLowerCase() === username; })[0];
  if (!p) return generic;
  mailPassword_(players, p);
  return generic;
}
function sendPasswordEmail_(req) {
  var who = whoIs_(req.token);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var id = String(req.playerId || req.player_id || who.userId);
  if (id !== who.userId && !E.isOrganizerRole(who.role)) return { ok: false, error: 'Only an organizer can send another player a password.' };
  var players = readTable_('Players');
  var p = players.filter(function (x) { return x.id === id; })[0];
  if (!p) return { ok: false, error: 'Player not found.' };
  if (p.role === 'admin' && who.role !== 'admin') return { ok: false, error: 'Only an admin can reset an admin password.' };
  return mailPassword_(players, p);
}
function changePassword_(req) {
  var who = whoIs_(req.token);
  if (!who) return { ok: false, error: 'Please sign in again.', auth: true };
  var err = E.validNewPassword(req.newPassword); if (err) return { ok: false, error: err };
  var players = readTable_('Players');
  var p = players.filter(function (x) { return x.id === who.userId; })[0];
  if (!p || hash_(p.salt, String(req.oldPassword || '')) !== p.passwordHash) return { ok: false, error: 'Your current password is not correct.' };
  p.salt = Utilities.getUuid(); p.passwordHash = hash_(p.salt, String(req.newPassword));
  writeTable_('Players', players);
  return { ok: true };
}

// ------------------------------------------------------------------ security
function secret_() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('TOKEN_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('TOKEN_SECRET', s); }
  return s;
}
function hex_(bytes) {
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}
function hash_(salt, password) {
  return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + '|' + String(password), Utilities.Charset.UTF_8));
}
function sign_(msg) {
  return hex_(Utilities.computeHmacSha256Signature(msg, secret_()));
}
/** The token proves who you are. It carries no role: the role is read from the sheet on every call. */
function makeToken_(userId) {
  var payload = Utilities.base64EncodeWebSafe(JSON.stringify({ u: userId, e: Date.now() + TOKEN_DAYS * 86400000 }));
  return payload + '.' + sign_(payload);
}
function verifyToken_(token) {
  if (!token || String(token).indexOf('.') < 0) return null;
  var parts = String(token).split('.');
  if (parts.length !== 2 || sign_(parts[0]) !== parts[1]) return null;
  var data;
  try {
    data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
  } catch (err) { return null; }
  if (!data || !data.u || data.e < Date.now()) return null;
  return { userId: data.u };
}

// ---------------------------------------------------------------- sheet I/O
function ss_() {
  var ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('This script is not attached to a Google Sheet. Open your sheet, choose Extensions > Apps Script and paste the code there, or put the sheet ID in SPREADSHEET_ID at the top.');
  return ss;
}

function ensureSetup_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('SCHEMA_VERSION') === SCHEMA_VERSION) return;
  setup();
}

/** Run once from the editor. Safe to run again: it adds new columns and refreshes the admin password. */
function setup() {
  var ss = ss_();
  Object.keys(TABLES).forEach(function (name) {
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    var cols = TABLES[name].map(function (c) { return c[0]; });
    sheet.getRange(1, 1, 1, cols.length).setNumberFormat('@').setValues([cols]).setFontWeight('bold');
    sheet.getRange(2, 1, Math.max(sheet.getMaxRows() - 1, 1), cols.length).setNumberFormat('@'); // keep dates/times as text
    sheet.setFrozenRows(1);
  });
  var first = ss.getSheets()[0];
  if (first && first.getName().match(/^(Sheet1|Sheet 1|Sayfa1)$/) && ss.getSheets().length > 1) ss.deleteSheet(first);
  secret_();

  var players = readTable_('Players');
  var admin = players.filter(function (p) { return String(p.username).toLowerCase() === ADMIN_USERNAME.toLowerCase(); })[0];
  var salt = Utilities.getUuid();
  if (!admin) {
    admin = { id: 'u_admin', username: ADMIN_USERNAME.toLowerCase(), firstName: 'Admin', lastName: 'JVT', gender: 'OTHER', level: 'C_PLUS',
      phone: '', address: '', joinedOn: today_(), preferredSide: '' };
    players.push(admin);
  }
  admin.role = 'admin'; admin.salt = salt; admin.passwordHash = hash_(salt, ADMIN_PASSWORD);
  // v10: old skill levels (Intermediate / Advanced) become the new ones (C- / C, C Strong / C+)
  players.forEach(function (p) { p.level = E.levelKey(p.level) || p.level; });
  writeTable_('Players', players);
  var tours = readTable_('Tournaments');
  // v11: every tournament gets a Tournament Type (old ones become Mix Double) and a league link
  if (tours.length) { tours.forEach(function (t) { t.level = E.levelKey(t.level) || t.level; if (E.CATEGORIES.indexOf(t.category) < 0) t.category = 'MIX'; if (t.leagueId == null) t.leagueId = ''; if (t.waitingList === '' || t.waitingList == null) t.waitingList = false; }); writeTable_('Tournaments', tours); }

  if (!readTable_('Courts').length) {
    writeTable_('Courts', [1, 2, 3, 4].map(function (n) { return { id: 'c' + n, name: 'Court ' + n, surface: '', isActive: true }; }));
  }
  PropertiesService.getScriptProperties().setProperty('SCHEMA_VERSION', SCHEMA_VERSION);
}

function readTable_(name) {
  var sheet = ss_().getSheetByName(name);
  if (!sheet) return [];
  var cols = TABLES[name];
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(2, 1, last - 1, cols.length).getValues();
  var rows = [];
  values.forEach(function (v) {
    if (v[0] === '' || v[0] === null) return; // blank line
    var row = {};
    cols.forEach(function (c, i) { row[c[0]] = fromCell_(v[i], c[1]); });
    rows.push(row);
  });
  return rows;
}

function writeTable_(name, rows) {
  var sheet = ss_().getSheetByName(name);
  var cols = TABLES[name];
  var last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, cols.length).clearContent();
  if (!rows.length) return;
  var out = rows.map(function (r) { return cols.map(function (c) { return toCell_(r[c[0]], c[1]); }); });
  var range = sheet.getRange(2, 1, out.length, cols.length);
  range.setNumberFormat('@');
  range.setValues(out);
}

function fromCell_(v, type) {
  if (type === 'n') { var n = Number(v); return isNaN(n) ? 0 : n; }
  if (type === 'nn') { if (v === '' || v === null || v === undefined) return null; var m = Number(v); return isNaN(m) ? null : m; }
  if (type === 'b') return v === true || String(v).toUpperCase() === 'TRUE';
  if (type === 'bt') return !(v === false || String(v).toUpperCase() === 'FALSE');          // empty = TRUE
  if (type === 'l') return v === '' || v === null ? [] : String(v).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  if (v instanceof Date) return Utilities.formatDate(v, 'UTC', "yyyy-MM-dd'T'HH:mm:ss"); // safety net only
  return v === null || v === undefined ? '' : String(v);
}

function toCell_(v, type) {
  if (type === 'l') return Array.isArray(v) ? v.join(',') : String(v || '');
  if (type === 'b') return v ? 'TRUE' : 'FALSE';
  if (type === 'bt') return v === false || String(v).toUpperCase() === 'FALSE' ? 'FALSE' : 'TRUE';
  if (type === 'nn') return v === null || v === undefined || v === '' ? '' : String(v);
  if (type === 'n') return v === null || v === undefined || v === '' ? '0' : String(v);
  // Every cell is formatted as plain text, so values such as "+971 50 ..." or "=x" are stored literally, never as formulas.
  return v === null || v === undefined ? '' : String(v);
}

function today_() { return Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd'); }
function json_(obj) {
  // password hashes and salts can never leave the script, whatever object ends up here
  var text = JSON.stringify(obj, function (k, v) { return (k === 'passwordHash' || k === 'salt') ? undefined : v; });
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}
