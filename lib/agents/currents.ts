import { z } from 'zod';
import { type Headline, newsPhrase, rankHeadlines } from './headlines';
import { fetchJson, type HttpClient } from './http';
import { phrase, plain } from './text';

const HOST = 'https://api.currentsapi.services';
const newsSchema = z.object({ status: z.literal('ok'), news: z.array(z.object({ title: z.string(), url: z.string(), published: z.string().nullish(), description: z.string().nullish() })) });
/** The most one request returns on the free plan. */
const PAGE = 20;
/** With fewer good stories than this, a second request is made. The free plan allows 250 a day, so there is never a third. */
const ENOUGH = 3;

const COMPANY_PHRASES = ['Corp', 'Inc', 'CEO', 'stock', 'shares', 'stores', 'earnings'];

/** Quoted, so that AND, OR, NOT and brackets inside a name stay plain words. */
export function currentsUrl(name: string, company: boolean, filter: { category?: string } = {}, everyday = false, ticker?: string): string | null {
  const words = phrase(company ? newsPhrase(name, ticker) : name).replace(/[^\p{L}\p{N}&'’.-]+/gu, ' ').trim();
  if (words.length < 2) return null;
  // "Target" alone brings back price targets and sales targets.
  const query = everyday ? COMPANY_PHRASES.map((p) => `"${words} ${p}"`).join(' OR ') : `"${words}"`;
  return `${HOST}/v2/search?${new URLSearchParams({ query, language: 'en', page_size: String(PAGE), ...filter })}`;
}

/**
 * Headlines of the past week from Currents, or null when no key is set. Business stories are asked for first, because product,
 * shopping and local stories outnumber them. When too few are good, the second question is wider, or narrower for a name that
 * the first reply showed to be an everyday word.
 * The free plan does not include keeping headlines, so nothing is cached or saved.
 */
export async function currentsHeadlines(name: string, company: boolean, http: HttpClient, signal?: AbortSignal, ticker?: string): Promise<Headline[] | null> {
  const key = process.env.CURRENTS_API_KEY?.trim();
  if (!key) return null;
  const ask = async (url: string | null) => {
    if (!url) return [];
    const { news } = await fetchJson(http, url, newsSchema, { source: 'CURRENTS', ttlSeconds: 0, headers: { Authorization: `Bearer ${key}` }, signal, timeoutMs: 8_000, retries: 0 });
    // "2026-03-24 12:05:00 +0000", always UTC.
    return news.map((n) => ({ title: n.title, url: n.url, description: n.description, seendate: (n.published ?? '').replace(/\D/g, '').slice(0, 14) }));
  };
  const first = await ask(currentsUrl(name, company, { category: 'economy_business_finance' }, false, ticker));
  const picked = rankHeadlines(first, name, company, { ticker });
  if (picked.good >= ENOUGH) return picked.headlines;
  // Many English papers drop the accents. What the first request found is still worth showing when the second fails.
  const more = await ask(currentsUrl(plain(name), company, {}, picked.everyday, ticker)).catch(() => []);
  return rankHeadlines([...first, ...more], name, company, { ticker }).headlines;
}
