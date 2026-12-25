import { SIGNALS } from '@/lib/catalog/signals';
import type { Signal } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { clamp } from './util';

export interface MissionProfile { mission_type: string; horizon_days: number }
export interface CrossSignalAdjustments {
  /** Score points per signal; each pair is split evenly between its two members. */
  bySignalId: Record<string, number>;
  /** Positive = sources corroborate each other, negative = they contradict. */
  total: number;
  agreementPairs: number;
  divergencePairs: number;
}

const AGREEMENT = 0.5;
const DIVERGENCE = -0.75;
const HIGH_Z = 1;
const LIMIT = 5;

/**
 * Compares every pair of signals from different sources after aligning them by polarity,
 * so "spreads up" and "tone down" count as agreeing. The mission does not change the rule yet.
 */
export function l3CrossSignal(signals: Signal[], _mission?: MissionProfile): CrossSignalAdjustments {
  const items = signals.map((s) => ({
    key: signalKey(s), source: s.source, z: (s.z_score ?? 0) * (SIGNALS[s.signal_type]?.polarity ?? 1),
  }));
  const bySignalId: Record<string, number> = Object.fromEntries(items.map((i) => [i.key, 0]));
  let agreementPairs = 0;
  let divergencePairs = 0;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.source === b.source || a.z === 0 || b.z === 0) continue;
      const agree = a.z > 0 === b.z > 0;
      if (!agree && Math.min(Math.abs(a.z), Math.abs(b.z)) < HIGH_Z) continue;
      if (agree) agreementPairs++; else divergencePairs++;
      const half = (agree ? AGREEMENT : DIVERGENCE) / 2;
      bySignalId[a.key] += half;
      bySignalId[b.key] += half;
    }
  }
  const raw = AGREEMENT * agreementPairs + DIVERGENCE * divergencePairs;
  const total = clamp(raw, -LIMIT, LIMIT);
  if (total !== raw) for (const k of Object.keys(bySignalId)) bySignalId[k] *= total / raw;
  return { bySignalId, total, agreementPairs, divergencePairs };
}
