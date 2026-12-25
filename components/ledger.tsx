import type { HypothesisStatus, RunRecord } from '@/lib/types/contracts';

const STATUS: Record<HypothesisStatus, string> = { new: 'New', strengthening: 'Getting stronger', weakening: 'Getting weaker', stable: 'Holding', invalidated: 'No longer holds' };
const level = (c: number) => (c >= 0.66 ? 'Well supported' : c >= 0.4 ? 'Partly supported' : 'Tentative');

export function Ledger({ record }: { record: RunRecord }) {
  const { hypotheses } = record.model;
  const changed = record.readout.what_changed;
  const first = !record.memory_before.prior_run;
  return (
    <section id="ledger" tabIndex={-1}>
      <h2>What we believe, and how it is changing</h2>
      {first ? <p className="hint">This is the first look, so there is nothing to compare with yet. Run it again before your next meeting to see what moved.</p>
        : <ul className="changes">{changed.map((c) => <li key={c}>{c}</li>)}</ul>}
      {hypotheses.length > 0 && (
        <ul className="ledger">
          {hypotheses.map((h) => (
            <li key={h.hypothesis_id} className={h.status}>
              <p><strong>{h.claim}</strong></p>
              <span className={`status ${h.status}`}>{STATUS[h.status]}</span>
              <div className="belief" role="img" aria-label={`${level(h.current_confidence)}${h.previous_confidence === null ? '' : h.current_confidence > h.previous_confidence ? ', up from last time' : h.current_confidence < h.previous_confidence ? ', down from last time' : ', same as last time'}`}>
                <span className="fill" style={{ width: `${h.current_confidence * 100}%` }} />
                {h.previous_confidence !== null && <i style={{ left: `${h.previous_confidence * 100}%` }} />}
              </div>
              <span className="hint">{level(h.current_confidence)}</span>
              {h.status !== 'invalidated' && h.invalidation_conditions.length > 0 && (
                <details><summary>What would prove this wrong</summary><ul>{h.invalidation_conditions.map((c) => <li key={c}>{c}</li>)}</ul></details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
