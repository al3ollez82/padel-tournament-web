// service.js - NotificationService: the one place that turns "something happened" into a WhatsApp message.
//
//   send*(recipient, data)  -> renders the template, checks the switches and the player's own choice, and QUEUES the message
//   processQueue()          -> sends what is due through the provider, with retries and exponential back-off
//   status / logs / audit / retry / settings / prefs  -> the admin WhatsApp page and the profile switch
//
// Business logic never talks to a provider: it calls send*(). The provider is passed in (UltraMsg, Meta Cloud API or the
// mock), so swapping providers changes nothing here. Every state change of a message writes one row to notification_audit.
//
// Tables (supabase/42_whatsapp_notifications.sql): notification_queue (queue + history), notification_audit (append-only),
// notification_prefs (per player on/off), notification_settings (admin switches).
import { render, EVENTS, EVENT_LABEL, MARKETING_EVENTS } from './templates.js';

export const STATUSES = ['QUEUED', 'SENDING', 'RETRY', 'SENT', 'FAILED', 'SKIPPED'];
export const DEFAULT_SETTINGS = Object.freeze({
  enabled: false,                                         // master switch: off until an admin turns it on
  events: Object.freeze(Object.fromEntries(EVENTS.map((e) => [e, true]))),
  reminderMinutes: 120,                                   // match reminders go out this long before the start
});
const BACKOFF_MIN = [1, 5, 15, 60, 180];                  // minutes to wait after attempt 1, 2, 3, ... (then FAILED)

/** Digits of an international number, or '' when it is not usable. Same rule as the app's "Contact on WhatsApp" link. */
export function phoneDigits(phone, defaultCountry = '971') {
  let d = String(phone == null ? '' : phone).replace(/\D/g, '');
  if (d.indexOf('00') === 0) d = d.slice(2);
  else if (d.charAt(0) === '0' && d.length >= 9 && d.length <= 10) d = defaultCountry + d.slice(1);
  return d.length >= 8 && d.length <= 15 ? d : '';
}
/** For logs shown on screen and in the audit: +9715*****567 */
export function maskPhone(d) {
  const s = String(d || '');
  return s.length < 7 ? (s ? '+' + s : '') : '+' + s.slice(0, 4) + '*'.repeat(Math.max(0, s.length - 7)) + s.slice(-3);
}

export function makeNotificationService({
  db, provider, now = () => new Date(), brand = 'JVT Padel Community', appUrl = '', defaultCountry = '971',
  sendGapMs = 1200, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxAttempts = 5, log = () => {},
} = {}) {
  const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
  const newId = (p) => p + '_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString();
  const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

  // ------------------------------------------------------------ audit (append-only)
  async function audit(rows) {
    const list = (Array.isArray(rows) ? rows : [rows]).map((r) => ({
      id: newId('na'), at: iso(now()), queue_id: r.queue_id || '', event: r.event || '', player_id: r.player_id || '',
      recipient: maskPhone(r.recipient), action: r.action, provider: r.provider || provider.name, provider_message_id: r.provider_message_id || '',
      attempt: r.attempt || 0, detail: String(r.detail || '').slice(0, 500), actor_id: r.actor_id || '',
    }));
    for (const part of chunks(list, 200)) must(await db.from('notification_audit').insert(part));
  }

  // ------------------------------------------------------------ settings and player preferences
  async function getSettings() {
    const row = must(await db.from('notification_settings').select('id,value').eq('id', 'whatsapp').maybeSingle());
    let v = {}; try { v = row && row.value ? JSON.parse(row.value) : {}; } catch (_e) { v = {}; }
    return { enabled: v.enabled === true, events: { ...DEFAULT_SETTINGS.events, ...(v.events || {}) }, reminderMinutes: Math.min(1440, Math.max(15, Number(v.reminderMinutes) || DEFAULT_SETTINGS.reminderMinutes)) };
  }
  async function saveSettings(patch, actorId = '') {
    const cur = await getSettings();
    const next = {
      enabled: patch.enabled === undefined ? cur.enabled : patch.enabled === true,
      events: { ...cur.events },
      reminderMinutes: patch.reminderMinutes === undefined ? cur.reminderMinutes : Math.min(1440, Math.max(15, Number(patch.reminderMinutes) || cur.reminderMinutes)),
    };
    Object.keys(patch.events || {}).forEach((k) => { if (EVENTS.includes(k)) next.events[k] = patch.events[k] === true; });
    must(await db.from('notification_settings').upsert({ id: 'whatsapp', value: JSON.stringify(next), updated_at: iso(now()), updated_by: actorId }, { onConflict: 'id' }));
    await audit({ action: 'SETTINGS', actor_id: actorId, detail: JSON.stringify(next) });
    return next;
  }
  /** Player ids that switched WhatsApp off. No row = on (the default). */
  async function optedOut(ids) {
    const out = new Set();
    for (const part of chunks([...new Set(ids.filter(Boolean))], 200)) {
      must(await db.from('notification_prefs').select('player_id,whatsapp_enabled').in('player_id', part)).forEach((r) => { if (r.whatsapp_enabled === false) out.add(r.player_id); });
    }
    return out;
  }
  /** 26da: players who opted in to marketing messages (privacy_preferences; no row or no table = not opted in). */
  async function marketingOptIns(ids) {
    const out = new Set();
    try {
      for (const part of chunks([...new Set(ids.filter(Boolean))], 200)) {
        must(await db.from('privacy_preferences').select('player_id,marketing_whatsapp').in('player_id', part)).forEach((r) => { if (r.marketing_whatsapp === true) out.add(r.player_id); });
      }
    } catch (e) { /* 60_data_protection.sql not run yet: nobody has opted in */ }
    return out;
  }
  async function getPref(playerId) {
    const row = must(await db.from('notification_prefs').select('player_id,whatsapp_enabled').eq('player_id', playerId).maybeSingle());
    return { whatsappEnabled: !row || row.whatsapp_enabled !== false };
  }
  async function setPref(playerId, enabled) {
    must(await db.from('notification_prefs').upsert({ player_id: playerId, whatsapp_enabled: !!enabled, updated_at: iso(now()) }, { onConflict: 'player_id' }));
    await audit({ action: enabled ? 'OPT_IN' : 'OPT_OUT', player_id: playerId, actor_id: playerId, detail: enabled ? 'Player turned WhatsApp notifications on.' : 'Player turned WhatsApp notifications off.' });
    return { whatsappEnabled: !!enabled };
  }

  // ------------------------------------------------------------ queueing
  /**
   * A batch collects send* calls and writes them in a few queries (one draw can message 32 players).
   * recipient: a player row { id, firstName, phone, is_test_player } (or { phone } for a direct number).
   * key: dedupe key; the same key is never queued twice (so a re-saved score or a retried request does not spam).
   */
  function batch(opts = {}) {
    const items = [];
    const add = (event) => (recipient, data = {}, o = {}) => { items.push({ event, recipient: recipient || {}, data, key: o.key || '', related: o.related || '', actorId: o.actorId || opts.actorId || '' }); };
    const b = {
      sendRegistrationConfirmation: add('registration'),
      sendPartnerInvitation: add('partner_invitation'),
      sendPartnerAccepted: add('partner_accepted'),
      sendDrawReleased: add('draw_released'),
      sendMatchReminder: add('match_reminder'),
      sendAttendanceConfirmation: add('attendance'),
      sendResultsNotification: add('results'),
      sendWinnerNotification: add('winner'),
      sendEventUpdate: add('event_update'),      // v26bz: Events module
      sendMarketUpdate: add('market_update'),    // 26cd: Padel Community Marketplace
      sendPromotion: add('promotion'),           // 26da: marketing, opt-in only (checked in enqueue)
      get size() { return items.length; },
      flush: () => enqueue(items.splice(0), opts),
    };
    return b;
  }

  async function enqueue(items, opts = {}) {
    const res = { queued: [], skipped: 0, duplicates: 0, ignored: 0 };
    if (!items.length) return res;
    const settings = opts.settings || await getSettings();
    // master switch / event switch: nothing is written at all (no history noise while WhatsApp is off)
    const live = items.filter((it) => opts.force || (settings.enabled && settings.events[it.event] !== false));
    res.ignored = items.length - live.length;
    if (!live.length) return res;
    // dedupe: keys already in the queue, and repeats inside this batch
    const seen = new Set();
    const keys = live.map((it) => it.key).filter(Boolean);
    for (const part of chunks([...new Set(keys)], 200)) must(await db.from('notification_queue').select('dedupe_key').in('dedupe_key', part)).forEach((r) => seen.add(r.dedupe_key));
    const off = await optedOut(live.map((it) => it.recipient.id));
    const optIn = live.some((it) => MARKETING_EVENTS.includes(it.event)) ? await marketingOptIns(live.filter((it) => MARKETING_EVENTS.includes(it.event)).map((it) => it.recipient.id)) : new Set();
    const t = iso(now());
    const rows = [];
    for (const it of live) {
      if (it.key && seen.has(it.key)) { res.duplicates++; continue; }
      if (it.key) seen.add(it.key);
      const p = it.recipient, to = phoneDigits(p.phone, defaultCountry);
      let why = '';
      if (p.is_test_player === true) why = 'Test player: never messaged.';
      else if (p.id && off.has(p.id)) why = 'The player turned WhatsApp notifications off.';
      else if (MARKETING_EVENTS.includes(it.event) && !(p.id && optIn.has(p.id))) why = 'Marketing: the player has not opted in to club news.';
      else if (!to) why = 'No valid phone number.';
      const body = render(it.event, it.data, { brand, appUrl, name: p.firstName || '' });
      rows.push({
        id: newId('nq'), created_at: t, updated_at: t, event: it.event, channel: 'whatsapp', player_id: p.id || '', recipient: to,
        body, data: JSON.stringify(it.data || {}), dedupe_key: it.key || null, related_id: it.related || '', actor_id: it.actorId || '',
        status: why ? 'SKIPPED' : 'QUEUED', attempts: 0, max_attempts: maxAttempts, next_attempt_at: t, last_error: why, provider: provider.name, provider_message_id: '', sent_at: null,
      });
    }
    for (const part of chunks(rows, 200)) {
      try { must(await db.from('notification_queue').insert(part)); }
      catch (e) {      // another request queued one of these keys at the same moment: insert one by one, skipping duplicates
        if (!/duplicate|unique/i.test(String(e.message))) throw e;
        for (const r of part) { try { must(await db.from('notification_queue').insert(r)); } catch (e2) { if (!/duplicate|unique/i.test(String(e2.message))) throw e2; r.status = 'DUPLICATE'; res.duplicates++; } }
      }
    }
    const written = rows.filter((r) => r.status !== 'DUPLICATE');
    await audit(written.map((r) => ({ queue_id: r.id, event: r.event, player_id: r.player_id, recipient: r.recipient, action: r.status, actor_id: r.actor_id, detail: r.status === 'SKIPPED' ? r.last_error : EVENT_LABEL[r.event] || r.event })));
    written.forEach((r) => { if (r.status === 'QUEUED') res.queued.push(r.id); else res.skipped++; });
    return res;
  }

  // ------------------------------------------------------------ sending
  function backoffMs(attempt) { return BACKOFF_MIN[Math.min(BACKOFF_MIN.length - 1, Math.max(0, attempt - 1))] * 60000; }

  /** Sends one claimed row. Returns 'SENT' | 'RETRY' | 'FAILED'. */
  async function deliver(row) {
    const attempt = (Number(row.attempts) || 0) + 1;
    try {
      const r = await provider.send({ to: row.recipient, body: row.body, referenceId: row.id });
      must(await db.from('notification_queue').update({ status: 'SENT', attempts: attempt, sent_at: iso(now()), updated_at: iso(now()), provider: provider.name, provider_message_id: r.id || '', last_error: '' }).eq('id', row.id));
      await audit({ queue_id: row.id, event: row.event, player_id: row.player_id, recipient: row.recipient, action: 'SENT', attempt, provider_message_id: r.id || '', actor_id: row.actor_id });
      return 'SENT';
    } catch (e) {
      const msg = String((e && e.message) || e).slice(0, 500);
      const again = e && e.retryable !== false && attempt < (Number(row.max_attempts) || maxAttempts);
      const status = again ? 'RETRY' : 'FAILED';
      must(await db.from('notification_queue').update({ status, attempts: attempt, updated_at: iso(now()), provider: provider.name, last_error: msg, next_attempt_at: iso(new Date(now().getTime() + (again ? backoffMs(attempt) : 0))) }).eq('id', row.id));
      await audit({ queue_id: row.id, event: row.event, player_id: row.player_id, recipient: row.recipient, action: status, attempt, detail: msg, actor_id: row.actor_id });
      log('whatsapp ' + status.toLowerCase() + ': ' + row.id + ' ' + msg);
      return status;
    }
  }

  /**
   * Sends every due message (QUEUED, or RETRY whose time has come), oldest first, at most `limit`.
   * A row is claimed (status -> SENDING) before it is sent, so two workers never send the same message.
   */
  async function processQueue({ limit = 25, ids = null } = {}) {
    const out = { sent: 0, retry: 0, failed: 0 };
    let q = db.from('notification_queue').select('*').in('status', ['QUEUED', 'RETRY']).lte('next_attempt_at', iso(now()));
    if (ids && ids.length) q = q.in('id', ids.slice(0, 500));
    const due = must(await q.order('seq').limit(limit));
    let first = true;
    for (const row of due) {
      const claimed = must(await db.from('notification_queue').update({ status: 'SENDING', updated_at: iso(now()) }).eq('id', row.id).eq('status', row.status).select('id'));
      if (!claimed || !claimed.length) continue;              // someone else took it
      if (!first && sendGapMs > 0) await sleep(sendGapMs);    // a short gap between messages keeps the WhatsApp number healthy
      first = false;
      const r = await deliver(row);
      out[r === 'SENT' ? 'sent' : r === 'RETRY' ? 'retry' : 'failed']++;
    }
    return out;
  }
  /** A worker that died mid-send leaves rows in SENDING: after 10 minutes they go back to RETRY. */
  async function releaseStale(minutes = 10) {
    const cutoff = iso(new Date(now().getTime() - minutes * 60000));
    const stale = must(await db.from('notification_queue').select('id,event,player_id,recipient,attempts').eq('status', 'SENDING').lte('updated_at', cutoff));
    for (const r of stale) {
      must(await db.from('notification_queue').update({ status: 'RETRY', updated_at: iso(now()), next_attempt_at: iso(now()) }).eq('id', r.id).eq('status', 'SENDING'));
      await audit({ queue_id: r.id, event: r.event, player_id: r.player_id, recipient: r.recipient, action: 'RETRY', attempt: r.attempts, detail: 'Released after an interrupted send.' });
    }
    return stale.length;
  }

  // ------------------------------------------------------------ admin
  async function counts() {
    const out = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const s of STATUSES) {
      const rows = must(await db.from('notification_queue').select('id').eq('status', s).limit(10000));
      out[s] = rows.length;
    }
    return out;
  }
  async function status() {
    const [connection, settings, c] = await Promise.all([provider.status().catch((e) => ({ connected: false, state: 'error', detail: String(e && e.message) })), getSettings(), counts()]);
    return { provider: provider.name, configured: !!provider.configured, connection, settings, counts: c, events: EVENTS.map((e) => ({ key: e, label: EVENT_LABEL[e] })) };
  }
  /** Sends a test message straight away (ignores the master switch; still queued, logged and audited like any message). */
  async function sendTest({ to, body = '', actorId = '' }) {
    const digits = phoneDigits(to, defaultCountry);
    if (!digits) return { ok: false, error: 'Enter a valid phone number in international format, for example +971 50 123 4567.' };
    const t = iso(now()), id = newId('nq');
    const text = render('test', { body }, { brand, appUrl });
    must(await db.from('notification_queue').insert({ id, created_at: t, updated_at: t, event: 'test', channel: 'whatsapp', player_id: '', recipient: digits, body: text, data: '{}', dedupe_key: null, related_id: '', actor_id: actorId, status: 'SENDING', attempts: 0, max_attempts: 1, next_attempt_at: t, last_error: '', provider: provider.name, provider_message_id: '', sent_at: null }));
    await audit({ queue_id: id, event: 'test', recipient: digits, action: 'QUEUED', actor_id: actorId, detail: EVENT_LABEL.test });
    const r = await deliver({ id, event: 'test', player_id: '', recipient: digits, body: text, attempts: 0, max_attempts: 1, actor_id: actorId });
    const row = must(await db.from('notification_queue').select('id,status,last_error,provider_message_id').eq('id', id).maybeSingle());
    return r === 'SENT' ? { ok: true, id, providerMessageId: row && row.provider_message_id } : { ok: false, id, error: (row && row.last_error) || 'The message was not sent.' };
  }
  const LOG_COLS = 'id,seq,created_at,updated_at,event,player_id,recipient,body,status,attempts,max_attempts,next_attempt_at,last_error,provider,provider_message_id,sent_at,related_id';
  async function logs({ status: st = '', event = '', limit = 50, offset = 0 } = {}) {
    let q = db.from('notification_queue').select(LOG_COLS);
    if (st) q = q.in('status', String(st).split(',').filter((x) => STATUSES.includes(x)));
    if (event) q = q.eq('event', event);
    const lim = Math.min(200, Math.max(1, Number(limit) || 50)), off = Math.max(0, Number(offset) || 0);
    const rows = must(await q.order('seq', { ascending: false }).range(off, off + lim));
    return { items: rows.slice(0, lim).map((r) => ({ ...r, recipient: maskPhone(r.recipient), label: EVENT_LABEL[r.event] || r.event })), more: rows.length > lim };
  }
  async function auditLog({ queueId = '', limit = 100, offset = 0 } = {}) {
    let q = db.from('notification_audit').select('*');
    if (queueId) q = q.eq('queue_id', queueId);
    const lim = Math.min(300, Math.max(1, Number(limit) || 100)), off = Math.max(0, Number(offset) || 0);
    const rows = must(await q.order('seq', { ascending: false }).range(off, off + lim));
    return { items: rows.slice(0, lim), more: rows.length > lim };
  }
  /** Puts FAILED messages (one id, a list, or all) back in the queue for a fresh set of attempts. */
  async function retry({ ids = null, all = false, actorId = '' } = {}) {
    let rows;
    if (all) rows = must(await db.from('notification_queue').select('id,event,player_id,recipient').eq('status', 'FAILED').limit(1000));
    else rows = (ids && ids.length) ? must(await db.from('notification_queue').select('id,event,player_id,recipient').in('id', ids).eq('status', 'FAILED')) : [];
    const t = iso(now());
    for (const part of chunks(rows.map((r) => r.id), 200)) must(await db.from('notification_queue').update({ status: 'QUEUED', attempts: 0, next_attempt_at: t, updated_at: t, last_error: '' }).in('id', part).eq('status', 'FAILED'));
    if (rows.length) await audit(rows.map((r) => ({ queue_id: r.id, event: r.event, player_id: r.player_id, recipient: r.recipient, action: 'REQUEUED', actor_id: actorId, detail: 'Put back in the queue by an admin.' })));
    return { requeued: rows.length, ids: rows.map((r) => r.id) };
  }

  const one = (event) => (recipient, data, o) => { const b = batch(o); b[event](recipient, data, o); return b.flush(); };
  return {
    provider, batch, enqueue, processQueue, releaseStale, status, sendTest, logs, auditLog, retry, getSettings, saveSettings, getPref, setPref,
    // the reusable functions (each queues one message; use batch() for many)
    sendRegistrationConfirmation: one('sendRegistrationConfirmation'),
    sendPartnerInvitation: one('sendPartnerInvitation'),
    sendPartnerAccepted: one('sendPartnerAccepted'),
    sendDrawReleased: one('sendDrawReleased'),
    sendMatchReminder: one('sendMatchReminder'),
    sendAttendanceConfirmation: one('sendAttendanceConfirmation'),
    sendResultsNotification: one('sendResultsNotification'),
    sendWinnerNotification: one('sendWinnerNotification'),
  };
}
