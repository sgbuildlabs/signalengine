import { useEffect, useState } from 'react';
import { articlesSchema, type Headline, headlinesUrl, pickHeadlines } from '@/lib/agents/headlines';
import { getHeadlines } from '@/lib/client/api';
import type { Brief, Line } from '@/lib/readout/brief';
import { Source } from './parts';

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');
const toLine = (h: Headline): Line => ({ text: h.title, source: host(h.url), url: h.url, date: h.date });

/** The news service allows any page to ask directly, and answers people's own addresses more readily than a hosted server's. */
async function askGdelt(name: string, topic: boolean, signal: AbortSignal, ticker?: string): Promise<Headline[]> {
  const url = headlinesUrl(name, ticker);
  if (!url) throw new Error('name too short to search for');
  const { articles = [] } = articlesSchema.parse(await (await fetch(url, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' })).json());
  return pickHeadlines(articles, name, !topic, { ticker });
}

export interface NewsState { lines: Line[]; waiting: boolean; /** The headlines came through our server, from Parallel. */ ours: boolean; /** false when no news service replied, which is not the same as finding nothing. */ answered: boolean; /** GDELT replied, to our server or to this browser. */ gdelt: boolean; again(): void }
type Found = Omit<NewsState, 'again'>;
/** Headlines saved with the brief, or else fetched now: by our server first, then by this browser. The search link always works. */
export function useNews(brief: Brief, live: boolean): NewsState {
  const { name, topic, news, ticker } = brief;
  const [found, setFound] = useState<Found | null>(null);
  const [attempt, setAttempt] = useState(0);
  const again = () => setAttempt((n) => n + 1);
  // Discussion links stand in for news on topics; real headlines are better when they can be had.
  const complete = news.some((l) => l.source !== 'Hacker News');
  useEffect(() => {
    setFound(null);
    if (!live || complete) return;
    const leaving = new AbortController();
    // Not AbortSignal.any: browsers from before 2024 lack it, and a missing function would take the whole page down.
    const { signal } = leaving;
    const slow = setTimeout(() => leaving.abort(), 30_000);
    let left = false;
    const show = (headlines: Headline[], ours: boolean, answered: boolean, gdelt = false) => { if (!left) setFound({ lines: headlines.map(toLine), waiting: false, ours, answered, gdelt }); };
    void (async () => {
      const reply = await getHeadlines(name, topic, signal, ticker).catch(() => ({ headlines: [], answered: false }));
      if (reply.headlines.length > 0) return show(reply.headlines, true, true);
      // A second service may take long. What the brief already has can be read meanwhile.
      if (!left) setFound({ lines: [], waiting: news.length === 0, ours: false, answered: reply.answered, gdelt: false });
      const theirs = leaving.signal.aborted ? null : await askGdelt(name, topic, signal, ticker ?? undefined).catch(() => null);
      show(theirs ?? [], false, reply.answered || theirs !== null, theirs !== null);
    })();
    return () => { left = true; clearTimeout(slow); leaving.abort(); };
  }, [name, topic, ticker, live, complete, news.length, attempt]);
  if (found && found.lines.length > 0) return { ...found, again };
  // Discussion links are not shown first and then swapped. They wait for the news service, except in a copy or on paper.
  const waiting = live && !complete && (found?.waiting ?? true);
  return { lines: news, waiting, ours: false, answered: found?.answered ?? true, gdelt: found?.gdelt ?? false, again };
}

export function News({ news, brief, link, lead = false, folded = false }: { news: NewsState; brief: Brief; link: boolean; /** The page has no facts from records, so news comes first. */ lead?: boolean; /** It stands under a heading already. */ folded?: boolean }) {
  const { lines, waiting, answered } = news;
  return (
    <section className={lead ? 'news lead' : 'news'} aria-label="Recent news">
      {!folded && <h2>Recent news</h2>}
      {waiting && lines.length > 0 && <p className="note no-print" role="status">Looking for headlines…</p>}
      {lines.length > 0 ? <ul className={waiting ? 'lines print-only' : 'lines'}>{lines.map((l) => <li key={l.url + l.text}><p>{l.text}</p><Source label={l.source} url={l.url} date={l.date} /></li>)}</ul>
        : <p className="note" role="status">{waiting ? 'Looking for headlines…' : answered ? `We found no recent headlines that are clearly about ${brief.name.replace(/\.$/, '')}.` : 'The news service did not answer.'} {!waiting && !answered && <button type="button" className="lnk no-print" onClick={news.again}>Try again</button>}</p>}
      {link && <a className="lnk no-print" href={brief.newsUrl} target="_blank" rel="noopener noreferrer">Search news on {brief.name}<span className="sr"> (opens in a new tab)</span></a>}
    </section>
  );
}
