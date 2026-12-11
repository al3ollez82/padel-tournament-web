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
//   events/mine/get { id }         26bx: one of them, as that player sees it: their group, partner, ranking, matches,
//                                  opponents, times, courts, results, group standings, squad, announcements     the enrolled player
// 26bs-1 (phase 3), the AI importer:
//   events/analyze { text, source: MD|PASTE, fileName }  checks the document, asks the AI, keeps an import   admin, organizer with access
//   events/import/list             the recent imports (an organizer sees their own)                            admin, organizer with access
//   events/import/get { importId } one import: document, extracted draft, report                               its author, admin
//   events/import/discard { importId }                                                                         its author, admin
// 26bt-1 (phase 4), player matching (events/matching.js; code only, the AI never sees the player list):
//   events/import/resolve { importId, draftHash, refId, playerId | unassign | reset }   one name: use an account, leave it unassigned, undo    its author, admin
//   events/import/rematch { importId, draftHash, isTest }   match again (test event: test players only); the admin's decisions stay            its author, admin
//   events/import/search  { importId, q }   approved, active accounts to pick from (name, username, level only)                               its author, admin
// 26bu-1 (phase 5), the event structure (events/structure.js):
//   events/import/structure { importId }    groups, rankings, teams, squads, matches, times and courts as the app will store them, with problems  its author, admin
//   events/import/court { importId, draftHash, name, courtId }   which app court a court name in the document means ('' = no court)        its author, admin
// 26bv-1 (phase 6), validation and approval (events/validate.js):
//   events/import/validate { importId }      the full preview and the validation report (errors block; warnings must be ticked)     its author, admin
//   events/import/edit { importId, draftHash, event: { fields } | match: { index, date, start, end, court, group, number | remove | restore } }
//                                            a correction by hand; the document text is never changed; audited with before and after   its author, admin
//   events/import/approve { importId, draftHash, acks }   approves the preview as it is now (no errors, every warning ticked); any later
//                                            change to the draft makes the approval out of date. Creating the event is phase 7.             its author, admin
// 26bw-1 (phase 7), create and enrol:
//   events/import/create { importId, draftHash }   the approved preview becomes the event (Draft), its hidden draft tournament, groups,
//                                            teams, matches, courts and the event's players, in one transaction (events_commit, once per
//                                            import). Matched players are enrolled; the rest stay on the unresolved list.              its author, admin
// 26by-1 (phase 9), watching the event and revised documents (events/monitor.js, events/changes.js):
//   events/monitor { id }          the event's problems now (missing assignments, group problems, court and player clashes, missing
//                                  results, incomplete matches, rankings, matches running late) and the recent AI questions     manager
//   events/ask { id, question }    the AI Assistant: answers from the event's own records only; never changes anything; audited  manager
//   events/analyze { eventId, text, ... }  a revised document for an existing event: an import of kind UPDATE                    manager of that event
//   events/import/changes { importId }     every difference between the revised document and the event, each to accept or reject  its author, admin
//   events/import/apply { importId, draftHash, version, accept[], reject[] }   writes only the accepted changes, in one transaction
//                                  (events_apply); a played match is never changed; a published event needs an admin          its author, admin
// 26bz-1 (phase 10), notifications through the existing WhatsApp NotificationService (events/notify.js, event "event_update"):
//   publishing messages every enrolled player once; applying a revised document to a published or active event messages each
//   affected player once (their lines only); events/announce { id, title, body, audience } posts an announcement (manager)
//   and messages its players when the event is published. A test, draft or pending event never messages anyone.
//   events/health                  the setup check after a deploy: tables, SQL functions, AI, WhatsApp              admin

import * as M from './model.js';
import * as I from './importer.js';
import * as P from './matching.js';
import * as T from './structure.js';
import * as V from './validate.js';
import * as Mon from './monitor.js';
import * as C from './changes.js';
import * as N from './notify.js';

const AUDIT_LIMIT = 200;
const ASK_MAX = 500;

export function makeEvents({ db, E, whoIs, saveImage = null, act = null, ai = null, aiPerHour = 40, askPerHour = 60, now = () => new Date(), readState = null, notify = null, defer = null }) {
  const ok = (o) => Object.assign({ ok: true }, o || {});
  const fail = (error, extra) => Object.assign({ ok: false, error }, extra || {});
  const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
  const rid = (p) => p + '_' + globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const rpc = async (fn, args) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) { const m = String(error.message || error); throw Object.assign(new Error(m.replace(/^.*?events_(commit|delete|apply): /, '')), { user: /events_(commit|delete|apply): /.test(m) }); }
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
  // 26bz: queue WhatsApp messages (dedupe keys make each one once-only) and send them after the reply. Never fails the action.
  const LOUD = ['PUBLISHED', 'ACTIVE'];
  const fmt = { day: (d) => E.longDay(d), time: (t) => E.timeLabel(t) };
  async function tell(e, list, who) {
    const res = { queued: 0, duplicates: 0, skipped: 0 };
    if (!notify || !list.length || !e || e.is_test || !LOUD.includes(e.status)) return res;
    try {
      const rows = must(await db.from('players').select('id,firstName,phone,is_test_player').in('id', [...new Set(list.map((x) => x.playerId))]));
      const b = notify.batch({ actorId: who.userId });
      for (const x of list) { const p = rows.find((y) => y.id === x.playerId); if (p) b.sendEventUpdate(p, x.data, { key: x.key, related: e.id }); }
      const q = await b.flush();
      Object.assign(res, { queued: q.queued.length, duplicates: q.duplicates, skipped: q.ignored });
      if (q.queued.length) {
        const job = notify.processQueue({ ids: q.queued, limit: Math.min(60, q.queued.length) }).catch((err) => { try { console.error('events notify: ' + ((err && err.message) || err)); } catch (_e) { /* no console */ } });
        if (defer) defer(job); else await job;
      }
    } catch (err) { try { console.error('events notify: ' + ((err && err.message) || err)); } catch (_e) { /* no console */ } }
    return res;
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
    const after = await loadEvent(e.id);
    let notified = null;
    if (change === 'publish') {      // 26bz: every enrolled player hears once that they are in the event
      const { L } = await liveOf(after);
      const eps = must(await db.from('event_players').select('*').eq('event_id', e.id));
      notified = await tell(after, N.published(L, eps, fmt), who);
    }
    return ok({ event: M.eventOut(after), notified });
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
    const rows = must(await db.from('events').select('*').in('id', mine.map((m) => m.event_id))).filter((e) => (['PUBLISHED', 'ACTIVE', 'COMPLETED'].includes(e.status) || (e.status === 'CANCELLED' && e.published_at)) && !e.is_test);      // 26bx: a published event that was cancelled stays, marked
    const today = M.dubaiToday(now());
    return ok({ events: rows.map((e) => { const me = mine.find((m) => m.event_id === e.id); return { id: e.id, code: e.code, name: e.name, format: e.format, formatLabel: M.FORMAT_LABEL[e.format], category: e.category, categoryLabel: M.CATEGORY_LABEL[e.category], eventDate: e.event_date, startTime: e.start_time, endTime: e.end_time, venue: e.venue, imageUrl: e.image_url, status: e.status, statusLabel: M.STATUS_LABEL[e.status], phase: M.phaseOf(e, today), group: me.group_name, ranking: me.ranking }; })
      .sort((a, b) => String(a.eventDate).localeCompare(String(b.eventDate))) });
  };

  // ---- 26bx: the player's own view of one event they are enrolled in (published, active or completed; never a test event).
  // Names only, never contact details; their matches, opponents, times and courts; their group's standings; announcements.
  const SHOWN = ['PUBLISHED', 'ACTIVE', 'COMPLETED'];
  R['events/mine/get'] = async (req, who) => {
    const id = String(req.id || '');
    const me = id ? must(await db.from('event_players').select('*').eq('event_id', id).eq('player_id', who.userId).eq('status', 'ENROLLED').maybeSingle()) : null;
    const e = me ? await loadEvent(id) : null;
    if (!e || !(SHOWN.includes(e.status) || (e.status === 'CANCELLED' && e.published_at)) || e.is_test) return fail('Event not found.', { notFound: true });
    const today = M.dubaiToday(now());
    const [updates, squads, meta] = await Promise.all([
      db.from('event_updates').select('id,title,body,at,audience').eq('event_id', e.id).order('at', { ascending: false }).limit(30).then(must),
      db.from('event_squads').select('*').eq('event_id', e.id).order('sort').then(must),
      db.from('event_match_meta').select('match_id,match_no,end_time').eq('event_id', e.id).then(must),
    ]);
    const s = e.tournament_id && readState ? await readState(['tournaments', 'courts', 'teams', 'groups', 'matches']) : null;
    const t = s ? s.tournaments.find((x) => x.id === e.tournament_id && !x.isDraft) : null;
    const name = (pid) => E.fullName(E.playerById(s || { players: [] }, pid)) || 'Player';
    const names = (ids) => (ids || []).map(name);
    let team = null, group = null, matches = [], standings = [];
    if (t) {
      const amer = E.isAmericano(t);
      const tm = s.teams.find((x) => x.tournamentId === t.id && (x.playerIds || []).includes(who.userId));
      if (tm && !amer) team = { id: tm.id, partners: names(tm.playerIds.filter((p) => p !== who.userId)) };
      const groups = s.groups.filter((g) => g.tournamentId === t.id);
      const g = groups.find((x) => (tm && (x.teamIds || []).includes(tm.id)) || (x.playerIds || []).includes(who.userId));
      if (g) group = { id: g.id, name: g.name };
      const metaOf = new Map(meta.map((x) => [x.match_id, x]));
      const sideIds = (m, side) => {
        if (m[side + 'TeamId']) { const x = s.teams.find((y) => y.id === m[side + 'TeamId']); return x ? x.playerIds : []; }
        return m[side + 'PlayerIds'] || [];
      };
      const groupName = new Map(groups.map((x) => [x.id, x.name]));
      matches = s.matches.filter((m) => m.tournamentId === t.id).map((m) => {
        const home = sideIds(m, 'home'), away = sideIds(m, 'away');
        const mine = home.includes(who.userId) ? 'home' : away.includes(who.userId) ? 'away' : '';
        if (!mine) return null;
        const st = E.matchStatus(m), played = st === 'FINISHED' && E.hasScore(m);
        const my = mine === 'home' ? m.homeScore : m.awayScore, their = mine === 'home' ? m.awayScore : m.homeScore;
        const mm = metaOf.get(m.id) || {};
        return { id: m.id, number: mm.match_no || '', group: groupName.get(m.groupId) || '', stage: m.stage, date: m.date || '', time: m.time || '', endTime: mm.end_time || '',
          court: m.courtId ? E.courtName(s, m.courtId) : '', partners: names((mine === 'home' ? home : away).filter((p) => p !== who.userId)), opponents: names(mine === 'home' ? away : home),
          status: st, myScore: played ? my : null, theirScore: played ? their : null, result: played ? (my > their ? 'WON' : my < their ? 'LOST' : 'TIED') : '' };
      }).filter(Boolean).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
      if (g) {
        standings = amer
          ? E.americanoRanking(s, g.id).map((r, i) => ({ rank: r.rank || i + 1, name: name(r.playerId), mine: r.playerId === who.userId, played: r.played, wins: r.wins, losses: r.losses, points: r.points, diff: r.difference }))
          : E.standings(s, g.id).map((r, i) => { const x = s.teams.find((y) => y.id === r.teamId); return { rank: i + 1, name: names(x && x.playerIds).join(' & '), mine: !!(x && x.playerIds.includes(who.userId)), played: r.played, wins: r.wins, losses: r.losses, points: r.matchPoints, diff: r.gamesDifference }; });
      }
    }
    const squad = squads.find((q) => q.id === me.squad_id || (q.player_ids || []).includes(who.userId) || q.captain_id === who.userId);
    const squadOut = squad ? { name: squad.name, captain: squad.captain_id ? name(squad.captain_id) : '', members: names(squad.player_ids) } : null;
    return ok({
      event: { id: e.id, code: e.code, name: e.name, description: e.description, format: e.format, formatLabel: M.FORMAT_LABEL[e.format], category: e.category, categoryLabel: M.CATEGORY_LABEL[e.category],
        status: e.status, statusLabel: M.STATUS_LABEL[e.status], phase: M.phaseOf(e, today), eventDate: e.event_date, endDate: e.end_date, startTime: e.start_time, endTime: e.end_time, venue: e.venue,
        imageUrl: e.image_url, matchFormat: e.match_format, scoringRules: e.scoring_rules, rankingSystem: e.ranking_system, rules: e.rules, specialInstructions: e.special_instructions,
        cancelReason: e.cancel_reason },
      me: { group: (group && group.name) || me.group_name, ranking: me.ranking, level: me.level, partners: team ? team.partners : [] },
      squad: squadOut, matches, standings, standingsKind: t && E.isAmericano(t) ? 'PLAYERS' : 'TEAMS', groupName: group ? group.name : me.group_name,
      tournamentId: t ? t.id : '', updates: updates.filter((u) => !(u.audience || []).length || u.audience.includes(who.userId) || u.audience.includes(me.group_name))      // an announcement for some players only
        .map((u) => ({ id: u.id, title: u.title, body: u.body, at: u.at })),
    });
  };

  // ---- 26bs-1: the AI importer. The AI reads the document only; importer.js checks its answer; nothing is written to events yet.
  const importOut = (r, withText) => Object.assign({
    id: r.id, eventId: r.event_id || '', kind: r.kind, source: r.source, fileName: r.file_name, status: r.status, error: r.error || '', model: r.model,
    createdBy: r.created_by, createdAt: r.created_at,
    name: (r.draft && r.draft.event && r.draft.event.name) || '', counts: (r.report && r.report.counts) || {},
    approved: !!(r.report && r.report.approval && r.draft_hash && r.report.approval.draftHash === r.draft_hash),
  }, withText ? { chars: String(r.source_text || '').length, text: withText === 'draft' ? undefined : r.source_text, draft: r.draft, report: r.report, draftHash: r.draft_hash, matching: P.summary((r.draft && r.draft.people) || []) } : {});
  // 26bt: the accounts a name can be matched with (approved, not blocked; eligible() also picks test or real players)
  async function accounts() { return must(await db.from('players').select('id,firstName,lastName,username,level,gender,role,is_approved,approval_status,blocked,is_test_player')); }
  async function saveDraft(imp, draft, action, detail, who) {
    const hash = await I.sha256(I.stableJson(draft));
    const done = must(await db.from('event_imports').update({ draft, draft_hash: hash, updated_at: now().toISOString() }).eq('id', imp.id).eq('draft_hash', imp.draft_hash).select('id'));
    if (!done || !done.length) return null;
    if (action) await audit(who, imp.event_id || '', action, Object.assign({ importId: imp.id }, detail || {}), imp.id);
    return must(await db.from('event_imports').select('*').eq('id', imp.id).maybeSingle());
  }
  const stale = () => fail('This import changed a moment ago (another tab or person). It has been reloaded; make your choice again.', { conflict: true });

  R['events/analyze'] = async (req, who, access) => {
    // 26by: a revised document for an existing event (the caller must manage it; a completed or cancelled event is not changed)
    let target = null;
    if (req.eventId) {
      target = await loadEvent(req.eventId);
      if (!target) return fail('Event not found.', { notFound: true });
      if (!M.canManage(who.role, access, managesWith(target, who, await staffOf(target.id)))) return fail('You do not manage this event.', { forbidden: true });
      if (!M.editable(target)) return fail('A ' + M.STATUS_LABEL[target.status].toLowerCase() + ' event cannot be changed.');
    }
    const src = I.checkSource({ text: req.text, fileName: req.fileName, source: req.source });
    if (src.error) return fail(src.error);
    if (!ai) return fail('The AI importer is not switched on yet. Set the ANTHROPIC_API_KEY secret on the Supabase server (see the README, Update 26bs).');
    const hash = await I.sha256(src.text);
    const since = new Date(now().getTime() - 3600 * 1000).toISOString();
    const recent = must(await db.from('event_imports').select('id,source_hash,status,created_at,event_id').eq('created_by', who.userId).gte('created_at', since));
    const same = recent.find((r) => r.source_hash === hash && r.status === 'READY' && (r.event_id || '') === (target ? target.id : ''));
    if (same) return ok({ import: importOut(must(await db.from('event_imports').select('*').eq('id', same.id).maybeSingle()), true), reused: true });
    if (recent.length >= aiPerHour) return fail('You have analysed ' + aiPerHour + ' documents in the last hour. Please wait a little and try again.');
    const id = rid('imp'), base = { id, kind: target ? 'UPDATE' : 'NEW', event_id: target ? target.id : null, source: src.source, file_name: src.fileName, source_text: src.text, source_hash: hash, created_by: who.userId };
    let res;
    try { res = await ai.extract({ system: I.SYSTEM_PROMPT, user: I.userMessage(src.text), schema: I.EXTRACT_SCHEMA }); }
    catch (e) {
      const why = e && e.refusal ? 'The AI declined to read this document.' : 'The AI service did not answer (' + String((e && e.message) || e).slice(0, 200) + ').';
      must(await db.from('event_imports').insert(Object.assign(base, { status: 'FAILED', error: why, model: (ai && ai.model) || '' })));
      await audit(who, target ? target.id : '', 'IMPORT_FAILED', { importId: id, error: why }, id);
      return fail(why + ' Try again in a moment.');
    }
    const { draft, report } = I.analyse(res && res.data, src.text);
    draft.isTest = !!(target && target.is_test);      // a test event's names are matched with test players only
    draft.people = P.matchDraft(draft, await accounts(), { isTest: draft.isTest });
    const row = Object.assign(base, { status: 'READY', model: (res && res.model) || ai.model || '', extraction: (res && res.data) || {}, draft, report, draft_hash: await I.sha256(I.stableJson(draft)) });
    must(await db.from('event_imports').insert(row));
    await audit(who, target ? target.id : '', 'IMPORT_ANALYZED', { importId: id, kind: base.kind, source: src.source, fileName: src.fileName, chars: src.text.length, counts: report.counts, dropped: report.dropped.length, missing: report.missing.length, matching: P.summary(draft.people).counts }, id);
    return ok({ import: importOut(must(await db.from('event_imports').select('*').eq('id', id).maybeSingle()), true) });
  };

  R['events/import/list'] = async (req, who) => {
    let q = db.from('event_imports').select('id,event_id,kind,source,file_name,status,error,model,created_by,created_at,draft,report,draft_hash').order('created_at', { ascending: false }).limit(30);
    if (who.role !== 'admin') q = q.eq('created_by', who.userId);
    const rows = must(await q);
    const people = await playersByIds(rows.map((r) => r.created_by));
    return ok({ imports: rows.map((r) => Object.assign(importOut(r), { createdByName: nameOf(people.get(r.created_by)) })) });
  };
  R['events/import/get'] = async (req, who, access, imp) => {
    if (imp.status === 'READY' && imp.draft && !Array.isArray(imp.draft.people)) {      // an import from 26bs: match its names now
      const draft = Object.assign({}, imp.draft, { isTest: false });
      draft.people = P.matchDraft(draft, await accounts(), { isTest: false });
      imp = (await saveDraft(imp, draft, '', null, who)) || imp;
    }
    return ok({ import: importOut(imp, true), fieldLabels: M.FIELD_LABEL, statusLabels: P.STATUS_LABEL, howLabels: P.LEVEL_LABEL });
  };
  const ready = (imp, req) => (imp.status !== 'READY' ? 'This import is ' + imp.status.toLowerCase() + '; it cannot be changed.' : !Array.isArray(imp.draft && imp.draft.people) ? 'Open the import again first.' : String(req.draftHash || '') !== imp.draft_hash ? 'STALE' : '');
  R['events/import/resolve'] = async (req, who, access, imp) => {
    const why = ready(imp, req); if (why === 'STALE') return stale(); if (why) return fail(why);
    const draft = JSON.parse(JSON.stringify(imp.draft)), before = draft.people.find((x) => x.id === String(req.refId || ''));
    const from = before ? { status: before.status, playerId: before.playerId } : null;
    const choice = req.reset ? { reset: true } : req.unassign ? { unassign: true } : { playerId: String(req.playerId || '') };
    const r = P.resolve(draft.people, String(req.refId || ''), choice, await accounts(), !!draft.isTest);
    if (r.error) return fail(r.error);
    draft.people = r.people;
    const after = draft.people.find((x) => x.id === String(req.refId));
    const row = await saveDraft(imp, draft, 'IMPORT_RESOLVED', { refId: after.id, name: after.name, from, to: { status: after.status, playerId: after.playerId, kind: after.kind || '' } }, who);
    return row ? ok({ import: importOut(row, 'draft') }) : stale();
  };
  R['events/import/rematch'] = async (req, who, access, imp) => {
    const why = ready(imp, req); if (why === 'STALE') return stale(); if (why) return fail(why);
    const draft = JSON.parse(JSON.stringify(imp.draft)), isTest = req.isTest === undefined || imp.kind === 'UPDATE' ? !!draft.isTest : req.isTest === true || req.isTest === 'true';      // 26by: an update keeps its event's test setting
    draft.people = P.matchDraft(draft, await accounts(), { isTest, previous: isTest === !!draft.isTest ? draft.people : [] });
    draft.isTest = isTest;
    const row = await saveDraft(imp, draft, 'IMPORT_REMATCHED', { isTest, counts: P.summary(draft.people).counts }, who);
    return row ? ok({ import: importOut(row, 'draft') }) : stale();
  };
  async function courtsList() { return must(await db.from('courts').select('id,name,isActive')); }
  R['events/import/structure'] = async (req, who, access, imp) => {
    if (!imp.draft || !Array.isArray(imp.draft.people)) return fail('Open the import again first.');
    const courts = await courtsList();
    return ok({ plan: T.buildPlan(imp.draft, courts, imp.draft.courtMap), courts: courts.filter((c) => c.isActive !== false).map((c) => ({ id: c.id, name: c.name })), draftHash: imp.draft_hash, status: imp.status, courtHow: T.COURT_HOW, kinds: T.KINDS });
  };
  R['events/import/court'] = async (req, who, access, imp) => {
    const why = ready(imp, req); if (why === 'STALE') return stale(); if (why) return fail(why);
    const draft = JSON.parse(JSON.stringify(imp.draft)), courts = await courtsList();
    const name = String(req.name || '').slice(0, 80), k = I.norm(name).trim(), cid = String(req.courtId || '');
    const plan = T.buildPlan(draft, courts, draft.courtMap);
    if (!plan.courts.some((c) => c.key === k)) return fail('That court is not named in this import.');
    if (cid && !courts.some((c) => c.id === cid && c.isActive !== false)) return fail('Choose one of the active courts.');
    draft.courtMap = Object.assign({}, draft.courtMap || {}, { [k]: cid });
    const row = await saveDraft(imp, draft, 'IMPORT_COURT_SET', { name, courtId: cid }, who);
    if (!row) return stale();
    return ok({ plan: T.buildPlan(row.draft, courts, row.draft.courtMap), draftHash: row.draft_hash });
  };
  // ---- 26bv: the validation report, corrections by hand, and the approval of the preview
  async function validateOut(imp, extra) {
    const courts = await courtsList();
    const plan = T.buildPlan(imp.draft, courts, imp.draft.courtMap);
    const validation = V.validate(imp.draft, plan, { today: M.dubaiToday(now()), accounts: await accounts(), report: imp.report });
    const a = imp.report && imp.report.approval;
    const approval = a ? Object.assign({}, a, { byName: nameOf((await playersByIds([a.by])).get(a.by)), current: a.draftHash === imp.draft_hash }) : null;
    return ok(Object.assign({ plan, validation, approval, draftHash: imp.draft_hash, status: imp.status, event: imp.draft.event || {}, edited: imp.draft.edited || {},
      courts: courts.filter((c) => c.isActive !== false).map((c) => ({ id: c.id, name: c.name })), checks: V.CHECK_LABEL, fieldLabels: M.FIELD_LABEL, editFields: V.EDIT_FIELDS }, extra || {}));
  }
  R['events/import/validate'] = async (req, who, access, imp) => {
    if (!imp.draft || !Array.isArray(imp.draft.people)) return fail('Open the import again first.');
    return validateOut(imp);
  };
  R['events/import/edit'] = async (req, who, access, imp) => {
    const why = ready(imp, req); if (why === 'STALE') return stale(); if (why) return fail(why);
    const draft = JSON.parse(JSON.stringify(imp.draft));
    let detail;
    if (req.event && typeof req.event === 'object') {
      const r = V.editEvent(draft, req.event);
      if (r.errors.length) return invalid(r.errors);
      if (!Object.keys(r.changes).length) return fail('Nothing changed.');
      draft.event = r.event;
      draft.edited = Object.assign({}, draft.edited || {}, Object.fromEntries(Object.keys(r.changes).map((k) => [k, true])));
      detail = { target: 'event', changes: r.changes };
    } else if (req.match && typeof req.match === 'object') {
      const courts = await courtsList(), plan = T.buildPlan(draft, courts, draft.courtMap);
      const names = plan.courts.map((c) => c.name).concat(courts.filter((c) => c.isActive !== false).map((c) => c.name));
      const r = V.editMatch(draft, plan, req.match.index, req.match, names);
      if (r.error) return fail(r.error);
      draft.matches[Number(req.match.index)] = r.match;
      const m = r.match;
      detail = { target: 'match', index: Number(req.match.index), label: 'Match ' + (m.number || Number(req.match.index) + 1), changes: r.changes };
    } else return fail('Nothing to change.');
    const row = await saveDraft(imp, draft, 'IMPORT_EDITED', detail, who);
    return row ? validateOut(row) : stale();
  };
  R['events/import/approve'] = async (req, who, access, imp) => {
    if (imp.kind === 'UPDATE') return fail('This document updates an existing event. Review its changes instead.');
    const why = ready(imp, req); if (why === 'STALE') return stale(); if (why) return fail(why);
    const courts = await courtsList();
    const v = V.validate(imp.draft, T.buildPlan(imp.draft, courts, imp.draft.courtMap), { today: M.dubaiToday(now()), accounts: await accounts(), report: imp.report });
    const err = V.approvalError(v, req.acks);
    if (err) return fail(err, { counts: v.counts });
    const warnings = v.issues.filter((x) => x.level === 'warning').map((x) => x.key);
    const approval = { draftHash: imp.draft_hash, by: who.userId, role: who.role, at: now().toISOString(), warnings, counts: v.counts,
      totals: { players: v.overview.players, enrolled: v.overview.enrolled, unresolved: v.overview.unresolved, groups: v.overview.groups, teams: v.overview.teams, matches: v.overview.matches, courts: v.overview.courts } };
    const done = must(await db.from('event_imports').update({ report: Object.assign({}, imp.report || {}, { approval }), updated_at: approval.at }).eq('id', imp.id).eq('draft_hash', imp.draft_hash).eq('status', 'READY').select('id'));
    if (!done || !done.length) return stale();
    await audit(who, imp.event_id || '', 'IMPORT_APPROVED', { importId: imp.id, draftHash: imp.draft_hash, warningsChecked: warnings.length, totals: approval.totals }, imp.id);
    return validateOut(must(await db.from('event_imports').select('*').eq('id', imp.id).maybeSingle()));
  };
  // ---- 26bw: create the event from the approved preview and enrol the matched players
  R['events/import/create'] = async (req, who, access, imp) => {
    if (imp.kind === 'UPDATE') return fail('This document updates an existing event. Review its changes instead.');
    if (imp.status === 'APPLIED' && imp.event_id) return ok({ eventId: imp.event_id, duplicate: true });
    const why = ready(imp, req); if (why === 'STALE') return stale(); if (why) return fail(why);
    const a = imp.report && imp.report.approval;
    if (!a || a.draftHash !== imp.draft_hash) return fail('Approve the preview first (step 6). Any change after approval needs a new approval.', { needsApproval: true });
    const courts = await courtsList(), all = await accounts();
    const plan = T.buildPlan(imp.draft, courts, imp.draft.courtMap);
    const v = V.validate(imp.draft, plan, { today: M.dubaiToday(now()), accounts: all, report: imp.report });
    if (v.counts.error) return fail('Something changed since the approval: ' + v.issues.find((x) => x.level === 'error').message + ' Check step 6 again.', { needsApproval: true });
    const fresh = v.issues.filter((x) => x.level === 'warning' && !(a.warnings || []).includes(x.key));
    if (fresh.length) return fail('A new warning appeared since the approval (' + fresh[0].item + ': ' + fresh[0].message + ') Check step 6 and approve again.', { needsApproval: true });
    // the accounts must still be approved and active (and test or real, as the event is) at the moment of enrolment
    const ok8 = new Set(P.eligible(all, !!imp.draft.isTest).map((p) => p.id));
    const gone = plan.players.filter((p) => p.playerId && !ok8.has(p.playerId));
    if (gone.length) return fail((gone.length === 1 ? 'The account matched with ' : 'The accounts matched with ') + gone.map((p) => p.name).join(', ') + (gone.length === 1 ? ' is' : ' are') + ' no longer active. Match ' + (gone.length === 1 ? 'the name' : 'the names') + ' again in step 4.', { needsApproval: true });
    const { row, errors } = M.cleanEventFields(imp.draft.event || {}, { partial: true });
    if (!row.name) errors.push({ field: 'name', message: 'The event needs a name.' });
    if (errors.length) return invalid(errors);
    const eid = rid('ev'), tid = plan.tournament ? rid('t') : '';
    const rows = T.toCommit(plan, { tournamentId: tid, newId: rid, today: M.dubaiToday(now()) });
    const courtIds = [...new Set(plan.courts.map((c) => c.courtId).filter(Boolean))];
    const event = Object.assign({ id: eid }, row, { organizer_id: who.userId, court_ids: courtIds, is_test: !!imp.draft.isTest });
    const enrolled = rows.players.filter((p) => p.status === 'ENROLLED').length, unresolved = rows.players.length - enrolled;
    const totals = { players: rows.players.length, enrolled, unresolved, groups: rows.groups.length, teams: rows.teams.length, matches: rows.matches.length, squads: rows.squads.length, courts: courtIds.length };
    let res;
    try {
      res = await rpc('events_commit', { p: Object.assign({ commitKey: 'import:' + imp.id, importId: imp.id, draftHash: imp.draft_hash, actorId: who.userId, actorRole: who.role, event }, rows, {
        audit: [{ action: 'EVENT_CREATED', detail: { via: 'import', importId: imp.id, name: row.name, tournamentId: tid, kind: plan.kind, approvedBy: a.by, approvedAt: a.at } },
          { action: 'PLAYERS_ENROLLED', detail: { importId: imp.id, enrolled, unresolved, names: rows.players.filter((p) => p.status !== 'ENROLLED').map((p) => p.source_name).slice(0, 50) } }] }) });
    } catch (e) {
      if (e.user) return fail('The event was not created: ' + e.message + '.', { conflict: /changed/.test(e.message) });
      throw e;
    }
    return ok({ eventId: res.eventId, duplicate: !!res.duplicate, totals, tournamentId: tid });
  };
  // ---- 26by: the event as it stands, its problems, and the AI Assistant
  async function liveOf(e) {
    const [eps, meta] = await Promise.all([
      db.from('event_players').select('*').eq('event_id', e.id).then(must),
      db.from('event_match_meta').select('*').eq('event_id', e.id).then(must),
    ]);
    const s = e.tournament_id && readState ? await readState(['tournaments', 'courts', 'teams', 'groups', 'matches']) : { players: must(await db.from('players').select('id,firstName,lastName,username')) };
    return { L: Mon.live(e, eps, meta, s), s };
  }
  function standingsOf(L, s) {
    const out = {};
    if (!L.tournament) return out;
    for (const g of L.groups) {
      try {
        out[g.id] = L.rotating
          ? E.americanoRanking(s, g.id).map((r, i) => ({ rank: r.rank || i + 1, name: L.nameOf(r.playerId), played: r.played, wins: r.wins, losses: r.losses, points: r.points, diff: r.difference }))
          : E.standings(s, g.id).map((r, i) => ({ rank: i + 1, name: ((L.teams.find((x) => x.id === r.teamId) || { names: [] }).names).join(' & '), played: r.played, wins: r.wins, losses: r.losses, points: r.matchPoints, diff: r.gamesDifference }));
      } catch (err) { out[g.id] = []; }
    }
    return out;
  }
  async function questionsOf(e, limit) {
    const rows = must(await db.from('event_audit').select('*').eq('event_id', e.id).eq('action', 'AI_QUESTION').order('seq', { ascending: false }).limit(limit || 10));
    const people = await playersByIds(rows.map((a) => a.actor_id));
    return rows.map((a) => ({ at: a.at, by: nameOf(people.get(a.actor_id)) || a.actor_id, question: (a.detail || {}).question || '', answer: (a.detail || {}).answer || '', answered: (a.detail || {}).answered !== false }));
  }
  R['events/monitor'] = async (req, who, access, e) => {
    const { L } = await liveOf(e);
    const mon = Mon.monitor(L, { nowLocal: Mon.dubaiNow(now()) });
    return ok({ monitor: mon, checks: Mon.CHECK_LABEL, questions: await questionsOf(e), aiReady: !!ai,
      totals: { players: L.players.length, enrolled: L.players.filter((p) => p.status === 'ENROLLED').length, groups: L.groups.length, teams: L.rotating ? 0 : L.teams.length,
        matches: L.matches.length, played: L.matches.filter((m) => m.status === 'FINISHED').length, live: L.matches.filter((m) => m.status === 'LIVE').length } });
  };
  R['events/ask'] = async (req, who, access, e) => {
    const question = String(req.question || '').replace(/\s+/g, ' ').trim();
    if (!question) return fail('Type a question about this event.');
    if (question.length > ASK_MAX) return fail('Keep the question under ' + ASK_MAX + ' characters.');
    if (!ai) return fail('The AI Assistant is not switched on yet. Set the ANTHROPIC_API_KEY secret on the Supabase server (see the README, Update 26bs).');
    const since = new Date(now().getTime() - 3600 * 1000).toISOString();
    const asked = must(await db.from('event_audit').select('seq').eq('actor_id', who.userId).eq('action', 'AI_QUESTION').gte('at', since));
    if (asked.length >= askPerHour) return fail('You have asked ' + askPerHour + ' questions in the last hour. Please wait a little.');
    const { L, s } = await liveOf(e);
    const mon = Mon.monitor(L, { nowLocal: Mon.dubaiNow(now()) });
    let res;
    try { res = await ai.extract({ system: Mon.ASK_SYSTEM, user: Mon.askMessage(Mon.facts(L, mon, standingsOf(L, s)), question), schema: Mon.ASK_SCHEMA }); }
    catch (err) { return fail(err && err.refusal ? 'The AI declined to answer this question.' : 'The AI service did not answer (' + String((err && err.message) || err).slice(0, 200) + '). Try again in a moment.'); }
    const data = (res && res.data) || {};
    const answer = String(data.answer || '').trim().slice(0, 4000) || 'The AI gave no answer.';
    const answered = data.answered !== false;
    await audit(who, e.id, 'AI_QUESTION', { question, answer: answer.slice(0, 2000), answered, model: (res && res.model) || ai.model || '' });
    return ok({ answer, answered, questions: await questionsOf(e) });
  };

  // ---- 26by: a revised document against the event: the change report, and applying the accepted changes
  async function currentOf(e) {
    const tid = e.tournament_id || '';
    const [players, meta, courts, t, teams, groups, matches] = await Promise.all([
      db.from('event_players').select('*').eq('event_id', e.id).then(must),
      db.from('event_match_meta').select('*').eq('event_id', e.id).then(must),
      courtsList(),
      tid ? db.from('tournaments').select('id,type,stage,isDraft').eq('id', tid).maybeSingle().then(must) : null,
      tid ? db.from('teams').select('*').eq('tournamentId', tid).then(must) : [],
      tid ? db.from('groups').select('*').eq('tournamentId', tid).then(must) : [],
      tid ? db.from('matches').select('*').eq('tournamentId', tid).then(must) : [],
    ]);
    const ids = players.map((p) => p.player_id).concat(teams.flatMap((x) => x.playerIds || []), matches.flatMap((m) => (m.homePlayerIds || []).concat(m.awayPlayerIds || [])));
    const people = await playersByIds(ids);
    const names = new Map([...people].map(([id, p]) => [id, nameOf(p)]));
    return { event: e, players, meta, courts, tournament: t || null, teams, groups,
      matches: matches.filter((m) => (m.stage || 'GROUP') === 'GROUP' && !m.draw).sort((a, b) => (Number(a.slot) || 0) - (Number(b.slot) || 0)), names };
  }
  async function changeReport(imp, who, access) {
    const e = await loadEvent(imp.event_id);
    if (!e) return { error: 'The event of this import no longer exists.' };
    if (!M.canManage(who.role, access, managesWith(e, who, await staffOf(e.id)))) return { error: 'You no longer manage this event.', forbidden: true };      // 26bz: checked again, not only when the import was made
    const cur = await currentOf(e);
    const plan = T.buildPlan(imp.draft, cur.courts, imp.draft.courtMap);
    const r = C.diff(cur, imp.draft, plan);
    return { e, cur, plan, r };
  }
  const applyNeedsAdmin = (e) => ['PUBLISHED', 'ACTIVE'].includes(e.status);
  R['events/import/changes'] = async (req, who, access, imp) => {
    if (imp.kind !== 'UPDATE') return fail('This import creates a new event; it has no changes to review.');
    if (!imp.draft || !Array.isArray(imp.draft.people)) return fail('Open the import again first.');
    const x = await changeReport(imp, who, access);
    if (x.error) return fail(x.error, x.forbidden ? { forbidden: true } : undefined);
    const a = imp.status === 'APPLIED' ? must(await db.from('event_audit').select('*').eq('import_id', imp.id).eq('action', 'EVENT_REIMPORT_APPLIED').order('seq', { ascending: false }).limit(1)) : [];
    return ok({ changes: x.r.changes.map(({ data, ...c }) => c), blocked: x.r.blocked, summary: C.summary(x.r.changes), sections: C.SECTION_LABEL,
      event: { id: x.e.id, name: x.e.name, status: x.e.status, statusLabel: M.STATUS_LABEL[x.e.status], version: x.e.version },
      planErrors: x.plan.issues.filter((i) => i.level === 'error'), draftHash: imp.draft_hash, status: imp.status,
      canApply: imp.status === 'READY' && M.editable(x.e) && (!applyNeedsAdmin(x.e) || who.role === 'admin'),
      needsAdmin: applyNeedsAdmin(x.e) && who.role !== 'admin', applied: a.length ? a[0].detail : null });
  };
  R['events/import/apply'] = async (req, who, access, imp) => {
    if (imp.kind !== 'UPDATE') return fail('This import creates a new event; use step 7.');
    const why = ready(imp, req); if (why === 'STALE') return stale(); if (why) return fail(why);
    const x = await changeReport(imp, who, access);
    if (x.error) return fail(x.error, x.forbidden ? { forbidden: true } : undefined);
    if (!M.editable(x.e)) return fail('A ' + M.STATUS_LABEL[x.e.status].toLowerCase() + ' event cannot be changed.');
    if (applyNeedsAdmin(x.e) && who.role !== 'admin') return fail('This event is published, so only an admin can apply changes to it.', { forbidden: true });
    if (Number(req.version) !== x.e.version) return fail('The event changed since you opened the change report. It has been reloaded; check the changes again.', { conflict: true });
    if (x.r.blocked.length) return fail(x.r.blocked[0]);
    const accept = new Set((Array.isArray(req.accept) ? req.accept : []).map(String)), reject = new Set((Array.isArray(req.reject) ? req.reject : []).map(String));
    const keys = x.r.changes.map((c) => c.key);
    if ([...accept].some((k) => reject.has(k))) return fail('A change cannot be both accepted and rejected.');
    if ([...accept, ...reject].some((k) => !keys.includes(k))) return fail('The change report changed since you opened it. It has been reloaded; check the changes again.', { conflict: true });
    const open = x.r.changes.filter((c) => !accept.has(c.key) && !reject.has(c.key) && !c.locked);
    if (open.length) return fail('Accept or reject every change first (' + open.length + ' still open).', { open: open.map((c) => c.key) });
    const lockedOk = x.r.changes.filter((c) => c.locked && accept.has(c.key));
    if (lockedOk.length) return fail(lockedOk[0].item + ': ' + lockedOk[0].locked);
    const sim = C.simulate(x.cur, x.r.changes, [...accept], { newId: rid, today: M.dubaiToday(now()) });
    if (sim.errors.length) return fail(sim.errors[0] + (sim.errors.length > 1 ? ' (+' + (sim.errors.length - 1) + ' more)' : ''), { errors: sim.errors });
    const brief = (c) => ({ key: c.key, kind: c.kind, item: c.item, from: c.from, to: c.to });
    const accepted = x.r.changes.filter((c) => accept.has(c.key)).map(brief);
    const rejected = x.r.changes.filter((c) => !accept.has(c.key)).map((c) => Object.assign(brief(c), c.locked ? { locked: c.locked } : {}));
    const res = await rpc('events_apply', { p: { importId: imp.id, draftHash: imp.draft_hash, eventId: x.e.id, version: x.e.version, actorId: who.userId, actorRole: who.role, ops: sim.ops,
      audit: [{ action: 'EVENT_REIMPORT_APPLIED', detail: { importId: imp.id, fileName: imp.file_name, accepted, rejected, rows: sim.ops.length } }] } });
    // 26bz: on a published or active event, each affected player hears once what changed for them
    const enrolledAfter = must(await db.from('event_players').select('player_id,status').eq('event_id', x.e.id)).filter((p) => p.status === 'ENROLLED' && p.player_id).map((p) => p.player_id);
    const notified = await tell(x.e, N.changed(x.cur, x.r.changes, [...accept], { importId: imp.id, enrolledAfter }, fmt), who);
    return ok({ eventId: x.e.id, accepted: accepted.length, rejected: rejected.length, rows: res.rows, version: res.version, notified });
  };
  // ---- 26bz: announcements, and the setup check after a deploy
  R['events/announce'] = async (req, who, access, e) => {
    if (!M.editable(e)) return fail('A ' + M.STATUS_LABEL[e.status].toLowerCase() + ' event cannot get new announcements.');
    const title = String(req.title || '').replace(/\s+/g, ' ').trim().slice(0, 120), body = String(req.body || '').trim().slice(0, 2000);
    if (!title) return fail('Give the announcement a title.');
    const eps = must(await db.from('event_players').select('*').eq('event_id', e.id));
    const groups = [...new Set(eps.map((p) => p.group_name).filter(Boolean))];
    const audience = [...new Set((Array.isArray(req.audience) ? req.audience : []).map(String))].filter((g) => groups.includes(g));
    const row = { id: rid('eu'), event_id: e.id, title, body, audience, by_id: who.userId, notified: false };
    must(await db.from('event_updates').insert(row));
    const notified = await tell(e, N.announced(Object.assign({ eventName: e.name }, row), eps), who);
    if (notified.queued || notified.duplicates) must(await db.from('event_updates').update({ notified: true }).eq('id', row.id));
    await audit(who, e.id, 'ANNOUNCEMENT_POSTED', { updateId: row.id, title, audience, notified: notified.queued });
    return ok({ update: { id: row.id, title, body, audience }, notified, groups });
  };
  R['events/health'] = async () => {
    const checks = [];
    const probe = async (name, fn) => { try { const why = await fn(); checks.push({ name, ok: !why, detail: why || '' }); } catch (err) { checks.push({ name, ok: false, detail: String((err && err.message) || err).slice(0, 200) }); } };
    for (const t of ['events', 'event_players', 'event_imports', 'event_match_meta', 'event_updates', 'event_audit']) await probe('Table ' + t, async () => { const { error } = await db.from(t).select('*').limit(1); return error ? error.message : ''; });
    await probe('Tournament columns eventId and isDraft', async () => { const { error } = await db.from('tournaments').select('id,eventId,isDraft').limit(1); return error ? 'Run supabase/51_events.sql: ' + error.message : ''; });
    await probe('SQL function events_commit (51_events.sql)', async () => { const { error } = await db.rpc('events_commit', { p: {} }); return error && /commitKey is required/.test(error.message) ? '' : 'Run supabase/51_events.sql' + (error ? ': ' + error.message : ''); });
    await probe('SQL function events_apply (52_events_apply.sql)', async () => { const { error } = await db.rpc('events_apply', { p: {} }); return error && /event not found/.test(error.message) ? '' : 'Run supabase/52_events_apply.sql' + (error ? ': ' + error.message : ''); });
    await probe('AI (ANTHROPIC_API_KEY)', async () => (ai ? '' : 'Set the ANTHROPIC_API_KEY secret, then deploy the api function again.'));
    await probe('WhatsApp notifications', async () => {
      if (!notify) return 'The WhatsApp service is not set up on this server (docs/WHATSAPP.md).';
      const st = await notify.getSettings();
      return !st.enabled ? 'Set up, but switched off (More > WhatsApp).' : st.events.event_update === false ? 'Switched on, but "Events" messages are off (More > WhatsApp).' : '';
    });
    return ok({ checks, ready: checks.every((c) => c.ok || /^WhatsApp/.test(c.name)), model: (ai && ai.model) || '' });
  };
  R['events/import/search'] = async (req, who, access, imp) => ok({ accounts: P.search(await accounts(), String(req.q || '').slice(0, 60), !!(imp.draft && imp.draft.isTest)) });
  R['events/import/discard'] = async (req, who, access, imp) => {
    if (imp.status !== 'READY') return fail('Only an import that is ready can be discarded.');
    must(await db.from('event_imports').update({ status: 'DISCARDED', updated_at: now().toISOString() }).eq('id', imp.id).eq('status', 'READY'));
    await audit(who, imp.event_id || '', 'IMPORT_DISCARDED', { importId: imp.id }, imp.id);
    return ok({ discarded: imp.id });
  };

  // who may call what: ANY signed-in, MODULE (admin or organizer with access), MANAGER (of the event in req.id), ADMIN, ADMIN_EVENT (admin, needs the event),
  // IMPORT (module access, and the import in req.importId is the caller's own or the caller is an admin)
  const ROUTES = {
    'events/meta': 'MODULE', 'events/list': 'MODULE', 'events/create': 'MODULE', 'events/access/list': 'ADMIN', 'events/access/set': 'ADMIN',
    'events/get': 'MANAGER', 'events/update': 'MANAGER', 'events/status': 'MANAGER', 'events/audit': 'MANAGER',
    'events/delete': 'ADMIN_EVENT', 'events/staff/set': 'ADMIN_EVENT', 'events/mine': 'ANY', 'events/mine/get': 'ANY',
    'events/analyze': 'MODULE', 'events/import/list': 'MODULE', 'events/import/get': 'IMPORT', 'events/import/discard': 'IMPORT',
    'events/import/resolve': 'IMPORT', 'events/import/rematch': 'IMPORT', 'events/import/search': 'IMPORT',
    'events/import/structure': 'IMPORT', 'events/import/court': 'IMPORT',
    'events/import/validate': 'IMPORT', 'events/import/edit': 'IMPORT', 'events/import/approve': 'IMPORT', 'events/import/create': 'IMPORT',
    'events/monitor': 'MANAGER', 'events/ask': 'MANAGER', 'events/import/changes': 'IMPORT', 'events/import/apply': 'IMPORT',
    'events/announce': 'MANAGER', 'events/health': 'ADMIN',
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
      if (need === 'IMPORT') {
        const imp = req.importId ? must(await db.from('event_imports').select('*').eq('id', String(req.importId)).maybeSingle()) : null;
        if (!imp) return fail('Import not found.', { notFound: true });
        if (who.role !== 'admin' && imp.created_by !== who.userId) return fail('This import belongs to someone else.', { forbidden: true });
        return await R[name](req, who, access, imp);
      }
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
