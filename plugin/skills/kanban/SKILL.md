---
name: kanban
description: Manages the user's personal kanban (tasks from several projects, with priority). Use when the user asks to create/add a task in the kanban, list what there is to do, view or move a task, change priority or due date, check off a checklist item, archive or restore, or "take the next task". Typical phrases: "create this task in my kanban", "note this in the kanban", "what do I have for today", "move task X to doing", "archive the completed ones".
---

# Personal kanban

The data lives in a folder resolved automatically (`KANBAN_DATA` > workspace `.kanban/` > `~/.kanban`). The source of truth is `tasks.json` and everything is done through the CLI below. The first time (or on "invalid tasks.json/ENOENT"), run `init`; `where` shows the active folder.
**Never edit `tasks.json` or `archive.json` by hand and do not read `archive.json`** (it is large and deliberately kept out of context).

```
node "${CLAUDE_PLUGIN_ROOT}/core/scripts/kanban.js" <command> [options]
```
(Use double quotes around text. `\n` inside text becomes a line break. Ids work without the `t_` prefix.)

## Commands

| I want to | Command |
|---|---|
| Create | `add "Title" --project P --priority high --due +7d --desc "context" --tags a,b --check "step 1" --check "step 2"` |
| List | `list [--project P] [--status doing,todo] [--priority urgent,high] [--tag T] [--search Q] [--open] [--overdue] [--due-before D] [--limit N] [--json]` |
| View one | `show <id>` (also finds archived ones) |
| Next | `next [--project P] [--start]` (highest priority, ties broken by due date; `--start` moves it to doing) |
| Projects | `projects` |
| Move | `move <id> <status>` |
| Edit | `edit <id> [--title T] [--project P\|none] [--status S] [--priority P] [--due D\|none] [--desc "t"] [--tags a,b] [--add-tags a,b] [--rm-tags a,b]` |
| Log progress | `note <id> "text"` (adds a dated comment, visible under "Comments and activity" in the UI) |
| Acceptance criteria | `add ... --accept "verifiable criterion"` (repeatable) / `accept <id> add "text"` / `done <n>` / `undo <n>` / `rm <n>` |
| Checklist (steps) | `check <id> add "text"` / `done <n>` / `undo <n>` / `rm <n>` (n starts at 1) |
| Task details (`details/<id>/TASK.md`) | `detail init <id>` / `show <id> [file]` / `ls <id>` / `path <id> [file]` / `write <id> [file] --text\|--stdin\|--from-file` / `append <id> [file] --text\|--stdin\|--from-file [--stamp]` / `log <id> "text"` / `rm <id> [file] --yes` / `list`; `add ... --detail` |
| Archive | `archive <id...>` or `archive --done` |
| Search the archive | `archived [project]` (one line per task) |
| Restore | `restore <id> [status]` |
| Delete | `delete <id> --yes` (only if the user asks; prefer archiving) |
| Validate | `validate` |
| Help | `help` |

Values: status `backlog | todo | doing | review | done`; priority `urgent | high | medium | low`;
due date `YYYY-MM-DD`, `today`, `tomorrow`, `+Nd` or `none`. Defaults on creation: status `backlog`, priority `medium`.

## How to act

- **Create from the conversation**: write a short title starting with a verb and, if there is useful context
  (error, link, decision), put it in `--desc` for whoever picks the task up later. Do not ask
  unnecessary questions: use the defaults. Ask only if the project is genuinely ambiguous.
- **Project**: run `projects` to reuse the exact name of an existing one (the CLI rejects variations like
  `API Clients` vs `api-clients`). If you are in a project folder, its name is a good guess.
- **After changing anything**, tell the user in one line the id, the title and what changed.
- **Acceptance criteria define "done"**: when picking up a task, run `show <id>` and read the `acceptance`.
  When finished, **really verify each criterion** (tests, execution, checking) and only then
  `accept <id> done <n>`; never mark by assumption. If any fails or cannot be verified, leave it
  pending, record it with `note` and tell the user. With all met, `move <id> review` and summarize what was
  verified. When creating tasks with a clear goal, include criteria with `--accept` (verifiable facts,
  e.g. "the endpoint returns 200 with a valid token"; not "improve login").
- **Details folder** (`<data folder>/details/<id>/` (see `where`)): `tasks.json` holds only the summary
  and state; a task's context, plan, decisions and attachments live in `details/<id>/`, where
  **`TASK.md` is the main file** and there may be others (`plan.md`, `research/x.md`, `attachments/...`).
  - `list` shows `+D` on tasks that have a folder; `show <id>` prints the `details:` line.
  - **When picking up a task with details, run `detail show <id>` and read `TASK.md` before acting.** Read the
    other files only if `TASK.md` (section `## Files`) says they are needed.
  - Complex task without a folder: `detail init <id>` and fill in Context, Objective and Plan. A simple task
    does not need a folder; do not create one by reflex. When creating a task already known to be complex: `add ... --detail`.
  - While working: `detail log <id> "what you did/found/blocker"`. When finished: fill in `## Result`
    (what was done, how each criterion was verified, pending items) with `detail append`.
  - **Do not duplicate state in TASK.md** (status, priority, due date, criteria): that lives in
    `tasks.json`. Keep TASK.md lean (< ~150 lines); bulky material goes in other files in the
    folder, indexed in the `## Files` section. **Never store secrets** (passwords, tokens) in `details/`.
  - Files created with the old Portuguese headings keep working.
  - `detail write` overwrites the whole file: prefer `append`/`log` or read first. For long text
    use `--stdin` or `--from-file`. Edit only the folder of the task you are working on.
  - Archiving the task takes the folder along (`details/_archived/<id>/`); restoring brings it back.
  - Full rules, the TASK.md template and examples: `AGENTS.md`, "Details folder" section.
- **Do not move to `done` on your own** (not even when the checklist or criteria are complete): `done` is the user's call.
- **Taking the next task**: `next --project X --start`, work on it and, when finished, `move <id> review`
  (or `done` if the user said no review is needed); use `note` to record what was done.
- Deletion and bulk archiving (`archive --done`) only when the user asks.
- On error, the CLI explains the valid options; fix it and retry. When in doubt: `validate`.

The visual interface (optional) is the kanban VS Code extension ("Kanban" tab); it updates itself when the CLI changes the files.
