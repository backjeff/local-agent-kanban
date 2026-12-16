#!/usr/bin/env node
// Kanban CLI: every operation on tasks.json (and the archive) without editing JSON by hand.
// Full help: node scripts/kanban.js help
const path = require('path');
const { spawnSync } = require('child_process');
const { readJson, writeAtomic, readArchive, TASKS } = require('../lib/archive');
const { validateDoc } = require('../lib/validate');
const det = require('../lib/details');
const { logActivity, addComment } = require('../lib/activity');
const fs = require('fs');

const BOOL = new Set(['json', 'yes', 'done', 'overdue', 'open', 'start', 'new-project', 'force', 'stdin', 'stamp', 'detail']);
const die = (m) => { console.error('Error: ' + m); process.exit(1); };

// ---------- arguments ----------
function parse(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    let k = a.slice(2), v;
    const eq = k.indexOf('=');
    if (eq >= 0) { v = k.slice(eq + 1); k = k.slice(0, eq); }
    else if (BOOL.has(k)) v = true;
    else { v = argv[++i]; if (v === undefined) die(`--${k} needs a value`); }
    (opt[k] ||= []).push(v);
  }
  return { pos, opt };
}
const last = (o, k) => o[k]?.[o[k].length - 1];
const many = (o, k) => o[k] || [];
const text = (s) => String(s).replace(/\\n/g, '\n'); // a typed "\n" becomes a line break

// ---------- utilities ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = () => new Date().toISOString();

function parseDue(v) {
  v = String(v).trim().toLowerCase();
  const d = new Date(); d.setHours(12, 0, 0, 0);
  // 'hoje', 'amanha' and 'amanhã' are undocumented Portuguese aliases kept for backward compatibility
  if (v === 'today' || v === 'hoje') return ymd(d);
  if (v === 'tomorrow' || v === 'amanha' || v === 'amanhã') { d.setDate(d.getDate() + 1); return ymd(d); }
  const m = v.match(/^\+(\d+)d$/);
  if (m) { d.setDate(d.getDate() + Number(m[1])); return ymd(d); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v)))
    die(`invalid due date "${v}". Use YYYY-MM-DD, today, tomorrow, +Nd (e.g. +7d) or none`);
  return v;
}

const parseTags = (s) => [...new Set(String(s).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))];

const load = () => readJson(TASKS);
function save(d) {
  const errs = validateDoc(d);
  if (errs.length) die('this change would produce an invalid tasks.json:\n- ' + errs.join('\n- '));
  writeAtomic(TASKS, d);
}

const normId = (id) => (String(id).startsWith('t_') ? String(id) : 't_' + id);

function find(d, id) {
  if (!id) die('provide the task id');
  const key = normId(id);
  const t = d.tasks.find((x) => x.id === key);
  if (t) return t;
  if (readArchive().tasks.some((x) => x.id === key)) die(`${key} is archived; use: restore ${key} [status]`);
  die(`task ${key} not found (use "list" to see the ids)`);
}

function newId(d) {
  const used = new Set([...d.tasks.map((t) => t.id), ...readArchive().tasks.map((t) => t.id)]);
  for (;;) {
    const id = 't_' + Math.random().toString(36).slice(2, 8);
    if (/^t_[a-z0-9]{6}$/.test(id) && !used.has(id)) return id;
  }
}

function checkEnums(d, { status, priority }) {
  if (status !== undefined && !d.columns.includes(status)) die(`status "${status}" is invalid. Options: ${d.columns.join(', ')}`);
  if (priority !== undefined && !d.priorities.includes(priority)) die(`priority "${priority}" is invalid. Options: ${d.priorities.join(', ')}`);
}

// Avoids variations of the same project name ("API Clients" vs "api-clients").
function checkProject(d, p, opt) {
  const names = [...new Set(d.tasks.map((t) => t.project).filter(Boolean))];
  if (names.includes(p) || opt['new-project']) return p;
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const similar = names.find((n) => norm(n) === norm(p));
  if (similar) die(`project "${p}" is similar to the existing "${similar}". Use the exact name (or --new-project to create it anyway)`);
  if (names.length) console.error(`Warning: new project "${p}". Existing: ${names.join(', ')}`);
  return p;
}

const ratio = (list) => `${list.filter((c) => c.done).length}/${list.length}`;
// [steps done/total] and {acceptance criteria met/total}
const progress = (t) =>
  (t.checklist?.length ? ` [${ratio(t.checklist)}]` : '') + (t.acceptance?.length ? ` {AC ${ratio(t.acceptance)}}` : '');
let DETAIL_IDS = new Set(); // ids that have a details folder (filled in by list)
const line = (t) =>
  `${t.id}\t${t.status}\t${t.priority}\t${t.due || '-'}\t${t.project || '-'}\t${t.title}${progress(t)}${DETAIL_IDS.has(t.id) ? ' +D' : ''}`;
const pendingAcceptance = (t) => (t.acceptance || []).filter((c) => !c.done).length;

function printTask(t, extra = '') {
  const cl = t.checklist || [];
  const ac = t.acceptance || [];
  console.log(`${t.id}${extra}  ${t.title}`);
  console.log(`  project: ${t.project || '-'} | status: ${t.status} | priority: ${t.priority} | due: ${t.due || '-'}`);
  if (t.tags?.length) console.log(`  tags: ${t.tags.join(', ')}`);
  const loc = det.locate(t.id);
  if (loc) console.log(`  details: ${loc.dir}  [${det.listFiles(t.id).join(', ')}]  (read: detail show ${t.id})`);
  if (t.description) console.log('  description:\n' + t.description.split('\n').map((l) => '    ' + l).join('\n'));
  if (ac.length) console.log(`  acceptance criteria (${ratio(ac)} met):\n` + ac.map((c, i) => `    ${i + 1}. [${c.done ? 'x' : ' '}] ${c.text}`).join('\n'));
  if (cl.length) console.log('  checklist:\n' + cl.map((c, i) => `    ${i + 1}. [${c.done ? 'x' : ' '}] ${c.text}`).join('\n'));
  const cm = t.comments || [];
  if (cm.length) console.log(`  comments (${cm.length}${cm.length > 5 ? ', last 5' : ''}):\n` + cm.slice(-5).map((c) => `    [${c.at.slice(0, 10)}${c.by ? ' ' + c.by : ''}] ${c.text.replace(/\n/g, ' ')}`).join('\n'));
  console.log(`  created: ${t.createdAt} | updated: ${t.updatedAt}${t.archivedAt ? ` | archived: ${t.archivedAt}` : ''}`);
}

// ---------- commands ----------
function add(pos, opt) {
  const d = load();
  const title = String(last(opt, 'title') ?? pos.join(' ')).trim();
  if (!title) die('provide the title: add "Title" or add --title "..."');
  const status = last(opt, 'status') ?? d.columns[0];
  const priority = last(opt, 'priority') ?? 'medium';
  checkEnums(d, { status, priority });
  const project = last(opt, 'project');
  const desc = last(opt, 'desc');
  const tags = many(opt, 'tags').flatMap(parseTags);
  const toItems = (k) => many(opt, k).map((s) => ({ text: String(s).trim(), done: false })).filter((c) => c.text);
  const items = toItems('check');
  const accept = toItems('accept');
  const t = {
    id: newId(d),
    title,
    ...(project ? { project: checkProject(d, String(project), opt) } : {}),
    status,
    priority,
    ...(desc ? { description: text(desc) } : {}),
    ...(tags.length ? { tags } : {}),
    ...(accept.length ? { acceptance: accept } : {}),
    ...(items.length ? { checklist: items } : {}),
    ...(last(opt, 'due') ? { due: parseDue(last(opt, 'due')) } : {}),
    createdAt: now(),
    updatedAt: now(),
  };
  d.tasks.push(t);
  save(d);
  const made = opt.detail ? det.init(t) : null; // --detail creates details/<id>/TASK.md
  if (opt.json) console.log(JSON.stringify(t, null, 2));
  else console.log(`OK created ${t.id} [${t.status}/${t.priority}${t.project ? '/' + t.project : ''}] ${t.title}`);
  if (made) console.log(`Details: ${path.join(made.dir, det.MAIN)}`);
}

function list(pos, opt) {
  const d = load();
  DETAIL_IDS = new Set(Object.keys(det.index().ids));
  const today = ymd(new Date());
  let rows = d.tasks.map((t, i) => ({ t, i }));
  const f = (k) => last(opt, k);
  if (f('project')) rows = rows.filter((x) => x.t.project === f('project'));
  if (f('status')) { const s = f('status').split(','); rows = rows.filter((x) => s.includes(x.t.status)); }
  if (opt.open) rows = rows.filter((x) => x.t.status !== 'done');
  if (f('priority')) { const p = f('priority').split(','); rows = rows.filter((x) => p.includes(x.t.priority)); }
  if (f('tag')) rows = rows.filter((x) => (x.t.tags || []).includes(f('tag').toLowerCase()));
  if (f('search')) {
    const q = f('search').toLowerCase();
    rows = rows.filter((x) => [x.t.title, x.t.description, ...(x.t.tags || [])].join(' ').toLowerCase().includes(q));
  }
  if (opt.overdue) rows = rows.filter((x) => x.t.due && x.t.due < today && x.t.status !== 'done');
  if (f('due-before')) { const b = parseDue(f('due-before')); rows = rows.filter((x) => x.t.due && x.t.due <= b); }
  const col = (t) => d.columns.indexOf(t.status);
  const pr = (t) => d.priorities.indexOf(t.priority);
  rows.sort((a, b) => col(a.t) - col(b.t) || pr(a.t) - pr(b.t) || (a.t.due || '9999').localeCompare(b.t.due || '9999') || a.i - b.i);
  if (f('limit')) rows = rows.slice(0, Number(f('limit')));
  if (opt.json) return console.log(JSON.stringify(rows.map((x) => x.t), null, 2));
  rows.forEach((x) => console.log(line(x.t)));
  console.log(`(${rows.length} tasks)  columns: id | status | priority | due | project | title`);
}

function show(pos, opt) {
  const d = load();
  const key = normId(pos[0] || die('provide the id'));
  let t = d.tasks.find((x) => x.id === key);
  let archived = false;
  if (!t) { t = readArchive().tasks.find((x) => x.id === key); archived = !!t; }
  if (!t) die(`task ${key} not found`);
  if (opt.json) return console.log(JSON.stringify(t, null, 2));
  printTask(t, archived ? ' (ARCHIVED)' : '');
}

function edit(pos, opt) {
  const d = load();
  const t = find(d, pos[0]);
  const ch = [];
  const f = (k) => last(opt, k);

  if (f('title') !== undefined) { const v = String(f('title')).trim(); if (!v) die('empty title'); t.title = v; ch.push('title'); }
  if (f('project') !== undefined) {
    const v = String(f('project')).trim();
    if (!v || v === 'none') delete t.project; else t.project = checkProject(d, v, opt);
    ch.push('project');
  }
  if (f('status') !== undefined) { checkEnums(d, { status: f('status') }); t.status = f('status'); ch.push('status'); }
  if (f('priority') !== undefined) { checkEnums(d, { priority: f('priority') }); t.priority = f('priority'); ch.push('priority'); }
  if (f('due') !== undefined) {
    if (['none', ''].includes(String(f('due')).trim().toLowerCase())) delete t.due; else t.due = parseDue(f('due'));
    ch.push('due date');
  }
  if (f('desc') !== undefined) { const v = text(f('desc')); if (v) t.description = v; else delete t.description; ch.push('description'); }
  if (f('tags') !== undefined) { const v = parseTags(f('tags')); if (v.length) t.tags = v; else delete t.tags; ch.push('tags'); }
  if (f('add-tags') !== undefined) { t.tags = [...new Set([...(t.tags || []), ...many(opt, 'add-tags').flatMap(parseTags)])]; ch.push('+tags'); }
  if (f('rm-tags') !== undefined) {
    const rm = new Set(many(opt, 'rm-tags').flatMap(parseTags));
    t.tags = (t.tags || []).filter((x) => !rm.has(x));
    if (!t.tags.length) delete t.tags;
    ch.push('-tags');
  }
  if (!ch.length) die('nothing to change. Options: --title --project --status --priority --due --desc --tags --add-tags --rm-tags');
  logActivity(t, `edited: ${ch.join(', ')}`);
  t.updatedAt = now();
  save(d);
  console.log(`OK ${t.id} updated: ${ch.join(', ')}`);
}

function move(pos) {
  const [id, status] = pos;
  if (!status) die('usage: move <id> <status>');
  const d = load();
  checkEnums(d, { status });
  const t = find(d, id);
  const from = t.status;
  t.status = status;
  logActivity(t, `moved from ${from} to ${status}`);
  t.updatedAt = now();
  save(d);
  console.log(`OK ${t.id}: ${from} -> ${status}  (${t.title})`);
  if (status === 'done' && pendingAcceptance(t))
    console.error(`Warning: ${pendingAcceptance(t)} acceptance criterion/criteria still pending. Check: show ${t.id}`);
}

// Adds a dated comment to the task (good for recording progress).
function note(pos) {
  const [id, ...rest] = pos;
  const msg = text(rest.join(' ')).trim();
  if (!msg) die('usage: note <id> "text"');
  const d = load();
  const t = find(d, id);
  addComment(t, msg, 'agent'); // shows up under "Comments" in the UI (it used to go into the description)
  t.updatedAt = now();
  save(d);
  console.log(`OK note added to ${t.id}`);
}

// List of {text, done} items: used by "check" (step checklist) and "accept" (acceptance criteria).
function itemList(field, cmd, pos) {
  const [id, action, ...rest] = pos;
  if (!action) die(`usage: ${cmd} <id> add "text" | done <n> | undo <n> | rm <n>`);
  const d = load();
  const t = find(d, id);
  t[field] ||= [];
  const n = () => {
    const i = Number(rest[0]);
    if (!Number.isInteger(i) || i < 1 || i > t[field].length) die(`invalid item (use 1..${t[field].length})`);
    return i - 1;
  };
  if (action === 'add') {
    const s = rest.join(' ').trim();
    if (!s) die('provide the item text');
    t[field].push({ text: s, done: false });
  } else if (action === 'done') t[field][n()].done = true;
  else if (action === 'undo') t[field][n()].done = false;
  else if (action === 'rm') t[field].splice(n(), 1);
  else die(`unknown action "${action}" (add, done, undo, rm)`);
  if (!t[field].length) delete t[field];
  logActivity(t, `${field === 'acceptance' ? 'acceptance criteria' : 'checklist'}: ${action}${rest.length ? ' ' + rest.join(' ').slice(0, 60) : ''}`);
  t.updatedAt = now();
  save(d);
  const list = t[field] || [];
  console.log(`OK ${t.id}${progress(t)}\n` + list.map((c, i) => `  ${i + 1}. [${c.done ? 'x' : ' '}] ${c.text}`).join('\n'));
  if (list.length && list.every((c) => c.done)) {
    if (field === 'acceptance' && t.status !== 'review' && t.status !== 'done')
      console.log(`All acceptance criteria met: move it to review (move ${t.id} review) and tell the user.`);
    if (field === 'checklist' && t.status !== 'done')
      console.log('Tip: checklist complete. Suggest that the user move the task (do not move it yourself).');
  }
}
const check = (pos) => itemList('checklist', 'check', pos);
const accept = (pos) => itemList('acceptance', 'accept', pos);

// ---------- details folder: details/<id>/TASK.md + other files ----------
const DETAIL_USAGE = `usage: detail <subcommand> ...
  list                                    tasks that have a details folder
  init <id> [--force]                     creates details/<id>/TASK.md (--force recreates only TASK.md)
  show <id> [file]                        prints TASK.md (or the given file)
  ls <id>                                 lists the files in the folder
  path <id> [file]                        absolute path (to open/edit with other tools)
  write <id> [file] --text "..." | --stdin | --from-file <source>    creates/overwrites (default: TASK.md)
  append <id> [file] --text "..." | --stdin | --from-file <source> [--stamp]   appends to the end
  log <id> "text"                         appends "- [date time UTC] text" to the end of TASK.md
  rm <id> [file] --yes                    deletes a file (or the whole folder, if no file is given)`;

function contentFrom(opt) {
  if (last(opt, 'text') !== undefined) return text(last(opt, 'text'));
  if (opt.stdin) return fs.readFileSync(0, 'utf8');
  const f = last(opt, 'from-file');
  if (f) return fs.readFileSync(path.resolve(f), 'utf8');
  return die('provide the content: --text "..." | --stdin | --from-file <file>');
}

function detail(pos, opt) {
  const [sub, idArg, ...rest] = pos;
  if (!sub) die(DETAIL_USAGE);
  const d = load();

  if (sub === 'list') {
    const titles = new Map([...d.tasks, ...readArchive().tasks].map((t) => [t.id, t.title]));
    const idx = det.index().ids;
    Object.entries(idx).sort(([a], [b]) => a.localeCompare(b)).forEach(([id, v]) =>
      console.log(`${id}\t${v.archived ? 'archived' : 'active'}\t${v.files.length} file(s)\t${titles.get(id) || '(task no longer exists)'}`));
    return console.log(`(${Object.keys(idx).length} folders)  ${det.DETAILS}`);
  }

  if (!idArg) die(DETAIL_USAGE);
  const key = normId(idArg);
  const task = d.tasks.find((x) => x.id === key);
  const archivedTask = task ? undefined : readArchive().tasks.find((x) => x.id === key);
  const t = task || archivedTask;
  const archived = !!archivedTask;
  const loc = det.locate(key);
  if (!t && !loc) die(`task ${key} not found`);
  const needTask = () => t || die(`${key} no longer exists in tasks.json/archive.json (only show, ls, path and rm work)`);
  const file = rest[0] || det.MAIN;
  const stampLine = (msg) => `- [${now().slice(0, 16).replace('T', ' ')} UTC] ${msg}`;
  const ensureMain = () => { if (!loc || !fs.existsSync(path.join(loc.dir, det.MAIN))) det.init(needTask(), { archived }); };

  switch (sub) {
    case 'init': {
      const r = det.init(needTask(), { archived, force: !!opt.force });
      return console.log(r.created
        ? `OK created ${path.join(r.dir, det.MAIN)}`
        : `Already exists: ${path.join(r.dir, det.MAIN)} (use "detail show ${key}"; --force recreates TASK.md)`);
    }
    case 'show': {
      if (!loc) return console.log(`(${key} has no details folder. Create it with: detail init ${key})`);
      process.stdout.write(det.read(key, file).replace(/\n*$/, '\n'));
      if (file === det.MAIN) {
        const others = det.listFiles(key).filter((f) => f !== det.MAIN);
        if (others.length) console.log(`\n--- other files in ${loc.dir}: ${others.join(', ')}`);
      }
      return;
    }
    case 'ls': {
      if (!loc) return console.log(`(${key} has no details folder)`);
      det.listFiles(key).forEach((f) => console.log(`${String(fs.statSync(det.safeFile(loc.dir, f)).size).padStart(8)}  ${f}`));
      return console.log(`(${loc.dir})`);
    }
    case 'path': {
      if (!loc) die(`${key} has no details folder. Create it with: detail init ${key}`);
      return console.log(rest[0] ? det.safeFile(loc.dir, rest[0]) : loc.dir);
    }
    case 'write': {
      needTask();
      const from = last(opt, 'from-file');
      const full = from && last(opt, 'text') === undefined && !opt.stdin
        ? det.copyIn(t, file, path.resolve(from), archived) // byte-for-byte copy (works for images etc.)
        : det.write(t, file, contentFrom(opt), archived);
      return console.log(`OK written ${full}`);
    }
    case 'append': {
      needTask();
      if (file === det.MAIN) ensureMain();
      let c = contentFrom(opt);
      if (opt.stamp) c = stampLine(c.trim());
      return console.log(`OK appended to ${det.append(t, file, c, archived)}`);
    }
    case 'log': {
      needTask();
      const msg = text(rest.join(' ')).trim();
      if (!msg) die('usage: detail log <id> "text"');
      ensureMain();
      return console.log(`OK logged in ${det.append(t, det.MAIN, stampLine(msg), archived)}`);
    }
    case 'rm': {
      if (!loc) die(`${key} has no details folder`);
      const what = rest[0] ? `the file ${rest[0]}` : `the ENTIRE FOLDER ${loc.dir}`;
      if (!opt.yes) die(`this deletes ${what}. Confirm with --yes`);
      det.remove(key, rest[0]);
      return console.log(`OK removed: ${what}`);
    }
    default: die(`unknown subcommand "${sub}".\n${DETAIL_USAGE}`);
  }
}

function del(pos, opt) {
  const d = load();
  const t = find(d, pos[0]);
  if (!opt.yes) die(`this permanently deletes ${t.id} "${t.title}". Confirm with --yes (prefer "archive ${t.id}")`);
  d.tasks = d.tasks.filter((x) => x !== t);
  save(d);
  console.log(`OK deleted ${t.id} (${t.title})`);
  const loc = det.locate(t.id);
  if (loc) console.log(`Warning: the details folder was kept: ${loc.dir} (delete it with: detail rm ${t.id} --yes)`);
}

// Next task: highest priority, ties broken by the nearest due date.
function next(pos, opt) {
  const d = load();
  const from = last(opt, 'from') ?? 'todo';
  const project = last(opt, 'project');
  const pr = (t) => d.priorities.indexOf(t.priority);
  const c = d.tasks.map((t, i) => ({ t, i })).filter((x) => x.t.status === from && (!project || x.t.project === project))
    .sort((a, b) => pr(a.t) - pr(b.t) || (a.t.due || '9999').localeCompare(b.t.due || '9999') || a.i - b.i);
  if (!c.length) return console.log(`No tasks in "${from}"${project ? ` for project ${project}` : ''}.`);
  const t = c[0].t;
  if (opt.start) {
    checkEnums(d, { status: 'doing' });
    t.status = 'doing';
    t.updatedAt = now();
    save(d);
  }
  printTask(t, opt.start ? ' (moved to doing)' : '');
}

function projects() {
  const d = load();
  const m = new Map();
  for (const t of d.tasks) {
    const k = t.project || '(no project)';
    const e = m.get(k) || { open: 0, total: 0 };
    e.total++; if (t.status !== 'done') e.open++;
    m.set(k, e);
  }
  [...m].sort(([a], [b]) => a.localeCompare(b)).forEach(([k, e]) => console.log(`${k}\t${e.open} open\t${e.total} total`));
}

function init() {
  const { DATA_DIR, TASKS } = require('../lib/paths');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(TASKS)) return console.log(`already exists: ${DATA_DIR}`);
  writeAtomic(TASKS, { columns: ['backlog', 'todo', 'doing', 'review', 'done'], priorities: ['urgent', 'high', 'medium', 'low'], tasks: [] });
  console.log(`created: ${DATA_DIR}`);
}

function run(script, args) {
  const r = spawnSync(process.execPath, [path.join(__dirname, script), ...args], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

const HELP = `kanban.js: manages tasks.json without editing JSON by hand

CREATE
  add "Title" [--project P] [--priority urgent|high|medium|low] [--status S] [--due D]
      [--desc "text"] [--tags a,b] [--check "step" ...] [--accept "criterion" ...] [--detail] [--json]
      defaults: status=backlog, priority=medium. D = YYYY-MM-DD | today | tomorrow | +Nd

QUERY
  list [--project P] [--status a,b] [--priority a,b] [--tag T] [--search Q]
       [--open] [--overdue] [--due-before D] [--limit N] [--json]
  show <id> [--json]              (also finds archived tasks)
  next [--project P] [--from todo] [--start]   next by priority/due date; --start moves it to doing
  projects                        projects with counts

CHANGE
  move <id> <status>
  edit <id> [--title T] [--project P|none] [--status S] [--priority P] [--due D|none]
            [--desc "text"] [--tags a,b] [--add-tags a,b] [--rm-tags a,b]
  note <id> "text"                appends a dated comment to the task
  check <id> add "text" | done <n> | undo <n> | rm <n>     step checklist (n = position, from 1)
  accept <id> add "text" | done <n> | undo <n> | rm <n>    acceptance criteria: mark "done" only
                                                            after VERIFYING each one
  delete <id> --yes               deletes permanently (prefer archive)

DETAILS (details/<id>/ folder with TASK.md + other files; "+D" in list = has details)
  detail list | init <id> | show <id> [file] | ls <id> | path <id> [file]
  detail write <id> [file] --text "..." | --stdin | --from-file F
  detail append <id> [file] --text "..." | --stdin | --from-file F [--stamp]
  detail log <id> "text"          appends a dated line to the end of TASK.md
  detail rm <id> [file] --yes     (no file = deletes the whole folder)
  add ... --detail                creates the details folder at creation time
  (archiving the task moves the folder along to details/_archived/<id>/)

ARCHIVE (archive.json, kept out of context by default)
  archive <id...> | archive --done
  archived [project]              lists the archive, one line per task
  restore <id> [status]           returns it to the board (default: backlog)

OTHER
  validate                        validates tasks.json and archive.json
  where                           shows the active data folder (KANBAN_DATA > .kanban/ > ~/.kanban)
  init                            creates the data folder with an empty tasks.json
  help

Ids may omit the "t_" prefix. Use \\n in text for a line break.`;

// ---------- main ----------
const [cmd, ...rest] = process.argv.slice(2);
const { pos, opt } = parse(rest);
try {
  switch (cmd) {
    case 'add': add(pos, opt); break;
    case 'list': case 'ls': list(pos, opt); break;
    case 'show': show(pos, opt); break;
    case 'edit': edit(pos, opt); break;
    case 'move': case 'mv': move(pos); break;
    case 'note': note(pos); break;
    case 'check': check(pos); break;
    case 'accept': accept(pos); break;
    case 'detail': case 'details': detail(pos, opt); break;
    case 'delete': case 'rm': del(pos, opt); break;
    case 'next': next(pos, opt); break;
    case 'projects': projects(); break;
    case 'where': console.log(require('../lib/paths').DATA_DIR); break;
    case 'init': init(); break;
    case 'archive': run('archive.js', opt.done ? ['--done'] : pos.map(normId)); break;
    case 'archived': run('archive.js', ['--list', ...pos]); break;
    case 'restore': run('archive.js', ['--restore', normId(pos[0] || ''), ...(pos[1] ? [pos[1]] : [])]); break;
    case 'validate': run('validate.js', []); break;
    case undefined: case 'help': case '--help': case '-h': console.log(HELP); break;
    default: die(`unknown command "${cmd}". Run: help`);
  }
} catch (e) {
  die(e.message);
}
