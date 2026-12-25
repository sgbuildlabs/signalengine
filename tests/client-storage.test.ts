import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { getRunById, listRuns, removeSubject } from '@/lib/client/api';
import type { AppConfig } from '@/lib/client/config';
import { deleteLocalSubject, localMemory, localRuns, saveLocalRun } from '@/lib/client/history';
import { emptyMemory } from '@/lib/types/keys';
import { makeOutage, makeRecord, mission, runId } from '@/supabase/tests/fixtures';

const RUNS = 'signal-engine:runs:v1';
const MEMORY = 'signal-engine:memory:v1';
const config: AppConfig = { storage: 'browser', needsSignIn: false, defaultEvidence: 'demo' };
const data = new Map<string, string>();
beforeEach(() => {
  data.clear();
  globalThis.localStorage = {
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k),
  } as Storage;
});

test('damaged saved runs are dropped, sound ones stay', () => {
  const good = makeRecord(1);
  const without = (change: (r: any) => void) => { const r: any = structuredClone(makeRecord(2)); change(r); return r; };
  data.set(RUNS, JSON.stringify([
    { run_id: 'x', readout: {}, model: {} }, null, 5, {}, good,
    without((r) => { delete r.mission.target; }), without((r) => { r.created_at = 'soon'; }), without((r) => { delete r.model.output; }),
    without((r) => { r.readout.drivers = null; }), without((r) => { r.sources = {}; }),
  ]));
  assert.deepEqual(localRuns().map((r) => r.run_id), [good.run_id]);
  for (const bad of ['null', '{}', '{', '7']) { data.set(RUNS, bad); assert.deepEqual(localRuns(), []); }
});

test('damaged memory counts as empty and is repaired by the next run', () => {
  const id = JSON.stringify(['northwind example', 'growth', 90]);
  for (const bad of ['null', '[]', '"x"', JSON.stringify({ [id]: null }), JSON.stringify({ [id]: { beliefs: 3 } })]) {
    data.set(MEMORY, bad);
    assert.deepEqual(localMemory(mission, 'live'), emptyMemory(), bad);
    assert.equal(saveLocalRun(makeRecord(1)), true, bad);
    assert.equal(localMemory(mission, 'live').run_count, 1, bad);
    data.set(MEMORY, bad);
    deleteLocalSubject(makeRecord(1));
    assert.deepEqual(localMemory(mission, 'live'), emptyMemory(), bad);
  }
});

test('an outage is saved but is not the baseline', () => {
  saveLocalRun(makeRecord(1));
  saveLocalRun(makeOutage(2, 1));
  assert.equal(localRuns().length, 2);
  assert.equal(localMemory(mission, 'live').prior_run?.run_id, runId(1));
});

test('a run is found by id; removing a subject takes every time window and all it taught', async () => {
  const month = { ...mission, horizon_days: 30 as const };
  saveLocalRun(makeRecord(1));
  saveLocalRun(makeRecord(2, 1, { mission: month }));
  saveLocalRun(makeRecord(3, 1, { evidence_mode: 'demo' }));
  saveLocalRun(makeRecord(4, 1, { mission: { ...mission, target: 'Northwind Example Two' } }));
  assert.equal((await getRunById(config, runId(2)))?.run_id, runId(2));
  assert.equal(await getRunById(config, 'nope'), null);
  // The oldest run may have been shed for space while its memory stayed.
  data.set(RUNS, JSON.stringify(localRuns().filter((r) => r.run_id !== runId(1))));
  await removeSubject(config, makeRecord(2, 1, { mission: month }));
  assert.deepEqual((await listRuns(config)).map((r) => r.run_id), [runId(4), runId(3)]);
  for (const m of [mission, month]) assert.deepEqual(localMemory(m, 'live'), emptyMemory());
  assert.equal(localMemory(mission, 'demo').run_count, 1);
});
