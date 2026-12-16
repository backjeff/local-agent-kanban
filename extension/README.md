# Kanban local

Um quadro kanban dentro do VS Code, guardado num arquivo `tasks.json` na sua máquina.
Sem servidor, sem conta, sem nuvem. O mesmo arquivo é usado pelo plugin do Claude Code, então
o agente cria e move tarefas e o quadro atualiza sozinho.

## Como usar
- **Painel lateral:** clique no ícone "Kanban" na barra de atividades. O layout é compacto, com colunas recolhíveis.
  Para deixá-lo na barra lateral secundária (direita), arraste o ícone ou o título da view para lá.
- **Aba do editor:** comando **Kanban: Abrir quadro**, com colunas lado a lado.
- **Barra de status:** o item "Kanban N" mostra quantas tarefas estão em andamento; o clique abre o painel
  (ou a aba, com `kanban.statusBarOpens`).
- **Claude Code:** comando **Kanban: Conectar ao Claude Code** instala o plugin empacotado
  (skill `kanban` e comando `/kanban`). Requer o `claude` no PATH.

## Onde ficam os dados
| Configuração | Efeito |
|---|---|
| `kanban.scope = auto` (padrão) | usa `.kanban/` do workspace se existir; senão `~/.kanban` |
| `kanban.scope = global` | sempre `~/.kanban` |
| `kanban.scope = workspace` | sempre `<workspace>/.kanban` (pode ir para o git) |
| `kanban.dataDir` | caminho absoluto; ignora `scope` |

Se a pasta ainda não tem quadro, a extensão pergunta antes de criar. Mudar a configuração pede para recarregar a janela.

## Privacidade
Tudo é local. A extensão não faz requisições de rede nem envia telemetria.

## Limitações
- O plugin do Claude Code não enxerga `kanban.dataDir`; ele usa `KANBAN_DATA`, `.kanban/` ou `~/.kanban`.
- Depois de atualizar a extensão, rode "Conectar ao Claude Code" de novo para atualizar o plugin.
