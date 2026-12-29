import { NextResponse } from 'next/server';
import { z } from 'zod';
import { fail, HttpError, readJson, throttle } from '@/lib/api/http';
import { checkClient, checkPage } from '@/lib/llm/page-check';
import { isSupabaseConfigured } from '@/lib/storage/config';
import { getUserFromRequest } from '@/lib/supabase/server';

export const maxDuration = 90;
const body = z.object({ typed: z.string().trim().min(1).max(600), page: z.string().trim().min(40).max(60_000) });

/** Each check costs money, so one running copy of the server makes only so many a day, whoever asks. */
const perDay = () => { const n = Number(process.env.CHECK_PER_DAY); return Number.isInteger(n) && n >= 0 && process.env.CHECK_PER_DAY?.trim() ? n : 500; };
let spent = { day: '', count: 0 };
const reply = (problems: string[] | null) => NextResponse.json({ ok: true, problems }, { headers: { 'Cache-Control': 'no-store' } });

/** Has a model read a finished page. `problems: null` says it was not checked. */
export async function POST(req: Request) {
  try {
    const user = isSupabaseConfigured() ? await getUserFromRequest(req) : undefined;
    if (user === null) throw new HttpError(401, 'Please sign in to continue.');
    const input = body.parse(await readJson(req));
    const key = process.env.ANTHROPIC_API_KEY?.trim();
    const day = new Date().toISOString().slice(0, 10);
    if (spent.day !== day) spent = { day, count: 0 };
    if (!key || spent.count >= perDay()) return reply(null);
    throttle(req, 'check', 30, user?.id);
    spent.count++;
    const problems = await checkPage(input.typed, input.page, checkClient(key), req.signal).catch((e: unknown) => {
      // Names the problem, never the key or what was looked up.
      console.warn(`[check] failed: ${e instanceof Error ? e.name : 'unknown'}`);
      return null;
    });
    console.info(`[check] ${problems === null ? 'not checked' : `${problems.length} problems`}`);
    return reply(problems);
  } catch (error) { return fail(error); }
}
