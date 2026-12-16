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

let lastError = '';
function showError(msg) {
  lastError = msg || '';
  const el = $('#error');
  el.hidden = !msg;
  el.textContent = msg || '';
  const m = $('#dlgErr'); // o modal cobre a barra de erro da página: espelha lá dentro
  if (m) { m.hidden = !msg; m.textContent = msg || ''; }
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

// --- modal da tarefa: leitura primeiro; cada campo só vira input ao clicar ---
const dlg = $('#dlg');
const modal = $('#dlgBody');
const MAX_ACTIVITY = 50; // mesmo limite de lib/activity.js
let draft = null;        // tarefa nova, ainda não criada
let ed = null;           // campo em edição: { key, value? }
let commentDraft = '';
let saveState = '';      // '', 'saving', 'saved', 'error'
let stale = false;       // o arquivo mudou fora enquanto havia um campo em edição
let feedAll = false;
let detailSel = null;    // { id, file, text } arquivo de details/<id>/ exibido
let saveChain = Promise.resolve();

const nowIso = () => new Date().toISOString();
const cur = () => (editingId ? state.data.tasks.find((t) => t.id === editingId) : draft);
const localYmd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function dayDiff(due) {
  const [y, m, d] = due.split('-').map(Number), [ty, tm, td] = localYmd().split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 864e5);
}
function dueRel(due) {
  const n = dayDiff(due);
  if (n === 0) return 'hoje';
  if (n === 1) return 'amanhã';
  if (n === -1) return 'ontem';
  return n > 0 ? `em ${n} dias` : `${-n} dias atrás`;
}
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!(s >= 0)) return fmtFull(iso);
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 30) return `há ${Math.floor(s / 86400)} d`;
  return new Date(iso).toLocaleDateString('pt-BR');
}
const fmtFull = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const linkify = (s) => esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => {
  const tail = (u.match(/[.,;:!?)\]]+$/) || [''])[0];
  const url = tail ? u.slice(0, -tail.length) : u;
  return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="text-blue-600 underline dark:text-blue-400">${url}</a>${tail}`;
});

const GHOST = 'rounded px-1.5 py-0.5 text-xs text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-700';
const HOVER = 'hover:bg-slate-200/70 dark:hover:bg-slate-700/60';
const MUTED = 'text-slate-400 dark:text-slate-500';
const H_SEC = 'mb-2 flex items-center gap-2 text-sm font-semibold';
const isEd = (k) => !!ed && ed.key === k;
const edVal = (fallback) => esc(ed && ed.value !== undefined ? ed.value : fallback);
const itemList = (t, field) => t[field] || [];

function logAct(t, text) {
  (t.activity ||= []).push({ at: nowIso(), by: 'user', text });
  if (t.activity.length > MAX_ACTIVITY) t.activity.splice(0, t.activity.length - MAX_ACTIVITY);
}

// ---------- gravação ----------
function setSaveState(s) {
  saveState = s;
  const el = $('#saveState');
  if (el) el.innerHTML = saveHtml();
  if (s === 'saved') setTimeout(() => { if (saveState === 'saved') { saveState = ''; const e2 = $('#saveState'); if (e2) e2.innerHTML = ''; } }, 1800);
}
const saveHtml = () => ({ saving: 'Salvando…', saved: 'Salvo ✓', error: '<span class="text-red-600">Erro ao salvar</span>' }[saveState] || '');

// Grava em série: cada save() leva o estado inteiro e o `rev` do anterior (evita 409 contra si mesmo)
function queueSave() {
  setSaveState('saving');
  saveChain = saveChain.then(save, save).catch(() => { showError('Servidor indisponível'); return false; }).then((ok) => {
    setSaveState(ok ? 'saved' : 'error');
    if (!ok && dlg.open) renderModal();
    return ok;
  });
  return saveChain;
}

// Aplica campos à tarefa (undefined remove o campo); em tarefa existente grava na hora.
function patch(fields, act) {
  const t = cur();
  if (!t) return;
  for (const [k, v] of Object.entries(fields)) { if (v === undefined) delete t[k]; else t[k] = v; }
  if (editingId) {
    if (act) logAct(t, act);
    t.updatedAt = nowIso();
    queueSave();
  }
  renderModal();
  refreshIfStale();
}

function setItems(field, list, act) { patch({ [field]: list.length ? list : undefined }, act); }

// ---------- edição inline ----------
function startEdit(key) {
  commitEdit(true);
  ed = { key };
  if (key === 'detail') {
    if (!detailSel || !detailSel.ok) { ed = null; return; }
    ed.value = detailSel.text; ed.base = detailSel.text; // base: detecta alteração externa ao salvar
  }
  renderModal();
  const el = modal.querySelector('[data-input]');
  if (el) {
    el.focus();
    if (el.tagName === 'INPUT' && el.type === 'text') el.select(); // textarea: cursor no fim, sem selecionar tudo
    if (el.tagName === 'SELECT' && el.showPicker) { try { el.showPicker(); } catch (e) { /* sem user activation */ } }
  }
}

function cancelEdit() {
  if (!ed) return;
  ed = null;
  renderModal();
  refreshIfStale();
}

// Lê o input ativo e aplica. `silent`: quem chamou vai renderizar logo em seguida.
function commitEdit(silent) {
  if (!ed) return;
  const e = ed, el = modal.querySelector('[data-input]');
  ed = null;
  if (el) applyEdit(e, el.value, silent);
  else if (!silent) renderModal();
}

function applyEdit(e, raw, silent) {
  const t = cur();
  const v = raw.trim();
  const [kind, field, idx] = e.key.split(':');
  const done = () => { if (!silent) renderModal(); refreshIfStale(); };
  if (!t) return;
  if (e.key === 'detail') {
    const sel = detailSel;
    if (!sel || raw === e.base) return done();
    const prev = sel.text;
    sel.text = raw; // otimista; se falhar, volta para a edição com o texto digitado
    setSaveState('saving');
    saveDetail(sel.id, sel.file, raw, e.base).then((ok) => {
      setSaveState(ok ? 'saved' : 'error');
      if (ok) return;
      sel.text = prev;
      ed = { key: 'detail', value: raw, base: e.base };
      renderModal();
    });
    return done();
  }
  if (e.key === 'title') {
    if (!v || v === t.title) return done();
    return patch({ title: v }, editingId ? 'alterou o título' : undefined);
  }
  if (e.key === 'description') {
    if (v === (t.description || '').trim()) return done();
    return patch({ description: v || undefined }, 'editou a descrição');
  }
  if (e.key === 'project') {
    const p = v.toLowerCase().replace(/[\s_]+/g, '-');
    if (p === (t.project || '')) return done();
    return patch({ project: p || undefined }, `projeto: ${t.project || '—'} → ${p || '—'}`);
  }
  if (e.key === 'due') {
    if (v === (t.due || '')) return done();
    return patch({ due: v || undefined }, v ? `prazo: ${v}` : 'removeu o prazo');
  }
  if (e.key === 'status') {
    if (v === t.status) return done();
    return patch({ status: v }, `moveu de ${label(t.status)} para ${label(v)}`);
  }
  if (e.key === 'priority') {
    if (v === t.priority) return done();
    return patch({ priority: v }, `prioridade ${label(t.priority)} → ${label(v)}`);
  }
  if (e.key === 'tag') {
    const add = v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const tags = [...new Set([...(t.tags || []), ...add])];
    if (tags.length === (t.tags || []).length) return done();
    return patch({ tags }, `tags: +${add.join(', ')}`);
  }
  if (kind === 'add') {
    if (!v) return done();
    return setItems(field, [...itemList(t, field), { text: v, done: false }], field === 'acceptance' ? `critério adicionado: ${v.slice(0, 60)}` : undefined);
  }
  if (kind === 'item') {
    const list = itemList(t, field).map((c) => ({ ...c }));
    const i = Number(idx);
    if (!list[i] || !v || v === list[i].text) return done();
    list[i].text = v;
    return setItems(field, list);
  }
  done();
}

// Havia mudança externa enquanto editava: agora que terminou, recarrega
function refreshIfStale() {
  if (!stale || ed) return;
  stale = false;
  saveChain.then(() => load()).then(() => { if (dlg.open) renderModal(); }); // só depois de gravar o que está na fila
}

// ---------- desenho ----------
function renderModal() {
  const t = cur();
  if (!t) { if (dlg.open) dlg.close(); return; }
  const live = modal.querySelector('[data-input]');
  if (live && ed) ed.value = live.value; // preserva o que já foi digitado
  const main = $('#dlgMain');
  const scroll = main ? main.scrollTop : 0;
  const hadComment = document.activeElement && document.activeElement.id === 'commentBox';
  const caret = hadComment ? document.activeElement.selectionStart : 0;

  modal.innerHTML = `${headerHtml(t)}
    <div id="dlgErr" ${lastError ? '' : 'hidden'} class="mx-5 mt-2 rounded-lg bg-red-600 px-3 py-2 text-sm text-white">${esc(lastError)}</div>
    ${stale ? '<div class="mx-5 mt-2 rounded-lg bg-amber-100 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300">A tarefa mudou fora desta janela; termine a edição para atualizar.</div>' : ''}
    <div class="flex min-h-0 flex-1 max-[560px]:flex-col max-[560px]:overflow-y-auto">
      <div id="dlgMain" class="min-w-0 flex-1 space-y-6 overflow-y-auto p-5 max-[560px]:overflow-visible">
        ${descriptionHtml(t)}
        ${itemsHtml(t, 'acceptance', '✔ Critérios de aceite')}
        ${itemsHtml(t, 'checklist', '☑ Checklist')}
        ${editingId ? detailsHtml(t) : ''}
        ${editingId ? activityHtml(t) : ''}
      </div>
      <aside class="w-60 shrink-0 space-y-3 overflow-y-auto border-l border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/40 max-[560px]:w-auto max-[560px]:border-l-0 max-[560px]:border-t">
        ${sidebarHtml(t)}
      </aside>
    </div>
    ${editingId ? '' : `<div class="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-700">
      <button type="button" data-act="close" class="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">Cancelar</button>
      <button type="button" data-act="create" class="rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-blue-500">Criar tarefa</button></div>`}`;

  const m2 = $('#dlgMain');
  if (m2) m2.scrollTop = scroll;
  const input = modal.querySelector('[data-input]');
  if (input && ed) {
    input.focus();
    if (input.setSelectionRange && input.type !== 'date' && input.type !== 'select-one') { const n = input.value.length; try { input.setSelectionRange(n, n); } catch (e) { /* tipo sem seleção */ } }
  } else if (hadComment) {
    const cb = $('#commentBox');
    if (cb) { cb.focus(); cb.setSelectionRange(caret, caret); }
  }
  if (editingId) ensureDetailView();
}

function headerHtml(t) {
  const title = isEd('title') || (!editingId && !t.title)
    ? `<input data-input id="titleInput" value="${edVal(t.title || '')}" placeholder="Título da tarefa" aria-label="Título" class="field field-flush text-lg font-semibold">`
    : `<button type="button" data-edit="title" class="block w-full rounded px-1.5 py-0.5 text-left text-lg font-semibold leading-snug ${HOVER}">${esc(t.title)}</button>`;
  const meta = editingId
    ? `${idChip(t.id).replace('mb-1 block', 'inline-block')} <span class="text-xs text-slate-500 dark:text-slate-400">na coluna <strong>${esc(label(t.status))}</strong></span>
       <span id="saveState" class="text-xs text-slate-500 dark:text-slate-400">${saveHtml()}</span>`
    : '<span class="text-xs text-slate-500 dark:text-slate-400">Nova tarefa</span>';
  return `<div class="flex items-start gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
    <div class="min-w-0 flex-1">${title}<div class="mt-1.5 flex flex-wrap items-center gap-2 px-1.5">${meta}</div></div>
    <button type="button" data-act="close" aria-label="Fechar" class="rounded p-1.5 text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-700">✕</button></div>`;
}

function descriptionHtml(t) {
  let inner;
  if (isEd('description')) {
    inner = `<textarea data-input id="descInput" rows="7" placeholder="Contexto, objetivo, links… (aceita Markdown)" class="field field-flush">${edVal(t.description || '')}</textarea>
      <div class="mt-1.5 flex items-center gap-2">
        <button type="button" data-act="savedesc" class="rounded-lg bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-500">Salvar</button>
        <button type="button" data-act="canceledit" class="${GHOST}">Cancelar</button>
        <span class="text-xs ${MUTED}">Ctrl+Enter salva · Esc cancela</span></div>`;
  } else if (t.description) {
    inner = `<div data-edit="description" role="button" tabindex="0" title="Clique para editar" class="cursor-text rounded px-2 py-1.5 ${HOVER}">${renderMarkdown(t.description)}</div>`;
  } else {
    inner = `<button type="button" data-edit="description" class="block w-full rounded bg-slate-100 px-3 py-3 text-left text-sm ${MUTED} hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700">Adicionar uma descrição mais detalhada…</button>`;
  }
  return `<section><h3 class="${H_SEC}">☰ Descrição</h3>${inner}</section>`;
}

function itemsHtml(t, field, title) {
  const list = itemList(t, field);
  const done = list.filter((c) => c.done).length;
  const full = list.length > 0 && done === list.length;
  const pct = list.length ? Math.round((done / list.length) * 100) : 0;
  const rows = list.map((c, i) => {
    const k = `item:${field}:${i}`;
    const text = isEd(k)
      ? `<input data-input value="${edVal(c.text)}" aria-label="Texto do item" class="field field-flush flex-1">`
      : `<button type="button" data-edit="${k}" class="min-w-0 flex-1 break-words rounded px-1.5 py-0.5 text-left text-sm ${HOVER} ${c.done ? 'text-slate-400 line-through dark:text-slate-500' : ''}">${esc(c.text)}</button>`;
    return `<li class="group flex items-start gap-2">
      <input type="checkbox" ${c.done ? 'checked' : ''} data-act="toggle" data-arg="${field}:${i}" aria-label="Marcar: ${esc(c.text)}" class="mt-1.5 size-4 shrink-0 accent-blue-600">
      ${text}
      <button type="button" data-act="rmitem" data-arg="${field}:${i}" aria-label="Remover item" class="${GHOST} opacity-0 focus:opacity-100 group-hover:opacity-100">✕</button></li>`;
  }).join('');
  const add = isEd(`add:${field}`)
    ? `<input data-input value="${edVal('')}" placeholder="Novo item e Enter" aria-label="Novo item" class="field field-flush mt-1.5">`
    : `<button type="button" data-edit="add:${field}" class="mt-1 ${GHOST}">＋ Adicionar item</button>`;
  if (!list.length && !isEd(`add:${field}`)) {
    return `<section><h3 class="${H_SEC}">${title}</h3>${add}</section>`;
  }
  const banner = field === 'acceptance' && full && !['review', 'done'].includes(t.status) && state.data.columns.includes('review') && editingId
    ? `<div class="mt-2 flex items-center gap-2 rounded-lg bg-green-100 px-3 py-1.5 text-xs text-green-800 dark:bg-green-950 dark:text-green-300">
        Todos os critérios foram atendidos.
        <button type="button" data-act="status" data-arg="review" class="ml-auto rounded bg-green-600 px-2 py-0.5 font-medium text-white hover:bg-green-500">Mover para Revisão</button></div>` : '';
  return `<section><h3 class="${H_SEC}">${title}
      <span class="text-xs font-normal text-slate-500 dark:text-slate-400">${done}/${list.length}</span></h3>
    <div class="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
      <div class="h-full rounded-full transition-all ${full ? 'bg-green-500' : 'bg-blue-500'}" style="width:${pct}%"></div></div>
    <ul class="space-y-1">${rows}</ul>${add}${banner}</section>`;
}

const EDITABLE_FILE = /\.(md|markdown|txt|json|log|ya?ml|csv)$/i;

// Corpo (leitura) do arquivo selecionado: Markdown renderizado para .md, texto cru para o resto
function detailBodyHtml(sel) {
  const box = 'max-h-[28rem] overflow-auto rounded-lg p-3';
  if (!sel || sel.text === undefined) return `<pre id="detailView" class="${box} bg-slate-100 font-mono text-xs dark:bg-slate-800">carregando…</pre>`;
  if (sel.ok && /\.(md|markdown)$/i.test(sel.file)) return `<div id="detailView" class="${box} bg-slate-50 dark:bg-slate-800/60">${renderMarkdown(sel.text)}</div>`;
  return `<pre id="detailView" class="${box} whitespace-pre-wrap break-words bg-slate-100 font-mono text-xs dark:bg-slate-800">${esc(sel.text)}</pre>`;
}

function detailsHtml(t) {
  const info = details[t.id];
  if (!info) {
    return `<section><h3 class="${H_SEC}">📄 Detalhes</h3>
      <p class="text-xs text-slate-500 dark:text-slate-400">Sem pasta de detalhes (contexto, plano e decisões da tarefa em <code class="rounded bg-slate-100 px-1 dark:bg-slate-800">TASK.md</code>).
        <button type="button" data-act="initdetail" class="ml-1 rounded-lg border border-slate-300 px-2 py-0.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">Criar pasta de detalhes</button></p></section>`;
  }
  const sel = detailSel && detailSel.id === t.id ? detailSel : null;
  const editing = isEd('detail');
  const tabs = info.files.map((f) => `<button type="button" data-act="file" data-arg="${esc(f)}" class="rounded border px-1.5 py-0.5 font-mono text-[11px] ${sel && sel.file === f ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800'}">${esc(f)}</button>`).join('');
  const canEdit = !editing && sel && sel.ok && EDITABLE_FILE.test(sel.file);
  const body = editing
    ? `<textarea data-input id="detailInput" rows="18" spellcheck="false" aria-label="Conteúdo de ${esc(sel.file)}" class="field field-flush font-mono text-xs">${edVal(sel.text)}</textarea>
       <div class="mt-1.5 flex items-center gap-2">
         <button type="button" data-act="savedetail" class="rounded-lg bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-500">Salvar</button>
         <button type="button" data-act="canceledit" class="${GHOST}">Cancelar</button>
         <span class="text-xs ${MUTED}">Ctrl+Enter salva · Esc cancela · o arquivo é gravado em <code>${esc(sel.file)}</code></span></div>`
    : detailBodyHtml(sel);
  return `<section><h3 class="${H_SEC}">📄 Detalhes
      <span class="ml-auto flex gap-1 font-normal">
        ${canEdit ? `<button type="button" data-edit="detail" class="${GHOST}">✎ Editar</button>` : ''}
        <button type="button" data-act="copypath" class="${GHOST}">Copiar caminho</button></span></h3>
    <div class="mb-1.5 flex flex-wrap gap-1">${tabs}</div>${body}</section>`;
}

async function saveDetail(id, file, content, base) {
  try {
    const r = await fetch(fileUrl(id, file), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, base }) });
    const j = await r.json();
    if (!r.ok) { showError(j.error); return false; }
    showError('');
    return true;
  } catch (e) { showError('Servidor indisponível'); return false; }
}

async function ensureDetailView(force) {
  const t = cur(), info = t && details[t.id];
  if (!info) { detailSel = null; return; }
  let file = detailSel && detailSel.id === t.id && info.files.includes(detailSel.file) ? detailSel.file : null;
  file ||= info.files.includes('TASK.md') ? 'TASK.md' : info.files[0];
  if (!file) return;
  if (!force && detailSel && detailSel.id === t.id && detailSel.file === file && detailSel.text !== undefined) return;
  const id = t.id;
  const same = detailSel && detailSel.id === id && detailSel.file === file;
  detailSel = { id, file, text: same ? detailSel.text : undefined, ok: same ? detailSel.ok : false };
  let text, ok = false;
  try {
    const r = await fetch(fileUrl(id, file));
    ok = r.ok;
    text = r.ok ? await r.text() : (await r.json()).error;
  } catch (e) { text = 'erro ao carregar o arquivo'; }
  if (!detailSel || detailSel.id !== id || detailSel.file !== file) return; // mudou de arquivo/tarefa no meio
  if (isEd('detail')) { if (ok) return; } // editando: não sobrescreve; o `base` acusa conflito ao salvar
  detailSel.text = text; detailSel.ok = ok;
  if (!ed) renderModal(); // redesenha também o botão "Editar", que depende de `ok`
  else { const el = $('#detailView'); if (el) el.outerHTML = detailBodyHtml(detailSel); } // outro campo em edição: só o corpo
}

function activityHtml(t) {
  const feed = [
    ...(t.comments || []).map((c) => ({ ...c, kind: 'c' })),
    ...(t.activity || []).map((a) => ({ ...a, kind: 'a' })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const shown = feedAll ? feed : feed.slice(0, 15);
  const who = (by) => (by === 'agent' ? 'Agente' : 'Você');
  const avatar = (by) => `<span aria-hidden="true" class="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${by === 'agent' ? 'bg-violet-600' : 'bg-blue-600'}">${by === 'agent' ? 'A' : 'V'}</span>`;
  const items = shown.map((e) => (e.kind === 'c'
    ? `<li class="group flex gap-2">${avatar(e.by)}<div class="min-w-0 flex-1">
        <div class="text-xs"><strong>${who(e.by)}</strong> <span class="${MUTED}" title="${esc(fmtFull(e.at))}">${esc(ago(e.at))}</span>
          <button type="button" data-act="delcomment" data-arg="${esc(e.id || '')}" class="${GHOST} ml-1 opacity-0 focus:opacity-100 group-hover:opacity-100">excluir</button></div>
        <div class="mt-0.5 whitespace-pre-wrap break-words rounded-lg bg-white px-3 py-2 text-sm shadow-sm dark:bg-slate-800">${linkify(e.text)}</div></div></li>`
    : `<li class="flex gap-2 text-xs text-slate-500 dark:text-slate-400">${avatar(e.by)}<div class="min-w-0 flex-1 self-center"><strong>${who(e.by)}</strong> ${esc(e.text)}
        · <span title="${esc(fmtFull(e.at))}">${esc(ago(e.at))}</span></div></li>`)).join('');
  const more = feed.length > shown.length
    ? `<button type="button" data-act="feedall" class="mt-2 ${GHOST}">Mostrar tudo (${feed.length})</button>` : '';
  return `<section><h3 class="${H_SEC}">💬 Comentários e atividade</h3>
    <textarea id="commentBox" rows="2" placeholder="Escrever um comentário…  (Ctrl+Enter envia)" aria-label="Novo comentário" class="field field-flush">${esc(commentDraft)}</textarea>
    <div class="mt-1.5"><button type="button" data-act="comment" class="rounded-lg bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-500">Comentar</button></div>
    <ul class="mt-3 space-y-2.5">${items}</ul>${more}</section>`;
}

function sidebarHtml(t) {
  const { columns, priorities } = state.data;
  const late = t.due && t.status !== 'done' && dayDiff(t.due) < 0;
  const field = (lbl, key, view, input) => `<div><div class="lbl mb-0.5">${lbl}</div>${isEd(key) ? input : view}</div>`;
  const btn = (key, inner) => `<button type="button" data-edit="${key}" class="block w-full rounded px-2 py-1.5 text-left text-sm ${HOVER}">${inner}</button>`;
  const select = (key, opts, val) => `<select data-input aria-label="${key}" class="field field-flush">${opts.map((o) => `<option value="${esc(o)}"${o === val ? ' selected' : ''}>${esc(label(o))}</option>`).join('')}</select>`;
  const shortcuts = [['today', 'hoje'], ['tomorrow', 'amanhã'], ['+7d', '+7 dias'], ['none', 'limpar']]
    .map(([a, l]) => `<button type="button" data-act="due" data-arg="${a}" class="${GHOST} border border-slate-300 dark:border-slate-600">${l}</button>`).join('');
  const tags = (t.tags || []).map((g) => `<span class="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-xs dark:bg-slate-700">#${esc(g)}
      <button type="button" data-act="rmtag" data-arg="${esc(g)}" aria-label="Remover tag ${esc(g)}" class="text-slate-500 hover:text-red-600">✕</button></span>`).join('');
  const tagAdd = isEd('tag')
    ? `<input data-input value="${edVal('')}" placeholder="tag e Enter" aria-label="Nova tag" class="field field-flush mt-1.5">`
    : `<button type="button" data-edit="tag" class="${GHOST}">＋ tag</button>`;
  return [
    field('Status', 'status', btn('status', `<span class="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">${esc(label(t.status))}</span>`), select('status', columns, t.status)),
    field('Prioridade', 'priority', btn('priority', `<span class="${PRIORITY_BADGE[t.priority] || ''}">${esc(label(t.priority))}</span>`), select('priority', priorities, t.priority)),
    field('Prazo', 'due',
      btn('due', t.due
        ? `<span class="${late ? 'font-semibold text-red-600 dark:text-red-400' : ''}">${late ? '⚠ ' : ''}${esc(t.due)}</span> <span class="text-xs ${MUTED}">${esc(dueRel(t.due))}</span>`
        : `<span class="${MUTED}">Definir prazo</span>`),
      `<input data-input type="date" value="${edVal(t.due || '')}" aria-label="Prazo" class="field field-flush"><div class="mt-1.5 flex flex-wrap gap-1">${shortcuts}</div>`),
    field('Projeto', 'project',
      btn('project', t.project ? `<span class="rounded-full bg-blue-600 px-2 py-0.5 text-xs font-medium text-white">${esc(t.project)}</span>` : `<span class="${MUTED}">Definir projeto</span>`),
      `<input data-input list="projects" value="${edVal(t.project || '')}" placeholder="projeto" aria-label="Projeto" class="field field-flush">`),
    `<div><div class="lbl mb-0.5">Tags</div><div class="flex flex-wrap items-center gap-1">${tags}${isEd('tag') ? '' : tagAdd}</div>${isEd('tag') ? tagAdd : ''}</div>`,
    editingId ? `<div class="space-y-0.5 border-t border-slate-200 pt-3 text-xs ${MUTED} dark:border-slate-700">
      <div>Criada ${esc(fmtFull(t.createdAt))}</div><div>Atualizada ${esc(ago(t.updatedAt))}</div></div>
      <div class="flex flex-col gap-1.5">
        <button type="button" data-act="archive" class="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">📦 Arquivar</button>
        <button type="button" data-act="delete" class="rounded-lg border border-red-300 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950">Excluir</button></div>` : '',
  ].join('');
}

// ---------- abrir / fechar ----------
const fileUrl = (id, f) => `/api/details/${encodeURIComponent(id)}/${f.split('/').map(encodeURIComponent).join('/')}`;

function openDialog(id) {
  const { columns } = state.data;
  editingId = id;
  ed = null; stale = false; feedAll = false; commentDraft = ''; detailSel = null; saveState = '';
  if (id) draft = null;
  else {
    const now = nowIso();
    draft = { id: uid(), title: '', status: columns[1] || columns[0], priority: 'medium', createdAt: now, updatedAt: now };
    if ($('#fProject').value) draft.project = $('#fProject').value;
    ed = { key: 'title' };
  }
  renderModal();
  dlg.showModal();
  const first = modal.querySelector('[data-input]');
  if (first) first.focus(); else modal.focus(); // sem foco automático no título (parecia estar em edição)
}

dlg.addEventListener('close', () => {
  ed = null; draft = null; commentDraft = ''; detailSel = null;
  const was = stale; stale = false;
  if (was) load();
});

async function createTask() {
  commitEdit(true);
  const t = draft;
  if (!t.title) { startEdit('title'); return; }
  state.data.tasks.push(t);
  if (await save()) dlg.close();
  else { state.data.tasks = state.data.tasks.filter((x) => x.id !== t.id); renderModal(); }
}

async function toggleItem(field, i) {
  const t = cur();
  const list = itemList(t, field).map((c) => ({ ...c }));
  if (!list[i]) return;
  list[i].done = !list[i].done;
  setItems(field, list, field === 'acceptance' ? `${list[i].done ? 'atendeu' : 'reabriu'} o critério: ${list[i].text.slice(0, 60)}` : undefined);
}

function sendComment() {
  const text = commentDraft.trim();
  if (!text || !editingId) return;
  const t = cur();
  (t.comments ||= []).push({ id: 'c_' + Math.random().toString(36).slice(2, 8), text, at: nowIso(), by: 'user' });
  t.updatedAt = nowIso();
  commentDraft = '';
  queueSave();
  renderModal();
}

const DUE_SHORT = { today: 0, tomorrow: 1, '+7d': 7 };
async function handleAct(act, arg) {
  const t = cur();
  switch (act) {
    case 'close': dlg.close(); break;
    case 'create': createTask(); break;
    case 'canceledit': cancelEdit(); break;
    case 'savedesc': case 'savedetail': commitEdit(); break;
    case 'initdetail':
      if (await post('/api/details-init', { id: editingId })) { await loadDetails(); renderModal(); }
      break;
    case 'toggle': { const [f, i] = arg.split(':'); toggleItem(f, Number(i)); break; }
    case 'rmitem': {
      const [f, i] = arg.split(':');
      const list = itemList(t, f).filter((_, n) => n !== Number(i));
      setItems(f, list, f === 'acceptance' ? 'removeu um critério' : undefined);
      break;
    }
    case 'rmtag': { const tags = (t.tags || []).filter((g) => g !== arg); patch({ tags: tags.length ? tags : undefined }, `removeu a tag ${arg}`); break; }
    case 'due': {
      let v;
      if (arg === 'none') v = undefined;
      else { const d = new Date(); d.setDate(d.getDate() + DUE_SHORT[arg]); v = localYmd(d); }
      ed = null; patch({ due: v }, v ? `prazo: ${v}` : 'removeu o prazo');
      break;
    }
    case 'status': if (t.status !== arg) patch({ status: arg }, `moveu de ${label(t.status)} para ${label(arg)}`); break;
    case 'file': detailSel = { id: t.id, file: arg, text: undefined }; renderModal(); break;
    case 'copypath': { const info = details[t.id]; if (info) copyText(info.path, $('[data-act="copypath"]')); break; }
    case 'comment': sendComment(); break;
    case 'delcomment': {
      if (!(await ask('Excluir este comentário?'))) break;
      const left = (cur().comments || []).filter((c) => c.id !== arg);
      patch({ comments: left.length ? left : undefined });
      break;
    }
    case 'feedall': feedAll = true; renderModal(); break;
    case 'archive':
      if (await post('/api/archive', { ids: [editingId] })) { dlg.close(); await load(); }
      break;
    case 'delete':
      if (!(await ask('Excluir esta tarefa?'))) break;
      state.data.tasks = state.data.tasks.filter((x) => x.id !== editingId);
      if (await save()) dlg.close();
      break;
    default: break;
  }
}

// Ponteiro: controles não roubam o foco do campo em edição (senão o blur re-renderizaria antes do clique)
modal.addEventListener('mousedown', (e) => {
  if (e.target.closest('[data-input], a')) return;
  const edit = e.target.closest('[data-edit]');
  if (edit) { e.preventDefault(); startEdit(edit.dataset.edit); return; }
  if (e.target.closest('button, [data-act]')) e.preventDefault();
});
modal.addEventListener('click', (e) => {
  const cp = e.target.closest('[data-copy]');
  if (cp) { copyText(cp.dataset.copy, cp); return; }
  if (e.target.closest('[data-input], a')) return;
  const edit = e.target.closest('[data-edit]');
  if (edit) { if (e.detail === 0) startEdit(edit.dataset.edit); return; } // detail 0 = teclado (Enter/Espaço)
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, arg } = b.dataset;
  if (!['due', 'canceledit', 'savedesc', 'savedetail'].includes(act)) commitEdit(true);
  handleAct(act, arg);
});
modal.addEventListener('keydown', (e) => {
  const el = e.target.closest('[data-input]');
  if (e.target.id === 'commentBox' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendComment(); return; }
  if (e.key === 'Enter' && e.target.matches('[role="button"][data-edit]')) { e.preventDefault(); startEdit(e.target.dataset.edit); return; }
  if (!el || !ed) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelEdit(); return; }
  const multi = el.tagName === 'TEXTAREA';
  if (e.key === 'Enter' && (!multi || e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    const again = /^(add|tag)/.test(ed.key) && el.value.trim() ? ed.key : null; // adicionar vários em sequência
    commitEdit(true);
    if (again) { ed = { key: again }; }
    renderModal();
    refreshIfStale();
  }
});
modal.addEventListener('input', (e) => {
  if (e.target.id === 'commentBox') commentDraft = e.target.value;
  if (e.target.id === 'titleInput' && !editingId && draft) draft.title = e.target.value.trim(); // tarefa nova: título direto no rascunho
});
modal.addEventListener('change', (e) => { // select e date confirmam ao escolher
  if (ed && e.target.matches('[data-input]') && (e.target.tagName === 'SELECT' || e.target.type === 'date')) commitEdit();
});
modal.addEventListener('focusout', (e) => { // sair do campo confirma (Esc cancela antes, pois zera `ed`)
  if (!ed || !e.target.matches('[data-input]')) return;
  if (e.relatedTarget && modal.contains(e.relatedTarget) && e.relatedTarget.closest('[data-act]')) return; // o clique trata
  setTimeout(() => { if (ed && !modal.querySelector('[data-input]:focus')) commitEdit(); }, 0);
});
// clicar no fundo (fora do cartão) fecha
let downOnBackdrop = false;
dlg.addEventListener('mousedown', (e) => { downOnBackdrop = e.target === dlg; });
dlg.addEventListener('click', (e) => { if (downOnBackdrop && e.target === dlg) dlg.close(); downOnBackdrop = false; });

$('#newBtn').addEventListener('click', () => openDialog(null));
['#fProject', '#fTag', '#fSort'].forEach((s) => $(s).addEventListener('change', render));

// --- live reload quando tasks.json / archive.json mudam no disco ---
const es = new EventSource('/api/events');
es.onmessage = (e) => {
  if (e.data === 'details') { // pasta details/ mudou: atualiza badges e o painel aberto
    loadDetails().then(() => {
      if (state.data) render();
      if (dlg.open && editingId) { renderModal(); ensureDetailView(true); }
    });
    return;
  }
  if (e.data === 'archive') { loadArchive().then(() => state.data && render()); return; }
  if (e.data === state.rev) return; // eco do próprio save
  if (dlg.open && ed) { stale = true; renderModal(); return; } // há campo em edição: não sobrescrever o rascunho
  load().then(() => { if (dlg.open) renderModal(); });
};

load();
