import { NextResponse } from 'next/server';
import { z } from 'zod';
import { fail, HttpError, readJson, throttle } from '@/lib/api/http';
import { defaultHttp } from '@/lib/agents';
import { isListedName } from '@/lib/agents/entity';
import { isCompany } from '@/lib/catalog/sources';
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
    const intent = await parseIntent(text, role, getLlmClient('agent'));
    const { target, target_type } = intent.mission;
    // The full name of a listed company needs no reading, whatever words or stops are in it.
    if (text !== target && text.length <= 60 && await isListedName(text, defaultHttp())) Object.assign(intent.mission, { target: text, target_type: 'client' });
    else if (target && !isCompany(target_type) && await isListedName(target, defaultHttp())) intent.mission.target_type = 'client';
    return NextResponse.json({ ok: true, ...intent });
  } catch (error) { return fail(error); }
}
