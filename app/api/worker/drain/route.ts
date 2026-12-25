import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { fail, HttpError } from '@/lib/api/http';
import { runWorker } from '@/lib/jobs/worker';
import { isSupabaseConfigured } from '@/lib/storage/config';

export const maxDuration = 300;
const digest = (s: string) => createHash('sha256').update(s).digest();

/** Safety net for jobs whose first worker died. Called by cron with CRON_SECRET. */
async function drain(req: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret || !timingSafeEqual(digest(req.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`))) throw new HttpError(401, 'Not allowed.');
    if (!isSupabaseConfigured()) throw new HttpError(404, 'There is no queue in this deployment.');
    return NextResponse.json({ ok: true, ...(await runWorker()) });
  } catch (error) { return fail(error); }
}
export { drain as GET, drain as POST };
