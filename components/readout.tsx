'use client';

import { useEffect, useRef, useState } from 'react';
import { HORIZONS, QUESTIONS, SITUATIONS } from '@/lib/catalog/missions';
import { midSentence } from '@/lib/catalog/signals';
import { expectedSources, GROUP_LABELS, SOURCE_IDS, SOURCES } from '@/lib/catalog/sources';
import { BAND_LABEL } from '@/lib/readout/copy';
import { readoutToMarkdown } from '@/lib/readout/markdown';
import type { ReadoutDimension, ReadoutDriver, RunRecord, SourceId } from '@/lib/types/contracts';
import { Flag } from './flag';
import { Ledger } from './ledger';
import { Track } from './track';
import { shortDate, stance, stanceTone } from './welcome';
import { Working } from './working';

const WATCH = { act: 'Raise it', watch: 'Keep watching', steady: 'No action', unknown: 'Not enough evidence' };
const TOP = 5;
const CHANGE = { up: 'Up since last time', down: 'Down since last time', same: 'Same as last time', new: 'New' };

export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(null), 2000); return () => clearTimeout(t); }, [copied]);
  const copy = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); } catch { setCopied(`${id}:failed`); }
  };
  return { label: (id: string, idle: string) => (copied === id ? 'Copied' : copied === `${id}:failed` ? 'Copy blocked' : idle), copy };
}

export function DimensionBar({ d }: { d: ReadoutDimension }) {
  const size = Math.min(50, (Math.abs(d.intensity ?? 0) / 2.5) * 50);
  return <span className={`bar ${d.tone}`} aria-hidden="true">{d.intensity !== null && <i style={{ width: `${size}%`, [d.intensity < 0 ? 'right' : 'left']: '50%' }} />}</span>;
}

function Sparkline({ d }: { d: ReadoutDriver }) {
  const values = [...d.series, d.current];
  if (values.length < 3) return null;
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const x = (i: number) => 4 + (i / (values.length - 1)) * 132;
  const y = (v: number) => 34 - ((v - min) / span) * 28;
  const usual = d.series.reduce((a, b) => a + b, 0) / d.series.length;
  return (
    <svg className="spark" viewBox="0 0 140 40" role="img" aria-label={`${d.title}: ${d.observed.toLowerCase()}. The dashed line is the usual level.`}>
      <title>{`${d.title}. Dashed line: usual level. Dot: now.`}</title>
      <line x1="4" x2="136" y1={y(usual)} y2={y(usual)} className="usual" />
      <polyline points={values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} />
      <circle cx={x(values.length - 1)} cy={y(d.current)} r="4" className={d.effect} />
    </svg>
  );
}

export function Hoist({ record }: { record: RunRecord }) {
  const excluded = new Set(record.modification?.exclude_sources ?? []);
  const state = new Map(record.sources.map((s) => [s.source, s.status === 'success' || s.status === 'partial']));
  const expected = expectedSources(record.mission.target_type);
  // Extra sources fly a flag only when they had something, and never a second one for the same group.
  const extra = SOURCE_IDS.filter((id) => SOURCES[id].optional && state.get(id) && !expected.some((e) => SOURCES[e].group === SOURCES[id].group));
  const shown = [...expected, ...extra];
  return (
    <ul className="hoisted" aria-label="Sources behind this view">
      {shown.map((id) => {
        const flying = state.get(id) === true && !excluded.has(id);
        return <li key={id} className={flying ? '' : 'missing'}><Flag group={SOURCES[id].group} size={30} missing={!flying} /><span>{GROUP_LABELS[SOURCES[id].group]}</span>{!flying && <span className="sr">{excluded.has(id) ? 'left out' : 'missing'}</span>}</li>;
      })}
    </ul>
  );
}

export function Readout({ record, base, earlier, focus, onOpen, onReset, onRerun }: {
  earlier: RunRecord[]; onOpen(r: RunRecord): void; record: RunRecord; base: RunRecord | null; focus: { section: string; at: number } | null; onReset(): void; onRerun(): void;
}) {
  const { readout: o, mission: m, model } = record;
  const { label, copy } = useCopy();
  const [all, setAll] = useState(false);
  const root = useRef<HTMLElement>(null);
  const previous = base ? base.model.output.score : record.memory_before.prior_run?.score ?? null;
  const evidence = new Map(record.evidence.map((e) => [e.id, e]));
  const events = record.evidence.filter((e) => e.highlight && !record.modification?.exclude_sources.includes(e.source));
  const reported = (id: SourceId) => record.evidence_mode === 'live' && record.sources.some((s) => s.source === id && (s.status === 'success' || s.status === 'partial'));

  useEffect(() => {
    const el = focus && root.current?.querySelector<HTMLElement>(`#${focus.section}`);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    el.focus({ preventScroll: true });
    el.classList.remove('lit'); void el.offsetWidth; el.classList.add('lit');
  }, [focus]);

  return (
    <article className="readout" ref={root}>
      {base && record.modification && (
        <div className="whatif" role="status">
          <p><strong>What if: {record.modification.label}.</strong> {base.model.output.band === model.output.band
            ? `The view holds: still ${BAND_LABEL[model.output.band]}.` : `The view shifts from ${BAND_LABEL[base.model.output.band]} to ${BAND_LABEL[model.output.band]}.`}</p>
          <button type="button" className="plain" onClick={onReset}>Back to the full view</button>
        </div>
      )}
      <header>
        <p className="meta">
          {SITUATIONS[m.business_situation].label}, {HORIZONS[m.horizon_days].label}, {shortDate(record.created_at)}
          {record.evidence_mode === 'demo' && <span className="tag">Sample data, not real evidence</span>}
        </p>
        <h1>{o.headline}</h1>
        <p className="question">{QUESTIONS[m.business_question].label}</p>
        <Track output={model.output} previous={previous} rival={m.target_type === 'competitor'} />
        <p className="bottom-line">{o.bottom_line}</p>
        <div className="row no-print">
          <button type="button" className="primary" onClick={() => copy('brief', readoutToMarkdown(record))}>{label('brief', 'Copy brief')}</button>
          <button type="button" className="plain" onClick={() => print()}>Print or save as PDF</button>
          <button type="button" className="plain" onClick={onRerun}>Run again</button>
        </div>
      </header>

      <div className="pair">
        <section className="implication"><h2>What it means for you</h2><p>{o.role_implication}</p></section>
        <section className="confidence"><h2>How sure we are</h2><p>{o.confidence_text}</p><Hoist record={record} />
          <details><summary>Why this level</summary><ul>{o.confidence_reasons.map((r) => <li key={r}>{r}</li>)}{o.missing.map((x) => <li key={x.source}>{x.label}: {x.reason}</li>)}</ul></details>
        </section>
      </div>

      <section>
        <h2>What is moving</h2>
        <ul className="dimensions">
          {o.dimensions.map((d) => (
            <li key={d.id}>
              <strong>{d.label}</strong>
              <span className="state"><DimensionBar d={d} /><b className={d.tone}>{d.state}</b></span>
              <p>{d.rationale}{d.driven_by.length > 0 && <> <a className="from" href="#evidence">From {d.driven_by.map(midSentence).join(' and ')}</a></>}</p>
              <span className="watch">{WATCH[d.watch]}{d.change && <small>{CHANGE[d.change]}</small>}</span>
            </li>
          ))}
        </ul>
        <p className="hint">Bars to the right are rising, to the left easing. Blue helps you, red needs attention.</p>
      </section>

      {events.length > 0 && (
        <section id="events">
          <h2>Know before you walk in</h2>
          <ul className="events">{events.map((e) => (
            <li key={e.id}>
              {e.published_at && <time dateTime={e.published_at}>{shortDate(e.published_at)}</time>}
              <div>{e.url.startsWith('https://') ? <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> : <strong>{e.title}</strong>}<p>{e.highlight}</p></div>
            </li>
          ))}</ul>
        </section>
      )}

      <div className="pair">
        <section><h2>Ask next</h2>
          <ul className="asks">{o.next_checks.map((q) => <li key={q}><span>{q}</span><button type="button" className="quiet no-print" aria-label={`Copy question: ${q}`} onClick={() => copy(q, q)}>{label(q, 'Copy')}</button></li>)}</ul>
        </section>
        <section id="would-change" tabIndex={-1}><h2>What would change this view</h2><ul className="changes">{o.would_change.map((c) => <li key={c}>{c}</li>)}</ul></section>
      </div>

      <section id="evidence" tabIndex={-1}>
        <h2>Why we think so</h2>
        <ul className={`drivers ${m.target_type === 'competitor' ? 'rival' : ''}`}>
          {(all ? o.drivers : o.drivers.slice(0, TOP)).map((d) => (
            <li key={d.signal_type}><details>
              <summary>
                <Flag group={d.group} size={34} />
                <span className="what"><strong>{d.title}</strong><span>{d.observed}. {d.meaning}</span></span>
                <Sparkline d={d} />
                <span className={`effect ${d.effect}`}>{d.effect === 'neutral' ? 'Little effect' : d.effect === 'adds_pressure' ? 'Adds pressure' : 'Supports momentum'}</span>
              </summary>
              <div className="proof">
                <p>From {SOURCES[d.source].provider}.{d.source_url?.startsWith('https://') && <> <a href={d.source_url} target="_blank" rel="noreferrer">See the source data</a></>}</p>
                {d.evidence_ids.length > 0 && <ul>{d.evidence_ids.map((id) => evidence.get(id)).filter((e) => e !== undefined).map((e) => (
                  <li key={e.id}>{e.url.startsWith('https://') ? <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> : e.title}{e.published_at && <time dateTime={e.published_at}> {shortDate(e.published_at)}</time>}</li>
                ))}</ul>}
              </div>
            </details></li>
          ))}
        </ul>
        {!all && o.drivers.length > TOP && <button type="button" className="plain more no-print" onClick={() => setAll(true)}>Show {o.drivers.length - TOP} weaker signals</button>}
        {!o.drivers.length && <p>No source reported usable evidence this time.</p>}
      </section>

      <Ledger record={record} />
      {earlier.length > 0 && !base && (
        <section className="no-print"><h2>Earlier looks</h2>
          <ul className="earlier">{earlier.slice(0, 8).map((r) => <li key={r.run_id}><button type="button" onClick={() => onOpen(r)}><time dateTime={r.created_at}>{shortDate(r.created_at)}</time><span>{HORIZONS[r.mission.horizon_days].label}</span><span className={`stance ${stanceTone(r)}`}>{stance(r)}</span></button></li>)}</ul>
        </section>
      )}
      <Working record={record} />
      <p className="hint">Directional intelligence, not advice.{reported('FRED') && ' This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.'}
        {reported('SECTOR') && ' This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau. BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.'}
        {reported('USASPENDING') && ' Contract recipient names on USAspending.gov include data supplied by Dun & Bradstreet.'}</p>
    </article>
  );
}
