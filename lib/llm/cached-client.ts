import { createHash } from 'node:crypto';
import type { CacheStore } from '@/lib/agents/http';
import type { LLMClient, LLMResponse } from './llm-client';

const SUCCESS_TTL_SECONDS = 6 * 3600;
/** Long enough to stop a retry storm, short enough to recover soon after the provider does. */
const FAILURE_TTL_SECONDS = 60;
type Entry = { response: LLMResponse } | { error: string };

/** The same request gets the same answer, or the same failure for a minute, without asking the provider again. */
export function cachedClient(client: LLMClient, provider: string, model: string, cache: CacheStore): LLMClient {
  return {
    async complete(input) {
      const { system, messages, jsonSchema = null } = input;
      const key = createHash('sha256').update(JSON.stringify([
        provider, model, system, messages.map((m) => [m.role, m.content]), jsonSchema,
      ])).digest('hex');
      const hit = (await cache.get(key)) as Entry | null;
      if (hit) {
        if ('error' in hit) throw new Error(hit.error);
        return hit.response;
      }
      const keep = (entry: Entry, ttl: number) => cache.set(key, entry, ttl, 'LLM');
      try {
        const response = await client.complete(input);
        const unusable = jsonSchema !== null && response.json === undefined;
        await keep({ response }, unusable ? FAILURE_TTL_SECONDS : SUCCESS_TTL_SECONDS);
        return response;
      } catch (e) {
        await keep({ error: e instanceof Error ? e.message : String(e) }, FAILURE_TTL_SECONDS);
        throw e;
      }
    },
  };
}
