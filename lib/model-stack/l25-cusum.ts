import type { CusumState, Signal } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { fmt } from './util';

export interface CusumSums { sPos: number; sNeg: number }
export interface CusumParams { kSigma: number; hSigma: number }
export const CUSUM_PARAMS: CusumParams = { kSigma: 0.5, hSigma: 4 };

const step = (p: CusumSums, x: number, mu: number, k: number): CusumSums => ({
  sPos: Math.max(0, p.sPos + (x - mu) - k),
  sNeg: Math.max(0, p.sNeg - (x - mu) - k),
});

/** State after trailing history, i.e. before the current observation. */
export const foldCusum = (values: number[], mu: number, sigma: number, params: CusumParams): CusumSums =>
  values.reduce<CusumSums>((acc, x) => step(acc, x, mu, params.kSigma * sigma), { sPos: 0, sNeg: 0 });

export function l25Cusum(
  signals: Signal[],
  cusumStateByKey: Record<string, CusumSums>,
  histMeanStdByKey: Record<string, { mu: number; sigma: number }>,
  params: CusumParams = CUSUM_PARAMS,
): Signal[] {
  return signals.map((s) => {
    const key = signalKey(s);
    const hist = histMeanStdByKey[key];
    const add = (cusum_state: CusumState, line: string): Signal => ({ ...s, cusum_state, trace: [...s.trace, line] });
    if (!hist || hist.sigma === 0) return add('none', `Change-point: x=${fmt(s.raw_value)}; state=none (not enough variation in history).`);

    const k = params.kSigma * hist.sigma;
    const h = params.hSigma * hist.sigma;
    const { sPos, sNeg } = step(cusumStateByKey[key] ?? { sPos: 0, sNeg: 0 }, s.raw_value, hist.mu, k);
    const top = Math.max(sPos, sNeg);
    const state: CusumState = top > h ? 'confirmed_shift' : top > 0.7 * h ? 'early_change' : 'none';
    return add(state, `Change-point: x=${fmt(s.raw_value)}; mu=${fmt(hist.mu)}; k=${fmt(k)}; h=${fmt(h)}; s_pos=${fmt(sPos)}; s_neg=${fmt(sNeg)}; state=${state}.`);
  });
}
