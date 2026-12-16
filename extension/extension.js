// "Local Kanban" extension: shows the board (public/) in a webview and talks to tasks.json through lib/api.js.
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

// Picks the data folder (dataDir setting > scope) and sets KANBAN_DATA before loading lib/paths.js.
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
  delete require.cache[pathsId]; // recompute DATA_DIR with the KANBAN_DATA set above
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

// Creates the service on demand; if tasks.json is missing, asks before creating it.
async function ensureService(askToCreate) {
  if (service) return service;
  if (!fs.existsSync(tasksFile())) {
    if (!askToCreate) return null;
    const pick = await vscode.window.showInformationMessage(
      `There is no board in ${dataDir}. Create it now?`, 'Create', 'Cancel');
    if (pick !== 'Create') return null;
    await initBoard();
  }
  service = loadCore().createService();
  service.subscribe(updateStatus);
  updateStatus();
  return service;
}

function updateStatus() {
  if (!statusItem) return;
  if (!service) { statusItem.text = '$(project) Kanban'; statusItem.tooltip = 'Open the board'; return; }
  const r = service.handle('GET', '/api/tasks', '');
  if (r.status !== 200) { statusItem.text = '$(warning) Kanban'; statusItem.tooltip = JSON.parse(r.body).error; return; }
  const tasks = JSON.parse(r.body).data.tasks;
  const doing = tasks.filter((t) => t.status === 'doing').length;
  const open = tasks.filter((t) => t.status !== 'done').length;
  statusItem.text = `$(project) Kanban ${doing}`;
  statusItem.tooltip = `${doing} in progress, ${open} open\n${dataDir}`;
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

// Connects a webview (editor tab or side panel view) to the service. Returns the cleanup function.
function attach(webview, svc) {
  webview.html = html(webview);
  const bridge = createBridge(svc, {
    post: (m) => webview.postMessage(m),
    confirm: async (message) =>
      (await vscode.window.showWarningMessage(message, { modal: true }, 'Delete')) === 'Delete',
  });
  const sub = webview.onDidReceiveMessage(bridge.onMessage);
  return () => { sub.dispose(); bridge.dispose(); };
}

// Side panel view ("kanban" container): same board, compact layout based on width.
const sidebarProvider = {
  async resolveWebviewView(view) {
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'media')] };
    const svc = await ensureService(true);
    if (!svc) {
      view.webview.html = '<body style="font-family:sans-serif;padding:12px">No board. Use the command <b>Kanban: Create board in data folder</b>.</body>';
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
    vscode.window.showErrorMessage('The Claude Code plugin is not bundled with this extension.');
    return;
  }
  // The extension folder is versioned (publisher.name-version) and disappears on update, so register a
  // stable copy of the marketplace instead of pointing Claude Code at it.
  const stable = path.join(os.homedir(), '.claude', 'kanban-marketplace');
  try {
    fs.rmSync(stable, { recursive: true, force: true });
    fs.cpSync(root, stable, { recursive: true });
  } catch (e) {
    vscode.window.showErrorMessage(`Could not prepare the Claude Code plugin in ${stable}: ${e.message}`);
    return;
  }
  const term = vscode.window.createTerminal('Kanban: Claude Code');
  term.show();
  // separate lines instead of "&&": Windows PowerShell 5.1 does not have that operator
  term.sendText(`claude plugin marketplace add "${stable}"`);
  term.sendText('claude plugin marketplace update kanban-local');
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
      vscode.window.showInformationMessage(`Board ready in ${dataDir}`);
    }),
    vscode.commands.registerCommand('kanban.revealData', async () => {
      await ensureService(true);
      if (fs.existsSync(tasksFile())) vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(tasksFile()));
    }),
    vscode.commands.registerCommand('kanban.connectClaude', connectClaude),
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (!e.affectsConfiguration('kanban')) return;
      const pick = await vscode.window.showInformationMessage('Kanban settings changed. Reload the window to apply?', 'Reload');
      if (pick === 'Reload') vscode.commands.executeCommand('workbench.action.reloadWindow');
    }),
    { dispose: () => { if (service) service.close(); } },
  );
  ensureService(false).catch(() => {}); // only starts the service if tasks.json already exists
}

function deactivate() { if (service) service.close(); }

module.exports = { activate, deactivate };
