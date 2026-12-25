import { applyRunToMemory } from '@/lib/storage/memory-reducer';
import type { EntityMemory, EvidenceMode, Mission, RunRecord } from '@/lib/types/contracts';
import { emptyMemory, memoryEntityKey } from '@/lib/types/keys';

/** With no database, this browser is the product's memory. */
const RUNS = 'signal-engine:runs:v1';
const MEMORY = 'signal-engine:memory:v1';
const MAX_RUNS = 24;

function read<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
const memoryId = (m: Mission, mode: EvidenceMode) => JSON.stringify([memoryEntityKey(m.target, mode), m.business_question, m.horizon_days]);

export const localRuns = (): RunRecord[] => {
  const runs = read<RunRecord[]>(RUNS, []);
  return Array.isArray(runs) ? runs.filter((r) => r?.run_id && r.readout && r.model) : [];
};
export const localMemory = (m: Mission, mode: EvidenceMode): EntityMemory => read<Record<string, EntityMemory>>(MEMORY, {})[memoryId(m, mode)] ?? emptyMemory();

function writeRuns(runs: RunRecord[]): boolean {
  let keep = runs.slice(0, MAX_RUNS);
  // Storage is finite: shed the oldest runs rather than lose the newest one.
  for (;;) {
    try { localStorage.setItem(RUNS, JSON.stringify(keep)); return true; } catch {
      if (keep.length <= 1) return false;
      keep = keep.slice(0, Math.ceil(keep.length / 2));
    }
  }
}
/** Returns false when the browser refused to store the run (private mode, no space). */
export function saveLocalRun(record: RunRecord): boolean {
  const saved = writeRuns([record, ...localRuns().filter((r) => r.run_id !== record.run_id)]);
  try {
    const all = read<Record<string, EntityMemory>>(MEMORY, {});
    const id = memoryId(record.mission, record.evidence_mode);
    all[id] = applyRunToMemory(all[id] ?? emptyMemory(), record);
    localStorage.setItem(MEMORY, JSON.stringify(all));
    return saved;
  } catch { return false; }
}
/** Removing the last run on a subject also forgets what was learned from it, as the database does. */
export function deleteLocalRun(runId: string): void {
  const runs = localRuns();
  const gone = runs.find((r) => r.run_id === runId);
  if (!gone) return;
  const rest = runs.filter((r) => r.run_id !== runId);
  writeRuns(rest);
  const id = memoryId(gone.mission, gone.evidence_mode);
  if (rest.some((r) => memoryId(r.mission, r.evidence_mode) === id)) return;
  const all = read<Record<string, EntityMemory>>(MEMORY, {});
  delete all[id];
  try { localStorage.setItem(MEMORY, JSON.stringify(all)); } catch { /* storage is unavailable, so nothing was kept anyway */ }
}
export function clearLocal(): void { localStorage.removeItem(RUNS); localStorage.removeItem(MEMORY); }
