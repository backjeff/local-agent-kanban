// Validation of the tasks.json document. Returns a list of messages (empty = valid).
function validateDoc(d) {
  const errors = [];
  const err = (m) => errors.push(m);

  if (!d || typeof d !== 'object') return ['invalid document'];
  for (const k of ['columns', 'priorities', 'tasks'])
    if (!Array.isArray(d[k])) err(`"${k}" must be an array`);
  if (errors.length) return errors;

  const ids = new Set();
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
  d.tasks.forEach((t, i) => {
    const w = `tasks[${i}]${t && t.id ? ` (${t.id})` : ''}`;
    if (!t || typeof t !== 'object') return err(`${w}: is not an object`);
    if (!t.id || typeof t.id !== 'string') err(`${w}: missing "id"`);
    else if (ids.has(t.id)) err(`${w}: duplicate id`);
    else ids.add(t.id);
    if (!t.title || typeof t.title !== 'string') err(`${w}: missing "title"`);
    if (!d.columns.includes(t.status)) err(`${w}: status "${t.status}" does not exist in columns`);
    if (!d.priorities.includes(t.priority)) err(`${w}: priority "${t.priority}" does not exist in priorities`);
    if (t.due !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(t.due)) err(`${w}: due must be YYYY-MM-DD`);
    if (t.tags !== undefined && !(Array.isArray(t.tags) && t.tags.every((x) => typeof x === 'string')))
      err(`${w}: tags must be an array of strings`);
    for (const f of ['checklist', 'acceptance'])
      if (t[f] !== undefined &&
        !(Array.isArray(t[f]) && t[f].every((c) => c && typeof c.text === 'string' && typeof c.done === 'boolean')))
        err(`${w}: ${f} must be an array of {text:string, done:boolean}`);
    if (t.comments !== undefined &&
      !(Array.isArray(t.comments) && t.comments.every((c) => c && typeof c.text === 'string' && typeof c.at === 'string')))
      err(`${w}: comments must be an array of {id, text:string, at:string, by}`);
    if (t.activity !== undefined &&
      !(Array.isArray(t.activity) && t.activity.every((a) => a && typeof a.text === 'string' && typeof a.at === 'string')))
      err(`${w}: activity must be an array of {at:string, by, text:string}`);
    for (const f of ['createdAt', 'updatedAt'])
      if (!iso.test(t[f] || '')) err(`${w}: "${f}" must be ISO 8601 UTC (e.g. 2026-12-15T12:00:00.000Z)`);
  });
  return errors;
}

module.exports = { validateDoc };
