// The whole move, rehearsed on this computer with made-up data (26de). Needs Docker and Node 20+.
//   cd azure/test && npm ci && node run.mjs
// "Supabase" is a PostgreSQL server with our SQL files and an account like Supabase's; "Azure" is a second, empty one whose admin
// is not a superuser. PostgREST, the tools (db.sh) and the server (main.ts) are the real ones. Only Supabase Auth is a stand-in.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '../..');
const PG_IMAGE = process.env.PG_IMAGE || 'postgres:17', REST_IMAGE = process.env.REST_IMAGE || 'postgrest/postgrest:v14.1';
const P = { src: 55431, dst: 55432, rest: 55433, auth: 55434, server: 55435, old: 55436 };
const SECRET = 'test-secret-test-secret-test-secret-123', REST_PASSWORD = "re'st pass";
const SRC = `postgresql://sbadmin:pw@127.0.0.1:${P.src}/postgres`, DST = `postgresql://azadmin:pw@127.0.0.1:${P.dst}/postgres`, APP = DST.replace(/postgres$/, 'jvt');
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const quiet = (f) => { try { f(); } catch { /* not there */ } };
const names = ['jvt-t-src', 'jvt-t-dst', 'jvt-t-rest'];
const kids = [];
const clean = () => { kids.forEach((k) => k.kill()); names.forEach((n) => quiet(() => docker('rm', '-f', n))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f, ms = 60000) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { if (await f()) return; } catch (e) { last = e; } await sleep(300); } throw new Error('timeout: ' + what + ' ' + (last?.message || '')); }
async function sql(url, text, params) { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(text, params)).rows; } finally { await c.end(); } }
function tool(args, env = {}) {      // db.sh inside the PostgreSQL image, as in the Azure job
  const e = { SUPABASE_DB_URL: SRC, AZURE_DB_URL: DST, REST_PASSWORD, ...env };
  try { return { ok: true, out: execFileSync('docker', ['run', '--rm', '--network', 'host', '-v', `${root}:/app:ro`, ...Object.keys(e).flatMap((k) => ['-e', k]), '--entrypoint', 'bash', PG_IMAGE, '/app/azure/tools/db.sh', ...args], { encoding: 'utf8', env: { ...process.env, ...e }, stdio: ['ignore', 'pipe', 'pipe'] }) }; }
  catch (x) { return { ok: false, out: (x.stdout || '') + (x.stderr || '') }; }
}
let n = 0; const step = (t) => console.log(`  ok  ${++n}. ${t}`);

clean(); process.on('exit', clean); process.on('SIGINT', () => process.exit(1));
for (const [name, port] of [['jvt-t-src', P.src], ['jvt-t-dst', P.dst]]) docker('run', '-d', '--name', name, '--network', 'host', '-e', 'POSTGRES_PASSWORD=pw', '-e', 'POSTGRES_INITDB_ARGS=' + (name === 'jvt-t-src' ? '--locale=C.UTF-8' : ''), PG_IMAGE, '-c', `port=${port}`, '-c', 'listen_addresses=127.0.0.1');
const SU = { src: `postgresql://postgres:pw@127.0.0.1:${P.src}/postgres`, dst: `postgresql://postgres:pw@127.0.0.1:${P.dst}/postgres` };
for (const k of ['src', 'dst']) await until(k, async () => (await sql(SU[k], 'select 1')).length);

// ---- "Supabase": the parts Supabase provides, then our own SQL files, run by an account that is no superuser
await sql(SU.src, `create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create role sbadmin login password 'pw' createrole createdb bypassrls; grant anon, authenticated, service_role to sbadmin;
  grant set on parameter session_replication_role to sbadmin; alter schema public owner to sbadmin; grant create on database postgres to sbadmin;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text); alter table storage.objects enable row level security;
  create publication supabase_realtime; alter publication supabase_realtime owner to sbadmin; alter table storage.objects owner to sbadmin; alter table storage.buckets owner to sbadmin; alter table auth.users owner to sbadmin;
  grant usage on schema auth, storage, public to anon, authenticated, service_role, sbadmin; grant all on all tables in schema auth, storage to sbadmin;`);
await sql(SRC, 'alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant execute on functions to anon, authenticated, service_role');
const FILES = /^const FILES = \[(.*?)\]/m.exec(readFileSync(path.join(root, 'supabase/tests/run.mjs'), 'utf8'))[1].match(/[\w]+\.sql/g);
for (const f of FILES) await sql(SRC, readFileSync(path.join(root, 'supabase', f), 'utf8')).catch((e) => { throw new Error(f + ': ' + e.message); });
await sql(SU.dst, `create role azadmin login password 'pw' createrole createdb bypassrls`);
step('two servers are ready; "Supabase" has our ' + FILES.length + ' SQL files');

let r = tool(['inventory']); assert.ok(r.ok, r.out); const inv = JSON.parse(r.out.replace("END OF REPORT", "")); assert.ok(Object.keys(inv.tables).length >= 80); assert.deepEqual(inv.links_to_other_schemas.length, 1); assert.equal(inv.timed_jobs_installed, false);
step('inventory: ' + Object.keys(inv.tables).length + ' tables');
r = tool(['copy']); assert.ok(r.ok, r.out); assert.match(r.out, /SAME: all/); assert.equal((await sql(APP, 'select datcollate c from pg_database where datname = current_database()'))[0].c, 'C.UTF-8', 'same sorting rules as the source'); step('copy: structure of an empty app is the same on both sides');

docker('run', '-d', '--name', 'jvt-t-rest', '--network', 'host', '-e', `PGRST_DB_URI=postgresql://authenticator:${encodeURIComponent(REST_PASSWORD)}@127.0.0.1:${P.dst}/jvt`, '-e', 'PGRST_DB_SCHEMAS=public', '-e', 'PGRST_JWT_SECRET=' + SECRET,
  '-e', 'PGRST_DB_MAX_ROWS=1000', '-e', 'PGRST_DB_POOL=15', '-e', 'PGRST_SERVER_HOST=127.0.0.1', '-e', 'PGRST_SERVER_PORT=' + P.rest, '-e', 'PGRST_OPENAPI_MODE=disabled', REST_IMAGE);
const rest = `http://127.0.0.1:${P.rest}`;
await until('PostgREST', async () => (await fetch(rest + '/players')).status === 401);
const bad = await new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('5m').sign(new TextEncoder().encode('another-secret-another-secret-another'));
assert.equal((await fetch(rest + '/players', { headers: { Authorization: 'Bearer ' + bad } })).status, 401); step('PostgREST refuses calls without a key and with a wrong key');

// ---- every server test, on real PostgreSQL through real PostgREST
await sql(APP, `create table auth.users (id uuid primary key default gen_random_uuid(), email text)`);      // only so the tests can look at their pretend logins
let out = '';
try { out = execFileSync(process.execPath, ['api.test.mjs'], { cwd: path.join(root, 'supabase/tests'), encoding: 'utf8', env: { ...process.env, API_TEST_PG: APP, DB_REST_URL: rest, DB_JWT_SECRET: SECRET }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 420000 }); }
catch (e) { console.log(((e.stdout || '') + (e.stderr || '')).split('\n').filter((l) => !/^  ok|^    at /.test(l)).join('\n').slice(0, 9000)); throw new Error('server tests failed on Azure-style database'); }
step('server tests on PostgreSQL + PostgREST: ' + out.trim().split('\n').pop());

// ---- going back, then a copy with real-looking data
const users = await sql(APP, 'select id, email from auth.users');
for (const u of users) await sql(SRC, 'insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [u.id, u.email]);
await sql(APP, 'drop table auth.users');
assert.match(tool(['back'], { CONFIRM_BACK: 'yes' }).out, /not marked LIVE/); r = tool(['live']); assert.equal(r.ok, false); assert.match(r.out, /two sides differ/); r = tool(['live'], { SKIP_COMPARE: 'yes' }); assert.ok(r.ok, r.out);
r = tool(['copy']); assert.equal(r.ok, false); assert.match(r.out, /is LIVE/); step('once marked LIVE, "copy" refuses');
assert.match(tool(['back']).out, /CONFIRM_BACK/);
r = tool(['back', 'yes']); assert.match(r.out, /SAME: all/); step('back: Supabase holds exactly the Azure data. ' + (/Rows compared: \d+/.exec(r.out) || [''])[0]);
await sql(DST, `comment on database jvt is null`);
r = tool(['copy']); assert.match(r.out, /SAME: all/); step('copy again with that data: identical. ' + (/Rows compared: \d+/.exec(r.out) || [''])[0]);
await sql(APP, `update players set "firstName" = "firstName" || 'x' where id = (select id from players order by id limit 1)`);
r = tool(['compare']); assert.equal(r.ok, false); assert.match(r.out, /DIFFERENT[^]*players/); step('compare notices one changed letter in one row');
r = tool(['copy']); assert.match(r.out, /SAME: all/);

// ---- the real server in front of it, with a stand-in for Supabase Auth
const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
const jwk = { ...await exportJWK(publicKey), kid: 'k1', alg: 'ES256', use: 'sig' }, SB = `http://127.0.0.1:${P.auth}`;
const token = (sub, exp = '1h') => new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(sub).setIssuer(SB + '/auth/v1').setAudience('authenticated').setExpirationTime(exp).sign(privateKey);
const adminId = crypto.randomUUID(), changes = []; let asked = 0;
await sql(APP, `insert into players (id, username, "firstName", role, "authId", is_approved, approval_status) values ('t_admin', 'zz.admin', 'Test', 'admin', $1, true, 'APPROVED')`, [adminId]);
const authServer = http.createServer(async (q, s) => {
  let b = ''; for await (const c of q) b += c;
  const send = (code, o) => { s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
  if (q.url.includes('jwks.json')) return send(200, { keys: [jwk] });
  if (q.url.startsWith('/auth/v1/user')) { asked++; return send(401, { message: 'invalid' }); }
  if (q.url.includes('grant_type=password')) { const j = JSON.parse(b); return j.email.startsWith('zz.admin@') && j.password === 'secret1' ? send(200, { access_token: await token(adminId), refresh_token: 'r1', token_type: 'bearer', expires_in: 3600, user: { id: adminId, aud: 'authenticated', email: j.email } }) : send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' }); }
  changes.push(q.method + ' ' + q.url); send(404, {});
}).listen(P.auth, '127.0.0.1');
const deno = path.join(here, 'node_modules/deno/deno');
const denoRun = (file, env, extra = []) => { const k = spawn(deno, ['run', '--config', path.join(root, 'azure/server/deno.json'), '--allow-net', '--allow-env', '--allow-sys', '--allow-read', ...extra, path.join(root, file)], { env: { ...process.env, SUPABASE_URL: SB, SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', WHATSAPP_PROVIDER: 'mock', ...env }, stdio: ['ignore', 'inherit', 'inherit'] }); kids.push(k); return k; };
denoRun('azure/server/main.ts', { DB_REST_URL: rest, DB_JWT_SECRET: SECRET, PORT: String(P.server) });
const at = (port, fn = 'api') => async (body, raw) => { const x = await fetch(`http://127.0.0.1:${port}${fn}`, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }); return raw ? x : x.json(); };
const call = at(P.server, '/functions/v1/api'), smm = at(P.server, '/functions/v1/smm');
await until('server', async () => (await fetch(`http://127.0.0.1:${P.server}/health`)).status === 200, 120000);
assert.equal((await fetch(`http://127.0.0.1:${P.server}/anything`)).status, 404);
assert.equal((await call({ action: 'ping' })).ok, true);
assert.equal((await call({ action: 'login', username: 'zz.admin', password: 'wrong' })).ok, false);
const li = await call({ action: 'login', username: 'zz.admin', password: 'secret1' }); assert.equal(li.ok, true, li.error);
const snap = await call({ action: 'snapshot', token: li.token }); assert.equal(snap.ok, true, snap.error); assert.ok(snap.state.players.length > 10);
step('the server runs: sign-in and a full refresh (' + snap.state.players.length + ' players)');
{ const size = (enc) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port: P.server, path: '/functions/v1/api', method: 'POST', headers: { 'accept-encoding': enc } }, (x) => { const b = []; x.on('data', (c) => b.push(c)); x.on('end', () => ok({ enc: x.headers['content-encoding'], body: Buffer.concat(b) })); }); q.on('error', no); q.end(JSON.stringify({ action: 'snapshot', token: li.token })); });
  const zip = await size('gzip, br'), plain = await size('identity'); assert.equal(zip.enc, 'gzip'); assert.equal(plain.enc, undefined); assert.equal(JSON.parse(gunzipSync(zip.body)).ok, true); assert.ok(zip.body.length * 3 < plain.body.length);
  step(`answers are compressed: a full refresh is ${Math.round(zip.body.length / 1024)} KB instead of ${Math.round(plain.body.length / 1024)} KB`); }
const mk = await call({ action: 'act', token: li.token, name: 'createTournament', args: { type: 'GROUP_STAGE', name: 'Azure Cup', level: 'OPEN', date: '2027-01-10', location: 'JVT', capacity: 8, fees: 0, isActive: true, category: 'MEN' } }); assert.equal(mk.ok, true, mk.error);
assert.equal((await sql(APP, `select count(*)::int c from tournaments where name = 'Azure Cup'`))[0].c, 1); step('a new tournament is saved in the Azure database');
assert.equal(asked, 0); assert.equal((await call({ action: 'snapshot', token: await token(adminId, '-1m') })).auth, true); assert.equal((await call({ action: 'snapshot', token: li.token.slice(0, -6) + 'AAAAAA' })).auth, true); assert.equal((await call({ action: 'snapshot', token: await token(crypto.randomUUID()) })).auth, true);
assert.equal(asked, 0); step('sessions are checked in the server itself: valid yes; expired, changed or unknown no');
await sql(APP, `update players set role = 'player', blocked = true where id = 't_admin'`); assert.equal((await call({ action: 'snapshot', token: li.token })).auth, true); await sql(APP, `update players set role = 'admin', blocked = false where id = 't_admin'`); step('a blocked player is out at once');
{ const k = denoRun('azure/server/main.ts', { DB_REST_URL: rest, DB_JWT_SECRET: SECRET, PORT: String(P.old), REHEARSAL: '1' }), reh = at(P.old, '/functions/v1/api');
  await until('rehearsal server', async () => (await fetch(`http://127.0.0.1:${P.old}/health`)).status === 200);
  const l2 = await reh({ action: 'login', username: 'zz.admin', password: 'secret1' }); assert.equal(l2.ok, true, l2.error); changes.length = 0;
  const pw = await reh({ action: 'changePassword', token: l2.token, oldPassword: 'secret1', newPassword: 'secret2' }); assert.equal(pw.ok, false); assert.match(pw.error, /rehearsal/i); assert.deepEqual(changes, []);
  const gone = new Promise((r2) => k.once('exit', r2)); k.kill(); await gone; } step('rehearsal: signing in works, changing a login is refused before it reaches Supabase');
assert.equal((await smm({ action: 'nothing' }, true)).status >= 400, true); step('the social media function answers too');

// ---- the old Supabase functions: maintenance, then forwarding
async function old(env, f, fn = 'api') { const k = denoRun(`supabase/functions/${fn}/index.ts`, { DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${P.old}`, ...env }); try { await until('old function', async () => (await fetch(`http://127.0.0.1:${P.old}/`, { method: 'OPTIONS' })).status === 200); await f(at(P.old, '/')); } finally { const gone = new Promise((r2) => k.once('exit', r2)); k.kill(); await gone; } }
await old({ MAINTENANCE: '1' }, async (c) => { const m = await c({ action: 'snapshot', token: li.token }); assert.equal(m.ok, false); assert.equal(m.maintenance, true); assert.equal(m.auth, undefined); assert.match(m.error, /back shortly/); });
await old({ MAINTENANCE: '1' }, async (c) => { assert.equal((await c({ action: 'x' }, true)).status, 503); }, 'smm'); step('maintenance: a friendly message, nobody is signed out');
await old({ FORWARD_TO: `http://127.0.0.1:${P.server}`, MAINTENANCE: '1' }, async (c) => { const f = await c({ action: 'snapshot', token: li.token }); assert.equal(f.ok, true, f.error); assert.ok(f.state.tournaments.some((t) => t.name === 'Azure Cup')); });
await old({ FORWARD_TO: `http://127.0.0.1:${P.server}` }, async () => { const g = await fetch(`http://127.0.0.1:${P.old}/?state=x&error=denied`, { redirect: 'manual' }); assert.ok([200, 302].includes(g.status)); assert.match(g.headers.get('location') || await g.text(), /ig=|Instagram/); }, 'smm');
step('forwarding: a phone with an older copy of the app, and the Instagram sign-in address, reach the new server');
clean(); authServer.close();
console.log(`\n${n} checks passed`); process.exit(0);
