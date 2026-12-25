import type { BusinessQuestion, EntityMemory, EvidenceMode, Mission, RunEvent, RunRecord, RunStatus } from '@/lib/types/contracts';

export interface StoredRun {
  status: RunStatus;
  mission: Mission;
  record: RunRecord | null;
  error: string | null;
}

/** Every read and write is scoped to one user. entityKey is `memoryEntityKey(mission.target, evidenceMode)`. */
export interface RunStore {
  createRun(i: { runId: string; userId: string; mission: Mission; evidenceMode: EvidenceMode; parentRunId?: string | null }): Promise<void>;
  loadMemory(i: { userId: string; entityKey: string; mission: Mission }): Promise<EntityMemory>;
  /** Events already stored under the same (run_id, seq) are left as they are. */
  appendEvents(userId: string, events: RunEvent[]): Promise<void>;
  /** Events with seq > afterSeq, in order. Pass -1 for all. */
  listEvents(userId: string, runId: string, afterSeq: number): Promise<RunEvent[]>;
  /** Atomic, and a no-op for a run that is already completed. Challenge runs never change memory. */
  saveRecord(userId: string, record: RunRecord): Promise<void>;
  /** Never overrides a completed run. */
  failRun(userId: string, runId: string, message: string): Promise<void>;
  getRun(userId: string, runId: string): Promise<StoredRun | null>;
  /** Completed runs, newest first. Challenges are left out: they belong to their parent run. */
  listRuns(userId: string, limit: number): Promise<RunRecord[]>;
  deleteRun(userId: string, runId: string): Promise<void>;
  /** Deletes every run on a subject, over all time windows, and everything learned from them. */
  deleteSubject(i: { userId: string; entityKey: string; missionType: BusinessQuestion }): Promise<void>;
}
