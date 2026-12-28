import { buildBrief } from '@/lib/readout/brief';
import type { RunRecord } from '@/lib/types/contracts';
import { shortDate, Source, Tag } from './parts';

export function Compare({ a, b, onOpen }: { a: RunRecord; b: RunRecord; onOpen(r: RunRecord): void }) {
  const sides = [a, b].map((record) => ({ record, brief: buildBrief(record) }));
  return (
    <article className="compare">
      {[a, b].some((r) => r.evidence_mode === 'demo') && <p className="example">Sample figures, not real evidence.</p>}
      <h1>{sides[0].brief.name} next to {sides[1].brief.name}</h1>
      <div className="cols">
        {sides.map(({ record, brief }) => (
          <section key={record.run_id} aria-label={brief.name}>
            <p className="meta"><strong>{brief.name}</strong><time dateTime={record.created_at}>{shortDate(record.created_at)}</time></p>
            <h2>{brief.headline}</h2>
            {brief.tiles.length > 0 && <dl className="where">{brief.tiles.map((t) => <div key={t.id}><dt>{t.label}</dt><dd><b>{t.value}</b>{t.before && `, ${t.before}`}</dd></div>)}</dl>}
            <ul className="lines">{brief.changes.map((f) => <li key={f.id}><Tag tone={f.tone} topic={brief.topic} /><p><strong>{f.title}.</strong> {f.detail ?? f.soWhat ?? ''}</p><Source label={f.source} url={f.url} date={f.published} /></li>)}</ul>
            <button type="button" className="sec no-print" onClick={() => onOpen(record)}>Open the {brief.name} brief</button>
          </section>
        ))}
      </div>
    </article>
  );
}
