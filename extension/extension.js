// Extensão "Kanban local": mostra o quadro (public/) num webview e fala com tasks.json via lib/api.js.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createBridge } = require('./bridge');

let service = null;
let panel = null;
let statusItem = null;
let dataDir = null;
let ctx = null;

function workspaceDir() {
  const f = vscode.workspace.workspaceFolders;
  return f && f[0] ? f[0].uri.fsPath : process.cwd();
}

// Decide a pasta de dados (setting dataDir > scope) e fixa KANBAN_DATA antes de carregar lib/paths.js.
function resolveDir() {
  const cfg = vscode.workspace.getConfiguration('kanban');
  const explicit = cfg.get('dataDir');
  if (explicit) return path.resolve(explicit);
  const scope = cfg.get('scope');
  if (scope === 'global') return path.join(os.homedir(), '.kanban');
  if (scope === 'workspace') return path.join(workspaceDir(), '.kanban');
  const paths = require('./core/lib/paths');
  return paths.resolveDataDir(workspaceDir());
}

function loadCore() {
  dataDir = resolveDir();
  process.env.KANBAN_DATA = dataDir;
  const pathsId = require.resolve('./core/lib/paths');
  delete require.cache[pathsId]; // recalcula DATA_DIR com o KANBAN_DATA acima
  return require('./core/lib/api');
}

const tasksFile = () => path.join(dataDir, 'tasks.json');

async function initBoard() {
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(tasksFile())) {
    const empty = { columns: ['backlog', 'todo', 'doing', 'review', 'done'], priorities: ['urgent', 'high', 'medium', 'low'], tasks: [] };
    fs.writeFileSync(tasksFile(), JSON.stringify(empty, null, 2) + '\n');
  }
}

// Cria o serviço sob demanda; se não há tasks.json, pergunta antes de criar.
async function ensureService(askToCreate) {
  if (service) return service;
  if (!fs.existsSync(tasksFile())) {
    if (!askToCreate) return null;
    const pick = await vscode.window.showInformationMessage(
      `Não há quadro em ${dataDir}. Criar agora?`, 'Criar', 'Cancelar');
    if (pick !== 'Criar') return null;
    await initBoard();
  }
  service = loadCore().createService();
  service.subscribe(updateStatus);
  updateStatus();
  return service;
}

function updateStatus() {
  if (!statusItem) return;
  if (!service) { statusItem.text = '$(project) Kanban'; statusItem.tooltip = 'Abrir o quadro'; return; }
  const r = service.handle('GET', '/api/tasks', '');
  if (r.status !== 200) { statusItem.text = '$(warning) Kanban'; statusItem.tooltip = JSON.parse(r.body).error; return; }
  const tasks = JSON.parse(r.body).data.tasks;
  const doing = tasks.filter((t) => t.status === 'doing').length;
  const open = tasks.filter((t) => t.status !== 'done').length;
  statusItem.text = `$(project) Kanban ${doing}`;
  statusItem.tooltip = `${doing} em andamento, ${open} abertas\n${dataDir}`;
}

function html(webview) {
  const media = vscode.Uri.joinPath(ctx.extensionUri, 'media');
  const uri = (...p) => webview.asWebviewUri(vscode.Uri.joinPath(media, ...p)).toString();
  let page = fs.readFileSync(path.join(ctx.extensionPath, 'media', 'public', 'index.html'), 'utf8');
  const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource}; img-src ${webview.cspSource} data:; font-src ${webview.cspSource};`;
  page = page
    .replace('<head>', `<head>\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`)
    .replace('href="favicon.svg"', `href="${uri('public', 'favicon.svg')}"`)
    .replace('href="tailwind.css"', `href="${uri('public', 'tailwind.css')}"`)
    .replace('src="theme.js"', `src="${uri('public', 'theme.js')}"`)
    .replace('src="md.js"', `src="${uri('public', 'md.js')}"`)
    .replace('<script src="app.js"></script>', `<script src="${uri('shim.js')}"></script>\n  <script src="${uri('public', 'app.js')}"></script>`);
  return page;
}

async function openPanel() {
  const svc = await ensureService(true);
  if (!svc) return;
  if (panel) { panel.reveal(); return; }
  panel = vscode.window.createWebviewPanel('kanban', 'Kanban', vscode.ViewColumn.Active, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'media')],
  });
  const detach = attach(panel.webview, svc);
  panel.onDidDispose(() => { detach(); panel = null; });
}

// Liga um webview (aba do editor ou view do painel lateral) ao serviço. Retorna a função de limpeza.
function attach(webview, svc) {
  webview.html = html(webview);
  const bridge = createBridge(svc, {
    post: (m) => webview.postMessage(m),
    confirm: async (message) =>
      (await vscode.window.showWarningMessage(message, { modal: true }, 'Excluir')) === 'Excluir',
  });
  const sub = webview.onDidReceiveMessage(bridge.onMessage);
  return () => { sub.dispose(); bridge.dispose(); };
}

// View do painel lateral (container "kanban"): mesmo quadro, layout compacto pela largura.
const sidebarProvider = {
  async resolveWebviewView(view) {
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'media')] };
    const svc = await ensureService(true);
    if (!svc) {
      view.webview.html = '<body style="font-family:sans-serif;padding:12px">Sem quadro. Use o comando <b>Kanban: Criar quadro na pasta de dados</b>.</body>';
      return;
    }
    const detach = attach(view.webview, svc);
    view.onDidDispose(detach);
  },
};

const openSidebar = () => vscode.commands.executeCommand('workbench.view.extension.kanban');
const statusClick = () =>
  (vscode.workspace.getConfiguration('kanban').get('statusBarOpens') === 'editor' ? openPanel() : openSidebar());

function connectClaude() {
  const root = path.join(ctx.extensionPath, 'claude');
  if (!fs.existsSync(root)) {
    vscode.window.showErrorMessage('Plugin do Claude Code não está empacotado nesta extensão.');
    return;
  }
  const term = vscode.window.createTerminal('Kanban: Claude Code');
  term.show();
  // duas linhas em vez de "&&": o Windows PowerShell 5.1 não tem esse operador
  term.sendText(`claude plugin marketplace add "${root}"`);
  term.sendText('claude plugin install kanban@kanban-local');
}

function activate(context) {
  ctx = context;
  dataDir = resolveDir();
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  statusItem.command = 'kanban.statusClick';
  statusItem.show();
  context.subscriptions.push(
    statusItem,
    vscode.commands.registerCommand('kanban.open', openPanel),
    vscode.commands.registerCommand('kanban.openSidebar', openSidebar),
    vscode.commands.registerCommand('kanban.statusClick', statusClick),
    vscode.window.registerWebviewViewProvider('kanban.board', sidebarProvider, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('kanban.init', async () => {
      await initBoard();
      await ensureService(false);
      vscode.window.showInformationMessage(`Quadro pronto em ${dataDir}`);
    }),
    vscode.commands.registerCommand('kanban.revealData', async () => {
      await ensureService(true);
      if (fs.existsSync(tasksFile())) vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(tasksFile()));
    }),
    vscode.commands.registerCommand('kanban.connectClaude', connectClaude),
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (!e.affectsConfiguration('kanban')) return;
      const pick = await vscode.window.showInformationMessage('Configuração do Kanban alterada. Recarregar a janela para aplicar?', 'Recarregar');
      if (pick === 'Recarregar') vscode.commands.executeCommand('workbench.action.reloadWindow');
    }),
    { dispose: () => { if (service) service.close(); } },
  );
  ensureService(false).catch(() => {}); // só liga o serviço se já existir tasks.json
}

function deactivate() { if (service) service.close(); }

module.exports = { activate, deactivate };
