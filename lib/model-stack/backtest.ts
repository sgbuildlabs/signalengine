import { SIGNALS } from '@/lib/catalog/signals';
import type { HistoryPoint, SignalSeries } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { byKey, cleanPoints, DEFAULT_ALPHA, directionHit, predictNext, stats, sum } from './util';

export interface BacktestReport {
  /** Predictions scored for error. Accuracy covers only those where both forecast and outcome moved. */
  samples: number;
  directional_accuracy: number | null;
  /** Hit rate of always calling a return to the trailing mean, on the same points. About 0.75 on pure noise, so 0.5 is no yardstick. */
  baseline_accuracy: number | null;
  /** Overall errors are in units of each series' own spread, because raw units differ between signals. */
  mean_abs_error: number | null;
  naive_mean_abs_error: number | null;
  /** Per-signal errors are in the signal's own unit. */
  by_signal: Array<{ source: string; signal_type: string; samples: number; hits: number; directional_accuracy: number | null; mean_abs_error: number | null }>;
}

export function assertNoLeakage(train: HistoryPoint[], target: HistoryPoint): void {
  const bad = train.find((p) => !(Date.parse(p.ts) < Date.parse(target.ts)));
  if (bad) throw new Error(`Backtest leakage: training point ${bad.ts} is not before target ${target.ts}.`);
}

const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);

/** Walk-forward test of the live predictor against "nothing changes". */
export function backtest(series: SignalSeries[], opts: { minTrain?: number } = {}): BacktestReport {
  const minTrain = Math.max(1, opts.minTrain ?? 5);
  const scaled: number[] = [];
  const naiveScaled: number[] = [];
  let judged = 0;
  let allHits = 0;
  let baselineCalls = 0;
  let baselineHits = 0;

  const by_signal = [...series].sort((a, b) => byKey(signalKey(a), signalKey(b))).map((s) => {
    const points = cleanPoints(s.points);
    const scale = stats(points.map((p) => p.value)).sigma || 1;
    const alpha = SIGNALS[s.signal_type]?.alpha ?? DEFAULT_ALPHA;
    const errors: number[] = [];
    let hits = 0;
    let calls = 0;
    for (const target of points) {
      const train = points.filter((p) => Date.parse(p.ts) < Date.parse(target.ts));
      if (train.length < minTrain) continue;
      assertNoLeakage(train, target);
      const last = train[train.length - 1].value;
      const predicted = predictNext(train.map((p) => p.value), alpha)!;
      const error = Math.abs(target.value - predicted);
      errors.push(error);
      scaled.push(error / scale);
      naiveScaled.push(Math.abs(target.value - last) / scale);
      const hit = directionHit(last, predicted, target.value);
      if (hit === null) continue;
      calls++;
      if (hit) hits++;
      const baselineHit = directionHit(last, stats(train.map((p) => p.value)).mu, target.value);
      if (baselineHit !== null) baselineCalls++;
      if (baselineHit) baselineHits++;
    }
    judged += calls;
    allHits += hits;
    return {
      source: s.source, signal_type: s.signal_type, samples: errors.length, hits,
      directional_accuracy: calls ? hits / calls : null, mean_abs_error: mean(errors),
    };
  });
  return {
    samples: scaled.length, directional_accuracy: judged ? allHits / judged : null,
    baseline_accuracy: baselineCalls ? baselineHits / baselineCalls : null,
    mean_abs_error: mean(scaled), naive_mean_abs_error: mean(naiveScaled), by_signal,
  };
}
