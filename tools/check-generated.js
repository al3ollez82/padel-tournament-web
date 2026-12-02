// Confirms the generated files match a fresh build, without touching your working copy.
// Copies the build inputs to a temp folder, runs the three build scripts there, and compares.
// Run with: npm run check:generated   (if it fails: npm run build, then re-test)
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const GENERATED = ['service-worker.js', 'apps-script/Code.gs', 'supabase/functions/api/engine.generated.js'];
const BUILDS = ['tools/build-pwa.js', 'tools/build-appsscript.js', 'tools/build-edge.js'];
const SKIP = new Set(['node_modules', '.git']);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jvt-gen-'));
try {
  fs.cpSync(root, tmp, { recursive: true, filter: src => !SKIP.has(path.basename(src)) });
  for (const b of BUILDS) execFileSync(process.execPath, [path.join(tmp, b)], { cwd: tmp, stdio: 'pipe' });
  const stale = GENERATED.filter(f => fs.readFileSync(path.join(root, f), 'utf8') !== fs.readFileSync(path.join(tmp, f), 'utf8'));
  GENERATED.forEach(f => console.log((stale.includes(f) ? '  STALE ' : '  ok    ') + f));
  if (stale.length) { console.error('\nGenerated files are out of date. Run: npm run build'); process.exitCode = 1; }
  else console.log('\nAll generated files match a fresh build.');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
