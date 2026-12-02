// Stamps service-worker.js with a hash of the app-shell files, so the browser sees a new version (and a new cache name) whenever any of them changes.
// Run with: node tools/build-pwa.js   (after every change to css/, js/, index.html, icons/ or manifest.json)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
const list = eval(sw.match(/var SHELL = (\[[\s\S]*?\]);/)[1]);
const h = crypto.createHash('sha1');
list.filter(f => f !== './').forEach(f => { const p = path.join(root, f); if (fs.existsSync(p)) { h.update(f); h.update(fs.readFileSync(p)); } });
const build = 'v24-' + h.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(root, 'service-worker.js'), sw.replace(/var BUILD = '[^']*';/, "var BUILD = '" + build + "';"));
console.log('service-worker.js BUILD =', build, '(' + list.length + ' shell files)');
