import { RULES } from '@/lib/catalog/rules';
import { defaultHttp, outcomeOf, resolveEntity, runAgents } from '@/lib/agents';
import { pageFor } from '@/lib/agents/entity';
import type { HttpClient } from '@/lib/agents/http';
import { isCompany, SOURCES } from '@/lib/catalog/sources';
import { runModelStack } from '@/lib/model-stack';
import { buildReadout } from '@/lib/readout/build';
import type {
  AgentResult, EntityMemory, EvidenceMode, Mission, RunEvent, RunEventKind, RunRecord, SourceId, StorageMode,
} from '@/lib/types/contracts';
import { memoryEntityKey } from '@/lib/types/keys';

/** Out of time before scoring. Agent results already handed to onAgentResult can be passed back as `done`. */
export class RunPausedError extends Error {
  constructor() { super('Run paused: time budget reached'); this.name = 'RunPausedError'; }
}

/** Every request made through the result also stops with `signal`. */
const stoppable = (http: HttpClient, signal: AbortSignal): HttpClient => {
  const both = (own?: AbortSignal) => (own ? AbortSignal.any([own, signal]) : signal);
  return { json: (url, o) => http.json(url, { ...o, signal: both(o.signal) }), text: (url, o) => http.text(url, { ...o, signal: both(o.signal) }) };
};

export async function executeRun(input: {
  runId: string; parentRunId?: string | null; mission: Mission; evidenceMode: EvidenceMode; storageMode: StorageMode;
  memory: EntityMemory; now: Date; http?: HttpClient; done?: AgentResult[];
  onAgentResult?(r: AgentResult): void | Promise<void>; emit(e: RunEvent): void | Promise<void>;
  startSeq?: number; deadlineMs?: number;
  /** Stops the run when nobody is waiting for it any more. */
  signal?: AbortSignal;
}): Promise<RunRecord> {
  const { runId, memory, now, signal } = input;
  let { mission } = input;
  let seq = input.startSeq ?? 0;
  // Agents report concurrently; a chain keeps events in order for the reader.
  let tail: Promise<void> = Promise.resolve();
  const emit = (kind: RunEventKind, phase: string, detail: string, progress: number, agent: string | null = null, partial_result?: unknown) => {
    const event: RunEvent = { run_id: runId, seq: seq++, kind, agent, phase, detail, progress, partial_result, ts: new Date().toISOString() };
    tail = tail.then(() => input.emit(event));
    return tail;
  };
  const checkpoint = () => {
    signal?.throwIfAborted();
    if (input.deadlineMs && Date.now() > input.deadlineMs) throw new RunPausedError();
  };

  await emit('milestone', 'planning', `Working out where to look for ${mission.target}`, 0.03);
  const entity = await resolveEntity({ target: mission.target, targetType: mission.target_type, mode: input.evidenceMode, http: input.http && signal ? stoppable(input.http, signal) : input.http });
  if (entity.is_topic) mission = { ...mission, target_type: 'offering' };
  // The page can start its web study now, next to the records and not after them.
  await emit('milestone', 'resolved', `Found ${entity.name}`, 0.05, null, { entity, topic: !isCompany(mission.target_type) });
  checkpoint();

  let finished = input.done?.length ?? 0;
  const total = Object.keys(SOURCES).length;
  const results = await runAgents({
    entity, mission, now, mode: input.evidenceMode, snapshot: memory.run_count, http: input.http, done: input.done, signal,
    onStart: (source: SourceId) => emit('agent_update', 'fetching', SOURCES[source].activity, 0.05 + (finished / total) * 0.6, source, { state: 'started' }),
    onResult: async (r) => {
      finished++;
      await input.onAgentResult?.(r);
      const outcome = outcomeOf(r);
      const ok = r.status === 'success' || r.status === 'partial';
      await emit(ok ? 'agent_update' : 'agent_error', 'fetching',
        ok ? `${SOURCES[outcome.source].label} reported` : outcome.message ?? 'Did not report', 0.05 + (finished / total) * 0.6,
        r.agent, { state: 'finished', status: r.status, records: r.records_returned, found: r.evidence.slice(0, 1).map((e) => e.title) });
    },
  });
  await tail;
  checkpoint();
  // Wikipedia did not answer at first but did when its agent asked. That reply is remembered, so this costs nothing.
  const wiki = results.find((r) => r.agent === 'WIKIMEDIA')?.status;
  if (input.evidenceMode === 'live' && entity.wikipedia_title === undefined && (wiki === 'success' || wiki === 'partial' || wiki === 'no_data')) {
    const page = await pageFor(entity, mission.target_type, input.http ?? defaultHttp(), AbortSignal.timeout(3_000)).catch(() => null);
    if (page) { entity.wikipedia_title = page.title; if (page.title) entity.description = page.description; }
  }

  const sources = results.map(outcomeOf);
  const raw_signals = results.flatMap((r) => r.signals);
  const series = results.flatMap((r) => r.series);
  const evidence = results.flatMap((r) => r.evidence);
  const model = runModelStack({
    runId, mission, entityKey: memoryEntityKey(mission.target, input.evidenceMode), signals: raw_signals, series, memory, nowIso: now.toISOString(),
    sources: sources.map(({ source, status }) => ({ source, status })),
  });
  for (const [i, layer] of model.layers.entries()) {
    await emit('model_update', layer.phase, layer.detail, 0.68 + (i / model.layers.length) * 0.22);
  }

  const readout = buildReadout({ mission, model, sources, series, evidence, prior: memory.prior_run });
  const record: RunRecord = {
    run_id: runId, parent_run_id: input.parentRunId ?? null, modification: null, mission, entity,
    evidence_mode: input.evidenceMode, storage_mode: input.storageMode, status: 'completed',
    created_at: now.toISOString(), completed_at: new Date().toISOString(),
    sources, raw_signals, series, evidence, memory_before: memory, model, readout, rules: RULES,
  };
  // The caller emits `done` once the record is safely stored.
  await tail;
  return record;
}

/** The final event, sent after persistence so "done" always means "readable". */
export const doneEvent = (runId: string, seq: number): RunEvent => ({
  run_id: runId, seq, kind: 'done', agent: null, phase: 'finalizing', detail: 'Readout ready', progress: 1, ts: new Date().toISOString(),
});
