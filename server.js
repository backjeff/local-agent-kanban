// Servidor sem dependências: serve a UI e sincroniza com tasks.json.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const archiveLib = require('./lib/archive');
const detailsLib = require('./lib/details');
detailsLib.ensure();

const PORT = Number(process.env.PORT) || 3456;
const HOST = '127.0.0.1';
const { DATA_DIR } = require('./lib/paths');
const FILE = path.join(DATA_DIR, 'tasks.json');
const PUBLIC = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

function readFile() {
  const raw = fs.readFileSync(FILE, 'utf8');
  return { raw, rev: hash(raw) };
}

function validate(d) {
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

function writeAtomic(text) {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, FILE);
}

// --- SSE: avisa os navegadores quando o arquivo muda (por UI ou agente) ---
const clients = new Set();
const WATCHED = ['tasks.json', 'archive.json'];
const lastRevs = {};
for (const n of WATCHED) {
  try { lastRevs[n] = hash(fs.readFileSync(path.join(DATA_DIR, n), 'utf8')); } catch {}
}
const timers = {};
fs.watch(DATA_DIR, (_evt, name) => {
  if (!WATCHED.includes(name)) return;
  clearTimeout(timers[name]);
  timers[name] = setTimeout(() => { // debounce: Windows dispara eventos duplicados
    try {
      const rev = hash(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
      if (rev === lastRevs[name]) return;
      lastRevs[name] = rev;
      // tasks.json: manda o rev (o cliente ignora o eco do próprio save); archive.json: aviso fixo
      const msg = name === 'tasks.json' ? rev : 'archive';
      for (const res of clients) res.write(`data: ${msg}\n\n`);
    } catch {} // arquivo no meio de uma escrita; o próximo evento resolve
  }, 120);
});

// Pasta details/: qualquer mudança (inclusive em subpastas) avisa os navegadores
let detailsTimer = null;
try {
  fs.watch(detailsLib.DETAILS, { recursive: true }, () => {
    clearTimeout(detailsTimer);
    detailsTimer = setTimeout(() => { for (const res of clients) res.write('data: details\n\n'); }, 200);
  });
} catch (e) { console.error('aviso: não foi possível observar details/:', e.message); }

function readBody(req, cb) {
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
  req.on('end', () => cb(body));
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}`);

  if (url.pathname === '/api/tasks' && req.method === 'GET') {
    try {
      const { raw, rev } = readFile();
      return send(res, 200, JSON.stringify({ rev, data: JSON.parse(raw) }));
    } catch (e) {
      return send(res, 422, JSON.stringify({ error: 'tasks.json inválido: ' + e.message }));
    }
  }

  if (url.pathname === '/api/tasks' && req.method === 'PUT') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
    req.on('end', () => {
      try {
        const { rev, data } = JSON.parse(body);
        const err = validate(data);
        if (err) return send(res, 400, JSON.stringify({ error: err }));
        let current = null;
        try { current = readFile().rev; } catch {}
        if (current && rev !== current)
          return send(res, 409, JSON.stringify({ error: 'arquivo mudou no disco; recarregue' }));
        const text = JSON.stringify(data, null, 2) + '\n';
        writeAtomic(text);
        lastRevs['tasks.json'] = hash(text);
        send(res, 200, JSON.stringify({ rev: lastRevs['tasks.json'] }));
      } catch (e) {
        send(res, 400, JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // --- detalhes das tarefas (somente leitura aqui; edição é via CLI/agentes) ---
  if (url.pathname === '/api/details' && req.method === 'GET') {
    try { return send(res, 200, JSON.stringify(detailsLib.index())); }
    catch (e) { return send(res, 500, JSON.stringify({ error: e.message })); }
  }
  if (url.pathname.startsWith('/api/details/') && req.method === 'GET') {
    try {
      const [id, ...parts] = url.pathname.slice('/api/details/'.length).split('/').map(decodeURIComponent);
      const loc = detailsLib.locate(id);
      if (!loc) return send(res, 404, JSON.stringify({ error: 'sem pasta de detalhes' }));
      const full = detailsLib.safeFile(loc.dir, parts.join('/') || detailsLib.MAIN);
      if (!fs.existsSync(full)) return send(res, 404, JSON.stringify({ error: 'arquivo não existe' }));
      if (fs.statSync(full).size > 1e6) return send(res, 413, JSON.stringify({ error: 'arquivo grande demais para visualizar' }));
      return send(res, 200, fs.readFileSync(full, 'utf8'), 'text/plain; charset=utf-8');
    } catch (e) {
      return send(res, 400, JSON.stringify({ error: e.message }));
    }
  }

  // --- arquivo morto (archive.json) ---
  if (url.pathname === '/api/archive' && req.method === 'GET') {
    try {
      return send(res, 200, JSON.stringify(archiveLib.readArchive()));
    } catch (e) {
      return send(res, 422, JSON.stringify({ error: e.message }));
    }
  }

  if ((url.pathname === '/api/archive' || url.pathname === '/api/restore') && req.method === 'POST') {
    readBody(req, (body) => {
      try {
        const j = JSON.parse(body);
        if (url.pathname === '/api/archive') {
          const ids = Array.isArray(j.ids) ? j.ids.map(String) : [];
          send(res, 200, JSON.stringify({ moved: archiveLib.archiveTasks(ids) }));
        } else {
          archiveLib.restoreTask(String(j.id), String(j.status));
          send(res, 200, JSON.stringify({ restored: j.id }));
        }
      } catch (e) {
        send(res, 400, JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 1000\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  // arquivos estáticos
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream');
  });
});

server.listen(PORT, HOST, () => console.log(`Kanban em http://localhost:${PORT}`));
