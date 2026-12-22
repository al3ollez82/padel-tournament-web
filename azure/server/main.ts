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

/** Supabase compresses every answer by itself; Deno does not. A full refresh is many times smaller this way. */
async function packed(req: Request, res: Response): Promise<Response> {
  const type = res.headers.get('content-type') || '', takes = /\bgzip\b(?!\s*;\s*q=0(?:\.0*)?\s*(?:,|$))/i.test(req.headers.get('accept-encoding') || '');
  if (!res.body || !/json|text|html/.test(type) || res.headers.has('content-encoding')) return res;
  const headers = new Headers(res.headers);
  headers.append('Vary', 'Accept-Encoding');
  const body = await res.arrayBuffer();
  if (!takes || body.byteLength < 1000) return new Response(body, { status: res.status, headers });
  headers.delete('content-length');
  headers.set('Content-Encoding', 'gzip');
  return new Response(await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(), { status: res.status, headers });
}

Deno.serve({ port: Number(Deno.env.get('PORT') || 8000), hostname: '0.0.0.0' }, async (req) => {
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  if (path === '/health') {
    const { error } = await db.from('courts').select('id').limit(1);
    return new Response(error ? 'database not ready' : 'ok', { status: error ? 503 : 200 });
  }
  const m = /^\/functions\/v1\/(api|smm)$/.exec(path);
  const fn = m && functionNamed(m[1]);
  return fn ? await packed(req, await fn(req)) : new Response('Not found', { status: 404 });
});
