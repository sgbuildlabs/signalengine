import type { CacheStore, RateLimiter } from './http';

export function createMemoryCache(now: () => number = Date.now, maxEntries = 300): CacheStore {
  const entries = new Map<string, { value: unknown; expires: number }>();
  return {
    async get(key) {
      const hit = entries.get(key);
      if (!hit) return null;
      if (hit.expires > now()) return hit.value;
      entries.delete(key);
      return null;
    },
    async set(key, value, ttlSeconds) {
      entries.delete(key);
      entries.set(key, { value, expires: now() + ttlSeconds * 1000 });
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
    },
  };
}

/** Sliding window per source, plus a pause set by backoff(). */
export function createMemoryLimiter(now: () => number = Date.now): RateLimiter {
  const calls = new Map<string, number[]>();
  const paused = new Map<string, number>();
  return {
    async acquire(source, { max, windowSeconds }) {
      const t = now();
      const until = paused.get(source) ?? 0;
      if (until > t) return { ok: false, retryAfterMs: until - t };
      const windowMs = windowSeconds * 1000;
      const recent = (calls.get(source) ?? []).filter((c) => c > t - windowMs);
      calls.set(source, recent);
      if (recent.length >= max) return { ok: false, retryAfterMs: recent[recent.length - max] + windowMs - t };
      recent.push(t);
      return { ok: true, retryAfterMs: 0 };
    },
    async backoff(source, untilMs) {
      paused.set(source, Math.max(untilMs, paused.get(source) ?? 0));
    },
  };
}
