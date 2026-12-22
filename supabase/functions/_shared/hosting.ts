// 26de: where the server functions run and which database they use. Shared by "api" and "smm".
//
//   In Supabase (default, no setting):  the Supabase database, exactly as before.
//   In Azure (azure/server/main.ts):    DB_REST_URL is set, so the app's tables are read and written in Azure PostgreSQL through
//                                       the private PostgREST helper next to this server. Sign-in and files stay in Supabase.
//
// Settings (function secrets in Supabase, container secrets in Azure):
//   DB_REST_URL        address of PostgREST, for example http://127.0.0.1:3000   (Azure only)
//   DB_JWT_SECRET      the secret PostgREST checks, at least 32 characters        (Azure only)
//   MAINTENANCE        1 = answer every call with a friendly "back soon" message; nothing is read or written
//   MAINTENANCE_TEXT   optional: another message
//   REHEARSAL          1 = try the Azure copy safely: Supabase sign-in and files can be used but not changed (Azure only)
//   FORWARD_TO         https://... = pass every call on to the server there (Supabase only: phones with an older copy of the app,
//                      the Instagram sign-in address, the Reel worker and the timed jobs keep working after the move)
import { PostgrestClient } from 'npm:@supabase/postgrest-js@1.16.1';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'npm:jose@6.3.1';

const env = (n: string) => (Deno.env.get(n) || '').trim();
const REST = env('DB_REST_URL').replace(/\/+$/, '');
export const onAzure = REST !== '';

type Handler = (req: Request) => Promise<Response> | Response;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

// ---------------------------------------------------------------- database
/** A key PostgREST accepts for five minutes, renewed one minute before it ends. */
function keyMaker(secret: string) {
  const bytes = new TextEncoder().encode(secret);
  let key = '', until = 0;
  return async () => {
    const now = Math.floor(Date.now() / 1000);
    if (now > until - 60) {
      until = now + 300;
      key = await new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).setIssuedAt(now - 5).setExpirationTime(until).sign(bytes);
    }
    return key;
  };
}

/** The database client the rules use: .from(table) and .rpc(name), the same calls in both places. */
// deno-lint-ignore no-explicit-any
export function database(supabaseAdmin: any): any {
  if (!onAzure) return supabaseAdmin;
  const secret = env('DB_JWT_SECRET');
  if (secret.length < 32) throw new Error('DB_JWT_SECRET must be at least 32 characters when DB_REST_URL is set.');
  const key = keyMaker(secret);
  return new PostgrestClient(REST, {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set('Authorization', 'Bearer ' + await key());
      return fetch(input, { ...init, headers });
    },
  });
}

/**
 * Options for createClient. In a rehearsal the database is a copy, but sign-in and files are the live ones in Supabase, so anything
 * that would change them (new or deleted logins, passwords, uploads, deleted pictures) is refused here, for every action at once.
 */
export function supabaseOptions(base: Record<string, unknown>): Record<string, unknown> {
  if (!onAzure || env('REHEARSAL') !== '1') return base;
  const guarded = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input)), method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const reads = method === 'GET' || method === 'HEAD' || url.pathname === '/auth/v1/token'
      || (/^\/storage\/v1\/object\/(sign|list)\//.test(url.pathname) && method === 'POST');
    if (reads) return fetch(input, init);
    return Promise.resolve(new Response(JSON.stringify({ message: 'This is a rehearsal: logins and files cannot be changed.', error: 'rehearsal', statusCode: '403' }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
  };
  return { ...base, global: { fetch: guarded } };
}

// ---------------------------------------------------------------- who is signed in
/**
 * The Supabase user id behind a session token, or null.
 * In Azure the token is checked here with the project's public signing keys, so a normal request never waits for Supabase.
 * Whether the account is blocked, approved or deleted is read from the players table on every request (core.js), as before.
 */
// deno-lint-ignore no-explicit-any
export function sessionUser(supabaseAdmin: any) {
  const ask = async (jwt: string) => { const { data } = await supabaseAdmin.auth.getUser(jwt); return data?.user?.id ?? null; };
  if (!onAzure) return ask;
  const issuer = env('SUPABASE_URL').replace(/\/+$/, '') + '/auth/v1';
  const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'));
  return async (jwt: string): Promise<string | null> => {
    try {
      const { payload } = await jwtVerify(jwt, keys, { issuer, audience: 'authenticated', algorithms: ['ES256', 'RS256'] });
      return payload.sub || null;
    } catch (e) {
      const code = (e as { code?: string })?.code || '';
      // signed the old way (shared secret), signed with a key we have not seen, or the public keys could not be read: let Supabase decide
      if (['ERR_JOSE_ALG_NOT_ALLOWED', 'ERR_JWKS_NO_MATCHING_KEY', 'ERR_JWKS_TIMEOUT', 'ERR_JOSE_GENERIC'].includes(code) || e instanceof TypeError) return await ask(jwt);
      return null;      // expired, changed or not a token
    }
  };
}

// ---------------------------------------------------------------- work after the reply
/** Runs work after the reply has gone back (WhatsApp messages). Supabase needs waitUntil; the Azure server simply stays running. */
export function afterReply(): ((p: Promise<unknown>) => void) | null {
  // deno-lint-ignore no-explicit-any
  const edge = (globalThis as any).EdgeRuntime;
  if (edge && typeof edge.waitUntil === 'function') return (p) => edge.waitUntil(p);
  if (onAzure) return (p) => { p.catch((e) => console.error('after reply: ' + String(e?.message || e))); };
  return null;
}

// ---------------------------------------------------------------- maintenance and forwarding
const BACK_SOON = 'JVT Padel is being updated and will be back shortly. Please try again in a little while.';

async function forward(req: Request, name: string, to: string): Promise<Response> {
  const url = `${to}/functions/v1/${name}${new URL(req.url).search}`;
  const headers = new Headers({ 'Content-Type': req.headers.get('content-type') || 'text/plain;charset=utf-8' });
  try {
    const r = await fetch(url, { method: req.method, headers, body: req.method === 'POST' ? await req.text() : undefined, redirect: 'manual' });
    const out = new Headers(CORS);
    for (const h of ['content-type', 'location']) { const v = r.headers.get(h); if (v) out.set(h, v); }
    return new Response(r.status === 302 ? null : await r.text(), { status: r.status, headers: out });
  } catch (_e) {
    return new Response(JSON.stringify({ ok: false, error: 'Cannot reach the server. Please try again.' }), { status: 502, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
}

/** Puts the maintenance message and the forwarding in front of a function. */
export function gate(name: string, handler: Handler): Handler {
  const to = env('FORWARD_TO').replace(/\/+$/, '');
  const forwarding = !onAzure && /^https:\/\/|^http:\/\/127\.0\.0\.1:/.test(to);      // the Azure server never forwards, so two servers cannot call each other in a circle
  const closed = ['1', 'true', 'on', 'yes'].includes(env('MAINTENANCE').toLowerCase());
  if (!forwarding && !closed) return handler;
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (forwarding) return await forward(req, name, to);
    // "api" always answers 200 with ok:false (the app shows the text and keeps what it saw last); "smm" uses real HTTP codes
    return new Response(JSON.stringify({ ok: false, maintenance: true, error: env('MAINTENANCE_TEXT') || BACK_SOON }),
      { status: name === 'api' ? 200 : 503, headers: { ...CORS, 'Content-Type': 'application/json' } });
  };
}

// ---------------------------------------------------------------- start
const served = new Map<string, Handler>();
/** Supabase: one function per process. Azure: main.ts loads both functions and routes by address. */
export function serve(name: string, handler: Handler) {
  const h = gate(name, handler);
  if (onAzure) served.set(name, h); else Deno.serve(h);
}
export const functionNamed = (name: string) => served.get(name) || null;
