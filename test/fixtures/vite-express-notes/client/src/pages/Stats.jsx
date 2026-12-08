import { useEffect, useState } from 'react';

export default function Stats() {
  const [stats, setStats] = useState(null);
  useEffect(() => { fetch('/api/stats').then((r) => r.json()).then(setStats); }, []);
  return <main style={{ fontFamily: 'system-ui' }}><h1>Stats</h1>{stats ? <p>{stats.count} notes</p> : <p>Loading...</p>}</main>;
}
