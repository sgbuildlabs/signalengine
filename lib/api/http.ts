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
/** Requiring JSON also makes browsers ask before another site can post here. */
export async function readJson(req: Request): Promise<unknown> {
  const type = req.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'That request was not valid.');
  const tooLarge = () => new HttpError(413, 'That request was too large.');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw tooLarge();
  let text = '';
  if (req.body) {
    const reader = req.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) {
        void reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  }
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'That request was not valid.'); }
}

const positiveInt = (name: string): number | null => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : null;
};
export const runsPerMinute = () => positiveInt('RUNS_PER_MINUTE') ?? 20;

/** The caller's address, only from a header the platform or a known proxy controls. Anyone can send X-Forwarded-For. */
function addressOf(req: Request): string | null {
  if (process.env.VERCEL) return req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || null;
  const hops = positiveInt('TRUSTED_PROXY_HOPS');
  return (hops && req.headers.get('x-forwarded-for')?.split(',').at(-hops)?.trim()) || null;
}

const MAX_TRACKED = 5000;
/** Callers we cannot tell apart share one allowance, so it is larger than one visitor's. */
const SHARED_ALLOWANCE = 6;
const hits = new Map<string, number[]>();
/** Best-effort, per server instance. Keeps one visitor from draining public source quotas or LLM budget. */
export function throttle(req: Request, bucket: string, max: number, userId?: string): void {
  const who = userId ?? addressOf(req);
  const key = `${bucket}:${who ?? 'shared'}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= (who ? max : max * SHARED_ALLOWANCE)) throw new HttpError(429, 'That was a lot of requests. Wait a minute and try again.');
  recent.push(now);
  // Re-inserting keeps the map in order of last use, so the first entry is the one to drop.
  hits.delete(key);
  hits.set(key, recent);
  if (hits.size > MAX_TRACKED) hits.delete(hits.keys().next().value!);
}
