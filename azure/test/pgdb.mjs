// Lets supabase/tests/api.test.mjs run against a real PostgreSQL server through a real PostgREST, as in Azure:
//   db0 = a direct connection for the test's own checks, db = what the server functions use. Started by azure/test/run.mjs.
import pg from 'pg';
import { PostgrestClient } from '@supabase/postgrest-js';
import { SignJWT } from 'jose';

pg.types.setTypeParser(20, (v) => parseInt(v, 10)); pg.types.setTypeParser(1700, (v) => parseFloat(v));
const realFetch = globalThis.fetch;      // some tests put a stand-in in its place
export async function connect(url, rest, secret) {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const key = await new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('2h').sign(new TextEncoder().encode(secret));
  return {
    db0: { query: (t, p) => pool.query(t, p), exec: (t) => pool.query(t), end: () => pool.end() },
    db: new PostgrestClient(rest, { headers: { Authorization: 'Bearer ' + key }, fetch: (...a) => realFetch(...a) }),
  };
}
