import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drainJobs, FAILED_MESSAGE, type ExecuteRun } from '@/lib/jobs/drain';
import { createMemoryQueue } from '@/lib/jobs/memory-queue';
import { backoffMs, errorText, isTerminal, TerminalJobError } from '@/lib/jobs/retry';
import { StoreError } from '@/lib/storage/errors';
import { createMemoryStore } from '@/lib/storage/memory-store';
import { emptyMemory, memoryEntityKey } from '@/lib/types/keys';
import { agentResult, makeRecord, mission, runId, USER_A } from '@/supabase/tests/fixtures';

class RunPausedError extends Error { constructor() { super('paused'); this.name = 'RunPausedError'; } }

async function setup(runs = 1) {
  let t = Date.UTC(2026, 0, 1);
  const clock = { now: () => t, advance: (ms: number) => { t += ms; } };
  const store = createMemoryStore();
  const queue = createMemoryQueue(clock.now);
  for (let n = 1; n <= runs; n++) {
    await store.createRun({ runId: runId(n), userId: USER_A, mission, evidenceMode: 'live' });
    await queue.enqueue({ userId: USER_A, runId: runId(n), evidenceMode: 'live' });
  }
  const logs: string[] = [];
  const drain = (execute: ExecuteRun, opts = {}) => drainJobs({ queue, store, execute, now: clock.now, log: (m) => logs.push(m) }, opts);
  const events = () => store.listEvents(USER_A, runId(1), -1);
  return { store, queue, clock, drain, events, logs };
}
const numberOf = (id: string) => Number(id.slice(-12));
const event = (run_id: string, seq: number, detail = 'working') => ({ run_id, seq, kind: 'milestone' as const, agent: null, phase: 'planning', detail, progress: 0.4, ts: '2026-01-01T00:00:00.000Z' });
const succeed: ExecuteRun = async (i) => { await i.emit(event(i.runId, i.startSeq ?? 0)); return makeRecord(numberOf(i.runId)); };

test('a job runs with the stored mission and ends saved, announced and finished', async () => {
  const s = await setup();
  let seen: Parameters<ExecuteRun>[0] | undefined;
  const summary = await s.drain(async (i) => { seen = i; return succeed(i); }, { wallMs: 1000 });
  assert.deepEqual([summary.claimed, summary.succeeded], [1, 1]);
  assert.deepEqual(seen!.mission, mission);
  assert.equal(seen!.deadlineMs, s.clock.now() + 1000);
  assert.deepEqual(seen!.memory, emptyMemory());
  assert.equal((await s.store.getRun(USER_A, runId(1)))?.status, 'completed');
  assert.deepEqual((await s.events()).map((e) => [e.seq, e.kind]), [[0, 'milestone'], [1, 'done']]);
  assert.equal(s.queue.jobs[0].status, 'succeeded');
  assert.equal((await s.drain(succeed)).claimed, 0);
});

test('at most three jobs per drain, and none started without time left', async () => {
  const s = await setup(5);
  assert.equal((await s.drain(succeed)).claimed, 3);
  assert.equal((await s.drain(async (i) => { s.clock.advance(42_000); return succeed(i); }, { wallMs: 45_000 })).claimed, 1);
});

test('a transient failure is retried with growing delays; event numbers continue', async () => {
  const s = await setup();
  let attempts = 0;
  const flaky: ExecuteRun = async (i) => { if (++attempts < 3) { await i.emit(event(i.runId, i.startSeq!)); throw new TypeError('fetch failed', { cause: 'ECONNRESET' }); } return succeed(i); };
  assert.equal((await s.drain(flaky)).retried, 1);
  assert.equal(s.queue.jobs[0].availableAt - s.clock.now(), 15_000);
  assert.match(s.queue.jobs[0].last_error!, /fetch failed/);
  assert.equal((await s.drain(flaky)).claimed, 0, 'not due yet');
  s.clock.advance(15_000);
  await s.drain(flaky);
  assert.equal(s.queue.jobs[0].availableAt - s.clock.now(), 30_000);
  s.clock.advance(30_000);
  assert.equal((await s.drain(flaky)).succeeded, 1);
  assert.deepEqual((await s.events()).map((e) => e.seq), [0, 1, 2, 3, 4, 5]);
  assert.equal((await s.events()).at(-1)!.kind, 'done');
});

test('after eight attempts the run fails with a plain message and one closing event', async () => {
  const s = await setup();
  const broken: ExecuteRun = async () => { throw new Error('upstream secret detail'); };
  for (let i = 1; i < 8; i++) { assert.equal((await s.drain(broken)).retried, 1); s.clock.advance(backoffMs(i)); }
  assert.equal((await s.drain(broken)).failed, 1);
  assert.deepEqual([s.queue.jobs[0].status, s.queue.jobs[0].attempts], ['failed', 8]);
  const run = await s.store.getRun(USER_A, runId(1));
  assert.deepEqual([run?.status, run?.error], ['failed', FAILED_MESSAGE]);
  const events = await s.events();
  assert.deepEqual([events.at(-1)!.kind, events.at(-1)!.phase, events.filter((e) => e.kind === 'done').length], ['done', 'failed', 1]);
  assert.ok(!JSON.stringify(events).includes('secret'));
});

test('a terminal failure is not retried', async () => {
  const s = await setup();
  assert.equal((await s.drain(async () => { throw new TerminalJobError('bad input'); })).failed, 1);
  assert.deepEqual([s.queue.jobs[0].status, s.queue.jobs[0].attempts], ['failed', 1]);
});

test('pausing keeps finished sources and does not use up an attempt', async () => {
  const s = await setup();
  const first: ExecuteRun = async (i) => { await Promise.all(['EDGAR', 'GDELT'].map((a) => i.onAgentResult!(agentResult(a)))); throw new RunPausedError(); };
  assert.equal((await s.drain(first, { maxJobs: 1 })).paused, 1);
  assert.deepEqual([s.queue.jobs[0].attempts, s.queue.jobs[0].availableAt], [0, s.clock.now()]);
  assert.deepEqual(s.queue.jobs[0].payload.completed_agents.map((a) => a.agent), ['EDGAR', 'GDELT']);
  let done: string[] = [];
  assert.equal((await s.drain(async (i) => { done = i.done!.map((d) => d.agent); return succeed(i); })).succeeded, 1);
  assert.deepEqual(done, ['EDGAR', 'GDELT']);
});

test('a run that pauses without progress eventually fails instead of looping', async () => {
  const s = await setup();
  const stuck: ExecuteRun = async () => { throw new RunPausedError(); };
  let paused = 0;
  for (let i = 0; i < 20 && s.queue.jobs[0].status !== 'failed'; i++) paused += (await s.drain(stuck, { maxJobs: 1 })).paused;
  assert.deepEqual([paused, s.queue.jobs[0].status], [7, 'failed']);
});

test('a worker that lost its lock writes nothing more', async () => {
  const s = await setup();
  const summary = await s.drain(async (i) => {
    s.clock.advance(400_000);
    assert.ok(await s.queue.claim(330), 'another worker reclaims the stale job');
    return succeed(i);
  }, { maxJobs: 1 });
  assert.equal(summary.lost, 1);
  assert.equal((await s.store.getRun(USER_A, runId(1)))?.record, null);
  assert.ok(!(await s.events()).some((e) => e.kind === 'done'));
});

test('a crash on the last attempt is closed out by the next worker', async () => {
  const s = await setup();
  s.queue.jobs[0].attempts = 7;
  await s.queue.claim(330);
  s.clock.advance(331_000);
  let executed = false;
  assert.equal((await s.drain(async (i) => { executed = true; return succeed(i); })).failed, 1);
  assert.equal(executed, false);
  assert.equal((await s.store.getRun(USER_A, runId(1)))?.status, 'failed');
});

test('a run already saved by a crashed worker is only announced, not run or counted again', async () => {
  const s = await setup();
  await s.store.saveRecord(USER_A, makeRecord(1));
  assert.equal((await s.drain(async () => assert.fail('must not execute'))).succeeded, 1);
  assert.deepEqual((await s.events()).map((e) => e.kind), ['done']);
  assert.equal((await s.store.loadMemory({ userId: USER_A, entityKey: memoryEntityKey(mission.target, 'live'), mission })).run_count, 1);
});

test('a deleted run ends its job', async () => {
  const s = await setup();
  await s.store.deleteRun(USER_A, runId(1));
  assert.equal((await s.drain(async () => assert.fail('must not execute'))).failed, 1);
});

test('losing progress events does not fail the run; losing the queue is contained', async () => {
  const s = await setup(2);
  const { appendEvents } = s.store;
  s.store.appendEvents = async () => { throw new Error('events down'); };
  assert.equal((await s.drain(succeed, { maxJobs: 1 })).succeeded, 1);
  s.store.appendEvents = appendEvents;
  s.queue.succeed = async () => { throw new StoreError('down', null, 0); };
  s.queue.retry = async () => { throw new StoreError('down', null, 0); };
  assert.equal((await s.drain(succeed)).error, 1);
  assert.ok(s.logs.some((l) => l.includes('events down')));
});

test('enqueue is once per run', async () => {
  const s = await setup();
  await s.queue.enqueue({ userId: USER_A, runId: runId(1), evidenceMode: 'live' });
  assert.equal(s.queue.jobs.length, 1);
});

test('backoff doubles from 15 seconds up to 15 minutes', () => {
  assert.deepEqual([0, 1, 2, 3, 6, 7, 8, 500].map((n) => backoffMs(n) / 1000), [15, 15, 30, 60, 480, 900, 900, 900]);
});

test('error classification', () => {
  const sql = (code: string, status = 400) => new StoreError('x', code, status);
  for (const e of [new TerminalJobError('x'), new RangeError('x'), new TypeError("Cannot read properties of undefined (reading 'x')"), sql('22P02'), sql('23503', 409), sql('42501', 403), { status: 404 }]) assert.equal(isTerminal(e), true, errorText(e));
  for (const e of [new Error('x'), new TypeError('fetch failed'), sql('40001', 500), sql('57014', 500), new StoreError('x', null, 0), { status: 429 }, { status: 503 }, null, undefined, 'text']) assert.equal(isTerminal(e), false, errorText(e));
  assert.equal(errorText(new Error('y'.repeat(5000))).length, 1000);
});
