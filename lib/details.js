// Task details folder: details/<id>/TASK.md (+ other files).
// Archived tasks have their folder in details/_archived/<id>/ (moved along with archive/restore).
const fs = require('fs');
const path = require('path');

const { DETAILS } = require('./paths');
const ARCHIVED = path.join(DETAILS, '_archived');
const MAIN = 'TASK.md';
const ID_RE = /^t_[A-Za-z0-9]+$/;

function checkId(id) {
  if (!ID_RE.test(String(id))) throw new Error(`invalid id: ${id}`);
  return String(id);
}

const ensure = () => fs.mkdirSync(DETAILS, { recursive: true });

// Where the task folder is (active or archived). null if it does not exist.
function locate(id) {
  checkId(id);
  const a = path.join(DETAILS, id), b = path.join(ARCHIVED, id);
  if (fs.existsSync(a)) return { dir: a, archived: false };
  if (fs.existsSync(b)) return { dir: b, archived: true };
  return null;
}

// Path of a file inside the folder, rejecting anything that escapes it.
function safeFile(dir, rel) {
  if (!rel || typeof rel !== 'string') throw new Error('missing file name');
  if (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) throw new Error('use a path relative to the task folder');
  const full = path.resolve(dir, rel);
  if (full === dir || !full.startsWith(dir + path.sep)) throw new Error(`path outside the task folder: ${rel}`);
  return full;
}

function walk(dir, base = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), rel));
    else out.push(rel);
  }
  return out;
}

// Files in the folder (relative paths, "/" as separator); TASK.md first.
function listFiles(id) {
  const loc = locate(id);
  if (!loc) return [];
  return walk(loc.dir).sort((a, b) => (a === MAIN ? -1 : b === MAIN ? 1 : a.localeCompare(b)));
}

function template(task) {
  return `# ${task.title}

> ID: ${task.id}. Status, priority, due date and acceptance criteria live in tasks.json (source of truth): do not repeat them here.
> Keep this file short: agents read it in full. Bulky material goes in other files in this folder and is listed under "Files".

## Context
${task.description ? task.description.trim() : '(Why this task exists: background, links, decisions already made, constraints.)'}

## Objective
(What must be delivered, in a few lines. The verifiable criteria live in "acceptance" in tasks.json.)

## Plan
(Approach and steps, files/modules involved, risks.)

## Files
(Index of the other files in this folder, one per line: \`name.md\`: what it is for.)

## Decisions
(Decisions made and why. One line per decision.)

## Result
(Fill in when done: what was done, how each acceptance criterion was verified, open items.)

## Progress log
`;
}

// Creates details/<id>/TASK.md. Returns { dir, created }.
function init(task, { archived = false, force = false } = {}) {
  checkId(task.id);
  const loc = locate(task.id);
  const dir = loc ? loc.dir : path.join(archived ? ARCHIVED : DETAILS, task.id);
  const file = path.join(dir, MAIN);
  if (fs.existsSync(file) && !force) return { dir, created: false };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, template(task));
  return { dir, created: true };
}

function read(id, file = MAIN) {
  const loc = locate(id);
  if (!loc) throw new Error(`${id} has no details folder`);
  const full = safeFile(loc.dir, file);
  if (!fs.existsSync(full)) throw new Error(`file does not exist: ${file}`);
  return fs.readFileSync(full, 'utf8');
}

function targetDir(task, archived) {
  const loc = locate(task.id);
  return loc ? loc.dir : path.join(archived ? ARCHIVED : DETAILS, task.id);
}

function write(task, file, content, archived = false) {
  const full = safeFile(targetDir(task, archived), file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

function copyIn(task, file, src, archived = false) {
  const full = safeFile(targetDir(task, archived), file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.copyFileSync(src, full);
  return full;
}

function append(task, file, content, archived = false) {
  const full = safeFile(targetDir(task, archived), file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const cur = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
  const sep = cur && !cur.endsWith('\n') ? '\n' : '';
  fs.writeFileSync(full, cur + sep + content.replace(/\n*$/, '\n'));
  return full;
}

// Removes a file, or the whole folder if file is undefined.
function remove(id, file) {
  const loc = locate(id);
  if (!loc) throw new Error(`${id} has no details folder`);
  if (file === undefined) { fs.rmSync(loc.dir, { recursive: true, force: true }); return loc.dir; }
  const full = safeFile(loc.dir, file);
  if (!fs.existsSync(full)) throw new Error(`file does not exist: ${file}`);
  fs.rmSync(full, { force: true });
  return full;
}

// They follow archive/restore.
function moveToArchive(id) {
  const a = path.join(DETAILS, id), b = path.join(ARCHIVED, id);
  if (!fs.existsSync(a) || fs.existsSync(b)) return false;
  fs.mkdirSync(ARCHIVED, { recursive: true });
  fs.renameSync(a, b);
  return true;
}
function restoreFromArchive(id) {
  const a = path.join(DETAILS, id), b = path.join(ARCHIVED, id);
  if (!fs.existsSync(b) || fs.existsSync(a)) return false;
  fs.renameSync(b, a);
  return true;
}

// Map id -> { path, files, archived } of all existing folders.
function index() {
  const ids = {};
  const scan = (root, archived) => {
    if (!fs.existsSync(root)) return;
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (!e.isDirectory() || !ID_RE.test(e.name)) continue;
      const dir = path.join(root, e.name);
      ids[e.name] = {
        path: dir,
        archived,
        files: walk(dir).sort((x, y) => (x === MAIN ? -1 : y === MAIN ? 1 : x.localeCompare(y))),
      };
    }
  };
  scan(DETAILS, false);
  scan(ARCHIVED, true);
  return { root: DETAILS, ids };
}

module.exports = {
  DETAILS, ARCHIVED, MAIN, ID_RE, ensure, locate, safeFile, listFiles, init, read, write, copyIn, append, remove,
  moveToArchive, restoreFromArchive, index,
};
