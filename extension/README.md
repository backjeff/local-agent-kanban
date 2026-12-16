# Kanban local

Quadro kanban dentro do VS Code, guardado em `tasks.json` (sem servidor, sem conta).
O mesmo arquivo é usado pelo plugin do Claude Code, então o agente e o quadro ficam sincronizados.

- **Painel lateral**: ícone "Kanban" na barra de atividades (layout compacto, colunas recolhíveis).
  Para deixá-lo na barra lateral secundária (direita), arraste o ícone/título da view para lá;
  o VS Code lembra a posição.
- **Aba do editor**: comando "Kanban: Abrir quadro" (layout em colunas).
- Clique em "Kanban" na barra de status: abre o painel lateral ou a aba (`kanban.statusBarOpens`).
- "Kanban: Conectar ao Claude Code": instala o plugin empacotado nesta extensão.
- Configuração: `kanban.scope` (`auto` | `global` | `workspace`), `kanban.dataDir`, `kanban.statusBarOpens`.
