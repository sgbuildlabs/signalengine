import { randomUUID } from 'node:crypto';
import { createHttpClient } from '@/lib/agents/http';
import { createMemoryCache, createMemoryLimiter } from '@/lib/agents/http-memory';
import { fail, HttpError, readJson, runsPerMinute, throttle } from '@/lib/api/http';
import { parseMemory, runRequestSchema } from '@/lib/api/schemas';
import { doneEvent, executeRun } from '@/lib/pipeline/execute';
import { isSupabaseConfigured } from '@/lib/storage/config';

export const maxDuration = 120;

const cache = createMemoryCache();
const limiter = createMemoryLimiter();

/** Runs without a database: progress and result stream back as one JSON object per line. */
export async function POST(req: Request) {
  try {
    if (isSupabaseConfigured()) throw new HttpError(409, 'This workspace saves runs. Use /api/runs/enqueue.');
    throttle(req, 'run', runsPerMinute());
    const body = runRequestSchema.parse(await readJson(req));
    const runId = randomUUID();
    const encoder = new TextEncoder();
    let open = true;
    const left = new AbortController();
    const signal = AbortSignal.any([req.signal, left.signal]);
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (line: unknown) => {
          if (open) try { controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { open = false; }
        };
        let last = -1;
        try {
          const record = await executeRun({
            runId, mission: body.mission, evidenceMode: body.evidence_mode, storageMode: 'ephemeral', memory: parseMemory(body.memory),
            now: new Date(), http: createHttpClient({ cache, limiter }), signal,
            emit: (event) => { last = event.seq; send({ type: 'event', event }); },
          });
          send({ type: 'record', record });
          send({ type: 'event', event: doneEvent(runId, last + 1) });
        } catch (error) {
          if (!signal.aborted) console.error(error);
          send({ type: 'error', message: 'The run stopped before it could finish. Please try again.' });
        } finally {
          if (open) try { controller.close(); } catch { /* reader already left */ }
        }
      },
      cancel() { open = false; left.abort(); },
    });
    return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
  } catch (error) { return fail(error); }
}
