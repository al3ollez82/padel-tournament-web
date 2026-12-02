// Bundles js/engine.js into apps-script/Code.gs (Apps Script cannot import files).
// Run with: node tools/build-appsscript.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const engine = fs.readFileSync(path.join(root, 'js/engine.js'), 'utf8');
const tpl = fs.readFileSync(path.join(root, 'apps-script/Code.template.gs'), 'utf8');
if (!tpl.includes('/*__ENGINE__*/')) throw new Error('marker missing in Code.template.gs');
const banner = '// ===== tournament engine (generated from js/engine.js; do not edit here) =====\n';
const out = tpl.replace('/*__ENGINE__*/', () => banner + engine + '\n// ===== end of engine =====\n');
fs.writeFileSync(path.join(root, 'apps-script/Code.gs'), out);
console.log('apps-script/Code.gs written (' + out.length + ' bytes)');
