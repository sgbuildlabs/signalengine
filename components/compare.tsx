import { DIMENSIONS, HORIZONS, QUESTIONS, TARGET_TYPES } from '@/lib/catalog/missions';
import type { DimensionId, RunRecord } from '@/lib/types/contracts';
import { hasEvidence } from '@/lib/types/keys';
import { DimensionBar, Hoist } from './readout';
import { Track } from './track';
import { stance } from './welcome';

export function Compare({ a, b, onOpen }: { a: RunRecord; b: RunRecord; onOpen(r: RunRecord): void }) {
  const sameTarget = a.mission.target.toLowerCase() === b.mission.target.toLowerCase();
  const sameQuestion = a.mission.business_question === b.mission.business_question;
  // Name each side by whatever differs.
  const name = (r: RunRecord) => (!sameTarget ? r.mission.target : !sameQuestion ? QUESTIONS[r.mission.business_question].hint : HORIZONS[r.mission.horizon_days].label);
  const title = sameTarget ? `${a.mission.target}: ${name(a).toLowerCase()} and ${name(b).toLowerCase()}, side by side` : `${name(a)} and ${name(b)}, side by side`;
  const ids = (Object.keys(DIMENSIONS) as DimensionId[]).filter((id) => [a, b].some((r) => r.readout.dimensions.some((d) => d.id === id)));
  const [ahead, behind] = a.model.output.score >= b.model.output.score ? [a, b] : [b, a];
  const summary = stance(a) === stance(b) ? `Both read as ${stance(a)}.`
    : hasEvidence(a.model.output) && hasEvidence(b.model.output) ? `${name(ahead)} shows ${stance(ahead)}; ${name(behind)} shows ${stance(behind)}.`
      : `${name(a)}: ${stance(a)}. ${name(b)}: ${stance(b)}.`;
  return (
    <article className="readout compare">
      <header>
        <h1>{title}</h1><p className="bottom-line">{summary}</p>
        <button type="button" className="plain no-print" onClick={() => print()}>Print or save as PDF</button>
      </header>
      <div className="pair">
        {[a, b].map((r) => (
          <section key={r.run_id}><h2>{name(r)}</h2>
            <p className="meta">{!sameTarget && TARGET_TYPES[r.mission.target_type].label}{r.evidence_mode === 'demo' && <span className="tag">Sample data, not real evidence</span>}</p>
            <Track output={r.model.output} compact rival={r.mission.target_type === 'competitor'} /><p>{r.readout.bottom_line}</p><p className="hint">{r.readout.confidence_text}</p><Hoist record={r} />
            <button type="button" className="plain no-print" onClick={() => onOpen(r)}>Open {sameTarget ? `the ${name(r).toLowerCase()} readout` : name(r)}</button></section>
        ))}
      </div>
      <section><h2>What is moving</h2>
        <div className="scroll" tabIndex={0} role="region" aria-label="Side-by-side table"><table className="versus"><thead><tr><th>Area</th><th>{name(a)}</th><th>{name(b)}</th></tr></thead>
          <tbody>{ids.map((id) => <tr key={id}><th scope="row">{DIMENSIONS[id].label}</th>{[a, b].map((r) => {
            const d = r.readout.dimensions.find((x) => x.id === id);
            return <td key={r.run_id}>{d ? <><DimensionBar d={d} /><b className={d.tone}>{d.state}</b></> : 'Not looked at'}</td>;
          })}</tr>)}</tbody></table></div>
      </section>
    </article>
  );
}
