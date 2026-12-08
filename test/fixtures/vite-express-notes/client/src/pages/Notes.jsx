import { useEffect, useState } from 'react';
import { getNotes, addNote, deleteNote } from '../api';

export default function Notes() {
  const [notes, setNotes] = useState([]);
  const [text, setText] = useState('');
  const load = () => getNotes().then(setNotes);
  useEffect(() => { load(); }, []);
  return (
    <main style={{ fontFamily: 'system-ui', maxWidth: 520 }}>
      <h1>Notes</h1>
      <form onSubmit={async (e) => { e.preventDefault(); await addNote(text); setText(''); load(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a note" />
        <button>Save</button>
      </form>
      {notes.map((n) => <p key={n.id}>{n.text} <button onClick={async () => { await deleteNote(n.id); load(); }}>x</button></p>)}
    </main>
  );
}
