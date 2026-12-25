import { shareOf, SIGNALS, SIGNAL_DEFS } from '@/lib/catalog/signals';
import { expectedSources, SOURCE_IDS, SOURCES } from '@/lib/catalog/sources';
import type {
  AgentStatus, BeliefUpdate, EntityMemory, HistoryPoint, Mission, ModelRunResult, Signal, SignalSeries, SourceId,
} from '@/lib/types/contracts';
import { beliefKey, signalKey } from '@/lib/types/keys';
import { backtest } from './backtest';
import { scoreDimensions } from './dimensions';
import { makeForecasts, resolveForecasts } from './forecasts';
import { updateHypotheses } from './hypotheses';
import { l1Normalize } from './l1-normalize';
import { l2TimeDynamics } from './l2-time-dynamics';
import { CUSUM_PARAMS, foldCusum, l25Cusum } from './l25-cusum';
import { l3CrossSignal } from './l3-cross-signal';
import { DEFAULT_PRIOR, l4BayesUpdate } from './l4-bayes';
import { concentrationPenalty, l5Composite, l5Weigh } from './l5-composite';
import { l6Package } from './l6-package';
import { sensitivity } from './sensitivity';
import { baselineFor, byKey, clamp, cleanPoints, count, fmt, foldEwma, hasBaseline, sum } from './util';
import { effectiveWeight, missionRelevance, updateWeightState } from './weights';

export { assertNoLeakage, backtest } from './backtest';
export type { BacktestReport } from './backtest';
export { makeForecasts, resolveForecasts } from './forecasts';
export { l1Normalize } from './l1-normalize';
export { l2TimeDynamics } from './l2-time-dynamics';
export { foldCusum, l25Cusum } from './l25-cusum';
export { l3CrossSignal } from './l3-cross-signal';
export { l4BayesUpdate } from './l4-bayes';
export { concentrationPenalty, l5Composite, l5Weigh, scoreBand } from './l5-composite';
export { confidenceLabel, l6Package } from './l6-package';
export { MOVING } from './util';
export { effectiveWeight, missionRelevance, updateWeightState } from './weights';

/**
 * Stretches the documented contribution formula (z * final_weight * 10) over the score bands.
 * With every expected source fresh, evidence at 1 sigma adds up to about 7 points unscaled, so typical
 * evidence would rarely leave "steady". At 1.8, mostly agreeing evidence around
 * 1 to 1.5 sigma lands in the early bands and agreeing evidence at 2 to 3 sigma in the strong ones.
 */
export const EVIDENCE_SCALE = 1.8;

export interface ModelStackInput {
  runId: string;
  mission: Mission;
  entityKey: string;
  signals: Signal[];
  series: SignalSeries[];
  sources: Array<{ source: SourceId; status: AgentStatus }>;
  memory: EntityMemory;
  nowIso: string;
  excludeSources?: SourceId[];
  /** Weights of the run being re-scored, so a later change of the catalog cannot move its score. */
  weights?: ModelRunResult['weights'];
}

const utcDay = (ts: string) => new Date(ts).toISOString().slice(0, 10);
const isSource = (s: string): s is SourceId => Object.hasOwn(SOURCES, s);
const addTrace = (signals: Signal[], line: (s: Signal) => string) =>
  signals.map((s) => ({ ...s, trace: [...s.trace, line(s)] }));

/** Usable signals sorted by key, one per key, plus a trace line for each one left out. */
function admitSignals(input: ModelStackInput): { signals: Signal[]; dropped: string[] } {
  const statusOf = new Map(input.sources.map((s) => [s.source as string, s.status]));
  const excluded = new Set<string>(input.excludeSources ?? []);
  const kept = new Map<string, Signal>();
  const dropped: string[] = [];
  for (const s of input.signals) {
    const key = signalKey(s);
    const status = statusOf.get(s.source) ?? 'success';
    const seen = kept.get(key);
    const problem = excluded.has(s.source) ? 'source excluded'
      : status !== 'success' && status !== 'partial' ? `source status is ${status}`
      : !isSource(s.source) || !Object.hasOwn(SIGNALS, s.signal_type) ? 'not in the catalog'
      : !Number.isFinite(s.raw_value) ? 'value is not a finite number'
      : !Number.isFinite(Date.parse(s.timestamp)) ? 'timestamp is not valid'
      : seen && Date.parse(seen.timestamp) >= Date.parse(s.timestamp) ? 'a newer reading of the same signal exists'
      : null;
    if (problem) { dropped.push(`Dropped signal: ${key} (${problem}).`); continue; }
    if (seen) dropped.push(`Dropped signal: ${key} (a newer reading of the same signal exists).`);
    const reliability = s.reliability_weight;
    kept.set(key, {
      ...s, trace: [...(s.trace ?? [])],
      reliability_weight: typeof reliability === 'number' && Number.isFinite(reliability)
        ? clamp(reliability, 0, 1) : SOURCES[s.source as SourceId].base_reliability,
    });
  }
  return { signals: [...kept.values()].sort((a, b) => byKey(signalKey(a), signalKey(b))), dropped: dropped.sort(byKey) };
}

/** Weighted spread of polarity-aligned z: how much the evidence disagrees with itself. */
function dispersionOf(signals: Signal[]): number {
  const total = sum(signals.map((s) => s.final_weight ?? 0));
  if (total === 0) return 0;
  const aligned = signals.map((s) => ({ w: (s.final_weight ?? 0) / total, z: SIGNALS[s.signal_type].polarity * (s.z_score ?? 0) }));
  const mean = sum(aligned.map((a) => a.w * a.z));
  return Math.sqrt(sum(aligned.map((a) => a.w * (a.z - mean) ** 2)));
}

export function runModelStack(input: ModelStackInput): ModelRunResult {
  const { runId, mission, entityKey, memory, nowIso } = input;
  const missionType = mission.business_question;
  const horizon = mission.horizon_days;
  const trace: string[] = [];
  const layers: ModelRunResult['layers'] = [];

  const admitted = admitSignals(input);
  trace.push(...admitted.dropped);
  let signals = admitted.signals;

  // Trailing history per signal. Points at or after the current reading are ignored so it never predicts itself.
  const history: Record<string, HistoryPoint[]> = {};
  const values: Record<string, number[]> = {};
  const baselines: Record<string, { mu: number; sigma: number }> = {};
  for (const s of signals) {
    const key = signalKey(s);
    const points = input.series.filter((x) => signalKey(x) === key).flatMap((x) => x.points);
    history[key] = cleanPoints(points).filter((p) => Date.parse(p.ts) < Date.parse(s.timestamp));
    values[key] = history[key].map((p) => p.value);
    const st = baselineFor(s.signal_type, values[key]);
    if (hasBaseline(st, s.raw_value)) baselines[key] = st;
  }
  const judged = (s: Signal) => signalKey(s) in baselines;

  // L1
  signals = l1Normalize(signals, values).map((s) => ({ ...s, judged: judged(s) }));
  const unusual = signals.filter((s) => Math.abs(s.z_score ?? 0) >= 1).length;
  const unjudged = signals.filter((s) => !judged(s)).length;
  layers.push({
    phase: 'l1_normalization',
    detail: signals.length === 0 ? 'No usable evidence came back to compare'
      : `Compared ${count(signals.length, 'signal')} with their usual levels; ${unusual === 0 ? 'none' : unusual} clearly away from normal${
        unjudged ? `, ${unjudged} without enough history to judge` : ''}`,
  });

  // L2
  const priorEwma: Record<string, number> = {};
  for (const s of signals) {
    const folded = foldEwma(values[signalKey(s)], SIGNALS[s.signal_type].alpha);
    if (folded) priorEwma[signalKey(s)] = folded.ewma;
  }
  signals = l2TimeDynamics(
    signals, priorEwma, nowIso,
    Object.fromEntries(SOURCE_IDS.map((id) => [id, SOURCES[id].freshness_half_life_days])),
    Object.fromEntries(SIGNAL_DEFS.map((d) => [d.signal_type, d.alpha])),
  );
  const stale = signals.filter((s) => (s.decay_weight ?? 1) < 0.5).length;
  layers.push({
    phase: 'l2_time_dynamics',
    detail: stale ? `Gave ${count(stale, 'older reading')} less say than fresh evidence` : 'Checked how fresh the evidence is and where it is heading',
  });

  // L2.5
  const cusumBefore = Object.fromEntries(Object.entries(baselines).map(([key, b]) => [key, foldCusum(values[key], b.mu, b.sigma, CUSUM_PARAMS)]));
  signals = l25Cusum(signals, cusumBefore, baselines, CUSUM_PARAMS);
  const shifts = signals.filter((s) => s.cusum_state === 'confirmed_shift').length;
  const early = signals.filter((s) => s.cusum_state === 'early_change').length;
  layers.push({
    phase: 'l25_change_point',
    detail: shifts || early
      ? `Found ${[shifts && count(shifts, 'lasting shift'), early && count(early, 'possible early change')].filter(Boolean).join(' and ')}`
      : 'Found no lasting shifts away from normal',
  });

  // L3
  const cross = l3CrossSignal(signals, { mission_type: missionType, horizon_days: horizon });
  signals = addTrace(signals, (s) =>
    `Cross-signal: agreement_pairs=${cross.agreementPairs}; divergence_pairs=${cross.divergencePairs}; adj=${fmt(cross.bySignalId[signalKey(s)])}.`);
  layers.push({
    phase: 'l3_cross_signal',
    detail: cross.total > 0 ? 'Separate sources mostly back each other up'
      : cross.total < 0 ? 'Separate sources disagree with each other, so the view is softened'
      : 'Separate sources neither confirm nor contradict each other',
  });

  // L4
  const quality = (s: Signal) => (s.reliability_weight ?? 0) * (s.decay_weight ?? 0);
  const beliefs = signals.map((s): BeliefUpdate => {
    const key = beliefKey(entityKey, missionType, s.signal_type, horizon);
    const stored = memory.beliefs[key];
    const usable = stored && Number.isFinite(stored.mean) && stored.var > 0;
    const observation = { obs_mean: s.z_score ?? 0, obs_var: 1 / Math.max(quality(s), 0.05) };
    const [update] = l4BayesUpdate({ [key]: observation }, {
      [key]: usable ? { prior_mean: stored.mean, prior_var: stored.var } : { prior_mean: DEFAULT_PRIOR.mean, prior_var: DEFAULT_PRIOR.var },
    });
    const absorbed = usable && stored.last_obs_ts !== null && utcDay(s.timestamp) <= utcDay(stored.last_obs_ts);
    // A placeholder z of 0 (no baseline) is not evidence that things are normal.
    const updated = !absorbed && judged(s);
    return {
      ...update, source: s.source, signal_type: s.signal_type, updated,
      ...(updated ? {} : { posterior_mean: update.prior_mean, posterior_var: update.prior_var }),
    };
  });
  signals = signals.map((s, i) => {
    const b = beliefs[i];
    return {
      ...s, trace: [...s.trace,
        `Belief update: prior=(${fmt(b.prior_mean)},${fmt(b.prior_var)}); obs=(${fmt(b.obs_mean)},${fmt(b.obs_var)}); posterior=(${fmt(b.posterior_mean)},${fmt(b.posterior_var)})${
          b.updated ? '' : judged(s) ? '; not updated, evidence already absorbed' : '; not updated, too little history to judge'}.`],
    };
  });
  const learned = beliefs.filter((b) => b.updated).length;
  layers.push({
    phase: 'l4_beliefs',
    detail: learned ? `Updated the running view with ${count(learned, 'new piece', 'new pieces')} of evidence`
      : signals.length ? 'Nothing new since the last look, so the running view stays as it was' : 'No new evidence to add to the running view',
  });

  // Track record: outcomes first, because they set how far each source is trusted in this run.
  const ownForecasts = memory.forecasts.filter((f) => f.entity === entityKey && f.mission_type === missionType);
  const resolved = resolveForecasts(ownForecasts, signals, history, nowIso);
  const weights: ModelRunResult['weights'] = Object.fromEntries(SOURCE_IDS.map((id) => {
    const { default_weight, default_weight_cap } = SOURCES[id];
    if (input.weights?.[id]) return [id, input.weights[id]];
    const own = resolved.filter((f) => f.source === id);
    const baseline = own.length ? backtest(input.series.filter((s) => s.source === id)).baseline_accuracy : null;
    const state = updateWeightState(id, memory.weights[id], own, baseline);
    return [id, { ...state, default_weight, effective_weight: effectiveWeight(default_weight, state.observed_weight, state.sample_n, default_weight_cap) }];
  }));
  for (const f of resolved) {
    trace.push(`Forecast resolved: ${f.source}:${f.outcome_type}; predicted=${fmt(f.predicted)}; actual=${fmt(f.actual!)}; error=${fmt(f.error!)}.`);
  }
  const resolvedIds = new Set(resolved.map((f) => f.forecast_id));
  const made = makeForecasts({
    runId, entityKey, mission, signals, historyByKey: history, nowIso,
    stillOpen: ownForecasts.filter((f) => !resolvedIds.has(f.forecast_id)),
  });

  // L5
  signals = l5Weigh(signals, Object.fromEntries(SOURCE_IDS.map((id) => [id, weights[id].effective_weight])), {
    relevanceByKey: Object.fromEntries(signals.map((s) => [signalKey(s), missionRelevance(s.signal_type, mission.selected_dimensions)])),
    scale: EVIDENCE_SCALE,
  });
  const present = new Set(signals.map((s) => s.source));
  const expected = expectedSources(mission.target_type);
  const missingSources = expected.filter((id) => !present.has(id));
  const missingDataPenalty = missingSources.length / expected.length;

  // Mean evidence quality, each source counted by its trust weight. Signals that cannot be judged add none.
  const perSource = (s: Signal) => sum(signals.filter((o) => o.source === s.source).map((o) => shareOf(o.signal_type)));
  const shares = signals.map((s) => ({ w: (weights[s.source].effective_weight * shareOf(s.signal_type)) / perSource(s), q: judged(s) ? quality(s) : 0 }));
  const totalShare = sum(shares.map((x) => x.w));
  const weightedReliability = totalShare > 0 ? sum(shares.map((x) => x.w * x.q)) / totalShare : 0;
  const composite = l5Composite(signals, { missingDataPenalty, concentrationPenalty: concentrationPenalty(signals) }, {
    // Public sources top out near 0.8 reliability, so raw quality could never read as high confidence.
    // The square root lifts full fresh coverage to about 0.85 and keeps very stale evidence low.
    baseConfidence: Math.sqrt(weightedReliability),
    crossSignalAdjustment: cross.total,
  });
  signals = addTrace(signals.map((s) => ({ ...s, confidence: judged(s) ? quality(s) : 0 })), (s) =>
    `Composite: weight=${fmt(s.final_weight ?? 0)}; contribution=${fmt(s.contribution ?? 0)}; missing_penalty=${fmt(missingDataPenalty)}; score=${fmt(composite.score)}; confidence=${fmt(composite.confidence)}.`);
  if (missingSources.length) trace.push(`Missing sources: ${missingSources.join(', ')}; missing_penalty=${fmt(missingDataPenalty)}.`);
  trace.push(...composite.traces);
  layers.push({
    phase: 'l5_composite',
    detail: `Weighed the evidence by source quality and your question${
      missingSources.length ? `; ${missingSources.length} of ${count(expected.length, 'expected source')} missing lowers confidence` : ''}`,
  });

  // L6
  const prior = memory.prior_run;
  const output = l6Package(composite, { dispersion: dispersionOf(signals), missingDataPenalty }, {
    weightedReliability, crossSignalAdjustment: composite.cross_signal_applied,
    expectedSources: expected, missingSources,
    emitted: [
      ...signals.map((s) => s.raw_value), horizon, present.size, memory.run_count,
      ...(prior ? [prior.score, composite.score - prior.score, prior.confidence, prior.confidence * 100] : []),
    ],
  });
  trace.push(`Packaging: score=${fmt(output.score)}; confidence=${fmt(output.confidence)}; range=[${fmt(output.score_range_low)},${fmt(output.score_range_high)}].`);
  layers.push({ phase: 'l6_packaging', detail: `Settled on a view with ${output.confidence_label} confidence` });

  const informative = signals.filter(judged);
  const dimensions = scoreDimensions(informative, mission.selected_dimensions, prior);
  const hypotheses = updateHypotheses({
    runId, entityKey, mission, nowIso, signals: informative, dimensions, beliefs,
    runConfidence: output.confidence, prior: memory.hypotheses,
  });
  for (const h of hypotheses) {
    trace.push(`Hypothesis: ${h.dimension}; status=${h.status}; previous=${h.previous_confidence === null ? 'none' : fmt(h.previous_confidence)}; confidence=${fmt(h.current_confidence)}.`);
  }
  layers.push({
    phase: 'hypotheses',
    detail: hypotheses.length ? `Tracking ${count(hypotheses.length, 'working theory', 'working theories')} about what is changing`
      : 'No theory has enough evidence to track yet',
  });
  layers.push({
    phase: 'forecasts',
    detail: resolved.length ? `Checked ${count(resolved.length, 'earlier expectation')} against what happened`
      : made.length ? `Noted ${count(made.length, 'expectation')} to check later` : 'No new expectations to record',
  });

  return {
    signals, dimensions, output, beliefs, hypotheses, forecasts: [...resolved, ...made], weights,
    sensitivity: sensitivity(signals, output.score, EVIDENCE_SCALE), trace, layers,
  };
}
