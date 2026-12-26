import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';
import { POST as stream } from '../app/api/runs/stream/route';
import { GET as drain } from '../app/api/worker/drain/route';
import { GET as list } from '../app/api/runs/route';
import { POST as news } from '../app/api/news/route';
import { POST as intent } from '../app/api/intent/route';
import { DELETE as removeRoute } from '../app/api/runs/[runId]/route';
import { QUESTIONS } from '../lib/catalog/missions';
import { HttpError, readJson, throttle } from '../lib/api/http';
import { parseMemory } from '../lib/api/schemas';
import { emptyMemory } from '../lib/types/keys';
import { makeRecord, runId, USER_A } from '../supabase/tests/fixtures';

before(() => { process.env.SIGNAL_DEMO_DELAY = '0'; for (const k of ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'LLM_PROVIDER', 'CRON_SECRET', 'VERCEL', 'RUNS_PER_MINUTE']) delete process.env[k]; process.env.TRUSTED_PROXY_HOPS = '1'; });
const mission = { role: 'client_partner', business_situation: 'qbr', target_type: 'client', target: 'Northwind Retail', business_question: 'growth', horizon_days: 90, selected_dimensions: ['account_growth'] };
const post = (body: unknown, ip = 'a') => new Request('http://x/api', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': ip } });

test('stream sends events, then the record, then done', async () => {
  const res = await stream(post({ mission, evidence_mode: 'demo' }));
  assert.equal(res.status, 200);
  const lines = (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.at(-2).type, 'record');
  assert.equal(lines.at(-1).event.kind, 'done');
  assert.equal(lines.at(-1).event.seq, lines.filter((l) => l.type === 'event').length - 1);
});
test('bad input gets a plain 400', async () => {
  for (const body of ['{', { mission: { ...mission, target: ' ' } }, { mission: { ...mission, horizon_days: 45 } }, {}, { mission: { ...mission, selected_dimensions: [] } }]) {
    assert.equal((await stream(post(body, 'b'))).status, 400);
  }
});
test('one visitor cannot hammer the endpoint', async () => {
  let last = 0;
  for (let i = 0; i < 21; i++) last = (await stream(post('{', 'c'))).status;
  assert.equal(last, 429);
});
/** How many of n requests get through. */
const allowed = (n: number, bucket: string, make: (i: number) => { headers?: Record<string, string>; user?: string }, max = 5) => {
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const { headers, user } = make(i);
    try { throttle(new Request('http://x', { headers }), bucket, max, user); ok++; } catch (e) { assert.equal((e as HttpError).status, 429); }
  }
  return ok;
};
test('a made-up address does not get a fresh allowance', () => {
  const forged = (i: number) => ({ headers: { 'x-forwarded-for': `9.9.9.${i}, 10.0.0.1` } });
  assert.equal(allowed(9, 't1', forged), 5, 'the last hop is the one our proxy wrote');
  delete process.env.TRUSTED_PROXY_HOPS;
  try {
    assert.equal(allowed(40, 't2', forged), 30, 'without a known proxy everyone shares one larger allowance');
    process.env.VERCEL = '1';
    assert.equal(allowed(9, 't3', (i) => ({ headers: { 'x-forwarded-for': `9.9.9.${i}`, 'x-vercel-forwarded-for': '1.1.1.1' } })), 5);
  } finally { delete process.env.VERCEL; process.env.TRUSTED_PROXY_HOPS = '1'; }
  assert.equal(allowed(9, 't4', (i) => ({ ...forged(i), user: 'u' })), 5);
});
test('a flood of new addresses does not reset a visitor who is blocked', () => {
  allowed(4000, 't5', (i) => ({ user: `x${i}` }));
  assert.equal(allowed(6, 't5', () => ({ user: 'me' })), 5);
  allowed(2000, 't5', (i) => ({ user: `y${i}` }));
  assert.equal(allowed(1, 't5', () => ({ user: 'me' })), 0);
});
test('RUNS_PER_MINUTE changes the run limit', async () => {
  process.env.RUNS_PER_MINUTE = '2';
  try {
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await stream(post('{', 'rpm'))).status);
    assert.deepEqual(statuses, [400, 400, 429]);
  } finally { delete process.env.RUNS_PER_MINUTE; }
});
test('only JSON is accepted, so another site cannot post without a preflight', async () => {
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', '']) {
    const res = await intent(new Request('http://x', { method: 'POST', body: '{}', headers: { 'content-type': type } }));
    assert.equal(res.status, 415, type);
  }
  assert.deepEqual(await readJson(new Request('http://x', { method: 'POST', body: '{"a":"\u00e9"}', headers: { 'content-type': 'Application/JSON; charset=utf-8' } })), { a: '\u00e9' });
  await assert.rejects(readJson(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' } })), { status: 400 });
});
test('an oversized body is dropped while it arrives, not after', async () => {
  let sent = 0;
  const body = new ReadableStream({ pull(c) { sent++; if (sent > 100) c.close(); else c.enqueue(new Uint8Array(100_000).fill(32)); } });
  const req = new Request('http://x', { method: 'POST', body, duplex: 'half', headers: { 'content-type': 'application/json' } } as RequestInit);
  await assert.rejects(readJson(req), { status: 413 });
  assert.ok(sent < 20, `read ${sent} chunks`);
});
test('a reader who leaves stops the work, quietly', async () => {
  const realFetch = globalThis.fetch;
  const logged = mock.method(console, 'error', () => undefined);
  let calls = 0;
  let first!: () => void;
  const started = new Promise<void>((resolve) => { first = resolve; });
  // Every source answers, slowly enough for the reader to leave during the first call.
  globalThis.fetch = ((_url: string, init: RequestInit) => new Promise((resolve, reject) => {
    calls++; first();
    if (init.signal?.aborted) return reject(init.signal.reason);
    init.signal?.addEventListener('abort', () => reject(init.signal!.reason));
    setTimeout(() => resolve(Response.json({ batchcomplete: true, query: { pages: [] } })), 100);
  })) as unknown as typeof fetch;
  try {
    const res = await stream(post({ mission, evidence_mode: 'live' }, 'e'));
    const reader = res.body!.getReader();
    await reader.read();
    await started;
    const before = calls;
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(calls, before);
    assert.equal(logged.mock.callCount(), 0);
  } finally { globalThis.fetch = realFetch; logged.mock.restore(); }
});
test('pages cannot be framed and send the basic security headers', async () => {
  const path = '../next.config.mjs';
  const { default: config } = await import(path);
  const [{ source, headers }] = await config.headers();
  const sent = Object.fromEntries(headers.map((h: { key: string; value: string }) => [h.key, h.value]));
  assert.equal(source, '/:path*');
  assert.match(sent['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.deepEqual([sent['X-Frame-Options'], sent['X-Content-Type-Options'], sent['Referrer-Policy'], config.poweredByHeader], ['DENY', 'nosniff', 'strict-origin-when-cross-origin', false]);
});
test('memory from the browser is validated', () => {
  assert.deepEqual(parseMemory({ beliefs: { k: { mean: 'x', var: 1, last_obs_ts: null } } }), emptyMemory());
  assert.deepEqual(parseMemory({ ...emptyMemory(), run_count: 3 }).run_count, 3);
  assert.deepEqual(parseMemory(undefined), emptyMemory());
});
test('worker and saved-run routes are closed without configuration', async () => {
  assert.equal((await drain(new Request('http://x', { headers: { authorization: 'Bearer undefined' } }))).status, 401);
  assert.equal((await list(new Request('http://x'))).status, 404);
});
test('intent falls back to rules without a model', async () => {
  const body = await (await intent(post({ text: 'QBR with Meridian Bank', role: 'client_partner' }, 'd'))).json();
  assert.equal(body.mission.target, 'Meridian Bank');
  assert.equal(body.method, 'rules');
});
test('removing a subject looks up the run and deletes it under every question ever asked about it', async () => {
  const realFetch = globalThis.fetch;
  const env = { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'k', ALLOW_SEED_USER: 'true', SEED_USER_ID: USER_A };
  Object.assign(process.env, env);
  const deleted: unknown[] = [];
  let row: unknown = { status: 'completed', record: makeRecord(1, 0, { evidence_mode: 'demo' }) };
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!String(url).includes('/rpc/')) return Response.json(row ? [row] : []);
    deleted.push(String(url).split('/').at(-1), JSON.parse(String(init.body)));
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  const remove = () => removeRoute(new Request(`http://x/api/runs/${runId(1)}?scope=subject`, { method: 'DELETE' }), { params: Promise.resolve({ runId: runId(1) }) });
  try {
    assert.equal((await remove()).status, 200);
    const calls = deleted.filter((d) => d !== 'delete_subject') as Array<Record<string, string>>;
    assert.ok(calls.every((c) => c.p_user_id === USER_A && c.p_entity === 'sample:northwind example'));
    assert.deepEqual(calls.map((c) => c.p_mission_type).sort(), Object.keys(QUESTIONS).sort());
    deleted.length = 0;
    row = null;
    assert.equal((await remove()).status, 404);
    assert.equal(deleted.length, 0);
  } finally { globalThis.fetch = realFetch; for (const k of Object.keys(env)) delete process.env[k]; }
});

test('news answers with nothing when it is not set up, and refuses bad or excessive requests', async () => {
  delete process.env.CURRENTS_API_KEY;
  const res = await news(post({ name: 'Nike', topic: false }, 'news-a'));
  assert.deepEqual([res.status, await res.json(), res.headers.get('cache-control')], [200, { ok: true, headlines: [], answered: false }, 'no-store']);
  assert.equal((await news(post({ name: '', topic: false }, 'news-a'))).status, 400);
  let last = 0;
  for (let i = 0; i < 11; i++) last = (await news(post({ name: 'Nike', topic: false }, 'news-b'))).status;
  assert.equal(last, 429);
});
test('a news failure is logged without the key and leaves the brief alone', async () => {
  const realFetch = globalThis.fetch;
  const warn = mock.method(console, 'warn', () => undefined);
  process.env.CURRENTS_API_KEY = 'secret-key';
  globalThis.fetch = (async () => new Response('{"msg":"Invalid token"}', { status: 401 })) as typeof fetch;
  try {
    assert.deepEqual(await (await news(post({ name: 'Nike', topic: false }, 'news-c'))).json(), { ok: true, headlines: [], answered: false });
    globalThis.fetch = (async () => Response.json({ status: 'ok', news: [] })) as typeof fetch;
    assert.deepEqual(await (await news(post({ name: 'Nike', topic: false, ticker: 'NKE' }, 'news-c'))).json(), { ok: true, headlines: [], answered: true }, 'finding nothing is an answer');
    assert.match(String(warn.mock.calls[0].arguments[0]), /CURRENTS failed: .*401/);
    assert.doesNotMatch(String(warn.mock.calls[0].arguments[0]), /secret|Nike/);
  } finally { globalThis.fetch = realFetch; warn.mock.restore(); delete process.env.CURRENTS_API_KEY; }
});
