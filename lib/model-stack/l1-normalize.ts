import type { Signal } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { baselineFor, clamp, fmt, hasBaseline, MIN_HISTORY } from './util';

export const Z_LIMIT = 4;

export function l1Normalize(signals: Signal[], historyByKey: Record<string, number[]>): Signal[] {
  return signals.map((s) => {
    const st = baselineFor(s.signal_type, historyByKey[signalKey(s)] ?? []);
    const base = `Normalization: raw=${fmt(s.raw_value)}; mu=${fmt(st.mu)}; sigma=${fmt(st.sigma)}`;
    const add = (z_score: number, line: string): Signal => ({ ...s, z_score, trace: [...s.trace, line] });

    if (st.n < MIN_HISTORY) return add(0, `${base}; z=0 (only ${st.n} history points, ${MIN_HISTORY} needed).`);
    if (st.sigma === 0) {
      return add(0, `${base}; z=0 (${hasBaseline(st, s.raw_value)
        ? 'unchanged from a flat history' : 'history is flat, so the size of the move cannot be judged'}).`);
    }
    const z = (s.raw_value - st.mu) / st.sigma;
    const kept = clamp(z, -Z_LIMIT, Z_LIMIT);
    return add(kept, `${base}; z=${fmt(z)}${kept === z ? '' : ` winsorised to ${kept}`}.`);
  });
}
