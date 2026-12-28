import { useEffect, useState } from 'react';
import { expectedSources, SOURCE_IDS, SOURCES } from '@/lib/catalog/sources';
import type { Mission, RunEvent } from '@/lib/types/contracts';

type Finished = { state?: string; status?: string; found?: string[] };
/** What these say is about the economy, an industry or page views, never about the name that was typed. */
const BACKGROUND = ['FRED', 'SECTOR', 'WIKIMEDIA', 'HACKERNEWS', 'GITHUB', 'PEERS'];
/** How long a web study takes most of the time. */
const STUDY_SECONDS = 50;

export function Loading({ mission, events, compareName, studying, ready, onShow, onCancel }: {
  mission: Mission; events: RunEvent[]; compareName: string | null; /** The web study is under way. */ studying: boolean; /** The records are in and could be shown without it. */ ready: boolean; onShow(): void; onCancel(): void;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!studying) return;
    const started = Date.now();
    const t = setInterval(() => setSeconds((Date.now() - started) / 1000), 1000);
    return () => clearInterval(t);
  }, [studying]);
  const relevant = new Set(expectedSources(mission.target_type));
  const done = new Map(events.flatMap((e) => {
    const p = e.partial_result as Finished | undefined;
    return e.agent && p?.state === 'finished' ? [[e.agent, p] as const] : [];
  }));
  const listed = SOURCE_IDS.filter((id) => (relevant.has(id) || SOURCES[id].optional) && done.get(id)?.status !== 'skipped' && id !== 'REDDIT');
  const finished = listed.filter((id) => done.has(id));
  const found = finished.filter((id) => !BACKGROUND.includes(id)).flatMap((id) => done.get(id)!.found ?? []).slice(0, 4);
  const records = ready ? 1 : finished.length / listed.length;
  // The study reports nothing until it is done, so the bar slows down and never claims to have arrived.
  const share = studying ? records * 0.4 + 0.6 * (1 - Math.exp(-2 * seconds / STUDY_SECONDS)) : records;
  return (
    <section className="loading" aria-labelledby="loading-title">
      <h1 id="loading-title">Reading up on {mission.target}</h1>
      <div className="prog" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}><span style={{ transform: `scaleX(${Math.max(0.03, share)})` }} /></div>
      <p className="note" role="status">{ready ? 'Public records checked.' : `${finished.length} of ${listed.length} public records checked.`}{studying && ' Now reading the web, which takes about a minute.'}{compareName && ` Then we put it next to ${compareName}.`}</p>
      <ul className="found" aria-label="Found so far">
        {found.map((t) => <li key={t}>{t}</li>)}
        {Array.from({ length: Math.max(0, 3 - found.length) }, (_, i) => <li key={i} className="sk" aria-hidden="true"><i /><i /></li>)}
      </ul>
      <div className="acts">
        {ready && <button type="button" className="sec" onClick={onShow}>Show the records now</button>}
        <button type="button" className="sec" onClick={onCancel}>Stop</button>
      </div>
    </section>
  );
}
