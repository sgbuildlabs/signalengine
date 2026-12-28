import { createHash } from 'node:crypto';
import type { z } from 'zod';

export interface CacheStore {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown, ttlSeconds: number, source: string): Promise<void>;
}
export interface RateLimit { max: number; windowSeconds: number }
export interface RateLimiter {
  acquire(source: string, limit: RateLimit): Promise<{ ok: boolean; retryAfterMs: number }>;
  backoff(source: string, untilMs: number): Promise<void>;
}

export interface HttpOptions {
  /** Rate-limit bucket and cache label. */
  source: string;
  /** 0 or unset disables caching; required for anything carrying a secret in its response. */
  ttlSeconds?: number;
  /** Remember a 404 for this long, where "does not exist" is itself an answer. */
  missingTtlSeconds?: number;
  limit?: RateLimit;
  headers?: Record<string, string>;
  method?: 'GET' | 'POST';
  body?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
  /** First retry delay when the server gives no Retry-After; doubles each time. */
  backoffMs?: number;
  /** Longest single wait (limiter or Retry-After) before giving up as rate limited. */
  maxWaitMs?: number;
  /** Checked before caching, so an error page is never remembered. */
  schema?: z.ZodType;
  /** For services that refuse with HTTP 200: returns the error to throw instead of caching the reply. */
  refusal?: (value: unknown) => HttpError | null;
}
export interface HttpClient {
  json<T>(url: string, opts: HttpOptions): Promise<T>;
  text(url: string, opts: HttpOptions): Promise<string>;
}
export interface HttpDeps {
  cache: CacheStore;
  limiter: RateLimiter;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export type HttpErrorKind = 'key_refused' | 'rate_limited' | 'timeout' | 'network' | 'http' | 'not_json' | 'schema' | 'too_large' | 'blocked';
/** Messages name the host only: URLs carry the user's target and could carry credentials. */
export class HttpError extends Error {
  constructor(readonly kind: HttpErrorKind, message: string, readonly status: number | null = null, readonly body: string | null = null) {
    super(message);
    this.name = 'HttpError';
  }
}

export const ALLOWED_HOSTS = new Set([
  'data.sec.gov', 'www.sec.gov', 'api.gdeltproject.org', 'fred.stlouisfed.org', 'api.stlouisfed.org', 'wikimedia.org', 'en.wikipedia.org',
  'hn.algolia.com', 'www.federalregister.gov', 'api.github.com', 'oauth.reddit.com', 'www.reddit.com',
  'api.usaspending.gov', 'www.census.gov', 'api.census.gov', 'api.bls.gov', 'api.parallel.ai',
  'lda.gov', 'clinicaltrials.gov', 'api.fda.gov', 'www.saferproducts.gov', 'data.transportation.gov', 'efts.sec.gov', 'api.grants.gov', 'www.cisa.gov',
]);
export const USER_AGENT = 'signal-engine/1.0';
export const MAX_RESPONSE_BYTES = 20 * 1024 * 1024;

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new HttpError('timeout', 'stopped while waiting')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
}

function checkUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new HttpError('blocked', 'invalid address'); }
  if (url.protocol !== 'https:' || url.port || url.username || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new HttpError('blocked', `address not allowed: ${url.protocol}//${url.hostname}`);
  }
  return url;
}

async function readCapped(res: Response, host: string): Promise<string> {
  const tooLarge = () => new HttpError('too_large', `${host}: response larger than ${MAX_RESPONSE_BYTES} bytes`);
  if (Number(res.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
    await res.body?.cancel();
    throw tooLarge();
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    out += decoder.decode(value, { stream: true });
  }
}

/** Milliseconds the server asked us to wait, or null. */
function requestedWait(res: Response, now: number): number | null {
  const header = res.headers.get('retry-after');
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const at = Date.parse(header);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  const reset = Number(res.headers.get('x-ratelimit-reset'));
  // GitHub sends an epoch; other services send a relative number, which is not usable here.
  return res.headers.get('x-ratelimit-remaining') === '0' && reset > 1e9 ? Math.max(0, reset * 1000 - now) : null;
}

export function createHttpClient(deps: HttpDeps): HttpClient {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const wait = deps.sleep ?? sleep;

  async function acquire(host: string, opts: HttpOptions, maxWaitMs: number) {
    if (!opts.limit) return;
    let waited = 0;
    for (;;) {
      const { ok, retryAfterMs } = await deps.limiter.acquire(opts.source, opts.limit);
      if (ok) return;
      const ms = Math.max(50, retryAfterMs);
      if (waited + ms > maxWaitMs) throw new HttpError('rate_limited', `${host}: request limit reached`, 429);
      await wait(ms, opts.signal);
      waited += ms;
    }
  }

  async function request(url: URL, opts: HttpOptions): Promise<string> {
    const host = url.hostname;
    const retries = opts.retries ?? 2;
    const maxWaitMs = opts.maxWaitMs ?? 20_000;
    for (let attempt = 0; ; attempt++) {
      await acquire(host, opts, maxWaitMs);
      let delay = (opts.backoffMs ?? 1000) * 2 ** attempt;
      let error: HttpError;
      try {
        const timeout = AbortSignal.timeout(opts.timeoutMs ?? 12_000);
        const res = await doFetch(url.href, {
          method: opts.method ?? 'GET',
          headers: { 'User-Agent': USER_AGENT, ...opts.headers },
          body: opts.body,
          signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
        });
        // The Census Bureau answers a wrong or inactive key with a redirect to a help page, not an error status.
        if (res.url && /^\/data\/(invalid|missing)_key\.html$/.test(checkUrl(res.url).pathname)) {
          await res.body?.cancel();
          throw new HttpError('key_refused', `${host}: the key was not accepted`);
        }
        if (res.ok) return await readCapped(res, host);

        const asked = requestedWait(res, now());
        const limited = res.status === 429 || (res.status === 403 && asked !== null);
        error = new HttpError(limited ? 'rate_limited' : 'http', `${host}: HTTP ${res.status}`, res.status);
        await res.body?.cancel();
        if (!limited && res.status < 500) throw error;
        delay = asked ?? delay;
        if (limited) await deps.limiter.backoff(opts.source, now() + delay);
      } catch (e) {
        if (e instanceof HttpError) {
          if (e.kind !== 'rate_limited' && !(e.status !== null && e.status >= 500)) throw e;
          error = e;
        } else {
          const name = e instanceof Error ? e.name : '';
          const timedOut = name === 'TimeoutError' || name === 'AbortError';
          error = new HttpError(timedOut ? 'timeout' : 'network', `${host}: ${timedOut ? 'timed out' : 'connection failed'}`);
        }
      }
      if (opts.signal?.aborted || attempt >= retries || delay > maxWaitMs) throw error;
      // Running out of time while waiting to retry: the first problem is the one worth reporting.
      await wait(delay, opts.signal).catch(() => { throw error; });
    }
  }

  async function cached<T>(rawUrl: string, opts: HttpOptions, kind: 'json' | 'text', parse: (body: string, host: string) => T): Promise<T> {
    const url = checkUrl(rawUrl);
    const ttl = opts.ttlSeconds ?? 0;
    const key = createHash('sha256').update(`${kind} ${opts.method ?? 'GET'} ${url.href} ${opts.body ?? ''}`).digest('hex');
    if (ttl > 0) {
      // The cache is an optimisation: if it is down, go to the source.
      const hit = await deps.cache.get(key).catch(() => null);
      if (hit !== null && hit !== undefined) return hit as T;
    }
    const missing = opts.missingTtlSeconds ?? 0;
    if (missing > 0 && await deps.cache.get(`missing-${key}`).catch(() => null)) throw new HttpError('http', `${url.hostname}: HTTP 404`, 404);
    const body = await request(url, opts).catch(async (e: unknown) => {
      if (missing > 0 && e instanceof HttpError && e.status === 404) await deps.cache.set(`missing-${key}`, true, missing, opts.source).catch(() => undefined);
      throw e;
    });
    const value = parse(body, url.hostname);
    if (ttl > 0) await deps.cache.set(key, value, ttl, opts.source).catch(() => undefined);
    return value;
  }

  return {
    json: <T>(url: string, opts: HttpOptions) => cached<T>(url, opts, 'json', (body, host) => {
      let value: unknown;
      try { value = JSON.parse(body); } catch {
        throw new HttpError('not_json', `${host}: reply was not JSON`, 200, body.slice(0, 300));
      }
      if (opts.schema && !opts.schema.safeParse(value).success) throw new HttpError('schema', `${host}: reply had an unexpected shape`);
      const refused = opts.refusal?.(value);
      if (refused) throw refused;
      return value as T;
    }),
    text: (url, opts) => cached<string>(url, opts, 'text', (body) => body),
  };
}

/** Fetch and validate. Validates again after the client so cached or injected values are checked too. */
export async function fetchJson<S extends z.ZodType>(http: HttpClient, url: string, schema: S, opts: HttpOptions): Promise<z.output<S>> {
  const parsed = schema.safeParse(await http.json<unknown>(url, { ...opts, schema }));
  if (!parsed.success) throw new HttpError('schema', `${new URL(url).hostname}: reply had an unexpected shape`);
  return parsed.data;
}
