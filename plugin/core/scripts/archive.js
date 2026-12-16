// Arquivar / restaurar tarefas sem precisar ler archive.json inteiro.
//   npm run archive -- t_abc123 t_def456      arquiva essas tarefas
//   npm run archive -- --done                 arquiva todas as tarefas com status "done"
//   npm run archive -- --restore t_abc123 [status]   volta ao quadro (padrão: backlog)
//   npm run archive -- --list [projeto]       lista o arquivo (uma linha por tarefa)
const { archiveTasks, restoreTask, idsWithStatus, readArchive } = require('../lib/archive');

const args = process.argv.slice(2);
const fail = (m) => { console.error(m); process.exit(1); };

try {
  if (!args.length) fail('Uso: npm run archive -- <id...> | --done | --restore <id> [status] | --list [projeto]');

  if (args[0] === '--list') {
    const project = args[1];
    const rows = readArchive().tasks.filter((t) => !project || t.project === project);
    rows.sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
    for (const t of rows)
      console.log(`${t.id}\t${(t.archivedAt || '').slice(0, 10)}\t${t.project || '-'}\t${t.priority}\t${t.title}`);
    console.log(`(${rows.length} tarefas arquivadas)`);
  } else if (args[0] === '--restore') {
    if (!args[1]) fail('Informe o id: --restore <id> [status]');
    restoreTask(args[1], args[2] || 'backlog');
    console.log(`Restaurada: ${args[1]} -> ${args[2] || 'backlog'}`);
  } else {
    const ids = args[0] === '--done' ? idsWithStatus('done') : args;
    const moved = archiveTasks(ids);
    const missing = ids.filter((i) => !moved.includes(i));
    console.log(`Arquivadas: ${moved.length}${moved.length ? ' (' + moved.join(', ') + ')' : ''}`);
    if (missing.length) fail(`Não encontradas em tasks.json: ${missing.join(', ')}`);
  }
} catch (e) {
  fail('Erro: ' + e.message);
}
