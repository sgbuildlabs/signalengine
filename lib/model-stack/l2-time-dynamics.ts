import type { Signal } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { DAY_MS, DEFAULT_ALPHA, fmt } from './util';

export function l2TimeDynamics(
  signals: Signal[],
  priorEwmaByKey: Record<string, number>,
  nowIso: string,
  halfLifeDaysBySource: Record<string, number>,
  alphaBySignalType: Record<string, number>,
): Signal[] {
  const now = Date.parse(nowIso);
  return signals.map((s) => {
    const alpha = alphaBySignalType[s.signal_type] ?? DEFAULT_ALPHA;
    const prev = priorEwmaByKey[signalKey(s)] ?? null;
    const ewma = prev === null ? s.raw_value : alpha * s.raw_value + (1 - alpha) * prev;
    // Relative change is undefined from zero.
    const momentum = prev === null || prev === 0 ? 0 : (ewma - prev) / Math.abs(prev);
    const ageDays = Math.max(0, (now - Date.parse(s.timestamp)) / DAY_MS);
    const decay = Math.exp((-Math.LN2 * ageDays) / halfLifeDaysBySource[s.source]);
    return {
      ...s, ewma, momentum, decay_weight: decay,
      trace: [...s.trace,
        `Time dynamics: ewma_prev=${prev === null ? 'none' : fmt(prev)}; ewma=${fmt(ewma)}; momentum=${fmt(momentum * 100)}%; decay=${fmt(decay)}.`],
    };
  });
}
