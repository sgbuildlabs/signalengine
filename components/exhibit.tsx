import type { Bar, Exhibit } from '@/lib/readout/exhibit';
import { Source } from './parts';

/** Bars from zero, each with its figure in ink next to it. The same figures stand below as a table, so nothing hangs on colour or on hovering. */
export function ExhibitChart({ x }: { x: Exhibit }) {
  const values = x.bars.map((b) => b.value);
  const top = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const span = top - low || 1;
  return (
    <figure className="exhibit" aria-labelledby="exhibit">
      <figcaption><h2 id="exhibit">{x.title}</h2><p className="note">{x.note}</p></figcaption>
      <div role="img" aria-label={x.bars.map((b) => b.full).join('. ')}>
        {x.form === 'rows' ? <Rows bars={x.bars} low={low} span={span} /> : <Quarters bars={x.bars} top={top} low={low} span={span} />}
      </div>
      <Source label={x.source.label} url={x.source.url} date={x.source.date} />
      <details><summary>See the figures</summary>
        <table><thead><tr>{x.table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{x.table.rows.map(([name, ...cells]) => <tr key={name}><th scope="row">{name}</th>{cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody></table>
      </details>
    </figure>
  );
}

function Rows({ bars, low, span }: { bars: Bar[]; low: number; span: number }) {
  const zero = (-low / span) * 100;
  return <div className="rows">{bars.map((b) => {
    const width = (Math.abs(b.value) / span) * 100;
    return <div key={b.label} className="row" title={b.full}><span className="who">{b.label}</span><span className="plot"><i className={b.tone} style={{ left: `${b.value < 0 ? zero - width : zero}%`, width: `${width}%` }} /><u style={{ left: `${zero}%` }} /></span><b>{b.text}</b></div>;
  })}</div>;
}

function Quarters({ bars, top, low, span }: { bars: Bar[]; top: number; low: number; span: number }) {
  return <div className="quarters" style={{ gridTemplateColumns: `repeat(${bars.length}, 1fr)` }}>{bars.map((b) => {
    const height = (Math.abs(b.value) / span) * 100;
    const from = (top / span) * 100;
    return <div key={b.label} title={b.full}>
      <span className={low < 0 ? 'plot below' : 'plot'}><u style={{ top: `${from}%` }} /><i className={b.tone} style={{ top: `${b.value < 0 ? from : from - height}%`, height: `${height}%` }} />
        {b.text && <b className={b.value < 0 ? 'under' : undefined} style={b.value < 0 ? { top: `${from + height}%` } : { bottom: `${100 - from + height}%` }}>{b.text}</b>}</span>
      <span className="when">{b.label}</span></div>;
  })}</div>;
}
