// Edge Function "api": the server for the website. One endpoint, same actions as the old Apps Script web app.
// Deploy:  supabase functions deploy api --no-verify-jwt        (login/register are called before anyone is signed in;
//          every other action carries the user's own Supabase token in the request body and is checked in core.js)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
// Optional:  supabase secrets set AUTH_EMAIL_DOMAIN=players.jvtpadel.app
// After changing js/engine.js run:  node tools/build-edge.js   and deploy again.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk';
import { makeApi } from './core.js';
import engine from './engine.generated.js';
import { makeNotificationService } from './notifications/service.js';
import { providerFromEnv } from './notifications/providers.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SERVICE, opts);
const anon = () => createClient(URL_, ANON, opts);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// v26x: password e-mails. Uses Resend (https://resend.com): supabase secrets set RESEND_API_KEY=re_... MAIL_FROM="JVT Padel <no-reply@your-domain>"
// Without RESEND_API_KEY the "Forgot password" mail is switched off and the screen tells the player to ask an organizer.
const RESEND_KEY = Deno.env.get('RESEND_API_KEY') || '';
const MAIL_FROM = Deno.env.get('MAIL_FROM') || 'JVT Padel <onboarding@resend.dev>';
const mailer = RESEND_KEY ? {
  async send(m: { to: string; subject: string; text: string; html: string }) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: MAIL_FROM, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
    });
    if (!r.ok) throw new Error('mail ' + r.status);
  },
} : undefined;

// v26au: AI prompt-file scheduling and draws (Anthropic Messages API). supabase secrets set ANTHROPIC_API_KEY=sk-ant-... [AI_MODEL=claude-sonnet-5-5]
// Without ANTHROPIC_API_KEY the AI buttons show a "not switched on" message. The key never leaves the server.
const AI_KEY = Deno.env.get('ANTHROPIC_API_KEY') || '';
const AI_MODEL = Deno.env.get('AI_MODEL') || 'claude-sonnet-5-5';
const ai = AI_KEY ? {
  async complete(system: string, user: string): Promise<string> {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 100000);
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: ctl.signal,
        headers: { 'x-api-key': AI_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: AI_MODEL, max_tokens: 16000, system, messages: [{ role: 'user', content: user }] }),
      });
      if (!r.ok) {      // pass on Anthropic's own reason (for example: credit balance too low, unknown model) so it can be fixed; the key is never included
        let why = ''; try { const j = await r.json(); why = (j && j.error && j.error.message) || ''; } catch (_e) { /* no body */ }
        throw new Error('AI ' + r.status + (why ? ': ' + why : ''));
      }
      const j = await r.json();
      return (j.content || []).map((c: { text?: string }) => c.text || '').join('');
    } finally { clearTimeout(timer); }
  },
} : undefined;

// v26bs: the Events AI importer reads an event document and answers with JSON that must match a schema (structured outputs),
// through the official Anthropic SDK and the same ANTHROPIC_API_KEY. The AI sees the document only, never the player list.
//   optional: EVENTS_AI_MODEL (default claude-opus-5-5), EVENTS_AI_EFFORT (low | medium | high, default medium)
// If the model declines, Anthropic's server-side fallback model answers instead ("fallbacks": "default").
const EV_MODEL = Deno.env.get('EVENTS_AI_MODEL') || 'claude-opus-5-5';
const EV_EFFORT = ['low', 'medium', 'high'].includes(Deno.env.get('EVENTS_AI_EFFORT') || '') ? Deno.env.get('EVENTS_AI_EFFORT')! : 'medium';
const evClient = AI_KEY ? new Anthropic({ apiKey: AI_KEY, timeout: 140000, maxRetries: 0 }) : null;
const eventsAi = evClient ? {
  model: EV_MODEL,
  async extract({ system, user, schema }: { system: string; user: string; schema: Record<string, unknown> }) {
    // deno-lint-ignore no-explicit-any
    const params: any = {
      model: EV_MODEL,
      max_tokens: 32000,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: EV_EFFORT, format: { type: 'json_schema', schema } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    };
    const res = await evClient.beta.messages.stream(params).finalMessage();      // streamed: a long document can take a while
    if (res.stop_reason === 'refusal') { const e = new Error('declined') as Error & { refusal?: boolean }; e.refusal = true; throw e; }
    if (res.stop_reason === 'max_tokens') throw new Error('the document has too many items for one analysis; split it');
    // deno-lint-ignore no-explicit-any
    const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { data: JSON.parse(text || '{}'), model: res.model };
  },
} : null;

// v26bf: WhatsApp notifications. UltraMsg today (swap to Meta WhatsApp Cloud API with WHATSAPP_PROVIDER=meta, no code change).
//   supabase secrets set ULTRAMSG_INSTANCE_ID=instance12345 ULTRAMSG_TOKEN=xxxx WHATSAPP_CRON_SECRET=<long random text>
//   optional: WHATSAPP_PROVIDER=mock (dry run, nothing is sent)  APP_URL=https://your-site.netlify.app  WHATSAPP_TZ_OFFSET=+04:00
//             WHATSAPP_DEFAULT_COUNTRY=971  WHATSAPP_SEND_GAP_MS=1200
// The credentials stay here on the server. An admin switches sending on in the app (More > WhatsApp). See docs/WHATSAPP.md.
const ENV = Deno.env.toObject();
const notify = makeNotificationService({
  db: admin,
  provider: providerFromEnv(ENV),
  brand: 'JVT Padel Community',
  appUrl: ENV.APP_URL || '',
  defaultCountry: ENV.WHATSAPP_DEFAULT_COUNTRY || '971',
  sendGapMs: Number(ENV.WHATSAPP_SEND_GAP_MS || 1200),
  log: (m: string) => console.log(m),
});
// Messages are sent after the reply has gone back to the browser (EdgeRuntime.waitUntil), so nobody waits for WhatsApp.
// deno-lint-ignore no-explicit-any
const edgeRuntime = (globalThis as any).EdgeRuntime;
const defer = edgeRuntime && typeof edgeRuntime.waitUntil === 'function' ? (p: Promise<unknown>) => edgeRuntime.waitUntil(p) : null;

const api = makeApi({
  notify,
  defer,
  cronSecret: ENV.WHATSAPP_CRON_SECRET || '',
  notifyTz: ENV.WHATSAPP_TZ_OFFSET || '+04:00',
  db: admin,
  mailer,
  ai,
  eventsAi,
  engine,
  emailDomain: Deno.env.get('AUTH_EMAIL_DOMAIN') || 'players.jvtpadel.app',
  auth: {
    async userFromToken(jwt: string) { const { data } = await admin.auth.getUser(jwt); return data?.user?.id ?? null; },
    async createUser(email: string, password: string) {
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error || !data.user) throw new Error(error?.message || 'Could not create the account.');
      return { id: data.user.id };
    },
    async findUserIdByEmail(email: string) {
      for (let page = 1; page <= 50; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error || !data.users.length) return null;
        const u = data.users.find((x) => (x.email || '').toLowerCase() === email.toLowerCase());
        if (u) return u.id;
        if (data.users.length < 1000) return null;
      }
      return null;
    },
    async updatePassword(id: string, password: string) {
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) throw new Error(error.message);
    },
    async deleteUser(id: string) { await admin.auth.admin.deleteUser(id); },
    async signIn(email: string, password: string) {
      const { data, error } = await anon().auth.signInWithPassword({ email, password });
      return error || !data.session ? null : data.session;
    },
    async refresh(refreshToken: string) {
      const { data, error } = await anon().auth.refreshSession({ refresh_token: refreshToken });
      return error || !data.session ? null : data.session;
    },
  },
  storage: {
    async put(path: string, bytes: Uint8Array, contentType: string, bucket = 'images') {
      const { error } = await admin.storage.from(bucket).upload(path, bytes, { contentType, upsert: true });
      if (error) throw new Error(error.message);
      return admin.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    },
    async remove(paths: string[], bucket = 'images') {
      const { error } = await admin.storage.from(bucket).remove(paths);
      if (error) throw new Error(error.message);
    },
    // 26cd: links that expire, for pictures in a private bucket (the marketplace). Returns Map(path -> url).
    async signedUrls(paths: string[], bucket: string, seconds: number) {
      const { data, error } = await admin.storage.from(bucket).createSignedUrls(paths, seconds);
      if (error) throw new Error(error.message);
      return new Map((data || []).filter((x) => x.signedUrl && x.path).map((x) => [x.path as string, x.signedUrl as string]));
    },
  },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let body: Record<string, unknown>;
  try { body = JSON.parse(await req.text() || '{}'); } catch { body = {}; }
  const result = await api.handle(body);
  return new Response(JSON.stringify(result), { headers: { ...CORS, 'Content-Type': 'application/json' } });
});
