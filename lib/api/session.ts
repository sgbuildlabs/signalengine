import { createSupabaseStore } from '@/lib/storage/supabase-store';
import { isSupabaseConfigured } from '@/lib/storage/config';
import type { RunStore } from '@/lib/storage/run-store';
import { getSupabaseServiceClient, getUserFromRequest } from '@/lib/supabase/server';
import { HttpError } from './http';

export async function requireStore(req: Request): Promise<{ userId: string; store: RunStore }> {
  if (!isSupabaseConfigured()) throw new HttpError(404, 'Runs are kept in this browser, not on the server.');
  const user = await getUserFromRequest(req);
  if (!user) throw new HttpError(401, 'Please sign in to continue.');
  return { userId: user.id, store: createSupabaseStore(getSupabaseServiceClient()) };
}
