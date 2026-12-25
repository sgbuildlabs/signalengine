'use client';

import { type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { defaultDimensions, DIMENSIONS, HORIZONS, QUESTIONS, ROLES, SITUATIONS, TARGET_TYPES } from '@/lib/catalog/missions';
import type { DimensionId, EvidenceMode, HorizonDays, Mission } from '@/lib/types/contracts';
import { Flag } from './flag';

/** A native select dressed as a word in the sentence, so it keeps full keyboard and mobile behaviour. */
function Word<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange(v: T): void }) {
  const current = options.find(([v]) => v === value)?.[1] ?? '';
  return (
    <span className="word">
      <span aria-hidden="true">{current}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </span>
  );
}
const opts = <T extends string>(o: Record<T, { label: string }>) => (Object.keys(o) as T[]).map((k) => [k, o[k].label] as [T, string]);
const midSentence = (pairs: Array<[string, string]>) => pairs.map(([k, l]) => [k, /^[A-Z]{2}/.test(l) ? l : l.charAt(0).toLowerCase() + l.slice(1)] as [string, string]);

export function MissionPanel(p: {
  mission: Mission; evidenceMode: EvidenceMode; busy: boolean; open: boolean;
  onToggle(open: boolean): void; onHome(): void; onChange(m: Mission): void; onDescribe(text: string): Promise<void>; onRun(): void;
  onEvidenceMode(m: EvidenceMode): void; account: { email: string; signOut(): void } | null;
}) {
  const { mission: m } = p;
  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); p.onToggle(true); requestAnimationFrame(() => composer.current?.focus()); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  /** Changing the framing re-suggests what to look at; the reader can still adjust it after. */
  const reframe = (patch: Partial<Mission>) => {
    const next = { ...m, ...patch };
    p.onChange({ ...next, selected_dimensions: defaultDimensions(next.role, next.business_situation, next.business_question) });
  };
  const toggle = (id: DimensionId) => {
    const on = m.selected_dimensions.includes(id);
    if (on && m.selected_dimensions.length === 1) return;
    p.onChange({ ...m, selected_dimensions: on ? m.selected_dimensions.filter((d) => d !== id) : [...m.selected_dimensions, id] });
  };
  async function describe(e?: FormEvent) {
    e?.preventDefault();
    if (text.trim().length < 2 || reading) return;
    setReading(true);
    try { await p.onDescribe(text.trim()); setText(''); } finally { setReading(false); }
  }
  const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void describe(); } };
  const modes: Array<[EvidenceMode, string]> = [['demo', 'Sample data'], ['live', 'Live sources']];
  const sentence = (...parts: ReactNode[]) => <p className="sentence">{parts}</p>;

  return (
    <aside className={`panel ${p.open ? 'open' : ''}`} aria-label="Set up your readout">
      <header>
        <button type="button" className="brand" onClick={p.onHome}><Flag group="logo" size={34} /><span>Signal Engine</span></button>
        <button type="button" className="panel-toggle" aria-expanded={p.open} onClick={() => p.onToggle(!p.open)}>{p.open ? 'Close' : 'Change'}</button>
      </header>
      <div className="panel-body">
        <form className="composer" onSubmit={describe}>
          <label htmlFor="describe">What are you walking into?</label>
          <textarea id="describe" ref={composer} rows={3} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown}
            placeholder="QBR with Meridian Bank next week. Are they likely to expand?" />
          <button type="submit" disabled={reading || p.busy || text.trim().length < 2}>{reading ? 'Reading…' : 'Go'}</button>
        </form>

        <form className="setup" onSubmit={(e) => { e.preventDefault(); p.onRun(); }}>
          <h2>Or set it up here</h2>
          {sentence(
            <span key="1">I am a </span>, <Word key="r" label="Your role" value={m.role} options={opts(ROLES)} onChange={(role) => reframe({ role })} />,
            <span key="2"> working on </span>, <Word key="s" label="What you are preparing" value={m.business_situation as string} options={midSentence(opts(SITUATIONS))} onChange={(v) => reframe({ business_situation: v as Mission['business_situation'] })} />,
            <span key="3"> for this </span>, <Word key="t" label="Type of target" value={m.target_type as string} options={midSentence(opts(TARGET_TYPES))} onChange={(v) => p.onChange({ ...m, target_type: v as Mission['target_type'] })} />,
            <span key="4">:</span>,
          )}
          <label className="sr" htmlFor="target">Who or what to look at</label>
          <input id="target" className="target" value={m.target} maxLength={120} autoComplete="off" placeholder="Name an account or theme" onChange={(e) => p.onChange({ ...m, target: e.target.value })} />
          {sentence(
            <Word key="q" label="Your main question" value={m.business_question} options={opts(QUESTIONS)} onChange={(business_question) => reframe({ business_question })} />,
            <span key="1"> Looking ahead </span>,
            <Word key="h" label="Time window" value={m.horizon_days} options={([30, 90, 180] as HorizonDays[]).map((d) => [d, HORIZONS[d].label])} onChange={(horizon_days) => p.onChange({ ...m, horizon_days })} />,
            <span key="2">.</span>,
          )}
          <details className="dims">
            <summary>Looking at {m.selected_dimensions.length} things</summary>
            <div className="chips">
              {(Object.keys(DIMENSIONS) as DimensionId[]).map((id) => (
                <button key={id} type="button" className="chip" aria-pressed={m.selected_dimensions.includes(id)} onClick={() => toggle(id)}>{DIMENSIONS[id].label}</button>
              ))}
            </div>
          </details>
          <fieldset className="switch">
            <legend className="sr">Evidence</legend>
            {modes.map(([v, label]) => (
              <label key={v}><input type="radio" name="evidence" checked={p.evidenceMode === v} onChange={() => p.onEvidenceMode(v)} /><span>{label}</span></label>
            ))}
          </fieldset>
          <p className="hint">{p.evidenceMode === 'demo' ? 'Made-up evidence, for trying things out.' : 'Free public sources: filings, news, economy and more.'}</p>
          <button type="submit" className="primary" disabled={p.busy}>{p.busy ? 'Building…' : 'Build readout'}</button>
        </form>
        {p.account && <p className="account">{p.account.email}<button type="button" className="quiet" onClick={p.account.signOut}>Sign out</button></p>}
      </div>
    </aside>
  );
}
