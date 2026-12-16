// Pasta de detalhes das tarefas: details/<id>/TASK.md (+ outros arquivos).
// Tarefas arquivadas têm a pasta em details/_archived/<id>/ (movida junto com archive/restore).
const fs = require('fs');
const path = require('path');

const { DETAILS } = require('./paths');
const ARCHIVED = path.join(DETAILS, '_archived');
const MAIN = 'TASK.md';
const ID_RE = /^t_[A-Za-z0-9]+$/;

function checkId(id) {
  if (!ID_RE.test(String(id))) throw new Error(`id inválido: ${id}`);
  return String(id);
}

const ensure = () => fs.mkdirSync(DETAILS, { recursive: true });

// Onde está a pasta da tarefa (ativa ou arquivada). null se não existir.
function locate(id) {
  checkId(id);
  const a = path.join(DETAILS, id), b = path.join(ARCHIVED, id);
  if (fs.existsSync(a)) return { dir: a, archived: false };
  if (fs.existsSync(b)) return { dir: b, archived: true };
  return null;
}

// Caminho de um arquivo dentro da pasta, recusando qualquer coisa que escape dela.
function safeFile(dir, rel) {
  if (!rel || typeof rel !== 'string') throw new Error('nome de arquivo ausente');
  if (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) throw new Error('use um caminho relativo à pasta da tarefa');
  const full = path.resolve(dir, rel);
  if (full === dir || !full.startsWith(dir + path.sep)) throw new Error(`caminho fora da pasta da tarefa: ${rel}`);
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

// Arquivos da pasta (caminhos relativos, "/" como separador); TASK.md primeiro.
function listFiles(id) {
  const loc = locate(id);
  if (!loc) return [];
  return walk(loc.dir).sort((a, b) => (a === MAIN ? -1 : b === MAIN ? 1 : a.localeCompare(b)));
}

function template(task) {
  return `# ${task.title}

> ID: ${task.id}. Status, prioridade, prazo e critérios de aceite ficam em tasks.json (fonte da verdade): não repita aqui.
> Mantenha este arquivo curto: agentes o leem inteiro. Material volumoso vai em outros arquivos desta pasta e é listado em "Arquivos".

## Contexto
${task.description ? task.description.trim() : '(Por que esta tarefa existe: background, links, decisões já tomadas, restrições.)'}

## Objetivo
(O que deve ser entregue, em poucas linhas. Os critérios verificáveis ficam em "acceptance" no tasks.json.)

## Plano
(Abordagem e passos, arquivos/módulos envolvidos, riscos.)

## Arquivos
(Índice dos outros arquivos desta pasta, um por linha: \`nome.md\`: para que serve.)

## Decisões
(Decisões tomadas e o porquê. Uma linha por decisão.)

## Resultado
(Preencher ao terminar: o que foi feito, como cada critério de aceite foi verificado, pendências.)

## Log de progresso
`;
}

// Cria details/<id>/TASK.md. Retorna { dir, created }.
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
  if (!loc) throw new Error(`${id} não tem pasta de detalhes`);
  const full = safeFile(loc.dir, file);
  if (!fs.existsSync(full)) throw new Error(`arquivo não existe: ${file}`);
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

// Remove um arquivo, ou a pasta inteira se file for undefined.
function remove(id, file) {
  const loc = locate(id);
  if (!loc) throw new Error(`${id} não tem pasta de detalhes`);
  if (file === undefined) { fs.rmSync(loc.dir, { recursive: true, force: true }); return loc.dir; }
  const full = safeFile(loc.dir, file);
  if (!fs.existsSync(full)) throw new Error(`arquivo não existe: ${file}`);
  fs.rmSync(full, { force: true });
  return full;
}

// Acompanham archive/restore.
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

// Mapa id -> { path, files, archived } de todas as pastas existentes.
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
