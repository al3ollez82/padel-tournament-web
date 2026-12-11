// events/service.js - the Events module's server routes (26br-1, phase 2 of the AI Events plan), inside the "api" edge function.
// Every route is listed in ROUTES with who may call it; anything else under events/ does not exist. The browser never decides
// access: each call is checked here against players.role (whoIs) and the admin's per-organizer switch (event_access).
// Replies follow the api convention: { ok: true, ... } or { ok: false, error }.
//
//   events/meta                    labels, choices and what this person may do                 admin, organizer with access
//   events/list   { scope, q }     All / Upcoming / Active / Completed / History                 admin (all), organizer (events they manage)
//   events/get    { id }           one event with players, staff, updates, recent activity       manager
//   events/create { fields, key }  a new Draft (key = one per form: a double click creates one)  admin, organizer with access
//   events/update { id, version, fields }                                                        manager, until completed or cancelled
//   events/status { id, change, reason }  submit | return | publish | start | complete | cancel  see model.TRANSITIONS
//   events/delete { id }           Draft or Cancelled only                                       admin
//   events/staff/set { id, playerIds }                                                           admin
//   events/access/list, events/access/set { playerId, enabled }                                  admin
//   events/audit  { id }           the activity log                                              manager
//   events/mine                    the published events the signed-in player is enrolled in      anyone signed in

import * as M from './model.js';

const AUDIT_LIMIT = 200;

export function makeEvents({ db, E, whoIs, saveImage = null, act = null, now = () => new Date() }) {
  const ok = (o) => Object.assign({ ok: true }, o || {});
  const fail = (error, extra) => Object.assign({ ok: false, error }, extra || {});
  const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
  const rid = (p) => p + '_' + globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const rpc = async (fn, args) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) { const m = String(error.message || error); throw Object.assign(new Error(m.replace(/^.*?events_(commit|delete): /, '')), { user: /events_(commit|delete): /.test(m) }); }
    return data;
  };

  async function accessOf(who) {
    if (who.role === 'admin') return true;
    if (who.role !== 'organizer') return false;
    const r = must(await db.from('event_access').select('enabled').eq('player_id', who.userId).maybeSingle());
    return !r || r.enabled !== false;
  }
  async function staffOf(id) { return must(await db.from('event_staff').select('player_id,role,added_at').eq('event_id', id)); }
  const managesWith = (e, who, staff) => e.organizer_id === who.userId || e.created_by === who.userId || staff.some((s) => s.player_id === who.userId);
  async function loadEvent(id) { return id ? must(await db.from('events').select('*').eq('id', String(id)).maybeSingle()) : null; }
  async function audit(who, eventId, action, detail, importId) {
    must(await db.from('event_audit').insert({ event_id: eventId || '', import_id: importId || '', actor_id: who.userId, actor_role: who.role, action, detail: detail || {} }));
  }
  async function playersByIds(ids) {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map();
    const rows = must(await db.from('players').select('id,firstName,lastName,username,role,photoUrl').in('id', list));
    return new Map(rows.map((p) => [p.id, p]));
  }
  const nameOf = (p) => (p ? (String(p.firstName || '') + ' ' + String(p.lastName || '')).trim() || p.username : '');

  /** Checks that go to the database: courts and organizer must exist. */
  async function checkRefs(row) {
    const errors = [];
    if (row.court_ids && row.court_ids.length) {
      const found = must(await db.from('courts').select('id').in('id', row.court_ids)).map((c) => c.id);
      const missing = row.court_ids.filter((c) => !found.includes(c));
      if (missing.length) errors.push({ field: 'courtIds', message: 'Unknown court: ' + missing.join(', ') + '.' });
    }
    if (row.organizer_id) {
      const p = must(await db.from('players').select('id,role').eq('id', row.organizer_id).maybeSingle());
      if (!p || !['organizer', 'admin'].includes(p.role)) errors.push({ field: 'organizerId', message: 'The organizer must be an organizer or admin account.' });
    }
    return errors;
  }
  async function storeImage(row) {
    if (!row.image_url || !/^data:image\//.test(row.image_url)) return null;
    const err = E.validateImageUrl(row.image_url, 'event');
    if (err) return err;
    if (!saveImage) return 'Pictures cannot be uploaded on this server.';
    row.image_url = await saveImage(row.image_url, 'tournament');
    return null;
  }
  const invalid = (errors) => fail(errors[0].message + (errors.length > 1 ? ' (+' + (errors.length - 1) + ' more)' : ''), { errors });

  // ------------------------------------------------------------ routes
  const R = {};
  R['events/meta'] = async (req, who, access) => ok({
    formats: M.FORMATS.map((k) => ({ key: k, label: M.FORMAT_LABEL[k] })), categories: M.CATEGORIES.map((k) => ({ key: k, label: M.CATEGORY_LABEL[k] })),
    statuses: M.STATUSES.map((k) => ({ key: k, label: M.STATUS_LABEL[k] })), scopes: M.SCOPES.map((k) => ({ key: k, label: M.SCOPE_LABEL[k] })),
    fields: M.FIELD_LABEL, tabs: M.TAB_LABEL, canCreate: access, isAdmin: who.role === 'admin', today: M.dubaiToday(now()),
    courts: must(await db.from('courts').select('id,name,isActive')).filter((c) => c.isActive !== false).map((c) => ({ id: c.id, name: c.name })),
    organizers: must(await db.from('players').select('id,firstName,lastName,username,role').in('role', ['organizer', 'admin'])).map((p) => ({ id: p.id, name: nameOf(p), role: p.role })).sort((a, b) => a.name.localeCompare(b.name)),
  });

  R['events/list'] = async (req, who) => {
    const scope = M.SCOPES.includes(req.scope) ? req.scope : 'all', today = M.dubaiToday(now()), q = String(req.q || '').trim().toLowerCase().slice(0, 80);
    let rows = must(await db.from('events').select('*').order('event_date'));
    if (who.role !== 'admin') {
      const mine = new Set(must(await db.from('event_staff').select('event_id').eq('player_id', who.userId)).map((s) => s.event_id));
      rows = rows.filter((e) => e.organizer_id === who.userId || e.created_by === who.userId || mine.has(e.id));
    }
    const counts = Object.fromEntries(M.SCOPES.map((s) => [s, rows.filter((e) => M.inScope(e, s, today)).length]));
    rows = rows.filter((e) => M.inScope(e, scope, today) && (!q || (e.name + ' ' + e.code + ' ' + e.venue).toLowerCase().includes(q)));
    const enrolled = rows.length ? must(await db.from('event_players').select('event_id,status').in('event_id', rows.map((e) => e.id))) : [];
    const orgs = await playersByIds(rows.map((e) => e.organizer_id));
    rows.sort((a, b) => (scope === 'history' || scope === 'completed' ? -1 : 1) * String(a.event_date || '9999').localeCompare(String(b.event_date || '9999')) || a.name.localeCompare(b.name));
    return ok({ scope, counts, today, events: rows.map((e) => Object.assign(M.eventOut(e), {
      phase: M.phaseOf(e, today), organizerName: nameOf(orgs.get(e.organizer_id)),
      enrolledCount: enrolled.filter((x) => x.event_id === e.id && x.status === 'ENROLLED').length,
      unresolvedCount: enrolled.filter((x) => x.event_id === e.id && x.status === 'UNRESOLVED').length,
    })) });
  };

  R['events/get'] = async (req, who, access, e, staff) => {
    const today = M.dubaiToday(now());
    const [players, updates, log] = await Promise.all([
      db.from('event_players').select('*').eq('event_id', e.id).then(must),
      db.from('event_updates').select('*').eq('event_id', e.id).order('at', { ascending: false }).then(must),
      db.from('event_audit').select('*').eq('event_id', e.id).order('seq', { ascending: false }).limit(30).then(must),
    ]);
    const people = await playersByIds([e.organizer_id, e.created_by, e.published_by].concat(players.map((p) => p.player_id), staff.map((s) => s.player_id), log.map((a) => a.actor_id)));
    let tournament = null;
    if (e.tournament_id) {
      const t = must(await db.from('tournaments').select('id,name,type,stage,status,isDraft').eq('id', e.tournament_id).maybeSingle());
      if (t) tournament = { id: t.id, name: t.name, type: t.type, stage: t.stage, status: t.status, isDraft: !!t.isDraft };
    }
    const manages = managesWith(e, who, staff);
    return ok({
      event: Object.assign(M.eventOut(e), { phase: M.phaseOf(e, today), organizerName: nameOf(people.get(e.organizer_id)), createdByName: nameOf(people.get(e.created_by)), publishedByName: nameOf(people.get(e.published_by)) }),
      players: players.map((p) => ({ id: p.id, playerId: p.player_id || '', name: nameOf(people.get(p.player_id)), sourceName: p.source_name, status: p.status, matchKind: p.match_kind, group: p.group_name, teamId: p.team_id, squadId: p.squad_id, ranking: p.ranking, level: p.level }))
        .sort((a, b) => (a.status === 'UNRESOLVED') - (b.status === 'UNRESOLVED') || (a.name || a.sourceName).localeCompare(b.name || b.sourceName)),
      staff: staff.map((s) => ({ playerId: s.player_id, name: nameOf(people.get(s.player_id)), role: s.role })),
      updates: updates.map((u) => ({ id: u.id, title: u.title, body: u.body, at: u.at, by: u.by_id })),
      activity: log.map((a) => ({ seq: a.seq, action: a.action, at: a.at, actor: nameOf(people.get(a.actor_id)) || a.actor_id, detail: a.detail })),
      tournament,
      can: { edit: M.editable(e), delete: who.role === 'admin' && M.deletable(e), staff: who.role === 'admin', transitions: M.allowedTransitions(e, who.role, access, manages) },
    });
  };

  R['events/create'] = async (req, who) => {
    const { row, errors } = M.cleanEventFields(req.fields);
    const all = errors.concat(await checkRefs(row));
    if (all.length) return invalid(all);
    const imgErr = await storeImage(row); if (imgErr) return fail(imgErr);
    if (!row.organizer_id) row.organizer_id = who.userId;
    const key = String(req.key || '').trim().slice(0, 80) || rid('key');
    const id = rid('ev');
    const res = await rpc('events_commit', { p: { commitKey: who.userId + ':' + key, actorId: who.userId, actorRole: who.role, event: Object.assign({ id }, row),
      audit: [{ action: 'EVENT_CREATED', detail: { via: 'form', name: row.name } }] } });
    const e = await loadEvent(res.eventId);
    return ok({ event: M.eventOut(e), duplicate: !!res.duplicate });
  };

  R['events/update'] = async (req, who, access, e) => {
    if (!M.editable(e)) return fail('A ' + M.STATUS_LABEL[e.status].toLowerCase() + ' event cannot be edited.');
    const version = Number(req.version);
    if (!Number.isInteger(version)) return fail('Reload the event and try again.');
    const { row, errors } = M.cleanEventFields(req.fields, { partial: true, current: e });
    const all = errors.concat(await checkRefs(row));
    if (all.length) return invalid(all);
    const imgErr = await storeImage(row); if (imgErr) return fail(imgErr);
    const changes = M.diffRow(e, row);
    if (!Object.keys(changes).length) return ok({ event: M.eventOut(e), unchanged: true });
    const set = Object.assign({}, row, { version: version + 1, updated_by: who.userId, updated_at: now().toISOString() });
    const done = must(await db.from('events').update(set).eq('id', e.id).eq('version', version).select('id'));
    if (!done || !done.length) return fail('Someone else changed this event a moment ago. Reload it and make your change again.', { conflict: true });
    await audit(who, e.id, 'EVENT_UPDATED', { changes });
    return ok({ event: M.eventOut(await loadEvent(e.id)), changes });
  };

  R['events/status'] = async (req, who, access, e, staff) => {
    const change = String(req.change || ''), t = M.TRANSITIONS[change];
    const err = M.transitionError(change, e, who.role, access, managesWith(e, who, staff));
    if (err) return fail(err);
    const at = now().toISOString(), reason = String(req.reason || '').trim().slice(0, 500);
    if (change === 'cancel' && !reason) return fail('Say why the event is cancelled. Players will see the reason.');
    const set = { status: t.to, version: e.version + 1, updated_by: who.userId, updated_at: at };
    if (change === 'submit') Object.assign(set, { submitted_by: who.userId, submitted_at: at });
    if (change === 'publish') Object.assign(set, { published_by: who.userId, published_at: at });
    if (change === 'complete') set.completed_at = at;
    if (change === 'cancel') Object.assign(set, { cancelled_by: who.userId, cancelled_at: at, cancel_reason: reason });
    // the backing tournament follows: publish makes it visible; cancel cancels a published one (a draft simply stays hidden)
    if (e.tournament_id && change === 'cancel' && act && req.token) {
      const t0 = must(await db.from('tournaments').select('id,isDraft,status').eq('id', e.tournament_id).maybeSingle());
      if (t0 && !t0.isDraft && t0.status === 'active') { const r = await act({ token: req.token, name: 'cancelTournament', args: { tid: t0.id } }); if (!r.ok) return fail('The event was not cancelled: ' + r.error); }
    }
    const done = must(await db.from('events').update(set).eq('id', e.id).eq('version', e.version).select('id'));
    if (!done || !done.length) return fail('Someone else changed this event a moment ago. Reload it and try again.', { conflict: true });
    if (e.tournament_id && change === 'publish') must(await db.from('tournaments').update({ isDraft: false }).eq('id', e.tournament_id));      // after the status is saved, so a refused change never shows the tournament
    await audit(who, e.id, t.audit, { from: e.status, to: t.to, reason: reason || undefined });
    return ok({ event: M.eventOut(await loadEvent(e.id)) });
  };

  R['events/delete'] = async (req, who, access, e) => {
    if (!M.deletable(e)) return fail('Only a draft or cancelled event can be deleted. Cancel it first.');
    await rpc('events_delete', { p_id: e.id, p_actor: who.userId, p_role: who.role });
    return ok({ deleted: e.id });
  };

  R['events/staff/set'] = async (req, who, access, e) => {
    const ids = [...new Set((Array.isArray(req.playerIds) ? req.playerIds : []).map((x) => String(x).slice(0, 60)).filter(Boolean))].slice(0, 20);
    const found = ids.length ? must(await db.from('players').select('id,role').in('id', ids)) : [];
    const badIds = ids.filter((id) => !found.some((p) => p.id === id && ['organizer', 'admin'].includes(p.role)));
    if (badIds.length) return fail('Only organizer or admin accounts can manage an event.');
    const before = (await staffOf(e.id)).map((s) => s.player_id);
    must(await db.from('event_staff').delete().eq('event_id', e.id));
    if (ids.length) must(await db.from('event_staff').insert(ids.map((pid) => ({ event_id: e.id, player_id: pid, role: 'MANAGER', added_by: who.userId }))));
    await audit(who, e.id, 'STAFF_CHANGED', { from: before, to: ids });
    return ok({ staff: ids });
  };

  R['events/access/list'] = async () => {
    const orgs = must(await db.from('players').select('id,firstName,lastName,username,role').eq('role', 'organizer'));
    const rows = must(await db.from('event_access').select('*'));
    return ok({ organizers: orgs.map((p) => { const a = rows.find((r) => r.player_id === p.id); return { playerId: p.id, name: nameOf(p), enabled: !a || a.enabled !== false, changedAt: a ? a.changed_at : null }; }).sort((a, b) => a.name.localeCompare(b.name)) });
  };
  R['events/access/set'] = async (req, who) => {
    const pid = String(req.playerId || ''), enabled = req.enabled !== false && req.enabled !== 'false';
    const p = must(await db.from('players').select('id,role').eq('id', pid).maybeSingle());
    if (!p || p.role !== 'organizer') return fail('Choose an organizer account.');
    must(await db.from('event_access').upsert({ player_id: pid, enabled, changed_by: who.userId, changed_at: now().toISOString() }, { onConflict: 'player_id' }));
    await audit(who, '', 'ACCESS_CHANGED', { playerId: pid, enabled });
    return ok({ playerId: pid, enabled });
  };

  R['events/audit'] = async (req, who, access, e) => {
    const log = must(await db.from('event_audit').select('*').eq('event_id', e.id).order('seq', { ascending: false }).limit(AUDIT_LIMIT));
    const people = await playersByIds(log.map((a) => a.actor_id));
    return ok({ activity: log.map((a) => ({ seq: a.seq, action: a.action, at: a.at, actor: nameOf(people.get(a.actor_id)) || a.actor_id, role: a.actor_role, detail: a.detail })) });
  };

  R['events/mine'] = async (req, who) => {
    const mine = must(await db.from('event_players').select('event_id,group_name,team_id,ranking').eq('player_id', who.userId).eq('status', 'ENROLLED'));
    if (!mine.length) return ok({ events: [] });
    const rows = must(await db.from('events').select('*').in('id', mine.map((m) => m.event_id))).filter((e) => ['PUBLISHED', 'ACTIVE', 'COMPLETED'].includes(e.status) && !e.is_test);
    const today = M.dubaiToday(now());
    return ok({ events: rows.map((e) => { const me = mine.find((m) => m.event_id === e.id); return { id: e.id, code: e.code, name: e.name, format: e.format, formatLabel: M.FORMAT_LABEL[e.format], category: e.category, categoryLabel: M.CATEGORY_LABEL[e.category], eventDate: e.event_date, startTime: e.start_time, endTime: e.end_time, venue: e.venue, imageUrl: e.image_url, status: e.status, statusLabel: M.STATUS_LABEL[e.status], phase: M.phaseOf(e, today), group: me.group_name, ranking: me.ranking }; })
      .sort((a, b) => String(a.eventDate).localeCompare(String(b.eventDate))) });
  };

  // who may call what: ANY signed-in, MODULE (admin or organizer with access), MANAGER (of the event in req.id), ADMIN, ADMIN_EVENT (admin, needs the event)
  const ROUTES = {
    'events/meta': 'MODULE', 'events/list': 'MODULE', 'events/create': 'MODULE', 'events/access/list': 'ADMIN', 'events/access/set': 'ADMIN',
    'events/get': 'MANAGER', 'events/update': 'MANAGER', 'events/status': 'MANAGER', 'events/audit': 'MANAGER',
    'events/delete': 'ADMIN_EVENT', 'events/staff/set': 'ADMIN_EVENT', 'events/mine': 'ANY',
  };

  async function handle(req) {
    const name = String(req.action || '');
    const need = Object.prototype.hasOwnProperty.call(ROUTES, name) ? ROUTES[name] : null;
    if (!need) return fail('Unknown action.');
    try {
      const who = await whoIs(req.token);
      if (!who) return fail('Please sign in again.', { auth: true });
      if (need === 'ANY') return await R[name](req, who);
      const access = await accessOf(who);
      if (need === 'ADMIN' || need === 'ADMIN_EVENT') { if (who.role !== 'admin') return fail('Only an admin can do this.', { forbidden: true }); }
      else if (!M.canUseModule(who.role, access)) return fail(who.role === 'organizer' ? 'An admin has switched off Events for your account.' : 'Events are for admins and organizers.', { forbidden: true });
      if (need === 'MODULE' || need === 'ADMIN') return await R[name](req, who, access);
      const e = await loadEvent(req.id);
      if (!e) return fail('Event not found.', { notFound: true });
      const staff = await staffOf(e.id);
      if (!M.canManage(who.role, access, managesWith(e, who, staff))) return fail('You do not manage this event.', { forbidden: true });
      return await R[name](req, who, access, e, staff);
    } catch (e) {
      if (e && e.user) return fail(e.message.charAt(0).toUpperCase() + e.message.slice(1) + (/[.!?]$/.test(e.message) ? '' : '.'));
      return fail('Server error: ' + String((e && e.message) || e).slice(0, 200));
    }
  }

  return { handle, ROUTES };
}
