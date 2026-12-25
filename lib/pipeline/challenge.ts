import { SOURCE_IDS, SOURCES } from '@/lib/catalog/sources';
import { runModelStack } from '@/lib/model-stack';
import { buildReadout } from '@/lib/readout/build';
import type { Modification, RunRecord, SourceGroup, SourceId } from '@/lib/types/contracts';
import { memoryEntityKey } from '@/lib/types/keys';

/** Re-scores a run's own evidence with some sources left out. Pure: runs in the browser or on the server. */
export function applyChallenge(base: RunRecord, modification: Modification, runId: string, nowIso: string): RunRecord {
  const exclude = [...new Set(modification.exclude_sources)];
  const model = runModelStack({
    // Score at the original moment so the only difference is the evidence that was left out.
    runId, mission: base.mission, entityKey: memoryEntityKey(base.mission.target, base.evidence_mode), signals: base.raw_signals, series: base.series,
    sources: base.sources.map(({ source, status }) => ({ source, status })),
    memory: base.memory_before, weights: base.model.weights, nowIso: base.created_at, excludeSources: exclude,
  });
  const out = new Set(exclude);
  const evidence = base.evidence.filter((e) => !out.has(e.source));
  const readout = buildReadout({
    mission: base.mission, model, sources: base.sources, series: base.series, evidence,
    prior: base.memory_before.prior_run, excluded: exclude,
  });
  // What moved since last time is a fact about the full evidence. Leaving a source out must not rewrite it.
  readout.what_changed = base.readout.what_changed;
  for (const d of readout.dimensions) d.change = base.readout.dimensions.find((x) => x.id === d.id)?.change ?? null;
  return {
    ...base, run_id: runId, parent_run_id: base.run_id, modification: { ...modification, exclude_sources: exclude },
    created_at: base.created_at, completed_at: nowIso, model,
    readout,
  };
}

const listGroups = (labels: string[]) => labels.join(' and ').toLowerCase();

export function modificationFor(kind: 'exclude' | 'only', groups: SourceGroup[]): Modification {
  const wanted = new Set(groups);
  const chosen = SOURCE_IDS.filter((id) => wanted.has(SOURCES[id].group));
  const exclude_sources: SourceId[] = kind === 'exclude' ? chosen : SOURCE_IDS.filter((id) => !chosen.includes(id));
  // One name per group: its first source stands for the others.
  const names = chosen.filter((id, i) => chosen.findIndex((other) => SOURCES[other].group === SOURCES[id].group) === i).map((id) => SOURCES[id].label);
  return { exclude_sources, label: kind === 'exclude' ? `without ${listGroups(names)}` : `${listGroups(names)} only` };
}
