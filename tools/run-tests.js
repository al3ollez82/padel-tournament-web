// Runs every tests/*.test.js in its own Node process (they patch the engine, so each needs a clean copy)
// and prints one summary. Exit code is non-zero if any file fails.
// Run with: npm test            (or: node tools/run-tests.js [filter], e.g. node tools/run-tests.js v26a)
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), dir = path.join(root, 'tests');
const filter = process.argv[2] || '';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.js') && f.includes(filter)).sort();
if (!files.length) { console.error('No test files match "' + filter + '"'); process.exit(1); }
const failed = []; const t0 = Date.now();
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join('tests', f)], { cwd: root, encoding: 'utf8', timeout: 5 * 60 * 1000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const last = out.trim().split('\n').pop() || '';
  if (r.status === 0 && !r.error) console.log('  ok    ' + f.padEnd(22) + last.trim());
  else { failed.push(f); console.log('  FAIL  ' + f + (r.error ? '  (' + r.error.message + ')' : '') + '\n' + out.replace(/^/gm, '        ')); }
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log('\n' + (files.length - failed.length) + '/' + files.length + ' test files passed in ' + secs + 's' + (failed.length ? '. Failed: ' + failed.join(', ') : ''));
process.exit(failed.length ? 1 : 0);
