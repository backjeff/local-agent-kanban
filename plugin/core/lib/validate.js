// Validação do documento tasks.json. Retorna uma lista de mensagens (vazia = válido).
function validateDoc(d) {
  const errors = [];
  const err = (m) => errors.push(m);

  if (!d || typeof d !== 'object') return ['documento inválido'];
  for (const k of ['columns', 'priorities', 'tasks'])
    if (!Array.isArray(d[k])) err(`"${k}" deve ser um array`);
  if (errors.length) return errors;

  const ids = new Set();
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
  d.tasks.forEach((t, i) => {
    const w = `tasks[${i}]${t && t.id ? ` (${t.id})` : ''}`;
    if (!t || typeof t !== 'object') return err(`${w}: não é um objeto`);
    if (!t.id || typeof t.id !== 'string') err(`${w}: falta "id"`);
    else if (ids.has(t.id)) err(`${w}: id duplicado`);
    else ids.add(t.id);
    if (!t.title || typeof t.title !== 'string') err(`${w}: falta "title"`);
    if (!d.columns.includes(t.status)) err(`${w}: status "${t.status}" não existe em columns`);
    if (!d.priorities.includes(t.priority)) err(`${w}: priority "${t.priority}" não existe em priorities`);
    if (t.due !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(t.due)) err(`${w}: due deve ser YYYY-MM-DD`);
    if (t.tags !== undefined && !(Array.isArray(t.tags) && t.tags.every((x) => typeof x === 'string')))
      err(`${w}: tags deve ser array de strings`);
    for (const f of ['checklist', 'acceptance'])
      if (t[f] !== undefined &&
        !(Array.isArray(t[f]) && t[f].every((c) => c && typeof c.text === 'string' && typeof c.done === 'boolean')))
        err(`${w}: ${f} deve ser array de {text:string, done:boolean}`);
    if (t.comments !== undefined &&
      !(Array.isArray(t.comments) && t.comments.every((c) => c && typeof c.text === 'string' && typeof c.at === 'string')))
      err(`${w}: comments deve ser array de {id, text:string, at:string, by}`);
    if (t.activity !== undefined &&
      !(Array.isArray(t.activity) && t.activity.every((a) => a && typeof a.text === 'string' && typeof a.at === 'string')))
      err(`${w}: activity deve ser array de {at:string, by, text:string}`);
    for (const f of ['createdAt', 'updatedAt'])
      if (!iso.test(t[f] || '')) err(`${w}: "${f}" deve ser ISO 8601 UTC (ex.: 2026-12-15T12:00:00.000Z)`);
  });
  return errors;
}

module.exports = { validateDoc };
