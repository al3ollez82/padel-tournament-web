// v26bo: Meta's official Instagram API with Facebook Login for Business (graph.facebook.com), used by the "smm" function only.
// (26bm used "Instagram API with Instagram Login"; JVT's Meta app offers only Facebook Login for Business, so 26bo switched.)
// Facebook Login for Business: https://developers.facebook.com/docs/facebook-login/facebook-login-for-business
// Instagram with Facebook Login: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login
// Content publishing:            https://developers.facebook.com/docs/instagram-platform/content-publishing/
// No unofficial automation: every call here is a documented endpoint, made with the admin's own access token.
// `fetch` is passed in, so tests never reach Meta. Errors never contain the access token or the app secret.

/** Permissions publishing needs. The login configuration (SMM_META_CONFIG_ID) grants them; without one they are asked for by name. */
export const IG_SCOPES = ['instagram_basic', 'instagram_content_publish'];
const ASK_SCOPES = IG_SCOPES.concat(['pages_show_list', 'pages_read_engagement', 'business_management']);
const NEVER = 3650 * 86400;      // a token Meta says never expires: kept for 10 years

export class IgError extends Error {
  constructor(message, info) { super(message); this.name = 'IgError'; Object.assign(this, info || {}); }
}

/**
 * @param {{ appId: string, appSecret: string, redirectUri: string, configId?: string, igUserId?: string, version?: string, fetch: typeof fetch }} o
 *   appId / appSecret: App settings > Basic of the Meta app. configId: the Facebook Login for Business configuration.
 *   igUserId: optional, picks this Instagram account when the login reaches more than one.
 */
export function makeInstagram({ appId = '', appSecret = '', redirectUri = '', configId = '', igUserId: pinned = '', version = 'v27.0', fetch: f }) {
  const configured = !!(appId && appSecret && redirectUri);
  const missing = [!appId && 'SMM_META_APP_ID', !appSecret && 'SMM_META_APP_SECRET', !redirectUri && 'SMM_IG_REDIRECT_URI'].filter(Boolean);
  const G = `https://graph.facebook.com/${version}`;
  const hide = (text, secrets) => secrets.filter(Boolean).reduce((t, s) => t.split(s).join('***'), String(text || ''));
  const appToken = () => appId + '|' + appSecret;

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
  /** What Meta knows about a user token: seconds until it (or its data access) ends, and the Instagram accounts it was granted. */
  async function inspect(token) {
    const d = (await call('GET', `${G}/debug_token`, { input_token: token, access_token: appToken() }, [token, appSecret])).data || {};
    if (d.is_valid === false) throw new IgError('Meta says the sign-in is not valid.', { tokenProblem: true });
    const now = Date.now() / 1000, ends = [Number(d.expires_at) || 0, Number(d.data_access_expires_at) || 0].filter((x) => x > 0);
    const igIds = [];
    (Array.isArray(d.granular_scopes) ? d.granular_scopes : []).forEach((g) => {
      if (IG_SCOPES.indexOf(g.scope) >= 0) (g.target_ids || []).forEach((id) => { if (igIds.indexOf(String(id)) < 0) igIds.push(String(id)); });
    });
    return { expiresIn: ends.length ? Math.max(0, Math.floor(Math.min.apply(null, ends) - now)) : NEVER, igIds };
  }
  /** short- or long-lived user token -> long-lived user token (about 60 days). */
  async function longLived(token) {
    const r = await call('GET', `${G}/oauth/access_token`, { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: token }, [appSecret, token]);
    if (!r.access_token) throw new IgError('Meta did not return a long-lived token.');
    let expiresIn = Number(r.expires_in) || 0;
    try { const i = await inspect(r.access_token); expiresIn = expiresIn ? Math.min(expiresIn, i.expiresIn) : i.expiresIn; } catch (_e) { /* expires_in alone */ }
    return { token: r.access_token, expiresIn };
  }

  return {
    configured, missing, version, configId,
    /** The address the admin opens to sign in with Facebook and allow publishing to the Instagram account. */
    authorizeUrl(state) {
      const q = new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, response_type: 'code', state });
      if (configId) { q.set('config_id', configId); q.set('override_default_response_type', 'true'); }
      else q.set('scope', ASK_SCOPES.join(','));
      return `https://www.facebook.com/${version}/dialog/oauth?` + q.toString();
    },
    /** code -> short-lived user token -> long-lived user token, and the permissions the admin granted. */
    async exchangeCode(code) {
      const clean = String(code || '').replace(/#_=?_?$/, '');
      const r = await call('GET', `${G}/oauth/access_token`, { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code: clean }, [appSecret, clean]);
      if (!r.access_token) throw new IgError('Meta did not return an access token.');
      const ll = await longLived(r.access_token);
      const pr = await call('GET', `${G}/me/permissions`, { access_token: ll.token }, [ll.token]);
      const permissions = (Array.isArray(pr.data) ? pr.data : []).filter((x) => x.status === 'granted').map((x) => String(x.permission));
      return { token: ll.token, expiresIn: ll.expiresIn, permissions };
    },
    /** Facebook user tokens have no refresh call: a long-lived token is exchanged again. Meta's data-access limit
     *  (90 days after the last sign-in) still applies, so the expiry shown never passes it. */
    async refresh(token) { return longLived(token); },
    /** The Instagram professional account this sign-in can publish to: from the accounts granted in the login
     *  (debug_token), else from the Facebook Pages the admin manages (me/accounts). SMM_IG_USER_ID picks one when there are several. */
    async me(token) {
      let ids = [];
      try { ids = (await inspect(token)).igIds; } catch (e) { if (e && e.tokenProblem) throw e; }
      if (!ids.length) {
        const pages = await call('GET', `${G}/me/accounts`, { fields: 'id,name,instagram_business_account', limit: 100, access_token: token }, [token]);
        (Array.isArray(pages.data) ? pages.data : []).forEach((p) => { const id = p.instagram_business_account && p.instagram_business_account.id; if (id && ids.indexOf(String(id)) < 0) ids.push(String(id)); });
      }
      if (pinned && ids.length && ids.indexOf(String(pinned)) < 0) throw new IgError(`This sign-in does not include the Instagram account ${pinned} (SMM_IG_USER_ID). Choose that account when Facebook asks.`);
      const id = pinned && ids.indexOf(String(pinned)) >= 0 ? String(pinned) : ids[0];
      if (!id) throw new IgError('No Instagram professional account came with this sign-in. Choose the Instagram account (and its Facebook Page) when Facebook asks, and allow publishing.');
      const r = await call('GET', `${G}/${encodeURIComponent(id)}`, { fields: 'id,username', access_token: token }, [token]);
      return { igUserId: String(r.id || id), username: String(r.username || ''), accountType: 'BUSINESS' };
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

// ---- token encryption: AES-GCM with a 32-byte key from SMM_TOKEN_KEY.
// Accepted (v26bo): 64 hex characters, base64 or base64url of exactly 32 bytes (openssl rand -base64 32), or since 26bo
// any other secret of at least 32 characters, turned into 32 bytes with SHA-256. Surrounding quotes and spaces are ignored.
const KEY_MIN = 32;
const cleanKey = (k) => String(k || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
function keyBytes(s) {
  if (/^[0-9a-fA-F]{64}$/.test(s)) return new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(s)) return null;
  try {
    const t = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    const b = Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
    return b.length === 32 ? b : null;
  } catch (_e) { return null; }
}
/** '' when the key can be used, else why not ('missing' or 'short'). */
export function tokenKeyProblem(k) {
  const s = cleanKey(k);
  if (!s) return 'missing';
  return keyBytes(s) || s.length >= KEY_MIN ? '' : 'short';
}
export const tokenKeyOk = (k) => !tokenKeyProblem(k);
const b64 = (u) => btoa(String.fromCharCode(...u));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function aesKey(k) {
  const s = cleanKey(k);
  if (tokenKeyProblem(s)) throw new Error('SMM_TOKEN_KEY must be at least 32 characters (for example: openssl rand -base64 32).');
  const raw = keyBytes(s) || new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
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
