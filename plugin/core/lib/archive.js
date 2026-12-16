// Move tarefas entre tasks.json e archive.json. Usado pelo servidor e por scripts/archive.js.
// Sempre relê os arquivos do disco antes de mexer, para não sobrescrever edições recentes.
const fs = require('fs');
const path = require('path');
const details = require('./details');

const { TASKS, ARCHIVE } = require('./paths');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT' && fallback) return fallback;
    throw new Error(`${path.basename(file)} inválido: ${e.message}`);
  }
}

function writeAtomic(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function readArchive() {
  const a = readJson(ARCHIVE, { tasks: [] });
  if (!Array.isArray(a.tasks)) throw new Error('archive.json inválido: falta "tasks"');
  return a;
}

// tasks.json -> archive.json. Retorna os ids que foram realmente movidos.
function archiveTasks(ids) {
  const want = new Set(ids);
  const data = readJson(TASKS);
  const archive = readArchive();
  const moving = data.tasks.filter((t) => want.has(t.id));
  if (!moving.length) return [];
  const now = new Date().toISOString();
  archive.tasks.push(...moving.map((t) => ({ ...t, archivedAt: now })));
  writeAtomic(ARCHIVE, archive); // arquivo primeiro: se falhar no meio, duplica em vez de perder
  data.tasks = data.tasks.filter((t) => !want.has(t.id));
  writeAtomic(TASKS, data);
  for (const t of moving) details.moveToArchive(t.id); // details/<id> -> details/_archived/<id>
  return moving.map((t) => t.id);
}

// ids de tarefas em um status (ex.: 'done')
function idsWithStatus(status) {
  return readJson(TASKS).tasks.filter((t) => t.status === status).map((t) => t.id);
}

// archive.json -> tasks.json, no status indicado.
function restoreTask(id, status) {
  const data = readJson(TASKS);
  const archive = readArchive();
  const task = archive.tasks.find((t) => t.id === id);
  if (!task) throw new Error(`tarefa ${id} não está no arquivo`);
  if (!data.columns.includes(status)) throw new Error(`status "${status}" não existe em columns`);
  if (data.tasks.some((t) => t.id === id)) throw new Error(`id ${id} já existe em tasks.json`);
  const { archivedAt, ...rest } = task;
  data.tasks.push({ ...rest, status, updatedAt: new Date().toISOString() });
  writeAtomic(TASKS, data); // tasks primeiro: se falhar no meio, duplica em vez de perder
  archive.tasks = archive.tasks.filter((t) => t.id !== id);
  writeAtomic(ARCHIVE, archive);
  details.restoreFromArchive(id);
}

module.exports = { archiveTasks, restoreTask, idsWithStatus, readArchive, readJson, writeAtomic, TASKS, ARCHIVE };
