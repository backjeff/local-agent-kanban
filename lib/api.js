// Serviço da API do kanban, independente de transporte: usado pelo server.js (HTTP) e pela extensão
// do VS Code (postMessage). handle(method, pathname, bodyText) -> { status, type, body }.
// subscribe(cb) recebe avisos de mudança: <rev de tasks.json> | 'archive' | 'details'.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const archiveLib = require('./archive');
const detailsLib = require('./details');
const { DATA_DIR, TASKS } = require('./paths');

const JSON_T = 'application/json; charset=utf-8';
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const j = (status, obj) => ({ status, type: JSON_T, body: JSON.stringify(obj) });

function validateDoc(d) {
  if (!d || typeof d !== 'object') return 'documento inválido';
  if (!Array.isArray(d.columns) || !Array.isArray(d.priorities) || !Array.isArray(d.tasks))
    return 'faltam columns, priorities ou tasks';
  const ids = new Set();
  for (const t of d.tasks) {
    if (!t.id || !t.title) return 'tarefa sem id ou title';
    if (ids.has(t.id)) return `id duplicado: ${t.id}`;
    ids.add(t.id);
  }
  return null;
}

function createService() {
  detailsLib.ensure();
  const listeners = new Set();
  const emit = (msg) => listeners.forEach((cb) => { try { cb(msg); } catch {} });
  const lastRevs = {};
  const WATCHED = ['tasks.json', 'archive.json'];
  const readRaw = () => fs.readFileSync(TASKS, 'utf8');
  for (const n of WATCHED) {
    try { lastRevs[n] = hash(fs.readFileSync(path.join(DATA_DIR, n), 'utf8')); } catch {}
  }

  const timers = {};
  const watchers = [];
  try {
    watchers.push(fs.watch(DATA_DIR, (_evt, name) => {
      if (!WATCHED.includes(name)) return;
      clearTimeout(timers[name]);
      timers[name] = setTimeout(() => { // debounce: Windows dispara eventos duplicados
        try {
          const rev = hash(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
          if (rev === lastRevs[name]) return;
          lastRevs[name] = rev;
          emit(name === 'tasks.json' ? rev : 'archive'); // o cliente ignora o eco do próprio save
        } catch {} // arquivo no meio de uma escrita; o próximo evento resolve
      }, 120);
    }));
  } catch (e) { console.error('aviso: não foi possível observar', DATA_DIR, e.message); }
  try {
    let t = null;
    watchers.push(fs.watch(detailsLib.DETAILS, { recursive: true }, () => {
      clearTimeout(t);
      t = setTimeout(() => emit('details'), 200);
    }));
  } catch (e) { console.error('aviso: não foi possível observar details/:', e.message); }

  function handle(method, pathname, bodyText) {
    try {
      if (pathname === '/api/tasks' && method === 'GET') {
        try {
          const raw = readRaw();
          return j(200, { rev: hash(raw), data: JSON.parse(raw) });
        } catch (e) { return j(422, { error: 'tasks.json inválido: ' + e.message }); }
      }
      if (pathname === '/api/tasks' && method === 'PUT') {
        const { rev, data } = JSON.parse(bodyText);
        const err = validateDoc(data);
        if (err) return j(400, { error: err });
        let current = null;
        try { current = hash(readRaw()); } catch {}
        if (current && rev !== current) return j(409, { error: 'arquivo mudou no disco; recarregue' });
        const text = JSON.stringify(data, null, 2) + '\n';
        const tmp = TASKS + '.tmp';
        fs.writeFileSync(tmp, text);
        fs.renameSync(tmp, TASKS);
        lastRevs['tasks.json'] = hash(text);
        return j(200, { rev: lastRevs['tasks.json'] });
      }
      if (pathname === '/api/details' && method === 'GET') return j(200, detailsLib.index());
      if (pathname.startsWith('/api/details/') && method === 'GET') {
        const [id, ...parts] = pathname.slice('/api/details/'.length).split('/').map(decodeURIComponent);
        const loc = detailsLib.locate(id);
        if (!loc) return j(404, { error: 'sem pasta de detalhes' });
        const full = detailsLib.safeFile(loc.dir, parts.join('/') || detailsLib.MAIN);
        if (!fs.existsSync(full)) return j(404, { error: 'arquivo não existe' });
        if (fs.statSync(full).size > 1e6) return j(413, { error: 'arquivo grande demais para visualizar' });
        return { status: 200, type: 'text/plain; charset=utf-8', body: fs.readFileSync(full, 'utf8') };
      }
      if (pathname.startsWith('/api/details/') && method === 'PUT') { // edita um arquivo existente de details/<id>/
        const [id, ...parts] = pathname.slice('/api/details/'.length).split('/').map(decodeURIComponent);
        const b = JSON.parse(bodyText);
        if (typeof b.content !== 'string') return j(400, { error: 'falta content' });
        if (b.content.length > 1e6) return j(413, { error: 'conteúdo grande demais' });
        const loc = detailsLib.locate(id);
        if (!loc) return j(404, { error: 'sem pasta de detalhes' });
        const full = detailsLib.safeFile(loc.dir, parts.join('/') || detailsLib.MAIN);
        if (!fs.existsSync(full)) return j(404, { error: 'arquivo não existe' });
        // `base` = texto que o cliente tinha ao começar a editar: se o arquivo mudou desde então, recusa
        if (typeof b.base === 'string' && fs.readFileSync(full, 'utf8') !== b.base)
          return j(409, { error: 'o arquivo foi alterado por outro processo; copie seu texto e recarregue' });
        fs.writeFileSync(full, b.content);
        return j(200, { saved: parts.join('/') || detailsLib.MAIN });
      }
      if (pathname === '/api/details-init' && method === 'POST') { // cria details/<id>/TASK.md
        const { id } = JSON.parse(bodyText);
        const task = JSON.parse(readRaw()).tasks.find((t) => t.id === id);
        if (!task) return j(404, { error: 'tarefa não encontrada' });
        return j(200, { created: detailsLib.init(task).created });
      }
      if (pathname === '/api/archive' && method === 'GET') return j(200, archiveLib.readArchive());
      if (pathname === '/api/archive' && method === 'POST') {
        const b = JSON.parse(bodyText);
        const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
        return j(200, { moved: archiveLib.archiveTasks(ids) });
      }
      if (pathname === '/api/restore' && method === 'POST') {
        const b = JSON.parse(bodyText);
        archiveLib.restoreTask(String(b.id), String(b.status));
        return j(200, { restored: b.id });
      }
      return j(404, { error: 'rota desconhecida' });
    } catch (e) {
      const arch = pathname === '/api/archive' && method === 'GET';
      return j(arch ? 422 : 400, { error: e.message });
    }
  }

  return {
    handle,
    subscribe(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    close() { watchers.forEach((w) => { try { w.close(); } catch {} }); listeners.clear(); },
  };
}

module.exports = { createService };
