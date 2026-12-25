import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { createHttpClient, fetchJson, HttpError, MAX_RESPONSE_BYTES, sleep } from '@/lib/agents/http';
import { createMemoryCache, createMemoryLimiter } from '@/lib/agents/http-memory';
import { fakeHttp, NOW } from './fixtures/builders';

const URL_ = 'https://hn.algolia.com/api/v1/search?query=x';
const kind = (k: string) => (e: unknown) => e instanceof HttpError && e.kind === k;

test('refuses plain http, unknown hosts, ports and embedded logins without sending anything', async () => {
  const { http, calls } = fakeHttp(() => ({}));
  for (const u of ['http://hn.algolia.com/', 'https://example.com/', 'https://hn.algolia.com:8443/', 'https://a@hn.algolia.com/', 'https://169.254.169.254/', 'nonsense']) {
    await assert.rejects(http.json(u, { source: 'X' }), kind('blocked'), u);
  }
  assert.equal(calls.length, 0);
});

test('refuses a reply that was redirected to another host', async () => {
  const res = Response.json({});
  Object.defineProperty(res, 'url', { value: 'https://internal.example/' });
  await assert.rejects(fakeHttp(() => res).http.json(URL_, { source: 'X' }), kind('blocked'));
});

test('caches good replies until they expire, and never uncached ones', async () => {
  let clock = 0;
  let n = 0;
  const http = createHttpClient({
    cache: createMemoryCache(() => clock), limiter: createMemoryLimiter(), fetch: (async () => Response.json({ n: ++n })) as unknown as typeof fetch,
  });
  const opts = { source: 'X', ttlSeconds: 10 };
  assert.deepEqual(await http.json(URL_, opts), { n: 1 });
  assert.deepEqual(await http.json(URL_, opts), { n: 1 });
  clock = 10_001;
  assert.deepEqual(await http.json(URL_, opts), { n: 2 });
  assert.deepEqual(await http.json(URL_, { source: 'X' }), { n: 3 });
});

test('cache keys are hashed, so a target never appears in storage', async () => {
  const keys: string[] = [];
  const http = createHttpClient({
    cache: { get: async (k) => { keys.push(k); return null; }, set: async (k) => { keys.push(k); } }, limiter: createMemoryLimiter(),
    fetch: (async () => Response.json({})) as unknown as typeof fetch,
  });
  await http.json(`${URL_}secretname`, { source: 'X', ttlSeconds: 5 });
  assert.equal(keys.length, 2);
  for (const k of keys) assert.match(k, /^[0-9a-f]{64}$/);
});

test('a broken cache does not break the request', async () => {
  const boom = async () => { throw new Error('db down'); };
  const http = createHttpClient({ cache: { get: boom, set: boom }, limiter: createMemoryLimiter(), fetch: (async () => Response.json({ ok: 1 })) as unknown as typeof fetch });
  assert.deepEqual(await http.json(URL_, { source: 'X', ttlSeconds: 5 }), { ok: 1 });
});

test('retries 5xx and network failures with growing delays, then reports the failure', async () => {
  let n = 0;
  const flaky = fakeHttp(() => (++n === 1 ? new Response('', { status: 503 }) : n === 2 ? new TypeError('fetch failed') : { ok: true }));
  assert.deepEqual(await flaky.http.json(URL_, { source: 'X' }), { ok: true });
  assert.deepEqual(flaky.waits, [1000, 2000]);

  const down = fakeHttp(() => new Response('', { status: 500 }));
  await assert.rejects(down.http.json(URL_, { source: 'X' }), (e) => e instanceof HttpError && e.kind === 'http' && e.status === 500);
  assert.equal(down.calls.length, 3);
});

test('does not retry a 404', async () => {
  const { http, calls } = fakeHttp(() => new Response('', { status: 404 }));
  await assert.rejects(http.json(URL_, { source: 'X' }), (e) => e instanceof HttpError && e.status === 404);
  assert.equal(calls.length, 1);
});

test('honours Retry-After in seconds and as a date, and gives up when it is too long', async () => {
  for (const header of ['7', new Date(Number(NOW) + 7000).toUTCString()]) {
    let n = 0;
    const { http, waits } = fakeHttp(() => (++n === 1 ? new Response('', { status: 429, headers: { 'retry-after': header } }) : { ok: 1 }));
    await http.json(URL_, { source: 'X' });
    assert.ok(waits[0] > 6000 && waits[0] <= 7000, `${header}: ${waits[0]}`);
  }
  const long = fakeHttp(() => new Response('', { status: 429, headers: { 'retry-after': '3600' } }));
  await assert.rejects(long.http.json(URL_, { source: 'X' }), kind('rate_limited'));
  assert.equal(long.calls.length, 1);
  assert.deepEqual(long.waits, []);
});

test('a 403 with an exhausted quota is a rate limit; a bare 403 is not', async () => {
  const spent = fakeHttp(() => new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Number(NOW) / 1000 + 900) } }));
  await assert.rejects(spent.http.json(URL_, { source: 'X' }), kind('rate_limited'));
  await assert.rejects(fakeHttp(() => new Response('', { status: 403 })).http.json(URL_, { source: 'X' }), kind('http'));
});

test('waits for the limiter, and stops when the wait is too long', async () => {
  const { http, waits } = fakeHttp(() => ({}));
  const opts = { source: 'X', limit: { max: 1, windowSeconds: 6 } };
  await http.json(URL_, opts);
  await http.json(URL_, opts);
  assert.deepEqual(waits, [6000]);
  await assert.rejects(http.json(URL_, { ...opts, maxWaitMs: 100 }), kind('rate_limited'));
});

test('rejects oversized replies whether or not the size is declared', async () => {
  const declared = fakeHttp(() => new Response('x', { headers: { 'content-length': String(MAX_RESPONSE_BYTES + 1) } }));
  await assert.rejects(declared.http.text(URL_, { source: 'X' }), kind('too_large'));
  const streamed = fakeHttp(() => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(8 * 1024 * 1024)); } })));
  await assert.rejects(streamed.http.text(URL_, { source: 'X' }), kind('too_large'));
});

test('times out a server that never answers', async () => {
  const hang = ((_: string, init: RequestInit) => new Promise((_r, reject) => { init.signal!.addEventListener('abort', () => reject(init.signal!.reason)); })) as unknown as typeof fetch;
  const http = createHttpClient({ cache: createMemoryCache(), limiter: createMemoryLimiter(), fetch: hang });
  const keepAlive = setTimeout(() => {}, 1000);
  await assert.rejects(http.json(URL_, { source: 'X', timeoutMs: 20, retries: 0 }), kind('timeout'));
  clearTimeout(keepAlive);
});

test('an unexpected shape or non-JSON is an error and is not cached', async () => {
  let n = 0;
  const { http } = fakeHttp(() => (++n === 1 ? { nope: 1 } : n === 2 ? new Response('Sorry, try later') : { a: 1 }));
  const schema = z.object({ a: z.number() });
  const opts = { source: 'X', ttlSeconds: 60 };
  await assert.rejects(fetchJson(http, URL_, schema, opts), kind('schema'));
  await assert.rejects(fetchJson(http, URL_, schema, opts), (e) => e instanceof HttpError && e.kind === 'not_json' && e.body === 'Sorry, try later');
  assert.deepEqual(await fetchJson(http, URL_, schema, opts), { a: 1 });
});

test('memory limiter: sliding window, separate sources, backoff', async () => {
  let clock = 0;
  const l = createMemoryLimiter(() => clock);
  const limit = { max: 2, windowSeconds: 10 };
  assert.equal((await l.acquire('A', limit)).ok, true);
  clock = 4000;
  assert.equal((await l.acquire('A', limit)).ok, true);
  assert.deepEqual(await l.acquire('A', limit), { ok: false, retryAfterMs: 6000 });
  assert.equal((await l.acquire('B', limit)).ok, true);
  clock = 10_000;
  assert.equal((await l.acquire('A', limit)).ok, true);
  await l.backoff('B', 15_000);
  assert.deepEqual(await l.acquire('B', limit), { ok: false, retryAfterMs: 5000 });
});

test('memory cache drops the oldest entry past its size limit', async () => {
  const c = createMemoryCache(() => 0, 2);
  for (const k of ['a', 'b', 'c']) await c.set(k, k, 10, 'X');
  assert.equal(await c.get('a'), null);
  assert.equal(await c.get('c'), 'c');
});

test('sleep stops at once when cancelled', async () => {
  await assert.rejects(sleep(60_000, AbortSignal.abort()), kind('timeout'));
});
