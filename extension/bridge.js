// Roteia mensagens do webview para o serviço da API. Sem dependência do módulo "vscode" (testável).
// confirm(message) -> Promise<boolean>; post(msg) envia ao webview.
function createBridge(service, { confirm, post }) {
  const unsubscribe = service.subscribe((data) => post({ type: 'event', data }));
  async function onMessage(m) {
    if (!m) return;
    if (m.type === 'api') {
      const r = service.handle(m.method, m.path, m.body);
      post({ type: 'res', id: m.id, status: r.status, contentType: r.type, body: r.body });
    } else if (m.type === 'confirm') {
      post({ type: 'res', id: m.id, ok: await confirm(m.message) });
    }
  }
  return { onMessage, dispose: unsubscribe };
}
module.exports = { createBridge };
