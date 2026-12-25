import { createHttpClient } from '@/lib/agents/http';
import { executeRun } from '@/lib/pipeline/execute';
import { createSupabaseCache, createSupabaseLimiter } from '@/lib/storage/supabase-http';
import { createSupabaseStore } from '@/lib/storage/supabase-store';
import { getSupabaseServiceClient } from '@/lib/supabase/server';
import { drainJobs, type DrainOptions, type DrainSummary } from './drain';
import { createSupabaseQueue } from './queue';
import { errorText } from './retry';

/** Drains due jobs against the configured Supabase project. */
export async function runWorker(opts?: DrainOptions): Promise<DrainSummary> {
  const client = getSupabaseServiceClient();
  const log = (message: string) => console.error(`[worker] ${message}`);
  const summary = await drainJobs({
    queue: createSupabaseQueue(client),
    store: createSupabaseStore(client),
    execute: executeRun,
    http: createHttpClient({ cache: createSupabaseCache(client), limiter: createSupabaseLimiter(client) }),
    now: Date.now,
    log,
  }, opts);
  const { error } = await client.rpc('purge_operational_data');
  if (error) log(errorText(error));
  return summary;
}
