import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { SOURCES } from '@/lib/catalog/sources';
import { buildBrief, type Fact, MOST_NAMES, shownFacts } from '@/lib/readout/brief';
import { type Goal, GOALS } from '@/lib/readout/brief-copy';
import { briefToMarkdown } from '@/lib/readout/markdown';
import type { RunRecord } from '@/lib/types/contracts';
import type { StudyState } from './cockpit';
import { EXAMPLE } from './home';
import { ExhibitChart } from './exhibit';
import { News, useNews } from './news';
import { CheckNote, usePageCheck } from './page-check';
import { shortDate, Source, Tag } from './parts';

function Change({ fact, topic, fresh }: { fact: Fact; topic: boolean; fresh: boolean }) {
  return (
    <li>
      <p className="tags"><Tag tone={fact.tone} topic={topic} label={fact.tag} />{fresh && <span className="new">New since last time</span>}</p>
      <h3>{fact.title}</h3>
      {fact.detail && <p>{fact.detail}</p>}
      {fact.names && <Names fact={fact} />}
      {fact.quote && !fact.title.includes(fact.quote) && <blockquote>“{fact.quote}”</blockquote>}
      {fact.soWhat && <p className="so">{fact.soWhat}</p>}
      <Source label={fact.source} url={fact.url} date={fact.published} />
      {fact.also?.map((s) => <Source key={s.url} label={s.label} url={s.url} />)}
    </li>
  );
}
/** Who or what is behind a count, so it can be followed up. */
function Names({ fact }: { fact: Fact }) {
  return <ul className="names">{fact.names!.slice(0, MOST_NAMES).map((n) => <li key={n.name + n.note}>{n.url && /^https:/.test(n.url) ? <a href={n.url} target="_blank" rel="noopener noreferrer">{n.name}<span className="sr"> (opens in a new tab)</span></a> : n.name}{n.note && <span> {n.note}</span>}</li>)}</ul>;
}

/** Counts are the same news when only the day they were counted on has moved. */
const sameFact = (f: Fact) => `${f.kind}|${/:/.test(f.id) && !f.change ? '' : f.id}|${f.title.replace(/ (?:as of|on|in|to) [A-Z][a-z]+ \d.*$/, '')}`;

/** More than three things at once are not read. The rest is folded. */
const SHOWN = 3;
const CONTACT = 'dxlinnovationlab@gmail.com';

export function BriefPage({ record, earlier, goal, onGoal, onOpen, onRefresh, onRetype, onCompare, onSearch, comparable, unsaved, busy, compareProblem, study, onStudy }: {
  record: RunRecord; /** Older briefs on the same name, newest first. */ earlier: RunRecord[]; goal: Goal; onGoal(g: Goal): void;
  onOpen(r: RunRecord): void; onRefresh(): void; onRetype(): void; onCompare(name: string): void; onSearch(name: string): void;
  /** Where the web study is when it is not on the page. null: nobody asked for one in this visit. */ study: StudyState | null; onStudy(): void;
  /** False for the made-up example: a real name next to it would get made-up figures. */ comparable: boolean; unsaved: boolean; busy: boolean; compareProblem: string | null;
}) {
  const brief = useMemo(() => buildBrief(record, goal), [record, goal]);
  const news = useNews(brief, record.evidence_mode === 'live' && brief.study !== 'leads');
  // Where nothing from filings can lead, the web study writes the page, so the check waits for it.
  const check = usePageCheck(record, brief.person, !(study === 'waiting' && !record.entity.cik));
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [other, setOther] = useState('');
  /** Said aloud only after the reader changed it. */
  const [chosen, setChosen] = useState(false);
  // On a phone the message can land below the edge of the screen.
  useEffect(() => { if (compareProblem) document.getElementById('compare-problem')?.scrollIntoView({ block: 'nearest' }); }, [compareProblem]);
  const { name, topic } = brief;
  const before = useMemo(() => {
    const last = earlier.find((r) => r.created_at < record.created_at);
    if (!last) return null;
    const b = buildBrief(last);
    // What an older brief never asked for is new to the page, not to the world.
    return { seen: new Set([...b.changes, ...b.more].map(sameFact)), asked: new Set<Fact['by']>(last.sources.filter((x) => ['success', 'no_data'].includes(x.status)).map((x) => x.source)) };
  }, [earlier, record]);
  /** Nothing from the records to lead with, so the news does. */
  const newsLeads = brief.changes.length === 0;
  const live = record.evidence_mode === 'live';
  const cards = shownFacts(brief);
  // Every filing on a top office has its card, also where that makes four of them.
  const most = topic || brief.study === 'leads' ? SHOWN : cards.length;
  const rest = [...cards.slice(most), ...brief.web.slice(SHOWN)];
  const more = brief.more.filter((f) => f.points > 0);
  async function copy() {
    try { await navigator.clipboard.writeText(briefToMarkdown({ ...brief, news: news.lines }, record, GOALS[goal], check)); setCopied('yes'); } catch { setCopied('failed'); }
    setTimeout(() => setCopied('no'), 2500);
  }
  function compare(e: FormEvent) {
    e.preventDefault();
    if (other.trim()) onCompare(other.trim());
  }
  // Paper has nothing to press, so everything folded is printed open.
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const open = () => { opened = [...document.querySelectorAll<HTMLDetailsElement>('details:not([open])')]; for (const d of opened) d.open = true; };
    const close = () => { for (const d of opened) d.open = false; opened = []; };
    addEventListener('beforeprint', open);
    addEventListener('afterprint', close);
    return () => { removeEventListener('beforeprint', open); removeEventListener('afterprint', close); };
  }, []);
  const age = Math.floor((Date.now() - Date.parse(record.created_at)) / 86_400_000);
  const names = (ids: typeof brief.sources.used) => ids.map((id) => SOURCES[id].provider).join(', ');
  // The reader's own browser may have reached the news service that did not answer our server.
  const reached = news.gdelt && brief.sources.failed.includes('GDELT');
  const showsGdelt = reached && !news.ours && news.lines.some((l) => l.source !== 'Hacker News');
  // Its discussions only stand in until headlines come.
  const talks = news.lines.some((l) => l.source === 'Hacker News') || [...brief.changes, ...brief.more].some((f) => f.source === 'Hacker News');
  const used = [names(brief.sources.used.filter((id) => id !== 'HACKERNEWS' || talks)), news.ours && 'Parallel web search', brief.study && 'Web pages, read by Parallel', showsGdelt && SOURCES.GDELT.provider].filter(Boolean).join(', ');
  const checked = names([...brief.sources.other, ...(talks || !brief.sources.used.includes('HACKERNEWS') ? [] : ['HACKERNEWS' as const]), ...(reached && !showsGdelt ? ['GDELT' as const] : [])]);
  const failed = names(brief.sources.failed.filter((id) => id !== 'GDELT' || !reached));
  return (
    <article className="brief">
      {record.evidence_mode === 'demo' && <p className="example">{record.mission.target === EXAMPLE ? 'This is an example with a made-up company. Type any real name above.' : 'These are sample figures, not real evidence.'}</p>}
      {unsaved && <p className="example">Your browser could not save this brief. Copy it before you leave the page.</p>}
      <div className="top"><header className="head">
        <p className="meta"><strong>{name}</strong>{record.entity.ticker && <span>{record.entity.ticker}</span>}<time dateTime={record.created_at}>{shortDate(record.created_at)}</time>
          {(age >= 1 || brief.recheck || brief.older) && <button type="button" className="lnk no-print" onClick={onRefresh}>Check again</button>}</p>
        {brief.older && <p className="note no-print">Made before our last update. Check again to see where the change came from and what companies in the same field did.</p>}
        {brief.typed && <p className="note">Showing {name} for “{brief.typed}”. {live && <button type="button" className="lnk no-print" onClick={onRetype}>Look up “{brief.typed}” as {topic ? 'a company' : 'a topic'} instead</button>}</p>}
        {brief.shared && <p className="warn">Several companies are called {name}. Check that this is the one you mean.</p>}
        {brief.asked && <p className="note">You asked: “{brief.asked}”</p>}
        {brief.parent && <p className="note">Part of {brief.parent}. {live && <button type="button" className="lnk no-print" onClick={() => onSearch(brief.parent!)}>Look up {brief.parent}</button>}</p>}
        <CheckNote check={check} />
        <h1>{brief.headline}</h1>
        <p className="lede">{brief.summary}</p>
        {brief.gap && <p className="note">{brief.gap}</p>}
        {brief.maybe && live && <p className="note no-print"><button type="button" className="lnk" onClick={() => onSearch(brief.maybe!)}>Look up {brief.maybe}</button></p>}
      </header>
      {brief.exhibit && <ExhibitChart x={brief.exhibit} />}</div>

      {(brief.steps.length > 0 || brief.study === 'leads') && <aside className="questions" aria-labelledby="steps">
        <h2 id="steps">{brief.stepsTitle}</h2>
        {!topic && (
          <label className="goal no-print">I am <select value={goal} onChange={(e) => { onGoal(e.target.value as Goal); setChosen(true); }}>{(Object.keys(GOALS) as Goal[]).map((g) => <option key={g} value={g}>{GOALS[g].toLowerCase()}</option>)}</select></label>
        )}
        {!topic && <p className="print-only note">For somebody who is: {GOALS[goal].toLowerCase()}</p>}
        {brief.steps.length === 0 && <p>{topic ? 'We found no step the sources back up.' : 'Choose who you are to see what to do.'}</p>}
        <dl>{brief.steps.map((x) => <div key={x.label}><dt>{x.label}</dt><dd>{x.text}</dd></div>)}</dl>
        <p className="sr" role="status">{chosen ? `Steps updated for: ${GOALS[goal].toLowerCase()}` : ''}</p>
      </aside>}

      <div className="save no-print">
        <div className="acts">
          <button type="button" className="pri" onClick={() => void copy()}>{copied === 'yes' ? 'Copied' : 'Copy brief'}</button>
          <button type="button" className="sec" onClick={() => print()}>Save as PDF</button>
        </div>
        <p className="sr" role="status">{copied === 'yes' ? 'Brief copied.' : ''}</p>
        {copied === 'failed' && <p className="problem" role="alert">Your browser did not allow copying.</p>}
      </div>

      {!brief.study && live && !brief.person && study !== 'off' && <section className="study no-print" aria-label="Web research">
        {study === 'waiting' ? <p role="status">Reading the web for the last 12 months. It appears here in about a minute.</p>
          : <p role="status">{study === 'failed' ? 'The web research did not come through.' : 'This brief has no web research.'} <button type="button" className="lnk" onClick={onStudy}>{study === 'failed' ? 'Try again' : 'Research it now'}</button></p>}
      </section>}

      {newsLeads ? !brief.person && <News news={news} brief={brief} link={live} lead /> : (
        <section className="changes" aria-labelledby="changed">
          <h2 id="changed">Why we say this</h2>
          <ol data-n={Math.min(most, cards.length)}>{cards.slice(0, most).map((f) => <Change key={f.id} fact={f} topic={topic} fresh={before !== null && before.asked.has(f.by) && !before.seen.has(sameFact(f))} />)}</ol>
        </section>
      )}

      {(brief.sure || brief.signs.length > 0) && <section className="trust" aria-label="How far to trust this">
        {brief.sure && <div><h2>How sure we are</h2>
          <dl>{([['The facts', brief.sure.numbers], ['Our reading', brief.sure.ours]] as const).map(([label, g]) => <div key={label}><dt>{label}</dt><dd><strong className="strength">{g.word}</strong> {g.why[0].toUpperCase() + g.why.slice(1)}.</dd></div>)}</dl>
          {brief.sure.unknown && <p>{brief.sure.unknown}</p>}</div>}
        {brief.signs.length > 0 && <div><h2>Look again when</h2><ul className="lines">{brief.signs.map((x) => <li key={x.text}>{x.text}{x.url && <> <Source label="Source" url={x.url} /></>}</li>)}</ul></div>}
      </section>}

      {brief.web.length > 0 && <section className="changes web" aria-labelledby="web">
        <h2 id="web">What else is going on</h2>
        <p className="note">Found on the web and written by an AI. Open the source before you rely on it.</p>
        <ol data-n={Math.min(SHOWN, brief.web.length)}>{brief.web.slice(0, SHOWN).map((f) => <Change key={f.id} fact={f} topic={topic} fresh={false} />)}</ol>
      </section>}

      <section className="further" aria-label="More detail">
        {brief.tiles.length > 0 && <details className="numbers"><summary>Key numbers <span>{brief.tiles.length}</span></summary>
          <ul>{brief.tiles.map((t) => <li key={t.id}><h3>{t.label}</h3><p className="big">{t.value}</p>{t.before && <p className="was">{t.before}</p>}<p className="note">{t.period}</p></li>)}</ul></details>}
        {!newsLeads && !brief.person && brief.study !== 'leads' && <details><summary>Recent news {news.lines.length > 0 && <span>{news.lines.length}</span>}</summary><News news={news} brief={brief} link={live} folded /></details>}
        {brief.outlook && <details><summary>What {name} says comes next</summary>
          {brief.outlook.lines.map((x) => <blockquote key={x}>“{x}”</blockquote>)}
          <Source label="Results release" url={brief.outlook.url} date={brief.outlook.date} />
        </details>}
        {(brief.about || brief.filing || brief.study !== 'leads') && <details><summary>{topic ? 'What it is' : 'Who they are'}</summary>
          {brief.about ? <><p className={brief.about.text ? undefined : 'note'}>{brief.about.text ?? 'Wikipedia has a page, but its summary did not come through this time.'}</p><Source label="Wikipedia" url={brief.about.url} /></> : <p className="note">{record.evidence_mode === 'demo' ? (record.mission.target === EXAMPLE ? 'A made-up retailer, used to show what a brief looks like.' : 'Sample data has no description.') : brief.sources.failed.includes('WIKIMEDIA') ? 'Wikipedia did not answer this time.' : 'No Wikipedia page clearly matches this name.'}</p>}
          {brief.filing && <><p className="gap">Newest filing: {brief.filing.text}</p><Source label={brief.filing.source} url={brief.filing.url} date={brief.filing.date} /></>}
        </details>}
        {rest.length > 0 && <details><summary>More from the web <span>{rest.length}</span></summary><ul className="lines">{rest.map((f) => <li key={f.id}><p><strong>{f.title}.</strong> {f.detail}</p><Source label={f.source} url={f.url} date={f.published} />{f.also?.map((s) => <Source key={s.url} label={s.label} url={s.url} />)}</li>)}</ul></details>}
        {more.length > 0 && <details><summary>Also on record <span>{more.length}</span></summary><ul className="lines">{more.map((f) => <li key={f.id}><p><strong>{f.title}.</strong> {f.detail} {f.quote && !f.title.includes(f.quote) && `“${f.quote}”`}</p>{f.names && <Names fact={f} />}<Source label={f.source} url={f.url} date={f.published} /></li>)}</ul></details>}
        {brief.around.length > 0 && <details open={topic}><summary>{topic ? 'Conditions right now' : 'Their industry in the US'} <span>{brief.around.length}</span></summary><ul className="lines">{brief.around.map((l) => <li key={l.text}><p>{l.text}</p><Source label={l.source} url={l.url} date={l.date} /></li>)}</ul></details>}
        {brief.suppliers && (
          <details><summary>{brief.suppliers.title} <span>{brief.suppliers.rows.length}</span></summary>
            <p className="note">{brief.suppliers.note}</p>
            <ul className="bars">{brief.suppliers.rows.map((r) => <li key={r.name}><span>{r.name}{r.isNew && <em> new here</em>}</span><i style={{ width: `${(r.count / Math.max(20, ...brief.suppliers!.rows.map((x) => x.count))) * 100}%` }} /><b>{r.count}</b></li>)}</ul>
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
          <p className="note">Facts and figures are taken from these records and linked. The headline, “{brief.stepsTitle}” and the lines under each fact are our reading, made by fixed rules.{brief.study === 'leads' ? ' Here an AI wrote the headline, the steps and the findings, from the web pages linked.' : brief.study === 'adds' ? ' An AI wrote “What else is going on”, from the web pages linked.' : ''} They are not advice. The records were read on {shortDate(record.created_at)}.</p>
        </details>
        {earlier.length > 0 && <details className="no-print"><summary>Earlier briefs on {name} <span>{earlier.length}</span></summary><ul className="lines">{earlier.map((r) => <li key={r.run_id}><button type="button" className="lnk" onClick={() => onOpen(r)}>{shortDate(r.created_at)}: {buildBrief(r).headline}</button></li>)}</ul></details>}
      </section>

      <footer className="next no-print">
        {comparable && <form onSubmit={compare}><label htmlFor="compare">Put {name} next to</label><input id="compare" value={other} maxLength={120} autoComplete="off" placeholder="Another name" aria-invalid={compareProblem ? true : undefined} aria-describedby={compareProblem ? 'compare-problem' : undefined} onChange={(e) => setOther(e.target.value)} /><button className="sec" disabled={busy || !other.trim()}>{busy ? 'One moment' : 'Compare'}</button>
          {compareProblem && <p id="compare-problem" className="problem" role="alert">{compareProblem}</p>}</form>}
        {live && <p className="note">Looked up as {topic ? 'an industry or topic' : 'a company or organization'}. <button type="button" className="lnk" onClick={onRetype}>Look it up as {topic ? 'a company' : 'an industry or topic'} instead</button></p>}
        {live && <p className="note">Was this useful? <a className="lnk" href={`mailto:${CONTACT}?${new URLSearchParams({ subject: `Signal Engine: ${name}`, body: `Brief on ${name}, ${shortDate(record.created_at)}\nDid not answer: ${failed || 'nothing'}\n\nWhat would you do after reading this?\n\nWhat was wrong or missing?\n` }).toString().replaceAll('+', '%20')}`}>Tell us in an email</a></p>}
      </footer>
    </article>
  );
}
