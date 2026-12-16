let state = { rev: null, data: null };
let details = {}; // id -> { path, files, archived } (pastas details/<id>/)
let archive = []; // tarefas de archive.json (coluna virtual "Arquivados", fora de `columns`)
const ARCHIVE_COL = '__archive';
const ARCHIVE_SHOWN = 50; // limite de cards renderizados na coluna
let editingId = null;
const $ = (s) => document.querySelector(s);

const LABELS = { backlog: 'Backlog', todo: 'A fazer', doing: 'Fazendo', review: 'Revisão', done: 'Feito',
  urgent: 'Urgente', high: 'Alta', medium: 'Média', low: 'Baixa' };
const label = (k) => LABELS[k] || k;

// Classes completas (o Tailwind só gera o que aparece literalmente no código)
const PRIORITY_BAR = {
  urgent: 'border-l-red-600', high: 'border-l-orange-500',
  medium: 'border-l-yellow-500', low: 'border-l-green-600',
};
const PRIORITY_BADGE = {
  urgent: 'rounded-full px-2 py-0.5 text-[11px] font-medium bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
  high: 'rounded-full px-2 py-0.5 text-[11px] font-medium bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
  medium: 'rounded-full px-2 py-0.5 text-[11px] font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300',
  low: 'rounded-full px-2 py-0.5 text-[11px] font-medium bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300',
};

// Chip com o id da tarefa; clicar copia (data-copy é tratado no listener do board)
const idChip = (id) => `<button type="button" data-copy="${esc(id)}" title="Copiar id" class="mb-1 block rounded px-1 font-mono text-[10px] text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200">${esc(id)}</button>`;

// confirm() não funciona em webviews do VS Code; o transporte de lá define window.kanbanConfirm
const ask = async (msg) => (window.kanbanConfirm ? window.kanbanConfirm(msg) : confirm(msg));

async function copyText(value, el) {
  try {
    await navigator.clipboard.writeText(value);
  } catch (e) { // fallback para contextos sem clipboard API
    const ta = document.createElement('textarea');
    ta.value = value; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  if (!el) return;
  const old = el.textContent;
  el.textContent = 'copiado ✓';
  setTimeout(() => { if (el.isConnected) el.textContent = old; }, 900);
}

const uid =() => 't_' + Math.random().toString(36).slice(2, 8);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function showError(msg) {
  const el = $('#error');
  el.hidden = !msg;
  el.textContent = msg || '';
}

async function loadArchive() {
  try {
    const r = await fetch('/api/archive');
    const j = await r.json();
    if (r.ok) archive = j.tasks; else showError(j.error);
  } catch (e) { /* mantém o último arquivo conhecido */ }
}

async function loadDetails() {
  try {
    const r = await fetch('/api/details');
    if (r.ok) details = (await r.json()).ids;
  } catch (e) { /* mantém o último mapa conhecido */ }
}

async function load() {
  try {
    const r = await fetch('/api/tasks');
    const j = await r.json();
    if (!r.ok) { showError(j.error); return; } // mantém o último estado válido na tela
    showError('');
    state = j;
    await Promise.all([loadArchive(), loadDetails()]);
    render();
  } catch (e) { showError('Servidor indisponível'); }
}

async function post(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { showError(j.error); return false; }
    showError('');
    return true;
  } catch (e) { showError('Servidor indisponível'); return false; }
}

async function save() {
  const r = await fetch('/api/tasks', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  });
  const j = await r.json();
  if (r.status === 409) { showError('Arquivo alterado por outro processo; recarregado.'); await load(); return false; }
  if (!r.ok) { showError(j.error); return false; }
  state.rev = j.rev;
  showError('');
  render();
  return true;
}

function filtered(list = state.data.tasks) {
  const p = $('#fProject').value, tg = $('#fTag').value;
  return list.filter((t) => (!p || t.project === p) && (!tg || (t.tags || []).includes(tg)));
}

function refreshFilters() {
  const tasks = state.data.tasks;
  const fill = (sel, values, all) => {
    const cur = sel.value;
    sel.innerHTML = `<option value="">${all}</option>` + values.map((v) => `<option>${esc(v)}</option>`).join('');
    sel.value = values.includes(cur) ? cur : '';
  };
  const projects = [...new Set(tasks.map((t) => t.project).filter(Boolean))].sort();
  fill($('#fProject'), projects, 'Todos os projetos');
  fill($('#fTag'), [...new Set(tasks.flatMap((t) => t.tags || []))].sort(), 'Todas as tags');
  $('#projects').innerHTML = projects.map((p) => `<option value="${esc(p)}">`).join('');
}

// Modo compacto (painel lateral / janela estreita): colunas empilhadas e recolhíveis.
const compactMQ = matchMedia('(max-width: 560px)');
const COLLAPSE_KEY = 'kanban.collapsed';
let collapsed = new Set(['backlog', 'done', ARCHIVE_COL]); // padrão: só o que está em andamento aberto
try { const s = localStorage.getItem(COLLAPSE_KEY); if (s) collapsed = new Set(JSON.parse(s)); } catch (e) { /* sem storage */ }
const saveCollapsed = () => { try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed])); } catch (e) { /* sem storage */ } };
const colClass = (extra) => (compactMQ.matches ? `col w-full ${extra}` : `col w-72 min-w-64 flex-1 ${extra}`);
const colHead = (col) => (compactMQ.matches
  ? `data-toggle="${esc(col)}" role="button" tabindex="0" class="mx-1 mb-2 mt-1 flex cursor-pointer select-none items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"`
  : 'class="mx-1 mb-2 mt-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"');
const chevron = (col) => (compactMQ.matches ? `<span aria-hidden="true">${collapsed.has(col) ? '▸' : '▾'}</span>` : '');
const cardsHidden = (col) => (compactMQ.matches && collapsed.has(col) ? ' hidden' : '');

function render() {
  const { columns, priorities } = state.data;
  $('#board').classList.toggle('flex-col', compactMQ.matches);
  $('#board').classList.toggle('items-stretch', compactMQ.matches);
  refreshFilters();
  const visible = filtered();
  const rank = (t) => { const i = priorities.indexOf(t.priority); return i < 0 ? 99 : i; };
  const today = new Date().toISOString().slice(0, 10);

  const BADGE = 'rounded-full px-2 py-0.5 text-[11px] font-medium';
  const NEUTRAL = `${BADGE} bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300`;

  $('#board').innerHTML = columns.map((col) => {
    let items = visible.filter((t) => t.status === col);
    if ($('#fSort').checked) items = [...items].sort((a, b) => rank(a) - rank(b)); // estável
    return `<section class="${colClass('rounded-xl bg-slate-200/70 p-2 dark:bg-slate-900')}" data-col="${esc(col)}">
      <h3 ${colHead(col)}>
        <span>${chevron(col)} ${esc(label(col))}</span>
        <span class="rounded-full bg-slate-300/70 px-2 py-0.5 dark:bg-slate-700">${items.length}</span>
      </h3>
      <div class="cards flex min-h-10 flex-col gap-2${cardsHidden(col)}">${items.map((t) => {
        const cl = t.checklist || [];
        const ac = t.acceptance || [];
        const acDone = ac.filter((c) => c.done).length;
        const acBadge = acDone === ac.length
          ? `${BADGE} bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300`
          : `${BADGE} bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300`;
        const done = cl.filter((c) => c.done).length;
        const late = t.due && t.due < today && col !== 'done';
        const bar = PRIORITY_BAR[t.priority] || 'border-l-slate-400';
        return `<article class="card cursor-grab rounded-lg border-l-4 ${bar} bg-white p-2.5 shadow-sm transition hover:shadow-md active:cursor-grabbing dark:bg-slate-800" draggable="true" data-id="${esc(t.id)}">
          ${idChip(t.id)}
          <div class="mb-1.5 text-sm font-semibold leading-snug">${esc(t.title)}</div>
          <div class="flex flex-wrap items-center gap-1">
            ${t.project ? `<span class="${BADGE} bg-blue-600 text-white">${esc(t.project)}</span>` : ''}
            <span class="${PRIORITY_BADGE[t.priority] || NEUTRAL}">${esc(label(t.priority))}</span>
            ${t.due ? `<span class="${late ? `${BADGE} bg-red-600 text-white` : NEUTRAL}">${late ? '⚠ ' : ''}${esc(t.due)}</span>` : ''}
            ${details[t.id] ? `<span class="${NEUTRAL}" title="Tem pasta de detalhes (TASK.md)">📄</span>` : ''}
            ${ac.length ? `<span class="${acBadge}" title="Critérios de aceite atendidos">✔ ${acDone}/${ac.length}</span>` : ''}
            ${cl.length ? `<span class="${NEUTRAL}" title="Checklist">☑ ${done}/${cl.length}</span>` : ''}
            ${(t.tags || []).map((g) => `<span class="${NEUTRAL}">#${esc(g)}</span>`).join('')}
          </div></article>`;
      }).join('')}</div></section>`;
  }).join('') + renderArchive(BADGE, NEUTRAL);
  $('#status').textContent = `${visible.length} tarefas · ${archive.length} arquivadas`;
}

// Coluna final: tarefas arquivadas (mais recentes primeiro). Soltar um card aqui arquiva.
function renderArchive(BADGE, NEUTRAL) {
  const items = filtered(archive).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
  const cards = items.slice(0, ARCHIVE_SHOWN).map((t) => `
    <article class="card cursor-grab rounded-lg bg-white/70 p-2 opacity-80 transition hover:opacity-100 dark:bg-slate-800/70" draggable="true" data-id="${esc(t.id)}" data-archived="1" title="Arraste para uma coluna para restaurar">
      ${idChip(t.id)}
      <div class="mb-1 text-sm leading-snug text-slate-600 dark:text-slate-300">${esc(t.title)}</div>
      <div class="flex flex-wrap items-center gap-1">
        ${t.project ? `<span class="${BADGE} bg-slate-500 text-white">${esc(t.project)}</span>` : ''}
        <span class="${NEUTRAL}">📦 ${esc((t.archivedAt || '').slice(0, 10))}</span>
      </div></article>`).join('');
  const more = items.length > ARCHIVE_SHOWN
    ? `<p class="px-1 text-center text-xs text-slate-500">+${items.length - ARCHIVE_SHOWN} mais · <code>npm run archive -- --list</code></p>` : '';
  const hint = items.length ? '' : '<p class="px-1 py-3 text-center text-xs text-slate-500">Solte aqui para arquivar</p>';
  return `<section class="${colClass('rounded-xl border-2 border-dashed border-slate-300 bg-slate-200/40 p-2 dark:border-slate-700 dark:bg-slate-900/40')}" data-col="${ARCHIVE_COL}">
    <h3 ${colHead(ARCHIVE_COL)}>
      <span>${chevron(ARCHIVE_COL)} 📦 Arquivados</span>
      <span class="rounded-full bg-slate-300/70 px-2 py-0.5 dark:bg-slate-700">${items.length}</span>
    </h3>
    <div class="cards flex max-h-[70vh] min-h-10 flex-col gap-2 overflow-y-auto${cardsHidden(ARCHIVE_COL)}">${cards}${more}${hint}</div></section>`;
}

// --- drag and drop ---
let dragId = null;
let dragArchived = false;
const board = $('#board');
board.addEventListener('dragstart', (e) => {
  const c = e.target.closest('.card'); if (!c) return;
  dragId = c.dataset.id; dragArchived = c.dataset.archived === '1'; c.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
});
board.addEventListener('dragend', () => { dragId = null; render(); });
board.addEventListener('dragover', (e) => {
  const col = e.target.closest('.col'); if (!col) return;
  e.preventDefault();
  document.querySelectorAll('.col.over').forEach((c) => c !== col && c.classList.remove('over'));
  col.classList.add('over');
});
board.addEventListener('drop', async (e) => {
  const col = e.target.closest('.col'); if (!col || !dragId) return;
  e.preventDefault();
  const id = dragId, target = col.dataset.col;
  if (dragArchived) { // arquivado -> coluna do quadro = restaurar
    if (target !== ARCHIVE_COL && await post('/api/restore', { id, status: target })) await load();
    return;
  }
  if (target === ARCHIVE_COL) { // quadro -> arquivados (o servidor move de tasks.json para archive.json)
    if (await post('/api/archive', { ids: [id] })) await load();
    return;
  }
  const tasks = state.data.tasks;
  const idx = tasks.findIndex((t) => t.id === dragId);
  const [task] = tasks.splice(idx, 1);
  task.status = col.dataset.col;
  task.updatedAt = new Date().toISOString();
  // insere antes do card sobre o qual soltou (na ordem do array), senão no fim
  const over = e.target.closest('.card');
  const at = over ? tasks.findIndex((t) => t.id === over.dataset.id) : -1;
  if (at >= 0) tasks.splice(at, 0, task); else tasks.push(task);
  save();
});
function toggleCol(col) {
  if (collapsed.has(col)) collapsed.delete(col); else collapsed.add(col);
  saveCollapsed(); render();
}
board.addEventListener('keydown', (e) => {
  const h = e.target.closest('[data-toggle]');
  if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleCol(h.dataset.toggle); }
});
compactMQ.addEventListener('change', () => state.data && render());
board.addEventListener('click', (e) => {
  const tg = e.target.closest('[data-toggle]');
  if (tg) { toggleCol(tg.dataset.toggle); return; }
  const cp = e.target.closest('[data-copy]');
  if (cp) { copyText(cp.dataset.copy, cp); return; } // não abre o diálogo
  const c = e.target.closest('.card'); if (c && !c.dataset.archived) openDialog(c.dataset.id);
});

// --- diálogo ---
const form = $('#form');
function openDialog(id) {
  const { columns, priorities } = state.data;
  editingId = id;
  const t = id ? state.data.tasks.find((x) => x.id === id) : {};
  form.status.innerHTML = columns.map((c) => `<option value="${esc(c)}">${esc(label(c))}</option>`).join('');
  form.priority.innerHTML = priorities.map((p) => `<option value="${esc(p)}">${esc(label(p))}</option>`).join('');
  form.title.value = t.title || '';
  form.project.value = t.project || ($('#fProject').value || '');
  form.status.value = t.status || columns[1] || columns[0];
  form.priority.value = t.priority || 'medium';
  form.due.value = t.due || '';
  form.tags.value = (t.tags || []).join(', ');
  form.description.value = t.description || '';
  form.checklist.value = (t.checklist || []).map((c) => (c.done ? '[x] ' : '') + c.text).join('\n');
  form.acceptance.value = (t.acceptance || []).map((c) => (c.done ? '[x] ' : '') + c.text).join('\n');
  $('#delBtn').hidden = !id;
  $('#archBtn').hidden = !id;
  $('#idBox').hidden = !id;
  $('#idText').textContent = id || '';
  $('#copyIdBtn').textContent = 'Copiar id';
  showDetails(id);
  $('#dlgTitle').textContent = id ? 'Editar tarefa' : 'Nova tarefa';
  $('#dlg').showModal();
}

// Painel "Detalhes" do diálogo: lista os arquivos de details/<id>/ e mostra o conteúdo (somente leitura)
const fileUrl = (id, f) => `/api/details/${encodeURIComponent(id)}/${f.split('/').map(encodeURIComponent).join('/')}`;

async function viewDetail(id, file) {
  const pre = $('#detailView');
  document.querySelectorAll('#detailFiles [data-file]').forEach((b) =>
    b.classList.toggle('bg-blue-600', b.dataset.file === file));
  if (!file) { pre.textContent = '(pasta vazia)'; return; }
  pre.textContent = 'carregando…';
  try {
    const r = await fetch(fileUrl(id, file));
    pre.textContent = r.ok ? await r.text() : (await r.json()).error;
  } catch (e) { pre.textContent = 'erro ao carregar o arquivo'; }
}

function showDetails(id) {
  const info = id ? details[id] : null;
  $('#detailBox').hidden = !info;
  $('#detailHint').hidden = !id || !!info;
  if (id) $('#detailCmd').textContent = `kanban.js detail init ${id}`;
  if (!info) return;
  $('#detailFiles').innerHTML = info.files.map((f) =>
    `<button type="button" data-file="${esc(f)}" class="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px] hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">${esc(f)}</button>`).join('');
  viewDetail(id, info.files.includes('TASK.md') ? 'TASK.md' : info.files[0]);
}
$('#detailFiles').addEventListener('click', (e) => {
  const b = e.target.closest('[data-file]'); if (b && editingId) viewDetail(editingId, b.dataset.file);
});
$('#copyPathBtn').addEventListener('click', (e) => {
  const info = details[editingId]; if (!info) return;
  const btn = e.currentTarget;
  copyText(info.path, null).then(() => {
    btn.textContent = 'Copiado ✓';
    setTimeout(() => { btn.textContent = 'Copiar caminho'; }, 1200);
  });
});

// Texto com uma linha por item ("[x] " no início = concluído) -> [{text, done}]
function parseItems(value, undefinedIfEmpty = false) {
  const items = value.split('\n').map((l) => l.trim()).filter(Boolean)
    .map((l) => (/^\[x\]\s*/i.test(l) ? { text: l.replace(/^\[x\]\s*/i, ''), done: true } : { text: l, done: false }));
  return items.length || !undefinedIfEmpty ? items : undefined;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const now = new Date().toISOString();
  const fields = {
    title: form.title.value.trim(),
    project: form.project.value.trim(),
    status: form.status.value,
    priority: form.priority.value,
    due: form.due.value || undefined,
    tags: form.tags.value.split(',').map((s) => s.trim()).filter(Boolean),
    description: form.description.value,
    checklist: parseItems(form.checklist.value),
    acceptance: parseItems(form.acceptance.value, true), // vazio = campo omitido do JSON
    updatedAt: now,
  };
  if (editingId) Object.assign(state.data.tasks.find((t) => t.id === editingId), fields);
  else state.data.tasks.push({ id: uid(), createdAt: now, ...fields });
  if (await save()) $('#dlg').close();
});
$('#delBtn').addEventListener('click', async () => {
  if (!(await ask('Excluir esta tarefa?'))) return;
  state.data.tasks = state.data.tasks.filter((t) => t.id !== editingId);
  if (await save()) $('#dlg').close();
});
$('#archBtn').addEventListener('click', async () => {
  if (await post('/api/archive', { ids: [editingId] })) { $('#dlg').close(); await load(); }
});
$('#copyIdBtn').addEventListener('click', (e) => {
  const btn = e.currentTarget;
  copyText(editingId, null).then(() => {
    btn.textContent = 'Copiado ✓';
    setTimeout(() => { btn.textContent = 'Copiar id'; }, 1200);
  });
});
$('#cancelBtn').addEventListener('click', () => $('#dlg').close());
$('#newBtn').addEventListener('click', () => openDialog(null));
['#fProject', '#fTag', '#fSort'].forEach((s) => $(s).addEventListener('change', render));

// --- live reload quando tasks.json / archive.json mudam no disco ---
const es = new EventSource('/api/events');
es.onmessage = (e) => {
  if (e.data === 'details') { // pasta details/ mudou: atualiza badges e o painel aberto
    loadDetails().then(() => {
      if (state.data) render();
      if ($('#dlg').open && editingId) showDetails(editingId);
    });
    return;
  }
  if ($('#dlg').open) return;
  if (e.data === 'archive') loadArchive().then(() => state.data && render());
  else if (e.data !== state.rev) load();
};

load();
