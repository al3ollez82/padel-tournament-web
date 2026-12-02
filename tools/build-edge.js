// Bundles js/engine.js for the Supabase Edge Function (Deno cannot load a classic script).
// Run with: node tools/build-edge.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const engine = fs.readFileSync(path.join(root, 'js/engine.js'), 'utf8');
const out = '// GENERATED from js/engine.js by tools/build-edge.js. Do not edit here.\n' + engine +
  '\nexport default globalThis.PadelEngine;\n';
const dir = path.join(root, 'supabase/functions/api');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'engine.generated.js'), out);
console.log('supabase/functions/api/engine.generated.js written (' + out.length + ' bytes)');
