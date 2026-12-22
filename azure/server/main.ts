// The JVT Padel server in Azure: the same "api" and "smm" functions that run in Supabase, in one container (26de).
//   /functions/v1/api   /functions/v1/smm    same addresses as in Supabase, so only the host name changes
//   /health                                   200 when the database answers (used by Azure to watch the container)
// Settings: see azure/server/app.env.example and supabase/functions/_shared/hosting.ts.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { database, functionNamed, onAzure } from '../../supabase/functions/_shared/hosting.ts';

for (const n of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'DB_REST_URL', 'DB_JWT_SECRET']) {
  if (!(Deno.env.get(n) || '').trim()) { console.error('Missing setting: ' + n); Deno.exit(1); }
}
if (!onAzure) Deno.exit(1);
await import('../../supabase/functions/api/index.ts');
await import('../../supabase/functions/smm/index.ts');

const db = database(createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } }));

Deno.serve({ port: Number(Deno.env.get('PORT') || 8000), hostname: '0.0.0.0' }, async (req) => {
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  if (path === '/health') {
    const { error } = await db.from('courts').select('id').limit(1);
    return new Response(error ? 'database not ready' : 'ok', { status: error ? 503 : 200 });
  }
  const m = /^\/functions\/v1\/(api|smm)$/.exec(path);
  const fn = m && functionNamed(m[1]);
  return fn ? await fn(req) : new Response('Not found', { status: 404 });
});
