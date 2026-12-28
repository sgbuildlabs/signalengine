import { applyRunToMemory } from '@/lib/storage/memory-reducer';
import type { EntityMemory, EvidenceMode, Mission, Research, RunRecord } from '@/lib/types/contracts';
import { emptyMemory, memoryEntityKey } from '@/lib/types/keys';

/** With no database, this browser is the product's memory. */
const RUNS = 'signal-engine:runs:v1';
const MEMORY = 'signal-engine:memory:v1';
const MAX_RUNS = 24;

function read<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
const memoryId = (m: Mission, mode: EvidenceMode) => JSON.stringify([memoryEntityKey(m.target, mode), m.business_question, m.horizon_days]);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Stored data can be damaged or written by another version. A run missing what the pages read is dropped, not shown. */
function isUsable(r: RunRecord): boolean {
  return [r?.run_id, r?.mission?.target, r?.mission?.business_question, r?.model?.output?.band].every((v) => typeof v === 'string')
    && !Number.isNaN(Date.parse(r.created_at)) && isObject(r.model.output.explanation)
    && [r.sources, r.evidence, r.raw_signals, r.series, r.model.signals, r.model.dimensions, r.model.hypotheses, r.model.layers].every(Array.isArray)
    && [r.readout?.dimensions, r.readout?.drivers, r.readout?.missing, r.readout?.next_checks, r.readout?.would_change,
      r.readout?.what_changed, r.readout?.confidence_reasons].every(Array.isArray);
}
export const localRuns = (): RunRecord[] => {
  const runs = read<RunRecord[]>(RUNS, []);
  return Array.isArray(runs) ? runs.filter(isUsable) : [];
};
/** Everything remembered, without entries that cannot be read. */
function memories(): Record<string, EntityMemory> {
  const all = read<Record<string, EntityMemory>>(MEMORY, {});
  if (!isObject(all)) return {};
  return Object.fromEntries(Object.entries(all).filter(([, m]) =>
    isObject(m) && isObject(m.beliefs) && isObject(m.weights) && Array.isArray(m.forecasts) && Array.isArray(m.hypotheses)));
}
export const localMemory = (m: Mission, mode: EvidenceMode): EntityMemory => memories()[memoryId(m, mode)] ?? emptyMemory();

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
    const all = memories();
    const id = memoryId(record.mission, record.evidence_mode);
    all[id] = applyRunToMemory(all[id] ?? emptyMemory(), record);
    localStorage.setItem(MEMORY, JSON.stringify(all));
    return saved;
  } catch { return false; }
}
/** Same target and kind of evidence. Older runs may already be shed, so memory is matched on its own. */
export function deleteLocalSubject(run: RunRecord): void {
  const gone = memoryEntityKey(run.mission.target, run.evidence_mode);
  writeRuns(localRuns().filter((r) => memoryEntityKey(r.mission.target, r.evidence_mode) !== gone));
  const kept = Object.entries(memories()).filter(([id]) => !id.startsWith(`[${JSON.stringify(gone)},`));
  try { localStorage.setItem(MEMORY, JSON.stringify(Object.fromEntries(kept))); } catch { /* storage is unavailable, so nothing was kept anyway */ }
}
/** Adds the web study to a brief that is still kept here. Unlike saving a run, this teaches the memory nothing. */
export function attachResearch(runId: string, research: Research): void {
  const runs = localRuns();
  if (runs.some((r) => r.run_id === runId)) writeRuns(runs.map((r) => (r.run_id === runId ? { ...r, research } : r)));
}
export function clearLocal(): void {
  try { localStorage.removeItem(RUNS); localStorage.removeItem(MEMORY); } catch { /* nothing can be stored here, so nothing is */ }
}
