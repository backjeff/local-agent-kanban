---
description: Gerencia o kanban (ex.: /kanban next, /kanban add "título" --project x, /kanban list --open)
argument-hint: <comando> [args]  (vazio = lista tarefas abertas)
allowed-tools: Bash(node:*)
---

Use a skill `kanban` para executar o pedido abaixo no kanban do usuário.
Se estiver vazio, rode `list --open` e resuma por projeto e prioridade.

Pedido: $ARGUMENTS
