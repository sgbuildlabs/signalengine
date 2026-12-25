import { SIGNALS } from '@/lib/catalog/signals';
import type { DimensionId, DimensionScore, PriorRunSummary, Signal } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { byKey, sum } from './util';

export const loadingOf = (s: Signal, id: DimensionId) => SIGNALS[s.signal_type]?.loadings[id] ?? 0;

/**
 * Pass only signals with a usable baseline: one that cannot be judged must not read as "steady".
 * Driver shares are signed (+ pushes the dimension up) and their sizes add to 1.
 */
export function scoreDimensions(signals: Signal[], selected: DimensionId[], priorRun: PriorRunSummary | null): DimensionScore[] {
  return selected.map((id) => {
    const parts = signals
      .map((s) => ({ s, loading: loadingOf(s, id), weight: s.final_weight ?? 0 }))
      .filter((p) => p.loading !== 0 && p.weight > 0)
      .map((p) => ({ ...p, pull: p.loading * (p.s.z_score ?? 0) * p.weight + 0 }));
    const capacity = sum(parts.map((p) => Math.abs(p.loading) * p.weight));
    const totalPull = sum(parts.map((p) => Math.abs(p.pull)));
    return {
      id,
      intensity: capacity > 0 ? sum(parts.map((p) => p.pull)) / capacity : null,
      previous: priorRun?.dimensions[id] ?? null,
      drivers: parts
        .map((p) => ({ source: p.s.source, signal_type: p.s.signal_type, share: totalPull > 0 ? p.pull / totalPull : 0 }))
        .sort((a, b) => Math.abs(b.share) - Math.abs(a.share) || byKey(signalKey(a), signalKey(b))),
    };
  });
}
