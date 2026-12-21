// Run with: node tests/v26bo.test.js   (v26bo: the Instagram connection uses Facebook Login for Business.)
// The sign-in, long-lived token, account lookup and publishing against a fake Meta are tested in supabase/tests/api.test.mjs.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const E = require('../js/engine.js');
const root = path.join(__dirname, '..'), rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } }

test('version is 26bo-1 or later', () => assert.ok(/^26b[o-z]-1$|^26c[a-z]-1$|^26d[a-z]-1$/.test(E.APP_VERSION)));

test('instagram.js: Facebook dialog with the login configuration, graph.facebook.com, no Instagram Login endpoints', () => {
  const ig = rd('supabase/functions/smm/instagram.js');
  assert.ok(/www\.facebook\.com\/\$\{version\}\/dialog\/oauth/.test(ig) && /config_id/.test(ig) && /fb_exchange_token/.test(ig) && /debug_token/.test(ig) && /me\/accounts/.test(ig));
  assert.ok(!/graph\.instagram\.com|api\.instagram\.com|ig_exchange_token|ig_refresh_token|instagram_business_(basic|content)/.test(ig));
  assert.ok(/export const IG_SCOPES = \['instagram_basic', 'instagram_content_publish'\]/.test(ig));
});

test('index.ts reads the Meta app secrets (new names first, 26bm names as fallback), the configuration id and the optional account id', () => {
  const ts = rd('supabase/functions/smm/index.ts');
  assert.ok(/env\('SMM_META_APP_ID', 'SMM_IG_APP_ID'\)/.test(ts) && /env\('SMM_META_APP_SECRET', 'SMM_IG_APP_SECRET'\)/.test(ts));
  assert.ok(/env\('SMM_META_CONFIG_ID'\)/.test(ts) && /env\('SMM_IG_USER_ID'\)/.test(ts));
});

test('the guide names every secret and the Facebook Login for Business steps', () => {
  const d = rd('docs/SOCIAL_INSTAGRAM.md');
  ['SMM_META_APP_ID', 'SMM_META_APP_SECRET', 'SMM_META_CONFIG_ID', 'SMM_IG_USER_ID', 'SMM_TOKEN_KEY', 'SMM_CRON_SECRET', 'Facebook Login for Business', 'pages_show_list'].forEach((x) => assert.ok(d.includes(x), x));
  assert.ok(!/graph\.instagram\.com/.test(d.split('## History')[0]), 'the setup no longer describes Instagram Login');
});

test('no Meta secret or token handling in the browser', () => {
  assert.ok(!/SMM_META_APP_SECRET|client_secret|access_token|fb_exchange_token/.test(rd('js/social.js')));
});

console.log(`\n${passed} tests passed`);
