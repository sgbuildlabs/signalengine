import { type MissionTemplate, QUESTIONS, TEMPLATES } from '@/lib/catalog/missions';
import { BAND_LABEL, bandDirection } from '@/lib/readout/copy';
import { SOURCE_IDS, SOURCES } from '@/lib/catalog/sources';
import type { EvidenceMode, RunRecord } from '@/lib/types/contracts';
import { hasEvidence } from '@/lib/types/keys';

import { Flag } from './flag';

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Runs that answer the same question about the same name, on the same kind of evidence. */
export const sameSubject = (a: RunRecord, b: RunRecord) =>
  a.mission.target.toLowerCase() === b.mission.target.toLowerCase() && a.mission.business_question === b.mission.business_question && a.evidence_mode === b.evidence_mode;
/** The stance in words, or an honest blank when the run had nothing to go on. */
export const stance = (r: RunRecord) => (hasEvidence(r.model.output) ? BAND_LABEL[r.model.output.band] : 'not enough evidence');
/** Colour follows what it means for the reader: a rival's momentum is not good news. */
export const stanceTone = (r: RunRecord) => {
  const dir = hasEvidence(r.model.output) ? bandDirection(r.model.output.band) : 'flat';
  return r.mission.target_type !== 'competitor' || dir === 'flat' ? dir : dir === 'up' ? 'down' : 'up';
};

export function Welcome({ recent, evidenceMode, savedOn, onTemplate, onOpen, onRemove, onClear }: {
  recent: RunRecord[]; evidenceMode: EvidenceMode; savedOn: string;
  onTemplate(t: MissionTemplate): void; onOpen(r: RunRecord): void; onRemove(r: RunRecord): void; onClear: (() => void) | null;
}) {
  // One line per subject: the latest run stands for its history.
  const latest = recent.filter((r, i) => recent.findIndex((x) => sameSubject(x, r)) === i).slice(0, 8);
  return (
    <div className="welcome">
      <h1>Know what is changing before you walk in</h1>
      <p className="lede">Name an account, a rival or a theme. You get a short brief: what moved, why it matters to your role, and what to ask next.</p>
      <ul className="sources" aria-label="Where the evidence comes from">
        {SOURCE_IDS.filter((id) => SOURCE_IDS.findIndex((other) => SOURCES[other].group === SOURCES[id].group) === SOURCE_IDS.indexOf(id)).map((id) => <li key={id}><Flag group={SOURCES[id].group} size={28} />{SOURCES[id].label}</li>)}
      </ul>
      {latest.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent" tabIndex={-1}>Your watchlist</h2>
          <ul className="recent">
            {latest.map((r) => (
              <li key={r.run_id}>
                <button type="button" onClick={() => onOpen(r)}>
                  <strong>{r.mission.target}</strong>
                  <span>{QUESTIONS[r.mission.business_question].hint}{r.evidence_mode === 'demo' ? ', sample' : ''}</span>
                  <span className={`stance ${stanceTone(r)}`}>{stance(r)}</span>
                  <time dateTime={r.created_at}>{shortDate(r.created_at)}</time>
                </button>
                <button type="button" className="quiet" aria-label={`Remove ${r.mission.target}`} onClick={() => onRemove(r)}>Remove</button>
              </li>
            ))}
          </ul>
          <p className="hint">Saved in {savedOn}. {onClear && <button type="button" className="quiet" onClick={() => { if (confirm('Clear every saved readout and what Signal Engine has learned in this browser?')) onClear(); }}>Clear all</button>}</p>
        </section>
      )}
      <section aria-labelledby="start">
        <h2 id="start">{evidenceMode === 'demo' ? 'Start with one of these' : 'Pick a starting point'}</h2>
        <ul className="templates">
          {TEMPLATES.map((t) => (
            <li key={t.id}><button type="button" onClick={() => onTemplate(t)}>
              <strong>{t.title}</strong><span>{t.blurb}</span>{evidenceMode === 'demo' && <em>Try it with {t.sample}</em>}
            </button></li>
          ))}
        </ul>
        {evidenceMode === 'demo' && <p className="hint">These accounts are fictional and use sample data. Switch to live sources to look at a real one.</p>}
      </section>
    </div>
  );
}
