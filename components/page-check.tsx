import { useEffect, useMemo, useState } from 'react';
import { getCheck } from '@/lib/client/api';
import { checkText } from '@/lib/readout/check-text';
import { CHECK_WORDS } from '@/lib/readout/check-words';
import type { RunRecord } from '@/lib/types/contracts';

/** `problems: null` once the answer is in: the page was not checked. */
export interface PageCheck { state: 'off' | 'waiting' | 'unchecked' | 'clean' | 'flagged'; problems: string[]; again(): void }
/** A page already read in this tab is not paid for twice. */
const seen = new Map<string, string[]>();

/** Has the page read by a second reader. `ready` is false while what will be on it is still on its way. */
export function usePageCheck(record: RunRecord, person: boolean, ready = true): PageCheck {
  const on = record.evidence_mode === 'live' && !person;
  const { typed, page } = useMemo(() => checkText(record), [record]);
  const key = `${typed}\n${page}`;
  const [answer, setAnswer] = useState<{ key: string; problems: string[] | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!on || !ready) return;
    const known = seen.get(key);
    if (known) { setAnswer({ key, problems: known }); return; }
    const leaving = new AbortController();
    const slow = setTimeout(() => leaving.abort(), 75_000);
    let left = false;
    void getCheck(typed, page, leaving.signal).catch(() => null).then((problems) => {
      if (problems) seen.set(key, problems);
      if (!left) setAnswer({ key, problems });
    });
    return () => { left = true; clearTimeout(slow); leaving.abort(); };
  }, [on, ready, key, typed, page, attempt]);
  const again = () => { setAnswer(null); setAttempt((n) => n + 1); };
  const mine = ready && answer?.key === key ? answer : null;
  const state = !on ? 'off' : !mine ? 'waiting' : !mine.problems ? 'unchecked' : mine.problems.length > 0 ? 'flagged' : 'clean';
  return { state, problems: mine?.problems ?? [], again };
}

/** Above the headline, where it is read before the page is. */
export function CheckNote({ check }: { check: PageCheck }) {
  if (check.state === 'off') return null;
  if (check.state === 'flagged') return (
    <div className="warn flagged" role="alert">
      <p>{CHECK_WORDS.flagged}</p>
      <ul>{check.problems.map((p) => <li key={p}>{p}</li>)}</ul>
      <p className="note">{CHECK_WORDS.byAi}</p>
    </div>
  );
  return (
    <p className="note" role="status">{CHECK_WORDS[check.state]}
      {check.state === 'unchecked' && <> <button type="button" className="lnk no-print" onClick={check.again}>Check it again</button></>}</p>
  );
}
