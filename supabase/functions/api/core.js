// core.js - the whole server side of the app, independent of Deno/Node so it can be tested.
// It does what apps-script/Code.template.gs did, with Postgres instead of sheet tabs:
//   login / register / refresh / resetPassword, snapshot, act (runs js/engine.js), live, dashboard, players/search,
//   players/profile, players/history, uploadImage, seed, tournament/close, tournament/finish, tournament/withdrawPlayer, user/edit, user/delete,
//   league/* (create, setup, update, delete, division/update, division/add, division/remove, guest/add, guest/remove, preview, member/*, replacement/*, week/open, week/courts, attendance, generate, court, score, dashboard).
// The engine runs HERE (trusted), with the service-role database client, and the role of the caller always comes
// from the players table. Row-level security protects direct access; this code is the only thing that bypasses it.

import { detectEvents, dueReminders, queueEvents } from './notifications/events.js';
import { makeEvents } from './events/service.js';
import { makeMarket } from './market/service.js';
import { makePrivacy } from './privacy/service.js';
import { accepted as privacyAccepted, visibilityOf } from './privacy/rules.js';

const PAGE = 1000;
const AGE_MSG = 'You must be 14 or older to create an account.';      // 26da: minimum age 14 (club rule)
const PRIVACY_ACK_MSG = 'Please confirm that you have read the Privacy Policy and accept the Terms and Conditions.';
// Columns written back per table (everything the engine knows about). Password data is never part of this.
const COLS = {
  players: ['id', 'username', 'firstName', 'lastName', 'gender', 'level', 'phone', 'address', 'joinedOn', 'role', 'preferredSide', 'photoUrl', 'ranking', 'email', 'preferredTheme', 'is_jvt_resident', 'allow_players_create_match', 'blocked', 'is_test_player', 'is_approved', 'approval_status', 'approved_by', 'approved_at'],
  tournaments: ['id', 'name', 'level', 'date', 'location', 'fixedPairs', 'capacity', 'isActive', 'fees', 'stage', 'type', 'scoringMode', 'scoringTarget', 'drawOption', 'imageUrl', 'status', 'closedAt', 'whatsappGroupLink', 'category', 'leagueId', 'waitingList', 'isTestTournament', 'drawMethod', 'partnerPicks', 'partnerRequests', 'theme', 'platePartnerMode', 'platePicks', 'rankingType', 'enrollmentType', 'knockoutSize', 'bracketConfirmed', 'bracketMap', 'koRecorders', 'koFormats', 'qualSeeding', 'poolConfig', 'rankOverrides', 'eventId', 'isDraft'],
  leagues: ['id', 'code', 'name', 'gender', 'startDate', 'weeks', 'totalGames', 'weekday', 'startTime', 'endTime', 'courtIds', 'status', 'season', 'createdAt', 'movedWeek', 'movementWeek', 'imageUrl', 'rankingType', 'closedAt', 'podium', 'maxGuestsPerDivision', 'maxGuestAppearances'],
  leagueDivisions: ['id', 'leagueId', 'name', 'number', 'startTime', 'endTime', 'size', 'courtIds', 'promote', 'demote', 'scoringSystem', 'scoringTarget'],
  leagueMembers: ['id', 'leagueId', 'divisionId', 'playerId', 'kind', 'joinedOn', 'seed'],
  leagueWeeks: ['id', 'leagueId', 'divisionId', 'weekNo', 'date', 'status', 'courtIds', 'totalGames', 'divOrganizerId', 'regeneratedAt', 'regeneratedBy', 'scoringSystem', 'pointsTop'],
  leagueGuests: ['id', 'leagueId', 'divisionId', 'weekId', 'weekNo', 'playerId', 'homeLeagueId', 'homeDivisionId', 'createdBy', 'createdAt'],      // 26dh
  leagueAudit: ['id', 'leagueId', 'leagueName', 'at', 'byId', 'action', 'divisionId', 'playerId', 'detail'],      // 26dh, append-only
  leagueEntries: ['id', 'leagueId', 'divisionId', 'weekId', 'playerId', 'confirmed', 'replacementId', 'lastPosition', 'outAt', 'changedBy', 'changedAt'],
  leagueMatches: ['id', 'leagueId', 'divisionId', 'weekId', 'weekNo', 'round', 'slot', 'date', 'time', 'courtId', 'homePlayerIds', 'awayPlayerIds', 'homeScore', 'awayScore', 'status'],
  leagueRankings: ['id', 'leagueId', 'divisionId', 'weekId', 'weekNo', 'playerId', 'playedBy', 'position', 'weekPosition', 'played', 'wins', 'losses', 'ties', 'gamesFor', 'gamesAgainst', 'points', 'totalPoints', 'totalDiff', 'totalGamesFor', 'kind', 'forId', 'out', 'dayPosition', 'awardPosition', 'awardPoints', 'totalAward'],
  teams: ['id', 'tournamentId', 'playerIds', 'enrolledOn'],
  waitingList: ['id', 'tournamentId', 'playerIds', 'at', 'seq'],
  groups: ['id', 'tournamentId', 'name', 'teamIds', 'playerIds', 'capacity', 'courtId', 'startTime', 'roundMinutes', 'organizerId', 'courtIds', 'fromTime', 'toTime', 'finishedAt', 'organizerExpiresAt'],
  draws: ['id', 'tournamentId', 'kind', 'size', 'entries', 'manual', 'status', 'championId', 'createdAt'],
  drawTeams: ['id', 'drawId', 'tournamentId', 'playerIds', 'seed'],
  matches: ['id', 'tournamentId', 'stage', 'groupId', 'slot', 'homeTeamId', 'awayTeamId', 'date', 'time', 'courtId', 'homeScore', 'awayScore', 'round', 'homePlayerIds', 'awayPlayerIds', 'status', 'draw', 'nextMatchId', 'nextSide', 'setScores', 'loserNextMatchId', 'loserNextSide'],
  media: ['id', 'tournamentId', 'uri', 'caption', 'stage', 'date', 'courtId', 'uploadedAt', 'path'],
  alerts: ['id', 'audience', 'userId', 'kind', 'title', 'body', 'at', 'isRead', 'tournamentId', 'matchId'],
  approvalLog: ['id', 'at', 'action', 'organizerId', 'organizerName', 'playerId', 'playerName'],      // v26av: who approved / rejected whom, and when
  courts: ['id', 'name', 'surface', 'isActive'],
  settings: ['id', 'value'],
  playerMatches: ['id', 'type', 'date', 'time', 'courtId', 'teamA', 'teamB', 'result', 'resultBlocks', 'winner', 'winnerId', 'loserId', 'gamesA', 'gamesB', 'createdBy', 'createdAt', 'sharedLink', 'isLocked', 'lockedAt', 'lockedBy'],
};
// state key -> table. Parents come first: upserts run in this order, deletes in reverse.
const ORDER = ['leagues', 'leagueDivisions', 'leagueMembers', 'leagueWeeks', 'leagueGuests', 'leagueEntries', 'leagueMatches', 'leagueRankings', 'leagueAudit', 'tournaments', 'courts', 'settings', 'playerMatches', 'teams', 'waitingList', 'groups', 'draws', 'drawTeams', 'matches', 'media', 'alerts', 'approvalLog'];
const TABLE_OF = { drawTeams: 'drawTeams' };

export function makeApi({ db, auth, storage, mailer, ai, eventsAi = null, aiMinGapMs = 8000, engine: E, emailDomain = 'players.jvtpadel.app', maxImageBytes = 2000000, maxGalleryBytes = 4000000, notify = null, defer = null, cronSecret = '', notifyTz = '+04:00', now = () => new Date() }) {
  const ok = (o) => Object.assign({ ok: true }, o || {});
  const fail = (error, extra) => Object.assign({ ok: false, error }, extra || {});
  const emailFor = (u) => `${String(u).toLowerCase()}@${emailDomain}`;
  const likeEscape = (v) => String(v).replace(/[\\%_]/g, (c) => '\\' + c);
  const today = () => new Date().toISOString().slice(0, 10);
  const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };

  /**
   * Creates the Supabase Auth login for a username. The e-mail is internal (username@domain), players never type one.
   * A login can be left behind without a player row (an interrupted sign-up, a players table that was emptied or
   * re-imported while testing). Such an orphan is replaced; a login that belongs to a player is never touched.
   */
  async function createLogin(email, password) {
    try { return await auth.createUser(email, password); }
    catch (e) {
      if (!/already.*registered|already.*exists|duplicate/i.test(String(e && e.message))) throw e;
      const id = await auth.findUserIdByEmail(email);
      if (!id) throw new Error('That username is already taken.');
      const owner = must(await db.from('players').select('id').eq('authId', id).maybeSingle());
      if (owner) throw new Error('That username is already taken.');
      await auth.deleteUser(id);
      return await auth.createUser(email, password);
    }
  }

  // ------------------------------------------------------------ reading
  async function readAll(table, cols, orderBy = 'id') {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const rows = must(await db.from(table).select(cols || '*').order(orderBy).range(from, from + PAGE - 1));
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
    return out;
  }
  /** 26dh: only the newest lines of the append-only league history. persist() writes what an action added, so the older lines are never touched. */
  const readAudit = async () => must(await db.from('leagueAudit').select('*').order('at', { ascending: false }).limit(200));
  async function readState(only) {
    const s = E.emptyState();
    // v26j: every table is read at the same time (they used to be read one after another: about 25 round trips in a row)
    const keys = ORDER.filter((key) => !only || only.includes(key));
    const wantPairs = !only || only.includes('pairs');
    const [players, pairs, ...tables] = await Promise.all([
      readAll('players', COLS.players.join(',')),
      wantPairs ? readAll('pairs', '*', 'pair_id') : Promise.resolve(null),
      ...keys.map((key) => key === 'leagueAudit' ? readAudit() : readAll(TABLE_OF[key] || key)),
    ]);
    s.players = players;
    keys.forEach((key, i) => { s[key] = tables[i]; });
    if (wantPairs) s.pairs = pairs;
    // self-healing: the same player twice on one league day (or twice in one list) is removed from the database, keeping the line with an answer
    if (!only || only.includes('leagueEntries')) {
      const dup = E.duplicateLeagueRows(s);
      for (const key of ['leagueEntries', 'leagueMembers']) {
        for (let i = 0; i < dup[key].length; i += 200) must(await db.from(TABLE_OF[key] || key).delete().in('id', dup[key].slice(i, i + 200)));
      }
    }
    // alerts live for 24 hours: expired rows are deleted from the database as soon as they are seen
    if (!only || only.includes('alerts')) {
      const live = E.liveAlerts(s.alerts), keep = new Set(live.map((a) => a.id)), gone = s.alerts.filter((a) => !keep.has(a.id)).map((a) => a.id);
      for (let i = 0; i < gone.length; i += 200) must(await db.from('alerts').delete().in('id', gone.slice(i, i + 200)));
      s.alerts = live;
    }
    return E.normalise(s);
  }

  /** Who is asking? The Supabase Auth token proves the user; the role is read from the players table every time. */
  async function whoIs(token) {
    const authId = token ? await auth.userFromToken(token) : null;
    if (!authId) return null;
    const p = must(await db.from('players').select('id,role,blocked,is_approved,approval_status').eq('authId', authId).maybeSingle());
    if (p && E.accessMessage({ ...p, role: p.role || 'player' })) return null;      // v26af / v26av: a blocked or not-approved account's session stops working at once
    return p ? { userId: p.id, role: p.role || 'player' } : null;
  }

  /**
   * 26dc: the state as this person may read it. For players, the picture and phone number of everybody who has not switched them on
   * are blank (so a search by phone number does not find them either). Read routes only: never save a state that came from here.
   */
  async function readStateFor(who, only) {
    const [state, prefs] = await Promise.all([readState(only), E.isOrganizerRole(who.role) ? null : privacy.visibilityRows()]);
    return prefs ? maskPlayers(state, who, prefs) : state;
  }
  function maskPlayers(state, who, prefs) {
    state.players = state.players.map((p) => {
      if (p.id === who.userId) return p;
      const v = visibilityOf(prefs.get(p.id), p.role);
      return Object.assign({}, p, { photoUrl: v.showPhoto ? p.photoUrl : '', phone: v.showPhone ? p.phone : '' });
    });
    return state;
  }

  /** What a given person may see: players get nobody else's phone/address and no organizer alerts. prefs = privacy.visibilityRows() (26dc). */
  function publicState(state, who, prefs) {
    if (!E.isOrganizerRole(who.role)) state = E.stripHiddenPlayers(E.stripHiddenTests(state, who.userId, who.role), who.userId, who.role);      // v26av: no test / pending players   // test tournaments reach only the people an organizer entered
    const out = JSON.parse(JSON.stringify(state));
    const org = E.isOrganizerRole(who.role);
    out.players = out.players.map((p) => {
      if (org || p.id === who.userId) return p;
      const v = visibilityOf(prefs.get(p.id), p.role);      // 26dc: private until the player switches it on
      p.canWhatsapp = v.allowWhatsapp && !!E.whatsappLink(p.phone);
      p.statsHidden = !v.showStats;
      if (!v.showPhoto) p.photoUrl = '';
      p.phone = ''; p.email = ''; p.address = ''; p.joinedOn = '';
      return p;
    });
    if (!org) out.alerts = out.alerts.filter((a) => a.audience === 'PLAYER' && (!a.userId || a.userId === who.userId));
    // league data: only what the league visibility rules allow (members, and replacements for their own day)
    if (!org) Object.assign(out, E.leagueStateFor(state, who.userId, who.role));
    out.leagueDirectory = E.leagueDirectory(state);          // every league with its picture, for the Leagues tab (no member data)
    return out;
  }

  // ------------------------------------------------------------ writing
  const pickCols = (table, row) => Object.fromEntries(COLS[table].filter((c) => row[c] !== undefined).map((c) => [c, row[c]]));
  const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

  /** Writes only the rows that changed: upserts first (parents before children), then deletes (children first). */
  async function persist(before, after) {
    const tables = ['players', ...ORDER];
    const plan = {};
    for (const key of tables) {
      const old = new Map((before[key] || []).map((r) => [r.id, JSON.stringify(r)]));
      const next = after[key] || [];
      const seen = new Set();
      const up = [];
      for (const r of next) { seen.add(r.id); if (old.get(r.id) !== JSON.stringify(r)) up.push(pickCols(key, r)); }
      const del = [...old.keys()].filter((id) => !seen.has(id));
      plan[key] = { up, del };
    }
    // draws has a unique (tournamentId, kind): a draft that is replaced by the real draw (new id, same kind) must be gone BEFORE the new row is written.
    // Its drawTeams go with it (on delete cascade).
    for (const part of chunks(plan.draws.del, 200)) must(await db.from('draws').delete().in('id', part));
    plan.draws.del = [];
    for (const key of tables) {
      // Rows of one request must name the same columns: PostgREST writes null into a column that a row leaves out, instead of its default (26dh).
      const same = new Map();
      for (const r of plan[key].up) { const k = Object.keys(r).join(); if (!same.has(k)) same.set(k, []); same.get(k).push(r); }
      await Promise.all([...same.values()].flatMap((rows) => chunks(rows, 500)).map(async (part) => must(await db.from(TABLE_OF[key] || key).upsert(part, { onConflict: 'id' }))));
    }
    // removed players: delete the login too
    if (plan.players.del.length) {
      const gone = must(await db.from('players').select('id,authId').in('id', plan.players.del));
      for (const g of gone) if (g.authId) await auth.deleteUser(g.authId);
    }
    for (const key of [...ORDER].reverse().concat('players')) {
      for (const part of chunks(plan[key].del, 200)) must(await db.from(TABLE_OF[key] || key).delete().in('id', part));
    }
  }

  // ------------------------------------------------------------ pictures
  const isDataUrl = (u) => typeof u === 'string' && u.indexOf('data:image/') === 0;
  async function saveImage(dataUrl, prefix) {
    const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new Error('Use a JPG or PNG picture.');
    const bin = atob(m[2]);
    if (bin.length > maxImageBytes) throw new Error('That picture is too large. Use one under 2 MB.');
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const png = m[1] === 'png';
    const folder = prefix === 'player' ? 'players' : prefix === 'league' ? 'leagues' : 'tournaments';
    const name = `${folder}/${prefix}-${crypto.randomUUID()}.${png ? 'png' : 'jpg'}`;
    return storage.put(name, bytes, png ? 'image/png' : 'image/jpeg');
  }

  /** After a tournament is deleted: remove its picture (images bucket) and every gallery file (tournament-gallery bucket). Rows are already gone. */
  async function removeTournamentFiles(files) {
    const m = /\/images\/((?:tournaments|leagues|players)\/[^?#]+)$/.exec(String(files.imageUrl || ''));
    if (m) { try { await storage.remove([m[1]], 'images'); } catch (_e) { /* a stray file is harmless */ } }
    if ((files.mediaPaths || []).length) { try { await storage.remove(files.mediaPaths, GALLERY_BUCKET); } catch (_e) { /* ditto */ } }
  }

  /** Tournament gallery: one folder per tournament inside the public bucket "tournament-gallery", e.g. ladies-halloween/1760000000000-ab12cd34.jpg */
  const GALLERY_BUCKET = 'tournament-gallery';
  async function saveGalleryImage(dataUrl, folder) {
    const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new Error('Use a JPG, PNG or WebP picture.');
    const bin = atob(m[2]);
    if (bin.length > maxGalleryBytes) throw new Error('That picture is too large. Use one under 4 MB.');
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
    const path = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const url = await storage.put(path, bytes, ext === 'jpg' ? 'image/jpeg' : 'image/' + ext, GALLERY_BUCKET);
    return { url, path };
  }

  // ------------------------------------------------------------ passwords (legacy Google-Sheet hash)
  async function legacyHash(salt, password) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(salt) + '|' + String(password)));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function safeEqual(a, b) {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  // ------------------------------------------------------------ actions
  async function login(req) {
    const username = String(req.username || '').trim().toLowerCase();
    const password = String(req.password || '');
    if (!username || !password) return fail('Enter your username and password.');
    const p = must(await db.from('players').select('id,authId,passwordHash,salt,role,firstName,lastName,blocked,is_approved,approval_status').ilike('username', likeEscape(username)).maybeSingle());
    if (!p) return fail('No account with that username.');
    const gate = E.accessMessage({ ...p, role: p.role || 'player' });      // v26af / v26av: blocked, or the account is waiting for / was refused approval
    if (gate) return fail(gate);
    const name = `${p.firstName} ${p.lastName}`.trim();
    if (!p.authId) {
      // Legacy player imported from the sheet: verify the old hash once, then create the Supabase Auth account.
      if (!p.passwordHash || !p.salt) return fail('Incorrect password.');
      if (!safeEqual(await legacyHash(p.salt, password), p.passwordHash)) return fail('Incorrect password.');
      const created = await createLogin(emailFor(username), password);
      try { must(await db.from('players').update({ authId: created.id, passwordHash: '', salt: '' }).eq('id', p.id)); }
      catch (e) { await auth.deleteUser(created.id); throw e; }
    }
    const s = await auth.signIn(emailFor(username), password);
    if (!s) return fail('Incorrect password.');
    return ok({ userId: p.id, role: p.role || 'player', name, token: s.access_token, refreshToken: s.refresh_token });
  }

  async function refresh(req) {
    const s = await auth.refresh(String(req.refreshToken || ''));
    return s ? ok({ token: s.access_token, refreshToken: s.refresh_token }) : fail('Please sign in again.', { auth: true });
  }

  async function register(req) {
    const f = req.fields || {};
    const players = await readAll('players', 'id,username');
    const err = E.validateRegistration({ players }, f);
    if (err) return fail(err);
    // 26da: the Privacy Policy and Terms must be acknowledged (stored with their versions); club news on WhatsApp is optional
    if (!privacyAccepted(f.confirmAge)) return fail(AGE_MSG);
    if (!privacyAccepted(f.acceptPrivacy)) return fail(PRIVACY_ACK_MSG);
    const username = String(f.username || '').trim().toLowerCase();
    const photoUrl = f.photoUrl ? await saveImage(f.photoUrl, 'player') : '';
    const created = await createLogin(emailFor(username), String(f.password));
    const row = {
      id: 'u_' + crypto.randomUUID().slice(0, 8), username, firstName: String(f.firstName).trim(), lastName: String(f.lastName).trim(),
      gender: f.gender, level: E.levelKey(f.level), phone: String(f.phone).trim(), address: String(f.address).trim(), joinedOn: today(),
      role: 'player',                       // nobody can register as an organizer or admin
      preferredSide: f.preferredSide, photoUrl, authId: created.id,
      is_jvt_resident: E.NEW_PLAYER_RESIDENT, allow_players_create_match: false,    // v26i: a new account starts as a JVT resident; only an organizer can change it
      ...E.registrationFields(),             // v26av: inactive until an organizer approves
    };
    try { must(await db.from('players').insert(row)); }
    catch (e) { await auth.deleteUser(created.id); throw e; }
    try { must(await db.from('alerts').insert(E.registrationAlertRow(row))); } catch (e) { /* the request is still in the Registrations list */ }
    try { await privacy.onRegister(row, f); } catch (e) { try { console.error('privacy consent not stored: ' + ((e && e.message) || e)); } catch (_e) { /* no console */ } }
    return ok({ username });
  }

  /** 26db: upcoming tournaments for the sign-in page. No sign-in needed; tournament facts only (E.publicUpcoming), kept for a minute per instance. */
  let upcomingCache = null;
  async function publicUpcoming() {
    if (upcomingCache && Date.now() - upcomingCache.at < 60000) return ok({ tournaments: upcomingCache.list, cached: true });
    const state = await readState(['tournaments', 'teams']);
    const list = E.publicUpcoming(state, 6);
    upcomingCache = { at: Date.now(), list };
    return ok({ tournaments: list });
  }

  async function snapshot(req) {
    const [who, state, prefs] = await Promise.all([whoIs(req.token), readState(), privacy.visibilityRows()]);      // v26j: sign-in check and data read together
    if (!who) return fail('Please sign in again.', { auth: true });
    return ok({ state: publicState(state, who, prefs), role: who.role, serverTime: new Date().toISOString() });
  }

  async function act(req) {
    const [who, state, prefs] = await Promise.all([whoIs(req.token), readState(), privacy.visibilityRows()]);
    if (!who) return fail('Please sign in again.', { auth: true });
    const before = JSON.parse(JSON.stringify(state));
    const name = String(req.name || ''), args = req.args || {};
    const def = E.ACTIONS[name];
    if (def && E.allowed(def.roles, who.role)) {
      if ((name === 'createTournament' || name === 'updateTournament') && isDataUrl(args.imageUrl)) args.imageUrl = await saveImage(args.imageUrl, 'tournament');
      if ((name === 'createLeague' || name === 'updateLeague' || name === 'setLeagueImage') && isDataUrl(args.imageUrl)) args.imageUrl = await saveImage(args.imageUrl, 'league');
      if (name === 'setProfilePhoto' && isDataUrl(args.photoUrl)) args.photoUrl = await saveImage(args.photoUrl, 'player');
      if (name === 'addMedia') {
        args.path = '';                                                 // the storage path is only ever set here, never by the browser
        const t = state.tournaments.find((x) => x.id === args.tid);
        if (t && isDataUrl(args.uri)) { const saved = await saveGalleryImage(args.uri, E.galleryFolder(t)); args.uri = saved.url; args.path = saved.path; }
      }
    }
    const gone = name === 'deleteMedia' ? state.media.find((x) => x.id === args.id) : null;
    if (name === 'deleteTournament' && !E.isOrganizerRole(who.role)) return fail('Only an organizer can delete a tournament.');
    const res = E.runAction(state, { userId: who.userId, role: who.role }, name, args);
    if (!res || !res.ok) return fail((res && res.error) || 'Nothing happened.');
    await persist(before, state);
    await notifyChanges(before, state, who);
    if (name === 'deleteTournament' && res.files && storage.remove) await removeTournamentFiles(res.files);
    if (gone && gone.path && storage.remove) { try { await storage.remove([gone.path], GALLERY_BUCKET); } catch (_e) { /* the row is gone; a stray file is harmless */ } }
    const result = {};
    Object.keys(res).forEach((k) => {
      const v = res[k];
      if (k === 'ok') return;
      if (v && typeof v === 'object' && v.id) result[k === 'player' ? 'playerId' : k + 'Id'] = v.id; else result[k] = v;
    });
    return ok({ result, state: publicState(state, who, prefs) });
  }

  async function live(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const tid = String(req.tid || '');
    const state = E.emptyState();
    // only this tournament's rows
    const one = async (table, col) => must(await db.from(table).select('*').eq(col, tid));
    state.tournaments = await one('tournaments', 'id');
    const t = state.tournaments[0];
    if (!t) return fail('Tournament not found.');
    state.groups = await one('groups', 'tournamentId'); state.matches = await one('matches', 'tournamentId');
    state.draws = await one('draws', 'tournamentId'); state.drawTeams = await one('drawTeams', 'tournamentId');
    state.teams = await one('teams', 'tournamentId'); state.courts = await readAll('courts');
    E.normalise(state);
    if (!E.tournamentVisible(state, t, who.userId, who.role)) return fail('Tournament not found.');
    return ok({
      tournament: state.tournaments[0], groups: E.groupsOf(state, tid), matches: E.matchesOf(state, tid),
      draws: E.drawsOf(state, tid), drawTeams: state.drawTeams, board: E.liveMatches(state, tid), groupTabs: E.liveGroupTabs(state, tid), selected: E.liveByGroup(state, tid, String(req.groupId || E.defaultLiveGroup(state, tid, who.userId)), req.status), serverTime: new Date().toISOString(),
    });
  }

  async function dashboard(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    return ok({ dashboard: E.playerDashboard(state, who.userId, req.tid || ''), serverTime: new Date().toISOString() });
  }

  /** v26t: Top 8 ranking + partner picks ('draw/top8') and the per-group match counts ('tournament/matchCounts'). Any signed-in user may read them. */
  async function readTop(req, what) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const tid = req.tid || req.id || (req.args && (req.args.tid || req.args.id));
    const state = await readState();
    const leagueId = req.leagueId || (req.args && req.args.leagueId);
    if (what === 'ranking' && leagueId) {
      const l = E.leagueById(state, leagueId);
      if (!l) return fail('League not found.');
      return { ok: true, leagueId, rankingType: E.rankingTypeOf(l), label: E.RANKING_LABEL[E.rankingTypeOf(l)], grid: E.leagueRankingGrid(state, { leagueId, scope: req.scope || 'OVERALL', divisionId: req.divisionId || '' }) };
    }
    if (!E.tournamentById(state, tid)) return fail('Tournament not found.');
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
  async function requestTabs(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    return ok({ tabs: E.requestTabs(await readState(), who.userId) });
  }
  async function themeList(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readState();
    return ok({ themes: E.themeList(state), defaultTheme: E.defaultTheme(state) });
  }

  /** Tournaments for the Active / Closed tabs: { status: 'active' | 'closed' }. */
  /** v26ab: dashboard lists (active + coming only) and History (closed only), for tournaments and leagues. */
  async function eventsApi(req, kind, mode) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readState(), viewer = { userId: who.userId, role: who.role };
    if (mode === 'active') {
      const r = kind === 'league' ? E.activeLeagues(state) : E.activeTournaments(state, viewer);
      return ok({ kind, active: r.active, coming: r.coming, count: r.active.length + r.coming.length });
    }
    const h = E.closedHistory(state, viewer, { kind, q: req.q, name: req.name, date: req.date, from: req.from, to: req.to, category: req.category, champion: req.champion });
    return ok({ kind, items: h.items, count: h.count });
  }
  async function historyDetail(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    return E.historyDetail(await readState(), { userId: who.userId, role: who.role }, req.kind === 'league' ? 'league' : 'tournament', req.id);
  }
  async function tournamentsByStatus(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readState();
    const status = req.status === 'closed' ? 'closed' : 'active';
    return ok({ status, tournaments: E.tournamentsByStatus(state, status, { userId: who.userId, role: who.role }).map((t) => ({ id: t.id, name: t.name, type: t.type, category: E.categoryOf(t), level: t.level, date: t.date, location: t.location, imageUrl: t.imageUrl || '', status: E.tournamentStatus(t) })) });
  }
  /** 26dc: may this person see that player's statistics? (id, role) => true / false */
  async function statsVisible(who) {
    if (E.isOrganizerRole(who.role)) return () => true;
    const prefs = await privacy.visibilityRows();
    return (id, role) => id === who.userId || visibilityOf(prefs.get(id), role).showStats;
  }
  /** Create Match module (public to every signed-in player): list / search, one match, a player's statistics + history. */
  async function pmatchesList(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    const shows = await statsVisible(who);
    const players = E.matchPlayerSearch(state, req.q).map((p) => (shows(p.id, (E.playerById(state, p.id) || {}).role) ? p : Object.assign({}, p, { stats: null, statsHidden: true })));
    return ok({ matches: E.playerMatchesList(state, { userId: who.userId, role: who.role }, { q: req.q, playerId: req.playerId, status: req.status, type: req.type, from: req.from, to: req.to, result: req.result }), players });
  }
  async function pmatchesGet(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    const m = E.pmById(state, String(req.id || ''));
    if (!m) return fail('Match not found.');
    return ok({ match: E.matchView(state, m, { userId: who.userId, role: who.role }), enrollments: E.matchEnrollments(state, m.id) });
  }
  /** Player pop-up search (name or phone). Runs on the full data, so phone numbers match, but none is ever returned. */
  async function pmatchesPlayers(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    return E.searchMatchPlayers(state, who.userId, req.q, String(req.matchId || ''), String(req.scope || ''));
  }
  /** MatchHistory rows for the History tabs: { type: 'TEAM' | 'INDIVIDUAL' } -> matches with their views (individual = one-on-one). */
  async function pmatchesHistory(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    const type = req.type === 'INDIVIDUAL' || req.type === 'individual' ? 'INDIVIDUAL' : req.type === 'TEAM' || req.type === 'team' ? 'TEAM' : '';
    return ok({ history: E.matchHistoryRows(state, { type }), matches: E.playerMatchesList(state, { userId: who.userId, role: who.role }, { type }) });
  }
  /** Public (no sign-in): the basics of a shared match, shown on the Create Account page of an invited person. */
  async function pmatchesInvite(req) {
    const state = await readState(['playerMatches', 'courts']);
    return E.matchInvite(state, String(req.id || ''));
  }
  /** Dashboard: only the active game, else the last completed one. */
  async function pmatchesDashboard(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    return ok(E.dashboardMatch(state, who.userId, { userId: who.userId, role: who.role }));
  }
  async function pmatchesStats(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    const pid = String(req.playerId || who.userId);
    if (!(await statsVisible(who))(pid, (E.playerById(state, pid) || {}).role)) return fail('This player keeps their statistics private.', { statsHidden: true });
    return ok({ stats: E.playerMatchStats(state, pid), history: E.playerMatchHistory(state, pid, { userId: who.userId, role: who.role }) });
  }
  /** My Games: the groups (tournaments and leagues the caller plays in), or the matches of one group { kind, id }. */
  async function games(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    return ok(E.myGames(state, who.userId));
  }
  async function gameMatches(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who);
    return E.myGameMatches(state, who.userId, { kind: req.kind === 'LEAGUE' ? 'LEAGUE' : 'TOURNAMENT', id: String(req.id || '') });
  }

  /** The caller's own league dashboard (their league, division, ranking per league day, stats, best partner, history). */
  async function leagueDash(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readState();
    return ok({ league: E.leagueDashboard(state, who.userId, { leagueId: req.leagueId || '', divisionId: req.divisionId || '', weekNo: req.weekNo || 0 }), serverTime: new Date().toISOString() });
  }

  /** 26dh: what opening a league day will change (promotion, relegation, guests, free places). Organizers only; changes nothing. */
  async function leaguePreview(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    if (!E.isOrganizerRole(who.role)) return fail('Only organizers can do this.');
    const a = req.args || req, p = E.leagueCyclePreview(await readState(), a.leagueId || '', a.weekNo || 0);
    return p ? ok({ preview: p }) : fail('League day not found.');
  }

  /** A player's permanent archive (tournaments and leagues they played). Always the caller's own history. */
  async function history(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readState();
    return ok({ history: E.playerHistory(state, who.userId, { tournamentId: req.tournamentId || req.tid || '', leagueId: req.leagueId || '' }), serverTime: new Date().toISOString() });
  }

  async function search(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readStateFor(who, ['tournaments', 'teams']);
    return E.searchPlayers(state, who.userId, req.q, req.tid || '', req.source || '');
  }

  async function profile(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const state = await readState();
    const res = E.playerProfile(state, { userId: who.userId, role: who.role }, String(req.id || req.playerId || ''));
    if (!res || !res.ok) return res;
    const pr = res.profile, p = E.playerById(state, pr.id);
    if (pr.id === who.userId || E.isOrganizerRole(who.role)) { pr.email = p.email || ''; return res; }
    // 26dc: other players see only what this person switched on (organizers and admins see everything)
    const v = visibilityOf((await privacy.visibilityRows()).get(pr.id), p.role);
    pr.hidden = { phone: !v.showPhone, email: !v.showEmail, photo: !v.showPhoto, stats: !v.showStats, whatsapp: !v.allowWhatsapp };
    pr.email = v.showEmail ? p.email || '' : '';
    if (!v.showPhone) { pr.phone = ''; pr.phoneHidden = true; }
    if (!v.allowWhatsapp) pr.whatsappUrl = '';
    if (!v.showPhoto) pr.photoUrl = '';
    if (!v.showStats) { pr.stats = null; pr.achievements = null; pr.tournaments = []; }
    return res;
  }


  // ---- v26au: AI prompt-file scheduling / draw. The AI only PROPOSES a plan; the engine checks it against the real teams and courts, the organizer approves it,
  // and applyAiSchedule / applyAiDraw (normal organizer actions) check it again before anything is saved.
  const aiAt = new Map();
  async function aiPlan(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    if (!E.isOrganizerRole(who.role)) return fail('Only organizers can use the AI planner.');
    if (!ai) return fail('The AI planner is not switched on yet. Set the ANTHROPIC_API_KEY secret on the Supabase server (see the README, Update 26au).');
    const kind = req.kind === 'DRAW' ? 'DRAW' : 'SCHEDULE', tid = String(req.tid || req.tournamentId || '');
    const text = String(req.prompt == null ? '' : req.prompt).trim();
    if (!text) return fail('Upload a .md file or type the instructions first.');
    if (text.length > E.AI_MAX_PROMPT) return fail('The instructions are too long (' + E.AI_MAX_PROMPT + ' characters at most).');
    const last = aiAt.get(who.userId) || 0;
    if (Date.now() - last < aiMinGapMs) return fail('Please wait a few seconds before analyzing again.');
    aiAt.set(who.userId, Date.now());
    const state = await readState();
    const t = state.tournaments.find((x) => x.id === tid);
    if (!t) return fail('Tournament not found.');
    const prompt = E.aiBuildPrompt(state, tid, kind, text);
    let raw;
    try { raw = await ai.complete(prompt.system, prompt.user); }
    catch (e) { return fail('The AI service did not answer (' + String((e && e.message) || e).slice(0, 220) + '). Try again in a moment.'); }
    const plan = E.aiParsePlan(raw);
    if (!plan) return fail('The AI reply could not be read. Try again, or make the instructions more specific.');
    const preview = kind === 'DRAW' ? E.aiDrawCheck(state, tid, plan) : E.aiScheduleCheck(state, tid, plan);
    return ok({ kind, plan, preview });
  }

  /** POST /exportPlayersExcel - organizers only. Builds the .xlsx on the server and returns it as base64 for a direct download. */
  async function exportPlayersExcel(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    if (!E.isOrganizerRole(who.role)) return fail('Only organizers can export players.');
    const state = await readState(['tournaments', 'teams']);
    const res = E.exportPlayers(state, { userId: who.userId, role: who.role }, { tournamentId: String(req.tournamentId || req.tid || '') });
    if (!res || !res.ok) return fail((res && res.error) || 'The export failed.');
    return ok({ filename: res.filename, mime: res.mime, base64: res.base64, count: res.count });
  }

  async function upload(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const kind = req.kind === 'tournament' ? 'tournament' : req.kind === 'league' ? 'league' : 'profile';
    if (kind !== 'profile' && !E.isOrganizerRole(who.role)) return fail('Only an organizer can upload a ' + kind + ' picture.');
    const err = E.validateImageUrl(req.data, kind === 'league' ? 'tournament' : kind);
    if (err) return fail(err);
    return ok({ url: await saveImage(req.data, kind === 'tournament' ? 'tournament' : kind === 'league' ? 'league' : 'player') });
  }

  // ---- v26x: e-mail a new password. A stored password is hashed (Supabase Auth) and cannot be read back, so the mail carries a NEW temporary password.
  const mailedAt = new Map();
  function randomPassword() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', b = new Uint8Array(10);
    globalThis.crypto.getRandomValues(b);
    return Array.from(b, (x) => chars[x % chars.length]).join('');
  }
  async function setPasswordFor(p, pw) {
    if (p.authId) await auth.updatePassword(p.authId, pw);
    else {
      const c = await createLogin(emailFor(p.username), pw);
      must(await db.from('players').update({ authId: c.id, passwordHash: '', salt: '' }).eq('id', p.id));
    }
  }
  async function mailPassword(p) {
    if (!mailer) return fail('Email is not set up on the server yet. Ask an organizer to reset your password.');
    if (E.validateEmail(p.email)) return fail('This player has no valid email address yet.');
    if (Date.now() - (mailedAt.get(p.id) || 0) < 60000) return fail('A password email was sent a moment ago. Wait one minute and try again.');
    mailedAt.set(p.id, Date.now());
    const temp = randomPassword(), m = E.passwordEmail(p, temp);
    // mail first, then change the password: if the mail fails nothing changed, so nobody is locked out
    try { await mailer.send({ to: p.email, subject: m.subject, text: m.text, html: m.html }); }
    catch (e) { mailedAt.delete(p.id); return fail('The email could not be sent. Your password was not changed. Try again later or ask an organizer.'); }
    await setPasswordFor(p, temp);
    return ok({ sentTo: E.maskEmail(p.email) });
  }
  const playerRow = async (where) => must(await where(db.from('players').select('id,username,firstName,lastName,role,authId,email')).maybeSingle());
  async function forgotPassword(req) {
    const username = String(req.username || '').trim().toLowerCase();
    if (!username) return fail('Enter your username.');
    const generic = ok({ message: 'If that username has an email address on file, a new password was just sent to it. No email? Ask an organizer to reset it.' });
    const p = await playerRow((q) => q.ilike('username', likeEscape(username)));
    if (!p) return generic;
    await mailPassword(p);
    return generic;
  }
  /** send_password_email(player_id): the player themself, or an organizer for any player. */
  async function sendPasswordEmail(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const id = String(req.playerId || req.player_id || who.userId);
    if (id !== who.userId && !E.isOrganizerRole(who.role)) return fail('Only an organizer can send another player a password.');
    const p = await playerRow((q) => q.eq('id', id));
    if (!p) return fail('Player not found.');
    if (p.role === 'admin' && who.role !== 'admin') return fail('Only an admin can reset an admin password.');
    return await mailPassword(p);
  }
  async function changePassword(req) {
    const who = await whoIs(req.token);
    if (!who) return fail('Please sign in again.', { auth: true });
    const bad = E.validNewPassword(req.newPassword); if (bad) return fail(bad);
    const p = await playerRow((q) => q.eq('id', who.userId));
    if (!p || !p.authId) return fail('Your account could not be found.');
    if (!(await auth.signIn(emailFor(p.username), String(req.oldPassword || '')))) return fail('Your current password is not correct.');
    await auth.updatePassword(p.authId, String(req.newPassword));
    return ok();
  }

  async function resetPassword(req) {
    const who = await whoIs(req.token);
    if (!who || !E.isOrganizerRole(who.role)) return fail('Only an organizer can reset passwords.');
    const pw = String(req.newPassword || '');
    if (pw.length < 6) return fail('Use a password of at least 6 characters.');
    const p = must(await db.from('players').select('id,username,role,authId').eq('id', req.playerId).maybeSingle());
    if (!p) return fail('Player not found.');
    if (p.role === 'admin' && who.role !== 'admin') return fail('Only an admin can reset an admin password.');
    if (p.authId) await auth.updatePassword(p.authId, pw);
    else {
      const c = await createLogin(emailFor(p.username), pw);
      must(await db.from('players').update({ authId: c.id, passwordHash: '', salt: '' }).eq('id', p.id));
    }
    return ok();
  }

  /** Organizer/admin: copies the demo data in. Existing admins stay; demo players are added and can sign in with "padel123". */
  async function seed(req) {
    const who = await whoIs(req.token);
    if (!who || !E.isOrganizerRole(who.role)) return fail('Only an organizer can load the demo data.');
    const s = req.state || {};
    const existing = await readAll('players', 'id,username');
    const takenNames = new Set(existing.map((p) => String(p.username).toLowerCase()));
    const takenIds = new Set(existing.map((p) => p.id));
    for (const p of s.players || []) {
      if (takenNames.has(String(p.username).toLowerCase()) || takenIds.has(p.id)) continue;
      const c = await createLogin(emailFor(p.username), String(p.password || 'padel123'));
      const row = pickCols('players', Object.assign({}, p, { role: p.role === 'admin' ? 'organizer' : p.role }));
      row.authId = c.id;
      must(await db.from('players').insert(row));
    }
    const before = await readState();
    const after = JSON.parse(JSON.stringify(before));
    for (const key of ORDER) after[key] = s[key] || [];
    // seeding replaces the competition data; players are kept as they are
    await persist(Object.assign({}, before, { players: [] }), Object.assign({}, after, { players: [] }));
    return ok();
  }

  // ------------------------------------------------------------ v26bf: WhatsApp notifications (see notifications/ and docs/WHATSAPP.md)
  /**
   * After every successful action: find what happened (new registration, partner request, draw, result, ...) and queue a
   * WhatsApp message through the NotificationService. Sending happens after the reply when the runtime allows it (defer),
   * so the person who pressed the button never waits for WhatsApp. A notification problem never fails the action.
   */
  async function notifyChanges(before, after, who) {
    if (!notify) return;
    const job = (async () => {
      const r = await queueEvents(notify, detectEvents(E, before, after), { actorId: who.userId });
      if (r.queued.length) await notify.processQueue({ ids: r.queued, limit: Math.min(60, r.queued.length) });
    })().catch((e) => { try { console.error('whatsapp notify: ' + ((e && e.message) || e)); } catch (_e) { /* no console */ } });
    if (defer) defer(job); else await job;
  }
  const NO_WA = 'WhatsApp notifications are not set up on this server.';
  async function adminOnly(req) {
    const who = await whoIs(req.token);
    if (!who) return { error: fail('Please sign in again.', { auth: true }) };
    if (who.role !== 'admin') return { error: fail('Only an admin can manage WhatsApp notifications.') };
    if (!notify) return { error: fail(NO_WA) };
    return { who };
  }
  /** Reminders for matches starting soon, stale sends released, then the queue worked through. Run by a schedule (pg_cron) or an admin. */
  async function whatsappTick() {
    const released = await notify.releaseStale();
    const settings = await notify.getSettings();
    let reminders = { queued: [], skipped: 0, duplicates: 0, ignored: 0 };
    if (settings.enabled && settings.events.match_reminder !== false) {
      const state = await readState(['tournaments', 'matches', 'teams', 'drawTeams', 'leagues', 'leagueMatches', 'courts']);
      reminders = await queueEvents(notify, dueReminders(E, state, now().getTime(), settings.reminderMinutes, notifyTz), { settings });
    }
    let marketplace = null;      // 26cd: the marketplace's expiry check rides on the same schedule
    try { marketplace = await market.tick(); } catch (e) { marketplace = { error: String((e && e.message) || e) }; }
    const sent = await notify.processQueue({ limit: 40 });
    return ok({ released, marketplace, reminders: { queued: reminders.queued.length, skipped: reminders.skipped }, processed: sent });
  }
  async function whatsapp(req, what) {
    if (what === 'prefs' || what === 'prefs/set') {
      const who = await whoIs(req.token);
      if (!who) return fail('Please sign in again.', { auth: true });
      if (!notify) return fail(NO_WA);
      return ok(what === 'prefs' ? await notify.getPref(who.userId) : await notify.setPref(who.userId, req.enabled === true || req.enabled === 'true'));
    }
    if (what === 'tick') {
      const secretOk = !!cronSecret && typeof req.secret === 'string' && safeEqual(req.secret, cronSecret);
      if (!secretOk) { const g = await adminOnly(req); if (g.error) return g.error; }
      if (!notify) return fail(NO_WA);
      return whatsappTick();
    }
    const g = await adminOnly(req); if (g.error) return g.error;
    const actorId = g.who.userId;
    if (what === 'status') return ok(await notify.status());
    if (what === 'settings') return ok({ settings: await notify.saveSettings({ enabled: req.enabled, events: req.events, reminderMinutes: req.reminderMinutes }, actorId) });
    if (what === 'test') return notify.sendTest({ to: req.to, body: req.message || req.body || '', actorId });
    if (what === 'logs') return ok(await notify.logs({ status: req.status, event: req.event, limit: req.limit, offset: req.offset }));
    if (what === 'failed') return ok(await notify.logs({ status: 'FAILED', limit: req.limit, offset: req.offset }));
    if (what === 'audit') return ok(await notify.auditLog({ queueId: req.queueId, limit: req.limit, offset: req.offset }));
    if (what === 'retry') return ok(await notify.retry({ ids: Array.isArray(req.ids) ? req.ids.map(String) : req.id ? [String(req.id)] : null, all: req.all === true, actorId }));
    if (what === 'process') return ok({ processed: await notify.processQueue({ limit: 40 }) });
    return fail('Unknown action.');
  }

  // v26br: the Events module (events/service.js). Its routes check roles and the admin's per-organizer switch themselves.
  // v26bs: eventsAi = the AI importer's extraction call (index.ts; structured outputs). Without it the importer says it is off.
  const events = makeEvents({ db, E, whoIs, saveImage, act, ai: eventsAi, now, readState, notify, defer });      // v26bz: notify + defer for event messages      // v26bx: readState for the player's event view

  // 26cd: the Padel Community Marketplace (market/service.js). Its routes check membership, ownership and moderation rights themselves.
  const market = makeMarket({ db, E, whoIs, storage, notify, defer, now, cronSecret });

  // 26da: data protection (privacy/service.js): the player's Privacy Center and the admin's Data Protection page.
  const privacy = makePrivacy({ db, E, whoIs, auth, storage, readState, now });

  async function handle(req) {
    try {
      var byTid = /^requests\/by-tournament\/(.+)$/.exec(String(req.action || ''));      // /api/requests/by-tournament/:id
      if (byTid) { req = Object.assign({}, req, { action: 'requests/by-tournament', tid: decodeURIComponent(byTid[1]) }); }
      switch (req.action) {
        case 'public/upcoming': return await publicUpcoming();      // 26db: no sign-in
        case 'ping': return ok({ seeded: (must(await db.from('tournaments').select('id').limit(1))).length > 0, brand: E.BRAND });
        case 'login': return await login(req);
        case 'refresh': return await refresh(req);
        case 'register': return await register(req);
        case 'snapshot': return await snapshot(req);
        case 'act': return await act(req);
        case 'live': return await live(req);
        case 'matches/active':
        case 'dashboard': return await dashboard(req);
        case 'ranking/fetch': return await readTop(req, 'ranking');
        case 'ranking/type': return await act({ token: req.token, name: 'setRankingType', args: { tid: req.tid || (req.args && req.args.tid), leagueId: req.leagueId || (req.args && req.args.leagueId), type: req.type || req.rankingType || (req.args && (req.args.type || req.args.rankingType)) } });
        case 'enrollment/type': return await act({ token: req.token, name: 'setEnrollmentType', args: { tid: req.tid || (req.args && req.args.tid), type: req.type || req.enrollmentType || (req.args && (req.args.type || req.args.enrollmentType)) } });
        case 'enrollment/partners': return await readTop(req, 'partners');
        case 'enrollment/assignPartner': return await act({ token: req.token, name: 'assignPartner', args: { tid: req.tid || (req.args && req.args.tid), playerId: req.playerId || (req.args && req.args.playerId), partnerId: req.partnerId || (req.args && req.args.partnerId) || '' } });
        case 'enrollment/generateTeams': return await act({ token: req.token, name: 'generateTeams', args: { tid: req.tid || (req.args && req.args.tid) } });
        case 'plate/partners': return await readTop(req, 'plate');
        case 'plate/mode': return await act({ token: req.token, name: 'setPlateMode', args: { tid: req.tid || (req.args && req.args.tid), mode: req.mode || (req.args && req.args.mode) } });
        case 'plate/assignPartner': return await act({ token: req.token, name: 'setPlatePartner', args: { tid: req.tid || (req.args && req.args.tid), playerId: req.playerId || (req.args && req.args.playerId), partnerId: req.partnerId || (req.args && req.args.partnerId) || '' } });
        case 'plate/clear': return await act({ token: req.token, name: 'clearPlatePartners', args: { tid: req.tid || (req.args && req.args.tid) } });
        case 'plate/generateTeams': return await act({ token: req.token, name: 'prepareDraftTeams', args: { tid: req.tid || (req.args && req.args.tid), kind: 'PLATE' } });
        case 'plate/generateBracket': return await act({ token: req.token, name: 'generateDraw', args: { tid: req.tid || (req.args && req.args.tid), kind: 'PLATE' } });
        case 'plate/generate': return await act({ token: req.token, name: 'generatePlateDraw', args: { tid: req.tid || (req.args && req.args.tid) } });
        case 'draw/top8': return await readTop(req, 'top8');
        case 'tournament/matchCounts': return await readTop(req, 'counts');
        case 'draw/assignPartner': return await act({ token: req.token, name: 'setPartnerPick', args: { tid: req.tid || (req.args && req.args.tid), seedId: req.seedId || (req.args && req.args.seedId), partnerId: req.partnerId || (req.args && req.args.partnerId) || '' } });   // organizer only
        case 'draw/autoPartners': return await act({ token: req.token, name: 'autoPartnerPicks', args: { tid: req.tid || (req.args && req.args.tid), mode: req.mode || (req.args && req.args.mode) || 'fill' } });
        case 'draw/generateMain': return await act({ token: req.token, name: 'generateDraw', args: { tid: req.tid || (req.args && req.args.tid), kind: 'MAIN' } });
        case 'draw/generatePlate': return await act({ token: req.token, name: 'generateDraw', args: { tid: req.tid || (req.args && req.args.tid), kind: 'PLATE' } });
        case 'tournament/close': return await act({ token: req.token, name: 'closeTournament', args: { tid: req.tid || req.id || (req.args && (req.args.tid || req.args.id)) } });
        case 'tournament/finish': return await act({ token: req.token, name: 'finishTournament', args: { tid: req.tid || req.id || (req.args && (req.args.tid || req.args.id)) } });   // "Mark as Closed / Finished"
        case 'tournament/withdrawPlayer': return await act({ token: req.token, name: 'withdrawPlayer', args: { tid: req.tid || (req.args && req.args.tid), playerId: req.playerId || (req.args && req.args.playerId) } });
        // ---- League module: every route runs the matching engine action (organizer-only ones are refused by the engine's role check)
        case 'league/create': return await act({ token: req.token, name: 'createLeague', args: req.fields || req.args || {} });
        case 'league/setup': return await act({ token: req.token, name: 'setupLeagues', args: req.fields || req.args || {} });
        case 'league/update': return await act({ token: req.token, name: 'updateLeague', args: req.fields || req.args || {} });
        case 'league/delete': return await act({ token: req.token, name: 'deleteLeague', args: { leagueId: req.leagueId || (req.args && req.args.leagueId), confirmName: req.confirmName || (req.args && req.args.confirmName) } });
        case 'league/division/add': return await act({ token: req.token, name: 'addLeagueDivision', args: req.fields || req.args || {} });      // 26dh
        case 'league/division/remove': return await act({ token: req.token, name: 'removeLeagueDivision', args: req.fields || req.args || {} });
        case 'league/guest/add': return await act({ token: req.token, name: 'addLeagueGuest', args: req.args || req.fields || {} });
        case 'league/guest/remove': return await act({ token: req.token, name: 'removeLeagueGuest', args: req.args || req.fields || {} });
        case 'league/preview': return await leaguePreview(req);
        case 'league/division/update': return await act({ token: req.token, name: 'updateLeagueDivision', args: req.fields || req.args || {} });
        case 'league/member/add': return await act({ token: req.token, name: 'addLeagueMember', args: req.args || req.fields || {} });
        case 'league/member/remove': return await act({ token: req.token, name: 'removeLeagueMember', args: req.args || req.fields || {} });
        case 'league/member/move': return await act({ token: req.token, name: 'moveLeagueMember', args: req.args || req.fields || {} });
        case 'league/replacement/add': return await act({ token: req.token, name: 'addLeagueReplacement', args: req.args || req.fields || {} });
        case 'league/replacement/remove': return await act({ token: req.token, name: 'removeLeagueReplacement', args: req.args || req.fields || {} });
        case 'league/week/open': return await act({ token: req.token, name: 'openLeagueWeek', args: req.args || req.fields || {} });
        case 'league/attendance': return await act({ token: req.token, name: 'setLeagueAttendance', args: req.args || req.fields || {} });
        case 'league/generate': return await act({ token: req.token, name: 'generateLeagueMatches', args: req.args || req.fields || {} });
        case 'league/regenerate': return await act({ token: req.token, name: 'regenerateLeagueMatches', args: req.args || req.fields || {} });   // organizer only, before the division starts
        case 'league/week/courts': return await act({ token: req.token, name: 'setLeagueWeekCourts', args: req.args || req.fields || {} });
        case 'league/court': return await act({ token: req.token, name: 'assignLeagueCourt', args: req.args || req.fields || {} });
        case 'league/score': return await act({ token: req.token, name: 'saveLeagueMatch', args: req.args || req.fields || {} });
        case 'league/dashboard': return await leagueDash(req);
        case 'history':
        case 'players/history': return await history(req);
        case 'uploadImage': return await upload(req);        // kind: 'profile' | 'tournament' | 'league'
        case 'tournaments/active': return await eventsApi(req, 'tournament', 'active');
        case 'tournaments/history': return await eventsApi(req, 'tournament', 'history');
        case 'leagues/active': return await eventsApi(req, 'league', 'active');
        case 'leagues/history': return await eventsApi(req, 'league', 'history');
        case 'history/detail': return await historyDetail(req);
        case 'tournaments/byStatus': return await tournamentsByStatus(req);
        case 'pmatches/list': return await pmatchesList(req);
        case 'pmatches/get': return await pmatchesGet(req);
        case 'pmatches/stats': return await pmatchesStats(req);
        case 'pmatches/dashboard': return await pmatchesDashboard(req);
        case 'pmatches/players': return await pmatchesPlayers(req);
        case 'pmatches/history': return await pmatchesHistory(req);
        case 'pmatches/invite': return await pmatchesInvite(req);
        case 'games': return await games(req);
        case 'games/matches': return await gameMatches(req);
        case 'searchPlayers':
        case 'players/search': return await search(req);
        case 'playerProfile':
        case 'players/profile': return await profile(req);
        case 'user/edit': return await act({ token: req.token, name: 'editUser', args: req.fields || req.args || {} });
        case 'user/delete': return await act({ token: req.token, name: 'deleteUser', args: { userId: req.userId || (req.args && req.args.userId) } });
        case 'ai/plan': return await aiPlan(req);
        case 'exportPlayersExcel':
        case 'players/export': return await exportPlayersExcel(req);
        case 'seed': return await seed(req);
        case 'resetPassword': return await resetPassword(req);
        case 'forgotPassword': return await forgotPassword(req);
        case 'sendPasswordEmail':
        case 'password/sendEmail': return await sendPasswordEmail(req);
        case 'changePassword': return await changePassword(req);
        case 'email/update': return await act({ token: req.token, name: 'setMyEmail', args: { email: req.email } });
        case 'partner/select': return await act({ token: req.token, name: 'selectPartner', args: { tid: req.tid, partnerId: req.partnerId || '' } });
        case 'partners/available': case 'partners/waiting-list': return await readTop(req, 'available');
        case 'partners/search': return await readTop(req, 'search');
        case 'partners/search-all': return await readTop(req, 'searchAll');
        case 'partners/assignable': return await readTop(req, 'assignable');
        case 'theme/uae-national-day': return ok({ theme: E.themeConfig('uae-national-day') });
        case 'partners/select': return await act({ token: req.token, name: 'selectPartner', args: { tid: req.tid, partnerId: req.receiverId || req.partnerId || '' } });
        case 'partners/confirm': return await act({ token: req.token, name: 'respondPartnerRequest', args: { tid: req.tid, fromId: req.senderId || req.fromId, decision: 'APPROVE' } });
        case 'requests/by-tournament': return await readTop(req, 'requests');
        case 'requests/tabs': return await requestTabs(req);
        case 'themes/list': return await themeList(req);
        case 'partners/request': return await act({ token: req.token, name: 'selectPartner', args: { tid: req.tid, partnerId: req.receiverId || req.partnerId || '' } });
        case 'partners/approve': return await act({ token: req.token, name: 'respondPartnerRequest', args: { tid: req.tid, fromId: req.senderId || req.fromId, decision: 'APPROVE' } });
        case 'partners/reject': return await act({ token: req.token, name: 'respondPartnerRequest', args: { tid: req.tid, fromId: req.senderId || req.fromId, decision: 'REJECT' } });
        case 'partners/withdraw': return await act({ token: req.token, name: 'withdrawPartnerRequest', args: { tid: req.tid, toId: req.receiverId || req.toId } });
        case 'partners/assign': return await act({ token: req.token, name: 'addPair', args: { tid: req.tid, a: req.playerA || req.a, b: req.playerB || req.b } });
        case 'partners/reset': return await act({ token: req.token, name: 'resetPartner', args: { tid: req.tid, playerId: req.playerId } });
        case 'partner/respond': return await act({ token: req.token, name: 'respondPartnerRequest', args: { tid: req.tid, fromId: req.fromId, decision: req.decision } });
        case 'whatsapp/status': return await whatsapp(req, 'status');
        case 'whatsapp/settings': return await whatsapp(req, 'settings');
        case 'whatsapp/test': return await whatsapp(req, 'test');
        case 'whatsapp/logs': return await whatsapp(req, 'logs');
        case 'whatsapp/failed': return await whatsapp(req, 'failed');
        case 'whatsapp/audit': return await whatsapp(req, 'audit');
        case 'whatsapp/retry': return await whatsapp(req, 'retry');
        case 'whatsapp/process': return await whatsapp(req, 'process');
        case 'whatsapp/tick': return await whatsapp(req, 'tick');
        case 'whatsapp/prefs': return await whatsapp(req, 'prefs');
        case 'whatsapp/prefs/set': return await whatsapp(req, 'prefs/set');
        default: {
          const a = String(req.action || '');
          if (a.indexOf('events/') === 0) return await events.handle(req);
          if (a.indexOf('market/') === 0) return await market.handle(req);
          if (a.indexOf('privacy/') === 0) return await privacy.handle(req);
          return fail('Unknown action.');
        }
      }
    } catch (e) {
      return fail(String((e && e.message) || e));
    }
  }

  return { handle, readState, persist };
}
