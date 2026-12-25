import type { EvidenceMode } from '@/lib/types/contracts';

/** What the server tells the page about how this deployment is set up. No secrets. */
export interface AppConfig {
  storage: 'supabase' | 'browser';
  needsSignIn: boolean;
  defaultEvidence: EvidenceMode;
}
