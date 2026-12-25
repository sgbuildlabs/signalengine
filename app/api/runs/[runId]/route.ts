import { NextResponse } from 'next/server';
import { z } from 'zod';
import { fail, HttpError } from '@/lib/api/http';
import { requireStore } from '@/lib/api/session';
import { kickWorker } from '@/lib/jobs/kick';

export const maxDuration = 300;

type Ctx = { params: Promise<{ runId: string }> };

/** Status plus any events after ?after=<seq>. The run view polls this and Realtime nudges it. */
export async function GET(req: Request, { params }: Ctx) {
  try {
    const runId = z.uuid().parse((await params).runId);
    const { userId, store } = await requireStore(req);
    const after = z.coerce.number().int().min(-1).catch(-1).parse(new URL(req.url).searchParams.get('after') ?? -1);
    // Status first: if it says completed, every event is already readable.
    const run = await store.getRun(userId, runId);
    if (!run) throw new HttpError(404, 'We could not find that run.');
    // Someone is waiting: pick up retries and stale jobs now instead of at the next cron.
    if (run.status === 'queued' || run.status === 'running') kickWorker(10_000);
    return NextResponse.json({ ok: true, ...run, events: await store.listEvents(userId, runId, after) });
  } catch (error) { return fail(error); }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const runId = z.uuid().parse((await params).runId);
    const { userId, store } = await requireStore(req);
    await store.deleteRun(userId, runId);
    return NextResponse.json({ ok: true });
  } catch (error) { return fail(error); }
}
