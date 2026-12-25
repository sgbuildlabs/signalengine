import { shareOf, SIGNALS } from '@/lib/catalog/signals';
import type { CompositeResult, ScoreBand, Signal } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { clamp, fmt, sum } from './util';

export function scoreBand(score: number): ScoreBand {
  const size = Math.abs(score);
  if (size < 10) return 'steady';
  if (score > 0) return size < 25 ? 'early_momentum' : 'strong_momentum';
  return size < 25 ? 'early_pressure' : 'strong_pressure';
}

export const contributionOf = (signalType: string, z: number, finalWeight: number, scale: number) =>
  (SIGNALS[signalType]?.polarity ?? 1) * z * finalWeight * 10 * scale + 0; // + 0 turns -0 into 0

/** Sets final_weight and contribution. Signals from one source split that source's weight by their catalog share. */
export function l5Weigh(
  signals: Signal[],
  effectiveWeightsBySource: Record<string, number>,
  opts: { relevanceByKey?: Record<string, number>; scale?: number } = {},
): Signal[] {
  const { relevanceByKey = {}, scale = 1 } = opts;
  const perSource: Record<string, number> = {};
  for (const s of signals) perSource[s.source] = (perSource[s.source] ?? 0) + shareOf(s.signal_type);
  return signals.map((s) => {
    const eff = effectiveWeightsBySource[s.source] ?? 0;
    const relevance = relevanceByKey[signalKey(s)] ?? 1;
    const reliability = s.reliability_weight ?? 1;
    const decay = s.decay_weight ?? 1;
    const part = shareOf(s.signal_type) / perSource[s.source];
    const final_weight = eff * relevance * reliability * decay * part;
    return {
      ...s, final_weight, contribution: contributionOf(s.signal_type, s.z_score ?? 0, final_weight, scale),
      trace: [...s.trace,
        `Weight: effective=${fmt(eff)}; mission_relevance=${fmt(relevance)}; reliability=${fmt(reliability)}; decay=${fmt(decay)}; share_of_source=${fmt(part)}; weight=${fmt(final_weight)}.`],
    };
  });
}

/** Penalises a score that leans on one source for more than half of its movement. */
export function concentrationPenalty(signals: Signal[]): number {
  const bySource: Record<string, number> = {};
  for (const s of signals) bySource[s.source] = (bySource[s.source] ?? 0) + Math.abs(s.contribution ?? 0);
  const total = sum(Object.values(bySource));
  return total === 0 ? 0 : Math.max(0, Math.max(...Object.values(bySource)) / total - 0.5) * 0.4;
}

/**
 * Corroboration strengthens whichever way the evidence leans and contradiction softens it, so the
 * adjustment follows the sign of the evidence. Limited to half the evidence itself: agreement among
 * near-zero signals cannot create a story, and disagreement cannot reverse one.
 */
export function applyCrossSignal(evidence: number, adjustment: number): { applied: number; score: number } {
  const limit = Math.abs(evidence) / 2;
  const applied = Math.sign(evidence) * clamp(adjustment, -limit, limit) + 0;
  return { applied, score: clamp(evidence + applied, -100, 100) };
}

/** Expects signals already weighed by l5Weigh. */
export function l5Composite(
  signals: Signal[],
  penalties: { missingDataPenalty: number; concentrationPenalty: number },
  opts: { baseConfidence: number; crossSignalAdjustment?: number },
): CompositeResult & { cross_signal_applied: number } {
  const contributions = signals.map((s) => ({ signal_key: signalKey(s), contribution: s.contribution ?? 0 }));
  const evidence = sum(contributions.map((c) => c.contribution));
  const { applied, score } = applyCrossSignal(evidence, opts.crossSignalAdjustment ?? 0);
  const { missingDataPenalty: missing, concentrationPenalty: concentration } = penalties;
  const confidence = clamp(opts.baseConfidence - missing - concentration, 0.05, 0.95);
  return {
    score, confidence, contributions, cross_signal_applied: applied,
    missing_data_penalty: missing, concentration_penalty: concentration,
    traces: [
      `Composite: contributions=${fmt(evidence)}; cross_signal=${fmt(applied)}; score=${fmt(score)}.`,
      `Confidence: base=${fmt(opts.baseConfidence)}; missing_penalty=${fmt(missing)}; concentration_penalty=${fmt(concentration)}; confidence=${fmt(confidence)}.`,
    ],
  };
}
