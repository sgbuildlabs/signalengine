import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyMemory, memoryEntityKey } from '@/lib/types/keys';
import {
  applyRunToMemory, boundForecasts, boundHypotheses, MAX_HYPOTHESES, MAX_OPEN_FORECASTS, MAX_RESOLVED_FORECASTS, memoryDelta,
} from '@/lib/storage/memory-reducer';
import { createMemoryStore } from '@/lib/storage/memory-store';
import type { RunEvent } from '@/lib/types/contracts';
import { forecast, hypothesis, makeChallenge, makeOutage, makeRecord, mission, runId, USER_A, USER_B } from '@/supabase/tests/fixtures';

const key = memoryEntityKey(mission.target, 'live');

test('a completed run is folded into empty memory', () => {
  const r = makeRecord(1);
  const before = emptyMemory();
  const m = applyRunToMemory(before, r);
  assert.deepEqual(before, emptyMemory(), 'input is not mutated');
  assert.equal(m.run_count, 1);
  assert.deepEqual(m.beliefs[r.model.beliefs[0].key], { mean: r.model.beliefs[0].posterior_mean, var: 0.3333333333333333, last_obs_ts: '2026-01-01T00:00:00.000Z' });
  assert.deepEqual(m.weights, { EDGAR: { hit_rate: 0.75, sample_n: 4, observed_weight: 0.31 } });
  assert.deepEqual(m.prior_run, { run_id: r.run_id, created_at: r.created_at, score: r.model.output.score, confidence: 0.61, dimensions: { account_growth: 0.123456789012345, budget_pressure: null } });
  assert.equal(m.forecasts.length, 1);
  assert.equal(m.hypotheses.length, 1);
});

test('challenges, unfinished runs and repeats leave memory unchanged', () => {
  const m = applyRunToMemory(emptyMemory(), makeRecord(1));
  assert.equal(applyRunToMemory(m, makeChallenge(2, 1)), m);
  assert.equal(applyRunToMemory(m, makeRecord(2, 0, { modification: { exclude_sources: [], label: '' } })), m);
  assert.equal(applyRunToMemory(m, makeRecord(2, 0, { parent_run_id: runId(1) })), m);
  assert.equal(applyRunToMemory(m, makeRecord(2, 0, { status: 'failed' })), m);
  assert.equal(applyRunToMemory(m, makeRecord(1)), m);
});

test('an outage between two good runs is neither a baseline nor a lesson', async () => {
  const good = applyRunToMemory(emptyMemory(), makeRecord(1));
  assert.equal(applyRunToMemory(good, makeOutage(2, 1)), good);
  assert.equal(memoryDelta(makeOutage(2, 1)), null);

  const s = createMemoryStore();
  const load = () => s.loadMemory({ userId: USER_A, entityKey: key, mission });
  await s.saveRecord(USER_A, makeRecord(1));
  await s.saveRecord(USER_A, makeOutage(2, 1));
  assert.deepEqual(await load(), good);
  assert.equal((await s.listRuns(USER_A, 5)).length, 2, 'it is still listed');
  await s.saveRecord(USER_A, makeRecord(3, 2));
  assert.deepEqual([(await load()).run_count, (await load()).prior_run?.run_id], [2, runId(3)]);
  // With only the outage left, nothing the deleted runs taught may remain.
  await s.deleteRun(USER_A, runId(1));
  await s.deleteRun(USER_A, runId(3));
  assert.deepEqual(await load(), emptyMemory());
});

test('store: challenges never push real runs off the list', async () => {
  const s = createMemoryStore();
  await s.saveRecord(USER_A, makeRecord(1));
  for (let n = 2; n < 35; n++) await s.saveRecord(USER_A, makeChallenge(n, 1));
  assert.deepEqual((await s.listRuns(USER_A, 30)).map((r) => r.run_id), [runId(1)]);
});

test('store: deleting a subject takes every time window, and nothing else', async () => {
  const s = createMemoryStore();
  const month = { ...mission, horizon_days: 30 as const };
  await s.saveRecord(USER_A, makeRecord(1));
  await s.saveRecord(USER_A, makeChallenge(2, 1));
  await s.saveRecord(USER_A, makeRecord(3, 1, { mission: month }));
  await s.createRun({ runId: runId(4), userId: USER_A, mission, evidenceMode: 'live' });
  await s.saveRecord(USER_A, makeRecord(5, 1, { evidence_mode: 'demo' }));
  await s.saveRecord(USER_A, makeRecord(6, 1, { mission: { ...mission, business_question: 'risk' } }));
  await s.saveRecord(USER_A, makeRecord(7, 1, { mission: { ...mission, target: 'Other' } }));
  await s.saveRecord(USER_B, makeRecord(8));
  await s.deleteSubject({ userId: USER_A, entityKey: key, missionType: 'growth' });
  for (const n of [1, 2, 3, 4]) assert.equal(await s.getRun(USER_A, runId(n)), null);
  for (const m of [mission, month]) assert.deepEqual(await s.loadMemory({ userId: USER_A, entityKey: key, mission: m }), emptyMemory());
  assert.deepEqual((await s.listRuns(USER_A, 9)).map((r) => r.run_id), [7, 6, 5].map(runId));
  assert.equal((await s.loadMemory({ userId: USER_B, entityKey: key, mission })).run_count, 1);
});

test('beliefs that were not updated, or are not finite, are not stored', () => {
  const r = makeRecord(1);
  const [b] = r.model.beliefs;
  r.model.beliefs = [{ ...b, updated: false }, { ...b, key: 'nan', posterior_mean: NaN }, { ...b, key: 'inf', posterior_var: Infinity }, { ...b, key: 'zero', posterior_var: 0 }];
  r.model.forecasts = [forecast('bad', r.run_id, { predicted: NaN }), forecast('bad2', r.run_id, { horizon_end: 'soon' })];
  const m = applyRunToMemory(emptyMemory(), r);
  assert.deepEqual(m.beliefs, {});
  assert.deepEqual(m.forecasts, []);
});

test('an unusable signal timestamp falls back to the end of the run', () => {
  const r = makeRecord(1);
  r.raw_signals[0].timestamp = 'garbage';
  r.model.signals = [];
  assert.equal(memoryDelta(r)!.beliefs[0].last_obs_ts, r.completed_at);
});

test('a resolved forecast is never reopened', () => {
  const r1 = makeRecord(1);
  const id = r1.model.forecasts[0].forecast_id;
  r1.model.forecasts[0] = { ...r1.model.forecasts[0], actual: 7, error: 0.75, resolved_at: '2026-04-02T00:00:00+00:00' };
  const m1 = applyRunToMemory(emptyMemory(), r1);
  const r2 = makeRecord(2, 1);
  r2.model.forecasts = [forecast(id, r1.run_id)];
  const m2 = applyRunToMemory(m1, r2);
  assert.equal(m2.forecasts[0].actual, 7);
  assert.equal(m2.forecasts[0].resolved_at, '2026-04-02T00:00:00.000Z');
});

test('memory stays bounded and keeps the most useful entries', () => {
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString();
  const open = Array.from({ length: 400 }, (_, i) => forecast(`o${i}`, runId(1), { horizon_end: day(400 - i) }));
  const resolved = Array.from({ length: 400 }, (_, i) => forecast(`r${i}`, runId(1), { resolved_at: day(i), actual: 1 }));
  const kept = boundForecasts([...open, ...resolved]);
  assert.equal(kept.length, MAX_OPEN_FORECASTS + MAX_RESOLVED_FORECASTS);
  assert.equal(kept[0].forecast_id, 'o399', 'due soonest');
  assert.equal(kept[MAX_OPEN_FORECASTS].forecast_id, 'r399', 'resolved last');
  const h = boundHypotheses(Array.from({ length: 100 }, (_, i) => hypothesis(`h${i}`, day(i))));
  assert.equal(h.length, MAX_HYPOTHESES);
  assert.equal(h[0].hypothesis_id, 'h99');
  assert.deepEqual(boundForecasts([]), []);
});

test('store: memory follows the last base run and ignores challenges and repeat saves', async () => {
  const s = createMemoryStore();
  await s.saveRecord(USER_A, makeRecord(1));
  await s.saveRecord(USER_A, makeRecord(1));
  await s.saveRecord(USER_A, makeChallenge(2, 1));
  let m = await s.loadMemory({ userId: USER_A, entityKey: key, mission });
  assert.equal(m.run_count, 1);
  assert.equal(m.prior_run?.run_id, runId(1));
  await s.saveRecord(USER_A, makeRecord(3, 1));
  m = await s.loadMemory({ userId: USER_A, entityKey: key, mission });
  assert.deepEqual([m.run_count, m.prior_run?.run_id, m.forecasts.length], [2, runId(3), 2]);
  assert.deepEqual((await s.listRuns(USER_A, 2)).map((r) => r.run_id), [runId(3), runId(1)]);
  // Another horizon, question, evidence mode or user shares nothing.
  assert.equal((await s.loadMemory({ userId: USER_A, entityKey: key, mission: { ...mission, horizon_days: 30 } })).run_count, 0);
  assert.equal((await s.loadMemory({ userId: USER_A, entityKey: memoryEntityKey(mission.target, 'demo'), mission })).run_count, 0);
  assert.equal((await s.loadMemory({ userId: USER_B, entityKey: key, mission })).run_count, 0);
});

test('store: users cannot see or change each other\'s runs', async () => {
  const s = createMemoryStore();
  await s.createRun({ runId: runId(1), userId: USER_A, mission, evidenceMode: 'live' });
  assert.equal(await s.getRun(USER_B, runId(1)), null);
  await s.failRun(USER_B, runId(1), 'x');
  await s.deleteRun(USER_B, runId(1));
  assert.equal((await s.getRun(USER_A, runId(1)))?.status, 'queued');
  await assert.rejects(s.saveRecord(USER_B, makeRecord(1)));
  await assert.rejects(s.createRun({ runId: runId(2), userId: USER_B, mission, evidenceMode: 'live', parentRunId: runId(1) }));
});

test('store: a completed run cannot be failed; deleting the last run forgets what it taught', async () => {
  const s = createMemoryStore();
  await s.saveRecord(USER_A, makeRecord(1));
  await s.failRun(USER_A, runId(1), 'late');
  assert.equal((await s.getRun(USER_A, runId(1)))?.status, 'completed');
  await s.saveRecord(USER_A, makeChallenge(2, 1));
  await s.deleteRun(USER_A, runId(1));
  assert.equal(await s.getRun(USER_A, runId(2)), null, 'its challenges go too');
  assert.deepEqual(await s.loadMemory({ userId: USER_A, entityKey: key, mission }), emptyMemory());
  assert.deepEqual(await s.listRuns(USER_A, 10), []);
});

test('store: events are ordered, deduplicated by seq and paged by afterSeq', async () => {
  const s = createMemoryStore();
  await s.createRun({ runId: runId(1), userId: USER_A, mission, evidenceMode: 'live' });
  const e = (seq: number, detail = 'd'): RunEvent => ({ run_id: runId(1), seq, kind: 'milestone', agent: null, phase: 'p', detail, progress: 0, ts: '2026-01-01T00:00:00.000Z' });
  await s.appendEvents(USER_A, [e(1), e(0)]);
  await s.appendEvents(USER_A, [e(1, 'duplicate'), e(2)]);
  assert.deepEqual((await s.listEvents(USER_A, runId(1), -1)).map((x) => [x.seq, x.detail]), [[0, 'd'], [1, 'd'], [2, 'd']]);
  assert.deepEqual((await s.listEvents(USER_A, runId(1), 1)).map((x) => x.seq), [2]);
  assert.deepEqual(await s.listEvents(USER_B, runId(1), -1), []);
});
