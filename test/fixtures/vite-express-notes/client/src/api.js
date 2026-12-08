export async function getNotes() {
  const res = await fetch('/api/notes');
  return res.json();
}
export async function addNote(text) {
  const res = await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  return res.json();
}
export async function deleteNote(id) {
  await fetch(`/api/notes/${id}`, { method: 'DELETE' });
}
