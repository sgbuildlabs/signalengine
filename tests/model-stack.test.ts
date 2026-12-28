import assert from 'node:assert/strict';
import { test } from 'node:test';
import { midSentence, SIGNAL_DEFS, SIGNALS, wordingOf } from '@/lib/catalog/signals';
import { EXPECTED_SOURCES, SOURCES } from '@/lib/catalog/sources';
import { EVIDENCE_SCALE, MOVING, runModelStack, scoreBand, type ModelStackInput } from '@/lib/model-stack';
import type { EntityMemory, Forecast, Hypothesis, Mission, ModelRunResult, Signal, SignalSeries, SourceId } from '@/lib/types/contracts';
import { beliefKey, emptyMemory, signalKey } from '@/lib/types/keys';

const NOW = '2026-06-15T12:00:00.000Z';
const DAY = 86_400_000;
const at = (daysFromNow: number) => new Date(Date.parse(NOW) + daysFromNow * DAY).toISOString();

const mission: Mission = {
  role: 'client_partner', business_situation: 'qbr', target_type: 'client', target: 'Northwind Retail', business_question: 'growth',
  horizon_days: 90, selected_dimensions: ['account_growth', 'budget_pressure', 'relationship_risk', 'executive_narrative', 'renewal_timing'],
};
const DEFS = SIGNAL_DEFS.filter((d) => !SOURCES[d.source].optional);

const HISTORY = [8, 12, 9, 11, 10, 8, 12, 9, 11, 10];
const SIGMA = Math.sqrt(20 / 9);
/** Aligned z per signal type (+ is momentum); raw is built to land exactly on it. */
function evidence(alignedZ: Record<string, number>, ageDays = 1): { signals: Signal[]; series: SignalSeries[] } {
  const types = Object.keys(alignedZ);
  return {
    signals: types.map((t) => ({
      source: SIGNALS[t].source, entity: 'northwind retail', signal_type: t, unit: SIGNALS[t].unit, window_days: 30, trace: [],
      raw_value: 10 + SIGMA * alignedZ[t] * SIGNALS[t].polarity, timestamp: at(-ageDays),
    })),
    series: types.map((t) => ({
      source: SIGNALS[t].source, signal_type: t,
      points: HISTORY.map((value, i) => ({ ts: at(-ageDays - 7 * (HISTORY.length - i)), value })),
    })),
  };
}
const all = (z: (i: number) => number) => Object.fromEntries(DEFS.map((d, i) => [d.signal_type, z(i)]));

function input(alignedZ: Record<string, number>, over: Partial<ModelStackInput> = {}, ageDays = 1): ModelStackInput {
  const e = evidence(alignedZ, ageDays);
  const have = new Set(e.signals.map((s) => s.source));
  return {
    runId: 'run-1', mission, entityKey: 'northwind retail', ...e, memory: emptyMemory(), nowIso: NOW,
    sources: EXPECTED_SOURCES.map((source) => ({ source, status: have.has(source) ? 'success' : 'failed' })), ...over,
  };
}
const run = (z: Record<string, number>, over: Partial<ModelStackInput> = {}, age = 1) => runModelStack(input(z, over, age));

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); }
  return o;
}
/** Minimal stand-in for the storage reducer. */
function remember(memory: EntityMemory, r: ModelRunResult, signals: Signal[], runId = 'run-1'): EntityMemory {
  const beliefs = { ...memory.beliefs };
  for (const b of r.beliefs.filter((x) => x.updated)) {
    beliefs[b.key] = { mean: b.posterior_mean, var: b.posterior_var, last_obs_ts: signals.find((s) => signalKey(s) === signalKey(b))!.timestamp };
  }
  const ids = new Set(r.forecasts.map((f) => f.forecast_id));
  return {
    beliefs, weights: r.weights, hypotheses: r.hypotheses, forecasts: [...memory.forecasts.filter((f) => !ids.has(f.forecast_id)), ...r.forecasts],
    prior_run: {
      run_id: runId, created_at: NOW, score: r.output.score, confidence: r.output.confidence,
      dimensions: Object.fromEntries(r.dimensions.map((d) => [d.id, d.intensity])),
    },
    run_count: memory.run_count + 1,
  };
}
const assertAllFinite = (v: unknown, path = '$'): void => {
  if (typeof v === 'number') assert.ok(Number.isFinite(v), `${path} is ${v}`);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) assertAllFinite(x, `${path}.${k}`);
};

test('no signals at all: a calm, low-confidence, never-throwing answer', () => {
  const r = run({});
  assert.equal(r.output.score, 0);
  assert.equal(r.output.band, 'steady');
  assert.equal(r.output.confidence, 0.05);
  assert.equal(r.output.confidence_label, 'low');
  assert.ok(r.dimensions.length === 5 && r.dimensions.every((d) => d.intensity === null && d.drivers.length === 0));
  assert.deepEqual([r.signals, r.beliefs, r.hypotheses, r.forecasts, r.sensitivity], [[], [], [], [], []]);
  assert.deepEqual(r.output.explanation.missing_sources, EXPECTED_SOURCES);
  assertAllFinite(r);
});

test('realistic evidence spreads across the bands, symmetrically', () => {
  // Most signals agree, a few mildly do not. Named, so that adding or removing a signal does not change who disagrees.
  const dissent = new Set(['restructuring_events', 'debt_level', 'services_job_openings', 'regulatory_activity', 'sector_job_openings']);
  const mostly = (z: number) => all((i) => (dissent.has(DEFS[i].signal_type) ? -0.3 : z));
  assert.equal(run(all((i) => (i % 2 ? 0.4 : -0.4))).output.band, 'steady');
  assert.equal(run(mostly(1)).output.band, 'early_momentum');
  assert.equal(run(mostly(1.5)).output.band, 'early_momentum');
  assert.equal(run(mostly(2.2)).output.band, 'strong_momentum');
  assert.equal(run(mostly(3)).output.band, 'strong_momentum');
  for (const z of [1, 1.5, 2.2]) {
    const flipped = Object.fromEntries(Object.entries(mostly(z)).map(([k, v]) => [k, -v]));
    assert.ok(Math.abs(run(flipped).output.score + run(mostly(z)).output.score) < 1e-9);
  }
  assert.ok(run(mostly(3)).output.score < 100, 'strong evidence is not saturated');
});

test('confidence: high with full fresh coverage, falls with missing and stale evidence', () => {
  const full = run(all(() => 1));
  assert.equal(full.output.confidence_label, 'high');
  const keep = new Set(['EDGAR', 'GDELT', 'FRED']);
  const half = run(all(() => 1), { excludeSources: EXPECTED_SOURCES.filter((s) => !keep.has(s)) });
  assert.notEqual(half.output.confidence_label, 'high');
  assert.ok(Math.abs(half.output.explanation.missing_data_penalty - 4 / 7) < 1e-12);
  const oneOut = run(all(() => 1), { excludeSources: ['HACKERNEWS'] });
  assert.ok(half.output.confidence < oneOut.output.confidence && oneOut.output.confidence < full.output.confidence);
  const stale = run(all(() => 1), {}, 120);
  assert.ok(stale.output.confidence < 0.6 && Math.abs(stale.output.score) < Math.abs(full.output.score) / 2);
});

test('source statuses: excluded, failed and silent sources are missing; optional ones never are', () => {
  const r = run(all(() => 1), { excludeSources: ['GDELT'] });
  assert.deepEqual(r.output.explanation.missing_sources, ['GDELT']);
  assert.ok(r.signals.every((s) => s.source !== 'GDELT'));
  assert.ok(r.trace.some((t) => /GDELT:news_tone \(source excluded\)/.test(t)));

  const i = input(all(() => 1));
  const statuses: Record<string, 'partial' | 'no_data'> = { FRED: 'partial', GITHUB: 'no_data' };
  const mixed = runModelStack({ ...i, sources: i.sources.map((s) => ({ ...s, status: statuses[s.source] ?? s.status })) });
  assert.deepEqual(mixed.output.explanation.missing_sources, ['GITHUB']);
  assert.ok(!r.output.explanation.expected_sources.includes('REDDIT'));
});

test('dirty input is dropped and traced, never propagated', () => {
  const i = input({ news_tone: 1, public_attention: 1, debt_level: 1 });
  const tone = i.signals[0];
  i.signals.push(
    { ...tone, signal_type: 'news_velocity', raw_value: NaN }, { ...tone, source: 'EDGAR', signal_type: 'revenue_growth', raw_value: Infinity },
    { ...tone, source: 'FEDREG', signal_type: 'regulatory_activity', timestamp: 'soon' }, { ...tone, source: 'NOPE' },
    { ...tone, source: '__proto__' }, { ...tone, raw_value: 999, timestamp: at(-30) },
  );
  i.series[0].points.push({ ts: at(-3), value: NaN }, { ts: 'bad', value: 5 });
  const r = runModelStack(i);
  assert.equal(r.signals.length, 3);
  assert.equal(r.trace.filter((t) => t.startsWith('Dropped signal')).length, 6);
  assert.ok(Math.abs(r.signals.find((s) => s.signal_type === 'news_tone')!.z_score! - 1) < 1e-9);
  assertAllFinite(r);
});

test('history at or after the current reading is ignored', () => {
  const i = input({ news_tone: 2 });
  const before = runModelStack(i);
  i.series[0].points.push({ ts: i.signals[0].timestamp, value: 500 }, { ts: at(5), value: 500 });
  assert.deepEqual(runModelStack(i), before);
});

test('evidence that cannot be judged does not pass for calm', () => {
  const i = input(all(() => 1));
  const r = runModelStack({ ...i, series: [] });
  assert.equal(r.output.score, 0);
  assert.equal(r.output.confidence_label, 'low');
  assert.ok(r.dimensions.every((d) => d.intensity === null));
  assert.ok(r.beliefs.every((b) => !b.updated && b.posterior_var === 1));
  assert.equal(r.forecasts.length, 0);
});

test('deterministic, order-independent, and never mutates its input', () => {
  const i = input(all((n) => Math.sin(n) * 2));
  const first = runModelStack(i);
  assert.deepEqual(runModelStack({ ...i, signals: [...i.signals].reverse(), series: [...i.series].reverse() }), first);
  const memory = remember(emptyMemory(), first, i.signals);
  runModelStack(deepFreeze({ ...input(all((n) => Math.cos(n) * 2), {}, 0), runId: 'run-2', memory }));
});

test('every layer traces every signal, and layer details avoid jargon', () => {
  const r = run(all((i) => (i % 3 ? 2 : -1.5)));
  for (const s of r.signals) {
    for (const start of ['Normalization', 'Time dynamics', 'Change-point', 'Cross-signal', 'Belief update', 'Weight', 'Composite']) {
      assert.equal(s.trace.filter((t) => t.startsWith(start)).length, 1, `${signalKey(s)} ${start}`);
    }
    assert.match(s.trace.find((t) => t.startsWith('Weight'))!, /mission_relevance=/);
  }
  assert.ok(r.trace.some((t) => t.startsWith('Packaging')));
  assert.deepEqual(r.layers.slice(0, 7).map((l) => l.phase),
    ['l1_normalization', 'l2_time_dynamics', 'l25_change_point', 'l3_cross_signal', 'l4_beliefs', 'l5_composite', 'l6_packaging']);
  for (const l of r.layers) assert.doesNotMatch(l.detail, /z-?score|sigma|ewma|cusum|bayes|posterior|prior|composite|NaN|undefined/i);
});

test('contributions follow the documented formula at the chosen scale', () => {
  const r = run(all(() => 1.5));
  for (const s of r.signals) {
    const expected = SIGNALS[s.signal_type].polarity * s.z_score! * s.final_weight! * 10 * EVIDENCE_SCALE;
    assert.ok(Math.abs(s.contribution! - expected) < 1e-12);
  }
  assert.ok(Math.abs(r.signals.reduce((a, s) => a + s.contribution!, 0) + r.output.explanation.cross_signal_adjustment - r.output.score) < 1e-9);
});

test('the mission changes what counts', () => {
  const z = { regulatory_activity: -2, news_tone: 1, revenue_growth: 1 };
  const regulated = run(z, { mission: { ...mission, selected_dimensions: ['regulatory_pressure', 'delivery_risk'] } });
  const weight = (r: ModelRunResult) => r.signals.find((s) => s.signal_type === 'regulatory_activity')!.final_weight!;
  assert.ok(weight(regulated) > weight(run(z)));
  assert.ok(regulated.output.score < run(z).output.score);
});

test('allowed numbers cover what a readout may quote, percentages and prior score included', () => {
  const memory: EntityMemory = { ...emptyMemory(), prior_run: { run_id: 'p', created_at: at(-90), score: -12.345, confidence: 0.61, dimensions: {} } };
  const { output, signals } = run(all(() => 1.3), { memory });
  const forms = (n: number) => [n, Math.round(n), Number(n.toFixed(1)), Number(n.toFixed(2))];
  for (const n of [
    output.score, output.score_range_low, output.score_range_high, output.confidence, output.confidence * 100,
    output.explanation.missing_data_penalty, output.explanation.concentration_penalty * 100, -12.345, 61, 90, signals.length,
    ...signals.flatMap((s) => [s.contribution!, s.raw_value]),
  ].flatMap(forms)) assert.ok(output.allowed_numbers.includes(n + 0), `${n} missing`);
});

test('second run starts from the first posterior; same-day evidence is never absorbed twice', () => {
  const i = input(all(() => 1.5));
  const first = runModelStack(i);
  const memory = remember(emptyMemory(), first, i.signals);

  const again = runModelStack({ ...i, runId: 'run-2', memory });
  for (const [n, b] of again.beliefs.entries()) {
    assert.equal(b.updated, false);
    assert.equal(b.prior_mean, first.beliefs[n].posterior_mean);
    assert.equal(b.posterior_mean, b.prior_mean);
    assert.equal(b.posterior_var, b.prior_var);
  }
  assert.equal(again.output.confidence, first.output.confidence);
  assert.ok(again.hypotheses.every((h) => h.status === 'stable'));

  const later = runModelStack({ ...input(all(() => 1.5), {}, 0), runId: 'run-3', memory });
  for (const [n, b] of later.beliefs.entries()) {
    assert.ok(b.updated && b.posterior_var < first.beliefs[n].posterior_var);
  }
  assert.equal(first.beliefs[0].key, beliefKey('northwind retail', 'growth', first.beliefs[0].signal_type, 90));
});

test('a corrupt stored belief falls back to the default prior', () => {
  const key = beliefKey('northwind retail', 'growth', 'news_tone', 90);
  const memory = { ...emptyMemory(), beliefs: { [key]: { mean: NaN, var: 0, last_obs_ts: null } } };
  const r = run({ news_tone: 1 }, { memory });
  assert.deepEqual([r.beliefs[0].prior_mean, r.beliefs[0].prior_var], [0, 1]);
  assertAllFinite(r);
});

test('dimensions: aligned mean, bounded, signed drivers, previous value', () => {
  const memory: EntityMemory = { ...emptyMemory(), prior_run: { run_id: 'p', created_at: at(-90), score: 0, confidence: 0.5, dimensions: { budget_pressure: 0.4 } } };
  const r = run({ revenue_growth: -2, operating_margin: -2, news_tone: 1 }, { memory });
  const budget = r.dimensions.find((d) => d.id === 'budget_pressure')!;
  assert.ok(Math.abs(budget.intensity! - 2) < 1e-9, 'revenue and margin both down two sigma: pressure up two');
  assert.equal(budget.previous, 0.4);
  assert.ok(Math.abs(budget.drivers.reduce((a, d) => a + d.share, 0) - 1) < 1e-9);
  const growth = r.dimensions.find((d) => d.id === 'account_growth')!;
  assert.ok(growth.intensity! < 0 && growth.drivers.find((d) => d.signal_type === 'news_tone')!.share > 0);
  const sizes = growth.drivers.map((d) => Math.abs(d.share));
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  const none = run({ regulatory_activity: 2 }, { mission: { ...mission, selected_dimensions: ['account_growth'] } });
  assert.equal(none.dimensions[0].intensity, null);
});

const budgetOf = (r: ModelRunResult): Hypothesis[] => r.hypotheses.filter((h) => h.dimension === 'budget_pressure');

const finances = (z: number) => ({ ...all(() => 0), revenue_growth: z, operating_margin: z });

test('hypothesis ledger: new, strengthening, weakening, invalidated, then gone', () => {
  const firstInput = input(finances(-1));
  const first = runModelStack(firstInput);
  const [h] = budgetOf(first);
  assert.equal(h.status, 'new');
  assert.equal(h.claim, 'Budget pressure is building at Northwind Retail');
  assert.deepEqual([h.direction, h.previous_confidence, h.evidence_for.length, h.evidence_against.length], [1, null, 2, 0]);
  assert.ok(h.invalidation_conditions.length >= 2);
  for (const x of first.hypotheses) assert.doesNotMatch(x.claim + x.invalidation_conditions.join(), /\d/);

  let memory = remember(emptyMemory(), first, firstInput.signals);
  const strongInput = { ...input(finances(-3), {}, 0), runId: 'run-2', memory };
  const second = runModelStack(strongInput);
  const [up] = budgetOf(second);
  assert.deepEqual([up.status, up.hypothesis_id, up.created_at, up.previous_confidence], ['strengthening', h.hypothesis_id, h.created_at, h.current_confidence]);
  assert.ok(up.current_confidence >= h.current_confidence + 0.05);

  memory = remember(memory, second, strongInput.signals);
  const flipInput = { ...input(finances(3), {}, -10), runId: 'run-3', memory, nowIso: at(10) };
  const third = runModelStack(flipInput);
  const [dead, born] = budgetOf(third);
  assert.deepEqual([dead.status, dead.hypothesis_id], ['invalidated', h.hypothesis_id]);
  assert.ok(dead.current_confidence < dead.previous_confidence!);
  assert.equal(dead.evidence_for.length, 0);
  assert.ok(dead.invalidation_conditions.length > 0);
  assert.deepEqual([born.status, born.direction], ['new', -1]);
  assert.notEqual(born.hypothesis_id, h.hypothesis_id);

  const fourth = runModelStack({ ...flipInput, runId: 'run-4', memory: remember(memory, third, flipInput.signals) });
  assert.deepEqual(budgetOf(fourth).map((x) => x.hypothesis_id), [born.hypothesis_id], 'the invalidated one is not touched again');
});

test('hypotheses: weakening on fading evidence, kept when unassessable, quiet evidence makes none', () => {
  const i = input(finances(-3));
  const memory = remember(emptyMemory(), runModelStack(i), i.signals);
  const fading = budgetOf(runModelStack({ ...input(finances(0.1), {}, 0), runId: 'run-2', memory }));
  assert.deepEqual(fading.map((h) => h.status), ['weakening'], 'below the flip threshold it weakens rather than dies');
  const blind = budgetOf(run({}, { runId: 'run-2', memory }));
  assert.equal(blind.length, 1);
  assert.deepEqual([blind[0].status, blind[0].updated_at, blind[0].current_confidence],
    ['stable', memory.hypotheses.find((h) => h.dimension === 'budget_pressure')!.updated_at, blind[0].previous_confidence]);
  assert.equal(run(all(() => 0.05)).hypotheses.length, 0);
  assert.equal(run({}, { memory: { ...memory, hypotheses: memory.hypotheses.map((h) => ({ ...h, entity: 'other' })) } }).hypotheses.length, 0);
});

test('forecasts: made once, resolved only by evidence from after the horizon, and teach the weights', () => {
  const i = input({ news_tone: 2 });
  const first = runModelStack(i);
  assert.equal(first.forecasts.length, 1);
  const [f] = first.forecasts;
  assert.equal(f.outcome_type, 'news_tone');
  assert.equal(f.horizon_end, at(90));
  assert.ok(f.predicted < f.baseline, 'a spike is expected to ease');
  const memory = remember(emptyMemory(), first, i.signals);

  const lateRun = (z: number, signalDay: number, nowDay: number, over: Partial<ModelStackInput> = {}) =>
    runModelStack({ ...input({ news_tone: z }, {}, -signalDay), runId: 'run-2', memory, nowIso: at(nowDay), ...over });

  assert.equal(lateRun(0, 5, 5).forecasts.length, 0, 'still open: neither resolved nor repeated');
  assert.equal(lateRun(0, 89, 95).forecasts.length, 0, 'horizon passed but the evidence predates it');

  const done = lateRun(0, 91, 92);
  assert.equal(done.forecasts.length, 2);
  const closed = done.forecasts.find((x) => x.forecast_id === f.forecast_id)!;
  assert.ok(Math.abs(closed.actual! - 10) < 1e-9 && Math.abs(closed.error! - (10 - f.predicted)) < 1e-9);
  assert.equal(closed.resolved_at, at(92));
  assert.notEqual(done.forecasts.find((x) => x !== closed)!.forecast_id, f.forecast_id);
  assert.deepEqual([done.weights.GDELT.hit_rate, done.weights.GDELT.sample_n], [1, 1]);
  assert.ok(Math.abs(done.weights.GDELT.effective_weight - SOURCES.GDELT.default_weight) < 1e-12, 'one good call is not a track record');
  const proven = { ...memory, weights: { GDELT: { hit_rate: 1, sample_n: 40, observed_weight: 0.22 } } };
  const trusted = lateRun(0, 91, 92, { memory: proven }).weights.GDELT.effective_weight;
  assert.ok(trusted >= SOURCES.GDELT.default_weight && trusted <= SOURCES.GDELT.default_weight_cap);
  const wrong = lateRun(4, 91, 92).weights.GDELT;
  assert.equal(wrong.hit_rate, 0);
  assert.ok(wrong.effective_weight < SOURCES.GDELT.default_weight);

  const wrongSource: Forecast = { ...f, source: 'FRED' };
  assert.equal(lateRun(0, 91, 92, { memory: { ...memory, forecasts: [wrongSource] } }).forecasts.some((x) => x.source === 'FRED'), false);
});

test('a late return resolves against the first reading after the horizon, not the latest', () => {
  const i = input({ news_tone: 2 });
  const memory = remember(emptyMemory(), runModelStack(i), i.signals);
  const late = input({ news_tone: 3 }, {}, -140); // weekly history, so readings exist just after day 90
  const r = runModelStack({ ...late, runId: 'run-2', memory, nowIso: at(141) });
  const firstAfter = late.series[0].points.find((p) => p.ts >= at(90))!;
  assert.equal(r.forecasts.find((x) => x.resolved_at)!.actual, firstAfter.value);
});

test('sensitivity: matches a real re-score, is sorted, and flip points truly flip', () => {
  const z = all((i) => (i % 4 === 3 ? -1 : 1.2));
  const r = run(z);
  assert.equal(r.sensitivity.length, r.signals.length);
  const moves = r.sensitivity.map((s) => Math.abs(r.output.score - s.score_without));
  assert.deepEqual(moves, [...moves].sort((a, b) => b - a));
  const top = r.sensitivity[0];
  assert.ok(Math.abs(run({ ...z, [top.signal_type]: 0 }).output.score - top.score_without) < 1e-6);
  let flips = 0;
  for (const s of r.sensitivity) {
    assert.equal(s.changes_band, scoreBand(s.score_without) !== r.output.band);
    if (s.flip_z === null) continue;
    flips++;
    assert.ok(Math.abs(s.flip_z) <= 4);
    const nudge = Math.sign(s.flip_z - z[s.signal_type] * SIGNALS[s.signal_type].polarity) * 1e-6;
    const flipped = run({ ...z, [s.signal_type]: (s.flip_z + nudge) * SIGNALS[s.signal_type].polarity });
    assert.notEqual(flipped.output.band, r.output.band, `${s.signal_type} at ${s.flip_z}`);
  }
  assert.ok(flips > 0);
});

test('weights: no low-reliability source outweighs its cap, all sources reported', () => {
  const memory: EntityMemory = { ...emptyMemory(), weights: { REDDIT: { hit_rate: 1, sample_n: 500, observed_weight: 9 } } };
  const r = run(all(() => 1), { memory });
  assert.equal(r.weights.REDDIT.effective_weight, SOURCES.REDDIT.default_weight_cap);
  for (const id of Object.keys(SOURCES) as SourceId[]) assert.equal(r.weights[id].default_weight, SOURCES[id].default_weight);
});

test('filings only count as missing for companies', () => {
  const z = all(() => 1);
  for (const target_type of ['sector', 'offering', 'capability', 'regulation', 'geography'] as const) {
    const r = run(z, { mission: { ...mission, target_type }, excludeSources: ['EDGAR'] });
    assert.equal(r.output.explanation.missing_data_penalty, 0, target_type);
    assert.deepEqual(r.output.explanation.missing_sources, []);
    assert.ok(!r.output.explanation.expected_sources.includes('EDGAR'));
    assert.doesNotMatch(r.layers.find((l) => l.phase === 'l5_composite')!.detail, /missing/);
  }
  const one = run(z, { mission: { ...mission, target_type: 'sector' }, excludeSources: ['EDGAR', 'GDELT'] });
  assert.ok(Math.abs(one.output.explanation.missing_data_penalty - 1 / 6) < 1e-12);
});

test('every returned signal says whether it could be judged', () => {
  const i = input({ news_tone: 1, public_attention: 1, hiring_mentions: 1, regulatory_activity: 0 });
  const points = (type: string, f: (p: { ts: string; value: number }[]) => { ts: string; value: number }[]) => {
    const s = i.series.find((x) => x.signal_type === type)!;
    s.points = f(s.points);
  };
  points('public_attention', (p) => p.slice(0, 2));
  points('hiring_mentions', (p) => p.map((x) => ({ ...x, value: 0 })));
  points('regulatory_activity', (p) => p.map((x) => ({ ...x, value: 10 })));
  const judged = Object.fromEntries(runModelStack(i).signals.map((s) => [s.signal_type, s.judged]));
  assert.deepEqual(judged, { news_tone: true, public_attention: false, hiring_mentions: false, regulatory_activity: true });
});

test('the ledger ends a claim when its drivers stay back at normal, counting only fresh readings', () => {
  const step = (z: number, day: number, memory: EntityMemory) => {
    const i = { ...input(finances(z), {}, -day), runId: `run-${day}`, memory, nowIso: at(day) };
    const r = runModelStack(i);
    return { i, h: budgetOf(r), memory: remember(memory, r, i.signals, i.runId) };
  };
  const first = step(-4, 0, emptyMemory());
  assert.equal(first.h[0].status, 'new');
  const quiet = step(0, 10, first.memory);
  assert.equal(quiet.h[0].status, 'weakening');
  const rerun = runModelStack({ ...quiet.i, memory: quiet.memory });
  assert.equal(budgetOf(rerun)[0].status, 'weakening', 'the same evidence again proves nothing more');
  const outage = runModelStack({ ...input({}), nowIso: at(11), memory: quiet.memory });
  assert.equal(budgetOf(outage)[0].status, 'weakening', 'an outage does not clear the doubt');
  const recovered = step(-4, 20, quiet.memory);
  assert.notEqual(recovered.h[0].status, 'invalidated');
  const ended = step(0, 20, quiet.memory);
  assert.deepEqual(ended.h.map((h) => h.status), ['invalidated']);
  assert.equal(step(0, 30, ended.memory).h.length, 0);
});

test('a claim is only made when its dimension counts as moving', () => {
  let made = 0;
  for (let z = 0; z <= 2; z += 0.02) {
    const r = run(finances(-z));
    for (const d of r.dimensions) {
      const claimed = r.hypotheses.some((h) => h.dimension === d.id);
      assert.equal(claimed, Math.abs(d.intensity!) >= MOVING, `${d.id} at ${d.intensity}`);
      if (claimed) made++;
    }
  }
  assert.equal(MOVING, 0.35);
  assert.ok(made > 0);
});

test('claims and what would disprove them read as plain sentences', () => {
  const claims = (target_type: Mission['target_type'], z: number) =>
    run(all(() => z), { mission: { ...mission, target_type, target: 'Rival $& Co', selected_dimensions: ['competitive_threat'] } }).hypotheses;
  const [rival] = [...claims('competitor', 2), ...claims('competitor', -2)].filter((h) => h.direction === 1);
  assert.equal(rival.claim, 'Competitive pressure from Rival $& Co is building');
  const [client] = [...claims('client', 2), ...claims('client', -2)].filter((h) => h.direction === 1);
  assert.equal(client.claim, 'Competitive pressure is building at Rival $& Co');
  for (const h of [...run(all(() => 2)).hypotheses, ...run(all(() => -2)).hypotheses]) {
    for (const c of h.invalidation_conditions) assert.match(c, /^[A-Z][^.]+\.$/);
  }
  assert.deepEqual(budgetOf(run(finances(-2)))[0].invalidation_conditions, [
    'The signals behind this, led by reported revenue growth and operating margin, together return to their usual level and stay there on the next fresh reading.',
    'New evidence on budget pressure points clearly the other way.',
  ]);
});

test('names keep their capitals inside a sentence, and a rival is described from its own side', () => {
  assert.deepEqual(['US government contracts', 'IT services revenue', 'AI use in the sector', 'News tone', 'A move'].map(midSentence),
    ['US government contracts', 'IT services revenue', 'AI use in the sector', 'news tone', 'a move']);
  assert.match(wordingOf('vendor_staffing', 'competitor').above, /^It is filing/);
  assert.match(wordingOf('vendor_staffing', 'client').above, /^Outside vendors/);
  assert.equal(wordingOf('news_tone', 'competitor').label, 'News tone');
});
