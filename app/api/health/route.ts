import { NextResponse } from 'next/server';
import { getLlmClient } from '@/lib/llm';
import { isSupabaseConfigured } from '@/lib/storage/config';

export const dynamic = 'force-dynamic';
export function GET() {
  return NextResponse.json({ ok: true, storage: isSupabaseConfigured() ? 'supabase' : 'browser', llm: getLlmClient('orchestrator') ? 'configured' : 'templates' });
}
