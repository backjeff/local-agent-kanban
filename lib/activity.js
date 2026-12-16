// Task comments and activity (optional `comments` and `activity` fields in tasks.json).
// comment: { id, text, at, by }   activity: { at, by, text }   by: "user" | "agent"
const MAX_ACTIVITY = 50; // activity is only a recent trail; comments are never discarded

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
