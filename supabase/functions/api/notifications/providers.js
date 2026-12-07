// providers.js - WhatsApp delivery providers behind one small interface, so the provider can be swapped
// (UltraMsg today, Meta WhatsApp Cloud API later) without touching business logic, templates or the queue.
//
// A provider is { name, configured, async send({ to, body, referenceId }) -> { id }, async status() -> { connected, state, detail } }
//   to        international number, digits only (for example 971501234567); each provider formats it the way its API wants
//   send      throws ProviderError on failure; error.retryable says whether the queue should try again later
// Credentials come from server-side environment variables only (Supabase function secrets). They never reach the browser,
// and every error message is cleaned so a token can never end up in a log row.

export class ProviderError extends Error {
  constructor(message, { retryable = true, code = '' } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.retryable = retryable;
    this.code = code;
  }
}

/** Removes secrets from any text before it is stored or shown. */
function scrub(text, secrets) {
  let s = String(text == null ? '' : text);
  for (const k of secrets) if (k && k.length >= 4) s = s.split(k).join('***');
  return s.slice(0, 500);
}

async function withTimeout(fetchFn, url, init, timeoutMs) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try { return await fetchFn(url, ctl ? { ...init, signal: ctl.signal } : init); }
  finally { if (timer) clearTimeout(timer); }
}

// HTTP status codes that are worth another try later (rate limit, server trouble). Everything else 4xx is final.
const RETRY_HTTP = (code) => code === 408 || code === 425 || code === 429 || code >= 500;

/**
 * UltraMsg (https://docs.ultramsg.com). Needs ULTRAMSG_INSTANCE_ID and ULTRAMSG_TOKEN.
 *   send:   POST https://api.ultramsg.com/{instance}/messages/chat   form fields token, to, body, referenceId
 *   status: GET  https://api.ultramsg.com/{instance}/instance/status?token=...
 */
export function makeUltraMsgProvider({ instanceId, token, fetch: fetchFn = globalThis.fetch, baseUrl = 'https://api.ultramsg.com', timeoutMs = 15000 } = {}) {
  const secrets = [token];
  const configured = !!(instanceId && token);
  const root = `${baseUrl.replace(/\/$/, '')}/${encodeURIComponent(instanceId || '')}`;
  return {
    name: 'ultramsg',
    configured,
    async send({ to, body, referenceId = '' }) {
      if (!configured) throw new ProviderError('UltraMsg is not configured (ULTRAMSG_INSTANCE_ID / ULTRAMSG_TOKEN).', { retryable: false, code: 'not_configured' });
      const form = new URLSearchParams({ token, to: '+' + String(to).replace(/\D/g, ''), body: String(body), referenceId: String(referenceId || '') });
      let r;
      try {
        r = await withTimeout(fetchFn, `${root}/messages/chat`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() }, timeoutMs);
      } catch (e) { throw new ProviderError('UltraMsg unreachable: ' + scrub(e && e.message, secrets), { retryable: true, code: 'network' }); }
      let j = null; try { j = await r.json(); } catch (_e) { /* not JSON */ }
      if (!r.ok) throw new ProviderError(scrub(`UltraMsg HTTP ${r.status}${j && j.error ? ': ' + JSON.stringify(j.error) : ''}`, secrets), { retryable: RETRY_HTTP(r.status), code: 'http_' + r.status });
      if (j && (j.sent === true || j.sent === 'true')) return { id: String(j.id == null ? '' : j.id) };
      const why = scrub(j && j.error ? (typeof j.error === 'string' ? j.error : JSON.stringify(j.error)) : 'UltraMsg did not accept the message.', secrets);
      // a wrong token or an invalid number will not get better by retrying; anything else (instance busy, not ready) might
      const final = /token|invalid|not (a )?valid|wrong|not exist|unauthori[sz]ed|forbidden/i.test(why);
      throw new ProviderError(why, { retryable: !final, code: final ? 'rejected' : 'not_sent' });
    },
    async status() {
      if (!configured) return { connected: false, state: 'not_configured', detail: 'Set ULTRAMSG_INSTANCE_ID and ULTRAMSG_TOKEN as Supabase secrets.' };
      try {
        const r = await withTimeout(fetchFn, `${root}/instance/status?token=${encodeURIComponent(token)}`, { method: 'GET' }, timeoutMs);
        let j = null; try { j = await r.json(); } catch (_e) { /* not JSON */ }
        if (!r.ok || !j) return { connected: false, state: 'error', detail: scrub(`HTTP ${r.status}`, secrets) };
        if (j.error) return { connected: false, state: 'error', detail: scrub(typeof j.error === 'string' ? j.error : JSON.stringify(j.error), secrets) };
        const acc = (j.status && j.status.accountStatus) || j.accountStatus || j.status || {};
        const state = String((typeof acc === 'string' ? acc : acc.status) || 'unknown');
        const sub = typeof acc === 'object' && acc.substatus ? String(acc.substatus) : '';
        return { connected: state === 'authenticated', state, detail: sub };
      } catch (e) { return { connected: false, state: 'unreachable', detail: scrub(e && e.message, secrets) }; }
    },
  };
}

/**
 * Meta WhatsApp Cloud API (ready for later: set WHATSAPP_PROVIDER=meta, META_WA_PHONE_NUMBER_ID, META_WA_ACCESS_TOKEN).
 * Note: Meta only delivers free-form text inside a 24-hour customer-service window; outside it you need approved templates.
 *   send:   POST https://graph.facebook.com/{version}/{phoneNumberId}/messages
 *   status: GET  https://graph.facebook.com/{version}/{phoneNumberId}?fields=display_phone_number,verified_name,quality_rating
 */
export function makeMetaCloudProvider({ phoneNumberId, accessToken, apiVersion = 'v21.0', fetch: fetchFn = globalThis.fetch, baseUrl = 'https://graph.facebook.com', timeoutMs = 15000 } = {}) {
  const secrets = [accessToken];
  const configured = !!(phoneNumberId && accessToken);
  const root = `${baseUrl.replace(/\/$/, '')}/${apiVersion}/${encodeURIComponent(phoneNumberId || '')}`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  return {
    name: 'meta',
    configured,
    async send({ to, body }) {
      if (!configured) throw new ProviderError('Meta WhatsApp Cloud API is not configured (META_WA_PHONE_NUMBER_ID / META_WA_ACCESS_TOKEN).', { retryable: false, code: 'not_configured' });
      let r;
      try {
        r = await withTimeout(fetchFn, `${root}/messages`, { method: 'POST', headers, body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'text', text: { preview_url: false, body: String(body) } }) }, timeoutMs);
      } catch (e) { throw new ProviderError('Meta API unreachable: ' + scrub(e && e.message, secrets), { retryable: true, code: 'network' }); }
      let j = null; try { j = await r.json(); } catch (_e) { /* not JSON */ }
      if (!r.ok) throw new ProviderError(scrub(`Meta HTTP ${r.status}${j && j.error && j.error.message ? ': ' + j.error.message : ''}`, secrets), { retryable: RETRY_HTTP(r.status), code: 'http_' + r.status });
      const id = j && j.messages && j.messages[0] && j.messages[0].id;
      if (!id) throw new ProviderError('Meta API returned no message id.', { retryable: true, code: 'no_id' });
      return { id: String(id) };
    },
    async status() {
      if (!configured) return { connected: false, state: 'not_configured', detail: 'Set META_WA_PHONE_NUMBER_ID and META_WA_ACCESS_TOKEN as Supabase secrets.' };
      try {
        const r = await withTimeout(fetchFn, `${root}?fields=display_phone_number,verified_name,quality_rating`, { method: 'GET', headers }, timeoutMs);
        let j = null; try { j = await r.json(); } catch (_e) { /* not JSON */ }
        if (!r.ok) return { connected: false, state: 'error', detail: scrub(`HTTP ${r.status}${j && j.error && j.error.message ? ': ' + j.error.message : ''}`, secrets) };
        return { connected: true, state: 'connected', detail: [j && j.verified_name, j && j.display_phone_number, j && j.quality_rating && 'quality ' + j.quality_rating].filter(Boolean).join(' · ') };
      } catch (e) { return { connected: false, state: 'unreachable', detail: scrub(e && e.message, secrets) }; }
    },
  };
}

/**
 * Mock provider: never touches the network. Used by every test, and on a server with WHATSAPP_PROVIDER=mock
 * (safe dry run: messages go through the queue, history and audit exactly as in production, but nobody receives anything).
 *   fail: optional function (message) -> ProviderError | null, to simulate failures
 */
export function makeMockProvider({ fail = null, connected = true } = {}) {
  const sent = [];
  let n = 0;
  return {
    name: 'mock',
    configured: true,
    sent,
    async send(msg) {
      const err = fail ? fail(msg, sent.length) : null;
      if (err) throw err;
      sent.push({ ...msg });
      return { id: 'mock-' + (++n) };
    },
    async status() { return connected ? { connected: true, state: 'mock', detail: 'Mock provider: messages are recorded, never sent.' } : { connected: false, state: 'disconnected', detail: 'Mock provider (disconnected).' }; },
  };
}

/** Disabled provider: nothing configured. Everything still gets queued and logged, then fails clearly as "not configured". */
export function makeNullProvider() {
  return {
    name: 'none',
    configured: false,
    async send() { throw new ProviderError('No WhatsApp provider is configured. Set ULTRAMSG_INSTANCE_ID and ULTRAMSG_TOKEN as Supabase secrets.', { retryable: false, code: 'not_configured' }); },
    async status() { return { connected: false, state: 'not_configured', detail: 'Set ULTRAMSG_INSTANCE_ID and ULTRAMSG_TOKEN as Supabase secrets.' }; },
  };
}

/**
 * Picks the provider from environment variables (a plain object, e.g. Deno.env.toObject()).
 *   WHATSAPP_PROVIDER = ultramsg | meta | mock   (empty: UltraMsg when its credentials are set, otherwise none)
 */
export function providerFromEnv(env = {}, fetchFn = globalThis.fetch) {
  const kind = String(env.WHATSAPP_PROVIDER || '').trim().toLowerCase();
  if (kind === 'mock') return makeMockProvider();
  if (kind === 'meta') return makeMetaCloudProvider({ phoneNumberId: env.META_WA_PHONE_NUMBER_ID, accessToken: env.META_WA_ACCESS_TOKEN, apiVersion: env.META_WA_API_VERSION || 'v21.0', fetch: fetchFn });
  if (kind === 'ultramsg' || env.ULTRAMSG_INSTANCE_ID) return makeUltraMsgProvider({ instanceId: env.ULTRAMSG_INSTANCE_ID, token: env.ULTRAMSG_TOKEN, fetch: fetchFn });
  return makeNullProvider();
}
