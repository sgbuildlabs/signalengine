import { newPayload, type Job, type JobPayload, type JobQueue } from './queue';
import { MAX_ATTEMPTS } from './retry';

export interface MemoryJob extends Omit<Job, 'lock_token'> {
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'retry_scheduled';
  lock_token: string | null;
  lockedAt: number;
  availableAt: number;
  last_error: string | null;
}

/** In-process JobQueue with the same rules as the database one. For tests and local development. */
export function createMemoryQueue(now: () => number = Date.now): JobQueue & { jobs: MemoryJob[] } {
  const jobs: MemoryJob[] = [];
  let tokens = 0;
  const update = async (job: Job, change: Partial<MemoryJob>) => {
    const row = jobs.find((j) => j.job_id === job.job_id && j.status === 'running' && j.lock_token === job.lock_token);
    if (row) Object.assign(row, structuredClone(change));
    return row !== undefined;
  };
  const cleared = (job: Job): JobPayload => ({ ...job.payload, completed_agents: [] });
  return {
    jobs,
    async enqueue({ userId, runId, evidenceMode }) {
      if (jobs.some((j) => j.run_id === runId)) return;
      jobs.push({
        job_id: `job-${jobs.length + 1}`, user_id: userId, run_id: runId, payload: newPayload(evidenceMode), attempts: 0, max_attempts: MAX_ATTEMPTS,
        status: 'queued', lock_token: null, lockedAt: 0, availableAt: now(), last_error: null,
      });
    },
    async claim(lockSeconds) {
      const t = now();
      const row = jobs
        .filter((j) => (j.status === 'running' ? j.lockedAt < t - lockSeconds * 1000 : (j.status === 'queued' || j.status === 'retry_scheduled') && j.availableAt <= t))
        .sort((a, b) => a.availableAt - b.availableAt)[0];
      if (!row) return null;
      const lock_token = `lock-${++tokens}`;
      Object.assign(row, { status: 'running', lockedAt: t, lock_token, attempts: row.attempts + 1 });
      const { job_id, user_id, run_id, payload, attempts, max_attempts } = structuredClone(row);
      return { job_id, user_id, run_id, payload, attempts, max_attempts, lock_token };
    },
    checkpoint: (job, payload) => update(job, { payload, lockedAt: now() }),
    pause: (job, payload, freeAttempt) => update(job, {
      status: 'retry_scheduled', lock_token: null, payload, availableAt: now(), attempts: job.attempts - (freeAttempt ? 1 : 0),
    }),
    retry: (job, payload, error, availableAt) => update(job, {
      status: 'retry_scheduled', lock_token: null, payload, last_error: error, availableAt: availableAt.getTime(),
    }),
    succeed: (job) => update(job, { status: 'succeeded', lock_token: null, last_error: null, payload: cleared(job) }),
    fail: (job, error) => update(job, { status: 'failed', lock_token: null, last_error: error, payload: cleared(job) }),
  };
}
