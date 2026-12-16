// Routes webview messages to the API service. No dependency on the "vscode" module (testable).
// confirm(message) -> Promise<boolean>; post(msg) sends to the webview.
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
