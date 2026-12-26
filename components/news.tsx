import { useEffect, useState } from 'react';
import { articlesSchema, headlinesUrl, pickHeadlines } from '@/lib/agents/headlines';
import type { Brief, Line } from '@/lib/readout/brief';
import { Source } from './parts';

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** Headlines saved with the brief, or else asked for by this browser. Asking ends quietly: the search link always works. */
export function useNews(brief: Brief, live: boolean): { lines: Line[]; waiting: boolean } {
  const [lines, setLines] = useState<Line[]>(brief.news);
  const [waiting, setWaiting] = useState(live && brief.news.length === 0);
  const { name, topic } = brief;
  const saved = brief.news.length;
  useEffect(() => {
    const url = headlinesUrl(name);
    if (!live || saved > 0 || !url) { setWaiting(false); return; }
    let gone = false;
    // The service can take long to answer. A reader has moved on by then.
    fetch(url, { signal: AbortSignal.timeout(20_000), referrerPolicy: 'no-referrer', credentials: 'omit' }).then((r) => r.json()).then((body: unknown) => {
      const { articles = [] } = articlesSchema.parse(body);
      if (!gone) setLines(pickHeadlines(articles, name, !topic).map((h) => ({ text: h.title, source: host(h.url), url: h.url, date: h.date })));
    }).catch(() => undefined).finally(() => { if (!gone) setWaiting(false); });
    return () => { gone = true; };
  }, [name, topic, live, saved]);
  return { lines, waiting };
}

export function News({ lines, waiting, brief, link }: { lines: Line[]; waiting: boolean; brief: Brief; link: boolean }) {
  return (
    <section className="news" aria-labelledby="news">
      <h2 id="news">Recent news</h2>
      {lines.length > 0 ? <ul className="lines">{lines.map((l) => <li key={l.url + l.text}><p>{l.text}</p><Source label={l.source} url={l.url} date={l.date} /></li>)}</ul>
        : <p className="note" role="status">{waiting ? 'Looking for headlines…' : 'No headlines came through this time.'}</p>}
      {link && <a className="lnk no-print" href={brief.newsUrl} target="_blank" rel="noopener noreferrer">Search news on {brief.name}<span className="sr"> (opens in a new tab)</span></a>}
    </section>
  );
}
