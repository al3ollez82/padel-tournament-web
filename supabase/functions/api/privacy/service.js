// privacy/service.js - the data protection routes (26da-1), inside the "api" edge function. Tables: supabase/60_data_protection.sql.
// The browser never decides access: the caller is whoIs(token) (role read from players on every call; blocked and unapproved
// accounts are refused). A player only ever reads and changes their own records; "admin" = role admin (not organizers).
//
//   privacy/documents                      the current Privacy Policy, Terms, Cookie Policy and marketing notice versions    anyone
//   privacy/overview                       my data, my choices, my consent history, my requests, documents to re-read          signed-in
//   privacy/export                         everything the app holds about me, as JSON (machine-readable)                       signed-in
//   privacy/prefs/set { marketingWhatsapp?, showPhone?, showEmail?, showPhoto?, showStats?, allowWhatsapp? }   my choices       signed-in
//                                          (marketing changes are consent records, visibility changes are audited; 26dc)
//   privacy/consent/accept { kinds: [PRIVACY, TERMS] }     I have read the current version                                      signed-in
//   privacy/request { kind, details }      a data subject request (access, correction, deletion, objection, question ...)    signed-in
//   privacy/request/cancel { id }          withdraw my own open request                                                          signed-in
//   privacy/admin/dashboard                counts and the open requests                                                          admin
//   privacy/admin/requests { status, kind } | privacy/admin/request/update { id, status, response, targetDate }               admin
//   privacy/admin/player { playerId }      one person: profile, choices, consents, requests, what blocks anonymisation        admin
//   privacy/admin/export { playerId, requestId }   the same JSON a player downloads, to answer a request (audited)              admin
//   privacy/admin/anonymize { playerId, requestId, confirm }   confirm = the person's username; keeps the sporting record      admin
//   privacy/admin/consents { playerId?, purpose? }  consent records                                                              admin
//   privacy/admin/documents | privacy/admin/document/save { kind, version, title, url, summary, makeCurrent }                     admin
//   privacy/admin/retention | privacy/admin/retention/save { category, retentionDays, enabled }
//   privacy/admin/retention/preview { category } | privacy/admin/retention/run { category, confirm: 'RUN' }                    admin
//   privacy/admin/incidents | privacy/admin/incident/save { id?, ...fields }                                                    admin
//   privacy/admin/audit { playerId? }      the append-only privacy audit                                                         admin
// Hooks used by core.js: onRegister(player, fields), visibilityRows() (26dc: who shows what to other players).

import * as R from './rules.js';

const NOT_SET_UP = 'Data protection is not set up on the server yet. Run supabase/60_data_protection.sql in Supabase.';

export function makePrivacy({ db, E, whoIs, auth = null, storage = null, readState = null, now = () => new Date() }) {
  const ok = (o) => Object.assign({ ok: true }, o || {});
  const fail = (error, extra) => Object.assign({ ok: false, error }, extra || {});
  const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
  const iso = () => now().toISOString();
  const id = (p) => p + '_' + globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const nameOf = (p) => (p ? (String(p.firstName || '') + ' ' + String(p.lastName || '')).trim() : '');
  const missing = (e) => /privacy_|data_retention|security_incidents/.test(String(e && e.message)) && /does not exist|relation/.test(String(e && e.message));

  async function audit(actorId, action, playerId = '', requestId = '', detail = '') {
    must(await db.from('privacy_audit').insert({ id: id('pa'), at: iso(), actor_id: actorId || '', action, player_id: playerId || '', request_id: requestId || '', detail: String(detail || '').slice(0, 1000) }));
  }
  async function currentDocs() {
    let rows = [];
    try { rows = must(await db.from('privacy_documents').select('*').eq('status', 'CURRENT')); } catch (e) { if (!missing(e)) throw e; }
    const out = Object.assign({}, R.FALLBACK_DOCS);
    rows.forEach((d) => { out[d.kind] = { id: d.id, kind: d.kind, version: d.version, title: d.title, url: d.url, publishedAt: d.published_at }; });
    return out;
  }
  async function prefsOf(playerId) {
    const r = must(await db.from('privacy_preferences').select('*').eq('player_id', playerId).maybeSingle());
    const p = must(await db.from('players').select('role').eq('id', playerId).maybeSingle());
    return Object.assign({ marketingWhatsapp: !!(r && r.marketing_whatsapp), anonymizedAt: r ? r.anonymized_at : null }, R.visibilityOf(r, p ? p.role : 'player'));
  }
  async function savePrefs(playerId, patch) {
    // only what was changed is written: a switch nobody touched stays "not chosen" (null), so it keeps following the default
    const row = { player_id: playerId, updated_at: iso() };
    if (patch.marketingWhatsapp !== undefined) row.marketing_whatsapp = !!patch.marketingWhatsapp;
    R.VISIBILITY.forEach(([key, col]) => { if (patch[key] !== undefined) row[col] = !!patch[key]; });
    must(await db.from('privacy_preferences').upsert(row, { onConflict: 'player_id' }));
    return await prefsOf(playerId);
  }
  async function consent(playerId, purpose, granted, source, actorId, docs) {
    const d = (docs || await currentDocs())[R.PURPOSE_DOC[purpose]] || {};
    const row = { id: id('pc'), player_id: playerId, purpose, granted: !!granted, document_id: d.id || '', document_version: d.version || '', source, actor_id: actorId || playerId, at: iso() };
    must(await db.from('privacy_consents').insert(row));
    return row;
  }
  const consentsOf = async (playerId) => must(await db.from('privacy_consents').select('*').eq('player_id', playerId).order('seq', { ascending: false }));
  const requestsOf = async (playerId) => must(await db.from('privacy_requests').select('*').eq('player_id', playerId).order('seq', { ascending: false }));
  const reqOut = (r, players) => ({ id: r.id, kind: r.kind, kindLabel: R.KIND_LABEL[r.kind] || r.kind, status: r.status, details: r.details, response: r.response, targetDate: r.target_date || '',
    createdAt: r.created_at, updatedAt: r.updated_at, closedAt: r.closed_at, playerId: r.player_id, playerName: players ? nameOf(players.get(r.player_id)) : undefined, handledBy: r.handled_by });
  const consentOut = (c) => ({ purpose: c.purpose, granted: c.granted, version: c.document_version, documentId: c.document_id, source: c.source, at: c.at, byAdmin: !!c.actor_id && c.actor_id !== c.player_id });
  const ACCOUNT_COLS = 'id,username,firstName,lastName,gender,level,phone,address,email,joinedOn,role,preferredSide,preferredTheme,photoUrl,ranking,is_jvt_resident,blocked,is_approved,approval_status,approved_at,is_test_player';

  function needsAck(consents, docs) {
    const last = (p) => consents.find((c) => c.purpose === p && c.granted);
    const out = [];
    if (!last('PRIVACY_NOTICE') || last('PRIVACY_NOTICE').document_version !== docs.PRIVACY.version) out.push('PRIVACY');
    if (!last('TERMS') || last('TERMS').document_version !== docs.TERMS.version) out.push('TERMS');
    return out;
  }

  // ------------------------------------------------------------ the export (also used by the admin to answer a request)
  async function buildExport(playerId) {
    const me = must(await db.from('players').select(ACCOUNT_COLS).eq('id', playerId).maybeSingle());
    if (!me) return null;
    const s = readState ? await readState() : E.emptyState();
    const names = new Map(s.players.map((p) => [p.id, nameOf(p)]));
    const nm = (ids) => (ids || []).map((x) => ({ id: x, name: names.get(x) || '' }));
    const inTeam = new Set(s.teams.filter((t) => (t.playerIds || []).includes(playerId)).map((t) => t.id));
    const tName = (tid) => (s.tournaments.find((t) => t.id === tid) || {}).name || '';
    const optional = async (table, col) => { try { return must(await db.from(table).select('*').eq(col, playerId)); } catch (e) { return []; } };
    const [prefs, consents, requests, waPrefs, waMessages, listings, reports, contacts, eventGroups] = await Promise.all([
      prefsOf(playerId).catch(() => null), consentsOf(playerId).catch(() => []), requestsOf(playerId).catch(() => []),
      optional('notification_prefs', 'player_id'), optional('notification_queue', 'player_id'), optional('market_listings', 'player_id'),
      optional('market_reports', 'reporter_id'), optional('market_contacts', 'player_id'), optional('event_group_members', 'player_id'),
    ]);
    return {
      format: 'JVT Padel personal data export', version: 1, generatedAt: iso(), app: E.APP_VERSION,
      note: 'Everything the app stores about you. Names of other players appear only where they played with or against you.',
      account: me,
      privacy: { preferences: prefs, consents: consents.map(consentOut), requests: requests.map((r) => reqOut(r)) },
      whatsapp: { preferences: waPrefs, messages: waMessages.map((m) => ({ at: m.created_at, event: m.event, status: m.status, to: m.recipient, text: m.body, sentAt: m.sent_at })) },
      tournaments: {
        entries: s.teams.filter((t) => inTeam.has(t.id)).map((t) => ({ tournamentId: t.tournamentId, tournament: tName(t.tournamentId), team: nm(t.playerIds), enrolledOn: t.enrolledOn })),
        waitingList: (s.waitingList || []).filter((w) => (w.playerIds || []).includes(playerId)).map((w) => ({ tournamentId: w.tournamentId, tournament: tName(w.tournamentId), at: w.at })),
        matches: s.matches.filter((m) => inTeam.has(m.homeTeamId) || inTeam.has(m.awayTeamId) || (m.homePlayerIds || []).includes(playerId) || (m.awayPlayerIds || []).includes(playerId)).map((m) => ({
          tournament: tName(m.tournamentId), stage: m.stage, round: m.round, date: m.date, time: m.time, status: m.status, homeScore: m.homeScore, awayScore: m.awayScore,
          home: nm((s.teams.find((t) => t.id === m.homeTeamId) || {}).playerIds || m.homePlayerIds), away: nm((s.teams.find((t) => t.id === m.awayTeamId) || {}).playerIds || m.awayPlayerIds) })),
      },
      leagues: {
        memberships: (s.leagueMembers || []).filter((x) => x.playerId === playerId),
        attendance: (s.leagueEntries || []).filter((x) => x.playerId === playerId || x.replacementId === playerId),
        matches: (s.leagueMatches || []).filter((m) => (m.homePlayerIds || []).includes(playerId) || (m.awayPlayerIds || []).includes(playerId)).map((m) => Object.assign({}, m, { home: nm(m.homePlayerIds), away: nm(m.awayPlayerIds) })),
        rankings: (s.leagueRankings || []).filter((x) => x.playerId === playerId),
        guestDays: (s.leagueGuests || []).filter((x) => x.playerId === playerId).map(({ createdBy, ...x }) => x),
      },
      playerMatches: (s.playerMatches || []).filter((m) => (m.teamA || []).includes(playerId) || (m.teamB || []).includes(playerId) || m.createdBy === playerId).map((m) => Object.assign({}, m, { teamA: nm(m.teamA), teamB: nm(m.teamB) })),
      alerts: (s.alerts || []).filter((a) => a.audience === 'PLAYER' && a.userId === playerId),
      events: eventGroups,
      marketplace: { listings, reports, contactsOpened: contacts },
      approvals: (s.approvalLog || []).filter((x) => x.playerId === playerId),
    };
  }

  // ------------------------------------------------------------ player routes
  async function overview(who) {
    const docs = await currentDocs();
    const me = must(await db.from('players').select(ACCOUNT_COLS).eq('id', who.userId).maybeSingle());
    const [prefs, consents, requests] = await Promise.all([prefsOf(who.userId), consentsOf(who.userId), requestsOf(who.userId)]);
    let wa = null; try { wa = must(await db.from('notification_prefs').select('whatsapp_enabled').eq('player_id', who.userId).maybeSingle()); } catch (e) { /* no WhatsApp tables */ }
    return ok({
      me: me ? { id: me.id, username: me.username, firstName: me.firstName, lastName: me.lastName, gender: me.gender, level: me.level, phone: me.phone, address: me.address, email: me.email,
        preferredSide: me.preferredSide, photoUrl: me.photoUrl, joinedOn: me.joinedOn, role: me.role, ranking: me.ranking, isJvtResident: me.is_jvt_resident !== false } : null,
      prefs, whatsappOperational: !wa || wa.whatsapp_enabled !== false,
      consents: consents.map(consentOut), requests: requests.map((r) => reqOut(r)), documents: docs, needsAck: needsAck(consents, docs),
      kinds: R.KINDS.map((k) => ({ key: k, label: R.KIND_LABEL[k] })),
    });
  }
  async function setPrefs(who, req) {
    const before = await prefsOf(who.userId);
    const patch = {};
    if (req.marketingWhatsapp !== undefined) patch.marketingWhatsapp = R.accepted(req.marketingWhatsapp);
    R.VISIBILITY.forEach(([key]) => { if (req[key] !== undefined) patch[key] = R.accepted(req[key]); });
    if (!Object.keys(patch).length) return fail('Nothing to change.');
    let after;
    try { after = await savePrefs(who.userId, patch); }
    catch (e) { if (/show_|allow_whatsapp/.test(String(e && e.message))) return fail('These switches are not set up on the server yet. Run supabase/61_player_privacy_defaults.sql in Supabase.'); throw e; }
    if (patch.marketingWhatsapp !== undefined && patch.marketingWhatsapp !== before.marketingWhatsapp) await consent(who.userId, 'MARKETING_WHATSAPP', patch.marketingWhatsapp, 'PRIVACY_CENTER', who.userId);
    for (const [key, , label] of R.VISIBILITY) {
      if (patch[key] !== undefined && patch[key] !== before[key]) await audit(who.userId, 'VISIBILITY', who.userId, '', label + (patch[key] ? ' switched on for other players.' : ' switched off for other players.'));
    }
    return ok({ prefs: after });
  }
  async function acceptDocs(who, req) {
    const kinds = Array.isArray(req.kinds) ? req.kinds.map(String) : ['PRIVACY', 'TERMS'];
    const docs = await currentDocs();
    if (kinds.includes('PRIVACY')) await consent(who.userId, 'PRIVACY_NOTICE', true, 'PRIVACY_CENTER', who.userId, docs);
    if (kinds.includes('TERMS')) await consent(who.userId, 'TERMS', true, 'PRIVACY_CENTER', who.userId, docs);
    return ok({ needsAck: needsAck(await consentsOf(who.userId), docs) });
  }
  async function newRequest(who, req) {
    const c = R.checkRequest(req);
    if (c.error) return fail(c.error);
    const mine = await requestsOf(who.userId), open = mine.filter((r) => R.OPEN_STATUSES.includes(r.status));
    if (open.length >= R.MAX_OPEN_REQUESTS) return fail('You already have ' + open.length + ' open requests. Wait for an answer, or cancel one first.');
    if (open.some((r) => r.kind === c.kind)) return fail('You already have an open request of this kind.');
    const row = { id: id('pr'), player_id: who.userId, kind: c.kind, status: 'OPEN', details: c.details, created_at: iso(), updated_at: iso() };
    must(await db.from('privacy_requests').insert(row));
    await audit(who.userId, 'REQUEST_CREATED', who.userId, row.id, c.kind);
    try {      // the admins see it in Organizer alerts too (the alert carries no personal data beyond the name)
      must(await db.from('alerts').insert({ id: id('al'), audience: 'ADMIN', userId: '', kind: 'STATUS', title: 'Privacy request', body: (R.KIND_LABEL[c.kind] || c.kind) + ' · open the Data Protection page', at: iso(), isRead: false, tournamentId: '', matchId: '' }));
    } catch (e) { /* the request is saved; the alert is a convenience */ }
    return ok({ request: reqOut(row) });
  }
  async function cancelRequest(who, req) {
    const r = must(await db.from('privacy_requests').select('*').eq('id', String(req.id || '')).maybeSingle());
    if (!r || r.player_id !== who.userId) return fail('Request not found.', { notFound: true });
    if (!R.OPEN_STATUSES.includes(r.status)) return fail('This request is already closed.');
    must(await db.from('privacy_requests').update({ status: 'CANCELLED', updated_at: iso(), closed_at: iso() }).eq('id', r.id));
    await audit(who.userId, 'REQUEST_CANCELLED', who.userId, r.id, r.kind);
    return ok();
  }

  // ------------------------------------------------------------ admin routes
  async function playersMap() { return new Map(must(await db.from('players').select('id,firstName,lastName,username')).map((p) => [p.id, p])); }
  async function adminDashboard() {
    const [reqs, incidents, players] = await Promise.all([must(await db.from('privacy_requests').select('*').order('seq', { ascending: false })), must(await db.from('security_incidents').select('id,status,severity')), playersMap()]);
    const count = (f) => reqs.filter(f).length;
    return ok({
      counts: { open: count((r) => r.status === 'OPEN'), inProgress: count((r) => r.status === 'IN_PROGRESS'), deletion: count((r) => r.kind === 'DELETION' && R.OPEN_STATUSES.includes(r.status)), closed: count((r) => !R.OPEN_STATUSES.includes(r.status)), incidentsOpen: incidents.filter((i) => i.status !== 'CLOSED').length },
      open: reqs.filter((r) => R.OPEN_STATUSES.includes(r.status)).map((r) => reqOut(r, players)),
      statuses: R.STATUSES, kinds: R.KINDS.map((k) => ({ key: k, label: R.KIND_LABEL[k] })),
    });
  }
  async function adminRequests(req) {
    let list = must(await db.from('privacy_requests').select('*').order('seq', { ascending: false }));
    if (req.status) list = list.filter((r) => r.status === req.status);
    if (req.kind) list = list.filter((r) => r.kind === req.kind);
    const players = await playersMap();
    return ok({ requests: list.slice(0, 300).map((r) => reqOut(r, players)) });
  }
  async function adminRequestUpdate(who, req) {
    const r = must(await db.from('privacy_requests').select('*').eq('id', String(req.id || '')).maybeSingle());
    if (!r) return fail('Request not found.', { notFound: true });
    const to = String(req.status || r.status).toUpperCase();
    const bad = R.checkStatusChange(r.status, to); if (bad) return fail(bad);
    const set = { status: to, updated_at: iso(), handled_by: who.userId };
    if (req.response !== undefined) set.response = String(req.response || '').trim().slice(0, 2000);
    if (req.targetDate !== undefined) set.target_date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.targetDate)) ? String(req.targetDate) : null;
    if (!R.OPEN_STATUSES.includes(to)) set.closed_at = iso();
    must(await db.from('privacy_requests').update(set).eq('id', r.id));
    await audit(who.userId, 'REQUEST_' + to, r.player_id, r.id, set.response ? 'Answer saved.' : '');
    if (to !== r.status && !R.OPEN_STATUSES.includes(to)) {
      try { must(await db.from('alerts').insert({ id: id('al'), audience: 'PLAYER', userId: r.player_id, kind: 'STATUS', title: 'Your privacy request', body: (R.KIND_LABEL[r.kind] || r.kind) + ': ' + to.toLowerCase().replace('_', ' ') + '. See Privacy & my data in the app.', at: iso(), isRead: false, tournamentId: '', matchId: '' })); } catch (e) { /* optional */ }
    }
    return ok();
  }
  async function blockersOf(playerId) {
    const s = readState ? await readState(['tournaments', 'teams', 'waitingList', 'leagues', 'leagueMembers']) : null;
    const out = [];
    if (s) {
      const running = (t) => String(t.status || '') !== 'closed' && String(t.stage || '') !== 'FINISHED';
      s.tournaments.filter(running).forEach((t) => {
        const inIt = s.teams.some((tm) => tm.tournamentId === t.id && (tm.playerIds || []).includes(playerId)) || (s.waitingList || []).some((w) => w.tournamentId === t.id && (w.playerIds || []).includes(playerId));
        if (inIt) out.push({ kind: 'TOURNAMENT', id: t.id, name: t.name });
      });
      (s.leagues || []).filter((l) => String(l.status || '') !== 'closed').forEach((l) => { if ((s.leagueMembers || []).some((m) => m.leagueId === l.id && m.playerId === playerId)) out.push({ kind: 'LEAGUE', id: l.id, name: l.name }); });
    }
    try { must(await db.from('market_listings').select('id,title,status').eq('player_id', playerId)).filter((l) => ['PENDING', 'CHANGES', 'PUBLISHED', 'PAUSED'].includes(l.status)).forEach((l) => out.push({ kind: 'LISTING', id: l.id, name: l.title })); } catch (e) { /* no marketplace */ }
    return out;
  }
  async function adminPlayer(who, req) {
    const pid = String(req.playerId || '');
    const p = must(await db.from('players').select(ACCOUNT_COLS).eq('id', pid).maybeSingle());
    if (!p) return fail('Player not found.', { notFound: true });
    await audit(who.userId, 'VIEWED', pid, '', 'Opened the person on the Data Protection page.');
    const [prefs, consents, requests, blockers] = await Promise.all([prefsOf(pid), consentsOf(pid), requestsOf(pid), blockersOf(pid)]);
    return ok({ player: { id: p.id, name: nameOf(p), username: p.username, role: p.role, joinedOn: p.joinedOn, approval: p.approval_status, anonymized: p.username === R.ANON_PREFIX + p.id },
      prefs, consents: consents.map(consentOut), requests: requests.map((r) => reqOut(r)), blockers, docs: await currentDocs() });
  }
  async function adminExport(who, req) {
    const pid = String(req.playerId || '');
    const data = await buildExport(pid);
    if (!data) return fail('Player not found.', { notFound: true });
    await audit(who.userId, 'EXPORTED_BY_ADMIN', pid, String(req.requestId || ''), 'Data export prepared for the person.');
    return ok({ data, filename: R.exportFileName(data.account.username, iso()) });
  }
  async function removeLoginAndPhoto(authId, photoUrl) {
    if (authId && auth && auth.deleteUser) { try { await auth.deleteUser(authId); } catch (e) { /* the login is unlinked already; a stray Auth user cannot sign in to the app */ } }
    const path = R.photoPath(photoUrl);
    if (path && storage && storage.remove) { try { await storage.remove([path], 'images'); } catch (e) { /* the link is gone from the profile */ } }
  }
  async function adminAnonymize(who, req) {
    const pid = String(req.playerId || '');
    const p = must(await db.from('players').select('id,username,role').eq('id', pid).maybeSingle());
    if (!p) return fail('Player not found.', { notFound: true });
    if (p.id === who.userId) return fail('You cannot anonymise your own account here.');
    if (String(req.confirm || '').trim().toLowerCase() !== String(p.username).toLowerCase()) return fail('Type the username ' + p.username + ' to confirm.');
    const { data, error } = await db.rpc('privacy_anonymize_player', { p: { playerId: pid, actorId: who.userId, requestId: String(req.requestId || '') } });
    if (error) throw new Error(error.message || String(error));
    if (!data || !data.ok) return fail((data && data.error) || 'Could not anonymise.', { blockers: (data && data.blockers) || [] });
    await removeLoginAndPhoto(data.authId, data.photoUrl);
    if (req.requestId) {
      try { must(await db.from('privacy_requests').update({ status: 'COMPLETED', updated_at: iso(), closed_at: iso(), handled_by: who.userId, response: 'Your account was deleted: your personal and contact details were removed. Match results stay in the tournament records under "Former player".' }).eq('id', String(req.requestId))); } catch (e) { /* the anonymisation itself succeeded */ }
    }
    return ok({ playerId: pid });
  }
  async function adminConsents(req) {
    let list = req.playerId ? await consentsOf(String(req.playerId)) : must(await db.from('privacy_consents').select('*').order('seq', { ascending: false }).limit(500));
    if (req.purpose) list = list.filter((c) => c.purpose === req.purpose);
    const players = await playersMap();
    const summary = {};
    const latest = new Map();
    list.forEach((c) => { const k = c.player_id + '|' + c.purpose; if (!latest.has(k)) latest.set(k, c); });
    latest.forEach((c) => { summary[c.purpose] = summary[c.purpose] || { granted: 0, refused: 0 }; summary[c.purpose][c.granted ? 'granted' : 'refused']++; });
    return ok({ consents: list.slice(0, 500).map((c) => Object.assign(consentOut(c), { playerId: c.player_id, playerName: nameOf(players.get(c.player_id)) })), summary });
  }
  async function adminDocuments() { return ok({ documents: must(await db.from('privacy_documents').select('*').order('created_at', { ascending: false })), current: await currentDocs() }); }
  async function adminDocumentSave(who, req) {
    const kind = String(req.kind || '').toUpperCase(), version = String(req.version || '').trim().slice(0, 20);
    if (!R.DOC_KINDS.includes(kind)) return fail('Choose the document.');
    if (!/^[0-9][0-9A-Za-z.-]*$/.test(version)) return fail('Write the version like 2.1.');
    const docId = kind.toLowerCase() + '-' + version;
    const exists = must(await db.from('privacy_documents').select('id').eq('id', docId).maybeSingle());
    if (exists) return fail('Version ' + version + ' already exists.');
    const url = String(req.url || R.FALLBACK_DOCS[kind].url).trim().slice(0, 200);
    if (!/^\/[A-Za-z0-9/#._-]*$|^https:\/\/[^\s"'<>]+$/.test(url)) return fail('The address must start with / or https://.');
    const makeCurrent = R.accepted(req.makeCurrent);
    if (makeCurrent) must(await db.from('privacy_documents').update({ status: 'RETIRED' }).eq('kind', kind).eq('status', 'CURRENT'));
    must(await db.from('privacy_documents').insert({ id: docId, kind, version, title: String(req.title || R.FALLBACK_DOCS[kind].title).slice(0, 120), url, summary: String(req.summary || '').slice(0, 1000),
      status: makeCurrent ? 'CURRENT' : 'DRAFT', published_at: makeCurrent ? iso() : null, created_at: iso(), created_by: who.userId }));
    await audit(who.userId, makeCurrent ? 'DOCUMENT_PUBLISHED' : 'DOCUMENT_DRAFTED', '', '', docId);
    return ok({ id: docId });
  }
  async function adminDocumentPublish(who, req) {
    const d = must(await db.from('privacy_documents').select('*').eq('id', String(req.id || '')).maybeSingle());
    if (!d) return fail('Document not found.', { notFound: true });
    if (d.status === 'CURRENT') return ok({ id: d.id });
    must(await db.from('privacy_documents').update({ status: 'RETIRED' }).eq('kind', d.kind).eq('status', 'CURRENT'));
    must(await db.from('privacy_documents').update({ status: 'CURRENT', published_at: iso() }).eq('id', d.id));
    await audit(who.userId, 'DOCUMENT_PUBLISHED', '', '', d.id);
    return ok({ id: d.id });
  }
  async function adminRetention() { return ok({ policies: must(await db.from('data_retention_policies').select('*').order('category')) }); }
  async function adminRetentionSave(who, req) {
    const cat = String(req.category || '');
    const row = must(await db.from('data_retention_policies').select('*').eq('category', cat).maybeSingle());
    if (!row) return fail('Unknown category.');
    const c = R.checkRetention(req); if (c.error) return fail(c.error);
    if (c.fields.enabled && !row.automated) return fail('This category is reviewed by hand: there is nothing to switch on.');
    must(await db.from('data_retention_policies').update(Object.assign(c.fields, { updated_at: iso(), updated_by: who.userId })).eq('category', cat));
    await audit(who.userId, 'RETENTION_SET', '', '', cat + ': ' + (c.fields.retention_days == null ? 'not decided' : c.fields.retention_days + ' days') + (c.fields.enabled ? ', on' : ', off'));
    return ok();
  }
  async function adminRetentionRun(who, req, run) {
    if (run && String(req.confirm || '') !== 'RUN') return fail('Type RUN to confirm.');
    const { data, error } = await db.rpc('privacy_retention', { p: { category: String(req.category || ''), run: !!run, actorId: who.userId } });
    if (error) throw new Error(error.message || String(error));
    if (!data || !data.ok) return fail((data && data.error) || 'Could not run.');
    if (run) for (let i = 0; i < Math.max((data.authIds || []).length, (data.photoUrls || []).length); i++) await removeLoginAndPhoto((data.authIds || [])[i], (data.photoUrls || [])[i]);
    return ok({ category: data.category, cutoff: data.cutoff, count: data.count, run: !!run });
  }
  async function adminIncidents() { return ok({ incidents: must(await db.from('security_incidents').select('*').order('seq', { ascending: false })) }); }
  async function adminIncidentSave(who, req) {
    const c = R.checkIncident(req); if (c.error) return fail(c.error);
    const f = Object.assign(c.fields, { updated_at: iso(), updated_by: who.userId });
    if (req.id) {
      const cur = must(await db.from('security_incidents').select('id').eq('id', String(req.id)).maybeSingle());
      if (!cur) return fail('Incident not found.', { notFound: true });
      must(await db.from('security_incidents').update(f).eq('id', cur.id));
      await audit(who.userId, 'INCIDENT_UPDATED', '', '', cur.id + ' ' + f.status);
      return ok({ id: cur.id });
    }
    const row = Object.assign({ id: id('si'), created_at: iso() }, f);
    must(await db.from('security_incidents').insert(row));
    await audit(who.userId, 'INCIDENT_CREATED', '', '', row.id + ' ' + row.severity);
    return ok({ id: row.id });
  }
  async function adminAudit(req) {
    let list = must(await db.from('privacy_audit').select('*').order('seq', { ascending: false }).limit(500));
    if (req.playerId) list = list.filter((a) => a.player_id === req.playerId);
    const players = await playersMap();
    return ok({ items: list.map((a) => ({ at: a.at, action: a.action, actor: nameOf(players.get(a.actor_id)) || (a.actor_id ? a.actor_id : 'system'), player: nameOf(players.get(a.player_id)), playerId: a.player_id, requestId: a.request_id, detail: a.detail })) });
  }

  // ------------------------------------------------------------ hooks for core.js
  /** After a registration: the acknowledgement and the (optional) marketing choice, with the versions shown on the form. */
  async function onRegister(player, f) {
    const docs = await currentDocs();
    await audit(player.id, 'AGE_CONFIRMED', player.id, '', 'Confirmed being 14 or older at registration.');
    await consent(player.id, 'PRIVACY_NOTICE', true, 'REGISTER', player.id, docs);
    await consent(player.id, 'TERMS', true, 'REGISTER', player.id, docs);
    const mk = R.accepted(f && f.marketingWhatsapp);
    await consent(player.id, 'MARKETING_WHATSAPP', mk, 'REGISTER', player.id, docs);
    await savePrefs(player.id, { marketingWhatsapp: mk });
  }
  /** 26dc: every privacy_preferences row, by player id. Without the table (60 not run yet) nobody has chosen anything: the private defaults apply. */
  async function visibilityRows() {
    const out = new Map();
    try {
      for (let from = 0; ; from += 1000) {
        const rows = must(await db.from('privacy_preferences').select('*').order('player_id').range(from, from + 999));
        rows.forEach((r) => out.set(r.player_id, r));
        if (rows.length < 1000) break;
      }
    } catch (e) { if (!missing(e)) throw e; }
    return out;
  }

  // ------------------------------------------------------------ routing
  const PLAYER = {
    'privacy/overview': (who) => overview(who),
    'privacy/export': async (who) => { const data = await buildExport(who.userId); await audit(who.userId, 'EXPORTED', who.userId, '', 'Downloaded my data.'); return ok({ data, filename: R.exportFileName(data.account.username, iso()) }); },
    'privacy/prefs/set': setPrefs,
    'privacy/consent/accept': acceptDocs,
    'privacy/request': newRequest,
    'privacy/request/cancel': cancelRequest,
  };
  const ADMIN = {
    'privacy/admin/dashboard': () => adminDashboard(),
    'privacy/admin/requests': (who, req) => adminRequests(req),
    'privacy/admin/request/update': adminRequestUpdate,
    'privacy/admin/player': adminPlayer,
    'privacy/admin/export': adminExport,
    'privacy/admin/anonymize': adminAnonymize,
    'privacy/admin/consents': (who, req) => adminConsents(req),
    'privacy/admin/documents': () => adminDocuments(),
    'privacy/admin/document/save': adminDocumentSave,
    'privacy/admin/document/publish': adminDocumentPublish,
    'privacy/admin/retention': () => adminRetention(),
    'privacy/admin/retention/save': adminRetentionSave,
    'privacy/admin/retention/preview': (who, req) => adminRetentionRun(who, req, false),
    'privacy/admin/retention/run': (who, req) => adminRetentionRun(who, req, true),
    'privacy/admin/incidents': () => adminIncidents(),
    'privacy/admin/incident/save': adminIncidentSave,
    'privacy/admin/audit': (who, req) => adminAudit(req),
  };

  async function handle(req) {
    const name = String(req.action || '');
    try {
      if (name === 'privacy/documents') return ok({ documents: await currentDocs() });
      const fn = PLAYER[name] || ADMIN[name];
      if (!fn) return fail('Unknown action.');
      const who = await whoIs(req.token);
      if (!who) return fail('Please sign in again.', { auth: true });
      if (ADMIN[name] && who.role !== 'admin') return fail('Only an admin can manage data protection.', { forbidden: true });
      return await fn(who, req);
    } catch (e) {
      if (missing(e)) return fail(NOT_SET_UP);
      return fail(String((e && e.message) || e));
    }
  }

  return { handle, onRegister, visibilityRows, buildExport, ROUTES: ['privacy/documents'].concat(Object.keys(PLAYER), Object.keys(ADMIN)) };
}
