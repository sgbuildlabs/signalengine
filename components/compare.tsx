import { DIMENSIONS, QUESTIONS } from '@/lib/catalog/missions';
import { BAND_LABEL } from '@/lib/readout/copy';
import type { DimensionId, RunRecord } from '@/lib/types/contracts';
import { DimensionBar, Hoist } from './readout';
import { Track } from './track';

export function Compare({ a, b, onOpen }: { a: RunRecord; b: RunRecord; onOpen(r: RunRecord): void }) {
  const sameTarget = a.mission.target.toLowerCase() === b.mission.target.toLowerCase();
  const name = (r: RunRecord) => (sameTarget ? QUESTIONS[r.mission.business_question].hint : r.mission.target);
  const ids = (Object.keys(DIMENSIONS) as DimensionId[]).filter((id) => [a, b].some((r) => r.readout.dimensions.some((d) => d.id === id)));
  const gap = a.model.output.score - b.model.output.score;
  const [ahead, behind] = gap >= 0 ? [a, b] : [b, a];
  const summary = a.model.output.band === b.model.output.band
    ? `Both read as ${BAND_LABEL[a.model.output.band]}.`
    : `${name(ahead)} shows ${BAND_LABEL[ahead.model.output.band]}; ${name(behind)} shows ${BAND_LABEL[behind.model.output.band]}.`;
  return (
    <article className="readout compare">
      <header><h1>{name(a)} and {name(b)}, side by side</h1><p className="bottom-line">{summary}</p></header>
      <div className="pair">
        {[a, b].map((r) => (
          <section key={r.run_id}><h2>{name(r)}</h2>
            {r.evidence_mode === 'demo' && <p className="meta"><span className="tag">Sample data, not real evidence</span></p>}
            <Track output={r.model.output} /><p>{r.readout.bottom_line}</p><p className="hint">{r.readout.confidence_text}</p><Hoist record={r} />
            <button type="button" className="plain" onClick={() => onOpen(r)}>Open this readout</button></section>
        ))}
      </div>
      <section><h2>What is moving</h2>
        <div className="scroll"><table className="versus"><thead><tr><th>Area</th><th>{name(a)}</th><th>{name(b)}</th></tr></thead>
          <tbody>{ids.map((id) => <tr key={id}><th scope="row">{DIMENSIONS[id].label}</th>{[a, b].map((r) => {
            const d = r.readout.dimensions.find((x) => x.id === id);
            return <td key={r.run_id}>{d ? <><DimensionBar d={d} /><b className={d.tone}>{d.state}</b></> : 'Not looked at'}</td>;
          })}</tr>)}</tbody></table></div>
      </section>
    </article>
  );
}
