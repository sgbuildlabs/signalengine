import { Cockpit } from '@/components/cockpit';
import type { AppConfig } from '@/lib/client/config';
import { isSupabaseConfigured } from '@/lib/storage/config';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const saved = isSupabaseConfigured();
  const config: AppConfig = {
    storage: saved ? 'supabase' : 'browser',
    needsSignIn: saved && Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    defaultEvidence: process.env.DEFAULT_EVIDENCE === 'live' || (saved && process.env.DEFAULT_EVIDENCE !== 'demo') ? 'live' : 'demo',
  };
  return <Cockpit config={config} />;
}
