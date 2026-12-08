// Edge Function "smm": the Social Media Manager server (26bg-1). Admins and organizers only; every action is checked in core.js.
// Deploy:  supabase functions deploy smm --no-verify-jwt     (the user's own Supabase token travels in the request body, as for "api")
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically. Needs migrations 43 to 49.
// The rules engine is shared with the "api" function (one copy, built by tools/build-edge.js); this function only reads it.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk';
import { makeSmmApi } from './core.js';
import { makeInstagram } from './instagram.js';
import engine from '../api/engine.generated.js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

// v26bi: files live in the PRIVATE bucket "social-media" (migration 45). The browser uploads with one-time signed links and
// sees files through signed links that expire after an hour. The service-role key never leaves this function.
const storage = {
  async signUpload(bucket: string, path: string) {
    const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path);
    if (error || !data) throw new Error(error?.message || 'Could not prepare the upload.');
    return { url: data.signedUrl };
  },
  async signUrls(bucket: string, paths: string[], seconds: number) {
    const out: Record<string, string> = {};
    for (let i = 0; i < paths.length; i += 100) {
      const { data } = await admin.storage.from(bucket).createSignedUrls(paths.slice(i, i + 100), seconds);
      (data || []).forEach((x: { path: string | null; signedUrl: string; error: string | null }) => { if (x.path && !x.error) out[x.path] = x.signedUrl; });
    }
    return out;
  },
  async stat(bucket: string, path: string) {
    const cut = path.lastIndexOf('/'), dir = path.slice(0, cut), name = path.slice(cut + 1);
    const { data, error } = await admin.storage.from(bucket).list(dir, { search: name, limit: 10 });
    const f = !error && (data || []).find((x: { name: string }) => x.name === name);
    return f ? { size: Number(f.metadata?.size) || 0, mime: String(f.metadata?.mimetype || '') } : null;
  },
  async remove(bucket: string, paths: string[]) { await admin.storage.from(bucket).remove(paths); },
  async read(bucket: string, path: string) {      // v26bk: to check a story picture's size and type
    const { data, error } = await admin.storage.from(bucket).download(path);
    if (error || !data) return new Uint8Array();
    return new Uint8Array(await data.arrayBuffer());
  },
};

// v26bi: the AI roles (Event Analyst, Photo Curator, Content Creator, Quality Controller) through the official Anthropic SDK.
//   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...        (the same key the "api" function uses)
//   optional: SMM_AI_MODEL (default claude-opus-5-5), SMM_AI_EFFORT (low | medium | high, default medium)
// Answers are JSON that must match a schema (structured outputs). If the model declines a request, Anthropic's server-side
// fallback model answers instead ("fallbacks": "default"); if that declines too, the browser shows a plain message.
const AI_KEY = Deno.env.get('ANTHROPIC_API_KEY') || '';
const AI_MODEL = Deno.env.get('SMM_AI_MODEL') || 'claude-opus-5-5';
const AI_EFFORT = ['low', 'medium', 'high'].includes(Deno.env.get('SMM_AI_EFFORT') || '') ? Deno.env.get('SMM_AI_EFFORT')! : 'medium';
const client = AI_KEY ? new Anthropic({ apiKey: AI_KEY }) : null;
const ai = client ? {
  model: AI_MODEL,
  async json({ system, content, schema, maxTokens }: { system: string; content: unknown[]; schema: Record<string, unknown>; maxTokens?: number }) {
    // deno-lint-ignore no-explicit-any
    const params: any = {
      model: AI_MODEL,
      max_tokens: maxTokens || 6000,
      system,
      messages: [{ role: 'user', content }],
      output_config: { effort: AI_EFFORT, format: { type: 'json_schema', schema } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    };
    const res = await client.beta.messages.create(params);
    if (res.stop_reason === 'refusal') { const e = new Error('declined') as Error & { refusal?: boolean }; e.refusal = true; throw e; }
    if (res.stop_reason === 'max_tokens') throw new Error('The answer was too long.');
    // deno-lint-ignore no-explicit-any
    const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { data: JSON.parse(text || '{}'), model: res.model, usage: { input: res.usage?.input_tokens || 0, output: res.usage?.output_tokens || 0 } };
  },
} : null;

// v26bj: the Reel render worker (worker/smm-render) calls this function with SMM_WORKER_SECRET and gets signed links only.
// Optional: start the worker as soon as a Reel is queued, instead of waiting for its schedule:
//   SMM_GITHUB_TOKEN + SMM_GITHUB_REPO (owner/name): runs the GitHub Actions workflow smm-render.yml
//   SMM_WORKER_WEBHOOK: any HTTPS address that starts the job (for example a Cloud Run Job or Azure job start link); called with POST
const WORKER_SECRET = Deno.env.get('SMM_WORKER_SECRET') || '';
const GH_TOKEN = Deno.env.get('SMM_GITHUB_TOKEN') || '', GH_REPO = Deno.env.get('SMM_GITHUB_REPO') || '', HOOK = Deno.env.get('SMM_WORKER_WEBHOOK') || '';
async function startWorker(jobId: string) {
  if (GH_TOKEN && /^[\w.-]+\/[\w.-]+$/.test(GH_REPO)) {
    const r = await fetch(`https://api.github.com/repos/${GH_REPO}/actions/workflows/smm-render.yml/dispatches`, {
      method: 'POST', headers: { Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'jvt-smm' }, body: JSON.stringify({ ref: 'main' }),
    });
    return r.ok;
  }
  if (/^https:\/\//.test(HOOK)) { const r = await fetch(HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }) }); return r.ok; }
  return false;
}

// v26bm/v26bo: publishing through Meta's official Instagram API with Facebook Login for Business (no unofficial automation).
//   SMM_META_APP_ID, SMM_META_APP_SECRET  App ID and App secret from the Meta app: App settings > Basic
//                                         (26bm's SMM_IG_APP_ID / SMM_IG_APP_SECRET are still read if the new names are not set)
//   SMM_META_CONFIG_ID                    the Facebook Login for Business configuration ID (Facebook Login for Business > Configurations);
//                                         without it the sign-in asks for the permissions by name
//   optional SMM_IG_USER_ID               the Instagram account id to publish to, when the sign-in reaches more than one
//   SMM_IG_REDIRECT_URI                   this function's address, registered in the Meta app as a Valid OAuth Redirect URI
//                                         (default: <SUPABASE_URL>/functions/v1/smm)
//   SMM_TOKEN_KEY                         32 random bytes, base64 (openssl rand -base64 32): encrypts the stored token
//   SMM_CRON_SECRET                       lets the schedule (cron/tick) finish publishing and renew the sign-in
//   APP_URL                               the site address, where the admin lands after connecting (already used by WhatsApp)
//   optional SMM_IG_API_VERSION           Graph API version, default v27.0
const IG_REDIRECT = Deno.env.get('SMM_IG_REDIRECT_URI') || (Deno.env.get('SUPABASE_URL') ? Deno.env.get('SUPABASE_URL')!.replace(/\/+$/, '') + '/functions/v1/smm' : '');
const env = (...names: string[]) => names.map((n) => Deno.env.get(n) || '').find(Boolean) || '';
const instagram = makeInstagram({
  appId: env('SMM_META_APP_ID', 'SMM_IG_APP_ID'), appSecret: env('SMM_META_APP_SECRET', 'SMM_IG_APP_SECRET'), redirectUri: IG_REDIRECT,
  configId: env('SMM_META_CONFIG_ID'), igUserId: env('SMM_IG_USER_ID'),
  version: env('SMM_IG_API_VERSION') || 'v27.0', fetch: (u: string, i: RequestInit) => fetch(u, i),
});

const api = makeSmmApi({
  db: admin,
  engine,
  storage,
  ai,
  workerSecret: WORKER_SECRET,
  startWorker,
  instagram,
  tokenKey: Deno.env.get('SMM_TOKEN_KEY') || '',
  cronSecret: Deno.env.get('SMM_CRON_SECRET') || '',
  appUrl: Deno.env.get('APP_URL') || '',
  auth: {
    async userFromToken(jwt: string) { const { data } = await admin.auth.getUser(jwt); return data?.user?.id ?? null; },
  },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method === 'GET') {      // v26bm: Meta sends the admin back here after Instagram sign-in
    const q = new URL(req.url).searchParams;
    if (q.get('state') && (q.get('code') || q.get('error'))) {
      const r = await api.oauthCallback({ code: q.get('code') || '', state: q.get('state') || '', error: q.get('error') || '' });
      if (/^https?:\/\//.test(r.location)) return new Response(null, { status: 302, headers: { Location: r.location } });
      return new Response('Instagram: ' + r.location.split('ig=').pop() + '. You can close this window and open the Social Media Manager settings.', { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  }
  if (req.method !== 'POST') return new Response(JSON.stringify({ ok: false, error: 'Use POST.' }), { status: 405, headers: { ...CORS, 'Content-Type': 'application/json' } });
  let body: Record<string, unknown>;
  try { body = JSON.parse(await req.text() || '{}'); } catch { body = {}; }
  const { status, body: out } = await api.handle(body);
  return new Response(JSON.stringify(out), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
});
