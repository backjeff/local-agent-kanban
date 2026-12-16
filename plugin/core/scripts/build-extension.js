// Assembles extension/ for packaging: copies lib/, public/ and the Claude Code plugin into it.
// Usage: npm run build:extension   (then: cd extension && npx @vscode/vsce package)
const fs = require('fs');
const path = require('path');
require('./build-plugin'); // refreshes plugin/core
const root = path.join(__dirname, '..');
const ext = path.join(root, 'extension');
const copy = (src, dst) => {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
};
copy(path.join(root, 'lib'), path.join(ext, 'core', 'lib'));
copy(path.join(root, 'public'), path.join(ext, 'media', 'public'));
copy(path.join(root, 'plugin'), path.join(ext, 'claude', 'plugin'));
copy(path.join(root, '.claude-plugin'), path.join(ext, 'claude', '.claude-plugin'));
console.log('extension/ updated (core, media/public, claude)');
