import type { EntityMemory, EvidenceMode, Mission, RunEvent } from '@/lib/types/contracts';
import { emptyMemory, memoryEntityKey } from '@/lib/types/keys';
import { applyRunToMemory, isBaseline, isChallenge } from './memory-reducer';
import type { RunStore, StoredRun } from './run-store';

interface Row extends StoredRun { runId: string; userId: string; evidenceMode: EvidenceMode; parentRunId: string | null; events: RunEvent[] }

const memoryId = (userId: string, entity: string, m: Mission) => JSON.stringify([userId, entity, m.business_question, m.horizon_days]);
const idOf = (row: Row) => memoryId(row.userId, memoryEntityKey(row.mission.target, row.evidenceMode), row.mission);

/** In-process RunStore with the same rules as the database one. For tests and local development. */
export function createMemoryStore(): RunStore {
  const runs = new Map<string, Row>();
  const memories = new Map<string, EntityMemory>();
  const completed: string[] = [];
  const own = (userId: string, runId: string) => {
    const row = runs.get(runId);
    return row?.userId === userId ? row : undefined;
  };
  const teaches = (row: Row) => row.status === 'completed' && !row.parentRunId && row.record !== null && isBaseline(row.record);

  function create({ runId, userId, mission, evidenceMode, parentRunId }: Parameters<RunStore['createRun']>[0]): Row {
    if (runs.has(runId)) throw new Error('Could not create run: it already exists');
    if (parentRunId && !own(userId, parentRunId)) throw new Error('Could not create run: unknown parent run');
    const row: Row = { runId, userId, evidenceMode, parentRunId: parentRunId ?? null, status: 'queued', mission: structuredClone(mission), record: null, error: null, events: [] };
    runs.set(runId, row);
    return row;
  }

  return {
    async createRun(input) { create(input); },
    async loadMemory({ userId, entityKey, mission }) {
      return structuredClone(memories.get(memoryId(userId, entityKey, mission)) ?? emptyMemory());
    },
    async appendEvents(userId, events) {
      for (const e of events) {
        const row = own(userId, e.run_id);
        if (!row) throw new Error('Could not append events: unknown run');
        if (!row.events.some((x) => x.seq === e.seq)) row.events.push(structuredClone(e));
      }
    },
    async listEvents(userId, runId, afterSeq) {
      return structuredClone((own(userId, runId)?.events ?? []).filter((e) => e.seq > afterSeq).sort((a, b) => a.seq - b.seq));
    },
    async saveRecord(userId, record) {
      if (record.status !== 'completed') throw new TypeError('Only a completed run can be saved');
      const row = own(userId, record.run_id) ?? create({
        runId: record.run_id, userId, mission: record.mission, evidenceMode: record.evidence_mode, parentRunId: record.parent_run_id,
      });
      if (row.status === 'completed') return;
      Object.assign(row, { status: 'completed', record: structuredClone(record), error: null });
      completed.push(row.runId);
      if (teaches(row)) memories.set(idOf(row), applyRunToMemory(memories.get(idOf(row)) ?? emptyMemory(), structuredClone(record)));
    },
    async failRun(userId, runId, message) {
      const row = own(userId, runId);
      if (row && row.status !== 'completed') Object.assign(row, { status: 'failed', error: message });
    },
    async getRun(userId, runId) {
      const row = own(userId, runId);
      return row ? structuredClone({ status: row.status, mission: row.mission, record: row.record, error: row.error }) : null;
    },
    async listRuns(userId, limit) {
      return [...completed].reverse().flatMap((id) => {
        const row = own(userId, id);
        return row?.record && !row.parentRunId && !isChallenge(row.record) ? row.record : [];
      }).slice(0, limit).map((r) => structuredClone(r));
    },
    async deleteRun(userId, runId) {
      const row = own(userId, runId);
      if (!row) return;
      runs.delete(runId);
      for (const [id, r] of runs) if (r.parentRunId === runId) runs.delete(id);
      const key = idOf(row);
      if (![...runs.values()].some((r) => teaches(r) && idOf(r) === key)) memories.delete(key);
    },
    async deleteSubject({ userId, entityKey, missionType }) {
      for (const [id, r] of runs) {
        if (r.userId === userId && memoryEntityKey(r.mission.target, r.evidenceMode) === entityKey && r.mission.business_question === missionType) {
          runs.delete(id);
          memories.delete(idOf(r));
        }
      }
    },
  };
}
