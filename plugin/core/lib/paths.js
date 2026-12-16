// Resolves where the data lives (tasks.json, archive.json, details/).
// Order: KANBAN_DATA > .kanban/ walking up from the cwd > the app's own folder (legacy,
// if it already has tasks.json) > ~/.kanban (global default).
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_ROOT = path.join(__dirname, '..');

function findWorkspaceDir(start) {
  let dir = path.resolve(start);
  for (;;) {
    const cand = path.join(dir, '.kanban');
    if (fs.existsSync(path.join(cand, 'tasks.json'))) return cand;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

function resolveDataDir(cwd = process.cwd()) {
  if (process.env.KANBAN_DATA) return path.resolve(process.env.KANBAN_DATA);
  const ws = findWorkspaceDir(cwd);
  if (ws) return ws;
  if (fs.existsSync(path.join(APP_ROOT, 'tasks.json'))) return APP_ROOT;
  return path.join(os.homedir(), '.kanban');
}

const DATA_DIR = resolveDataDir();

module.exports = {
  APP_ROOT,
  DATA_DIR,
  resolveDataDir,
  TASKS: path.join(DATA_DIR, 'tasks.json'),
  ARCHIVE: path.join(DATA_DIR, 'archive.json'),
  DETAILS: path.join(DATA_DIR, 'details'),
};
