// Edge Function "smm": the Social Media Manager server (26bg-1). Admins and organizers only; every action is checked in core.js.
// Deploy:  supabase functions deploy smm --no-verify-jwt     (the user's own Supabase token travels in the request body, as for "api")
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically. Needs migration 43_social_media.sql.
// The rules engine is shared with the "api" function (one copy, built by tools/build-edge.js); this function only reads it.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { makeSmmApi } from './core.js';
import engine from '../api/engine.generated.js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const api = makeSmmApi({
  db: admin,
  engine,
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
