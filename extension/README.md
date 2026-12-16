# Local Kanban

A kanban board inside VS Code, stored in a `tasks.json` file on your machine.
No server, no account, no cloud. The same file is used by the Claude Code plugin, so
the agent creates and moves tasks and the board updates itself.

## How to use
- **Side panel:** click the "Kanban" icon in the activity bar (the view is named "Board"). The layout is compact, with collapsible columns.
  To place it in the secondary (right) side bar, drag the icon or the view title there.
- **Editor tab:** command **Kanban: Open board**, with columns side by side.
- **Status bar:** the "Kanban N" item shows how many tasks are in progress; clicking it opens the panel
  (or the tab, with `kanban.statusBarOpens`).
- **Claude Code:** command **Kanban: Connect to Claude Code (install plugin)** installs the bundled plugin
  (`kanban` skill and `/kanban` command). Requires `claude` on the PATH.

## Where the data lives
| Setting | Effect |
|---|---|
| `kanban.scope = auto` (default) | uses the workspace `.kanban/` if it exists; otherwise `~/.kanban` |
| `kanban.scope = global` | always `~/.kanban` |
| `kanban.scope = workspace` | always `<workspace>/.kanban` (can be committed to git) |
| `kanban.dataDir` | absolute path; overrides `scope` |

If the folder has no board yet, the extension asks before creating one. Changing the setting prompts you to reload the window.

## Privacy
Everything is local. The extension makes no network requests and sends no telemetry.

## Limitations
- The Claude Code plugin does not see `kanban.dataDir`; it uses `KANBAN_DATA`, `.kanban/` or `~/.kanban`.
- After updating the extension, run "Connect to Claude Code" again to update the plugin.
