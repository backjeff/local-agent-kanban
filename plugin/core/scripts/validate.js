// Validates tasks.json and archive.json. Usage: npm run validate  (exits with code 1 on errors)
const fs = require('fs');
const path = require('path');
const { validateDoc } = require('../lib/validate');

const ROOT = require('../lib/paths').DATA_DIR;
let d;
try {
  d = JSON.parse(fs.readFileSync(path.join(ROOT, 'tasks.json'), 'utf8'));
} catch (e) {
  console.error('Invalid JSON: ' + e.message);
  process.exit(1);
}

const errors = validateDoc(d);

// archive.json: readable, no duplicate ids, and no collisions with tasks.json
let archived = 0;
if (!errors.length) {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(ROOT, 'archive.json'), 'utf8'));
    if (!Array.isArray(a.tasks)) errors.push('archive.json: "tasks" must be an array');
    else {
      const seen = new Set();
      a.tasks.forEach((t, i) => {
        const w = `archive.json tasks[${i}]${t && t.id ? ` (${t.id})` : ''}`;
        if (!t || !t.id || !t.title) return errors.push(`${w}: missing id or title`);
        if (seen.has(t.id)) errors.push(`${w}: duplicate id in the archive`);
        seen.add(t.id);
        if (d.tasks.some((x) => x.id === t.id)) errors.push(`${w}: id also exists in tasks.json`);
      });
      archived = a.tasks.length;
    }
  } catch (e) {
    if (e.code !== 'ENOENT') errors.push('archive.json is invalid: ' + e.message);
  }
}

// details/: folders with no matching task, or in the wrong area (active vs archived). Warns only.
const warnings = [];
try {
  const det = require('../lib/details');
  const active = new Set(d.tasks.map((t) => t.id));
  let archivedIds = new Set();
  try { archivedIds = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'archive.json'), 'utf8')).tasks.map((t) => t.id)); } catch {}
  for (const [id, v] of Object.entries(det.index().ids)) {
    if (!active.has(id) && !archivedIds.has(id)) warnings.push(`details/${v.archived ? '_archived/' : ''}${id}: folder has no matching task (delete with: detail rm ${id} --yes)`);
    else if (active.has(id) && v.archived) warnings.push(`details/_archived/${id}: task is active; the folder should be in details/${id}`);
    else if (archivedIds.has(id) && !v.archived) warnings.push(`details/${id}: task is archived; the folder should be in details/_archived/${id}`);
    else if (!v.files.includes(det.MAIN)) warnings.push(`details/${id}: TASK.md is missing (create it with: detail init ${id})`);
  }
} catch (e) { /* no details/ folder: nothing to check */ }
warnings.forEach((w) => console.warn('Warning: ' + w));

if (errors.length) {
  console.error(`${errors.length} problem(s):\n- ` + errors.join('\n- '));
  process.exit(1);
}
console.log(`OK: ${d.tasks.length} valid tasks (${archived} in the archive).`);
