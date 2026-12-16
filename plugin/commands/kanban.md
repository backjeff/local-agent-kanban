---
description: Manages the kanban (e.g. /kanban next, /kanban add "title" --project x, /kanban list --open)
argument-hint: <command> [args]  (empty = list open tasks)
allowed-tools: Bash(node:*)
---

Use the `kanban` skill to carry out the request below on the user's kanban.
If it is empty, run `list --open` and summarize by project and priority.

Request: $ARGUMENTS
