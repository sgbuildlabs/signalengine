import type { SensitivityItem, Signal } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { Z_LIMIT } from './l1-normalize';
import { l3CrossSignal } from './l3-cross-signal';
import { applyCrossSignal, contributionOf, scoreBand } from './l5-composite';
import { byKey, sum } from './util';

const STEP = 0.05;

/** Re-scores the run with one signal moved and everything else, weights included, unchanged. */
export function sensitivity(signals: Signal[], score: number, scale: number): SensitivityItem[] {
  const band = scoreBand(score);
  return signals
    .map((target, i): SensitivityItem => {
      const scoreAt = (z: number) => {
        const moved = signals.map((s, j) => (i === j
          ? { ...s, z_score: z, contribution: contributionOf(s.signal_type, z, s.final_weight ?? 0, scale) } : s));
        return applyCrossSignal(sum(moved.map((s) => s.contribution ?? 0)), l3CrossSignal(moved).total).score;
      };
      const flips = (z: number) => scoreBand(scoreAt(z)) !== band;
      const z0 = target.z_score ?? 0;
      // Cross-signal pairs make the score jump, so walk outwards for the nearest flip, then refine it.
      const search = (dir: 1 | -1): number | null => {
        const edge = dir * Z_LIMIT;
        for (let n = 1, same = z0; same !== edge; n++) {
          const z = dir * Math.min(dir * (z0 + dir * n * STEP), Z_LIMIT);
          if (flips(z)) {
            let flipped = z;
            for (let k = 0; k < 30; k++) {
              const mid = (same + flipped) / 2;
              if (flips(mid)) flipped = mid; else same = mid;
            }
            return flipped;
          }
          same = z;
        }
        return null;
      };
      const found = [search(1), search(-1)].filter((z) => z !== null).sort((a, b) => Math.abs(a - z0) - Math.abs(b - z0));
      const score_without = scoreAt(0);
      return {
        source: target.source, signal_type: target.signal_type, score_without,
        changes_band: scoreBand(score_without) !== band, flip_z: found[0] ?? null,
      };
    })
    .sort((a, b) => Math.abs(score - b.score_without) - Math.abs(score - a.score_without) || byKey(signalKey(a), signalKey(b)));
}
