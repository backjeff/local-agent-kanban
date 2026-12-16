# Instruções para agentes: kanban local

Este diretório é um kanban de tarefas de vários projetos. **A única fonte da verdade é `tasks.json`**
(na pasta de dados: `~/.kanban` por padrão; veja a ativa com `node scripts/kanban.js where`; pode ser trocada com `KANBAN_DATA` ou por um `.kanban/` no workspace). Você gerencia tarefas editando esse arquivo; a interface web
(http://localhost:3456) detecta a mudança e atualiza sozinha. Não precisa de token, API ou login.

## Não leia `archive.json` (contexto)

`archive.json` guarda tarefas antigas e pode ficar grande. **Não o abra nem o leia por padrão.**
Para procurar algo arquivado use `npm run archive -- --list [projeto]`. Nunca edite `archive.json`
manualmente e não copie tarefas dele para `tasks.json`; use `--restore`.

## Forma preferida: o CLI

Prefira `node scripts/kanban.js <comando>` (ou `npm run kanban -- <comando>`) a editar o JSON: ele gera
`id` e datas, valida status/prioridade/prazo, evita variações de nome de projeto e grava com segurança.
Cobre tudo: `add`, `list`, `show`, `next`, `projects`, `move`, `edit`, `note`, `check`, `delete`,
`accept`, `detail` (pasta de detalhes, veja a seção própria abaixo), `archive`, `archived`, `restore`,
`validate`. Rode `help` para a lista completa com opções.
Exemplos:
```
node scripts/kanban.js add "Corrigir timeout" --project api-clientes --priority high --due +3d
node scripts/kanban.js list --project api-clientes --open
node scripts/kanban.js move abc123 doing
```
Editar `tasks.json` à mão continua permitido; nesse caso siga o fluxo abaixo.

## Fluxo obrigatório ao editar o JSON à mão

1. **Leia** `tasks.json` imediatamente antes de editar (o usuário ou outro agente pode ter mudado algo).
2. **Faça edições cirúrgicas**: altere só a tarefa pedida (use Edit, não reescreva o arquivo inteiro).
   Reescrever tudo apaga mudanças concorrentes.
3. **Valide**: rode `npm run validate` (a partir deste diretório). Corrija até aparecer `OK`.
4. Confirme ao usuário o que mudou (id + título).

Nunca edite `public/`, `server.js` ou `src/` para gerenciar tarefas. Eles são o código do app.

## Schema

```json
{
  "columns": ["backlog", "todo", "doing", "review", "done"],
  "priorities": ["urgent", "high", "medium", "low"],
  "tasks": [ { ...tarefa } ]
}
```

| Campo         | Obrigatório | Regra |
|---------------|-------------|-------|
| `id`          | sim | string única e estável, formato `t_` + 6 caracteres `[a-z0-9]` (ex.: `t_k3m9x2`). Nunca mude nem reutilize. |
| `title`       | sim | texto curto e objetivo, começando com verbo quando possível. |
| `project`     | recomendado | nome do projeto, **sempre igual** para o mesmo projeto (minúsculas, hífen: `api-clientes`). Antes de criar um novo, veja os já usados no arquivo. |
| `status`      | sim | exatamente um valor de `columns`. |
| `priority`    | sim | exatamente um valor de `priorities`. `urgent` é o mais importante. Padrão se não souber: `medium`. |
| `description` | não | markdown; use `\n` para quebras de linha (é JSON). Pode ser `""`. |
| `tags`        | não | array de strings curtas em minúsculas: `["bug", "docs"]`. |
| `acceptance`  | não | critérios de aceite: array de `{ "text": "...", "done": false }`. Condições verificáveis que definem "pronto" (ver seção abaixo). |
| `checklist`   | não | array de `{ "text": "...", "done": false }`. |
| `comments`    | não | comentários: array de `{ "id", "text", "at", "by" }` (`by`: `user`/`agent`). **Não edite à mão**: use `note <id> "texto"`; a UI mostra em "Comentários e atividade". |
| `activity`    | não | rastro automático de mudanças (`{ "at", "by", "text" }`, máx. 50). Gravado pelo CLI/UI em `move`, `edit`, `accept`, `check`; não escreva à mão. |
| `due`         | não | `YYYY-MM-DD`. **Omita o campo** se não houver prazo (não use `null` nem `""`). |
| `createdAt`   | sim | ISO 8601 UTC, ex.: `2026-12-15T12:00:00.000Z`. Definido na criação, nunca muda. |
| `updatedAt`   | sim | ISO 8601 UTC. **Atualize sempre que alterar a tarefa.** |

Obtenha o horário atual em UTC (não invente): `node -e "console.log(new Date().toISOString())"`.

## Receitas

**Criar tarefa**: acrescente um objeto ao fim do array `tasks`. Gere o id com
`node -e "console.log('t_'+Math.random().toString(36).slice(2,8))"` e confira que não existe no arquivo.
```json
{
  "id": "t_k3m9x2",
  "title": "Corrigir timeout no endpoint de pedidos",
  "project": "api-clientes",
  "status": "todo",
  "priority": "high",
  "description": "Contexto e critério de pronto.",
  "tags": ["bug"],
  "checklist": [{ "text": "Reproduzir", "done": false }],
  "due": "2026-12-20",
  "createdAt": "2026-12-15T12:00:00.000Z",
  "updatedAt": "2026-12-15T12:00:00.000Z"
}
```
Sem prioridade ou coluna informadas: `priority: "medium"`, `status: "backlog"`.

**Mover de coluna**: altere só `status` e `updatedAt`. Ao concluir, use `"done"` (não apague).

**Mudar prioridade / prazo / título**: altere o campo e `updatedAt`.

**Marcar item de checklist**: troque `done` para `true` do item e atualize `updatedAt`.
Quando todos os itens estiverem concluídos, **não mova a tarefa sozinho**; sugira ao usuário.

**Arquivar** (economiza contexto): tarefas que não precisam mais aparecer saem de `tasks.json` e vão
para `archive.json`, mostrado na coluna "Arquivados" da UI. **Não mova à mão**; use o comando, que
faz a transferência com segurança:
```
npm run archive -- t_abc123 t_def456        # arquiva tarefas específicas
npm run archive -- --done                   # arquiva todas as tarefas com status "done"
npm run archive -- --list [projeto]         # busca no arquivo (uma linha por tarefa)
npm run archive -- --restore t_abc123 todo  # devolve ao quadro (status padrão: backlog)
```
Arquive por iniciativa própria só se o usuário pedir. Se `tasks.json` estiver grande e o usuário
autorizar, sugira `--done`.

**Excluir**: só se o usuário pedir explicitamente. Prefira mover para `done` e depois arquivar.

**Ordem**: a posição no array define a ordem dos cards dentro da coluna (a UI pode reordenar por
prioridade na exibição, sem alterar o arquivo). Para priorizar visualmente, mude `priority`.

## Critérios de aceite (`acceptance`): como saber se terminou

Se a tarefa tem `acceptance`, ela **só está pronta quando todos os critérios forem atendidos**.
`checklist` são passos de execução; `acceptance` são as condições de "pronto".

1. **Antes de começar**, rode `show <id>` e leia os critérios. Se estiverem vagos ou não verificáveis, peça ao usuário para esclarecer (ou proponha critérios melhores com `accept <id> add "..."`).
2. **Ao terminar o trabalho, verifique cada critério de verdade** (rode os testes, execute o comando, confira o resultado). Só então marque: `accept <id> done <n>`. Nunca marque por suposição.
3. **Se um critério falhar ou não puder ser verificado**, deixe-o pendente, registre o motivo com `note <id> "..."` e avise o usuário. Não mova a tarefa para frente.
4. **Todos atendidos**: mova para `review` (`move <id> review`) e resuma ao usuário o que foi verificado. `done` é decisão do usuário; mover para `done` com critérios pendentes gera um aviso.
5. **Criando tarefas**: quando o objetivo for claro, inclua critérios com `--accept "..."` (repetível). Escreva-os como fatos verificáveis ("o endpoint retorna 200 com token válido"), não como intenções ("melhorar login").

Sem `acceptance`, siga o julgamento normal e peça confirmação ao usuário antes de considerar concluída.

## Pasta de detalhes (`details/<id>/`): contexto que não cabe no card

`tasks.json` guarda só o **resumo** de cada tarefa (título, status, prioridade, critérios...). Quando a
tarefa precisa de contexto, plano, decisões, pesquisa ou anexos, isso vai numa pasta própria:

```
details/
  t_ab12cd/            <- uma pasta por tarefa, nome = id da tarefa
    TASK.md            <- ARQUIVO PRINCIPAL: o que um agente lê primeiro
    plano.md           <- (opcional) qualquer outro arquivo de apoio
    pesquisa/api-x.md  <- (opcional) subpastas são permitidas
    anexos/erro.log
  _archived/           <- pastas das tarefas arquivadas (movidas automaticamente)
    t_zz99yy/
```

A UI (modal da tarefa) renderiza Markdown na descrição e nos arquivos `.md` da pasta, e permite editar `TASK.md`
e outros arquivos de texto pelo botão "✎ Editar". Escreva em Markdown simples (títulos, listas, `código`, tabelas, links).
Se o arquivo mudar enquanto o usuário edita, a UI recusa o salvamento e preserva o texto dele: evite reescrever
`TASK.md` inteiro; prefira `detail append`/`log`.

### Papel de cada coisa (não misture)
| Onde | O que vai lá |
|---|---|
| `tasks.json` (campos) | resumo e estado: `title`, `status`, `priority`, `due`, `acceptance`, `checklist`. **Fonte da verdade do estado.** |
| `details/<id>/TASK.md` | o "briefing" da tarefa: contexto, objetivo, plano, decisões, resultado e log de progresso. Texto curto e útil. |
| outros arquivos da pasta | material volumoso ou bruto: pesquisa, rascunhos, logs, saídas de comando, trechos de código, anexos. |

**Regras de ouro**
1. **Não duplique** estado no `TASK.md` (status, prioridade, prazo, critérios): ele ficaria desatualizado. Para mudar esses campos use `move`/`edit`/`accept`.
2. **`TASK.md` é lido inteiro por agentes, então mantenha-o enxuto** (idealmente < 150 linhas). Se um assunto cresce, mova para outro arquivo e deixe uma linha no índice `## Arquivos` do `TASK.md` explicando o que é e quando ler.
3. **Nunca grave segredos** (senhas, tokens, chaves, dados pessoais) em `details/`. Ponha o *nome* do segredo/onde ele está, não o valor.
4. **Só mexa em `details/<id>/` da tarefa em que está trabalhando**, e apenas pelo comando `detail` (ou, na falta dele, editando os arquivos com cuidado dentro da pasta correta). Não crie pastas soltas em `details/`.
5. Nomes de arquivo: minúsculos, com hífen, sem espaços (`plano-migracao.md`, `pesquisa/oauth-flows.md`). Formato preferido: Markdown.

### O `TASK.md`: seções e como preencher
O `detail init` gera este modelo (título e descrição da tarefa já entram em *Contexto*):

| Seção | Conteúdo |
|---|---|
| `## Contexto` | por que a tarefa existe; background, links, restrições, o que já foi tentado. |
| `## Objetivo` | o que deve ser entregue, em poucas linhas (o "pronto" verificável fica em `acceptance`). |
| `## Plano` | abordagem, passos, arquivos/módulos envolvidos, riscos. Atualize se o plano mudar. |
| `## Arquivos` | índice dos outros arquivos da pasta: `` `nome.md`: para que serve ``. Mantenha atualizado. |
| `## Decisões` | uma linha por decisão: o que foi decidido **e por quê**. |
| `## Resultado` | preencher **ao terminar**: o que foi feito, como cada critério foi verificado, pendências. |
| `## Log de progresso` | seção final; `detail log` acrescenta linhas datadas aqui. |

### Fluxo recomendado
1. **Ao pegar uma tarefa**: `show <id>` (veja se há linha `detalhes:` ou marcador `+D` no `list`). Se houver, `detail show <id>` e leia o `TASK.md` **antes** de agir. Leia outros arquivos (`detail show <id> arquivo`) só se o `TASK.md` indicar que são necessários para o seu trabalho.
2. **Se a tarefa é complexa e não tem pasta**: `detail init <id>`, preencha *Contexto*, *Objetivo* e *Plano* (`detail write`/`append`). Tarefas simples não precisam de pasta: não crie por reflexo.
3. **Durante o trabalho**: registre marcos com `detail log <id> "..."` (o que fez, o que descobriu, bloqueios). Guarde material bruto em arquivos próprios e indexe no `TASK.md`.
4. **Ao terminar**: preencha `## Resultado` (feito, verificação de cada critério, pendências), marque `accept`, e `move <id> review`.
5. **Arquivar a tarefa** move a pasta junto para `details/_archived/<id>/`; **restaurar** traz de volta. `delete` mantém a pasta (aviso exibido) e `validate` acusa pastas órfãs.

### Comandos
```
detail list                                   # tarefas com pasta de detalhes
detail init <id> [--force]                    # cria details/<id>/TASK.md (--force recria só o TASK.md)
detail show <id> [arquivo]                    # imprime TASK.md (ou o arquivo indicado)
detail ls <id>                                # arquivos da pasta e tamanhos
detail path <id> [arquivo]                    # caminho absoluto, para abrir/editar com outras ferramentas
detail write <id> [arquivo] --text "..."      # cria/sobrescreve (padrão: TASK.md). Também: --stdin | --from-file <origem>
detail append <id> [arquivo] --text "..."     # acrescenta ao fim. Também: --stdin | --from-file; --stamp prefixa data/hora
detail log <id> "texto"                       # atalho: acrescenta "- [data hora UTC] texto" ao fim do TASK.md
detail rm <id> [arquivo] --yes                # apaga um arquivo (sem arquivo: a pasta inteira)
add "Título" ... --detail                     # cria a tarefa já com a pasta de detalhes
```
- `\n` dentro de `--text` vira quebra de linha. Para textos grandes ou com aspas, use `--stdin` ou `--from-file`.
- `write` **sobrescreve** o arquivo inteiro; para não perder conteúdo, prefira `append`/`log`, ou leia (`detail show`) antes de reescrever.
- `--from-file` em `write` copia o arquivo byte a byte (serve para imagens e anexos).
- Caminhos devem ser relativos à pasta da tarefa; o comando recusa `..` e caminhos absolutos.
- Editar direto com outras ferramentas também é válido: pegue o caminho com `detail path <id>` e edite os arquivos dentro dele.

### Exemplo completo
```
node scripts/kanban.js detail init abc123
node scripts/kanban.js detail append abc123 --text "## Notas\nO erro só ocorre com tokens expirados."
node scripts/kanban.js detail write abc123 pesquisa/jwt.md --stdin < jwt.md
node scripts/kanban.js detail append abc123 --text "- \`pesquisa/jwt.md\`: comparação de bibliotecas JWT (ler antes de escolher)"
node scripts/kanban.js detail log abc123 "Reproduzi o bug em staging; causa: relógio do servidor atrasado"
```

## Erros comuns (evite)

- Vírgula sobrando ou faltando, aspas simples, comentários: JSON não aceita. O servidor ignora arquivo quebrado e a UI mostra erro.
- `status` ou `priority` com valor inventado (`"in progress"`, `"p1"`): a tarefa some do quadro.
- Esquecer de atualizar `updatedAt`, ou reaproveitar um `id`.
- `due` em formato `15/12/2026`: use `2026-12-15`.
- Criar variações do mesmo projeto (`API Clientes`, `api_clientes`, `api-clientes`).
- Reescrever o arquivo todo com base numa leitura antiga.

## Ao trabalhar num projeto

Quando o usuário pedir algo como "pegue a próxima tarefa do projeto X": liste as tarefas com
`project: "X"` em `todo`, escolha a de maior prioridade (`urgent` > `high` > `medium` > `low`;
desempate pelo `due` mais próximo), mova para `doing` e atualize `updatedAt` antes de começar.
Ao terminar, mova para `review` (ou `done`, se o usuário disse que não precisa de revisão).
