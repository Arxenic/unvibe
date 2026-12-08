'use client';
import { useEffect, useState } from 'react';

export default function Home() {
  const [todos, setTodos] = useState([]);
  const [title, setTitle] = useState('');

  async function load() {
    const res = await fetch('/api/todos');
    setTodos(await res.json());
  }
  useEffect(() => { load(); }, []);

  async function add(e) {
    e.preventDefault();
    if (!title.trim()) return;
    await fetch('/api/todos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }) });
    setTitle('');
    load();
  }
  async function toggle(todo) {
    await fetch(`/api/todos/${todo.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done: !todo.done }) });
    load();
  }
  async function remove(todo) {
    await fetch(`/api/todos/${todo.id}`, { method: 'DELETE' });
    load();
  }

  return (
    <main>
      <h1>My todos</h1>
      <form onSubmit={add} style={{ display: 'flex', gap: 8 }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing?" />
        <button>Add</button>
      </form>
      <ul>
        {todos.map((t) => (
          <li key={t.id}>
            <label><input type="checkbox" checked={t.done} onChange={() => toggle(t)} /> {t.title}</label>
            <button onClick={() => remove(t)} style={{ marginLeft: 8 }}>x</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
