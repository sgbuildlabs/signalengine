/**
 * Runs the real Supabase store against a migrated database and compares it with the browser's memory reducer.
 * Started by scripts/test-db.sh. RPCs go through psql; with POSTGREST_URL set, everything goes through PostgREST.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SOURCES } from '@/lib/catalog/sources';
import { drainJobs } from '@/lib/jobs/drain';
import { createSupabaseQueue } from '@/lib/jobs/queue';
import { executeRun } from '@/lib/pipeline/execute';
import { applyRunToMemory } from '@/lib/storage/memory-reducer';
import { createSupabaseCache, createSupabaseLimiter } from '@/lib/storage/supabase-http';
import { createSupabaseStore } from '@/lib/storage/supabase-store';
import { emptyMemory, memoryEntityKey } from '@/lib/types/keys';
import { agentResult, hypothesis, makeChallenge, makeOutage, makeRecord, mission, runId, USER_A, USER_B } from './fixtures';

function sql(query: string, vars: Record<string, string> = {}): any {
  // Values travel in the script itself: a whole run record is too long for a command-line argument.
  const filled = query.replace(/:'(\w+)'/g, (_, k: string) => `$value$${vars[k]}$value$`);
  const input = `set role service_role; select to_jsonb(q) from (${filled}) q;`;
  const out = execFileSync('psql', ['-XqtA', '-v', 'ON_ERROR_STOP=1'], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  return out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
const psqlClient = {
  async rpc(name: string, args: Record<string, unknown>) {
    try {
      const vars = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
      const rows = sql(`select public.${name}(${Object.keys(args).map((k) => `${k} => :'${k}'`).join(', ')}) as r`, vars);
      return { data: rows[0]?.r ?? null, error: null, status: 200 };
    } catch (e) { return { data: null, error: { message: String((e as { stderr?: string }).stderr ?? e) }, status: 400 }; }
  },
} as unknown as SupabaseClient;

function postgrestClient(url: string, secret: string): SupabaseClient {
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ role: 'service_role' })}`;
  return createClient(url, `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`, {
    auth: { persistSession: false },
    global: { fetch: (input, init) => fetch(String(input).replace('/rest/v1', ''), init) },
  });
}

const viaPostgrest = Boolean(process.env.POSTGREST_URL);
const client = viaPostgrest ? postgrestClient(process.env.POSTGREST_URL!, process.env.POSTGREST_JWT_SECRET!) : psqlClient;
const store = createSupabaseStore(client);
const load = (userId = USER_A) => store.loadMemory({ userId, entityKey: memoryEntityKey(mission.target, 'live'), mission });
const ok = (what: string) => console.log(`ok - ${what}`);

async function main() {
  assert.deepEqual(
    Object.fromEntries(sql('select * from public.source_reliability').map((r: any) => [r.source, [r.base_reliability, r.freshness_half_life_days, r.default_weight, r.default_weight_cap]])),
    Object.fromEntries(Object.values(SOURCES).map((s) => [s.id, [s.base_reliability, s.freshness_half_life_days, s.default_weight, s.default_weight_cap]])));
  ok('source_reliability matches the source catalog');

  assert.deepEqual(await load(), emptyMemory());
  ok('unknown subjects have empty memory');

  // Hostile text must be stored, not break the save.
  const first = makeRecord(1);
  first.evidence[0].title = "Robert'); drop table runs;-- \0 cut\ud83d";
  let expected = applyRunToMemory(emptyMemory(), first);
  await store.saveRecord(USER_A, first);
  assert.deepEqual(await load(), expected);
  ok('database memory equals the browser reducer after one run');

  const second = makeRecord(2, 100, { memory_before: expected });
  const resolved = { ...first.model.forecasts[0], actual: 6, error: 0.25, resolved_at: second.created_at };
  second.model.forecasts.push(resolved);
  second.model.hypotheses.push(hypothesis('budget_pressure:down', second.created_at, { dimension: 'budget_pressure', direction: -1 }));
  expected = applyRunToMemory(expected, second);
  await store.saveRecord(USER_A, second);
  assert.deepEqual(await load(), expected);
  assert.equal(sql('select * from public.outcomes').length, 1);
  ok('and after a second run that resolves a forecast');

  const counts = () => sql(`select (select count(*) from public.signals) s, (select count(*) from public.model_outputs) m, (select count(*) from public.raw_events) r, (select count(*) from public.outcomes) o, (select count(*) from public.runs) n`)[0];
  const before = counts();
  await store.saveRecord(USER_A, second);
  await store.saveRecord(USER_A, { ...second, model: { ...second.model, beliefs: [] } });
  assert.deepEqual(await load(), expected);
  assert.deepEqual(counts(), before);
  ok('saving a run again changes nothing');

  await store.saveRecord(USER_A, makeChallenge(3, 2, 101));
  assert.deepEqual(await load(), expected);
  assert.equal(counts().n, before.n + 1);
  // Even if a caller sends memory along with a challenge.
  const { buildSavePayload } = await import('@/lib/storage/save-payload');
  const forged = { ...buildSavePayload(makeChallenge(4, 2, 101)), memory: buildSavePayload(makeRecord(4, 101)).memory };
  assert.equal((await client.rpc('save_run_record', { p_user_id: USER_A, p_payload: forged })).error, null);
  assert.deepEqual(await load(), expected);
  ok('challenges are saved and never change memory');

  assert.equal((await client.rpc('save_run_record', { p_user_id: USER_A, p_payload: { ...buildSavePayload(makeOutage(7, 102)), memory: forged.memory } })).error, null);
  assert.equal(counts().n, before.n + 3);
  assert.deepEqual(await load(), expected);
  ok('a run without evidence is saved but never becomes the baseline');

  // Older evidence arriving late must not replace what newer evidence taught.
  await store.saveRecord(USER_A, makeRecord(5, 50));
  const late = await load();
  assert.deepEqual(late.beliefs, expected.beliefs);
  assert.equal(late.prior_run?.run_id, runId(2));
  assert.equal(late.run_count, 3);
  ok('a late older run does not overwrite newer beliefs');

  const stolen = makeRecord(2, 0);
  await assert.rejects(store.saveRecord(USER_B, stolen));
  const broken = makeRecord(6, 110);
  broken.run_id = randomUUID();
  broken.sources[0].status = null as never;
  await assert.rejects(store.saveRecord(USER_A, broken));
  assert.equal(sql(`select 1 from public.runs where run_id = :'id'`, { id: broken.run_id }).length, 0);
  ok('a save is all or nothing, and limited to the owner');

  assert.deepEqual(await load(USER_B), emptyMemory());
  await store.deleteRun(USER_B, runId(2));
  assert.equal((await load()).run_count, 3);
  for (const n of [2, 5]) await store.deleteRun(USER_A, runId(n));
  const left = await load();
  assert.deepEqual([left.run_count, left.forecasts.map((f) => f.run_id)], [1, [runId(1)]]);
  await store.deleteRun(USER_A, runId(1));
  assert.deepEqual(await load(), emptyMemory(), 'although the outage is still there');
  await store.deleteRun(USER_A, runId(7));
  assert.deepEqual(counts(), { s: 0, m: 0, r: 0, o: 0, n: 0 });
  ok('deleting runs removes artifacts and, with the last one, the memory');

  const month = { ...mission, horizon_days: 30 as const };
  for (const [n, over] of [[1, {}], [2, { mission: month }], [3, { evidence_mode: 'demo' }], [4, { mission: { ...mission, business_question: 'risk' } }]] as const) {
    await store.saveRecord(USER_A, makeRecord(n, n, over));
  }
  await store.saveRecord(USER_A, makeChallenge(5, 1));
  await store.saveRecord(USER_B, makeRecord(6));
  await store.deleteSubject({ userId: USER_A, entityKey: memoryEntityKey(mission.target, 'live'), missionType: 'growth' });
  assert.deepEqual(sql('select run_id from public.runs order by 1').map((r: any) => r.run_id), [3, 4, 6].map(runId));
  for (const t of ['beliefs', 'weights', 'forecasts', 'hypotheses']) assert.equal(sql(`select 1 from public.${t}`).length, 3, t);
  for (const m of [mission, month]) assert.deepEqual(await store.loadMemory({ userId: USER_A, entityKey: memoryEntityKey(mission.target, 'live'), mission: m }), emptyMemory());
  for (const n of [3, 4]) await store.deleteRun(USER_A, runId(n));
  await store.deleteRun(USER_B, runId(6));
  ok('deleting a subject covers every time window and leaves other subjects alone');

  await realRuns();
  if (viaPostgrest) await throughPostgrest();
}

/** The pipeline's own output, not a fixture: a year of monthly sample runs, long enough for forecasts to resolve. */
async function realRuns() {
  const target = { userId: USER_B, entityKey: memoryEntityKey(mission.target, 'demo'), mission };
  let expected = emptyMemory();
  for (let i = 0; i < 12; i++) {
    const memory = await store.loadMemory(target);
    assert.deepEqual(memory, expected, `before run ${i}`);
    const record = await executeRun({ runId: randomUUID(), mission, evidenceMode: 'demo', storageMode: 'supabase', memory, now: new Date(Date.UTC(2026, i, 1)), emit() {} });
    await store.saveRecord(USER_B, record);
    expected = applyRunToMemory(memory, record);
  }
  assert.ok(expected.forecasts.some((f) => f.resolved_at) && Object.keys(expected.beliefs).length > 0 && expected.hypotheses.length > 0);
  for (const r of sql('select run_id from public.runs')) await store.deleteRun(USER_B, r.run_id);
  assert.deepEqual(await store.loadMemory(target), emptyMemory());
  ok('twelve real pipeline runs keep database and browser memory identical');
}

async function throughPostgrest() {
  const queue = createSupabaseQueue(client);
  const id = runId(20);
  await store.createRun({ runId: id, userId: USER_A, mission, evidenceMode: 'live' });
  await assert.rejects(store.createRun({ runId: runId(21), userId: USER_B, mission, evidenceMode: 'live', parentRunId: id }));
  await queue.enqueue({ userId: USER_A, runId: id, evidenceMode: 'live' });
  await queue.enqueue({ userId: USER_A, runId: id, evidenceMode: 'live' });
  assert.deepEqual(await store.getRun(USER_A, id), { status: 'queued', mission, record: null, error: null });
  assert.equal(await store.getRun(USER_B, id), null);

  const execute = (fail: boolean) => async (i: any) => {
    await i.emit({ run_id: id, seq: i.startSeq, kind: 'agent_update', agent: 'EDGAR', phase: 'fetching', detail: 'd', progress: 0.25, partial_result: { a: 1 }, ts: '2026-01-01T00:00:00.000Z' });
    await i.onAgentResult(agentResult('EDGAR'));
    assert.equal((await store.getRun(USER_A, id))?.status, 'running');
    if (fail) throw Object.assign(new Error('paused'), { name: 'RunPausedError' });
    assert.deepEqual(i.done, [agentResult('EDGAR')]);
    return makeRecord(20);
  };
  const deps = { queue, store, now: Date.now };
  assert.equal((await drainJobs({ ...deps, execute: execute(true) }, { maxJobs: 1 })).paused, 1);
  assert.equal((await drainJobs({ ...deps, execute: execute(false) })).succeeded, 1);
  assert.deepEqual((await store.listEvents(USER_A, id, -1)).map((e) => [e.seq, e.kind, e.ts.at(-1)]), [[0, 'agent_update', 'Z'], [1, 'agent_update', 'Z'], [2, 'done', 'Z']]);
  assert.deepEqual((await store.listEvents(USER_A, id, 1)).map((e) => e.seq), [2]);
  assert.deepEqual((await store.getRun(USER_A, id))?.record, makeRecord(20));
  assert.deepEqual((await store.listRuns(USER_A, 5)).map((r) => r.run_id), [id]);
  await store.failRun(USER_A, id, 'late');
  assert.equal((await store.getRun(USER_A, id))?.status, 'completed');
  const [job] = sql('select status, attempts, payload from public.jobs');
  assert.deepEqual([job.status, job.attempts, job.payload.completed_agents], ['succeeded', 1, []]);

  await store.createRun({ runId: runId(22), userId: USER_A, mission, evidenceMode: 'demo' });
  await store.failRun(USER_A, runId(22), 'broke');
  assert.equal((await store.getRun(USER_A, runId(22)))?.error, 'broke');

  const cache = createSupabaseCache(client);
  assert.equal(await cache.get('k'), null);
  await cache.set('k', { v: [1, 'two'] }, 60, 'FRED');
  await cache.set('k', { v: [2] }, 60, 'FRED');
  assert.deepEqual(await cache.get('k'), { v: [2] });
  const limiter = createSupabaseLimiter(client);
  assert.deepEqual(await limiter.acquire('X', { max: 1, windowSeconds: 5 }), { ok: true, retryAfterMs: 0 });
  const refused = await limiter.acquire('X', { max: 1, windowSeconds: 5 });
  assert.ok(!refused.ok && refused.retryAfterMs > 0 && refused.retryAfterMs <= 5000);
  await limiter.backoff('X', Date.now() + 60_000);
  assert.ok((await limiter.acquire('X', { max: 1, windowSeconds: 5 })).retryAfterMs > 50_000);
  ok('store, queue, worker loop, cache and limiter work through PostgREST');
}

main().catch((e) => { console.error(e); process.exit(1); });
