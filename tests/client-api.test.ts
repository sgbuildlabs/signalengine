import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { ApiError, getRunById, removeSubject, startRun } from '@/lib/client/api';
import type { AppConfig } from '@/lib/client/config';
import type { RunEvent } from '@/lib/types/contracts';
import { makeRecord, mission, runId } from '@/supabase/tests/fixtures';

const config: AppConfig = { storage: 'supabase', needsSignIn: false, defaultEvidence: 'live' };
const realFetch = globalThis.fetch;
const realTimeout = setTimeout;
afterEach(() => { globalThis.fetch = realFetch; mock.restoreAll(); });

type Reply = (init: RequestInit) => Response | Promise<Response>;
const done: Reply = () => Response.json({ status: 'completed', record: makeRecord(1), error: null, events: [] });
const status = (code: number): Reply => () => Response.json({ ok: false, error: `e${code}` }, { status: code });
/** Enqueues, then answers each poll with the next reply; the last one repeats. The pause between polls is instant. */
function serve(...polls: Reply[]) {
  const calls: Array<{ url: string; method: string }> = [];
  mock.method(globalThis, 'setTimeout', ((fn: () => void, ms?: number) => realTimeout(fn, ms === 1000 ? 0 : ms)) as typeof setTimeout);
  let n = 0;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET' });
    if (url.endsWith('/enqueue')) return Response.json({ ok: true, runId: runId(1) }, { status: 202 });
    return polls[Math.min(n++, polls.length - 1)](init);
  }) as unknown as typeof fetch;
  return calls;
}
const run = (onEvent: (e: RunEvent) => void = () => undefined, signal = new AbortController().signal) => startRun(config, { mission, evidenceMode: 'live', onEvent, signal });
const brokenBody: Reply = () => new Response(new ReadableStream({ start(c) { c.error(new TypeError('network error')); } }));

test('polling survives a dropped body, a cut-off reply, a busy server and an auth hiccup', async () => {
  const calls = serve(brokenBody, () => new Response('{"status":"run'), status(429), status(503), done);
  assert.equal((await run()).run_id, runId(1));
  assert.equal(calls.length, 6);
});
test('polling gives up on a refusal at once, and on repeated failures with a plain message', async () => {
  let calls = serve(status(401), done);
  await assert.rejects(run(), (e: unknown) => e instanceof ApiError && e.status === 401);
  assert.equal(calls.length, 2);
  mock.restoreAll();
  calls = serve(brokenBody);
  await assert.rejects(run(), (e: unknown) => e instanceof ApiError && /could not reach the server/.test(e.message));
  assert.equal(calls.length, 7);
});
test('a poll that never answers is dropped and asked again', async () => {
  const never: Reply = (init) => new Promise((_, reject) => { init.signal!.addEventListener('abort', () => reject(init.signal!.reason)); });
  serve(never, done);
  const limits: number[] = [];
  mock.method(AbortSignal, 'timeout', (ms: number) => { limits.push(ms); const c = new AbortController(); realTimeout(() => c.abort(new DOMException('late', 'TimeoutError')), 5); return c.signal; });
  assert.equal((await run()).run_id, runId(1));
  assert.deepEqual(limits, [15_000, 15_000]);
});
test('cancelling, a failed run and a broken listener end polling immediately', async () => {
  const controller = new AbortController();
  let calls = serve(() => { controller.abort(); return brokenBody({}); });
  await assert.rejects(run(undefined, controller.signal), { name: 'AbortError' });
  assert.equal(calls.length, 2);
  mock.restoreAll();
  calls = serve(() => Response.json({ status: 'failed', record: null, error: 'It broke.', events: [] }));
  await assert.rejects(run(), { message: 'It broke.' });
  assert.equal(calls.length, 2);
  mock.restoreAll();
  calls = serve(() => Response.json({ status: 'running', record: null, error: null, events: [{ seq: 0 }] }));
  await assert.rejects(run(() => { throw new Error('listener'); }), { message: 'listener' });
  assert.equal(calls.length, 2);
});
test('a saved run is fetched by id, and a subject is removed in one request', async () => {
  serve(done, status(404), status(503));
  assert.equal((await getRunById(config, runId(1)))?.run_id, runId(1));
  assert.equal(await getRunById(config, runId(2)), null);
  await assert.rejects(getRunById(config, runId(1)), { status: 503 });
  mock.restoreAll();
  const calls = serve(() => Response.json({ ok: true }));
  await removeSubject(config, makeRecord(1));
  assert.deepEqual(calls, [{ url: `/api/runs/${runId(1)}?scope=subject`, method: 'DELETE' }]);
});
