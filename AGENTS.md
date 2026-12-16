# Instructions for agents: local kanban

This directory is a kanban of tasks from several projects. **The only source of truth is `tasks.json`**
(in the data folder: `~/.kanban` by default; see the active one with `node scripts/kanban.js where`; it can be changed with `KANBAN_DATA` or by a `.kanban/` in the workspace). You manage tasks by editing that file; the web interface
(http://localhost:3456) detects the change and updates itself. No token, API or login needed.

## Do not read `archive.json` (context)

`archive.json` holds old tasks and can grow large. **Do not open or read it by default.**
To look for something archived use `npm run archive -- --list [project]`. Never edit `archive.json`
by hand and do not copy tasks from it into `tasks.json`; use `--restore`.

## Preferred way: the CLI

Prefer `node scripts/kanban.js <command>` (or `npm run kanban -- <command>`) over editing the JSON: it generates
`id` and dates, validates status/priority/due date, avoids project-name variations and writes safely.
It covers everything: `add`, `list`, `show`, `next`, `projects`, `move`, `edit`, `note`, `check`, `delete`,
`accept`, `detail` (details folder, see its own section below), `archive`, `archived`, `restore`,
`validate`. Run `help` for the full list with options.
Examples:
```
node scripts/kanban.js add "Fix timeout" --project customer-api --priority high --due +3d
node scripts/kanban.js list --project customer-api --open
node scripts/kanban.js move abc123 doing
```
Editing `tasks.json` by hand is still allowed; in that case follow the workflow below.
Due-date shortcuts: `YYYY-MM-DD`, `today`, `tomorrow`, `+Nd`, `none`. `note <id> "text"` adds a comment.

## Mandatory workflow when editing the JSON by hand

1. **Read** `tasks.json` immediately before editing (the user or another agent may have changed something).
2. **Make surgical edits**: change only the requested task (use Edit, do not rewrite the whole file).
   Rewriting everything wipes out concurrent changes.
3. **Validate**: run `npm run validate` (from this directory). Fix until `OK` appears.
4. Confirm to the user what changed (id + title).

Never edit `public/`, `server.js` or `src/` to manage tasks. They are the app's code.

## Schema

```json
{
  "columns": ["backlog", "todo", "doing", "review", "done"],
  "priorities": ["urgent", "high", "medium", "low"],
  "tasks": [ { ...task } ]
}
```

| Field         | Required | Rule |
|---------------|----------|------|
| `id`          | yes | unique, stable string, format `t_` + 6 characters `[a-z0-9]` (e.g. `t_k3m9x2`). Never change or reuse it. |
| `title`       | yes | short, objective text, starting with a verb when possible. |
| `project`     | recommended | project name, **always the same** for the same project (lowercase, hyphen: `customer-api`). Before creating a new one, check the ones already used in the file. |
| `status`      | yes | exactly one value from `columns`. |
| `priority`    | yes | exactly one value from `priorities`. `urgent` is the most important. Default if unsure: `medium`. |
| `description` | no | markdown; use `\n` for line breaks (it is JSON). May be `""`. |
| `tags`        | no | array of short lowercase strings: `["bug", "docs"]`. |
| `acceptance`  | no | acceptance criteria: array of `{ "text": "...", "done": false }`. Verifiable conditions that define "done" (see section below). |
| `checklist`   | no | array of `{ "text": "...", "done": false }`. |
| `comments`    | no | comments: array of `{ "id", "text", "at", "by" }` (`by`: `user`/`agent`). **Do not edit by hand**: use `note <id> "text"`; the UI shows them under "Comments and activity". |
| `activity`    | no | automatic trail of changes (`{ "at", "by", "text" }`, max 50). Written by the CLI/UI on `move`, `edit`, `accept`, `check`; do not write by hand. |
| `due`         | no | `YYYY-MM-DD`. **Omit the field** if there is no due date (do not use `null` or `""`). |
| `createdAt`   | yes | ISO 8601 UTC, e.g. `2026-12-15T12:00:00.000Z`. Set on creation, never changes. |
| `updatedAt`   | yes | ISO 8601 UTC. **Update it whenever you change the task.** |

Get the current time in UTC (do not make it up): `node -e "console.log(new Date().toISOString())"`.

## Recipes

**Create a task**: append an object to the end of the `tasks` array. Generate the id with
`node -e "console.log('t_'+Math.random().toString(36).slice(2,8))"` and check it does not exist in the file.
```json
{
  "id": "t_k3m9x2",
  "title": "Fix timeout on the orders endpoint",
  "project": "customer-api",
  "status": "todo",
  "priority": "high",
  "description": "Context and definition of done.",
  "tags": ["bug"],
  "checklist": [{ "text": "Reproduce", "done": false }],
  "due": "2026-12-20",
  "createdAt": "2026-12-15T12:00:00.000Z",
  "updatedAt": "2026-12-15T12:00:00.000Z"
}
```
With no priority or column given: `priority: "medium"`, `status: "backlog"`.

**Move to another column**: change only `status` and `updatedAt`. When finished, use `"done"` (do not delete).

**Change priority / due date / title**: change the field and `updatedAt`.

**Check off a checklist item**: set the item's `done` to `true` and update `updatedAt`.
When all items are complete, **do not move the task yourself**; suggest it to the user.

**Archive** (saves context): tasks that no longer need to appear leave `tasks.json` and go to
`archive.json`, shown in the UI's "Archived" column. **Do not move by hand**; use the command, which
does the transfer safely:
```
npm run archive -- t_abc123 t_def456        # archives specific tasks
npm run archive -- --done                   # archives all tasks with status "done"
npm run archive -- --list [project]         # searches the archive (one line per task)
npm run archive -- --restore t_abc123 todo  # puts it back on the board (default status: backlog)
```
Archive on your own initiative only if the user asks. If `tasks.json` is large and the user
authorizes it, suggest `--done`.

**Delete**: only if the user explicitly asks. Prefer moving to `done` and then archiving.

**Order**: the position in the array defines the order of the cards within the column (the UI may reorder by
priority when displaying, without changing the file). To prioritize visually, change `priority`.

## Acceptance criteria (`acceptance`): how to know you are done

If the task has `acceptance`, it is **only done when all criteria are met**.
`checklist` items are execution steps; `acceptance` items are the conditions for "done".

1. **Before starting**, run `show <id>` and read the criteria. If they are vague or not verifiable, ask the user to clarify (or propose better criteria with `accept <id> add "..."`).
2. **When you finish the work, really verify each criterion** (run the tests, execute the command, check the result). Only then mark it: `accept <id> done <n>`. Never mark by assumption.
3. **If a criterion fails or cannot be verified**, leave it pending, record the reason with `note <id> "..."` and warn the user. Do not move the task forward.
4. **All met**: move to `review` (`move <id> review`) and summarize to the user what was verified. `done` is the user's decision; moving to `done` with pending criteria produces a warning.
5. **Creating tasks**: when the goal is clear, include criteria with `--accept "..."` (repeatable). Write them as verifiable facts ("the endpoint returns 200 with a valid token"), not intentions ("improve login").

Without `acceptance`, use normal judgment and ask the user for confirmation before considering it finished.

## Details folder (`details/<id>/`): context that does not fit on the card

`tasks.json` holds only the **summary** of each task (title, status, priority, criteria...). When the
task needs context, a plan, decisions, research or attachments, these go in a folder of their own:

```
details/
  t_ab12cd/            <- one folder per task, name = task id
    TASK.md            <- MAIN FILE: what an agent reads first
    plan.md            <- (optional) any other supporting file
    research/api-x.md  <- (optional) subfolders are allowed
    attachments/error.log
  _archived/           <- folders of archived tasks (moved automatically)
    t_zz99yy/
```

The UI (task modal) renders Markdown in the description and in the folder's `.md` files, and lets you edit `TASK.md`
and other text files with the "✎ Edit" button. Write in simple Markdown (headings, lists, `code`, tables, links).
If the file changes while the user is editing, the UI refuses to save and preserves their text: avoid rewriting
the whole `TASK.md`; prefer `detail append`/`log`.

### Role of each thing (do not mix them)
| Where | What goes there |
|---|---|
| `tasks.json` (fields) | summary and state: `title`, `status`, `priority`, `due`, `acceptance`, `checklist`. **Source of truth for state.** |
| `details/<id>/TASK.md` | the task's "briefing": context, objective, plan, decisions, result and progress log. Short, useful text. |
| other files in the folder | bulky or raw material: research, drafts, logs, command output, code snippets, attachments. |

**Golden rules**
1. **Do not duplicate** state in `TASK.md` (status, priority, due date, criteria): it would go stale. To change those fields use `move`/`edit`/`accept`.
2. **`TASK.md` is read whole by agents, so keep it lean** (ideally < 150 lines). If a topic grows, move it to another file and leave a line in the `## Files` index of `TASK.md` explaining what it is and when to read it.
3. **Never store secrets** (passwords, tokens, keys, personal data) in `details/`. Put the *name* of the secret/where it is, not the value.
4. **Only touch `details/<id>/` of the task you are working on**, and only through the `detail` command (or, failing that, editing the files carefully inside the right folder). Do not create loose folders in `details/`.
5. File names: lowercase, with hyphens, no spaces (`migration-plan.md`, `research/oauth-flows.md`). Preferred format: Markdown.

### `TASK.md`: sections and how to fill them in
`detail init` generates this template (the task's title and description already go into *Context*):

| Section | Content |
|---|---|
| `## Context` | why the task exists; background, links, constraints, what has already been tried. |
| `## Objective` | what must be delivered, in a few lines (the verifiable "done" lives in `acceptance`). |
| `## Plan` | approach, steps, files/modules involved, risks. Update it if the plan changes. |
| `## Files` | index of the other files in the folder: `` `name.md`: what it is for ``. Keep it up to date. |
| `## Decisions` | one line per decision: what was decided **and why**. |
| `## Result` | fill in **when finished**: what was done, how each criterion was verified, pending items. |
| `## Progress log` | final section; `detail log` appends dated lines here. |

Files created earlier with the old Portuguese headings (`Contexto`, `Objetivo`, `Plano`, `Arquivos`, `Decisões`, `Resultado`, `Log de progresso`) keep working.

### Recommended workflow
1. **When picking up a task**: `show <id>` (check for a `details:` line or the `+D` marker in `list`). If there is one, `detail show <id>` and read `TASK.md` **before acting**. Read other files (`detail show <id> file`) only if `TASK.md` indicates they are needed for your work.
2. **If the task is complex and has no folder**: `detail init <id>`, fill in *Context*, *Objective* and *Plan* (`detail write`/`append`). Simple tasks do not need a folder: do not create one by reflex.
3. **During the work**: record milestones with `detail log <id> "..."` (what you did, what you found, blockers). Keep raw material in files of their own and index them in `TASK.md`.
4. **When finished**: fill in `## Result` (done, verification of each criterion, pending items), mark `accept`, and `move <id> review`.
5. **Archiving the task** moves the folder along to `details/_archived/<id>/`; **restoring** brings it back. `delete` keeps the folder (warning shown) and `validate` reports orphan folders.

### Commands
```
detail list                                   # tasks that have a details folder
detail init <id> [--force]                    # creates details/<id>/TASK.md (--force recreates only TASK.md)
detail show <id> [file]                       # prints TASK.md (or the given file)
detail ls <id>                                # files in the folder and sizes
detail path <id> [file]                       # absolute path, to open/edit with other tools
detail write <id> [file] --text "..."         # creates/overwrites (default: TASK.md). Also: --stdin | --from-file <source>
detail append <id> [file] --text "..."        # appends to the end. Also: --stdin | --from-file; --stamp prefixes date/time
detail log <id> "text"                        # shortcut: appends "- [date time UTC] text" to the end of TASK.md
detail rm <id> [file] --yes                   # deletes a file (without a file: the whole folder)
add "Title" ... --detail                      # creates the task already with the details folder
```
- `\n` inside `--text` becomes a line break. For large texts or ones with quotes, use `--stdin` or `--from-file`.
- `write` **overwrites** the whole file; to avoid losing content, prefer `append`/`log`, or read (`detail show`) before rewriting.
- `--from-file` in `write` copies the file byte for byte (works for images and attachments).
- Paths must be relative to the task folder; the command rejects `..` and absolute paths.
- Editing directly with other tools is also valid: get the path with `detail path <id>` and edit the files inside it.

### Full example
```
node scripts/kanban.js detail init abc123
node scripts/kanban.js detail append abc123 --text "## Notes\nThe error only happens with expired tokens."
node scripts/kanban.js detail write abc123 research/jwt.md --stdin < jwt.md
node scripts/kanban.js detail append abc123 --text "- \`research/jwt.md\`: comparison of JWT libraries (read before choosing)"
node scripts/kanban.js detail log abc123 "Reproduced the bug in staging; cause: server clock behind"
```

## Common mistakes (avoid)

- Extra or missing commas, single quotes, comments: JSON does not accept them. The server ignores a broken file and the UI shows an error.
- `status` or `priority` with an invented value (`"in progress"`, `"p1"`): the task disappears from the board.
- Forgetting to update `updatedAt`, or reusing an `id`.
- `due` in the format `15/12/2026`: use `2026-12-15`.
- Creating variations of the same project (`Customer API`, `customer_api`, `customer-api`).
- Rewriting the whole file based on an old read.

## Working on a project

When the user asks for something like "take the next task from project X": list the tasks with
`project: "X"` in `todo`, pick the one with the highest priority (`urgent` > `high` > `medium` > `low`;
ties broken by the nearest `due`), move it to `doing` and update `updatedAt` before starting.
When finished, move it to `review` (or `done`, if the user said no review is needed).
