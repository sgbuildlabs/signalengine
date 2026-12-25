import { NextResponse } from 'next/server';
import { z } from 'zod';
import { fail, HttpError, readJson, throttle } from '@/lib/api/http';
import { ROLES } from '@/lib/catalog/missions';
import { getLlmClient } from '@/lib/llm';
import { parseIntent } from '@/lib/llm/intent';
import { isSupabaseConfigured } from '@/lib/storage/config';
import { getUserFromRequest } from '@/lib/supabase/server';
import type { Role } from '@/lib/types/contracts';

const body = z.object({ text: z.string().trim().min(2, 'Say a little more about what you are preparing for.').max(600), role: z.enum(Object.keys(ROLES) as [Role, ...Role[]]) });

export async function POST(req: Request) {
  try {
    const user = isSupabaseConfigured() ? await getUserFromRequest(req) : undefined;
    if (user === null) throw new HttpError(401, 'Please sign in to continue.');
    throttle(req, 'intent', 30, user?.id);
    const { text, role } = body.parse(await readJson(req));
    return NextResponse.json({ ok: true, ...(await parseIntent(text, role, getLlmClient('agent'))) });
  } catch (error) { return fail(error); }
}
