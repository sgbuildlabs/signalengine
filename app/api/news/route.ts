import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createHttpClient } from '@/lib/agents/http';
import { createMemoryCache, createMemoryLimiter } from '@/lib/agents/http-memory';
import { tavilyHeadlines } from '@/lib/agents/tavily';
import { fail, HttpError, readJson, throttle } from '@/lib/api/http';
import { isSupabaseConfigured } from '@/lib/storage/config';
import { getUserFromRequest } from '@/lib/supabase/server';

export const maxDuration = 30;
const body = z.object({ name: z.string().trim().min(1).max(200), topic: z.boolean(), ticker: z.string().trim().max(12).nullish() });

/** Kept between requests, so that a name looked up again soon costs nothing. */
const cache = createMemoryCache();

/** Headlines for a brief on screen. Asked for when it is opened, so they are as new as the visit. */
export async function POST(req: Request) {
  try {
    const user = isSupabaseConfigured() ? await getUserFromRequest(req) : undefined;
    if (user === null) throw new HttpError(401, 'Please sign in to continue.');
    throttle(req, 'news', 10, user?.id);
    const { name, topic, ticker } = body.parse(await readJson(req));
    const http = createHttpClient({ cache, limiter: createMemoryLimiter() });
    const headlines = await tavilyHeadlines(name, !topic, http, req.signal, ticker || undefined).catch((e: unknown) => {
      // Names the service and the problem, never the key or the name searched for.
      console.warn(`[source] TAVILY failed: ${e instanceof Error ? e.message : 'unknown'}`);
      return null;
    });
    // "No answer" and "nothing about this name" are different things to tell a reader.
    return NextResponse.json({ ok: true, headlines: headlines ?? [], answered: headlines !== null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return fail(error); }
}
