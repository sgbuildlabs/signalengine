import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { fail, readJson, runsPerMinute, throttle } from '@/lib/api/http';
import { runRequestSchema } from '@/lib/api/schemas';
import { requireStore } from '@/lib/api/session';
import { kickWorker } from '@/lib/jobs/kick';
import { createSupabaseQueue } from '@/lib/jobs/queue';
import { getSupabaseServiceClient } from '@/lib/supabase/server';

export const maxDuration = 300;

/** Queues a run and starts the worker. Without a database, use /api/runs/stream. */
export async function POST(req: Request) {
  try {
    const { userId, store } = await requireStore(req);
    throttle(req, 'run', runsPerMinute(), userId);
    const body = runRequestSchema.parse(await readJson(req));
    const runId = randomUUID();
    await store.createRun({ runId, userId, mission: body.mission, evidenceMode: body.evidence_mode });
    try {
      await createSupabaseQueue(getSupabaseServiceClient()).enqueue({ userId, runId, evidenceMode: body.evidence_mode });
    } catch (error) {
      await store.failRun(userId, runId, 'The run could not be started. Please try again.');
      throw error;
    }
    kickWorker();
    return NextResponse.json({ ok: true, runId }, { status: 202 });
  } catch (error) { return fail(error); }
}
