#!/usr/bin/env node
// CLI do kanban: todas as operações sobre tasks.json (e o arquivo morto) sem editar JSON à mão.
// Ajuda completa: node scripts/kanban.js help
const path = require('path');
const { spawnSync } = require('child_process');
const { readJson, writeAtomic, readArchive, TASKS } = require('../lib/archive');
const { validateDoc } = require('../lib/validate');
const det = require('../lib/details');
const { logActivity, addComment } = require('../lib/activity');
const fs = require('fs');

const BOOL = new Set(['json', 'yes', 'done', 'overdue', 'open', 'start', 'new-project', 'force', 'stdin', 'stamp', 'detail']);
const die = (m) => { console.error('Erro: ' + m); process.exit(1); };

// ---------- argumentos ----------
function parse(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    let k = a.slice(2), v;
    const eq = k.indexOf('=');
    if (eq >= 0) { v = k.slice(eq + 1); k = k.slice(0, eq); }
    else if (BOOL.has(k)) v = true;
    else { v = argv[++i]; if (v === undefined) die(`--${k} precisa de um valor`); }
    (opt[k] ||= []).push(v);
  }
  return { pos, opt };
}
const last = (o, k) => o[k]?.[o[k].length - 1];
const many = (o, k) => o[k] || [];
const text = (s) => String(s).replace(/\\n/g, '\n'); // "\n" digitado vira quebra de linha

// ---------- utilitários ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = () => new Date().toISOString();

function parseDue(v) {
  v = String(v).trim().toLowerCase();
  const d = new Date(); d.setHours(12, 0, 0, 0);
  if (v === 'today' || v === 'hoje') return ymd(d);
  if (v === 'tomorrow' || v === 'amanha' || v === 'amanhã') { d.setDate(d.getDate() + 1); return ymd(d); }
  const m = v.match(/^\+(\d+)d$/);
  if (m) { d.setDate(d.getDate() + Number(m[1])); return ymd(d); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v)))
    die(`prazo inválido "${v}". Use YYYY-MM-DD, today, tomorrow, +Nd (ex.: +7d) ou none`);
  return v;
}

const parseTags = (s) => [...new Set(String(s).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))];

const load = () => readJson(TASKS);
function save(d) {
  const errs = validateDoc(d);
  if (errs.length) die('a alteração geraria um tasks.json inválido:\n- ' + errs.join('\n- '));
  writeAtomic(TASKS, d);
}

const normId = (id) => (String(id).startsWith('t_') ? String(id) : 't_' + id);

function find(d, id) {
  if (!id) die('informe o id da tarefa');
  const key = normId(id);
  const t = d.tasks.find((x) => x.id === key);
  if (t) return t;
  if (readArchive().tasks.some((x) => x.id === key)) die(`${key} está arquivada; use: restore ${key} [status]`);
  die(`tarefa ${key} não encontrada (use "list" para ver os ids)`);
}

function newId(d) {
  const used = new Set([...d.tasks.map((t) => t.id), ...readArchive().tasks.map((t) => t.id)]);
  for (;;) {
    const id = 't_' + Math.random().toString(36).slice(2, 8);
    if (/^t_[a-z0-9]{6}$/.test(id) && !used.has(id)) return id;
  }
}

function checkEnums(d, { status, priority }) {
  if (status !== undefined && !d.columns.includes(status)) die(`status "${status}" inválido. Opções: ${d.columns.join(', ')}`);
  if (priority !== undefined && !d.priorities.includes(priority)) die(`prioridade "${priority}" inválida. Opções: ${d.priorities.join(', ')}`);
}

// Evita variações do mesmo projeto ("API Clientes" vs "api-clientes").
function checkProject(d, p, opt) {
  const names = [...new Set(d.tasks.map((t) => t.project).filter(Boolean))];
  if (names.includes(p) || opt['new-project']) return p;
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const similar = names.find((n) => norm(n) === norm(p));
  if (similar) die(`projeto "${p}" é parecido com o existente "${similar}". Use o nome exato (ou --new-project para criar mesmo assim)`);
  if (names.length) console.error(`Aviso: projeto novo "${p}". Existentes: ${names.join(', ')}`);
  return p;
}

const ratio = (list) => `${list.filter((c) => c.done).length}/${list.length}`;
// [passos feitos/total] e {critérios de aceite atendidos/total}
const progress = (t) =>
  (t.checklist?.length ? ` [${ratio(t.checklist)}]` : '') + (t.acceptance?.length ? ` {AC ${ratio(t.acceptance)}}` : '');
let DETAIL_IDS = new Set(); // ids com pasta de detalhes (preenchido em list)
const line = (t) =>
  `${t.id}\t${t.status}\t${t.priority}\t${t.due || '-'}\t${t.project || '-'}\t${t.title}${progress(t)}${DETAIL_IDS.has(t.id) ? ' +D' : ''}`;
const pendingAcceptance = (t) => (t.acceptance || []).filter((c) => !c.done).length;

function printTask(t, extra = '') {
  const cl = t.checklist || [];
  const ac = t.acceptance || [];
  console.log(`${t.id}${extra}  ${t.title}`);
  console.log(`  projeto: ${t.project || '-'} | status: ${t.status} | prioridade: ${t.priority} | prazo: ${t.due || '-'}`);
  if (t.tags?.length) console.log(`  tags: ${t.tags.join(', ')}`);
  const loc = det.locate(t.id);
  if (loc) console.log(`  detalhes: ${loc.dir}  [${det.listFiles(t.id).join(', ')}]  (leia: detail show ${t.id})`);
  if (t.description) console.log('  descrição:\n' + t.description.split('\n').map((l) => '    ' + l).join('\n'));
  if (ac.length) console.log(`  critérios de aceite (${ratio(ac)} atendidos):\n` + ac.map((c, i) => `    ${i + 1}. [${c.done ? 'x' : ' '}] ${c.text}`).join('\n'));
  if (cl.length) console.log('  checklist:\n' + cl.map((c, i) => `    ${i + 1}. [${c.done ? 'x' : ' '}] ${c.text}`).join('\n'));
  const cm = t.comments || [];
  if (cm.length) console.log(`  comentários (${cm.length}${cm.length > 5 ? ', últimos 5' : ''}):\n` + cm.slice(-5).map((c) => `    [${c.at.slice(0, 10)}${c.by ? ' ' + c.by : ''}] ${c.text.replace(/\n/g, ' ')}`).join('\n'));
  console.log(`  criada: ${t.createdAt} | atualizada: ${t.updatedAt}${t.archivedAt ? ` | arquivada: ${t.archivedAt}` : ''}`);
}

// ---------- comandos ----------
function add(pos, opt) {
  const d = load();
  const title = String(last(opt, 'title') ?? pos.join(' ')).trim();
  if (!title) die('informe o título: add "Título" ou add --title "..."');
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
  const made = opt.detail ? det.init(t) : null; // --detail cria details/<id>/TASK.md
  if (opt.json) console.log(JSON.stringify(t, null, 2));
  else console.log(`OK criada ${t.id} [${t.status}/${t.priority}${t.project ? '/' + t.project : ''}] ${t.title}`);
  if (made) console.log(`Detalhes: ${path.join(made.dir, det.MAIN)}`);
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
  console.log(`(${rows.length} tarefas)  colunas: id | status | prioridade | prazo | projeto | título`);
}

function show(pos, opt) {
  const d = load();
  const key = normId(pos[0] || die('informe o id'));
  let t = d.tasks.find((x) => x.id === key);
  let archived = false;
  if (!t) { t = readArchive().tasks.find((x) => x.id === key); archived = !!t; }
  if (!t) die(`tarefa ${key} não encontrada`);
  if (opt.json) return console.log(JSON.stringify(t, null, 2));
  printTask(t, archived ? ' (ARQUIVADA)' : '');
}

function edit(pos, opt) {
  const d = load();
  const t = find(d, pos[0]);
  const ch = [];
  const f = (k) => last(opt, k);

  if (f('title') !== undefined) { const v = String(f('title')).trim(); if (!v) die('título vazio'); t.title = v; ch.push('título'); }
  if (f('project') !== undefined) {
    const v = String(f('project')).trim();
    if (!v || v === 'none') delete t.project; else t.project = checkProject(d, v, opt);
    ch.push('projeto');
  }
  if (f('status') !== undefined) { checkEnums(d, { status: f('status') }); t.status = f('status'); ch.push('status'); }
  if (f('priority') !== undefined) { checkEnums(d, { priority: f('priority') }); t.priority = f('priority'); ch.push('prioridade'); }
  if (f('due') !== undefined) {
    if (['none', ''].includes(String(f('due')).trim().toLowerCase())) delete t.due; else t.due = parseDue(f('due'));
    ch.push('prazo');
  }
  if (f('desc') !== undefined) { const v = text(f('desc')); if (v) t.description = v; else delete t.description; ch.push('descrição'); }
  if (f('tags') !== undefined) { const v = parseTags(f('tags')); if (v.length) t.tags = v; else delete t.tags; ch.push('tags'); }
  if (f('add-tags') !== undefined) { t.tags = [...new Set([...(t.tags || []), ...many(opt, 'add-tags').flatMap(parseTags)])]; ch.push('+tags'); }
  if (f('rm-tags') !== undefined) {
    const rm = new Set(many(opt, 'rm-tags').flatMap(parseTags));
    t.tags = (t.tags || []).filter((x) => !rm.has(x));
    if (!t.tags.length) delete t.tags;
    ch.push('-tags');
  }
  if (!ch.length) die('nada para alterar. Opções: --title --project --status --priority --due --desc --tags --add-tags --rm-tags');
  logActivity(t, `editou: ${ch.join(', ')}`);
  t.updatedAt = now();
  save(d);
  console.log(`OK ${t.id} atualizada: ${ch.join(', ')}`);
}

function move(pos) {
  const [id, status] = pos;
  if (!status) die('uso: move <id> <status>');
  const d = load();
  checkEnums(d, { status });
  const t = find(d, id);
  const from = t.status;
  t.status = status;
  logActivity(t, `moveu de ${from} para ${status}`);
  t.updatedAt = now();
  save(d);
  console.log(`OK ${t.id}: ${from} -> ${status}  (${t.title})`);
  if (status === 'done' && pendingAcceptance(t))
    console.error(`Aviso: ${pendingAcceptance(t)} critério(s) de aceite ainda pendente(s). Confira: show ${t.id}`);
}

// Acrescenta uma nota datada à descrição (bom para registrar progresso).
function note(pos) {
  const [id, ...rest] = pos;
  const msg = text(rest.join(' ')).trim();
  if (!msg) die('uso: note <id> "texto"');
  const d = load();
  const t = find(d, id);
  addComment(t, msg, 'agent'); // aparece em "Comentários" na UI (antes ia para a descrição)
  t.updatedAt = now();
  save(d);
  console.log(`OK nota adicionada em ${t.id}`);
}

// Lista de itens {text, done}: usada por "check" (checklist de passos) e "accept" (critérios de aceite).
function itemList(field, cmd, pos) {
  const [id, action, ...rest] = pos;
  if (!action) die(`uso: ${cmd} <id> add "texto" | done <n> | undo <n> | rm <n>`);
  const d = load();
  const t = find(d, id);
  t[field] ||= [];
  const n = () => {
    const i = Number(rest[0]);
    if (!Number.isInteger(i) || i < 1 || i > t[field].length) die(`item inválido (use 1..${t[field].length})`);
    return i - 1;
  };
  if (action === 'add') {
    const s = rest.join(' ').trim();
    if (!s) die('informe o texto do item');
    t[field].push({ text: s, done: false });
  } else if (action === 'done') t[field][n()].done = true;
  else if (action === 'undo') t[field][n()].done = false;
  else if (action === 'rm') t[field].splice(n(), 1);
  else die(`ação "${action}" desconhecida (add, done, undo, rm)`);
  if (!t[field].length) delete t[field];
  logActivity(t, `${field === 'acceptance' ? 'critérios' : 'checklist'}: ${action}${rest.length ? ' ' + rest.join(' ').slice(0, 60) : ''}`);
  t.updatedAt = now();
  save(d);
  const list = t[field] || [];
  console.log(`OK ${t.id}${progress(t)}\n` + list.map((c, i) => `  ${i + 1}. [${c.done ? 'x' : ' '}] ${c.text}`).join('\n'));
  if (list.length && list.every((c) => c.done)) {
    if (field === 'acceptance' && t.status !== 'review' && t.status !== 'done')
      console.log(`Todos os critérios de aceite atendidos: mova para revisão (move ${t.id} review) e avise o usuário.`);
    if (field === 'checklist' && t.status !== 'done')
      console.log('Dica: checklist concluído. Sugira ao usuário mover a tarefa (não mova sozinho).');
  }
}
const check = (pos) => itemList('checklist', 'check', pos);
const accept = (pos) => itemList('acceptance', 'accept', pos);

// ---------- pasta de detalhes: details/<id>/TASK.md + outros arquivos ----------
const DETAIL_USAGE = `uso: detail <subcomando> ...
  list                                    tarefas que têm pasta de detalhes
  init <id> [--force]                     cria details/<id>/TASK.md (--force recria só o TASK.md)
  show <id> [arquivo]                     imprime TASK.md (ou o arquivo indicado)
  ls <id>                                 lista os arquivos da pasta
  path <id> [arquivo]                     caminho absoluto (para abrir/editar com outras ferramentas)
  write <id> [arquivo] --text "..." | --stdin | --from-file <origem>    cria/sobrescreve (padrão: TASK.md)
  append <id> [arquivo] --text "..." | --stdin | --from-file <origem> [--stamp]   acrescenta ao fim
  log <id> "texto"                        acrescenta "- [data hora UTC] texto" ao fim do TASK.md
  rm <id> [arquivo] --yes                 apaga um arquivo (ou a pasta toda, sem arquivo)`;

function contentFrom(opt) {
  if (last(opt, 'text') !== undefined) return text(last(opt, 'text'));
  if (opt.stdin) return fs.readFileSync(0, 'utf8');
  const f = last(opt, 'from-file');
  if (f) return fs.readFileSync(path.resolve(f), 'utf8');
  return die('informe o conteúdo: --text "..." | --stdin | --from-file <arquivo>');
}

function detail(pos, opt) {
  const [sub, idArg, ...rest] = pos;
  if (!sub) die(DETAIL_USAGE);
  const d = load();

  if (sub === 'list') {
    const titles = new Map([...d.tasks, ...readArchive().tasks].map((t) => [t.id, t.title]));
    const idx = det.index().ids;
    Object.entries(idx).sort(([a], [b]) => a.localeCompare(b)).forEach(([id, v]) =>
      console.log(`${id}\t${v.archived ? 'arquivada' : 'ativa'}\t${v.files.length} arquivo(s)\t${titles.get(id) || '(tarefa não existe mais)'}`));
    return console.log(`(${Object.keys(idx).length} pastas)  ${det.DETAILS}`);
  }

  if (!idArg) die(DETAIL_USAGE);
  const key = normId(idArg);
  const task = d.tasks.find((x) => x.id === key);
  const archivedTask = task ? undefined : readArchive().tasks.find((x) => x.id === key);
  const t = task || archivedTask;
  const archived = !!archivedTask;
  const loc = det.locate(key);
  if (!t && !loc) die(`tarefa ${key} não encontrada`);
  const needTask = () => t || die(`${key} não existe mais em tasks.json/archive.json (só show, ls, path e rm funcionam)`);
  const file = rest[0] || det.MAIN;
  const stampLine = (msg) => `- [${now().slice(0, 16).replace('T', ' ')} UTC] ${msg}`;
  const ensureMain = () => { if (!loc || !fs.existsSync(path.join(loc.dir, det.MAIN))) det.init(needTask(), { archived }); };

  switch (sub) {
    case 'init': {
      const r = det.init(needTask(), { archived, force: !!opt.force });
      return console.log(r.created
        ? `OK criado ${path.join(r.dir, det.MAIN)}`
        : `Já existe: ${path.join(r.dir, det.MAIN)} (use "detail show ${key}"; --force recria o TASK.md)`);
    }
    case 'show': {
      if (!loc) return console.log(`(${key} não tem pasta de detalhes. Crie com: detail init ${key})`);
      process.stdout.write(det.read(key, file).replace(/\n*$/, '\n'));
      if (file === det.MAIN) {
        const others = det.listFiles(key).filter((f) => f !== det.MAIN);
        if (others.length) console.log(`\n--- outros arquivos em ${loc.dir}: ${others.join(', ')}`);
      }
      return;
    }
    case 'ls': {
      if (!loc) return console.log(`(${key} não tem pasta de detalhes)`);
      det.listFiles(key).forEach((f) => console.log(`${String(fs.statSync(det.safeFile(loc.dir, f)).size).padStart(8)}  ${f}`));
      return console.log(`(${loc.dir})`);
    }
    case 'path': {
      if (!loc) die(`${key} não tem pasta de detalhes. Crie com: detail init ${key}`);
      return console.log(rest[0] ? det.safeFile(loc.dir, rest[0]) : loc.dir);
    }
    case 'write': {
      needTask();
      const from = last(opt, 'from-file');
      const full = from && last(opt, 'text') === undefined && !opt.stdin
        ? det.copyIn(t, file, path.resolve(from), archived) // cópia byte a byte (serve para imagens etc.)
        : det.write(t, file, contentFrom(opt), archived);
      return console.log(`OK gravado ${full}`);
    }
    case 'append': {
      needTask();
      if (file === det.MAIN) ensureMain();
      let c = contentFrom(opt);
      if (opt.stamp) c = stampLine(c.trim());
      return console.log(`OK acrescentado em ${det.append(t, file, c, archived)}`);
    }
    case 'log': {
      needTask();
      const msg = text(rest.join(' ')).trim();
      if (!msg) die('uso: detail log <id> "texto"');
      ensureMain();
      return console.log(`OK registrado em ${det.append(t, det.MAIN, stampLine(msg), archived)}`);
    }
    case 'rm': {
      if (!loc) die(`${key} não tem pasta de detalhes`);
      const what = rest[0] ? `o arquivo ${rest[0]}` : `a PASTA INTEIRA ${loc.dir}`;
      if (!opt.yes) die(`isto apaga ${what}. Confirme com --yes`);
      det.remove(key, rest[0]);
      return console.log(`OK removido: ${what}`);
    }
    default: die(`subcomando "${sub}" desconhecido.\n${DETAIL_USAGE}`);
  }
}

function del(pos, opt) {
  const d = load();
  const t = find(d, pos[0]);
  if (!opt.yes) die(`isto apaga ${t.id} "${t.title}" de vez. Confirme com --yes (prefira "archive ${t.id}")`);
  d.tasks = d.tasks.filter((x) => x !== t);
  save(d);
  console.log(`OK excluída ${t.id} (${t.title})`);
  const loc = det.locate(t.id);
  if (loc) console.log(`Aviso: a pasta de detalhes foi mantida: ${loc.dir} (apague com: detail rm ${t.id} --yes)`);
}

// Próxima tarefa: maior prioridade, desempate por prazo mais próximo.
function next(pos, opt) {
  const d = load();
  const from = last(opt, 'from') ?? 'todo';
  const project = last(opt, 'project');
  const pr = (t) => d.priorities.indexOf(t.priority);
  const c = d.tasks.map((t, i) => ({ t, i })).filter((x) => x.t.status === from && (!project || x.t.project === project))
    .sort((a, b) => pr(a.t) - pr(b.t) || (a.t.due || '9999').localeCompare(b.t.due || '9999') || a.i - b.i);
  if (!c.length) return console.log(`Nenhuma tarefa em "${from}"${project ? ` do projeto ${project}` : ''}.`);
  const t = c[0].t;
  if (opt.start) {
    checkEnums(d, { status: 'doing' });
    t.status = 'doing';
    t.updatedAt = now();
    save(d);
  }
  printTask(t, opt.start ? ' (movida para doing)' : '');
}

function projects() {
  const d = load();
  const m = new Map();
  for (const t of d.tasks) {
    const k = t.project || '(sem projeto)';
    const e = m.get(k) || { open: 0, total: 0 };
    e.total++; if (t.status !== 'done') e.open++;
    m.set(k, e);
  }
  [...m].sort(([a], [b]) => a.localeCompare(b)).forEach(([k, e]) => console.log(`${k}\t${e.open} abertas\t${e.total} total`));
}

function init() {
  const { DATA_DIR, TASKS } = require('../lib/paths');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(TASKS)) return console.log(`já existe: ${DATA_DIR}`);
  writeAtomic(TASKS, { columns: ['backlog', 'todo', 'doing', 'review', 'done'], priorities: ['urgent', 'high', 'medium', 'low'], tasks: [] });
  console.log(`criado: ${DATA_DIR}`);
}

function run(script, args) {
  const r = spawnSync(process.execPath, [path.join(__dirname, script), ...args], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

const HELP = `kanban.js: gerencia tasks.json sem editar JSON à mão

CRIAR
  add "Título" [--project P] [--priority urgent|high|medium|low] [--status S] [--due D]
      [--desc "texto"] [--tags a,b] [--check "passo" ...] [--accept "critério" ...] [--detail] [--json]
      padrões: status=backlog, priority=medium. D = YYYY-MM-DD | today | tomorrow | +Nd

CONSULTAR
  list [--project P] [--status a,b] [--priority a,b] [--tag T] [--search Q]
       [--open] [--overdue] [--due-before D] [--limit N] [--json]
  show <id> [--json]              (também acha tarefas arquivadas)
  next [--project P] [--from todo] [--start]   próxima por prioridade/prazo; --start move p/ doing
  projects                        projetos com contagem

ALTERAR
  move <id> <status>
  edit <id> [--title T] [--project P|none] [--status S] [--priority P] [--due D|none]
            [--desc "texto"] [--tags a,b] [--add-tags a,b] [--rm-tags a,b]
  note <id> "texto"               acrescenta um comentário datado à tarefa
  check <id> add "texto" | done <n> | undo <n> | rm <n>     checklist de passos (n = posição, de 1)
  accept <id> add "texto" | done <n> | undo <n> | rm <n>    critérios de aceite: marque "done" só
                                                            depois de VERIFICAR cada um
  delete <id> --yes               apaga de vez (prefira archive)

DETALHES (pasta details/<id>/ com TASK.md + outros arquivos; "+D" no list = tem detalhes)
  detail list | init <id> | show <id> [arquivo] | ls <id> | path <id> [arquivo]
  detail write <id> [arquivo] --text "..." | --stdin | --from-file F
  detail append <id> [arquivo] --text "..." | --stdin | --from-file F [--stamp]
  detail log <id> "texto"         acrescenta linha datada ao fim do TASK.md
  detail rm <id> [arquivo] --yes  (sem arquivo = apaga a pasta inteira)
  add ... --detail                cria a pasta de detalhes já na criação
  (arquivar a tarefa move a pasta junto para details/_archived/<id>/)

ARQUIVO (archive.json, fora do contexto por padrão)
  archive <id...> | archive --done
  archived [projeto]              lista o arquivo, uma linha por tarefa
  restore <id> [status]           volta ao quadro (padrão: backlog)

OUTROS
  validate                        valida tasks.json e archive.json
  where                           mostra a pasta de dados ativa (KANBAN_DATA > .kanban/ > ~/.kanban)
  init                            cria a pasta de dados com um tasks.json vazio
  help

Ids aceitam sem o prefixo "t_". Use \\n no texto para quebra de linha.`;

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
    default: die(`comando "${cmd}" desconhecido. Rode: help`);
  }
} catch (e) {
  die(e.message);
}
