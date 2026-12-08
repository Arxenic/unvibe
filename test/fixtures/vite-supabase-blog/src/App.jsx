import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';

export default function App() {
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    supabase.from('posts').select('*, profiles(username)').order('created_at', { ascending: false })
      .then(({ data, error }) => { if (error) setError(error.message); else setPosts(data); });
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui', maxWidth: 600, margin: '40px auto' }}>
      <h1>Blog</h1>
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {posts.map((p) => (
        <article key={p.id}><h2>{p.title}</h2><p>{p.body}</p><small>by {p.profiles?.username}</small></article>
      ))}
    </main>
  );
}
