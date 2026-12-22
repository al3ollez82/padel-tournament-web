// 26de: the move to Azure. The settings that decide where the app goes, and what azure/setup.py would send to Azure (with a stand-in for "az").
const assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// ---- the website: Supabase unless apiUrl is set
const config = read('js/config.js'), store = read('js/store.js');
assert.match(config, /apiUrl:\s*'(https:\/\/[^']+)?'/, 'apiUrl is empty or an https address');
assert.ok(!/service_role|sb_secret_/.test(config.replace(/\/\/.*$/gm, '')), 'no secret key in the public config');
assert.match(store, /store\.apiUrl = .*\|\| store\.supabaseUrl/);

// ---- both functions go through the shared gate
for (const f of ['api', 'smm']) {
  const t = read(`supabase/functions/${f}/index.ts`);
  assert.match(t, new RegExp(`serve\\('${f}'`)); assert.match(t, /database\(admin\)/); assert.match(t, /sessionUser\(admin\)/); assert.match(t, /supabaseOptions\(/);
  assert.ok(!/Deno\.serve\(/.test(t), f + ' does not start on its own');
}
// every setting the functions read has a line in the settings file (or is made by setup.py / used only in Supabase)
const example = read('azure/server/app.env.example'), known = new Set([...example.matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1]));
const elsewhere = new Set(['DB_REST_URL', 'DB_JWT_SECRET', 'FORWARD_TO', 'MAINTENANCE', 'MAINTENANCE_TEXT', 'REHEARSAL', 'SUPABASE_URL', 'SUPABASE_ANON_KEY']);
const used = new Set();
for (const f of ['api', 'smm']) for (const m of read(`supabase/functions/${f}/index.ts`).matchAll(/env(?:\.get)?\('([A-Z][A-Z0-9_]+)'\)/g)) used.add(m[1]);
assert.ok(used.size > 5); for (const n of used) assert.ok(known.has(n) || elsewhere.has(n), n + ' is missing in app.env.example');
assert.ok(![...example.matchAll(/^(\w*(?:KEY|TOKEN|SECRET|PASSWORD))=(.+)$/gm)].length, 'the example holds no secrets');

// ---- azure/setup.py
if (spawnSync('python3', ['--version']).status !== 0) { console.log('v26de: passed (python3 is not here, setup.py was not tried)'); process.exit(0); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jvt-az-')), home = path.join(tmp, 'home'), log = path.join(tmp, 'calls.jsonl');
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
fs.writeFileSync(path.join(tmp, 'az'), `#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(2), b = a[a.indexOf('--body') + 1], body = a.includes('--body') ? JSON.parse(fs.readFileSync(b.slice(1), 'utf8')) : null;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ a, body }) + '\\n');
const url = a[a.indexOf('--url') + 1] || '', out = (o) => { console.log(JSON.stringify(o)); process.exit(0); };
if (a[0] === 'account') out({ id: 'sub-1', name: 'Test' });
if (a.includes('list-skus')) out([{ name: 'Standard_B1ms' }]);
if (a[0] !== 'rest') { if (a.includes('show')) process.exit(3); out({ principalId: 'p', customerId: 'ws', primarySharedKey: 'k' }); }
if (url.includes('/start?')) out({ name: 'run-1' });
if (url.includes('/executions/')) out({ properties: { status: process.env.FAIL_RUN ? 'Failed' : 'Succeeded' } });
if (url.includes('loganalytics')) out({ tables: [{ rows: [['SAME: all 90 lines match'], ['END OF REPORT']] }] });
if (url.includes('listSecrets') || (a.includes('get') && url.includes('budgets'))) process.exit(3);
out({ properties: { provisioningState: 'Succeeded', configuration: { ingress: { fqdn: 'not-there.invalid' } } } });
`, { mode: 0o755 });
const run = (args, input = '', env = {}) => { fs.writeFileSync(log, ''); const r = spawnSync('python3', ['-B', path.join(root, 'azure/setup.py'), ...args], { encoding: 'utf8', input, env: { ...process.env, PATH: tmp + path.delimiter + process.env.PATH, JVT_AZURE_HOME: home, JVT_AZURE_WAIT: '0.02', ...env } });
  return { ...r, text: r.stdout + r.stderr, calls: fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) }; };
const puts = (r, what) => r.calls.filter((c) => c.a.includes('put') && c.a.some((x) => x.includes(what))).map((c) => c.body);

assert.equal(run(['start']).status, 0); const file = path.join(home, 'settings.env');
assert.equal(fs.statSync(file).mode & 0o077, 0, 'only you can read the settings');
let r = run(['check']); assert.equal(r.status, 1); assert.match(r.text, /SUPABASE_DB_URL is empty/);
r = run(['create']); assert.equal(r.status, 1); assert.equal(r.calls.length, 0, 'nothing is made with incomplete settings');
const values = { ALERT_EMAIL: 'owner@example.com', MONTHLY_LIMIT: '80', SUPABASE_SERVICE_ROLE_KEY: 'sb-service-xyz', SUPABASE_DB_URL: 'postgresql://postgres.ref:[YOUR-PASSWORD]@pooler.example.com:5432/postgres', SUPABASE_DB_PASSWORD: 'p@ss/w:rd', RESEND_API_KEY: 'resend-xyz', ULTRAMSG_TOKEN: 'ultra-xyz', SMM_TOKEN_KEY: 'smm-xyz', ANTHROPIC_API_KEY: 'ai-xyz' };
let text = fs.readFileSync(file, 'utf8'); for (const [k, v] of Object.entries(values)) text = text.replace(new RegExp(`^${k}=.*$`, 'm'), () => `${k}=${v}`); fs.writeFileSync(file, text);
assert.match(run(['copy']).text, /create" first/);
r = run(['check']); assert.equal(r.status, 0, r.text); assert.ok(!r.calls.some((c) => c.a.includes('create') || c.a.includes('put')), 'check makes nothing');
r = run(['create']); assert.equal(r.status, 0, r.text);
const db = r.calls.find((c) => c.a[1] === 'flexible-server' && c.a[2] === 'create').a.join(' ');
assert.match(db, /--subnet .*subnets\/database/); assert.match(db, /--backup-retention 14/); assert.match(db, /--location|-l uaenorth/); assert.ok(!/public-access/.test(db));
const state = JSON.parse(fs.readFileSync(path.join(home, 'state.json'), 'utf8')); assert.ok(state.jwt_secret.length >= 32); assert.equal(fs.statSync(path.join(home, 'state.json')).mode & 0o077, 0);
const job = puts(r, 'jobs/').at(-1), secret = (b, n) => b.properties.configuration.secrets.find((x) => x.name === n)?.value;
assert.equal(secret(job, 'supabase-db-url'), 'postgresql://postgres.ref:p%40ss%2Fw%3Ard@pooler.example.com:5432/postgres?sslmode=require'); assert.equal(job.properties.configuration.replicaRetryLimit, 0);
assert.equal(puts(r, 'budgets').length, 1);
r = run(['copy']); assert.equal(r.status, 0, r.text); assert.match(r.text, /SAME/); assert.deepEqual(puts(r, 'jobs/')[0].properties.template.containers[0].args, ['copy']);
r = run(['copy'], '', { FAIL_RUN: '1' }); assert.equal(r.status, 1, 'a failed job is a failure here too');

const names = (b) => b.properties.template.containers[0].env.map((e) => e.name), noSecrets = (b) => b.properties.template.containers.every((c) => c.env.every((e) => e.secretRef || !/xyz|p@ss/.test(e.value)));
r = run(['rehearse']); let app = puts(r, 'containerApps/')[0]; assert.ok(app, r.text);
assert.ok(names(app).includes('REHEARSAL') && names(app).includes('ANTHROPIC_API_KEY')); for (const n of ['RESEND_API_KEY', 'ULTRAMSG_TOKEN', 'SMM_TOKEN_KEY', 'SUPABASE_DB_PASSWORD', 'ALERT_EMAIL']) assert.ok(!names(app).includes(n), n + ' is not given to a rehearsal'); assert.equal(secret(app, 'whatsapp-provider'), 'mock');
assert.equal(app.properties.template.containers[1].env.find((e) => e.name === 'PGRST_SERVER_HOST').value, '127.0.0.1'); assert.equal(app.properties.configuration.ingress.targetPort, 8000); assert.ok(noSecrets(app));
r = run(['live'], 'no\n'); assert.equal(r.status, 1); assert.equal(r.calls.filter((c) => c.a.includes('put')).length, 0, 'live needs the word');
r = run(['live'], 'LIVE\n', { FAIL_RUN: '1' }); assert.equal(r.status, 1); assert.equal(puts(r, 'containerApps/').length, 0, 'no live server when the marking failed');
r = run(['live'], 'LIVE\n'); app = puts(r, 'containerApps/')[0]; assert.ok(app, r.text); assert.ok(!names(app).includes('REHEARSAL')); for (const n of ['RESEND_API_KEY', 'ULTRAMSG_TOKEN', 'SMM_TOKEN_KEY']) assert.ok(names(app).includes(n)); assert.ok(!names(app).includes('SUPABASE_DB_PASSWORD'));
r = run(['back'], 'x\n'); assert.equal(r.status, 1); assert.equal(r.calls.filter((c) => c.a.includes('put')).length, 0);
assert.match(run(['sql', 'README.md']).text, /from the supabase folder/);
for (const v of Object.values(values).filter((x) => /xyz|p@ss/.test(x))) assert.ok(!r.text.includes(v));
console.log('v26de: all passed');
