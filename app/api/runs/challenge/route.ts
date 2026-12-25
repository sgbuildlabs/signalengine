import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { fail, HttpError, readJson } from '@/lib/api/http';
import { challengeSchema } from '@/lib/api/schemas';
import { requireStore } from '@/lib/api/session';
import { applyChallenge } from '@/lib/pipeline/challenge';

/** Re-scores a saved run with sources left out, and saves the result next to it for traceability. */
export async function POST(req: Request) {
  try {
    const { userId, store } = await requireStore(req);
    const body = challengeSchema.parse(await readJson(req));
    const base = await store.getRun(userId, body.run_id);
    if (!base?.record) throw new HttpError(404, 'We could not find that run.');
    const runId = randomUUID();
    const record = applyChallenge(base.record, body, runId, new Date().toISOString());
    await store.createRun({ runId, userId, mission: record.mission, evidenceMode: record.evidence_mode, parentRunId: body.run_id });
    await store.saveRecord(userId, record);
    return NextResponse.json({ ok: true, record });
  } catch (error) { return fail(error); }
}
