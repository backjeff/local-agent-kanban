# Roadmap

Suggested improvements for Local Kanban. This is a proposal only; nothing here is implemented yet.

## Context

Local Kanban is a kanban board stored in `tasks.json`, shared by three pieces: the web board (dependency-free `server.js`), the VS Code extension and the Claude Code plugin. Findings that motivate the roadmap:

- No automated tests and no CI.
- `plugin/core/` and `extension/core/` are generated copies of `lib/` and `scripts/`; `plugin/core/` is committed, so it can drift.
- `public/app.js` is a single 866-line file.
- The version is bumped by hand in three manifests, and `package.json` (1.0.0) disagrees with the extension (0.1.3).

## Phase 1: Hygiene and confidence

1. **Automated tests** with `node:test` (no dependencies) for `lib/api.js` (409 on stale `rev`, `validateDoc`), `lib/archive.js`, `lib/details.js` (rejecting `..` paths), `scripts/validate.js` and the CLI (`add`, `move`, `edit`).
2. **CI** (GitHub Actions): run `npm run validate`, the tests, and `npm run build:plugin` followed by `git diff --exit-code plugin/` to catch drift.
3. **Remove the duplication**: generate `plugin/core` only at release time, or enforce it in CI. Add a single `release` script that bumps the version in `extension/package.json`, `plugin/.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`, and aligns `package.json`.
4. **Housekeeping**: stop keeping `kanban-local.vsix` in the working tree (publish it as a GitHub Release asset) and add a root `CHANGELOG.md`.
5. **Server hardening**: check `Host`/`Origin` headers (protects against DNS rebinding and CSRF from other local pages), cap the body size of the details PUT as well, and use `path.relative` instead of `startsWith` for static files.

## Phase 2: Data robustness

6. **Safe concurrent writes in the CLI**: optimistic `rev` check or a lock in `scripts/kanban.js` (the UI already uses `rev`; the CLI and agents do not), plus atomic writes (tmp + rename) everywhere.
7. **Backup and undo**: rotating snapshots of `tasks.json` (last N), an "undo" action in the UI, and a `kanban doctor` command that restores from a snapshot when the JSON is broken.
8. **Stronger server-side validation**: `validateDoc` only checks `id`/`title` today; also validate `status`, `priority` and the `due` format.

## Phase 3: Product

9. **Search and filters** (text, tag, project, overdue), keyboard shortcuts and per-project swimlanes.
10. **Recurrence, dependencies (`blockedBy`) and estimates**, a "today / this week" view, and `kanban next` that respects blockers.
11. **Export/import** (CSV, Markdown, GitHub Issues) and optional sync with issues.
12. **Reports**: cycle time and throughput derived from `activity`.

## Phase 4: Agents and architecture

13. **MCP server** in addition to the plugin and CLI (tools `list`, `next`, `move`, `note`, `accept`) so other AI clients can use the board.
14. **Split `public/app.js`** into ES modules (board, modal, details, SSE) and add an optional Playwright smoke test.
15. **Distribution**: publish the extension (Marketplace / Open VSX) and the plugin (Claude marketplace); provide `npx` to launch the web board.
16. **Multi-board / workspace switcher** in the UI (today only `where` / `KANBAN_DATA`).

## Recommended order

Phase 1 (items 1 to 5) first: cheap, and it prevents regressions across all three pieces. Then items 6 and 7 (data protection), then 9 and 13 (highest perceived value).

## Verification (when implemented)

`npm test`, `npm run validate`, green CI, `npm run build:plugin && git diff --exit-code plugin/`, and `npm start` with a PUT carrying a foreign `Origin` header must return 403.
