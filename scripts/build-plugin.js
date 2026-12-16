// Copies lib/ and scripts/ into plugin/core/ (the plugin is installed in isolation, with no access to the rest of the repo).
// Usage: npm run build:plugin
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'plugin', 'core');
fs.rmSync(out, { recursive: true, force: true });
for (const [src, dst, skip] of [['lib', 'lib', []], ['scripts', 'scripts', ['build-plugin.js']]]) {
  fs.mkdirSync(path.join(out, dst), { recursive: true });
  for (const f of fs.readdirSync(path.join(root, src))) {
    if (skip.includes(f)) continue;
    fs.copyFileSync(path.join(root, src, f), path.join(out, dst, f));
  }
}
console.log('plugin/core updated');
