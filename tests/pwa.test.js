// Run with: node tests/pwa.test.js   (PWA: manifest, icons, iOS tags, service worker shell list and version stamp)
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'); const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }
const png = f => { const b = fs.readFileSync(path.join(root, f)); assert.strictEqual(b.toString('latin1', 1, 4), 'PNG', f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const man = JSON.parse(rd('manifest.json')); const html = rd('index.html'); const sw = rd('service-worker.js');

test('manifest has the required fields and standalone portrait display', () => {
  ['name', 'short_name', 'description', 'start_url', 'background_color', 'theme_color'].forEach(k => assert(man[k], k));
  assert.strictEqual(man.display, 'standalone'); assert.strictEqual(man.orientation, 'portrait');
  assert(fs.existsSync(path.join(root, man.start_url.split('?')[0].replace('./', ''))));
});
test('every manifest icon exists with its declared size; 192, 256, 384, 512 and a maskable icon are present', () => {
  const sizes = man.icons.map(i => i.sizes); ['192x192', '256x256', '384x384', '512x512'].forEach(s => assert(sizes.includes(s), s));
  assert(man.icons.some(i => i.purpose === 'maskable'));
  man.icons.forEach(i => assert.deepStrictEqual(png(i.src), i.sizes.split('x').map(Number), i.src));
  assert.deepStrictEqual(png('icons/apple-touch-icon.png'), [180, 180]);
});
test('index.html links the manifest, iOS meta tags, touch icon, splash screens and the PWA script', () => {
  ['rel="manifest" href="manifest.json"', 'apple-mobile-web-app-capable" content="yes"', 'apple-mobile-web-app-status-bar-style" content="black"', 'rel="apple-touch-icon"', 'js/pwa.js', 'viewport-fit=cover'].forEach(x => assert(html.includes(x), x));
  const sp = [...html.matchAll(/apple-touch-startup-image" href="([^"]+)"/g)].map(m => m[1]); assert(sp.length >= 10);
  sp.forEach(f => { const m = f.match(/(\d+)x(\d+)/); assert.deepStrictEqual(png(f), [+m[1], +m[2]], f); });
  assert(rd('js/pwa.js').includes("register('service-worker.js'") && rd('js/pwa.js').includes('beforeinstallprompt'));
});
test('the service worker pre-caches only files that exist, has install / activate / fetch handlers and a stamped version', () => {
  const list = eval(sw.match(/var SHELL = (\[[\s\S]*?\]);/)[1]);
  list.filter(f => f !== './').forEach(f => assert(fs.existsSync(path.join(root, f)), 'missing ' + f));
  ['css/styles.css', 'css/themes.css', 'js/app.js', 'js/league.js', 'js/match.js', 'js/player.js', 'js/coach.js', 'index.html', 'offline.html'].forEach(f => assert(list.includes(f), f));
  ["addEventListener('install'", "addEventListener('activate'", "addEventListener('fetch'", 'caches.delete', 'SKIP_WAITING'].forEach(x => assert(sw.includes(x), x));
  assert(/var BUILD = 'v24-[0-9a-f]{10}';/.test(sw), 'run node tools/build-pwa.js');
});
test('the version stamp is current (run node tools/build-pwa.js after changing any shell file)', () => {
  const before = sw; require('child_process').execFileSync('node', [path.join(root, 'tools/build-pwa.js')]); assert.strictEqual(rd('service-worker.js'), before);
});
test('the app has an Install App page and menu item, and no scroll bounce', () => {
  assert(rd('js/menu.js').includes("href=\"#/install\">Install App")); assert(rd('js/pwa.js').includes('V.install'));
  assert(/overscroll-behavior-y: none/.test(rd('css/styles.css')));
});
console.log('\n' + passed + ' passed' + (process.exitCode ? ', with failures' : ''));
