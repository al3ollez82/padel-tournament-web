// Social Media Manager server (26bg-1, phase 2: access control). Runs in the Supabase Edge Function "smm" (index.ts) and in Node tests.
// One POST endpoint, body { action, token, ...args }, like the "api" function, but every reply carries a real HTTP status:
//   200 ok, 401 not signed in (body.auth = true, so the browser refreshes its token once), 403 role not allowed,
//   404 unknown action, 422 bad input. The browser never decides access: every action is checked here.
// Roles come from players.role (the same column the rest of the app uses):
//   admin      everything, including organizer access, Instagram connection and settings
//   organizer  the module, unless an admin switched that organizer off (smm_access.enabled = false)
//   player     nothing (group organizers and knockout recorders are players with a scoring job: nothing either)

export const ROLE = { ORG: 'ORG', ADMIN: 'ADMIN', PUBLIC: 'PUBLIC' };

/** Every action and who may call it. An action that is not listed here does not exist (404), so nothing is open by accident. */
export const PERMISSIONS = {
  'ping': ROLE.PUBLIC,
  'smm/me': ROLE.ORG,
  'settings/get': ROLE.ORG,
  'settings/access': ROLE.ADMIN,
  'settings/access/set': ROLE.ADMIN,
  'dashboard': ROLE.ORG,                // v26bh: phase 3
  'events/search': ROLE.ORG,
  'campaigns/list': ROLE.ORG,
  'campaigns/get': ROLE.ORG,
  'campaigns/create': ROLE.ORG,
  'campaigns/update': ROLE.ORG,
  'campaigns/archive': ROLE.ORG,
};

/** Campaign kinds: what the campaign is about and which existing record it links to. */
export const KINDS = ['TOURNAMENT', 'LEAGUE', 'LEAGUE_DAY', 'TRAINING', 'COMMUNITY'];
const TITLE_MAX = 120, NOTES_MAX = 2000;
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(new Date(String(v) + 'T00:00:00Z').getTime());

/** The nine pages of the module, in menu order: [route part, label]. Shared with the browser through smm/me. */
export const PAGES = [
  ['dashboard', 'Dashboard'], ['campaigns', 'Campaigns'], ['media', 'Media Library'], ['post', 'Post Studio'], ['reel', 'Reel Studio'],
  ['stories', 'Stories & Highlights'], ['approvals', 'Approval Centre'], ['history', 'Publishing History'], ['settings', 'Settings'],
];

export function makeSmmApi({ db, auth, engine: E }) {
  const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
  const reply = (status, body) => ({ status, body });
  const ok = (o) => reply(200, Object.assign({ ok: true }, o || {}));
  const unauth = () => reply(401, { ok: false, error: 'Please sign in again.', auth: true });
  const forbidden = (why) => reply(403, { ok: false, error: why || 'You do not have access to the Social Media Manager.', forbidden: true });
  const invalid = (why) => reply(422, { ok: false, error: why });

  /** Who is asking: Supabase Auth proves the user, players.role says what they are. Read fresh on every call, like the api function. */
  async function whoIs(token) {
    const authId = token ? await auth.userFromToken(String(token)) : null;
    if (!authId) return null;
    const p = must(await db.from('players').select('id,role,blocked,is_approved,approval_status').eq('authId', authId).maybeSingle());
    if (!p) return null;
    const role = p.role || 'player';
    if (E.accessMessage({ ...p, role })) return null;          // blocked, pending or rejected: the session does not work
    return { userId: p.id, role };
  }

  async function organizerEnabled(playerId) {
    const row = must(await db.from('smm_access').select('player_id,enabled').eq('player_id', playerId).maybeSingle());
    return !row || row.enabled !== false;
  }

  /** The single guard every action passes through. Returns { who } or { stop: reply }. */
  async function guard(req, need) {
    if (need === ROLE.PUBLIC) return { who: null };
    const who = await whoIs(req.token);
    if (!who) return { stop: unauth() };
    if (who.role === 'admin') return { who };
    if (need === ROLE.ADMIN) return { stop: forbidden('Only an admin can do this.') };
    if (who.role !== 'organizer') return { stop: forbidden() };
    if (!(await organizerEnabled(who.userId))) return { stop: forbidden('An admin has switched off your access to the Social Media Manager.') };
    return { who };
  }

  // ------------------------------------------------------------ v26bh: campaigns
  const nameOf = (p) => (p ? `${p.firstName || ''} ${p.lastName || ''}`.trim() : '');
  async function tournamentRow(id) { return id ? must(await db.from('tournaments').select('id,name,date,category,status,isTestTournament').eq('id', String(id)).maybeSingle()) : null; }
  async function leagueRow(id) { return id ? must(await db.from('leagues').select('id,name,season,startDate,status').eq('id', String(id)).maybeSingle()) : null; }
  async function leagueDays(leagueId) {
    const weeks = must(await db.from('leagueWeeks').select('date,weekNo').eq('leagueId', leagueId));
    const by = new Map(); for (const w of weeks) if (w.date && !by.has(w.date)) by.set(w.date, w.weekNo);
    return [...by.entries()].map(([date, weekNo]) => ({ date, weekNo })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  /**
   * Checks a campaign as it would be saved and fills what the linked event already knows (title, date).
   * Linked events must exist and must not be test tournaments; a league day must be a real day of that league.
   * Returns { row } or { error }.
   */
  async function checkCampaign(f) {
    const kind = String(f.kind || '');
    if (KINDS.indexOf(kind) < 0) return { error: 'Choose what the campaign is about.' };
    let title = String(f.title == null ? '' : f.title).trim(), date = String(f.event_date || f.eventDate || '').trim();
    const notes = String(f.notes == null ? '' : f.notes).trim();
    if (title.length > TITLE_MAX) return { error: `Keep the title under ${TITLE_MAX} characters.` };
    if (notes.length > NOTES_MAX) return { error: `Keep the notes under ${NOTES_MAX} characters.` };
    if (date && !isDate(date)) return { error: 'Use a date like 2026-12-31.' };
    const row = { kind, tournament_id: null, league_id: null };
    if (kind === 'TOURNAMENT') {
      const t = await tournamentRow(f.tournament_id || f.tournamentId);
      if (!t) return { error: 'Choose the tournament.' };
      if (t.isTestTournament) return { error: 'Test tournaments cannot have a campaign.' };
      row.tournament_id = t.id; title = title || t.name; date = date || (isDate(t.date) ? t.date : '');
    } else if (kind === 'LEAGUE' || kind === 'LEAGUE_DAY') {
      const l = await leagueRow(f.league_id || f.leagueId);
      if (!l) return { error: 'Choose the league.' };
      row.league_id = l.id;
      if (kind === 'LEAGUE_DAY') {
        if (!date) return { error: 'Choose the league day.' };
        if (!(await leagueDays(l.id)).some((d) => d.date === date)) return { error: 'That date is not a day of this league.' };
        title = title || `${l.name}, ${date}`;
      } else { title = title || l.name; date = date || (isDate(l.startDate) ? l.startDate : ''); }
    } else {
      if (!title) return { error: 'Give the campaign a title.' };
      if (!date) return { error: 'Give the date of the event.' };
    }
    return { row: Object.assign(row, { title, event_date: date, notes }) };
  }

  /** Adds the linked event's name and the creator's name for the lists. */
  async function decorate(list) {
    const tids = [...new Set(list.map((c) => c.tournament_id).filter(Boolean))], lids = [...new Set(list.map((c) => c.league_id).filter(Boolean))];
    const pids = [...new Set(list.flatMap((c) => [c.created_by, c.updated_by]).filter(Boolean))];
    const ts = tids.length ? must(await db.from('tournaments').select('id,name,date,category').in('id', tids)) : [];
    const ls = lids.length ? must(await db.from('leagues').select('id,name,season').in('id', lids)) : [];
    const ps = pids.length ? must(await db.from('players').select('id,firstName,lastName').in('id', pids)) : [];
    const T = new Map(ts.map((x) => [x.id, x])), L = new Map(ls.map((x) => [x.id, x])), P = new Map(ps.map((x) => [x.id, x]));
    return list.map((c) => ({
      id: c.id, kind: c.kind, title: c.title, eventDate: c.event_date, notes: c.notes, status: c.status,
      tournamentId: c.tournament_id || '', leagueId: c.league_id || '',
      event: c.tournament_id ? (T.get(c.tournament_id) ? { kind: 'tournament', id: c.tournament_id, name: T.get(c.tournament_id).name, date: T.get(c.tournament_id).date, category: T.get(c.tournament_id).category } : null)
        : c.league_id ? (L.get(c.league_id) ? { kind: 'league', id: c.league_id, name: L.get(c.league_id).name, season: L.get(c.league_id).season } : null) : null,
      linkLost: (c.kind === 'TOURNAMENT' && !c.tournament_id) || ((c.kind === 'LEAGUE' || c.kind === 'LEAGUE_DAY') && !c.league_id),
      createdBy: nameOf(P.get(c.created_by)), updatedBy: nameOf(P.get(c.updated_by)), createdAt: c.created_at, updatedAt: c.updated_at,
    }));
  }
  const byNewest = (a, b) => (String(a.updated_at) < String(b.updated_at) ? 1 : String(a.updated_at) > String(b.updated_at) ? -1 : 0);
  async function campaignRow(id) { return id ? must(await db.from('smm_campaigns').select('*').eq('id', String(id)).maybeSingle()) : null; }
  const notFound = () => reply(404, { ok: false, error: 'That campaign does not exist.' });

  async function readSetting(id) {
    const row = must(await db.from('smm_settings').select('id,value').eq('id', id).maybeSingle());
    try { return row ? JSON.parse(row.value || '{}') : {}; } catch (_e) { return {}; }
  }

  const actions = {
    'ping': async () => ok({ module: 'smm' }),
    'smm/me': async (_req, who) => ok({
      userId: who.userId, role: who.role, isAdmin: who.role === 'admin',
      can: { approve: true, publish: true, connectInstagram: who.role === 'admin', manageSettings: who.role === 'admin', manageAccess: who.role === 'admin' },
      pages: PAGES.map(([id, label]) => ({ id, label })),
    }),
    'settings/get': async () => ok({ brand: await readSetting('brand') }),
    'settings/access': async () => {
      const staff = must(await db.from('players').select('id,firstName,lastName,role').in('role', ['organizer', 'admin']));
      const rows = must(await db.from('smm_access').select('player_id,enabled'));
      const off = new Set(rows.filter((r) => r.enabled === false).map((r) => r.player_id));
      const items = staff.map((p) => ({ playerId: p.id, name: `${p.firstName || ''} ${p.lastName || ''}`.trim(), role: p.role, enabled: p.role === 'admin' || !off.has(p.id) }))
        .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'admin' ? -1 : 1));
      return ok({ items });
    },
    'settings/access/set': async (req, who) => {
      const playerId = String(req.playerId || '');
      if (typeof req.enabled !== 'boolean') return invalid('Say whether access is on or off.');
      const p = must(await db.from('players').select('id,role').eq('id', playerId).maybeSingle());
      if (!p) return invalid('No such account.');
      if (p.role === 'admin') return invalid('Admins always have access.');
      if (p.role !== 'organizer') return invalid('Only organizers can be given access.');
      must(await db.from('smm_access').upsert({ player_id: playerId, enabled: req.enabled, updated_at: new Date().toISOString(), updated_by: who.userId }, { onConflict: 'player_id' }));
      return ok({ playerId, enabled: req.enabled });
    },
    // ---- v26bh: dashboard and campaigns. Every admin and organizer with access sees and edits every campaign (they can all approve and publish).
    'dashboard': async () => {
      const all = must(await db.from('smm_campaigns').select('*'));
      const active = all.filter((c) => c.status === 'ACTIVE');
      const byKind = Object.fromEntries(KINDS.map((k) => [k, active.filter((c) => c.kind === k).length]));
      return ok({
        campaigns: { active: active.length, archived: all.length - active.length, byKind },
        recent: await decorate(active.sort(byNewest).slice(0, 5)),
        instagram: { connected: false },                   // phase 8
        approvals: { waiting: 0 },                         // phase 7
      });
    },
    'events/search': async (req) => {
      const q = String(req.q || '').trim().toLowerCase();
      const hit = (name) => !q || String(name || '').toLowerCase().indexOf(q) >= 0;
      const ts = must(await db.from('tournaments').select('id,name,date,category,status,isTestTournament'))
        .filter((t) => !t.isTestTournament && hit(t.name)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 40)
        .map((t) => ({ id: t.id, name: t.name, date: t.date, category: t.category, status: t.status }));
      const ls = must(await db.from('leagues').select('id,name,season,startDate,status')).filter((l) => hit(l.name))
        .sort((a, b) => (a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0)).slice(0, 20);
      const leagues = [];
      for (const l of ls) leagues.push({ id: l.id, name: l.name, season: l.season, startDate: l.startDate, status: l.status, days: await leagueDays(l.id) });
      return ok({ tournaments: ts, leagues });
    },
    'campaigns/list': async (req) => {
      const status = ['ACTIVE', 'ARCHIVED', 'ALL'].indexOf(String(req.status || '')) >= 0 ? String(req.status) : 'ACTIVE';
      const kind = KINDS.indexOf(String(req.kind || '')) >= 0 ? String(req.kind) : '';
      const q = String(req.q || '').trim().toLowerCase();
      const rows = must(await db.from('smm_campaigns').select('*'))
        .filter((c) => (status === 'ALL' || c.status === status) && (!kind || c.kind === kind) && (!q || c.title.toLowerCase().indexOf(q) >= 0))
        .sort(byNewest);
      return ok({ items: await decorate(rows.slice(0, 200)), total: rows.length });
    },
    'campaigns/get': async (req) => {
      const c = await campaignRow(req.id);
      if (!c) return notFound();
      const [item] = await decorate([c]);
      if (c.league_id) item.leagueDays = await leagueDays(c.league_id);
      return ok({ campaign: item });
    },
    'campaigns/create': async (req, who) => {
      const chk = await checkCampaign(req.fields || req);
      if (chk.error) return invalid(chk.error);
      const at = new Date().toISOString();
      const row = Object.assign({ id: 'cmp_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12), status: 'ACTIVE', created_by: who.userId, updated_by: who.userId, created_at: at, updated_at: at }, chk.row);
      must(await db.from('smm_campaigns').insert(row));
      return ok({ campaign: (await decorate([row]))[0] });
    },
    'campaigns/update': async (req, who) => {
      const c = await campaignRow(req.id);
      if (!c) return notFound();
      const f = req.fields || {};
      if (f.kind && f.kind !== c.kind) return invalid('The kind of a campaign cannot be changed. Create a new campaign instead.');
      const merged = {
        kind: c.kind, tournament_id: 'tournamentId' in f ? f.tournamentId : c.tournament_id, league_id: 'leagueId' in f ? f.leagueId : c.league_id,
        title: 'title' in f ? f.title : c.title, event_date: 'eventDate' in f ? f.eventDate : c.event_date, notes: 'notes' in f ? f.notes : c.notes,
      };
      const chk = await checkCampaign(merged);
      if (chk.error) return invalid(chk.error);
      const set = Object.assign({}, chk.row, { updated_by: who.userId, updated_at: new Date().toISOString() });
      must(await db.from('smm_campaigns').update(set).eq('id', c.id));
      return ok({ campaign: (await decorate([Object.assign({}, c, set)]))[0] });
    },
    'campaigns/archive': async (req, who) => {
      const c = await campaignRow(req.id);
      if (!c) return notFound();
      if (typeof req.archived !== 'boolean') return invalid('Say whether to archive or restore the campaign.');
      const set = { status: req.archived ? 'ARCHIVED' : 'ACTIVE', updated_by: who.userId, updated_at: new Date().toISOString() };
      must(await db.from('smm_campaigns').update(set).eq('id', c.id));
      return ok({ id: c.id, status: set.status });
    },
  };

  async function handle(req) {
    req = req && typeof req === 'object' ? req : {};
    const name = String(req.action || '');
    const need = Object.prototype.hasOwnProperty.call(PERMISSIONS, name) ? PERMISSIONS[name] : null;
    if (!need || !actions[name]) return reply(404, { ok: false, error: 'Unknown action.' });
    try {
      const g = await guard(req, need);
      if (g.stop) return g.stop;
      return await actions[name](req, g.who);
    } catch (e) {
      return reply(500, { ok: false, error: 'Server error: ' + String((e && e.message) || e).slice(0, 200) });
    }
  }

  return { handle, whoIs, guard };
}
