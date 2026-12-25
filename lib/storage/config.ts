const read = (name: string) => process.env[name]?.trim() || null;

/** Server-side settings, read when used so tests and serverless cold starts see current values. */
export const supabaseUrl = () => read('SUPABASE_URL') ?? read('NEXT_PUBLIC_SUPABASE_URL');
export const supabaseServiceKey = () => read('SUPABASE_SERVICE_ROLE_KEY');
export const supabaseAnonKey = () => read('NEXT_PUBLIC_SUPABASE_ANON_KEY');

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl() && supabaseServiceKey());
}
