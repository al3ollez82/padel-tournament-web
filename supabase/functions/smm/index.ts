// Edge Function "smm": the Social Media Manager server (26bg-1). Admins and organizers only; every action is checked in core.js.
// Deploy:  supabase functions deploy smm --no-verify-jwt     (the user's own Supabase token travels in the request body, as for "api")
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically. Needs migrations 43, 44 and 45.
// The rules engine is shared with the "api" function (one copy, built by tools/build-edge.js); this function only reads it.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk';
import { makeSmmApi } from './core.js';
import engine from '../api/engine.generated.js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

const api = makeSmmApi({
  db: admin,
  engine,
  storage,
  ai,
  auth: {
    async userFromToken(jwt: string) { const { data } = await admin.auth.getUser(jwt); return data?.user?.id ?? null; },
  },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response(JSON.stringify({ ok: false, error: 'Use POST.' }), { status: 405, headers: { ...CORS, 'Content-Type': 'application/json' } });
  let body: Record<string, unknown>;
  try { body = JSON.parse(await req.text() || '{}'); } catch { body = {}; }
  const { status, body: out } = await api.handle(body);
  return new Response(JSON.stringify(out), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
});
