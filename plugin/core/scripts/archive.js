// Archive / restore tasks without having to read all of archive.json.
//   npm run archive -- t_abc123 t_def456      archives these tasks
//   npm run archive -- --done                 archives every task with status "done"
//   npm run archive -- --restore t_abc123 [status]   returns it to the board (default: backlog)
//   npm run archive -- --list [project]       lists the archive (one line per task)
const { archiveTasks, restoreTask, idsWithStatus, readArchive } = require('../lib/archive');

const args = process.argv.slice(2);
const fail = (m) => { console.error(m); process.exit(1); };

try {
  if (!args.length) fail('Usage: npm run archive -- <id...> | --done | --restore <id> [status] | --list [project]');

  if (args[0] === '--list') {
    const project = args[1];
    const rows = readArchive().tasks.filter((t) => !project || t.project === project);
    rows.sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
    for (const t of rows)
      console.log(`${t.id}\t${(t.archivedAt || '').slice(0, 10)}\t${t.project || '-'}\t${t.priority}\t${t.title}`);
    console.log(`(${rows.length} archived tasks)`);
  } else if (args[0] === '--restore') {
    if (!args[1]) fail('Provide the id: --restore <id> [status]');
    restoreTask(args[1], args[2] || 'backlog');
    console.log(`Restored: ${args[1]} -> ${args[2] || 'backlog'}`);
  } else {
    const ids = args[0] === '--done' ? idsWithStatus('done') : args;
    const moved = archiveTasks(ids);
    const missing = ids.filter((i) => !moved.includes(i));
    console.log(`Archived: ${moved.length}${moved.length ? ' (' + moved.join(', ') + ')' : ''}`);
    if (missing.length) fail(`Not found in tasks.json: ${missing.join(', ')}`);
  }
} catch (e) {
  fail('Error: ' + e.message);
}
