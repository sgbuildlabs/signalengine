import type { HttpClient } from '@/lib/agents/http';
import type { RunStore } from '@/lib/storage/run-store';
import type { AgentResult, EntityMemory, EvidenceMode, Mission, RunEvent, RunRecord, StorageMode } from '@/lib/types/contracts';
import { memoryEntityKey } from '@/lib/types/keys';
import type { Job, JobPayload, JobQueue } from './queue';
import { backoffMs, errorText, isTerminal, TerminalJobError } from './retry';

/** The parts of lib/pipeline/execute this module relies on. Pausing is signalled by an error named RunPausedError. */
export type ExecuteRun = (input: {
  runId: string; mission: Mission; evidenceMode: EvidenceMode; storageMode: StorageMode; memory: EntityMemory; now: Date;
  http?: HttpClient; done?: AgentResult[]; onAgentResult?(r: AgentResult): void | Promise<void>;
  emit(e: RunEvent): void | Promise<void>; startSeq?: number; deadlineMs?: number;
}) => Promise<RunRecord>;

export interface DrainDeps {
  queue: JobQueue;
  store: RunStore;
  execute: ExecuteRun;
  http?: HttpClient;
  now: () => number;
  /** Operational errors, for the server log. Never shown to users. */
  log?: (message: string) => void;
}
export interface DrainOptions {
  maxJobs?: number;
  /** Stop claiming, and pause collection, after this long. Leave the platform room to score and save afterwards. */
  wallMs?: number;
  /** Must exceed the platform's function limit, or a live worker could lose its job. */
  lockSeconds?: number;
  /** Do not start a job with less time than this left. */
  minSliceMs?: number;
}
export type JobOutcome = 'succeeded' | 'paused' | 'retried' | 'failed' | 'lost' | 'error';
export type DrainSummary = { claimed: number } & Record<JobOutcome, number>;

export const FAILED_MESSAGE = 'This run could not be completed. Please start it again.';

export async function drainJobs(deps: DrainDeps, opts: DrainOptions = {}): Promise<DrainSummary> {
  const { maxJobs = 3, wallMs = 45_000, lockSeconds = 330, minSliceMs = 5_000 } = opts;
  const deadline = deps.now() + wallMs;
  const summary: DrainSummary = { claimed: 0, succeeded: 0, paused: 0, retried: 0, failed: 0, lost: 0, error: 0 };
  while (summary.claimed < maxJobs && (summary.claimed === 0 || deadline - deps.now() >= minSliceMs)) {
    const job = await deps.queue.claim(lockSeconds);
    if (!job) break;
    summary.claimed++;
    try {
      summary[await processJob(deps, job, deadline)]++;
    } catch (error) {
      // The outcome itself could not be written. The lock goes stale and another worker picks the job up.
      summary.error++;
      deps.log?.(`job ${job.job_id}: ${errorText(error)}`);
    }
  }
  return summary;
}

async function processJob(deps: DrainDeps, job: Job, deadlineMs: number): Promise<JobOutcome> {
  const { queue, store, now } = deps;
  const { user_id: userId, run_id: runId } = job;
  const lockHeld = (held: boolean, outcome: JobOutcome): JobOutcome => (held ? outcome : 'lost');

  const payload: JobPayload = { ...job.payload, completed_agents: [...job.payload.completed_agents] };
  const resumedWith = payload.completed_agents.length;
  let lost = false;
  let closed = false;
  let nextSeq = 0;
  let progress = 0;

  // Events only show progress. Failing to store one must not fail the run.
  const emit = async (event: RunEvent) => {
    if (lost || closed) return;
    nextSeq = Math.max(nextSeq, event.seq + 1);
    progress = event.progress;
    try { await store.appendEvents(userId, [event]); } catch (error) { deps.log?.(`run ${runId}: ${errorText(error)}`); }
  };
  /** The last word of this attempt: a straggler from execute() can no longer take its seq. */
  const emitLast = async (e: Pick<RunEvent, 'kind' | 'phase' | 'detail' | 'progress' | 'partial_result'>) => {
    const written = emit({ ...e, run_id: runId, seq: nextSeq, agent: null, ts: new Date(now()).toISOString() });
    closed = true;
    await written;
  };
  const emitDone = (failed: boolean) => emitLast({
    kind: 'done', phase: failed ? 'failed' : 'finalizing', detail: failed ? FAILED_MESSAGE : 'Readout ready',
    progress: 1, partial_result: { status: failed ? 'failed' : 'completed' },
  });
  const checkpoint = async () => {
    if (!lost && !(await queue.checkpoint(job, { ...payload, completed_agents: [...payload.completed_agents] }))) lost = true;
  };

  try {
    const run = await store.getRun(userId, runId);
    if (!run) return lockHeld(await queue.fail(job, 'run not found'), 'failed');
    // A worker crashed between finishing the run and finishing the job.
    if (run.status === 'failed') return lockHeld(await queue.fail(job, run.error ?? 'run failed'), 'failed');
    const events = await store.listEvents(userId, runId, -1);
    nextSeq = (events.at(-1)?.seq ?? -1) + 1;
    progress = events.at(-1)?.progress ?? 0;
    if (run.status === 'completed') {
      if (!events.some((e) => e.kind === 'done')) await emitDone(false);
      return lockHeld(await queue.succeed(job), 'succeeded');
    }
    if (job.attempts > job.max_attempts) throw new TerminalJobError('the last attempt did not finish');

    // Agents finish concurrently; writing one checkpoint at a time keeps an older one from landing last.
    let writes: Promise<void> = Promise.resolve();
    const evidenceMode = payload.evidence_mode;
    const record = await deps.execute({
      runId, mission: run.mission, evidenceMode, storageMode: 'supabase', now: new Date(now()), http: deps.http,
      memory: await store.loadMemory({ userId, entityKey: memoryEntityKey(run.mission.target, evidenceMode), mission: run.mission }),
      done: payload.completed_agents.slice(), startSeq: nextSeq, deadlineMs, emit,
      onAgentResult: (result) => {
        payload.phase = 'fetching';
        payload.completed_agents.push(result);
        writes = writes.then(checkpoint).catch((error) => deps.log?.(`job ${job.job_id}: ${errorText(error)}`));
        return writes;
      },
    });
    payload.phase = 'persisting';
    // Also renews the lock, and stops here if the run was deleted or taken over meanwhile.
    await checkpoint();
    if (lost) return 'lost';
    await store.saveRecord(userId, record);
    await emitDone(false);
    return lockHeld(await queue.succeed(job), 'succeeded');
  } catch (error) {
    if (lost) return 'lost';
    if ((error as Error | null)?.name === 'RunPausedError') {
      // A slice that collected something is free. One that got nowhere counts, so a run cannot pause forever.
      const progressed = payload.completed_agents.length > resumedWith;
      if (progressed || job.attempts < job.max_attempts) return lockHeld(await queue.pause(job, payload, progressed), 'paused');
    }
    const message = errorText(error);
    deps.log?.(`job ${job.job_id} attempt ${job.attempts}: ${message}`);
    if (!isTerminal(error) && job.attempts < job.max_attempts) {
      const rescheduled = await queue.retry(job, payload, message, new Date(now() + backoffMs(job.attempts)));
      if (rescheduled) await emitLast({ kind: 'milestone', phase: 'waiting', detail: 'This is taking longer than usual. Trying again shortly.', progress });
      return lockHeld(rescheduled, 'retried');
    }
    // Confirm the lock before telling the user: another worker may be about to succeed.
    await checkpoint();
    if (lost) return 'lost';
    await store.failRun(userId, runId, FAILED_MESSAGE);
    await emitDone(true);
    return lockHeld(await queue.fail(job, message), 'failed');
  }
}
