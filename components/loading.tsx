import { expectedSources, SOURCE_IDS, SOURCES } from '@/lib/catalog/sources';
import type { Mission, RunEvent } from '@/lib/types/contracts';

type Finished = { state?: string; status?: string; found?: string[] };

export function Loading({ mission, events, compareName, onCancel }: { mission: Mission; events: RunEvent[]; compareName: string | null; onCancel(): void }) {
  const relevant = new Set(expectedSources(mission.target_type));
  const done = new Map(events.flatMap((e) => {
    const p = e.partial_result as Finished | undefined;
    return e.agent && p?.state === 'finished' ? [[e.agent, p] as const] : [];
  }));
  const listed = SOURCE_IDS.filter((id) => (relevant.has(id) || SOURCES[id].optional) && done.get(id)?.status !== 'skipped' && id !== 'REDDIT');
  const finished = listed.filter((id) => done.has(id));
  // The most useful sources come first, and what they found is worth reading while the rest arrive.
  const found = finished.filter((id) => !['FRED', 'WIKIMEDIA', 'HACKERNEWS', 'GITHUB'].includes(id)).flatMap((id) => done.get(id)!.found ?? []).slice(0, 4);
  return (
    <section className="loading" aria-labelledby="loading-title">
      <h1 id="loading-title">Reading up on {mission.target}</h1>
      <div className="prog" role="progressbar" aria-label="Sources checked" aria-valuemin={0} aria-valuemax={listed.length} aria-valuenow={finished.length}><span style={{ transform: `scaleX(${Math.max(0.03, finished.length / listed.length)})` }} /></div>
      <p className="note" role="status">{finished.length} of {listed.length} sources checked{compareName ? `. Then we put it next to ${compareName}` : ''}.</p>
      <ul className="found" aria-label="Found so far">
        {found.map((t) => <li key={t}>{t}</li>)}
        {Array.from({ length: Math.max(0, 3 - found.length) }, (_, i) => <li key={i} className="sk" aria-hidden="true"><i /><i /></li>)}
      </ul>
      <button type="button" className="sec" onClick={onCancel}>Stop</button>
    </section>
  );
}
