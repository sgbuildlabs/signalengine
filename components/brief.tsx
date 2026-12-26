import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { SOURCES } from '@/lib/catalog/sources';
import { buildBrief, type Fact, midSentence } from '@/lib/readout/brief';
import { type Goal, GOALS } from '@/lib/readout/brief-copy';
import { briefToMarkdown } from '@/lib/readout/markdown';
import type { RunRecord } from '@/lib/types/contracts';
import { EXAMPLE } from './home';
import { News, useNews } from './news';
import { shortDate, Source, Tag, Trend } from './parts';

function Change({ fact, topic, fresh, said }: { fact: Fact; topic: boolean; fresh: boolean; /** The top of the page already says what it means. */ said: boolean }) {
  return (
    <li>
      <p className="tags"><Tag tone={fact.tone} topic={topic} />{fresh && <span className="new">New since last time</span>}</p>
      <h3>{fact.title}</h3>
      {fact.detail && <p>{fact.detail}</p>}
      {fact.quote && <blockquote>“{fact.quote}”</blockquote>}
      {!said && <p className="so">{fact.soWhat}</p>}
      <Source label={fact.source} url={fact.url} date={fact.published} />
    </li>
  );
}

export function BriefPage({ record, earlier, goal, onGoal, onOpen, onRefresh, onRetype, onCompare, comparable, unsaved, busy, compareProblem }: {
  record: RunRecord; /** Older briefs on the same name, newest first. */ earlier: RunRecord[]; goal: Goal; onGoal(g: Goal): void;
  onOpen(r: RunRecord): void; onRefresh(): void; onRetype(): void; onCompare(name: string): void;
  /** False for the made-up example: a real name next to it would get made-up figures. */ comparable: boolean; unsaved: boolean; busy: boolean; compareProblem: string | null;
}) {
  const brief = useMemo(() => buildBrief(record, goal), [record, goal]);
  const news = useNews(brief, record.evidence_mode === 'live');
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [other, setOther] = useState('');
  // On a phone the message can land below the edge of the screen.
  useEffect(() => { if (compareProblem) document.getElementById('compare-problem')?.scrollIntoView({ block: 'nearest' }); }, [compareProblem]);
  const { name, topic } = brief;
  const before = useMemo(() => {
    const last = earlier.find((r) => r.created_at < record.created_at);
    if (!last) return null;
    const b = buildBrief(last);
    return new Set([...b.changes, ...b.more].map((f) => f.title + f.date));
  }, [earlier, record]);
  /** Nothing from the records to lead with, so the news does. */
  const newsLeads = brief.changes.length === 0;
  const live = record.evidence_mode === 'live';
  const more = brief.more.filter((f) => f.points > 0);
  async function copy() {
    try { await navigator.clipboard.writeText(briefToMarkdown({ ...brief, news: news.lines }, record, news.credit ? 'Powered by [Currents News API](https://currentsapi.services)' : '')); setCopied('yes'); } catch { setCopied('failed'); }
    setTimeout(() => setCopied('no'), 2500);
  }
  function compare(e: FormEvent) {
    e.preventDefault();
    if (other.trim()) onCompare(other.trim());
  }
  const age = Math.floor((Date.now() - Date.parse(record.created_at)) / 86_400_000);
  const names = (ids: typeof brief.sources.used) => ids.map((id) => SOURCES[id].provider).join(', ');
  // The reader's own browser may have reached the news service that did not answer our server.
  const reached = news.gdelt && brief.sources.failed.includes('GDELT');
  const showsGdelt = reached && !news.credit && news.lines.some((l) => l.source !== 'Hacker News');
  // Its discussions only stand in until headlines come.
  const talks = news.lines.some((l) => l.source === 'Hacker News') || [...brief.changes, ...brief.more].some((f) => f.source === 'Hacker News');
  const used = [names(brief.sources.used.filter((id) => id !== 'HACKERNEWS' || talks)), news.credit && 'Currents News API', showsGdelt && SOURCES.GDELT.provider].filter(Boolean).join(', ');
  const checked = names([...brief.sources.other, ...(talks || !brief.sources.used.includes('HACKERNEWS') ? [] : ['HACKERNEWS' as const]), ...(reached && !showsGdelt ? ['GDELT' as const] : [])]);
  const failed = names(brief.sources.failed.filter((id) => id !== 'GDELT' || !reached));
  return (
    <article className="brief">
      {record.evidence_mode === 'demo' && <p className="example">{record.mission.target === EXAMPLE ? 'This is an example with a made-up company. Type any real name above.' : 'These are sample figures, not real evidence.'}</p>}
      {unsaved && <p className="example">Your browser could not save this brief. Copy it before you leave the page.</p>}
      <header className="head">
        <p className="meta"><strong>{name}</strong>{record.entity.ticker && <span>{record.entity.ticker}</span>}<time dateTime={record.created_at}>{shortDate(record.created_at)}</time>
          {(age >= 1 || brief.recheck) && <button type="button" className="lnk no-print" onClick={onRefresh}>Check again</button>}</p>
        {brief.typed && <p className="note">Showing {name} for “{brief.typed}”. {live && <button type="button" className="lnk no-print" onClick={onRetype}>Look up “{brief.typed}” as {topic ? 'a company' : 'a topic'} instead</button>}</p>}
        <h1>{brief.headline}</h1>
        <p className="lede">{brief.summary}</p>
        <div className="acts no-print">
          <button type="button" className="pri" onClick={() => void copy()}>{copied === 'yes' ? 'Copied' : 'Copy brief'}</button>
          <button type="button" className="sec" onClick={() => print()}>Save as PDF</button>
        </div>
        <p className="sr" role="status">{copied === 'yes' ? 'Brief copied.' : ''}</p>
        {copied === 'failed' && <p className="problem" role="alert">Your browser did not allow copying.</p>}
      </header>

      {newsLeads ? <News news={news} brief={brief} link={live} lead /> : (
        <section className="changes" aria-labelledby="changed">
          <h2 id="changed">What changed</h2>
          <ol data-n={brief.changes.length}>{brief.changes.map((f) => <Change key={f.id} fact={f} topic={topic} said={brief.summary.includes(f.soWhat)} fresh={before !== null && !before.has(f.title + f.date)} />)}</ol>
        </section>
      )}

      {brief.questions.length > 0 && <aside className="questions" aria-labelledby="questions">
        <h2 id="questions">Ask this</h2>
        {!topic && (
          <label className="goal no-print">I am <select value={goal} onChange={(e) => onGoal(e.target.value as Goal)}>{(Object.keys(GOALS) as Goal[]).map((g) => <option key={g} value={g}>{GOALS[g].toLowerCase()}</option>)}</select></label>
        )}
        <ol>{brief.questions.map((q) => <li key={q.text}><p>{q.text}</p>{q.because && <span>Because: {midSentence(q.because)}</span>}</li>)}</ol>
      </aside>}

      {brief.tiles.length > 0 && (
        <section className="numbers" aria-labelledby="numbers">
          <h2 id="numbers">Key numbers</h2>
          <ul>{brief.tiles.map((t) => (
            <li key={t.id}>
              <div><h3>{t.label}</h3><p className="big">{t.value}</p>{t.before && <p className="was">{t.before}</p>}<p className="note">{t.period}</p></div>
              {t.trend && <Trend trend={t.trend} tone={t.tone} />}
            </li>
          ))}</ul>
        </section>
      )}

      <div className="cols">
        {!newsLeads && <News news={news} brief={brief} link={live} />}
        <section aria-labelledby="about">
          <h2 id="about">{topic ? 'What it is' : 'Who they are'}</h2>
          {brief.about ? <><p className={brief.about.text ? undefined : 'note'}>{brief.about.text ?? 'Wikipedia has a page, but its summary did not come through this time.'}</p><Source label="Wikipedia" url={brief.about.url} /></> : <p className="note">{record.evidence_mode === 'demo' ? (record.mission.target === EXAMPLE ? 'A made-up retailer, used to show what a brief looks like.' : 'Sample data has no description.') : brief.sources.failed.includes('WIKIMEDIA') ? 'Wikipedia did not answer this time.' : 'No Wikipedia page clearly matches this name.'}</p>}
          {brief.gap && <p className="gap note">{brief.gap}</p>}
          {brief.filing && <><p className="gap">Newest filing: {brief.filing.text}</p><Source label={brief.filing.source} url={brief.filing.url} date={brief.filing.date} /></>}
        </section>
      </div>

      <section className="further" aria-label="More detail">
        {more.length > 0 && <details><summary>Also on record <span>{more.length}</span></summary><ul className="lines">{more.map((f) => <li key={f.id}><p><strong>{f.title}.</strong> {f.detail} {f.quote && `“${f.quote}”`}</p><Source label={f.source} url={f.url} date={f.published} /></li>)}</ul></details>}
        {brief.around.length > 0 && <details open={topic}><summary>{topic ? 'Conditions right now' : 'Their industry in the US'} <span>{brief.around.length}</span></summary><ul className="lines">{brief.around.map((l) => <li key={l.text}><p>{l.text}</p><Source label={l.source} url={l.url} date={l.date} /></li>)}</ul></details>}
        {brief.suppliers && (
          <details><summary>{brief.suppliers.title} <span>{brief.suppliers.rows.length}</span></summary>
            <p className="note">{brief.suppliers.note}</p>
            <ul className="bars">{brief.suppliers.rows.map((r) => <li key={r.name}><span>{r.name}</span><i style={{ width: `${(r.count / Math.max(20, ...brief.suppliers!.rows.map((x) => x.count))) * 100}%` }} /><b>{r.count}</b></li>)}</ul>
            <Source label="US Department of Labor" url={brief.suppliers.url} />
          </details>
        )}
        <details><summary>Where this came from</summary>
          <dl className="where">
            {used && <div><dt>On this page</dt><dd>{used}</dd></div>}
            {checked && <div><dt>Checked, nothing worth showing</dt><dd>{checked}</dd></div>}
            {brief.sources.empty.length > 0 && <div><dt>Had nothing under this name</dt><dd>{names(brief.sources.empty)}</dd></div>}
            {failed && <div><dt>Did not answer</dt><dd>{failed}</dd></div>}
            {brief.sources.tooShort.length > 0 && <div><dt>Not checked, because the name is too short to search</dt><dd>{names(brief.sources.tooShort)}</dd></div>}
            {brief.sources.noIndustry && <div><dt>Not checked</dt><dd>Industry figures, because we could not tell which industry this is</dd></div>}
          </dl>
          <p className="note">Facts and figures are taken from these records and linked. The lines on what they usually mean, and the questions, are general guidance and not advice.</p>
        </details>
        {earlier.length > 0 && <details className="no-print"><summary>Earlier briefs on {name} <span>{earlier.length}</span></summary><ul className="lines">{earlier.map((r) => <li key={r.run_id}><button type="button" className="lnk" onClick={() => onOpen(r)}>{shortDate(r.created_at)}: {buildBrief(r).headline}</button></li>)}</ul></details>}
      </section>

      <footer className="next no-print">
        {comparable && <form onSubmit={compare}><label htmlFor="compare">Put {name} next to</label><input id="compare" value={other} maxLength={120} autoComplete="off" placeholder="Another name" aria-invalid={compareProblem ? true : undefined} aria-describedby={compareProblem ? 'compare-problem' : undefined} onChange={(e) => setOther(e.target.value)} /><button className="sec" disabled={busy || !other.trim()}>{busy ? 'One moment' : 'Compare'}</button>
          {compareProblem && <p id="compare-problem" className="problem" role="alert">{compareProblem}</p>}</form>}
        {live && <p className="note">Looked up as {topic ? 'an industry or topic' : 'a company or organisation'}. <button type="button" className="lnk" onClick={onRetype}>Look it up as {topic ? 'a company' : 'an industry or topic'} instead</button></p>}
      </footer>
    </article>
  );
}
