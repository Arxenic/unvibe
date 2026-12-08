import { prisma } from '../../lib/db';

export const dynamic = 'force-dynamic';

export default async function Lists() {
  const lists = await prisma.list.findMany({ include: { todos: true } });
  return (
    <main>
      <h1>Lists</h1>
      {lists.length === 0 ? <p>No lists yet.</p> : lists.map((l) => <p key={l.id}>{l.name} ({l.todos.length})</p>)}
    </main>
  );
}
