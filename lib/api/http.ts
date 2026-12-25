import { NextResponse } from 'next/server';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const fail = (error: unknown): NextResponse => {
  if (error instanceof HttpError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: error.issues[0]?.message ?? 'That request was not valid.' }, { status: 400 });
  console.error(error);
  return NextResponse.json({ ok: false, error: 'Something went wrong on our side. Please try again.' }, { status: 500 });
};

const MAX_BODY = 1_000_000;
export async function readJson(req: Request): Promise<unknown> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw new HttpError(413, 'That request was too large.');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'That request was too large.');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'That request was not valid.'); }
}

const hits = new Map<string, number[]>();
/** Best-effort, per server instance. Keeps one visitor from draining public source quotas or LLM budget. */
export function throttle(req: Request, bucket: string, max: number, windowMs = 60_000): void {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) throw new HttpError(429, 'That was a lot of requests. Wait a minute and try again.');
  recent.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(key, recent);
}
