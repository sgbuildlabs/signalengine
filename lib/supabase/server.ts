import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabaseAnonKey, supabaseServiceKey, supabaseUrl } from '@/lib/storage/config';

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

/** Bypasses RLS. Server only; callers scope every query to a verified user. */
export function getSupabaseServiceClient(): SupabaseClient {
  const url = supabaseUrl();
  const key = supabaseServiceKey();
  if (!url || !key) throw new Error('Supabase is not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url, key, { auth });
}

/** The signed-in user, checked with Supabase Auth. The seed user exists only for local work without sign-in, on explicit opt-in. */
export async function getUserFromRequest(req: Request): Promise<{ id: string } | null> {
  const url = supabaseUrl();
  const anonKey = supabaseAnonKey();
  if (!url || !anonKey) {
    const seed = process.env.SEED_USER_ID?.trim();
    return process.env.ALLOW_SEED_USER === 'true' && seed ? { id: seed } : null;
  }
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return null;
  const { data, error } = await createClient(url, anonKey, { auth }).auth.getUser(token);
  return error || !data.user ? null : { id: data.user.id };
}
