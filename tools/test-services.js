// Runs services/test.mjs using the PGlite copy installed for supabase/tests (so services/ needs no install of its own).
// Run with: npm run test:services   (after: npm ci --prefix supabase/tests)
const path = require('path'), { pathToFileURL } = require('url'), { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
let entry;
try { entry = require.resolve('@electric-sql/pglite', { paths: [path.join(root, 'supabase/tests')] }); }
catch (e) { console.error('PGlite not installed. Run: npm ci --prefix supabase/tests'); process.exit(1); }
const env = Object.assign({}, process.env, { PGLITE: process.env.PGLITE || pathToFileURL(entry).href });
const r = spawnSync(process.execPath, [path.join(root, 'services/test.mjs')], { cwd: root, env, stdio: 'inherit' });
process.exit(r.status === null ? 1 : r.status);
