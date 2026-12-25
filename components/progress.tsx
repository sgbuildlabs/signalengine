import { expectedSources, GROUP_LABELS, SOURCE_IDS, SOURCES } from '@/lib/catalog/sources';
import type { Mission, RunEvent, RunRecord } from '@/lib/types/contracts';
import { Flag } from './flag';

type Lane = { state: 'waiting' | 'working' | 'reported' | 'missing'; note: string };

export function Progress({ mission, events, compareWith, onCancel }: { mission: Mission; events: RunEvent[]; compareWith: RunRecord | null; onCancel(): void }) {
  const relevant = new Set(expectedSources(mission.target_type));
  const lanes = SOURCE_IDS.map((id) => {
    let lane: Lane = { state: 'waiting', note: 'Waiting' };
    for (const e of events) {
      if (e.agent !== id) continue;
      const p = e.partial_result as { state?: string; status?: string; records?: number } | undefined;
      if (p?.state !== 'finished') lane = { state: 'working', note: SOURCES[id].activity };
      else if (e.kind === 'agent_error') lane = { state: 'missing', note: e.detail };
      else lane = { state: 'reported', note: p.status === 'partial' ? 'Reported in part' : 'Reported' };
    }
    return { id, ...lane };
  }).filter((l) => relevant.has(l.id) || (SOURCES[l.id].optional && l.state === 'reported'));
  const steps = events.filter((e) => e.kind === 'model_update' || e.kind === 'narration');
  const reported = lanes.filter((l) => l.state === 'reported').length;
  const missing = lanes.filter((l) => l.state === 'missing').length;
  const progress = events.at(-1)?.progress ?? 0;
  const latest = steps.at(-1)?.detail ?? events.filter((e) => e.kind === 'milestone').at(-1)?.detail ?? 'Getting ready';

  return (
    <section className="progress" aria-labelledby="progress-title">
      <h1 id="progress-title">Gathering signals on {mission.target}</h1>
      <p className="lede" role="status">{reported + missing < lanes.length ? `${reported} of ${lanes.length} sources in.` : latest}{compareWith ? ` Then we compare it with ${compareWith.mission.target}.` : ''}</p>
      <div className="meter" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><span style={{ transform: `scaleX(${progress})` }} /></div>
      <ul className="lanes">
        {lanes.map((l) => (
          <li key={l.id} className={l.state}>
            <span className="hoist"><Flag group={SOURCES[l.id].group} size={54} missing={l.state === 'missing'} /></span>
            <strong>{GROUP_LABELS[SOURCES[l.id].group]}</strong>
            <span>{l.note}</span>
          </li>
        ))}
      </ul>
      {missing > 0 && <p className="hint">A missing source does not stop the run. It lowers confidence, and the readout says so.</p>}
      {steps.length > 0 && <ol className="steps">{steps.map((e) => <li key={e.seq}>{e.detail}</li>)}</ol>}
      <button type="button" className="plain" onClick={onCancel}>Stop</button>
    </section>
  );
}
