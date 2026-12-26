import { z } from 'zod';
import { type Headline, pickHeadlines } from './headlines';
import { fetchJson, type HttpClient } from './http';
import { coreName, phrase } from './text';

const HOST = 'https://api.currentsapi.services';
const newsSchema = z.object({ status: z.literal('ok'), news: z.array(z.object({ title: z.string(), url: z.string(), published: z.string().nullish() })) });
/** The most one request returns on the free plan. */
const PAGE = 20;
/** The free plan allows 250 requests a day, so a second page is asked for only when the first says too little. */
const MAX_PAGES = 2;
const ENOUGH = 3;

/** Quoted, so that AND, OR, NOT and brackets inside a name stay plain words. */
export function currentsUrl(name: string, company: boolean, page = 1): string | null {
  const words = phrase(company ? coreName(name) : name).replace(/[^\p{L}\p{N}&'’.-]+/gu, ' ').trim();
  if (words.length < 2) return null;
  return `${HOST}/v2/search?${new URLSearchParams({ query: `"${words}"`, language: 'en', page_size: String(PAGE), page_number: String(page) })}`;
}

/** Headlines of the past week from Currents, or null when no key is set. The free plan does not include keeping them, so nothing is cached or saved. */
export async function currentsHeadlines(name: string, company: boolean, http: HttpClient, signal?: AbortSignal): Promise<Headline[] | null> {
  const key = process.env.CURRENTS_API_KEY?.trim();
  if (!key) return null;
  const articles: Array<{ title: string; url: string; seendate: string }> = [];
  let picked: Headline[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = currentsUrl(name, company, page);
    if (!url) return [];
    let news;
    try {
      ({ news } = await fetchJson(http, url, newsSchema, { source: 'CURRENTS', ttlSeconds: 0, headers: { Authorization: `Bearer ${key}` }, signal, timeoutMs: 8_000, retries: 0 }));
    } catch (e) {
      // A first page that worked is still worth showing.
      if (page > 1) return picked;
      throw e;
    }
    // "2026-03-24 12:05:00 +0000", always UTC.
    articles.push(...news.map((n) => ({ title: n.title, url: n.url, seendate: (n.published ?? '').replace(/\D/g, '').slice(0, 14) })));
    picked = pickHeadlines(articles, name, company);
    if (picked.length >= ENOUGH || news.length < PAGE) break;
  }
  return picked;
}
