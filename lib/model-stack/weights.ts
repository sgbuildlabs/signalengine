import { SIGNALS } from '@/lib/catalog/signals';
import { SOURCES } from '@/lib/catalog/sources';
import type { DimensionId, Forecast, SourceId, WeightState } from '@/lib/types/contracts';
import { directionHit, sum } from './util';

/** Shrinks learned weight towards the default until there is a track record, then applies the source cap. */
export function effectiveWeight(defaultWeight: number, observed: number | null, sampleN: number, cap = Infinity): number {
  if (observed === null || !Number.isFinite(observed)) return Math.min(defaultWeight, cap);
  const trust = sampleN < 20 ? 0.2 : sampleN < 100 ? 0.5 : 0.8;
  return Math.min((1 - trust) * defaultWeight + trust * observed, cap);
}

/**
 * On readings with nothing to predict, "it will return to normal" is still right 3 times in 4, because an
 * unusual reading is usually followed by a more usual one. A source must beat that to show skill.
 */
export const NOISE_HIT_RATE = 0.75;
const MIN_RECORD = 20;

/**
 * Folds newly resolved forecasts into a source's track record. The learned weight falls below the default
 * when calls are worse than chance, and rises above it only once enough of them beat the return-to-normal
 * baseline: `baseline` is that baseline's measured hit rate on this source's history, when known.
 */
export function updateWeightState(source: SourceId, prior: WeightState | undefined, resolved: Forecast[], baseline: number | null = null): WeightState {
  const state = prior ?? { hit_rate: null, sample_n: 0, observed_weight: null };
  const judged = resolved
    .filter((f) => f.source === source && f.actual !== null)
    .map((f) => directionHit(f.baseline, f.predicted, f.actual!))
    .filter((h) => h !== null);
  if (judged.length === 0) return { ...state };
  const sample_n = state.sample_n + judged.length;
  const hit_rate = ((state.hit_rate ?? 0) * state.sample_n + judged.filter(Boolean).length) / sample_n;
  const { default_weight, default_weight_cap } = SOURCES[source];
  const bar = Math.max(NOISE_HIT_RATE, baseline ?? 0);
  const factor = sample_n >= MIN_RECORD && hit_rate > bar ? hit_rate / bar : Math.min(1, hit_rate / 0.5);
  return { hit_rate, sample_n, observed_weight: Math.min(default_weight * factor, default_weight_cap) };
}

/** 0.6 (none of what this signal speaks to was asked about) to 1.4 (all of it was). */
export function missionRelevance(signalType: string, selected: DimensionId[]): number {
  const loadings = Object.entries(SIGNALS[signalType]?.loadings ?? {}) as Array<[DimensionId, number]>;
  const total = sum(loadings.map(([, l]) => Math.abs(l)));
  if (total === 0) return 0.6;
  return 0.6 + 0.8 * (sum(loadings.filter(([d]) => selected.includes(d)).map(([, l]) => Math.abs(l))) / total);
}
