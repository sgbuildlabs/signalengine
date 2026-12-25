import type { SupabaseClient } from '@supabase/supabase-js';
import type { CacheStore, RateLimiter } from '@/lib/agents/http';
import { unwrap } from './errors';
import { toJsonb } from './json';

/** Shared across instances and users: holds public-source responses only. Keys arrive already hashed. */
export function createSupabaseCache(client: SupabaseClient, now: () => number = Date.now): CacheStore {
  return {
    async get(key) {
      const row = unwrap(await client.from('cache').select('value').eq('key_hash', key)
        .gt('expires_at', new Date(now()).toISOString()).maybeSingle(), 'read cache') as { value: unknown } | null;
      return row?.value ?? null;
    },
    async set(key, value, ttlSeconds, source) {
      if (value === null || value === undefined || !(ttlSeconds > 0)) return;
      unwrap(await client.from('cache').upsert({
        key_hash: key, source, value: toJsonb(value),
        expires_at: new Date(now() + ttlSeconds * 1000).toISOString(), created_at: new Date(now()).toISOString(),
      }), 'write cache');
    },
  };
}

/** One budget per source for all instances. */
export function createSupabaseLimiter(client: SupabaseClient): RateLimiter {
  return {
    async acquire(source, { max, windowSeconds }) {
      const r = unwrap(await client.rpc('acquire_rate_limit', { p_source: source, p_max: max, p_window_seconds: windowSeconds }),
        'check rate limit') as { ok: boolean; retry_after_ms: number };
      return { ok: r.ok, retryAfterMs: r.retry_after_ms };
    },
    async backoff(source, untilMs) {
      unwrap(await client.rpc('set_rate_limit_backoff', { p_source: source, p_until: new Date(untilMs).toISOString() }), 'pause source');
    },
  };
}
