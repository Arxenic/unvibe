import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/db';

export async function GET() {
  const todos = await prisma.todo.findMany({ orderBy: { createdAt: 'desc' } });
  return NextResponse.json(todos);
}

export async function POST(request) {
  const { title } = await request.json();
  if (!title) return NextResponse.json({ error: 'title is required' }, { status: 400 });
  const todo = await prisma.todo.create({ data: { title } });
  return NextResponse.json(todo, { status: 201 });
}
