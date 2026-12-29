import { buildBrief } from '@/lib/readout/brief';
import { shorten } from '@/lib/agents/filing-text';
import { money, signed } from '@/lib/readout/words';
import type { RunRecord } from '@/lib/types/contracts';
import { CheckNote, usePageCheck } from './page-check';
import { shortDate, Source, Tag } from './parts';

function SideCheck({ record, person }: { record: RunRecord; person: boolean }) {
  return <CheckNote check={usePageCheck(record, person)} />;
}

export function Compare({ a, b, onOpen }: { a: RunRecord; b: RunRecord; onOpen(r: RunRecord): void }) {
  const sides = [a, b].map((record) => ({ record, brief: buildBrief(record) }));
  const facts = sides.map(({ brief }) => [...brief.changes, ...brief.more]);
  /** Only what both have, in the same measure. */
  const shared = [
    { label: 'Revenue on a year earlier', values: facts.map((f) => { const s = f.find((x) => x.id === 'sales'); return s?.change === undefined ? null : `${signed(s.change)}, ${s.when}`; }) },
    { label: 'Kept as operating profit', values: facts.map((f) => { const m = f.find((x) => x.id === 'profit')?.margins; return m ? `${m[0].toFixed(1)}% of revenue, ${m[1].toFixed(1)}% a year earlier` : null; }) },
    { label: 'US government grants', values: facts.map((f) => { const g = f.find((x) => x.kind === 'grants'); return g?.amount ? money(g.amount) : null; }) },
  ].filter((row) => row.values.every((v) => v !== null));
  return (
    <article className="compare">
      {[a, b].some((r) => r.evidence_mode === 'demo') && <p className="example">Sample figures, not real evidence.</p>}
      <h1>{sides[0].brief.name} next to {sides[1].brief.name}</h1>
      {shared.length > 0 && <table className="shared">
        <thead><tr><td />{sides.map((x) => <th key={x.record.run_id} scope="col">{x.brief.name}</th>)}</tr></thead>
        <tbody>{shared.map((row) => <tr key={row.label}><th scope="row">{row.label}</th>{row.values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
      </table>}
      <div className="cols">
        {sides.map(({ record, brief }) => (
          <section key={record.run_id} aria-label={brief.name}>
            <p className="meta"><strong>{brief.name}</strong><time dateTime={record.created_at}>{shortDate(record.created_at)}</time></p>
            <SideCheck record={record} person={brief.person} />
            <h2>{brief.headline}</h2>
            {brief.tiles.length > 0 && <dl className="where">{brief.tiles.map((t) => <div key={t.id}><dt>{t.label}</dt><dd><b>{t.value}</b>{t.before && `, ${t.before}`}</dd></div>)}</dl>}
            <ul className="lines">{brief.changes.map((f) => <li key={f.id}><Tag tone={f.tone} topic={brief.topic} label={f.tag} /><p><strong>{f.title}.</strong> {f.detail ?? (f.quote ? `“${shorten(f.quote, 220)}”` : f.soWhat ?? '')}</p><Source label={f.source} url={f.url} date={f.published} /></li>)}</ul>
            <button type="button" className="sec no-print" onClick={() => onOpen(record)}>Open the {brief.name} brief</button>
          </section>
        ))}
      </div>
    </article>
  );
}
