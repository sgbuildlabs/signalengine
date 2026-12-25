import type { CompositeResult, ConfidenceLabel, ModelOutput } from '@/lib/types/contracts';
import { scoreBand } from './l5-composite';
import { clamp } from './util';

export const confidenceLabel = (c: number): ConfidenceLabel => (c < 0.45 ? 'low' : c < 0.75 ? 'medium' : 'high');

/** A range that holds both pressure and momentum is never "high", however good the sources are. */
function labelFor(confidence: number, low: number, high: number): ConfidenceLabel {
  const label = confidenceLabel(confidence);
  return label === 'high' && scoreBand(low).endsWith('pressure') && scoreBand(high).endsWith('momentum') ? 'medium' : label;
}

/** Every number in full precision and as it may be displayed with 0, 1 or 2 decimals. */
export const displayForms = (numbers: number[]): number[] =>
  [...new Set(numbers.filter(Number.isFinite).flatMap((n) => [n, Math.round(n), Number(n.toFixed(0)), Number(n.toFixed(1)), Number(n.toFixed(2))]).map((n) => n + 0))]
    .sort((a, b) => a - b);

const RATIOS = ['weighted_reliability', 'missing_data_penalty', 'concentration_penalty'] as const;

export function l6Package(
  result: CompositeResult,
  uncertainty: { dispersion: number; missingDataPenalty: number },
  context: {
    weightedReliability?: number;
    crossSignalAdjustment?: number;
    expectedSources?: string[];
    missingSources?: string[];
    /** Further numbers a readout may quote: observed values, prior score, horizon. */
    emitted?: number[];
  } = {},
): ModelOutput {
  const { score, confidence } = result;
  const halfWidth = Math.max(5, Math.round(uncertainty.dispersion * 10 + uncertainty.missingDataPenalty * 20));
  const low = clamp(score - halfWidth, -100, 100);
  const high = clamp(score + halfWidth, -100, 100);
  const expected = context.expectedSources ?? [];
  const missing = context.missingSources ?? [];
  const explanation: ModelOutput['explanation'] = {
    weighted_reliability: context.weightedReliability ?? 0,
    missing_data_penalty: result.missing_data_penalty,
    concentration_penalty: result.concentration_penalty,
    dispersion: uncertainty.dispersion,
    cross_signal_adjustment: context.crossSignalAdjustment ?? 0,
    expected_sources: expected,
    missing_sources: missing,
  };
  return {
    score, confidence, band: scoreBand(score), confidence_label: labelFor(confidence, low, high),
    score_range_low: low, score_range_high: high, explanation,
    allowed_numbers: displayForms([
      score, low, high, halfWidth, confidence, confidence * 100,
      ...RATIOS.flatMap((k) => [explanation[k], explanation[k] * 100]),
      explanation.dispersion, explanation.cross_signal_adjustment,
      ...result.contributions.map((c) => c.contribution),
      result.contributions.length, expected.length, missing.length, expected.length - missing.length,
      ...(context.emitted ?? []),
    ]),
  };
}
