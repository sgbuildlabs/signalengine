import { type Tone, TONE_LABEL, TOPIC_TONE_LABEL } from '@/lib/readout/brief-copy';
import type { Tile } from '@/lib/readout/brief';

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Always a sign, a word and a colour, so none of them has to carry the meaning alone. */
export function Tag({ tone, topic = false, label }: { tone: Tone; topic?: boolean; label?: string }) {
  return (
    <span className={`tag ${tone}`}>
      <svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r={tone === 'ask' ? 5.5 : 7} />{tone !== 'ask' && <path d={tone === 'good' ? 'M7 3.800v6.400M3.800 7h6.400' : 'M3.800 7h6.400'} />}</svg>
      {label ?? (topic ? TOPIC_TONE_LABEL : TONE_LABEL)[tone]}
    </span>
  );
}

/** A link to where a fact came from. Sample facts have none. */
export function Source({ label, url, date }: { label: string; url: string; date?: string | null }) {
  const text = `${label}${date ? `, ${shortDate(date)}` : ''}`;
  return /^https?:\/\//.test(url)
    ? <a className="src" href={url} target="_blank" rel="noopener noreferrer">{text}<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 8 8 2M3.500 2H8v4.500" /></svg><span className="sr"> (opens in a new tab)</span></a>
    : <span className="src">{text}</span>;
}

const W = 240;
const H = 52;
/** The last few readings as bars from zero; the newest one carries the colour. The caption comes first, because the bars are not the big number above. */
export function Trend({ trend, tone }: { trend: NonNullable<Tile['trend']>; tone: Tone }) {
  const values = trend.points.map((p) => p.value);
  const top = Math.max(0, ...values);
  const bottom = Math.min(0, ...values);
  const y = (v: number) => ((top - v) / (top - bottom || 1)) * (H - 4) + 2;
  const step = W / values.length;
  const say = (v: number) => `${v.toFixed(1)}${trend.unit}`;
  return (
    <figure className="trend">
      <figcaption>{trend.label}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${trend.label}: ${values.map(say).join(', ')}`}>
        {values.map((v, i) => (
          <rect key={trend.points[i].ts} className={i === values.length - 1 ? tone : ''} x={i * step + 2} width={step - 4} y={Math.min(y(v), y(0))} height={Math.max(2, Math.abs(y(v) - y(0)))} rx="1.500">
            <title>{`${shortDate(trend.points[i].ts)}: ${say(v)}`}</title>
          </rect>
        ))}
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} />
      </svg>
    </figure>
  );
}
