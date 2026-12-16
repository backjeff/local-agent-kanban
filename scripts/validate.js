// Valida tasks.json e archive.json. Uso: npm run validate  (sai com código 1 se houver erros)
const fs = require('fs');
const path = require('path');
const { validateDoc } = require('../lib/validate');

const ROOT = require('../lib/paths').DATA_DIR;
let d;
try {
  d = JSON.parse(fs.readFileSync(path.join(ROOT, 'tasks.json'), 'utf8'));
} catch (e) {
  console.error('JSON inválido: ' + e.message);
  process.exit(1);
}

const errors = validateDoc(d);

// archive.json: legível, sem ids repetidos e sem colidir com tasks.json
let archived = 0;
if (!errors.length) {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(ROOT, 'archive.json'), 'utf8'));
    if (!Array.isArray(a.tasks)) errors.push('archive.json: "tasks" deve ser um array');
    else {
      const seen = new Set();
      a.tasks.forEach((t, i) => {
        const w = `archive.json tasks[${i}]${t && t.id ? ` (${t.id})` : ''}`;
        if (!t || !t.id || !t.title) return errors.push(`${w}: falta id ou title`);
        if (seen.has(t.id)) errors.push(`${w}: id duplicado no arquivo`);
        seen.add(t.id);
        if (d.tasks.some((x) => x.id === t.id)) errors.push(`${w}: id também existe em tasks.json`);
      });
      archived = a.tasks.length;
    }
  } catch (e) {
    if (e.code !== 'ENOENT') errors.push('archive.json inválido: ' + e.message);
  }
}

// details/: pastas sem tarefa correspondente, ou na área errada (ativa x arquivada). Só avisa.
const warnings = [];
try {
  const det = require('../lib/details');
  const active = new Set(d.tasks.map((t) => t.id));
  let archivedIds = new Set();
  try { archivedIds = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'archive.json'), 'utf8')).tasks.map((t) => t.id)); } catch {}
  for (const [id, v] of Object.entries(det.index().ids)) {
    if (!active.has(id) && !archivedIds.has(id)) warnings.push(`details/${v.archived ? '_archived/' : ''}${id}: pasta sem tarefa correspondente (apague com: detail rm ${id} --yes)`);
    else if (active.has(id) && v.archived) warnings.push(`details/_archived/${id}: tarefa está ativa; a pasta deveria estar em details/${id}`);
    else if (archivedIds.has(id) && !v.archived) warnings.push(`details/${id}: tarefa está arquivada; a pasta deveria estar em details/_archived/${id}`);
    else if (!v.files.includes(det.MAIN)) warnings.push(`details/${id}: falta o TASK.md (crie com: detail init ${id})`);
  }
} catch (e) { /* sem pasta details/: nada a checar */ }
warnings.forEach((w) => console.warn('Aviso: ' + w));

if (errors.length) {
  console.error(`${errors.length} problema(s):\n- ` + errors.join('\n- '));
  process.exit(1);
}
console.log(`OK: ${d.tasks.length} tarefas válidas (${archived} no arquivo).`);
