// Comentários e atividade das tarefas (campos opcionais `comments` e `activity` em tasks.json).
// comentário: { id, text, at, by }   atividade: { at, by, text }   by: "user" | "agent"
const MAX_ACTIVITY = 50; // a atividade é só um rastro recente; comentários nunca são descartados

const stamp = () => new Date().toISOString();

function logActivity(task, text, by = 'agent') {
  const list = (task.activity ||= []);
  list.push({ at: stamp(), by, text });
  if (list.length > MAX_ACTIVITY) list.splice(0, list.length - MAX_ACTIVITY);
}

function addComment(task, text, by = 'agent') {
  const c = { id: 'c_' + Math.random().toString(36).slice(2, 8), text, at: stamp(), by };
  (task.comments ||= []).push(c);
  return c;
}

module.exports = { logActivity, addComment, MAX_ACTIVITY };
