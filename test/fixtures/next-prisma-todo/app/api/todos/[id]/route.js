import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/db';

export async function PATCH(request, { params }) {
  const { id } = await params;
  const data = await request.json();
  const todo = await prisma.todo.update({ where: { id: Number(id) }, data: { done: Boolean(data.done) } });
  return NextResponse.json(todo);
}

export async function DELETE(request, { params }) {
  const { id } = await params;
  await prisma.todo.delete({ where: { id: Number(id) } });
  return new NextResponse(null, { status: 204 });
}
