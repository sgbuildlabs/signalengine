import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signalKey } from '@/lib/types/keys';
import {
  assertNoLeakage, backtest, concentrationPenalty, effectiveWeight, foldCusum, l1Normalize, l25Cusum, l2TimeDynamics,
  l3CrossSignal, l4BayesUpdate, l5Composite, l5Weigh, l6Package, missionRelevance, scoreBand, updateWeightState,
} from '@/lib/model-stack';
import { directionHit, fmt, normalCdf, predictNext, stableId, stats } from '@/lib/model-stack/util';
import type { Forecast, Signal } from '@/lib/types/contracts';

const near = (a: number | null | undefined, b: number, tol = 1e-4) =>
  assert.ok(typeof a === 'number' && Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const NOW = '2026-06-15T00:00:00.000Z';
const sig = (over: Partial<Signal> = {}): Signal => ({
  source: 'GDELT', entity: 'x', signal_type: 'news_tone', raw_value: 0, unit: 'u', timestamp: NOW, window_days: 7, trace: [], ...over,
});
const KEY = 'GDELT:news_tone';

test('L1 doc vector, without mutating the input', () => {
  const input = Object.freeze(sig({ raw_value: 20, trace: Object.freeze([]) as unknown as string[] }));
  const [s] = l1Normalize([input], { [KEY]: [10, 12, 14, 16, 18] });
  assert.equal(s.z_score!.toFixed(4), '1.8974');
  assert.equal(s.trace[0], 'Normalization: raw=20; mu=14; sigma=3.1623; z=1.8974.');
  assert.equal(input.z_score, undefined);
});

test('L1 gives z 0 with a reason when history is short, flat or absent, and winsorises extremes', () => {
  const z = (raw: number, h?: number[]) => l1Normalize([sig({ raw_value: raw })], h ? { [KEY]: h } : {})[0];
  assert.equal(z(9, [1, 2, 3]).z_score, 0);
  assert.match(z(9, [1, 2, 3]).trace[0], /only 3 history points/);
  assert.equal(z(9).z_score, 0);
  assert.equal(z(9, [5, 5, 5, 5, 5]).z_score, 0);
  assert.match(z(9, [5, 5, 5, 5, 5]).trace[0], /flat/);
  assert.equal(z(0.1, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]).z_score, 0, 'rounding-error sigma counts as flat');
  const hot = z(1000, [10, 12, 14, 16, 18]);
  assert.equal(hot.z_score, 4);
  assert.match(hot.trace[0], /winsorised to 4/);
  assert.equal(z(-1000, [10, 12, 14, 16, 18]).z_score, -4);
});

const l2 = (s: Signal, prior: Record<string, number>, halfLife = 14, alpha = 0.3) =>
  l2TimeDynamics([s], prior, NOW, { GDELT: halfLife }, { news_tone: alpha })[0];

test('L2 doc vector', () => {
  const s = l2(sig({ raw_value: 2, timestamp: '2026-06-08T00:00:00.000Z' }), { [KEY]: 1.5 });
  near(s.ewma, 1.65, 1e-12);
  near(s.momentum, 0.1, 1e-12);
  assert.equal(s.decay_weight!.toFixed(4), '0.7071');
  assert.equal(s.trace[0], 'Time dynamics: ewma_prev=1.5; ewma=1.65; momentum=10%; decay=0.7071.');
});

test('L2 guards: zero or missing prior, negative prior, future timestamp', () => {
  assert.equal(l2(sig({ raw_value: 3 }), { [KEY]: 0 }).momentum, 0);
  const first = l2(sig({ raw_value: 3 }), {});
  assert.deepEqual([first.ewma, first.momentum], [3, 0]);
  near(l2(sig({ raw_value: 0 }), { [KEY]: -2 }).momentum, 0.3, 1e-12); // moving up from a negative level is positive
  assert.equal(l2(sig({ timestamp: '2027-01-01T00:00:00Z' }), {}).decay_weight, 1);
});

test('L2.5 doc vector and state boundaries', () => {
  const run = (x: number, sPos: number, sNeg = 0) =>
    l25Cusum([sig({ raw_value: x })], { [KEY]: { sPos, sNeg } }, { [KEY]: { mu: 100, sigma: 10 } }, { kSigma: 0.5, hSigma: 4 })[0];
  const s = run(118, 30);
  assert.equal(s.cusum_state, 'confirmed_shift');
  assert.match(s.trace[0], /k=5; h=40; s_pos=43; s_neg=0/);
  assert.equal(run(115, 30).cusum_state, 'early_change', 'exactly h is not yet confirmed');
  assert.equal(run(105, 28).cusum_state, 'none', 'exactly 0.7h is none');
  assert.equal(run(82, 0, 30).cusum_state, 'confirmed_shift', 'detects falls too');
  const flat = l25Cusum([sig({ raw_value: 9 })], {}, { [KEY]: { mu: 5, sigma: 0 } })[0];
  assert.equal(flat.cusum_state, 'none');
});

test('CUSUM folds over history and resets towards zero', () => {
  const p = { kSigma: 0.5, hSigma: 4 };
  assert.deepEqual(foldCusum([], 100, 10, p), { sPos: 0, sNeg: 0 });
  assert.deepEqual(foldCusum([120, 120], 100, 10, p), { sPos: 30, sNeg: 0 });
  assert.deepEqual(foldCusum([120, 80], 100, 10, p), { sPos: 0, sNeg: 15 });
});

const three = [
  sig({ source: 'GDELT', signal_type: 'news_tone', z_score: 2 }),
  sig({ source: 'EDGAR', signal_type: 'revenue_growth', z_score: 1.5 }),
  sig({ source: 'WIKIMEDIA', signal_type: 'public_attention', z_score: -1.8 }),
];

test('L3 doc vector, split across the signals', () => {
  const r = l3CrossSignal(three, { mission_type: 'growth', horizon_days: 90 });
  assert.deepEqual([r.agreementPairs, r.divergencePairs, r.total], [1, 2, -1]);
  near(Object.values(r.bySignalId).reduce((a, b) => a + b, 0), -1, 1e-12);
});

test('L3 aligns polarity, ignores same-source pairs and mild opposition, and caps', () => {
  const tone = three[0];
  const spread = sig({ source: 'FRED', signal_type: 'credit_spread', z_score: -2 }); // polarity -1: easing credit is good
  assert.equal(l3CrossSignal([tone, spread]).agreementPairs, 1);
  assert.equal(l3CrossSignal([tone, { ...spread, z_score: 2 }]).divergencePairs, 1);
  assert.equal(l3CrossSignal([tone, { ...spread, z_score: 0.99 }]).total, 0);
  assert.equal(l3CrossSignal([tone, sig({ signal_type: 'news_velocity', z_score: 2 })]).total, 0);
  assert.equal(l3CrossSignal([]).total, 0);
  const many = Array.from({ length: 8 }, (_, i) => sig({ source: `S${i}`, z_score: 2 })); // 28 pairs
  const capped = l3CrossSignal(many);
  assert.equal(capped.total, 5);
  near(Object.values(capped.bySignalId).reduce((a, b) => a + b, 0), 5, 1e-9);
});

test('L4 doc vector and default prior', () => {
  const [b] = l4BayesUpdate({ k: { obs_mean: 0.8, obs_var: 0.16 } }, { k: { prior_mean: 0.4, prior_var: 0.25 } });
  near(b.posterior_var, 0.09756, 1e-5);
  near(b.posterior_mean, 0.6439);
  const [d] = l4BayesUpdate({ k: { obs_mean: 2, obs_var: 1 } }, {});
  assert.deepEqual([d.prior_mean, d.prior_var, d.posterior_mean, d.posterior_var], [0, 1, 1, 0.5]);
  assert.deepEqual(l4BayesUpdate({}, {}), []);
});

const withContrib = (xs: number[]) => xs.map((contribution, i) => sig({ source: `S${i}`, contribution }));

test('L5 doc vector', () => {
  const r = l5Composite(withContrib([12, 8, -5]), { missingDataPenalty: 0.2, concentrationPenalty: 0 }, { baseConfidence: 0.75 });
  assert.equal(r.score, 15);
  near(r.confidence, 0.55, 1e-12);
});

test('L5 clamps score and confidence', () => {
  const none = { missingDataPenalty: 0, concentrationPenalty: 0 };
  const hi = l5Composite(withContrib([90, 80]), none, { baseConfidence: 1.2 });
  assert.deepEqual([hi.score, hi.confidence], [100, 0.95]);
  const lo = l5Composite(withContrib([-90, -80]), { missingDataPenalty: 1, concentrationPenalty: 0 }, { baseConfidence: 0.1 });
  assert.deepEqual([lo.score, lo.confidence], [-100, 0.05]);
  assert.equal(l5Composite([], none, { baseConfidence: 0 }).score, 0);
});

test('L5 cross-signal adjustment follows the lean of the evidence and is bounded by it', () => {
  const score = (xs: number[], adj: number) =>
    l5Composite(withContrib(xs), { missingDataPenalty: 0, concentrationPenalty: 0 }, { baseConfidence: 1, crossSignalAdjustment: adj }).score;
  assert.equal(score([20], 3), 23);
  assert.equal(score([-20], 3), -23, 'agreement on pressure deepens pressure');
  assert.equal(score([-20], -3), -17, 'contradiction softens');
  assert.equal(score([2], 5), 3, 'near-zero evidence cannot be talked up');
  assert.equal(score([2], -5), 1, 'contradiction cannot reverse the view');
  assert.equal(score([5, -5], 5), 0);
});

test('L5 weights: exact formula, polarity, and sharing within a source', () => {
  const base = { reliability_weight: 0.5, decay_weight: 0.5 };
  const out = l5Weigh([
    sig({ ...base, z_score: 2 }), sig({ ...base, signal_type: 'news_velocity', z_score: 1 }),
    sig({ ...base, source: 'FRED', signal_type: 'credit_spread', z_score: 2 }),
  ], { GDELT: 0.4, FRED: 0.2 }, { relevanceByKey: { [KEY]: 1.2 } });
  near(out[0].final_weight, 0.06, 1e-12); // .4 * 1.2 * .5 * .5 / 2
  near(out[0].contribution, 1.2, 1e-12);
  near(out[1].final_weight, 0.05, 1e-12);
  near(out[2].contribution, -1, 1e-12);
});

test('concentration penalty starts above half of all movement, measured per source', () => {
  assert.equal(concentrationPenalty(withContrib([5, -5])), 0);
  near(concentrationPenalty(withContrib([8, -2])), 0.12, 1e-12);
  near(concentrationPenalty(withContrib([3])), 0.2, 1e-12);
  assert.equal(concentrationPenalty(withContrib([0, 0])), 0);
  near(concentrationPenalty([sig({ contribution: 4 }), sig({ contribution: 4 }), sig({ source: 'FRED', contribution: 2 })]), 0.12, 1e-12);
});

const composite = (over = {}) => ({
  score: 71, confidence: 0.64, missing_data_penalty: 0.1, concentration_penalty: 0,
  contributions: [{ signal_key: 'a', contribution: 12.3456 }], traces: [], ...over,
});

test('L6 doc vector', () => {
  const o = l6Package(composite(), { dispersion: 0.45, missingDataPenalty: 0.1 });
  assert.deepEqual([o.score_range_low, o.score_range_high, o.confidence_label], [64, 78, 'medium']);
});

test('L6 labels, minimum range, clamping and allowed numbers', () => {
  const label = (confidence: number) => l6Package(composite({ confidence }), { dispersion: 0, missingDataPenalty: 0 }).confidence_label;
  assert.deepEqual([0.4499, 0.45, 0.7499, 0.75].map(label), ['low', 'medium', 'medium', 'high']);
  const o = l6Package(composite({ score: 98 }), { dispersion: 0, missingDataPenalty: 0 }, { emitted: [33.333, NaN, Infinity] });
  assert.deepEqual([o.score_range_low, o.score_range_high], [93, 100]);
  for (const n of [98, 93, 100, 0.64, 64, 0.1, 10, 12.3456, 12.35, 12.3, 12, 33.333, 33.33, 33.3, 33]) {
    assert.ok(o.allowed_numbers.includes(n), `${n} should be allowed`);
  }
  assert.ok(o.allowed_numbers.every(Number.isFinite));
  assert.ok(!o.allowed_numbers.includes(77));
});

test('L6 never calls a range that holds both pressure and momentum high confidence', () => {
  const at = (score: number, dispersion: number, confidence = 0.8) =>
    l6Package(composite({ score, confidence }), { dispersion, missingDataPenalty: 0 });
  assert.equal(at(-1, 1.9).confidence_label, 'medium');
  assert.equal(at(-1, 1.9).confidence, 0.8, 'the confidence number is untouched');
  assert.equal(at(0, 1).confidence_label, 'medium', 'both band edges count');
  assert.equal(at(1, 1).confidence_label, 'high');
  assert.equal(at(-17, 1.4).confidence_label, 'high', 'wide but one-sided');
  assert.equal(at(0, 3, 0.3).confidence_label, 'low');
});

test('score bands', () => {
  assert.deepEqual([0, 9.99, -9.99, 10, 24.9, 25, -10, -25].map(scoreBand),
    ['steady', 'steady', 'steady', 'early_momentum', 'early_momentum', 'strong_momentum', 'early_pressure', 'strong_pressure']);
});

test('effective weight shrinkage table and cap', () => {
  assert.equal(effectiveWeight(0.2, null, 500, 0.3), 0.2);
  near(effectiveWeight(0.2, 0.3, 19), 0.22, 1e-12);
  near(effectiveWeight(0.2, 0.3, 20), 0.25, 1e-12);
  near(effectiveWeight(0.2, 0.3, 99), 0.25, 1e-12);
  near(effectiveWeight(0.2, 0.3, 100), 0.28, 1e-12);
  assert.equal(effectiveWeight(0.2, 0.9, 100, 0.3), 0.3);
  assert.equal(effectiveWeight(0.2, NaN, 100, 0.3), 0.2);
});

const resolved = (baseline: number, predicted: number, actual: number | null): Forecast => ({
  forecast_id: 'f', run_id: 'r', entity: 'x', mission_type: 'growth', horizon_days: 90, source: 'GDELT', outcome_type: 'news_tone',
  predicted, baseline, made_at: NOW, horizon_end: NOW, actual, error: null, resolved_at: null,
});

test('track record: only beating return-to-normal raises the weight, misses lower it, no-calls are ignored', () => {
  assert.deepEqual(updateWeightState('GDELT', undefined, []), { hit_rate: null, sample_n: 0, observed_weight: null });
  assert.equal(updateWeightState('GDELT', undefined, [resolved(1, 1, 5), resolved(1, 2, 1), resolved(1, 2, null)]).sample_n, 0);
  const hit = updateWeightState('GDELT', undefined, [resolved(1, 2, 3)]);
  assert.deepEqual(hit, { hit_rate: 1, sample_n: 1, observed_weight: 0.22 }, 'one lucky call is not a track record');
  const mixed = updateWeightState('GDELT', { hit_rate: 0.5, sample_n: 3, observed_weight: 0.22 }, [resolved(1, 2, 0)]);
  near(mixed.hit_rate, 0.375, 1e-12);
  near(mixed.observed_weight, 0.165, 1e-12);
  const after = (hit_rate: number, baseline?: number) =>
    updateWeightState('GDELT', { hit_rate, sample_n: 99, observed_weight: null }, [resolved(1, 2, 3)], baseline).observed_weight!;
  assert.equal(after(0.74), 0.22, 'the hit rate of pure noise earns nothing');
  near(after(0.9), 0.22 * (0.901 / 0.75), 1e-12);
  assert.equal(after(0.9, 0.95), 0.22, 'nor does a source that a simpler rule beats');
  assert.equal(updateWeightState('FRED', { hit_rate: 1, sample_n: 99, observed_weight: null }, [{ ...resolved(1, 2, 3), source: 'FRED' }]).observed_weight! <= 0.3, true);
  assert.equal(updateWeightState('FRED', undefined, [resolved(1, 2, 3)]).sample_n, 0, 'other sources are untouched');
});

test('mission relevance runs from 0.6 to 1.4', () => {
  assert.equal(missionRelevance('regulatory_activity', []), 0.6);
  near(missionRelevance('regulatory_activity', ['regulatory_pressure']), 1.0, 1e-12); // 1 of 2.0 total loading
  near(missionRelevance('regulatory_activity', ['regulatory_pressure', 'delivery_risk', 'transformation_urgency', 'budget_pressure']), 1.4, 1e-12);
  assert.equal(missionRelevance('unknown', ['account_growth']), 0.6);
});

const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString();
const seriesOf = (values: number[]) => [{ source: 'GDELT', signal_type: 'news_tone', points: values.map((value, i) => ({ ts: day(i), value })) }];

test('backtest matches a hand-computed walk-forward', () => {
  // Alternating 0/1 with alpha 0.3; first target is the sixth point.
  const values = [0, 1, 0, 1, 0, 1, 0];
  const expected = [5, 6].map((t) => Math.abs(values[t] - predictNext(values.slice(0, t), 0.3)!));
  const r = backtest(seriesOf(values));
  assert.equal(r.samples, 2);
  near(r.by_signal[0].mean_abs_error, (expected[0] + expected[1]) / 2, 1e-12);
  assert.equal(r.directional_accuracy, 1);
  assert.ok(r.mean_abs_error! < r.naive_mean_abs_error!, 'smoothing beats last-value on a reverting series');
});

test('backtest: future changes never alter earlier predictions, input order is irrelevant', () => {
  const a = backtest(seriesOf([1, 3, 2, 4, 3, 5]));
  const short = seriesOf([1, 3, 2, 4, 3, 5]);
  short[0].points.push({ ts: day(6), value: 1e6 });
  const b = backtest(short);
  assert.equal(b.by_signal[0].samples, 2);
  const errorLast = Math.abs(1e6 - predictNext([1, 3, 2, 4, 3, 5], 0.3)!);
  near(b.by_signal[0].mean_abs_error! * 2 - errorLast, a.by_signal[0].mean_abs_error!, 1e-6);
  short[0].points.reverse();
  assert.deepEqual(backtest(short), b);
});

test('backtest edge cases: empty, short, flat, dirty, duplicate dates', () => {
  assert.deepEqual(backtest([]), { samples: 0, directional_accuracy: null, baseline_accuracy: null, mean_abs_error: null, naive_mean_abs_error: null, by_signal: [] });
  assert.equal(backtest(seriesOf([1, 2, 3, 4, 5])).samples, 0);
  const flat = backtest(seriesOf([2, 2, 2, 2, 2, 2, 2]));
  assert.deepEqual([flat.samples, flat.mean_abs_error, flat.directional_accuracy], [2, 0, null]);
  assert.equal(backtest(seriesOf([1, NaN, 2, Infinity, 3, 4, 5, 6])).samples, 1);
  const dup = seriesOf([1, 2, 3, 4, 5, 6]);
  dup[0].points.push({ ts: day(5), value: 7 });
  assert.equal(backtest(dup).samples, 2, 'both same-day targets train only on strictly earlier points');
});

test('backtest: the return-to-normal baseline shows that noise looks predictable', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const noise = Array.from({ length: 300 }, () => seriesOf(Array.from({ length: 13 }, random))[0]);
  const r = backtest(noise);
  near(r.baseline_accuracy, 0.74, 0.03);
  assert.ok(r.directional_accuracy! > 0.68 && r.directional_accuracy! <= r.baseline_accuracy! + 0.01, 'no skill over the baseline');
  // Steady climb: the model follows it up, the baseline always calls a fall.
  assert.equal(backtest(seriesOf([0, 1, 2, 3, 4, 5, 3])).baseline_accuracy, 0.5);
});

test('leakage guard throws on same-time or later training points', () => {
  const target = { ts: day(3), value: 1 };
  assert.doesNotThrow(() => assertNoLeakage([{ ts: day(2), value: 1 }], target));
  assert.throws(() => assertNoLeakage([{ ts: day(3), value: 1 }], target), /leakage/);
  assert.throws(() => assertNoLeakage([{ ts: day(4), value: 1 }], target), /leakage/);
});

test('helpers', () => {
  assert.deepEqual(stats([]), { n: 0, mu: 0, sigma: 0 });
  assert.equal(fmt(-0.00001 * 0), '0');
  assert.equal(fmt(0.00001234), '0.00001234');
  near(normalCdf(0), 0.5, 1e-7);
  near(normalCdf(1.96), 0.975);
  near(normalCdf(-1.96), 0.025);
  assert.equal(directionHit(1, 2, 3), true);
  assert.equal(directionHit(1, 2, 0), false);
  assert.match(stableId('a', 1), /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Set(Array.from({ length: 5000 }, (_, i) => stableId('x', i))).size, 5000);
});

test('L1: one occurrence of something rare is minor, a surge is not', () => {
  const read = (type: string, raw: number, h: number[]) => {
    const s = sig({ signal_type: type, raw_value: raw });
    return l1Normalize([s], { [signalKey(s)]: h })[0].z_score;
  };
  assert.ok(read('regulatory_activity', 1, [0, 0, 0, 1, 0, 0, 0, 0])! < 1);
  assert.equal(read('regulatory_activity', 40, [0, 0, 0, 1, 0, 0, 0, 0]), 4);
  assert.ok(read('regulatory_activity', 7, [2, 3, 1, 4, 2, 3, 2, 3])! > 2);
  assert.ok(read('credit_spread', 1, [0.1, 0.2, 0.1, 0.2, 0.1])! > 2);
});
