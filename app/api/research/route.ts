import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createHttpClient } from '@/lib/agents/http';
import { createMemoryCache, createMemoryLimiter } from '@/lib/agents/http-memory';
import { research } from '@/lib/agents/research';
import { fail, HttpError, readJson, throttle } from '@/lib/api/http';
import { isSupabaseConfigured } from '@/lib/storage/config';
import { getUserFromRequest } from '@/lib/supabase/server';

export const maxDuration = 120;
const optional = (most: number) => z.string().trim().max(most).nullish();
const body = z.object({ name: z.string().trim().min(2).max(200), topic: z.boolean(), legal_name: optional(200), description: optional(1_500), question: optional(600) });

/** Each study costs money, so one running copy of the server makes only so many a day, whoever asks. */
const perDay = () => { const n = Number(process.env.RESEARCH_PER_DAY); return Number.isInteger(n) && n >= 0 && process.env.RESEARCH_PER_DAY?.trim() ? n : 200; };
let spent = { day: '', count: 0 };

/** A cited web study for a brief on screen. Not stored here: only the browser that asked keeps it. */
export async function POST(req: Request) {
  try {
    const user = isSupabaseConfigured() ? await getUserFromRequest(req) : undefined;
    if (user === null) throw new HttpError(401, 'Please sign in to continue.');
    const input = body.parse(await readJson(req));
    const key = process.env.PARALLEL_API_KEY?.trim();
    const day = new Date().toISOString().slice(0, 10);
    if (spent.day !== day) spent = { day, count: 0 };
    if (!key || spent.count >= perDay()) return NextResponse.json({ ok: true, available: false, research: null }, { headers: { 'Cache-Control': 'no-store' } });
    throttle(req, 'research', 6, user?.id);
    spent.count++;
    const http = createHttpClient({ cache: createMemoryCache(), limiter: createMemoryLimiter() });
    const started = Date.now();
    const found = await research({ name: input.name, topic: input.topic, legalName: input.legal_name, description: input.description, question: input.question }, key, http, req.signal).catch((e: unknown) => {
      // Names the service and the problem, never the key or what was looked up.
      console.warn(`[source] PARALLEL research failed: ${e instanceof Error ? e.message : 'unknown'}`);
      return null;
    });
    console.info(`[source] PARALLEL research ${found ? `gave ${found.findings.length} findings` : 'gave nothing usable'} in ${Math.round((Date.now() - started) / 1000)} s`);
    return NextResponse.json({ ok: true, available: true, research: found }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return fail(error); }
}
