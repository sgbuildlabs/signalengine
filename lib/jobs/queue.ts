import type { SupabaseClient } from '@supabase/supabase-js';
import { unwrap } from '@/lib/storage/errors';
import { toJsonb } from '@/lib/storage/json';
import type { AgentResult, EvidenceMode } from '@/lib/types/contracts';
import { MAX_ATTEMPTS } from './retry';

export type JobPhase = 'planning' | 'fetching' | 'modeling' | 'persisting';
export interface JobPayload {
  evidence_mode: EvidenceMode;
  phase: JobPhase;
  /** Checkpoint: sources that already answered are not asked again. */
  completed_agents: AgentResult[];
}
export interface Job {
  job_id: string;
  user_id: string;
  run_id: string;
  payload: JobPayload;
  /** Includes the current attempt. */
  attempts: number;
  max_attempts: number;
  lock_token: string;
}

/**
 * Every method after claim() only works for the worker holding the lock. It returns false when the lock was lost
 * (reclaimed as stale, or the run was deleted): the worker must then stop without writing anything else.
 */
export interface JobQueue {
  /** One job per run: enqueuing the same run again does nothing. */
  enqueue(i: { userId: string; runId: string; evidenceMode: EvidenceMode }): Promise<void>;
  claim(lockSeconds: number): Promise<Job | null>;
  /** Saves progress and renews the lock. */
  checkpoint(job: Job, payload: JobPayload): Promise<boolean>;
  /** Hands the job back, due now. freeAttempt gives the current attempt back. */
  pause(job: Job, payload: JobPayload, freeAttempt: boolean): Promise<boolean>;
  retry(job: Job, payload: JobPayload, error: string, availableAt: Date): Promise<boolean>;
  succeed(job: Job): Promise<boolean>;
  fail(job: Job, error: string): Promise<boolean>;
}

export const JOB_TYPE = 'run_pipeline';
export const newPayload = (evidence_mode: EvidenceMode): JobPayload => ({ evidence_mode, phase: 'planning', completed_agents: [] });
const released = { locked_at: null, lock_token: null };

/** Expects a service-role client. */
export function createSupabaseQueue(client: SupabaseClient): JobQueue {
  async function update(job: Job, action: string, values: Record<string, unknown>): Promise<boolean> {
    const rows = unwrap(await client.from('jobs').update({ ...values, updated_at: new Date().toISOString() })
      .eq('job_id', job.job_id).eq('lock_token', job.lock_token).eq('status', 'running').select('job_id'), action);
    return rows !== null && rows.length > 0;
  }
  return {
    async enqueue({ userId, runId, evidenceMode }) {
      unwrap(await client.from('jobs').upsert({
        user_id: userId, run_id: runId, job_type: JOB_TYPE, status: 'queued', payload: newPayload(evidenceMode), max_attempts: MAX_ATTEMPTS,
      }, { onConflict: 'run_id,job_type', ignoreDuplicates: true }), 'enqueue job');
    },
    async claim(lockSeconds) {
      const rows = unwrap(await client.rpc('claim_job', { p_lock_seconds: lockSeconds }), 'claim job') as Job[];
      return rows[0] ?? null;
    },
    checkpoint: (job, payload) => update(job, 'checkpoint job', { payload: toJsonb(payload), locked_at: new Date().toISOString() }),
    pause: (job, payload, freeAttempt) => update(job, 'pause job', {
      ...released, status: 'retry_scheduled', payload: toJsonb(payload), available_at: new Date().toISOString(),
      attempts: job.attempts - (freeAttempt ? 1 : 0),
    }),
    retry: (job, payload, error, availableAt) => update(job, 'reschedule job', {
      ...released, status: 'retry_scheduled', payload: toJsonb(payload), last_error: error, available_at: availableAt.toISOString(),
    }),
    // The run record holds the evidence from here on; the checkpoint is dead weight.
    succeed: (job) => update(job, 'finish job', { ...released, status: 'succeeded', last_error: null, payload: { ...job.payload, completed_agents: [] } }),
    fail: (job, error) => update(job, 'fail job', { ...released, status: 'failed', last_error: error, payload: { ...job.payload, completed_agents: [] } }),
  };
}
