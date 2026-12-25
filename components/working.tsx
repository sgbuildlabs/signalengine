import { useMemo, useState } from 'react';
import { SIGNALS, wordingOf } from '@/lib/catalog/signals';
import { SOURCES } from '@/lib/catalog/sources';
import { backtest } from '@/lib/model-stack';
import { formatValue } from '@/lib/readout/build';
import type { RunRecord, SourceId } from '@/lib/types/contracts';

const n = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? 'n/a' : v.toFixed(d));
const pct = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`);

/** The technical drawer: every number behind the readout, and how it was reached. */
export function Working({ record }: { record: RunRecord }) {
  const [open, setOpen] = useState(false);
  const { output, signals, beliefs, trace, weights } = record.model;
  const track = useMemo(() => (open ? backtest(record.series) : null), [open, record.series]);
  const posterior = new Map(beliefs.map((b) => [b.signal_type, b]));
  return (
    <details className="machinery" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Show the working</summary>
      {open && track && (
        <div>
          <dl className="figures">
            <div><dt>Score</dt><dd>{n(output.score, 1)}</dd></div>
            <div><dt>Range</dt><dd>{n(output.score_range_low, 0)} to {n(output.score_range_high, 0)}</dd></div>
            <div><dt>Confidence</dt><dd>{pct(output.confidence)}</dd></div>
            <div><dt>Missing-data penalty</dt><dd>{n(output.explanation.missing_data_penalty)}</dd></div>
            <div><dt>Concentration penalty</dt><dd>{n(output.explanation.concentration_penalty)}</dd></div>
          </dl>
          <h3>Signals</h3>
          <div className="scroll" tabIndex={0} role="region" aria-label="Signals table"><table>
            <thead><tr><th>Signal</th><th>Observed</th><th>Distance from usual</th><th>Weight</th><th>Points</th><th>Belief before, after</th></tr></thead>
            <tbody>{signals.map((s) => {
              const b = posterior.get(s.signal_type);
              return <tr key={s.signal_type}><td>{wordingOf(s.signal_type, record.mission.target_type).label}<small>{SOURCES[s.source as SourceId].provider}</small></td><td>{formatValue(s.raw_value, s.unit)}</td><td>{n(s.z_score)}</td><td>{n(s.final_weight, 3)}</td><td>{n(s.contribution)}</td><td>{b ? `${n(b.prior_mean)}, ${n(b.posterior_mean)}${b.updated ? '' : ' (no new evidence)'}` : 'n/a'}</td></tr>;
            })}</tbody>
          </table></div>
          <h3>Track record on this evidence</h3>
          <p>{track.samples === 0 ? 'Not enough history to test yet.'
            : `Replaying history without peeking ahead, the direction was right ${pct(track.directional_accuracy)} of the time over ${track.samples} checks.${track.baseline_accuracy === null ? '' : ` Simply expecting a return to normal would have been right ${pct(track.baseline_accuracy)}.`}${track.mean_abs_error === null || track.naive_mean_abs_error === null ? '' : track.mean_abs_error < track.naive_mean_abs_error ? ` The typical miss was ${n(track.mean_abs_error)} against ${n(track.naive_mean_abs_error)} if you assume nothing changes, measured in distance from usual.` : ' The size of the typical miss was no better than assuming nothing changes.'}`}</p>
          <h3>Source weights</h3>
          <p>Weights move slowly, and only once enough forecasts have been checked.</p>
          <div className="scroll" tabIndex={0} role="region" aria-label="Source weights table"><table>
            <thead><tr><th>Source</th><th>Starting weight</th><th>Weight now</th><th>Forecasts checked</th><th>Right direction</th></tr></thead>
            <tbody>{Object.entries(weights).map(([id, w]) => <tr key={id}><td>{SOURCES[id as SourceId]?.label ?? id}</td><td>{n(w.default_weight)}</td><td>{n(w.effective_weight)}</td><td>{w.sample_n}</td><td>{pct(w.hit_rate)}</td></tr>)}</tbody>
          </table></div>
          <h3>Step by step</h3>
          <div className="trace">{signals.map((s) => <details key={s.signal_type}><summary>{wordingOf(s.signal_type, record.mission.target_type).label}</summary><ol>{s.trace.map((t, i) => <li key={i}>{t}</li>)}</ol></details>)}
            <details open><summary>Overall</summary><ol>{trace.map((t, i) => <li key={i}>{t}</li>)}</ol></details></div>
          <p className="hint">Run {record.run_id}. Every number here comes from fixed formulas, never from a language model.</p>
        </div>
      )}
    </details>
  );
}
