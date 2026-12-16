---
name: kanban
description: Gerencia o kanban pessoal do usuário (tarefas de vários projetos, com prioridade). Use quando o usuário pedir para criar/adicionar uma task ou tarefa no kanban, listar o que tem pra fazer, ver ou mover uma tarefa, mudar prioridade ou prazo, marcar item de checklist, arquivar ou restaurar, ou "pegar a próxima tarefa". Frases típicas: "crie essa task no meu kanban", "anota isso no kanban", "o que tenho pra hoje", "move a tarefa X para doing", "arquiva as concluídas".
---

# Kanban pessoal

Os dados ficam numa pasta resolvida automaticamente (`KANBAN_DATA` > `.kanban/` do workspace > `~/.kanban`). A fonte da verdade é `tasks.json` e tudo se faz pelo CLI abaixo. Na primeira vez (ou se der "tasks.json inválido/ENOENT"), rode `init`; `where` mostra a pasta ativa.
**Nunca edite `tasks.json` nem `archive.json` à mão e não leia `archive.json`** (é grande e fora do contexto de propósito).

```
node "${CLAUDE_PLUGIN_ROOT}/core/scripts/kanban.js" <comando> [opções]
```
(Use aspas duplas nos textos. `\n` dentro do texto vira quebra de linha. Ids funcionam sem o prefixo `t_`.)

## Comandos

| Quero | Comando |
|---|---|
| Criar | `add "Título" --project P --priority high --due +7d --desc "contexto" --tags a,b --check "passo 1" --check "passo 2"` |
| Listar | `list [--project P] [--status doing,todo] [--priority urgent,high] [--tag T] [--search Q] [--open] [--overdue] [--due-before D] [--limit N] [--json]` |
| Ver uma | `show <id>` (também acha arquivadas) |
| Próxima | `next [--project P] [--start]` (maior prioridade, desempate por prazo; `--start` move para doing) |
| Projetos | `projects` |
| Mover | `move <id> <status>` |
| Editar | `edit <id> [--title T] [--project P\|none] [--status S] [--priority P] [--due D\|none] [--desc "t"] [--tags a,b] [--add-tags a,b] [--rm-tags a,b]` |
| Registrar progresso | `note <id> "texto"` (acrescenta um comentário datado, visível em "Comentários" na UI) |
| Critérios de aceite | `add ... --accept "critério verificável"` (repetível) / `accept <id> add "texto"` / `done <n>` / `undo <n>` / `rm <n>` |
| Checklist (passos) | `check <id> add "texto"` / `done <n>` / `undo <n>` / `rm <n>` (n a partir de 1) |
| Detalhes da tarefa (`details/<id>/TASK.md`) | `detail init <id>` / `show <id> [arquivo]` / `ls <id>` / `path <id> [arquivo]` / `write <id> [arquivo] --text\|--stdin\|--from-file` / `append <id> [arquivo] --text\|--stdin\|--from-file [--stamp]` / `log <id> "texto"` / `rm <id> [arquivo] --yes` / `list`; `add ... --detail` |
| Arquivar | `archive <id...>` ou `archive --done` |
| Buscar no arquivo | `archived [projeto]` (uma linha por tarefa) |
| Restaurar | `restore <id> [status]` |
| Excluir | `delete <id> --yes` (só se o usuário pedir; prefira arquivar) |
| Validar | `validate` |
| Ajuda | `help` |

Valores: status `backlog | todo | doing | review | done`; prioridade `urgent | high | medium | low`;
prazo `YYYY-MM-DD`, `today`, `tomorrow` ou `+Nd`. Padrões ao criar: status `backlog`, prioridade `medium`.

## Como agir

- **Criar a partir da conversa**: escreva um título curto começando com verbo e, se houver contexto útil
  (erro, link, decisão), ponha em `--desc` para quem pegar a tarefa depois. Não faça perguntas
  desnecessárias: use os padrões. Pergunte só se o projeto for realmente ambíguo.
- **Projeto**: rode `projects` para reutilizar o nome exato de um existente (o CLI recusa variações como
  `API Clientes` vs `api-clientes`). Se estiver numa pasta de projeto, o nome dela é um bom palpite.
- **Depois de alterar**, informe ao usuário em uma linha o id, o título e o que mudou.
- **Critérios de aceite definem "pronto"**: ao pegar uma tarefa, rode `show <id>` e leia o `acceptance`.
  Ao terminar, **verifique cada critério de verdade** (testes, execução, conferência) e só então
  `accept <id> done <n>`; nunca marque por suposição. Se algum falhar ou não puder ser verificado, deixe
  pendente, registre com `note` e avise o usuário. Com todos atendidos, `move <id> review` e resuma o que foi
  verificado. Ao criar tarefas com objetivo claro, inclua critérios com `--accept` (fatos verificáveis,
  ex.: "o endpoint retorna 200 com token válido"; não "melhorar login").
- **Pasta de detalhes** (`<pasta de dados>/details/<id>/` (veja `where`)): o `tasks.json` guarda só o resumo
  e estado; o contexto, plano, decisões e anexos de uma tarefa ficam em `details/<id>/`, onde
  **`TASK.md` é o arquivo principal** e pode haver outros (`plano.md`, `pesquisa/x.md`, `anexos/...`).
  - `list` mostra `+D` nas tarefas que têm pasta; `show <id>` exibe a linha `detalhes:`.
  - **Ao pegar uma tarefa com detalhes, rode `detail show <id>` e leia o `TASK.md` antes de agir.** Leia os
    outros arquivos só se o `TASK.md` (seção `## Arquivos`) disser que são necessários.
  - Tarefa complexa sem pasta: `detail init <id>` e preencha Contexto, Objetivo e Plano. Tarefa simples
    não precisa de pasta; não crie por reflexo. Ao criar uma tarefa que já se sabe complexa: `add ... --detail`.
  - Durante o trabalho: `detail log <id> "o que fez/descobriu/bloqueio"`. Ao terminar: preencha `## Resultado`
    (o que foi feito, como cada critério foi verificado, pendências) com `detail append`.
  - **Não duplique no TASK.md o que é estado** (status, prioridade, prazo, critérios): isso vive no
    `tasks.json`. Mantenha o TASK.md enxuto (< ~150 linhas); material volumoso vai em outros arquivos da
    pasta, indexados na seção `## Arquivos`. **Nunca grave segredos** (senhas, tokens) em `details/`.
  - `detail write` sobrescreve o arquivo inteiro: prefira `append`/`log` ou leia antes. Para textos
    longos use `--stdin` ou `--from-file`. Edite só a pasta da tarefa em que está trabalhando.
  - Arquivar a tarefa leva a pasta junto (`details/_archived/<id>/`); restaurar traz de volta.
  - Regras completas, modelo do TASK.md e exemplos: `AGENTS.md`, seção "Pasta de detalhes".
- **Não mova para `done` sozinho** (nem quando o checklist ou os critérios terminarem): `done` é do usuário.
- **Pegar a próxima tarefa**: `next --project X --start`, trabalhe nela e, ao terminar, `move <id> review`
  (ou `done` se o usuário disse que não precisa de revisão); use `note` para registrar o que foi feito.
- Exclusão e arquivamento em massa (`archive --done`) só quando o usuário pedir.
- Em caso de erro, o CLI explica as opções válidas; corrija e repita. Em dúvida: `validate`.

A interface visual (opcional) é a extensão do VS Code do kanban (aba "Kanban"); ela atualiza sozinha quando o CLI altera os arquivos.
