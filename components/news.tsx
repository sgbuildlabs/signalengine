import { useEffect, useState } from 'react';
import { articlesSchema, type Headline, headlinesUrl, pickHeadlines } from '@/lib/agents/headlines';
import { getHeadlines } from '@/lib/client/api';
import type { Brief, Line } from '@/lib/readout/brief';
import { Source } from './parts';

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');
const toLine = (h: Headline): Line => ({ text: h.title, source: host(h.url), url: h.url, date: h.date });

/** The news service allows any page to ask directly, and answers people's own addresses more readily than a hosted server's. */
async function askGdelt(name: string, topic: boolean, signal: AbortSignal): Promise<Headline[]> {
  const url = headlinesUrl(name);
  if (!url) return [];
  const { articles = [] } = articlesSchema.parse(await (await fetch(url, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' })).json());
  return pickHeadlines(articles, name, !topic);
}

export interface NewsState { lines: Line[]; waiting: boolean; /** Currents asks to be named next to its headlines. */ credit: boolean }
/** Headlines saved with the brief, or else fetched now: by our server first, then by this browser. Failing is quiet, because the search link always works. */
export function useNews(brief: Brief, live: boolean): NewsState {
  const { name, topic, news } = brief;
  const [found, setFound] = useState<NewsState | null>(null);
  // Discussion links stand in for news on topics; real headlines are better when they can be had.
  const complete = news.some((l) => l.source !== 'Hacker News');
  const standIn = news.length > 0;
  useEffect(() => {
    setFound(null);
    if (!live || complete) return;
    const leaving = new AbortController();
    const signal = AbortSignal.any([leaving.signal, AbortSignal.timeout(30_000)]);
    const show = (headlines: Headline[], credit: boolean) => { if (!leaving.signal.aborted) setFound({ lines: headlines.map(toLine), waiting: false, credit }); };
    void (async () => {
      const ours = await getHeadlines(name, topic, signal).catch(() => []);
      if (ours.length > 0) return show(ours, true);
      show(standIn || leaving.signal.aborted ? [] : await askGdelt(name, topic, signal).catch(() => []), false);
    })();
    return () => leaving.abort();
  }, [name, topic, live, complete, standIn]);
  if (found && found.lines.length > 0) return found;
  return { lines: news, waiting: live && !found && news.length === 0, credit: false };
}

export function News({ news, brief, link }: { news: NewsState; brief: Brief; link: boolean }) {
  const { lines, waiting, credit } = news;
  return (
    <section className="news" aria-labelledby="news">
      <h2 id="news">Recent news</h2>
      {lines.length > 0 ? <ul className="lines">{lines.map((l) => <li key={l.url + l.text}><p>{l.text}</p><Source label={l.source} url={l.url} date={l.date} /></li>)}</ul>
        : <p className="note" role="status">{waiting ? 'Looking for headlines…' : 'No headlines came through this time.'}</p>}
      {credit && <p className="note"><a href="https://currentsapi.services" target="_blank" rel="noopener noreferrer">Powered by Currents News API<span className="sr"> (opens in a new tab)</span></a></p>}
      {link && <a className="lnk no-print" href={brief.newsUrl} target="_blank" rel="noopener noreferrer">Search news on {brief.name}<span className="sr"> (opens in a new tab)</span></a>}
    </section>
  );
}
