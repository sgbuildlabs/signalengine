import { SIGNALS } from '@/lib/catalog/signals';
import type { HistoryPoint } from '@/lib/types/contracts';

export const DAY_MS = 86_400_000;
/** Fewer trailing points than this cannot say what "usual" is. */
export const MIN_HISTORY = 4;
export const DEFAULT_ALPHA = 0.3;
/** The one threshold for "this dimension is moving", shared by the ledger and the readout. */
export const MOVING = 0.35;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Only used for traces: math always stays in full precision. */
export function fmt(n: number): string {
  if (!Number.isFinite(n)) return 'n/a';
  if (n !== 0 && Math.abs(n) < 0.001) return String(Number(n.toPrecision(4)));
  return String(Number(n.toFixed(4)) + 0);
}

export interface Stats { n: number; mu: number; sigma: number }
export function stats(values: number[]): Stats {
  const n = values.length;
  if (n === 0) return { n, mu: 0, sigma: 0 };
  const mu = sum(values) / n;
  if (n === 1) return { n, mu, sigma: 0 };
  const sigma = Math.sqrt(sum(values.map((v) => (v - mu) ** 2)) / (n - 1));
  // A constant series can show a rounding-error sigma, which would explode z.
  return { n, mu, sigma: sigma <= Math.abs(mu) * 1e-9 ? 0 : sigma };
}

/**
 * Stats a reading is judged against. For counts, "usual variation" is never taken to be less than one occurrence:
 * otherwise a single notice about a company that is rarely mentioned would look like a surge.
 */
export function baselineFor(signalType: string, values: number[]): Stats {
  const st = stats(values);
  return SIGNALS[signalType]?.count && st.sigma > 0 ? { ...st, sigma: Math.max(1, st.sigma) } : st;
}

/** Whether history can say how unusual `raw` is. A flat history can only confirm "unchanged". */
export const hasBaseline = (s: Stats, raw: number) =>
  s.n >= MIN_HISTORY && (s.sigma > 0 || Math.abs(raw - s.mu) <= Math.abs(s.mu) * 1e-9);

/** EWMA at the last and second-last value, seeded with the first value. */
export function foldEwma(values: number[], alpha: number): { ewma: number; previous: number } | null {
  if (values.length === 0) return null;
  let ewma = values[0];
  let previous = ewma;
  for (const v of values.slice(1)) {
    previous = ewma;
    ewma = alpha * v + (1 - alpha) * ewma;
  }
  return { ewma, previous };
}

/** Next value = smoothed level plus its latest step. Shared by live forecasts and the backtest. */
export function predictNext(values: number[], alpha: number): number | null {
  const f = foldEwma(values, alpha);
  return f && f.ewma + (f.ewma - f.previous);
}

/** Did the predicted direction happen? null when either side did not move, so there was no call to judge. */
export function directionHit(baseline: number, predicted: number, actual: number): boolean | null {
  const call = Math.sign(predicted - baseline);
  const move = Math.sign(actual - baseline);
  return call === 0 || move === 0 ? null : call === move;
}

export const cleanPoints = (points: HistoryPoint[]): HistoryPoint[] =>
  points
    .filter((p) => Number.isFinite(p.value) && Number.isFinite(Date.parse(p.ts)))
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));

/** Standard normal CDF (Abramowitz-Stegun 7.1.26, error < 2e-7). */
export function normalCdf(x: number): number {
  const a = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * a);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-a * a);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/**
 * Deterministic id in UUID shape, because the ledger tables use uuid keys.
 * Plain arithmetic (cyrb128) rather than node:crypto so it also runs in the browser.
 */
export function stableId(...parts: Array<string | number>): string {
  const s = JSON.stringify(parts);
  let a = 1779033703, b = 3144134277, c = 1013904242, d = 2773480762;
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i);
    a = b ^ Math.imul(a ^ k, 597399067);
    b = c ^ Math.imul(b ^ k, 2869860233);
    c = d ^ Math.imul(c ^ k, 951274213);
    d = a ^ Math.imul(d ^ k, 2716044179);
  }
  a = Math.imul(c ^ (a >>> 18), 597399067);
  b = Math.imul(d ^ (b >>> 22), 2869860233);
  c = Math.imul(a ^ (c >>> 17), 951274213);
  d = Math.imul(b ^ (d >>> 19), 2716044179);
  a ^= b ^ c ^ d; b ^= a; c ^= a; d ^= a;
  const h = [a, b, c, d].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`;
}
