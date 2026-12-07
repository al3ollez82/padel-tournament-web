// v26bm: Meta's official Instagram API with Instagram Login (graph.instagram.com), used by the "smm" function only.
// Business Login for Instagram:  https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login
// Content publishing:            https://developers.facebook.com/docs/instagram-platform/content-publishing/
// No unofficial automation: every call here is a documented endpoint, made with the account's own access token.
// `fetch` is passed in, so tests never reach Meta. Errors never contain the access token.

export const IG_SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];

export class IgError extends Error {
  constructor(message, info) { super(message); this.name = 'IgError'; Object.assign(this, info || {}); }
}

/**
 * @param {{ appId: string, appSecret: string, redirectUri: string, version?: string, fetch: typeof fetch }} o
 */
export function makeInstagram({ appId = '', appSecret = '', redirectUri = '', version = 'v27.0', fetch: f }) {
  const configured = !!(appId && appSecret && redirectUri);
  const missing = [!appId && 'SMM_IG_APP_ID', !appSecret && 'SMM_IG_APP_SECRET', !redirectUri && 'SMM_IG_REDIRECT_URI'].filter(Boolean);
  const G = `https://graph.instagram.com/${version}`;
  const hide = (text, secrets) => secrets.filter(Boolean).reduce((t, s) => t.split(s).join('***'), String(text || ''));

  /** One HTTP call. GET puts params in the query; POST sends them form-encoded. Returns the JSON body or throws IgError. */
  async function call(method, url, params, secrets) {
    const q = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') q.set(k, String(v)); });
    let res, body;
    try {
      res = method === 'GET' ? await f(url + (url.indexOf('?') >= 0 ? '&' : '?') + q.toString(), { method: 'GET' })
        : await f(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: q.toString() });
      body = await res.json().catch(() => ({}));
    } catch (e) {
      throw new IgError('Instagram could not be reached: ' + hide(e && e.message, secrets), { network: true });
    }
    if (!res.ok || (body && body.error)) {
      const e = (body && body.error) || {};
      const msg = typeof e === 'string' ? (body.error_message || e) : (e.error_user_msg || e.message || `HTTP ${res.status}`);
      throw new IgError(hide(msg, secrets), { status: res.status, code: e.code, subcode: e.error_subcode, tokenProblem: e.code === 190 });
    }
    return body || {};
  }

  return {
    configured, missing, version,
    /** The address the admin opens to sign in to Instagram and allow publishing. */
    authorizeUrl(state) {
      const q = new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, response_type: 'code', scope: IG_SCOPES.join(','), state, enable_fb_login: 'false', force_reauth: 'true' });
      return 'https://www.instagram.com/oauth/authorize?' + q.toString();
    },
    /** code -> short-lived token -> long-lived token (60 days). */
    async exchangeCode(code) {
      const clean = String(code || '').replace(/#_$/, '');
      const r = await call('POST', 'https://api.instagram.com/oauth/access_token', { client_id: appId, client_secret: appSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code: clean }, [appSecret, clean]);
      const d = Array.isArray(r.data) ? r.data[0] || {} : r;
      if (!d.access_token) throw new IgError('Instagram did not return an access token.');
      const permissions = Array.isArray(d.permissions) ? d.permissions : String(d.permissions || '').split(',').map((x) => x.trim()).filter(Boolean);
      const ll = await call('GET', 'https://graph.instagram.com/access_token', { grant_type: 'ig_exchange_token', client_secret: appSecret, access_token: d.access_token }, [appSecret, d.access_token]);
      if (!ll.access_token) throw new IgError('Instagram did not return a long-lived token.');
      return { token: ll.access_token, expiresIn: Number(ll.expires_in) || 0, permissions };
    },
    /** A long-lived token at least 24 hours old gets a new 60-day life. */
    async refresh(token) {
      const r = await call('GET', 'https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: token }, [token]);
      if (!r.access_token) throw new IgError('Instagram did not return a refreshed token.');
      return { token: r.access_token, expiresIn: Number(r.expires_in) || 0 };
    },
    async me(token) {
      const r = await call('GET', `${G}/me`, { fields: 'user_id,username,account_type', access_token: token }, [token]);
      return { igUserId: String(r.user_id || r.id || ''), username: String(r.username || ''), accountType: String(r.account_type || '') };
    },
    /** POST /<IG_ID>/media: a media container. Returns its id. */
    async createContainer(token, igUserId, params) {
      const r = await call('POST', `${G}/${encodeURIComponent(igUserId)}/media`, Object.assign({}, params, { access_token: token }), [token]);
      if (!r.id) throw new IgError('Instagram did not create the media container.');
      return String(r.id);
    },
    /** FINISHED | IN_PROGRESS | ERROR | EXPIRED | PUBLISHED */
    async status(token, containerId) {
      const r = await call('GET', `${G}/${encodeURIComponent(containerId)}`, { fields: 'status_code,status', access_token: token }, [token]);
      return { code: String(r.status_code || ''), detail: String(r.status || '') };
    },
    async publish(token, igUserId, creationId) {
      const r = await call('POST', `${G}/${encodeURIComponent(igUserId)}/media_publish`, { creation_id: creationId, access_token: token }, [token]);
      if (!r.id) throw new IgError('Instagram did not publish the post.');
      return String(r.id);
    },
    async permalink(token, mediaId) {
      const r = await call('GET', `${G}/${encodeURIComponent(mediaId)}`, { fields: 'permalink', access_token: token }, [token]);
      return String(r.permalink || '');
    },
    /** How many posts the account published through the API in the last 24 hours, and the limit. */
    async quota(token, igUserId) {
      const r = await call('GET', `${G}/${encodeURIComponent(igUserId)}/content_publishing_limit`, { fields: 'quota_usage,config', access_token: token }, [token]);
      const d = Array.isArray(r.data) ? r.data[0] || {} : r;
      return { used: Number(d.quota_usage) || 0, total: Number((d.config || {}).quota_total) || 0, hours: Math.round((Number((d.config || {}).quota_duration) || 86400) / 3600) };
    },
  };
}

// ---- token encryption: AES-GCM with a 32-byte key from SMM_TOKEN_KEY (base64 or 64 hex characters)
function keyBytes(k) {
  const s = String(k || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(s)) return new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
  try { const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); return b.length === 32 ? b : null; } catch (_e) { return null; }
}
export const tokenKeyOk = (k) => !!keyBytes(k);
const b64 = (u) => btoa(String.fromCharCode(...u));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function aesKey(k) {
  const raw = keyBytes(k);
  if (!raw) throw new Error('SMM_TOKEN_KEY must be 32 bytes (base64) or 64 hex characters.');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealToken(token, k) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(k), new TextEncoder().encode(token)));
  return 'v1:' + b64(iv) + ':' + b64(ct);
}
export async function openToken(sealed, k) {
  const [v, iv, ct] = String(sealed || '').split(':');
  if (v !== 'v1' || !iv || !ct) throw new Error('No stored token.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(k), unb64(ct));
  return new TextDecoder().decode(pt);
}
