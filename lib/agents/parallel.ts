import { z } from 'zod';
import { type Headline, newsPhrase, rankHeadlines, shortName } from './headlines';
import { fetchJson, type HttpClient } from './http';
import { phrase, plain } from './text';

const URL_SEARCH = 'https://api.parallel.ai/v1/search';
const newsSchema = z.object({ results: z.array(z.object({ url: z.string(), title: z.string().nullish(), publish_date: z.string().nullish(), excerpts: z.array(z.string()).nullish() })) });
/** Ten results are in the price of a request. Ten more would cost ten times as much as asking again. */
const MOST = 10;
/** With fewer good stories than this, a second request is made. There is never a third. */
const ENOUGH = 3;
const DAY = 86_400_000;

export interface Question { objective: string; search_queries: string[] }

/** What to ask, or null when the name is too short to search for. */
export function newsQuestion(name: string, company: boolean, everyday = false, ticker?: string, short?: string, again = false): Question | null {
  const clean = (s: string) => phrase(s).replace(/[^\p{L}\p{N}&'’.-]+/gu, ' ').trim().slice(0, 120).trim();
  const words = clean(company ? newsPhrase(name, ticker) : name);
  if (words.length < 2) return null;
  // Papers write "Chipotle". The full name stays in the objective, so the search knows which one is meant.
  const called = company && short ? clean(short) : words;
  const avoid = 'Prefer articles in English by established newspapers, news agencies and trade press with named editors. Not aggregators, machine-written sites, share tips, stock quote pages, market research adverts, shopping offers or encyclopedia pages.';
  return company
    ? {
      objective: `Find the latest news reports about the company ${words}${ticker ? ` (${clean(ticker)})` : ''}: results, deals, jobs, leadership, products, prices, lawsuits. ${avoid}`,
      // "Target" alone brings back price targets and sales targets.
      search_queries: everyday ? [`${called} CEO company news`, `${called} stores earnings shares`] : [`${called} company news`, again ? `${called} lawsuit funding leadership change` : `${called} announces deal jobs results`],
    }
    : { objective: `Find the latest news reports about ${words} and what it means for businesses. ${avoid}`, search_queries: [`${words} industry news`, `${words} companies new rules prices`] };
}

/** Page titles end with the site's name in many ways: "... — CX Today", "... · Infercline". The address tells when it is one. */
export function withoutSite(title: string, url: string): string {
  const plainLetters = (s: string) => plain(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const [, start, end] = /^(.{12,}\S)\s+[|–—·•:-]\s+([^|–—·•]{2,40})$/u.exec(title) ?? [];
  if (!start || !URL.canParse(url)) return title;
  const host = new URL(url).hostname.replace(/^www\./, '');
  const site = plainLetters(end);
  return site.length > 1 && (plainLetters(host).startsWith(site) || site.startsWith(plainLetters(host.replace(/\.[^.]+$/, '')))) ? start : title;
}

/**
 * Recent headlines from Parallel, or null when no key is set. The past week is asked for first, and the past month when that
 * gives too little. Nothing is kept: its terms do not allow one person's results to be stored and shown to another.
 */
export async function parallelHeadlines(name: string, company: boolean, http: HttpClient, signal?: AbortSignal, ticker?: string, now = Date.now()): Promise<Headline[] | null> {
  const key = process.env.PARALLEL_API_KEY?.trim();
  if (!key) return null;
  const ask = async (question: Question | null, days: number) => {
    if (!question) return [];
    const after_date = new Date(now - days * DAY).toISOString().slice(0, 10);
    const { results } = await fetchJson(http, URL_SEARCH, newsSchema, {
      source: 'PARALLEL', method: 'POST', ttlSeconds: 0, signal, timeoutMs: 8_000, retries: 0,
      headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...question, mode: 'fast', max_chars_total: 5_000, advanced_settings: { max_results: MOST, source_policy: { after_date } } }),
    });
    // This searches the whole web, not only the press. A page without a date is a home page or a profile, not news.
    return results.flatMap((r) => {
      const date = r.publish_date?.slice(0, 10) ?? '';
      if (!r.title || !/^\d{4}-\d\d-\d\d$/.test(date) || date < after_date) return [];
      return [{ title: withoutSite(r.title, r.url), url: r.url, description: r.excerpts?.[0]?.slice(0, 400), seendate: `${date.replaceAll('-', '')}000000` }];
    });
  };
  const first = await ask(newsQuestion(name, company, false, ticker), 7);
  const picked = rankHeadlines(first, name, company, { ticker, pressFirst: true });
  if (picked.good >= ENOUGH) return picked.headlines;
  // Many English papers drop the accents. What the first request found is still worth showing when the second fails.
  const more = await ask(newsQuestion(plain(name), company, picked.everyday, ticker, shortName(plain(name)), true), 30).catch(() => []);
  return rankHeadlines([...first, ...more], name, company, { ticker, pressFirst: true }).headlines;
}
