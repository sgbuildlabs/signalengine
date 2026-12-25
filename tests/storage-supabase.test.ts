import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { isSupabaseConfigured } from '@/lib/storage/config';
import { StoreError } from '@/lib/storage/errors';
import { toJsonb } from '@/lib/storage/json';
import { buildSavePayload } from '@/lib/storage/save-payload';
import { createSupabaseCache, createSupabaseLimiter } from '@/lib/storage/supabase-http';
import { createSupabaseStore } from '@/lib/storage/supabase-store';
import { getUserFromRequest } from '@/lib/supabase/server';
import { makeChallenge, makeOutage, makeRecord, mission, runId, USER_A } from '@/supabase/tests/fixtures';

type Call = { url: URL; method: string; body: any };
function stub(reply: (c: Call) => { status?: number; body?: unknown }) {
  const calls: Call[] = [];
  const client = createClient('https://stub.example', 'key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const call = { url: new URL(String(input)), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
        calls.push(call);
        const { status = 200, body } = reply(call);
        return new Response(body === undefined ? null : JSON.stringify(body), { status: body === undefined ? 204 : status, headers: { 'content-type': 'application/json' } });
      },
    },
  });
  return { client, calls };
}

test('every service-role table query is limited to one user', async () => {
  const { client, calls } = stub((c) => ({ body: c.method === 'GET' ? [] : undefined }));
  const s = createSupabaseStore(client);
  await s.getRun(USER_A, runId(1));
  await s.listRuns(USER_A, 5);
  await s.listEvents(USER_A, runId(1), 3);
  await s.failRun(USER_A, runId(1), 'x');
  assert.equal(calls.length, 4);
  for (const c of calls) assert.equal(c.url.searchParams.get('user_id'), `eq.${USER_A}`, c.url.href);
  assert.equal(calls[1].url.searchParams.get('is_challenge'), 'eq.false');
  assert.equal(calls[2].url.searchParams.get('seq'), 'gt.3');
  assert.equal(calls[3].url.searchParams.get('status'), 'in.(queued,running)');
});

test('deleting a subject names the user, the subject and the question', async () => {
  const { client, calls } = stub(() => ({ body: undefined }));
  await createSupabaseStore(client).deleteSubject({ userId: USER_A, entityKey: 'northwind example', missionType: 'growth' });
  assert.ok(calls[0].url.pathname.endsWith('/rpc/delete_subject'));
  assert.deepEqual(calls[0].body, { p_user_id: USER_A, p_entity: 'northwind example', p_mission_type: 'growth' });
});

test('a malformed run id never reaches the database', async () => {
  const { client, calls } = stub(() => ({ body: [] }));
  const s = createSupabaseStore(client);
  assert.equal(await s.getRun(USER_A, 'not-a-uuid'), null);
  assert.deepEqual(await s.listEvents(USER_A, "x'; drop", 0), []);
  await s.deleteRun(USER_A, '');
  await s.appendEvents(USER_A, []);
  assert.equal(calls.length, 0);
});

test('database errors surface with their code', async () => {
  const { client } = stub(() => ({ status: 400, body: { message: 'bad', code: '23503' } }));
  await assert.rejects(createSupabaseStore(client).saveRecord(USER_A, makeRecord(1)), (e: unknown) => e instanceof StoreError && e.code === '23503' && e.status === 400);
});

test('events are read past one page', async () => {
  const { client, calls } = stub((c) => {
    const after = Number(c.url.searchParams.get('seq')!.slice(3));
    return { body: Array.from({ length: Math.min(500, 699 - after) }, (_, i) => ({ seq: after + 1 + i, ts: '2026-01-01T00:00:00+00:00' })) };
  });
  const events = await createSupabaseStore(client).listEvents(USER_A, runId(1), -1);
  assert.deepEqual([events.length, events.at(-1)!.seq, events[0].ts, calls.length], [700, 699, '2026-01-01T00:00:00.000Z', 2]);
});

test('save payload: memory only for base runs, unusable signals dropped, unfinished runs refused', () => {
  const r = makeRecord(1);
  r.model.signals.push({ ...r.model.signals[0], raw_value: NaN }, { ...r.model.signals[0], raw_value: Infinity });
  r.model.signals[0].timestamp = 'nope';
  const p = buildSavePayload(r);
  assert.equal(p.signals.length, 1);
  assert.equal(p.signals[0].ts, r.created_at);
  assert.equal(p.run.entity, 'northwind example');
  assert.equal(p.memory?.beliefs.length, 1);
  assert.equal(buildSavePayload(makeChallenge(2, 1)).memory, null);
  assert.equal(buildSavePayload(makeOutage(2)).memory, null);
  assert.equal(buildSavePayload(makeRecord(1, 0, { evidence_mode: 'demo' })).run.entity, 'sample:northwind example');
  assert.throws(() => buildSavePayload(makeRecord(1, 0, { status: 'failed' })), TypeError);
});

test('text Postgres cannot store is cleaned, everything else survives', () => {
  assert.deepEqual(toJsonb({ a: 'x\0y', b: ['cut\ud83d', 'whole \u{1F600}', 'literal \\u0000'], c: NaN, d: null }),
    { a: 'xy', b: ['cut', 'whole \u{1F600}', 'literal \\u0000'], c: null, d: null });
});

test('cache and limiter speak the shared interfaces', async () => {
  const { client, calls } = stub((c) => {
    if (c.url.pathname.endsWith('/acquire_rate_limit')) return { body: { ok: false, retry_after_ms: 1200 } };
    return { body: c.method === 'GET' ? [{ value: { hits: 2 } }] : undefined };
  });
  const cache = createSupabaseCache(client, () => Date.UTC(2026, 0, 1));
  assert.deepEqual(await cache.get('k'), { hits: 2 });
  assert.equal(calls[0].url.searchParams.get('expires_at'), 'gt.2026-01-01T00:00:00.000Z');
  await cache.set('k', { v: 1 }, 60, 'FRED');
  assert.equal(calls[1].body.expires_at, '2026-01-01T00:01:00.000Z');
  await cache.set('k', null, 60, 'FRED');
  await cache.set('k', 1, 0, 'FRED');
  assert.equal(calls.length, 2);
  assert.deepEqual(await createSupabaseLimiter(client).acquire('GDELT', { max: 1, windowSeconds: 5 }), { ok: false, retryAfterMs: 1200 });
});

const NAMES = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SEED_USER_ID', 'ALLOW_SEED_USER'];
const saved = Object.fromEntries(NAMES.map((n) => [n, process.env[n]]));
const realFetch = globalThis.fetch;
const env = (values: Record<string, string>) => { for (const n of NAMES) delete process.env[n]; Object.assign(process.env, values); };
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const n of NAMES) if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n];
});
const request = (authorization?: string) => new Request('https://app.example', authorization ? { headers: { authorization } } : undefined);

test('storage counts as configured only with a url and a service key', () => {
  env({});
  assert.equal(isSupabaseConfigured(), false);
  env({ SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: '  ' });
  assert.equal(isSupabaseConfigured(), false);
  env({ NEXT_PUBLIC_SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' });
  assert.equal(isSupabaseConfigured(), true);
});

test('the seed user needs an explicit opt-in and no sign-in configuration', async () => {
  env({ SEED_USER_ID: USER_A });
  assert.equal(await getUserFromRequest(request()), null);
  env({ SEED_USER_ID: USER_A, ALLOW_SEED_USER: 'true' });
  assert.deepEqual(await getUserFromRequest(request()), { id: USER_A });
  env({ ALLOW_SEED_USER: 'true' });
  assert.equal(await getUserFromRequest(request()), null);
  env({ SEED_USER_ID: USER_A, ALLOW_SEED_USER: 'true', NEXT_PUBLIC_SUPABASE_URL: 'https://p.example', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' });
  assert.equal(await getUserFromRequest(request()), null);
});

test('a bearer token is validated with Supabase Auth', async () => {
  env({ NEXT_PUBLIC_SUPABASE_URL: 'https://p.example', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' });
  const seen: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const token = new Headers(init?.headers).get('authorization');
    seen.push(`${String(input)} ${token}`);
    return token === 'Bearer good' ? Response.json({ id: USER_A, aud: 'authenticated' }) : Response.json({ msg: 'invalid', code: 401 }, { status: 401 });
  }) as typeof fetch;
  assert.deepEqual(await getUserFromRequest(request('Bearer good')), { id: USER_A });
  assert.equal(await getUserFromRequest(request('Bearer forged')), null);
  assert.equal(await getUserFromRequest(request('Basic good')), null);
  assert.deepEqual(seen, ['https://p.example/auth/v1/user Bearer good', 'https://p.example/auth/v1/user Bearer forged']);
});

test('an auth service that is down or busy is not mistaken for a signed-out user', async () => {
  env({ NEXT_PUBLIC_SUPABASE_URL: 'https://p.example', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' });
  const answer = (reply: () => Response) => {
    globalThis.fetch = (async () => reply()) as typeof fetch;
    return getUserFromRequest(request('Bearer t'));
  };
  const status = (code: number) => () => Response.json({ msg: 'x', code }, { status: code });
  for (const code of [400, 401, 403]) assert.equal(await answer(status(code)), null, String(code));
  for (const code of [408, 429, 500, 503]) await assert.rejects(answer(status(code)), { status: 503 }, String(code));
  await assert.rejects(answer(() => { throw new TypeError('fetch failed'); }), { status: 503 });
});
