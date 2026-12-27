import { z } from 'zod';
import { type Headline, newsPhrase, rankHeadlines, shortName } from './headlines';
import { fetchJson, type HttpClient } from './http';
import { phrase, plain } from './text';

const URL_SEARCH = 'https://api.tavily.com/search';
const newsSchema = z.object({ results: z.array(z.object({ title: z.string(), url: z.string(), published_date: z.string().nullish(), content: z.string().nullish() })) });
/** The most one request returns. It costs one credit however many come back. */
const MOST = 20;
/** Share tips, automatic stock notes and paid market reports. Without them the places go to the press. */
const NOT_ASKED = ['247wallst.com', 'fool.com', 'simplywall.st', 'gurufocus.com', 'zacks.com', 'tipranks.com', 'moomoo.com', 'marketbeat.com', 'openpr.com', 'arizton.com'];
/** With fewer good stories than this, a second request is made. The free plan has 1,000 credits a month, so there is never a third. */
const ENOUGH = 3;
/** A company named twice in one day is asked about once. The service's terms allow this. */
const KEEP_SECONDS = 6 * 3600;

/** What to ask, or null when the name is too short to search for. The quoted part must appear on the page as written. */
export function newsQuery(name: string, company: boolean, everyday = false, ticker?: string, short?: string): string | null {
  const clean = (s: string) => phrase(s).replace(/[^\p{L}\p{N}&'’.-]+/gu, ' ').trim();
  const words = clean(company ? newsPhrase(name, ticker) : name);
  if (words.length < 2) return null;
  // Papers write "Chipotle". The rest of the name still steers the search.
  if (company && short) return `"${clean(short)}" ${words.slice(clean(short).length).trim()} company news`;
  // "Target" alone brings back price targets and sales targets.
  return company ? `"${words}" company ${everyday ? 'CEO earnings shares stores ' : ''}news` : `"${words}" industry news`;
}

/** GDELT's way of writing a time, which the headline rules read: 20261224100000. */
const stamp = (date?: string | null) => {
  const at = Date.parse(date ?? '');
  return Number.isNaN(at) ? '' : new Date(at).toISOString().replace(/\D/g, '').slice(0, 14);
};

/**
 * Recent headlines from Tavily, or null when no key is set. The past week is asked for first, and the past month when that
 * gives too little.
 */
export async function tavilyHeadlines(name: string, company: boolean, http: HttpClient, signal?: AbortSignal, ticker?: string): Promise<Headline[] | null> {
  const key = process.env.TAVILY_API_KEY?.trim();
  if (!key) return null;
  const ask = async (query: string | null, time_range: 'week' | 'month', exact_match = true) => {
    if (!query) return [];
    const { results } = await fetchJson(http, URL_SEARCH, newsSchema, {
      source: 'TAVILY', method: 'POST', ttlSeconds: KEEP_SECONDS, signal, timeoutMs: 8_000, retries: 0,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, topic: 'news', time_range, max_results: MOST, search_depth: 'basic', chunks_per_source: 1, exact_match, filter_by_published_date: true, language: 'en', filter_by_language: true, exclude_domains: NOT_ASKED }),
    });
    return results.map((r) => ({ title: r.title, url: r.url, description: r.content, seendate: stamp(r.published_date) }));
  };
  const first = await ask(newsQuery(name, company, false, ticker), 'week');
  const picked = rankHeadlines(first, name, company, { ticker });
  if (picked.good >= ENOUGH) return picked.headlines;
  // Many English papers drop the accents. What the first request found is still worth showing when the second fails.
  // A theme goes by several names, and the headline rules still ask for it.
  const more = await ask(newsQuery(plain(name), company, picked.everyday, ticker, shortName(plain(name))), 'month', company).catch(() => []);
  return rankHeadlines([...first, ...more], name, company, { ticker }).headlines;
}
