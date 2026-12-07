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
};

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
