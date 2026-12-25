import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/** null when public keys are not configured: the app then keeps runs in this browser. */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  // Written out in full because Next.js inlines these names at build time.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return (client ??= createClient(url, key));
}
