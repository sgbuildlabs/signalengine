// Pure and free of node imports: the browser folds its own runs into memory with this module.
import type { EntityMemory, Forecast, Hypothesis, PriorRunSummary, RunRecord } from '@/lib/types/contracts';
import { hasEvidence } from '@/lib/types/keys';

export const MAX_OPEN_FORECASTS = 150;
export const MAX_RESOLVED_FORECASTS = 50;
export const MAX_HYPOTHESES = 40;

/** What one run adds to memory. The browser folds it in; the Supabase store writes the same rows. */
export interface MemoryDelta {
  beliefs: Array<{
    belief_key: string; signal_type: string; prior_mean: number; prior_var: number;
    posterior_mean: number; posterior_var: number; last_obs_ts: string | null;
  }>;
  weights: Array<{
    source: string; default_weight: number; effective_weight: number;
    observed_weight: number | null; hit_rate: number | null; sample_n: number;
  }>;
  forecasts: Forecast[];
  hypotheses: Hypothesis[];
}

/** Canonical ISO, or null when the value is missing or not a date. */
export const isoOrNull = (value: string | null | undefined): string | null => {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const isChallenge = (r: Pick<RunRecord, 'modification' | 'parent_run_id'>) => r.modification != null || r.parent_run_id != null;
/** False for a challenge, an unfinished run, or a run whose sources did not report: an outage is not a reading. */
export const isBaseline = (r: RunRecord) => r.status === 'completed' && !isChallenge(r) && hasEvidence(r.model.output);

export function priorRunOf(record: RunRecord): PriorRunSummary {
  return {
    run_id: record.run_id,
    created_at: isoOrNull(record.created_at) ?? record.created_at,
    score: record.model.output.score,
    confidence: record.model.output.confidence,
    dimensions: Object.fromEntries(record.model.dimensions.map((d) => [d.id, d.intensity])),
  };
}

/** Open forecasts due soonest come first (they free their place when resolved), then the latest resolved ones. */
export function boundForecasts(forecasts: Forecast[]): Forecast[] {
  const open = forecasts.filter((f) => !f.resolved_at)
    .sort((a, b) => byText(a.horizon_end, b.horizon_end) || byText(a.forecast_id, b.forecast_id));
  const resolved = forecasts.filter((f) => f.resolved_at)
    .sort((a, b) => byText(b.resolved_at!, a.resolved_at!) || byText(a.forecast_id, b.forecast_id));
  return [...open.slice(0, MAX_OPEN_FORECASTS), ...resolved.slice(0, MAX_RESOLVED_FORECASTS)];
}

export function boundHypotheses(hypotheses: Hypothesis[]): Hypothesis[] {
  return [...hypotheses]
    .sort((a, b) => byText(b.updated_at, a.updated_at) || byText(a.hypothesis_id, b.hypothesis_id))
    .slice(0, MAX_HYPOTHESES);
}

/** null when the run must not teach anything. */
export function memoryDelta(record: RunRecord): MemoryDelta | null {
  if (!isBaseline(record)) return null;
  const finished = isoOrNull(record.completed_at) ?? isoOrNull(record.created_at)!;

  const newest = new Map<string, string>();
  for (const s of [...record.raw_signals, ...record.model.signals]) {
    const ts = isoOrNull(s.timestamp);
    const key = `${s.source}:${s.signal_type}`;
    if (ts && ts > (newest.get(key) ?? '')) newest.set(key, ts);
  }

  const forecasts = record.model.forecasts.flatMap((f): Forecast[] => {
    const made_at = isoOrNull(f.made_at);
    const horizon_end = isoOrNull(f.horizon_end);
    if (!made_at || !horizon_end || !Number.isFinite(f.predicted) || !Number.isFinite(f.baseline)) return [];
    return [{ ...f, made_at, horizon_end, resolved_at: isoOrNull(f.resolved_at) }];
  });

  return {
    beliefs: record.model.beliefs
      .filter((b) => b.updated && Number.isFinite(b.posterior_mean) && Number.isFinite(b.posterior_var) && b.posterior_var > 0)
      .map((b) => ({
        belief_key: b.key, signal_type: b.signal_type, prior_mean: b.prior_mean, prior_var: b.prior_var,
        posterior_mean: b.posterior_mean, posterior_var: b.posterior_var,
        last_obs_ts: newest.get(`${b.source}:${b.signal_type}`) ?? finished,
      })),
    weights: Object.entries(record.model.weights)
      .filter(([, w]) => Number.isFinite(w.default_weight) && Number.isFinite(w.effective_weight))
      .map(([source, w]) => ({
        source, default_weight: w.default_weight, effective_weight: w.effective_weight,
        observed_weight: w.observed_weight, hit_rate: w.hit_rate, sample_n: w.sample_n,
      })),
    forecasts,
    hypotheses: record.model.hypotheses.map((h) => ({
      ...h, created_at: isoOrNull(h.created_at) ?? finished, updated_at: isoOrNull(h.updated_at) ?? finished,
    })),
  };
}

/** Folds a finished run into memory. Challenges, runs without evidence and repeats of the latest run leave it unchanged. */
export function applyRunToMemory(memory: EntityMemory, record: RunRecord): EntityMemory {
  const delta = memoryDelta(record);
  if (!delta || memory.prior_run?.run_id === record.run_id) return memory;

  const beliefs = { ...memory.beliefs };
  for (const b of delta.beliefs) beliefs[b.belief_key] = { mean: b.posterior_mean, var: b.posterior_var, last_obs_ts: b.last_obs_ts };

  const weights = { ...memory.weights };
  for (const w of delta.weights) weights[w.source] = { hit_rate: w.hit_rate, sample_n: w.sample_n, observed_weight: w.observed_weight };

  const forecasts = new Map(memory.forecasts.map((f) => [f.forecast_id, f]));
  for (const f of delta.forecasts) if (!forecasts.get(f.forecast_id)?.resolved_at) forecasts.set(f.forecast_id, f);

  const hypotheses = new Map(memory.hypotheses.map((h) => [h.hypothesis_id, h]));
  for (const h of delta.hypotheses) hypotheses.set(h.hypothesis_id, h);

  return {
    beliefs, weights,
    forecasts: boundForecasts([...forecasts.values()]),
    hypotheses: boundHypotheses([...hypotheses.values()]),
    prior_run: priorRunOf(record),
    run_count: memory.run_count + 1,
  };
}
