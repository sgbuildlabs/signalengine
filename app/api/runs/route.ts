import { NextResponse } from 'next/server';
import { fail } from '@/lib/api/http';
import { requireStore } from '@/lib/api/session';

export async function GET(req: Request) {
  try {
    const { userId, store } = await requireStore(req);
    return NextResponse.json({ ok: true, runs: await store.listRuns(userId, 30) });
  } catch (error) { return fail(error); }
}
