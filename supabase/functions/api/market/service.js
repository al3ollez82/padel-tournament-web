// market/service.js - the Padel Community Marketplace's server routes (26cd-1, phase 2 of the Marketplace plan), inside the "api" edge function.
// Every route is in ROUTES with who may call it; anything else under market/ does not exist. The browser never decides access:
// the caller is whoIs(token) (role read from players each time; blocked and unapproved accounts are refused), and ownership,
// visibility, limits and status changes are all checked here. Status changes go through the SQL function market_write (one
// transaction, version check, audit row), and a trigger refuses any status jump that is not allowed.
// Replies follow the api convention: { ok: true, ... } or { ok: false, error }.
//
// Who: "member" = a JVT-resident player, an organizer or an admin (non-JVT players have no marketplace); "mod" = an admin, or an organizer
// whose moderation switch is on (the default); "admin" = role admin. Test players see and make test listings only.
//
//   market/meta                     kinds, categories, locations, conditions, labels, limits, guidelines, counts, what I may do     member
//   market/list { q, kind, category, location, condition[], min, max, availability, lf, days, sort, offset, limit }               member
//                                   published listings only (plus Completed / Resolved for 30 days), 24 a page, signed picture links
//   market/get { id }               one listing; counts a view; private details only for the owner and moderators                 who may see it
//   market/contact { id }           the wa.me link with the prepared message (the number is never in lists)                       member, not the owner
//   market/duplicates { title, excludeId }   similar titles among published listings and my open ones                              member
//   market/create { fields, images[], key }   a new listing, PENDING (key: a double click creates one)                            member who may post
//   market/update { id, version, fields }     edit; on a published or paused listing what players read becomes a revision          owner
//   market/image/add { id, data } | image/remove { id, imageId } | image/primary { id, imageId } | image/order { id, order[] }    owner (moderators may remove)
//   market/status { id, version, op }         resubmit | pause | reactivate | complete | renew | delete | withdrawEdit             owner
//   market/mine                     all my listings with status, reason, views, contacts and what I can do                         member
//   market/report { id, reason, details }     report a listing                                                                     member, not the owner
//   market/guidelines/accept        I accept the current community guidelines                                                     member
//   market/admin/dashboard { filter, q }      the statistics and the management table                                             mod
//   market/admin/get { id }         a listing with its waiting edit, private details, reports and history                         mod
//   market/admin/moderate { id, version, op, reason, days }       approve | reject | changes | suspend | reinstate | remove | feature |
//                                   unfeature | urgent | normal | extend | resolve | revisionApprove | revisionReject             mod, never on their own listing
//   market/admin/reports { status } | market/admin/report { listingId, decision: UPHOLD | DISMISS, note, op, reason }          mod
//   market/admin/categories | market/admin/locations { op: list | create | update | reorder, ... }                                 admin (list: mod)
//   market/admin/settings { patch? }                                                                                               admin
//   market/admin/access { playerId, canModerate, canPost }   canModerate: admin; canPost (stop a player posting): mod             mod
//   market/tick { secret }          expire listings, warn 3 days before, tidy old pictures (pg_cron, or run from whatsapp/tick)      cron secret or admin
//   market/health                   the setup check after a deploy                                                                admin

import * as R from './rules.js';

const SIGN_SECONDS = 3600;
const BUCKET = 'marketplace';
const CLEAN_AFTER_DAYS = 90;

export function makeMarket({ db, E, whoIs, storage = null, notify = null, defer = null, now = () => new Date(), cronSecret = '' }) {
  const ok = (o) => Object.assign({ ok: true }, o || {});
  const fail = (error, extra) => Object.assign({ ok: false, error }, extra || {});
  const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
  const rand = (n = 16) => globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, n);
  const iso = (v) => (v == null || v === '' ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString());
  const day = (v) => (v == null || v === '' ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
  const ms = (v) => (v ? new Date(v).getTime() : NaN);
  const nameOf = (p) => (p ? (String(p.firstName || '') + ' ' + String(p.lastName || '')).trim() || p.username || '' : '');
  const SYSTEM = { userId: '', role: 'system' };
  class UserError extends Error {}
  const rpc = async (fn, args) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) {
      const m = String(error.message || error), u = /market(_write)?: /.exec(m);
      if (u) throw new UserError(m.slice(u.index + u[0].length).replace(/^./, (c) => c.toUpperCase()));
      throw new Error(m);
    }
    return data;
  };

  // ------------------------------------------------------------ who is asking
  async function viewer(req) {
    const who = await whoIs(req.token);
    if (!who) return { error: fail('Please sign in again.', { auth: true }) };
    const me = must(await db.from('players').select('id,firstName,lastName,username,role,phone,is_jvt_resident,is_test_player').eq('id', who.userId).maybeSingle());
    const acc = must(await db.from('market_access').select('*').eq('player_id', who.userId).maybeSingle());
    const org = E.isOrganizerRole(who.role), admin = who.role === 'admin';
    const member = org || E.isJvtResident(me);
    return { who, me, org, admin, member, mod: admin || (org && (!acc || acc.can_moderate !== false)), canPost: member && (!acc || acc.can_post !== false), test: !org && !!(me && me.is_test_player) };
  }
  async function settings() {
    const r = must(await db.from('market_settings').select('*').eq('id', 'main').maybeSingle());
    return r || { id: 'main', enabled: true, expiry_days: 30, lf_expiry_days: 60, warn_days: 3, per_day: 5, max_open: 15, reports_per_day: 10, contacts_per_hour: 30, max_featured: 6, assisted_phone: '', guidelines: '', guidelines_version: 1 };
  }
  async function lists() {
    const [cats, locs] = await Promise.all([db.from('market_categories').select('*').order('sort').then(must), db.from('market_locations').select('*').order('sort').then(must)]);
    return { cats, locs, catMap: new Map(cats.map((c) => [c.id, c])), locMap: new Map(locs.map((c) => [c.id, c])) };
  }

  // ------------------------------------------------------------ loading and showing listings
  async function load(id) {
    if (!id || typeof id !== 'string') return null;
    let l = must(await db.from('market_listings').select('*').eq('id', id).maybeSingle());
    if (l && R.LIVE.includes(l.status) && R.effectiveStatus(l, now()) === 'EXPIRED') {      // the tick has not run yet: expire it now
      try { l = await rpc('market_write', { p: { id: l.id, to: 'EXPIRED', from: R.LIVE, action: 'EXPIRE', actor_id: '', actor_role: 'system' } }); } catch (_e) { /* someone else did */ }
      l = must(await db.from('market_listings').select('*').eq('id', id).maybeSingle());
    }
    return l;
  }
  const ownerDeleted = (l) => l.status === 'REMOVED' && !l.reason;
  /** Who may open a listing: moderators always; the owner unless they deleted it; others only while it is published (or recently completed). */
  function canSee(v, l) {
    if (!l) return false;
    if (v.mod) return true;
    if (l.player_id === v.who.userId) return !ownerDeleted(l);
    if (!!l.is_test !== v.test) return false;
    const s = R.effectiveStatus(l, now());
    return s === 'PUBLISHED' || (s === 'COMPLETED' && ms(l.closed_at) > now().getTime() - R.COMPLETED_DAYS * 86400000);
  }
  async function sign(paths) {
    const out = new Map();
    if (!paths.length || !storage || typeof storage.signedUrls !== 'function') return out;
    try { (await storage.signedUrls(paths, BUCKET, SIGN_SECONDS)).forEach((u, p) => out.set(p, u)); } catch (_e) { /* pictures show as missing */ }
    return out;
  }
  /** Rows -> what the browser gets. cards: the grid needs one picture each; full: the details page. */
  async function shape(rows, v, { cards = false } = {}) {
    if (!rows.length) return [];
    const ids = rows.map((l) => l.id), t = now();
    const [{ catMap, locMap }, lfs, imgs, people, revs, privs] = await Promise.all([
      lists(),
      db.from('market_lost_found').select('*').in('listing_id', ids).then(must),
      db.from('market_images').select('*').in('listing_id', ids).then(must),
      db.from('players').select('id,firstName,lastName,username').in('id', [...new Set(rows.map((l) => l.player_id))]).then(must),
      db.from('market_revisions').select('*').in('listing_id', ids).eq('status', 'PENDING').then(must),
      (v.mod || rows.some((l) => l.player_id === v.who.userId)) && !cards ? db.from('market_private_details').select('*').in('listing_id', ids).then(must) : Promise.resolve([]),
    ]);
    const P = new Map(people.map((p) => [p.id, p]));
    const priv = (l) => v.mod || l.player_id === v.who.userId;
    const shown = (l) => imgs.filter((i) => i.listing_id === l.id && (priv(l) || i.state !== 'PENDING')).sort((a, b) => a.sort - b.sort || String(a.created_at).localeCompare(String(b.created_at)));
    const pick = (l) => { const list = shown(l); if (!cards) return list; const p = list.find((i) => i.is_primary && i.state !== 'PENDING') || list.find((i) => i.state !== 'PENDING') || list[0]; return p ? [p] : []; };
    const urls = await sign([...new Set(rows.flatMap((l) => pick(l).map((i) => i.path)))]);
    return rows.map((l) => {
      const s = R.effectiveStatus(l, t), lf = lfs.find((x) => x.listing_id === l.id), cat = catMap.get(l.category_id), loc = locMap.get(l.location_id);
      const rev = revs.find((r) => r.listing_id === l.id), mine = l.player_id === v.who.userId;
      const o = {
        id: l.id, kind: l.kind, kindLabel: R.KIND_LABEL[l.kind], title: l.title, description: cards ? l.description.slice(0, 160) : l.description,
        categoryId: l.category_id || '', categoryName: cat ? cat.name : '', price: l.price == null ? null : Number(l.price), currency: l.currency,
        condition: l.condition, conditionLabel: R.CONDITION_LABEL[l.condition] || '', locationId: l.location_id || '', locationName: loc ? loc.name : '', locationText: l.location_text,
        status: s, statusLabel: R.STATUS_LABEL[s], outcome: l.outcome, outcomeLabel: R.OUTCOME_LABEL[l.outcome] || '',
        available: s === 'PUBLISHED', postedAt: iso(l.published_at || l.created_at), expiresAt: iso(l.expires_at), closedAt: iso(l.closed_at),
        featured: !!l.featured_until && ms(l.featured_until) > t.getTime(), priority: l.priority, playerName: nameOf(P.get(l.player_id)), mine,
        images: pick(l).map((i) => ({ id: i.id, url: urls.get(i.path) || '', primary: !!i.is_primary, ...(priv(l) ? { state: i.state } : {}) })),
        lf: lf ? { type: l.kind, date: day(lf.event_date), place: lf.place, extra: lf.extra, assisted: !!lf.assisted, resolvedAt: iso(lf.resolved_at), resolution: lf.resolution } : null,
      };
      if (priv(l)) {
        const pd = privs.find((x) => x.listing_id === l.id);
        Object.assign(o, {
          reason: l.reason, views: l.views, contacts: l.contacts, version: l.version, isTest: !!l.is_test, submittedAt: iso(l.submitted_at), approvedAt: iso(l.approved_at),
          contactMode: l.contact_mode, contactPhone: l.contact_phone, privateDetails: l.kind === 'FOUND' && !cards ? (pd ? pd.details : '') : undefined,
          revision: rev ? { id: rev.id, payload: rev.payload, createdAt: iso(rev.created_at) } : null, tab: R.mineTab(l, t),
          actions: mine ? R.ownerActions(l, t, !!rev) : [], modActions: v.mod && !mine ? R.modActions(l, t, !!rev) : [],
        });
        if (v.mod) o.playerId = l.player_id;
      }
      return o;
    });
  }
  const one = async (l, v) => (await shape([l], v))[0];

  // ------------------------------------------------------------ writes, alerts, WhatsApp
  async function write(l, who, action, to, extra = {}) {
    const p = { id: l.id, action, actor_id: who.userId, actor_role: who.role };
    if (to) p.to = to;
    if (extra.from) p.from = extra.from;
    if (extra.version != null && extra.version !== '') p.version = Number(extra.version);
    ['set', 'lf', 'revision', 'detail'].forEach((k) => { if (extra[k]) p[k] = extra[k]; });
    if (extra.reason != null) p.reason = extra.reason;
    return rpc('market_write', { p });
  }
  async function logOnly(l, who, action, reason, detail) {
    must(await db.from('market_moderation').insert({ listing_id: l.id, action, actor_id: who.userId, actor_role: who.role, from_status: l.status, to_status: l.status, reason: reason || '', detail: detail || {} }));
  }
  const stamp = () => now().toISOString().slice(0, 19) + 'Z';
  /** An in-app alert (kept 24 hours like every alert). The listing id is part of the alert id, so the engine's alertLink knows where a tap goes. */
  async function alert(audience, userId, l, title, body) {
    try {
      must(await db.from('alerts').insert({ id: 'mka_' + l.id + '_' + rand(8), audience, userId: audience === 'PLAYER' ? userId : '', kind: 'MARKET', title, body: String(body || '').slice(0, 300),
        at: stamp(), isRead: false, tournamentId: '', matchId: '' }));
    } catch (_e) { /* the listing still shows its status in My Marketplace and the management page */ }
  }
  const toOwner = (l, title, body) => alert('PLAYER', l.player_id, l, title, body);
  const toMods = (l, title, body) => alert('ADMIN', '', l, title, body);
  /** WhatsApp through the existing NotificationService (admin switch, player opt-out, test players never, once-only keys). */
  async function whatsapp(l, kind, data, who) {
    if (!notify || l.is_test) return;
    try {
      const p = must(await db.from('players').select('id,firstName,phone,is_test_player').eq('id', l.player_id).maybeSingle());
      if (!p) return;
      const b = notify.batch({ actorId: who ? who.userId : '' });
      b.sendMarketUpdate(p, Object.assign({ kind, title: l.title }, data || {}), { key: `mk:${kind}:${l.id}:${l.version}`, related: l.id });
      const q = await b.flush();
      if (q.queued.length) {
        const job = notify.processQueue({ ids: q.queued, limit: 5 }).catch((err) => { try { console.error('market notify: ' + ((err && err.message) || err)); } catch (_e) { /* no console */ } });
        if (defer) defer(job); else await job;
      }
    } catch (err) { try { console.error('market notify: ' + ((err && err.message) || err)); } catch (_e) { /* no console */ } }
  }
  const dayLabel = (v) => { const d = new Date(ms(v) + 4 * 3600000).toISOString().slice(0, 10); try { return E.longDay(d); } catch (_e) { return d; } };

  // ------------------------------------------------------------ pictures
  async function addImage(l, data, pending) {
    const m = /^data:([a-z/+.-]*);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(data || ''));
    if (!m) throw new UserError('Send the picture as a JPG, PNG or WebP file.');
    const b64 = m[2].replace(/\s+/g, '');
    if (b64.length > Math.ceil(R.MAX_IMAGE_BYTES / 3) * 4 + 8) throw new UserError('That picture is too large. Use one under 2 MB.');
    const bin = atob(b64), bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    if (bytes.length > R.MAX_IMAGE_BYTES) throw new UserError('That picture is too large. Use one under 2 MB.');
    const info = R.sniffImage(bytes);
    if (!info.mime) throw new UserError('That file is not a JPG, PNG or WebP picture.');
    if ((info.width || 0) > R.MAX_IMAGE_SIDE || (info.height || 0) > R.MAX_IMAGE_SIDE) throw new UserError('That picture is too big in pixels. Use one under 6000 x 6000.');
    const have = must(await db.from('market_images').select('id,state,sort,is_primary').eq('listing_id', l.id));
    const counted = have.filter((i) => i.state !== 'REMOVING');
    if (counted.length >= R.MAX_IMAGES) throw new UserError('A listing has at most 4 pictures. Remove one first.');
    if (!storage) throw new UserError('Pictures cannot be uploaded on this server.');
    const id = 'mi_' + rand(), path = `${l.id}/${rand(20)}.${R.EXT[info.mime]}`;
    await storage.put(path, bytes, info.mime, BUCKET);
    const live = have.filter((i) => i.state !== 'PENDING');
    try {
      must(await db.from('market_images').insert({ id, listing_id: l.id, path, mime: info.mime, bytes: bytes.length, width: info.width || 0, height: info.height || 0,
        is_primary: !pending && !live.some((i) => i.is_primary), sort: have.reduce((n, i) => Math.max(n, i.sort + 1), 0), state: pending ? 'PENDING' : 'LIVE' }));
    } catch (e) {
      try { await storage.remove([path], BUCKET); } catch (_e) { /* a stray file */ }
      if (/at most 4 pictures/.test(e.message)) throw new UserError('A listing has at most 4 pictures. Remove one first.');
      throw e;
    }
    return id;
  }
  async function dropImages(rows) {
    if (!rows.length) return;
    must(await db.from('market_images').delete().in('id', rows.map((i) => i.id)));
    try { if (storage) await storage.remove(rows.map((i) => i.path), BUCKET); } catch (_e) { /* a stray file is harmless */ }
  }
  async function fixPrimary(listingId) {
    const imgs = must(await db.from('market_images').select('id,state,sort,is_primary').eq('listing_id', listingId)).filter((i) => i.state !== 'PENDING').sort((a, b) => a.sort - b.sort);
    if (!imgs.length || imgs.some((i) => i.is_primary)) return;
    must(await db.from('market_images').update({ is_primary: true }).eq('id', imgs[0].id));
  }

  // ------------------------------------------------------------ revisions (edits of a live listing)
  async function pendingRevision(listingId) { return must(await db.from('market_revisions').select('*').eq('listing_id', listingId).eq('status', 'PENDING').maybeSingle()); }
  /** Adds to the waiting edit (or starts one). replace: the edit's text fields become exactly `review` (an edit back to the live text drops it). */
  async function reviseWith(l, review, who, replace = false) {
    const cur = await pendingRevision(l.id);
    if (cur) {
      const keep = replace ? (cur.payload && cur.payload.pictures ? { pictures: true } : {}) : (cur.payload || {});
      const payload = Object.assign({}, keep, review);
      if (!Object.keys(payload).length) { await write(l, who, 'EDIT_WITHDRAWN', null, { revision: { id: cur.id, decision: 'WITHDRAW' } }); return null; }
      must(await db.from('market_revisions').update({ payload }).eq('id', cur.id));
      return cur.id;
    }
    if (!Object.keys(review).length) return null;
    const id = 'mr_' + rand();
    must(await db.from('market_revisions').insert({ id, listing_id: l.id, payload: review }));
    await logOnly(l, who, 'EDIT_SUBMITTED', '', { fields: Object.keys(review) });
    await toMods(l, 'Marketplace: edited listing to approve', `${R.KIND_LABEL[l.kind]}: ${l.title}`);
    return id;
  }

  // ------------------------------------------------------------ the form's checks that need the database
  async function checkForm(input, v, st, kind) {
    const { cats, locs } = await lists();
    const res = R.validate(Object.assign({}, input, { kind }), {
      categories: new Set(cats.filter((c) => c.active).map((c) => c.id)), locations: new Set(locs.filter((c) => c.active).map((c) => c.id)),
      today: R.dubaiToday(now()), assistedPhone: st.assisted_phone,
    });
    if (res.fields && res.fields.contact_mode === 'REGISTERED' && !R.phoneDigits(v.me && v.me.phone)) {
      res.errors.push({ field: 'contactPhone', message: 'Your registered phone number cannot be used for WhatsApp. Enter another number for this listing.' });
    }
    return res;
  }
  const invalid = (errors) => fail(errors[0].message + (errors.length > 1 ? ' (+' + (errors.length - 1) + ' more)' : ''), { errors });
  async function similar(title, v, excludeId) {
    if (R.line(title).length < 3) return [];
    const rows = must(await db.from('market_listings').select('id,title,kind,status,player_id,is_test,expires_at').in('status', ['PUBLISHED', 'PENDING', 'PAUSED']));
    return rows.filter((l) => l.id !== excludeId && !!l.is_test === v.test && (l.player_id === v.who.userId || R.effectiveStatus(l, now()) === 'PUBLISHED'))
      .map((l) => ({ id: l.id, title: l.title, kind: l.kind, mine: l.player_id === v.who.userId, score: R.similarity(title, l.title) }))
      .filter((x) => x.score >= R.DUPLICATE_AT).sort((a, b) => b.score - a.score).slice(0, 5)
      .map((x) => ({ id: x.id, title: x.title, kind: x.kind, mine: x.mine }));
  }

  // ================================================================ routes
  const Rt = {};
  const route = (name, level, fn) => { Rt[name] = { level, fn }; };

  route('market/meta', 'member', async (req, v) => {
    const st = await settings(), { cats, locs } = await lists();
    const acc = must(await db.from('market_guideline_accepts').select('version').eq('player_id', v.who.userId).maybeSingle());
    const s = await rpc('market_search', { p: { limit: 1, test: v.test } });
    return ok({
      enabled: st.enabled !== false,
      kinds: R.KINDS.map((k) => ({ key: k, label: R.KIND_LABEL[k] })), conditions: R.CONDITIONS.map((k) => ({ key: k, label: R.CONDITION_LABEL[k] })),
      sorts: R.SORTS.map((k) => ({ key: k, label: R.SORT_LABEL[k] })), statuses: R.STATUSES.map((k) => ({ key: k, label: R.STATUS_LABEL[k] })),
      outcomes: R.OUTCOME_OF, outcomeLabels: R.OUTCOME_LABEL, reportReasons: R.REPORT_REASONS.map((k) => ({ key: k, label: R.REPORT_LABEL[k] })),
      categories: cats.filter((c) => c.active || v.admin).map((c) => ({ id: c.id, name: c.name, icon: c.icon, active: c.active })),
      locations: locs.filter((c) => c.active || v.admin).map((c) => ({ id: c.id, name: c.name, active: c.active })),
      counts: Object.assign({ SALE: 0, FREE: 0, WANTED: 0, LOST: 0, FOUND: 0 }, s.counts || {}),
      limits: { maxImages: R.MAX_IMAGES, maxImageBytes: R.MAX_IMAGE_BYTES, maxPrice: R.MAX_PRICE, expiryDays: st.expiry_days, lfExpiryDays: st.lf_expiry_days, perDay: st.per_day, maxOpen: st.max_open },
      guidelines: st.guidelines, guidelinesVersion: st.guidelines_version, guidelinesAccepted: !!acc && acc.version >= st.guidelines_version,
      assistedReturn: !!R.phoneDigits(st.assisted_phone), registeredPhoneUsable: !!R.phoneDigits(v.me && v.me.phone),
      can: { post: v.canPost && st.enabled !== false, moderate: v.mod, admin: v.admin }, isTest: v.test,
    });
  });

  route('market/list', 'member', async (req, v) => {
    const num = (x) => (x === undefined || x === null || x === '' || !isFinite(Number(x)) ? undefined : Number(x));
    const p = { test: v.test, q: R.line(req.q).slice(0, 80), offset: Math.max(0, Math.floor(num(req.offset) || 0)), limit: Math.min(48, Math.max(1, Math.floor(num(req.limit) || 24))) };
    const kind = String(req.kind || '').toUpperCase(); if (R.KINDS.includes(kind) || kind === 'LF') p.kind = kind;
    if (req.category) p.category = String(req.category);
    if (req.location) p.location = String(req.location);
    const cond = (Array.isArray(req.condition) ? req.condition : String(req.condition || '').split(',')).map((c) => String(c).toUpperCase()).filter((c) => R.CONDITIONS.includes(c));
    if (cond.length) p.condition = cond;
    if (num(req.min) !== undefined) p.min = Math.max(0, num(req.min));
    if (num(req.max) !== undefined) p.max = Math.max(0, num(req.max));
    const av = String(req.availability || '').toUpperCase(); if (['AVAILABLE', 'COMPLETED', 'ALL'].includes(av)) p.availability = av;
    const lf = String(req.lf || '').toUpperCase(); if (['LOST', 'FOUND', 'RESOLVED'].includes(lf)) { p.lf = lf; if (lf === 'RESOLVED' && !p.availability) p.availability = 'COMPLETED'; }
    if (num(req.days) !== undefined) p.days = Math.min(3650, Math.max(1, Math.floor(num(req.days))));
    const sort = String(req.sort || '').toUpperCase(); if (R.SORTS.includes(sort)) p.sort = sort;
    const r = await rpc('market_search', { p });
    const ids = (r.ids || []).map(String);
    const rows = ids.length ? must(await db.from('market_listings').select('*').in('id', ids)) : [];
    const order = new Map(ids.map((id, i) => [id, i]));
    rows.sort((a, b) => order.get(a.id) - order.get(b.id));
    return ok({ total: r.total || 0, offset: p.offset, limit: p.limit, counts: Object.assign({ SALE: 0, FREE: 0, WANTED: 0, LOST: 0, FOUND: 0 }, r.counts || {}), items: await shape(rows, v, { cards: true }) });
  });

  route('market/get', 'member', async (req, v) => {
    const l = await load(String(req.id || ''));
    if (!canSee(v, l)) return fail('Listing not found.', { notFound: true });
    if (l.player_id !== v.who.userId && R.effectiveStatus(l, now()) === 'PUBLISHED') { try { l.views = await rpc('market_bump', { p_id: l.id, p_what: 'view', p_player: v.who.userId }); } catch (_e) { /* a view not counted */ } }
    return ok({ listing: await one(l, v) });
  });

  route('market/contact', 'member', async (req, v) => {
    const st = await settings(), l = await load(String(req.id || ''));
    if (!canSee(v, l)) return fail('Listing not found.', { notFound: true });
    if (l.player_id === v.who.userId) return fail('This is your own listing.');
    if (R.effectiveStatus(l, now()) !== 'PUBLISHED') return fail('This listing is no longer available.');
    const recent = must(await db.from('market_contacts').select('seq').eq('player_id', v.who.userId).gte('at', new Date(now().getTime() - 3600000).toISOString()));
    if (recent.length >= st.contacts_per_hour) return fail('You have contacted many listings in the last hour. Please try again later.');
    let digits = '';
    if (l.contact_mode === 'ORGANIZER') digits = R.phoneDigits(st.assisted_phone);
    else if (l.contact_mode === 'OTHER') digits = R.phoneDigits(l.contact_phone);
    else digits = R.phoneDigits((must(await db.from('players').select('phone').eq('id', l.player_id).maybeSingle()) || {}).phone);
    if (!digits) return fail('This listing has no WhatsApp number that works. Please ask an organizer.');
    try { await rpc('market_bump', { p_id: l.id, p_what: 'contact', p_player: v.who.userId }); } catch (_e) { /* not counted */ }
    const text = R.contactMessage(l.kind, l.title);
    return ok({ url: R.waLink(digits, text), message: text, viaOrganizer: l.contact_mode === 'ORGANIZER' });
  });

  route('market/duplicates', 'member', async (req, v) => ok({ similar: await similar(req.title, v, String(req.excludeId || '')) }));

  route('market/guidelines/accept', 'member', async (req, v) => {
    const st = await settings();
    must(await db.from('market_guideline_accepts').upsert({ player_id: v.who.userId, version: st.guidelines_version, at: now().toISOString() }, { onConflict: 'player_id' }));
    return ok({ version: st.guidelines_version });
  });

  route('market/create', 'member', async (req, v) => {
    const st = await settings();
    if (st.enabled === false) return fail('The marketplace is closed for now.');
    if (!v.canPost) return fail('You cannot post in the marketplace. Please ask an organizer.', { forbidden: true });
    const acc = must(await db.from('market_guideline_accepts').select('version').eq('player_id', v.who.userId).maybeSingle());
    if (!acc || acc.version < st.guidelines_version) return fail('Please read and accept the community guidelines first.', { needGuidelines: true });
    const f = req.fields || {}, kind = String(f.kind || '').toUpperCase();
    const key = R.line(req.key).slice(0, 80);
    const id = key ? 'ml_' + [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(v.who.userId + ':' + key)))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('') : 'ml_' + rand();
    const dup = must(await db.from('market_listings').select('*').eq('id', id).maybeSingle());
    if (dup) return dup.player_id === v.who.userId ? ok({ duplicate: true, listing: await one(dup, v) }) : fail('Please try again.');
    const images = Array.isArray(req.images) ? req.images : [];
    if (images.length > R.MAX_IMAGES) return fail('A listing has at most 4 pictures.', { errors: [{ field: 'images', message: 'A listing has at most 4 pictures.' }] });
    const res = await checkForm(f, v, st, kind);
    if (res.errors.length) return invalid(res.errors);
    const mineRows = must(await db.from('market_listings').select('id,status,created_at').eq('player_id', v.who.userId));
    if (mineRows.filter((l) => ms(l.created_at) > now().getTime() - 86400000).length >= st.per_day) return fail(`You can post ${st.per_day} listing${st.per_day === 1 ? '' : 's'} a day. Please try again tomorrow.`);
    if (mineRows.filter((l) => !['COMPLETED', 'REMOVED', 'EXPIRED'].includes(l.status)).length >= st.max_open) return fail(`You already have ${st.max_open} open listings. Close or delete one first.`);
    const row = Object.assign({ id, player_id: v.who.userId, is_test: v.test, status: 'PENDING', submitted_at: now().toISOString() }, res.fields);
    must(await db.from('market_listings').insert(row));
    if (res.lf) must(await db.from('market_lost_found').insert(Object.assign({ listing_id: id }, res.lf)));
    if (res.privateDetails) must(await db.from('market_private_details').insert({ listing_id: id, details: res.privateDetails }));
    await logOnly(row, v.who, 'CREATE', '', { kind });
    const failed = [];
    for (const d of images) { try { await addImage(row, d, false); } catch (e) { failed.push(e instanceof UserError ? e.message : 'A picture could not be saved.'); } }
    const l = await load(id);
    await toOwner(l, 'Listing submitted', `"${l.title}" is waiting for an organizer's approval.`);
    await toMods(l, R.LF(kind) ? 'Marketplace: new Lost & Found listing' : 'Marketplace: new listing to approve', `${R.KIND_LABEL[kind]}: ${l.title}`);
    return ok({ listing: await one(l, v), similar: await similar(l.title, v, l.id), imageErrors: failed });
  });

  /** The owner's listing, or "not found" (no hint that someone else's listing exists). */
  async function ownListing(req, v) {
    const l = await load(String(req.id || ''));
    if (!l || l.player_id !== v.who.userId || ownerDeleted(l)) return { error: fail('Listing not found.', { notFound: true }) };
    return { l };
  }

  route('market/update', 'member', async (req, v) => {
    const st = await settings(), g = await ownListing(req, v); if (g.error) return g.error;
    const l = g.l, s = R.effectiveStatus(l, now());
    if (!R.EDITABLE.includes(s)) return fail('This listing can no longer be edited.');
    if (req.version != null && Number(req.version) !== l.version) return fail('This listing was changed somewhere else. Reload and try again.', { conflict: true });
    const lf = R.LF(l.kind) ? must(await db.from('market_lost_found').select('*').eq('listing_id', l.id).maybeSingle()) : null;
    const pd = l.kind === 'FOUND' ? must(await db.from('market_private_details').select('*').eq('listing_id', l.id).maybeSingle()) : null;
    const rev = R.LIVE.includes(s) ? await pendingRevision(l.id) : null;
    // the form as it stands (live values, with any waiting edit on top), then the changes sent
    const base = Object.assign(R.flat(l, lf, pd ? pd.details : (l.kind === 'FOUND' ? '' : null)), rev ? rev.payload : {});
    const cur = { title: base.title, description: base.description, categoryId: base.category_id || '', price: base.price, condition: base.condition, locationId: base.location_id || '',
      locationText: base.location_text, contactMode: base.contact_mode === 'ORGANIZER' ? 'REGISTERED' : base.contact_mode, contactPhone: base.contact_phone,
      eventDate: base.event_date || '', place: base.place, extra: base.extra, privateDetails: base.private_details, assisted: lf ? lf.assisted : false };
    const res = await checkForm(Object.assign(cur, req.fields || {}), v, st, l.kind);
    if (res.errors.length) return invalid(res.errors);
    const next = R.flat(res.fields, res.lf, res.privateDetails);
    const live = R.flat(l, lf, pd ? pd.details : (l.kind === 'FOUND' ? '' : null));
    const { now: direct, review } = R.splitEdit(live, next);
    const assistedChanged = !!(lf && res.lf && lf.assisted !== res.lf.assisted);
    if (R.LIVE.includes(s)) {
      // live listing: price, location and contact at once; what players read waits for approval
      if (Object.keys(direct).length || assistedChanged) {
        const upd = must(await db.from('market_listings').update(Object.assign({}, direct, { updated_at: now().toISOString(), version: l.version + 1 })).eq('id', l.id).eq('version', l.version).select());
        if (!upd || !upd.length) return fail('This listing was changed somewhere else. Reload and try again.', { conflict: true });
        if (assistedChanged) must(await db.from('market_lost_found').update({ assisted: res.lf.assisted }).eq('listing_id', l.id));
        await logOnly(l, v.who, 'EDIT', '', { fields: Object.keys(direct).concat(assistedChanged ? ['assisted'] : []) });
      }
      if (Object.keys(review).length || rev) await reviseWith(await load(l.id), review, v.who, true);
    } else {
      // not public: the whole edit applies; it is read again by an organizer before it goes live
      const cols = {}; ['title', 'description', 'category_id', 'condition', 'price', 'location_id', 'location_text', 'contact_mode', 'contact_phone'].forEach((k) => { cols[k] = res.fields[k]; });
      const upd = must(await db.from('market_listings').update(Object.assign(cols, { updated_at: now().toISOString(), version: l.version + 1 })).eq('id', l.id).eq('version', l.version).select());
      if (!upd || !upd.length) return fail('This listing was changed somewhere else. Reload and try again.', { conflict: true });
      if (res.lf) must(await db.from('market_lost_found').update(res.lf).eq('listing_id', l.id));
      if (l.kind === 'FOUND') must(await db.from('market_private_details').upsert({ listing_id: l.id, details: res.privateDetails || '' }, { onConflict: 'listing_id' }));
      await logOnly(l, v.who, 'EDIT', '', { fields: Object.keys(Object.assign({}, direct, review)) });
    }
    const after = await load(l.id);
    return ok({ listing: await one(after, v), needsApproval: R.LIVE.includes(s) && Object.keys(review).length > 0, similar: await similar(after.title, v, l.id) });
  });

  route('market/image/add', 'member', async (req, v) => {
    const g = await ownListing(req, v); if (g.error) return g.error;
    const l = g.l, s = R.effectiveStatus(l, now());
    if (!R.EDITABLE.includes(s)) return fail('This listing can no longer be edited.');
    const pending = R.LIVE.includes(s);
    const imageId = await addImage(l, req.data, pending);
    if (pending) await reviseWith(l, { pictures: true }, v.who);
    else await logOnly(l, v.who, 'PICTURE_ADDED', '', { imageId });
    return ok({ imageId, needsApproval: pending, listing: await one(await load(l.id), v) });
  });

  route('market/image/remove', 'member', async (req, v) => {
    const l = await load(String(req.id || ''));
    const own = l && l.player_id === v.who.userId && !ownerDeleted(l);
    if (!l || (!own && !v.mod)) return fail('Listing not found.', { notFound: true });
    const img = must(await db.from('market_images').select('*').eq('id', String(req.imageId || '')).maybeSingle());
    if (!img || img.listing_id !== l.id) return fail('Picture not found.');
    const s = R.effectiveStatus(l, now());
    if (own && !R.EDITABLE.includes(s)) return fail('This listing can no longer be edited.');
    if (own && R.LIVE.includes(s) && img.state === 'LIVE') {      // players keep seeing it until the edit is approved
      must(await db.from('market_images').update({ state: 'REMOVING', is_primary: false }).eq('id', img.id));
      await reviseWith(l, { pictures: true }, v.who);
    } else {
      await dropImages([img]);
      await logOnly(l, v.who, own ? 'PICTURE_REMOVED' : 'PICTURE_REMOVED_BY_ORGANIZER', String(req.reason || '').slice(0, 300), { imageId: img.id });
    }
    await fixPrimary(l.id);
    return ok({ listing: await one(await load(l.id), v) });
  });

  route('market/image/primary', 'member', async (req, v) => {
    const g = await ownListing(req, v); if (g.error) return g.error;
    const imgs = must(await db.from('market_images').select('id,state').eq('listing_id', g.l.id));
    const img = imgs.find((i) => i.id === String(req.imageId || ''));
    if (!img || img.state === 'REMOVING' || (img.state === 'PENDING' && R.LIVE.includes(R.effectiveStatus(g.l, now())))) return fail('Choose one of the pictures players can see.');
    must(await db.from('market_images').update({ is_primary: false }).eq('listing_id', g.l.id));
    must(await db.from('market_images').update({ is_primary: true }).eq('id', img.id));
    return ok({ listing: await one(await load(g.l.id), v) });
  });

  route('market/image/order', 'member', async (req, v) => {
    const g = await ownListing(req, v); if (g.error) return g.error;
    const order = Array.isArray(req.order) ? req.order.map(String) : [];
    const imgs = must(await db.from('market_images').select('id').eq('listing_id', g.l.id));
    if (order.length !== imgs.length || !imgs.every((i) => order.includes(i.id))) return fail('Send every picture once.');
    for (let i = 0; i < order.length; i++) must(await db.from('market_images').update({ sort: i }).eq('id', order[i]));
    return ok({ listing: await one(await load(g.l.id), v) });
  });

  route('market/status', 'member', async (req, v) => {
    const st = await settings(), g = await ownListing(req, v); if (g.error) return g.error;
    const l = g.l, s = R.effectiveStatus(l, now()), action = String(req.op || '');
    const rev = R.LIVE.includes(s) ? await pendingRevision(l.id) : null;
    if (!R.ownerActions(l, now(), !!rev).includes(action)) return fail('That cannot be done with this listing now.');
    const ver = { version: req.version }, t = now().toISOString();
    let out;
    if (action === 'resubmit' || action === 'renew') {
      if (action === 'renew' && st.enabled === false) return fail('The marketplace is closed for now.');
      out = await write(l, v.who, action === 'renew' ? 'RENEW' : 'RESUBMIT', 'PENDING', Object.assign(ver, { from: [s], set: { reason: '', submitted_at: t, expiry_warned_at: '' } }));
      await toMods(out, 'Marketplace: listing resubmitted', `${R.KIND_LABEL[l.kind]}: ${l.title}`);
      await toOwner(out, 'Listing submitted', `"${l.title}" is waiting for an organizer's approval.`);
    } else if (action === 'pause') out = await write(l, v.who, 'PAUSE', 'PAUSED', Object.assign(ver, { from: ['PUBLISHED'] }));
    else if (action === 'reactivate') out = await write(l, v.who, 'REACTIVATE', 'PUBLISHED', Object.assign(ver, { from: ['PAUSED'] }));
    else if (action === 'complete') {
      const outcome = R.OUTCOME_OF[l.kind];
      out = await write(l, v.who, 'COMPLETE', 'COMPLETED', Object.assign(ver, { from: [l.status], set: { outcome, closed_at: t, featured_until: '' },
        lf: R.LF(l.kind) ? { resolved_at: t, resolution: outcome } : null }));
      if (rev) await write(out, v.who, 'EDIT_WITHDRAWN', null, { revision: { id: rev.id, decision: 'WITHDRAW' } });
      await toOwner(out, 'Marked ' + R.OUTCOME_LABEL[outcome].toLowerCase(), `"${l.title}" is now marked ${R.OUTCOME_LABEL[outcome].toLowerCase()}. Thank you!`);
    } else if (action === 'delete') {
      out = await write(l, v.who, 'DELETE', 'REMOVED', Object.assign(ver, { from: [l.status], set: { reason: '', featured_until: '' } }));
      if (rev) await write(out, v.who, 'EDIT_WITHDRAWN', null, { revision: { id: rev.id, decision: 'WITHDRAW' } });
      return ok({ deleted: true });
    } else if (action === 'withdrawEdit') out = await write(l, v.who, 'EDIT_WITHDRAWN', null, Object.assign(ver, { revision: { id: rev.id, decision: 'WITHDRAW' } }));
    return ok({ listing: await one(await load(l.id), v) });
  });

  route('market/mine', 'member', async (req, v) => {
    const rows = must(await db.from('market_listings').select('*').eq('player_id', v.who.userId)).filter((l) => !ownerDeleted(l))
      .sort((a, b) => String(iso(b.created_at)).localeCompare(String(iso(a.created_at))));
    const items = await shape(rows, v, { cards: true });
    const counts = {}; items.forEach((x) => { counts[x.tab] = (counts[x.tab] || 0) + 1; });
    return ok({ items, counts });
  });

  route('market/report', 'member', async (req, v) => {
    const st = await settings(), l = await load(String(req.id || ''));
    if (!canSee(v, l) || ownerDeleted(l)) return fail('Listing not found.', { notFound: true });
    if (l.player_id === v.who.userId) return fail('You cannot report your own listing.');
    const reason = String(req.reason || '').toUpperCase();
    if (!R.REPORT_REASONS.includes(reason)) return fail('Choose a reason.');
    const details = R.block(req.details).slice(0, 500);
    if (reason === 'OTHER' && details.length < 5) return fail('Tell us what the concern is.');
    const mineToday = must(await db.from('market_reports').select('id').eq('reporter_id', v.who.userId).gte('created_at', new Date(now().getTime() - 86400000).toISOString()));
    if (mineToday.length >= st.reports_per_day) return fail('You have sent many reports today. Please try again tomorrow.');
    try { must(await db.from('market_reports').insert({ id: 'mrp_' + rand(), listing_id: l.id, reporter_id: v.who.userId, reason, details })); }
    catch (e) { if (/market_reports_one_open|duplicate|unique/i.test(e.message)) return fail('You already reported this listing. An organizer will look at it.'); throw e; }
    await logOnly(l, v.who, 'REPORTED', R.REPORT_LABEL[reason], { reason });
    await toMods(l, 'Marketplace: listing reported', `${R.REPORT_LABEL[reason]}: ${l.title}`);
    return ok({ reported: true });
  });

  // ---------------------------------------------------------------- moderation
  route('market/admin/dashboard', 'mod', async (req, v) => {
    const t = now();
    const [rows, reps, revs] = await Promise.all([
      db.from('market_listings').select('*').then(must), db.from('market_reports').select('listing_id,status').eq('status', 'OPEN').then(must),
      db.from('market_revisions').select('listing_id').eq('status', 'PENDING').then(must)]);
    const openRep = new Map(); reps.forEach((r) => openRep.set(r.listing_id, (openRep.get(r.listing_id) || 0) + 1));
    const hasRev = new Set(revs.map((r) => r.listing_id));
    const eff = (l) => R.effectiveStatus(l, t), visible = rows.filter((l) => !ownerDeleted(l));
    const live = (k) => visible.filter((l) => l.kind === k && eff(l) === 'PUBLISHED').length;
    const stats = {
      total: visible.filter((l) => l.status !== 'REMOVED').length, pending: visible.filter((l) => eff(l) === 'PENDING' || hasRev.has(l.id)).length,
      published: visible.filter((l) => eff(l) === 'PUBLISHED').length, sale: live('SALE'), free: live('FREE'), wanted: live('WANTED'), lost: live('LOST'), found: live('FOUND'),
      resolved: visible.filter((l) => R.LF(l.kind) && l.status === 'COMPLETED').length, reported: openRep.size,
    };
    const filter = String(req.filter || 'ALL').toUpperCase(), q = R.line(req.q).toLowerCase();
    const keep = {
      ALL: () => true, PENDING: (l) => eff(l) === 'PENDING' || hasRev.has(l.id), SALE: (l) => l.kind === 'SALE', FREE: (l) => l.kind === 'FREE', WANTED: (l) => l.kind === 'WANTED',
      LOST: (l) => l.kind === 'LOST', FOUND: (l) => l.kind === 'FOUND', REPORTED: (l) => openRep.has(l.id), SUSPENDED: (l) => l.status === 'SUSPENDED', COMPLETED: (l) => l.status === 'COMPLETED',
    }[filter] || (() => true);
    let list = visible.filter(keep).filter((l) => !q || (l.id + ' ' + l.title + ' ' + l.description).toLowerCase().includes(q));
    const people = list.length ? must(await db.from('players').select('id,firstName,lastName,username').in('id', [...new Set(list.map((l) => l.player_id))])) : [];
    const P = new Map(people.map((p) => [p.id, p])), { catMap } = await lists();
    if (filter === 'PENDING') list.sort((a, b) => (a.priority === 'URGENT' ? 0 : 1) - (b.priority === 'URGENT' ? 0 : 1) || ms(a.submitted_at) - ms(b.submitted_at));
    else list.sort((a, b) => (a.priority === 'URGENT' && eff(a) === 'PENDING' ? 0 : 1) - (b.priority === 'URGENT' && eff(b) === 'PENDING' ? 0 : 1) || ms(b.submitted_at) - ms(a.submitted_at));
    const off = Math.max(0, Number(req.offset) || 0);
    return ok({ stats, filter, total: list.length, offset: off, rows: list.slice(off, off + 50).map((l) => ({
      id: l.id, title: l.title, kind: l.kind, kindLabel: R.KIND_LABEL[l.kind], playerName: nameOf(P.get(l.player_id)), playerId: l.player_id,
      categoryName: (catMap.get(l.category_id) || {}).name || '', submittedAt: iso(l.submitted_at), status: eff(l), statusLabel: R.STATUS_LABEL[eff(l)],
      priority: l.priority, openReports: openRep.get(l.id) || 0, editWaiting: hasRev.has(l.id), isTest: !!l.is_test, own: l.player_id === v.who.userId, version: l.version,
    })) });
  });

  route('market/admin/get', 'mod', async (req, v) => {
    const l = await load(String(req.id || ''));
    if (!l) return fail('Listing not found.', { notFound: true });
    const [hist, reps] = await Promise.all([
      db.from('market_moderation').select('*').eq('listing_id', l.id).order('seq', { ascending: false }).limit(100).then(must),
      db.from('market_reports').select('*').eq('listing_id', l.id).order('created_at', { ascending: false }).then(must)]);
    const people = must(await db.from('players').select('id,firstName,lastName,username').in('id', [...new Set(hist.map((h) => h.actor_id).concat(reps.map((r) => r.reporter_id), reps.map((r) => r.reviewed_by)).filter(Boolean))]));
    const P = new Map(people.map((p) => [p.id, p]));
    return ok({ listing: await one(l, v),
      history: hist.map((h) => ({ action: h.action, by: h.actor_role === 'system' ? 'System' : nameOf(P.get(h.actor_id)) || h.actor_role, role: h.actor_role, from: h.from_status, to: h.to_status, reason: h.reason, detail: h.detail, at: iso(h.at) })),
      reports: reps.map((r) => ({ id: r.id, reason: r.reason, reasonLabel: R.REPORT_LABEL[r.reason], details: r.details, status: r.status, by: nameOf(P.get(r.reporter_id)), at: iso(r.created_at), reviewedBy: nameOf(P.get(r.reviewed_by)), note: r.note })) });
  });

  async function moderate(l, v, action, req) {
    const st = await settings(), t = now(), s = R.effectiveStatus(l, t);
    const rev = await pendingRevision(l.id);
    if (l.player_id === v.who.userId) return fail('You cannot moderate your own listing. Another organizer or an admin has to.', { forbidden: true });
    if (!R.modActions(l, t, !!rev).includes(action)) return fail('That cannot be done with this listing now.');
    const reason = R.block(req.reason).slice(0, 500), ver = { version: req.version };
    const needReason = ['reject', 'changes', 'suspend', 'remove', 'revisionReject'];
    if (needReason.includes(action) && reason.length < 3) return fail('Write the reason for the player.', { errors: [{ field: 'reason', message: 'Write the reason for the player.' }] });
    const days = Math.min(365, Math.max(1, Math.floor(Number(req.days) || 0))) || null;
    let out;
    switch (action) {
      case 'approve': {
        const exp = R.expiryFrom(l.kind, st, t).toISOString();
        out = await write(l, v.who, 'APPROVE', 'PUBLISHED', Object.assign(ver, { from: ['PENDING'], set: { reason: '', approved_at: t.toISOString(), approved_by: v.who.userId, published_at: t.toISOString(), expires_at: exp, expiry_warned_at: '' } }));
        await toOwner(out, 'Listing approved', `"${l.title}" is now published.`);
        await whatsapp(out, 'approved', {}, v.who);
        break;
      }
      case 'reject':
        out = await write(l, v.who, 'REJECT', 'REJECTED', Object.assign(ver, { from: ['PENDING'], reason, set: { reason } }));
        await toOwner(out, 'Listing not approved', `"${l.title}": ${reason}`);
        await whatsapp(out, 'rejected', { reason }, v.who);
        break;
      case 'changes':
        out = await write(l, v.who, 'REQUEST_CHANGES', 'CHANGES', Object.assign(ver, { from: ['PENDING'], reason, set: { reason } }));
        await toOwner(out, 'Changes requested', `"${l.title}": ${reason}`);
        await whatsapp(out, 'changes', { reason }, v.who);
        break;
      case 'suspend':
        out = await write(l, v.who, 'SUSPEND', 'SUSPENDED', Object.assign(ver, { from: ['PUBLISHED', 'PAUSED'], reason, set: { reason, featured_until: '' } }));
        await toOwner(out, 'Listing suspended', `"${l.title}": ${reason}`);
        break;
      case 'reinstate': {
        const exp = ms(l.expires_at) > t.getTime() ? undefined : R.expiryFrom(l.kind, st, t).toISOString();
        out = await write(l, v.who, 'REINSTATE', 'PUBLISHED', Object.assign(ver, { from: ['SUSPENDED'], reason, set: Object.assign({ reason: '' }, exp ? { expires_at: exp, expiry_warned_at: '' } : {}) }));
        await toOwner(out, 'Listing published again', `"${l.title}" is visible again.`);
        break;
      }
      case 'remove':
        out = await write(l, v.who, 'REMOVE', 'REMOVED', Object.assign(ver, { from: [l.status], reason, set: { reason, featured_until: '' } }));
        if (rev) await write(out, v.who, 'EDIT_WITHDRAWN', null, { revision: { id: rev.id, decision: 'REJECT' }, reason });
        await toOwner(out, 'Listing removed', `"${l.title}": ${reason}`);
        break;
      case 'feature': {
        const live = must(await db.from('market_listings').select('id,featured_until,status').eq('status', 'PUBLISHED')).filter((x) => x.id !== l.id && ms(x.featured_until) > t.getTime());
        if (live.length >= st.max_featured) return fail(`At most ${st.max_featured} listings can be featured at a time.`);
        out = await write(l, v.who, 'FEATURE', null, Object.assign(ver, { from: ['PUBLISHED'], set: { featured_until: new Date(t.getTime() + (days || 7) * 86400000).toISOString() } }));
        break;
      }
      case 'unfeature': out = await write(l, v.who, 'UNFEATURE', null, Object.assign(ver, { set: { featured_until: '' } })); break;
      case 'urgent': out = await write(l, v.who, 'URGENT', null, Object.assign(ver, { set: { priority: 'URGENT' } })); break;
      case 'normal': out = await write(l, v.who, 'NOT_URGENT', null, Object.assign(ver, { set: { priority: 'NORMAL' } })); break;
      case 'extend': {
        const d = days || (R.LF(l.kind) ? st.lf_expiry_days : st.expiry_days);
        const from = Math.max(t.getTime(), ms(l.expires_at) || 0);
        out = await write(l, v.who, 'EXTEND', s === 'EXPIRED' ? 'PUBLISHED' : null, Object.assign(ver, { from: [l.status], detail: { days: d }, set: { expires_at: new Date(from + d * 86400000).toISOString(), expiry_warned_at: '' } }));
        await toOwner(out, 'Listing extended', `"${l.title}" now runs until ${dayLabel(out.expires_at)}.`);
        break;
      }
      case 'resolve': {
        const outcome = R.OUTCOME_OF[l.kind];
        out = await write(l, v.who, 'RESOLVE', 'COMPLETED', Object.assign(ver, { from: [l.status], reason, set: { outcome, closed_at: t.toISOString(), featured_until: '' }, lf: { resolved_at: t.toISOString(), resolution: outcome } }));
        if (rev) await write(out, v.who, 'EDIT_WITHDRAWN', null, { revision: { id: rev.id, decision: 'WITHDRAW' } });
        await toOwner(out, 'Marked ' + R.OUTCOME_LABEL[outcome].toLowerCase(), `An organizer marked "${l.title}" ${R.OUTCOME_LABEL[outcome].toLowerCase()}.`);
        break;
      }
      case 'revisionApprove':
        out = await write(l, v.who, 'EDIT_APPROVED', null, Object.assign(ver, { revision: { id: rev.id, decision: 'APPROVE' } }));
        await toOwner(out, 'Your changes are live', `The edit to "${out.title}" is approved.`);
        break;
      case 'revisionReject':
        out = await write(l, v.who, 'EDIT_REJECTED', null, Object.assign(ver, { revision: { id: rev.id, decision: 'REJECT' }, reason }));
        await toOwner(out, 'Your changes were not approved', `"${l.title}": ${reason}`);
        break;
      default: return fail('Unknown action.');
    }
    return ok({ listing: await one(await load(l.id), v) });
  }
  route('market/admin/moderate', 'mod', async (req, v) => {
    const l = await load(String(req.id || ''));
    if (!l) return fail('Listing not found.', { notFound: true });
    return moderate(l, v, String(req.op || ''), req);
  });

  route('market/admin/reports', 'mod', async (req) => {
    const status = ['OPEN', 'UPHELD', 'DISMISSED'].includes(String(req.status || '').toUpperCase()) ? String(req.status).toUpperCase() : 'OPEN';
    const reps = must(await db.from('market_reports').select('*').eq('status', status).order('created_at', { ascending: false })).slice(0, 200);
    const ls = reps.length ? must(await db.from('market_listings').select('id,title,kind,status,player_id,version').in('id', [...new Set(reps.map((r) => r.listing_id))])) : [];
    const people = must(await db.from('players').select('id,firstName,lastName,username').in('id', [...new Set(reps.map((r) => r.reporter_id).concat(ls.map((l) => l.player_id)))]));
    const P = new Map(people.map((p) => [p.id, p])), L = new Map(ls.map((l) => [l.id, l]));
    const groups = [];
    reps.forEach((r) => {
      let g = groups.find((x) => x.listingId === r.listing_id);
      if (!g) { const l = L.get(r.listing_id) || {}; g = { listingId: r.listing_id, title: l.title, kind: l.kind, status: l.status, version: l.version, owner: nameOf(P.get(l.player_id)), reports: [] }; groups.push(g); }
      g.reports.push({ id: r.id, reason: r.reason, reasonLabel: R.REPORT_LABEL[r.reason], details: r.details, by: nameOf(P.get(r.reporter_id)), at: iso(r.created_at), note: r.note });
    });
    return ok({ status, groups });
  });

  route('market/admin/report', 'mod', async (req, v) => {
    const l = await load(String(req.listingId || req.id || ''));
    if (!l) return fail('Listing not found.', { notFound: true });
    const decision = String(req.decision || '').toUpperCase();
    if (!['UPHOLD', 'DISMISS'].includes(decision)) return fail('Choose Uphold or Dismiss.');
    const open = must(await db.from('market_reports').select('id').eq('listing_id', l.id).eq('status', 'OPEN'));
    if (!open.length) return fail('There are no open reports on this listing.');
    if (l.player_id === v.who.userId) return fail('You cannot review reports on your own listing.', { forbidden: true });
    const note = R.block(req.note).slice(0, 500);
    if (decision === 'UPHOLD' && req.op) {
      const r = await moderate(l, v, String(req.op), req);
      if (!r.ok) return r;
    }
    for (const r of open) must(await db.from('market_reports').update({ status: decision === 'UPHOLD' ? 'UPHELD' : 'DISMISSED', reviewed_by: v.who.userId, reviewed_at: now().toISOString(), note }).eq('id', r.id));
    await logOnly(await load(l.id), v.who, decision === 'UPHOLD' ? 'REPORTS_UPHELD' : 'REPORTS_DISMISSED', note, { reports: open.length, action: req.op || '' });
    return ok({ reviewed: open.length });
  });

  // ---------------------------------------------------------------- admin lists, settings, access
  const slug = (s) => R.line(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'item';
  function listAdmin(table) {
    return async (req, v) => {
      const op = String(req.op || 'list');
      const all = must(await db.from(table).select('*').order('sort'));
      const out = () => ok({ items: all.map((c) => ({ id: c.id, name: c.name, icon: c.icon, active: c.active, sort: c.sort })) });
      if (op === 'list') return out();
      if (!v.admin) return fail('Only an admin can change this list.', { forbidden: true });
      const name = R.line(req.name);
      const clash = (id) => all.some((c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase());
      if (op === 'create' || (op === 'update' && req.name !== undefined)) {
        if (name.length < 1 || name.length > 40) return fail('Enter a name of up to 40 characters.');
        if (clash(op === 'update' ? String(req.id) : '')) return fail('That name is already in the list.');
      }
      if (op === 'create') {
        let id = slug(name), n = 2; while (all.some((c) => c.id === id)) id = slug(name).slice(0, 26) + '-' + n++;
        const row = { id, name, sort: all.reduce((m, c) => Math.max(m, c.sort), 0) + 1 };
        if (table === 'market_categories') row.icon = R.line(req.icon).slice(0, 20);
        must(await db.from(table).insert(row));
      } else if (op === 'update') {
        const c = all.find((x) => x.id === String(req.id || ''));
        if (!c) return fail('Not found.');
        const set = {};
        if (req.name !== undefined) set.name = name;
        if (req.active !== undefined) set.active = req.active === true || req.active === 'true';
        if (req.icon !== undefined && table === 'market_categories') set.icon = R.line(req.icon).slice(0, 20);
        if (Object.keys(set).length) must(await db.from(table).update(set).eq('id', c.id));
      } else if (op === 'reorder') {
        const ids = Array.isArray(req.ids) ? req.ids.map(String) : [];
        if (ids.length !== all.length || !all.every((c) => ids.includes(c.id))) return fail('Send every item once.');
        for (let i = 0; i < ids.length; i++) must(await db.from(table).update({ sort: i + 1 }).eq('id', ids[i]));
      } else return fail('Unknown action.');
      return ok({ items: must(await db.from(table).select('*').order('sort')).map((c) => ({ id: c.id, name: c.name, icon: c.icon, active: c.active, sort: c.sort })) });
    };
  }
  route('market/admin/categories', 'mod', listAdmin('market_categories'));
  route('market/admin/locations', 'mod', listAdmin('market_locations'));

  const SETTING_KEYS = { expiryDays: ['expiry_days', 1, 365], lfExpiryDays: ['lf_expiry_days', 1, 365], warnDays: ['warn_days', 0, 30], perDay: ['per_day', 1, 100], maxOpen: ['max_open', 1, 200],
    reportsPerDay: ['reports_per_day', 1, 100], contactsPerHour: ['contacts_per_hour', 1, 500], maxFeatured: ['max_featured', 0, 50] };
  const settingsOut = (st) => ({ enabled: st.enabled !== false, expiryDays: st.expiry_days, lfExpiryDays: st.lf_expiry_days, warnDays: st.warn_days, perDay: st.per_day, maxOpen: st.max_open,
    reportsPerDay: st.reports_per_day, contactsPerHour: st.contacts_per_hour, maxFeatured: st.max_featured, assistedPhone: st.assisted_phone, guidelines: st.guidelines, guidelinesVersion: st.guidelines_version });
  route('market/admin/settings', 'admin', async (req, v) => {
    const st = await settings(), patch = req.patch;
    if (!patch || typeof patch !== 'object') return ok({ settings: settingsOut(st) });
    const set = {}, errors = [];
    Object.keys(SETTING_KEYS).forEach((k) => {
      if (patch[k] === undefined) return;
      const [col, lo, hi] = SETTING_KEYS[k], n = Number(patch[k]);
      if (!Number.isInteger(n) || n < lo || n > hi) errors.push({ field: k, message: `Use a whole number from ${lo} to ${hi}.` }); else set[col] = n;
    });
    if (patch.enabled !== undefined) set.enabled = patch.enabled === true || patch.enabled === 'true';
    if (patch.assistedPhone !== undefined) {
      const raw = R.line(patch.assistedPhone), d = R.phoneDigits(raw);
      if (raw && !d) errors.push({ field: 'assistedPhone', message: 'Enter a WhatsApp number with its country code, or leave it empty.' }); else set.assisted_phone = d ? '+' + d : '';
    }
    if (patch.guidelines !== undefined) {
      const g = R.block(patch.guidelines);
      if (g.length < 20 || g.length > 3000) errors.push({ field: 'guidelines', message: 'The guidelines need 20 to 3,000 characters.' });
      else if (g !== st.guidelines) { set.guidelines = g; set.guidelines_version = st.guidelines_version + 1; }
    }
    if (errors.length) return invalid(errors);
    if (Object.keys(set).length) must(await db.from('market_settings').update(Object.assign(set, { updated_by: v.who.userId, updated_at: now().toISOString() })).eq('id', 'main'));
    return ok({ settings: settingsOut(await settings()) });
  });

  route('market/admin/access', 'mod', async (req, v) => {
    if (req.playerId) {
      const p = must(await db.from('players').select('id,role').eq('id', String(req.playerId)).maybeSingle());
      if (!p) return fail('Player not found.');
      const set = {};
      if (req.canModerate !== undefined) {
        if (!v.admin) return fail('Only an admin can change who moderates.', { forbidden: true });
        if (p.role !== 'organizer') return fail('Only organizers have a moderation switch (admins always moderate).');
        set.can_moderate = req.canModerate === true || req.canModerate === 'true';
      }
      if (req.canPost !== undefined) {
        if (p.id === v.who.userId) return fail('You cannot change your own posting switch.');
        if (E.isOrganizerRole(p.role) && !v.admin) return fail('Only an admin can stop an organizer from posting.', { forbidden: true });
        set.can_post = req.canPost === true || req.canPost === 'true';
      }
      if (!Object.keys(set).length) return fail('Nothing to change.');
      const cur = must(await db.from('market_access').select('*').eq('player_id', p.id).maybeSingle());
      must(await db.from('market_access').upsert(Object.assign({ player_id: p.id, can_moderate: cur ? cur.can_moderate : true, can_post: cur ? cur.can_post : true }, set, { updated_by: v.who.userId, updated_at: now().toISOString() }), { onConflict: 'player_id' }));
    }
    const rows = must(await db.from('market_access').select('*'));
    const orgs = must(await db.from('players').select('id,firstName,lastName,username,role').in('role', ['organizer', 'admin']));
    const blockedIds = rows.filter((r) => r.can_post === false).map((r) => r.player_id);
    const blocked = blockedIds.length ? must(await db.from('players').select('id,firstName,lastName,username,role').in('id', blockedIds)) : [];
    const A = new Map(rows.map((r) => [r.player_id, r]));
    return ok({
      moderators: orgs.map((p) => ({ id: p.id, name: nameOf(p), role: p.role, canModerate: p.role === 'admin' || !A.has(p.id) || A.get(p.id).can_moderate !== false })).sort((a, b) => a.name.localeCompare(b.name)),
      cannotPost: blocked.map((p) => ({ id: p.id, name: nameOf(p), role: p.role })).sort((a, b) => a.name.localeCompare(b.name)),
    });
  });

  // ---------------------------------------------------------------- schedule and setup check
  async function tick() {
    const st = await settings(), t = now(), res = { expired: 0, warned: 0, cleaned: 0 };
    const rows = must(await db.from('market_listings').select('*').in('status', ['PUBLISHED', 'PAUSED']));
    for (const l of rows) {
      try {
        if (ms(l.expires_at) <= t.getTime()) {
          const out = await write(l, SYSTEM, 'EXPIRE', 'EXPIRED', { from: R.LIVE });
          await toOwner(out, 'Listing expired', `"${l.title}" has expired. Renew it from My Marketplace if it is still current.`);
          res.expired++;
        } else if (l.status === 'PUBLISHED' && !l.expiry_warned_at && st.warn_days > 0 && ms(l.expires_at) - t.getTime() <= st.warn_days * 86400000) {
          const out = await write(l, SYSTEM, 'EXPIRY_WARNING', null, { set: { expiry_warned_at: t.toISOString() } });
          await toOwner(out, 'Listing expires soon', `"${l.title}" expires on ${dayLabel(l.expires_at)}.`);
          await whatsapp(out, 'expiring', { dateLabel: dayLabel(l.expires_at) }, SYSTEM);
          res.warned++;
        }
      } catch (_e) { /* the next run tries again */ }
    }
    // pictures of listings removed or expired long ago
    const old = must(await db.from('market_listings').select('id,status,updated_at').in('status', ['REMOVED', 'EXPIRED']).lte('updated_at', new Date(t.getTime() - CLEAN_AFTER_DAYS * 86400000).toISOString()));
    if (old.length) {
      const imgs = must(await db.from('market_images').select('*').in('listing_id', old.map((l) => l.id)));
      if (imgs.length) { await dropImages(imgs); res.cleaned = imgs.length; }
    }
    return res;
  }

  route('market/health', 'admin', async () => {
    const checks = [];
    const check = async (name, fn) => { try { const r = await fn(); checks.push({ name, ok: r !== false, detail: typeof r === 'string' ? r : '' }); } catch (e) { checks.push({ name, ok: false, detail: String(e.message || e).slice(0, 200) }); } };
    for (const t of ['market_listings', 'market_images', 'market_lost_found', 'market_private_details', 'market_revisions', 'market_moderation', 'market_reports', 'market_categories', 'market_locations', 'market_settings', 'market_access', 'market_views', 'market_contacts', 'market_guideline_accepts']) {
      await check('table ' + t, async () => { must(await db.from(t).select('*').limit(1)); return true; });
    }
    await check('function market_write', async () => { try { await rpc('market_write', { p: { id: '__health__' } }); return false; } catch (e) { return e instanceof UserError ? true : String(e.message); } });
    await check('function market_search', async () => { const r = await rpc('market_search', { p: { limit: 1 } }); return typeof r.total === 'number'; });
    await check('settings row', async () => !!must(await db.from('market_settings').select('id').eq('id', 'main').maybeSingle()));
    await check('picture links (storage.signedUrls)', async () => !!(storage && typeof storage.signedUrls === 'function'));
    await check('organizer number for assisted returns', async () => (R.phoneDigits((await settings()).assisted_phone) ? true : 'Not set: "Return through an organizer" is hidden.'));
    await check('WhatsApp messages', async () => (notify ? true : 'WhatsApp is not set up: in-app alerts only.'));
    return ok({ checks, healthy: checks.every((c) => c.ok) });
  });

  // ---------------------------------------------------------------- dispatch
  async function handle(req) {
    try {
      const name = String(req.action || '');
      if (name === 'market/tick') {
        const secretOk = !!cronSecret && typeof req.secret === 'string' && req.secret.length === cronSecret.length && req.secret === cronSecret;
        if (!secretOk) { const v = await viewer(req); if (v.error) return v.error; if (!v.admin) return fail('Only an admin can run this.', { forbidden: true }); }
        return ok(await tick());
      }
      const r = Rt[name];
      if (!r) return fail('Unknown action.');
      const v = await viewer(req);
      if (v.error) return v.error;
      if (!v.member) return fail('The marketplace is for JVT community members.', { forbidden: true });
      if (r.level === 'mod' && !v.mod) return fail('Only organizers can manage the marketplace.', { forbidden: true });
      if (r.level === 'admin' && !v.admin) return fail('Only an admin can do this.', { forbidden: true });
      if (!v.mod && name !== 'market/meta' && (await settings()).enabled === false) return fail('The marketplace is closed for now.');
      return await r.fn(req, v);
    } catch (e) {
      if (e instanceof UserError) return fail(e.message);
      return fail(String((e && e.message) || e));
    }
  }

  return { handle, tick, ROUTES: Object.keys(Rt).concat(['market/tick']) };
}
