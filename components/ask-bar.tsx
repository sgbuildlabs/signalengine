'use client';

import { type FormEvent, useState } from 'react';
import { GROUP_LABELS, SOURCES } from '@/lib/catalog/sources';
import { type FollowUp, parseFollowUp } from '@/lib/llm/follow-up';
import type { HorizonDays, RunRecord } from '@/lib/types/contracts';

/** Challenge the result in plain words, or tap a suggestion drawn from this particular run. */
/** A sample name to compare with that is never the one on screen. */
export const exampleOther = (target: string) => (target.toLowerCase() === 'halden energy' ? 'Meridian Bank' : 'Halden Energy');

export function AskBar({ record, challenged, notice, onFollowUp, onDismiss }: {
  record: RunRecord; challenged: boolean; notice: { text: string; tone: string } | null; onFollowUp(f: FollowUp): void | Promise<void>; onDismiss(): void;
}) {
  const [text, setText] = useState('');
  const top = record.readout.drivers[0];
  const other: HorizonDays = record.mission.horizon_days === 180 ? 30 : 180;
  const suggestions: Array<[string, FollowUp]> = [
    ...(challenged ? [['Back to the full view', { kind: 'reset' }] as [string, FollowUp]] : []),
    ...(top ? [[`Without ${GROUP_LABELS[SOURCES[top.source].group].toLowerCase()}`, { kind: 'exclude', groups: [top.group] }] as [string, FollowUp],
      [`Only ${GROUP_LABELS[SOURCES[top.source].group].toLowerCase()}`, { kind: 'only', groups: [top.group] }] as [string, FollowUp]] : []),
    ['What would change this?', { kind: 'would_change' }],
    ['Why?', { kind: 'why' }],
    ...(record.memory_before.prior_run ? [['What changed?', { kind: 'what_changed' }] as [string, FollowUp]] : []),
    [`Look ${other} days ahead`, { kind: 'horizon', horizon_days: other }],
  ];
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    void onFollowUp(parseFollowUp(text, record.mission));
    setText('');
  }
  return (
    <div className="ask no-print">
      <div role="status">{notice && <p className={`notice ${notice.tone}`}>{notice.text}<button type="button" className="quiet" onClick={onDismiss}>Dismiss</button></p>}</div>
      <div className="chips" role="group" aria-label="Suggested challenges">{suggestions.map(([label, f]) => <button key={label} type="button" className="chip" onClick={() => void onFollowUp(f)}>{label}</button>)}</div>
      <form onSubmit={submit}>
        <label className="sr" htmlFor="ask">Challenge this view</label>
        <input id="ask" value={text} maxLength={200} autoComplete="off" onChange={(e) => setText(e.target.value)} placeholder={`Challenge this: “ignore the news”, “compare with ${exampleOther(record.mission.target)}”`} />
        <button type="submit" disabled={!text.trim()}>Ask</button>
      </form>
    </div>
  );
}
