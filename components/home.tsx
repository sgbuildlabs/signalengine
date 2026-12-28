import Link from 'next/link';
import type { RunRecord } from '@/lib/types/contracts';
import { buildBrief } from '@/lib/readout/brief';
import { shortDate } from './parts';
import { SearchBox } from './search-box';

export const EXAMPLE = 'Northwind Retail';
const TRY = ['Nike', 'Verizon Business', 'Mayo Clinic', 'Cybersecurity', 'Safety of AI shopping agents'];

export const sameSubject = (a: RunRecord, b: RunRecord) => a.mission.target.toLowerCase() === b.mission.target.toLowerCase() && a.evidence_mode === b.evidence_mode;

export function Home({ recent, busy, problem, savedOn, onSearch, onExample, onOpen, onRemove, onClear }: {
  recent: RunRecord[]; busy: boolean; problem: string | null; savedOn: string;
  onSearch(text: string): void; onExample(): void; onOpen(r: RunRecord): void; onRemove(r: RunRecord): void; onClear: (() => void) | null;
}) {
  // One line per name: the latest brief stands for its history.
  const latest = recent.filter((r, i) => recent.findIndex((x) => sameSubject(x, r)) === i).slice(0, 8);
  return (
    <div className="home">
      <h1>What are you looking into?</h1>
      <SearchBox large value="" busy={busy} problem={problem} onSubmit={onSearch} />
      <p className="agree">By looking up a name you agree to the <Link href="/terms">terms and privacy page</Link>. Not for looking up private people.</p>
      <p className="sub">A name or a question. You get one page: the point, what to do about it, and the facts behind it, with a link to every source. It takes about a minute.</p>
      <ul className="try" aria-label="Names to try">
        {TRY.map((t) => <li key={t}><button type="button" onClick={() => onSearch(t)} disabled={busy}>{t}</button></li>)}
        <li><button type="button" className="muted" onClick={onExample} disabled={busy}>See an example brief</button></li>
      </ul>
      {latest.length > 0 && (
        <section className="recent" aria-labelledby="recent">
          <h2 id="recent" tabIndex={-1}>Your recent briefs</h2>
          <ul>
            {latest.map((r) => {
              const b = buildBrief(r);
              return (
                <li key={r.run_id}>
                  <button type="button" className="open" onClick={() => onOpen(r)}>
                    <strong>{b.name}{r.evidence_mode === 'demo' && <span> (example)</span>}</strong><span>{b.headline}</span><time dateTime={r.created_at}>{shortDate(r.created_at)}</time>
                  </button>
                  <button type="button" className="lnk" aria-label={`Remove ${b.name}`} onClick={() => onRemove(r)}>Remove</button>
                </li>
              );
            })}
          </ul>
          <p className="note">Saved in {savedOn}. {onClear && <button type="button" className="lnk" onClick={() => { if (confirm('Clear every brief saved in this browser?')) onClear(); }}>Clear all</button>}</p>
        </section>
      )}
    </div>
  );
}
