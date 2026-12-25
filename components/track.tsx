import { BAND_LABEL } from '@/lib/readout/copy';
import type { ModelOutput } from '@/lib/types/contracts';

/** Scores rarely pass 50 either way, so the scale spends its width where readings actually fall. */
const at = (score: number) => 50 + Math.max(-50, Math.min(50, score));

export function Track({ output, previous = null, compact = false }: { output: ModelOutput; previous?: number | null; compact?: boolean }) {
  const lo = at(output.score_range_low);
  const hi = at(output.score_range_high);
  return (
    <figure className={`track ${compact ? 'compact' : ''}`} role="img"
      aria-label={`Overall reading: ${BAND_LABEL[output.band]}.${previous === null ? '' : ' A faint marker shows the previous reading.'}`}>
      <div className="rail">
        <i className="range" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
        {previous !== null && <i className="was" style={{ left: `${at(previous)}%` }} />}
        <i className="now" style={{ left: `${at(output.score)}%` }} />
      </div>
      {!compact && <figcaption aria-hidden="true"><span>Pressure</span><span>Steady</span><span>Momentum</span></figcaption>}
    </figure>
  );
}
