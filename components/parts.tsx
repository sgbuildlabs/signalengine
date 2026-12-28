import { type Tone, TONE_LABEL, TOPIC_TONE_LABEL } from '@/lib/readout/brief-copy';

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

