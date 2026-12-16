// Transporte do webview: faz fetch('/api/...') e EventSource('/api/events') (usados por app.js)
// funcionarem por postMessage com a extensão, sem servidor HTTP. Carregado antes de app.js.
(function () {
  const vscode = acquireVsCodeApi();
  let seq = 0;
  const pending = new Map();
  const sources = new Set();

  window.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.type === 'res') {
      const done = pending.get(m.id);
      pending.delete(m.id);
      if (done) done(m);
    } else if (m.type === 'event') {
      sources.forEach((s) => s.onmessage && s.onmessage({ data: m.data }));
    }
  });

  const call = (type, payload) => new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    vscode.postMessage({ id, type, ...payload });
  });

  const realFetch = window.fetch.bind(window);
  window.fetch = (url, opts = {}) => {
    const u = String(url);
    if (!u.startsWith('/api/')) return realFetch(url, opts);
    return call('api', { method: opts.method || 'GET', path: u, body: opts.body || '' }).then(
      (m) => new Response(m.body, { status: m.status, headers: { 'Content-Type': m.contentType } }));
  };

  window.EventSource = class {
    constructor() { this.onmessage = null; sources.add(this); }
    close() { sources.delete(this); }
  };

  window.kanbanConfirm = (message) => call('confirm', { message }).then((m) => m.ok);
  vscode.postMessage({ type: 'ready' });
})();
