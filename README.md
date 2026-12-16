# Local Kanban

A kanban board stored in a JSON file on your machine, shared with AI agents (Claude Code).
No account, no cloud, no telemetry. You and the agent edit the same `tasks.json` and the board updates itself.

There are three independent pieces; use only the ones you want:

| Piece | Purpose |
|---|---|
| **Web board** | Browser UI (`http://localhost:3456`) |
| **VS Code extension** | The same board inside VS Code, no server |
| **Claude Code plugin** | The agent creates, moves and queries tasks through the CLI |

## Requirements
- Node.js 18 or later
- VS Code 1.85+ (extension only) and `claude` on the PATH (plugin only)

## 1. Web board

```bash
git clone https://github.com/backjeff/local-agent-kanban.git kanban
cd kanban
npm start
```

Open http://localhost:3456. No `npm install` is needed to run it (the server has no dependencies).
For another port: `PORT=4000 npm start`.

## 2. VS Code extension

Build the package and install it:

```bash
npm install
npm run build:extension
cd extension && npx @vscode/vsce package -o ../kanban-local.vsix && cd ..
code --install-extension kanban-local.vsix
```

Reload the window (**Developer: Reload Window**). Then:
- click the **Kanban** icon in the activity bar (side panel), or
- run **Kanban: Open board** (editor tab).

Settings are described in [extension/README.md](extension/README.md).

## 3. Claude Code plugin

From the extension: command **Kanban: Connect to Claude Code (install plugin)**. Or manually:

```bash
claude plugin marketplace add /path/to/kanban
claude plugin install kanban@kanban-local
```

Restart Claude Code. Use `/kanban list --open`, `/kanban next`, etc., or ask in natural language
("take the next task from project X"). The rules the agent follows are in [AGENTS.md](AGENTS.md).

## Where the data lives

The folder is chosen in this order:
1. `KANBAN_DATA` environment variable (folder path)
2. `.kanban/` in the workspace (searched from the current folder upward)
3. `~/.kanban` (default)

Inside it: `tasks.json` (source of truth), `archive.json` and `details/<id>/` (long-form context per task).
See the active folder with `node scripts/kanban.js where`.

## CLI

```bash
node scripts/kanban.js add "Fix timeout" --project api --priority high --due +3d
node scripts/kanban.js list --open
node scripts/kanban.js move <id> doing
node scripts/kanban.js note <id> "progress"
node scripts/kanban.js help          # full list
npm run validate                     # checks tasks.json
```

## Development

```bash
npm install
npm run dev                # rebuilds the CSS (Tailwind) when editing public/ or src/
npm run build              # minified CSS
npm run build:plugin       # copies lib/ and scripts/ to plugin/core
npm run build:extension    # prepares extension/ for packaging
```

When changing `lib/`, `scripts/` or `public/`, run `build:extension` before packaging and bump the version in
`extension/package.json`, `plugin/.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`
(Claude Code only updates the plugin when the version changes).

## License
MIT
