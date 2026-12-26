import { z } from 'zod';
import { type Headline, pickHeadlines } from './headlines';
import { fetchJson, type HttpClient } from './http';
import { coreName, phrase } from './text';

const HOST = 'https://api.currentsapi.services';
const newsSchema = z.object({ status: z.literal('ok'), news: z.array(z.object({ title: z.string(), url: z.string(), published: z.string().nullish() })) });
/** The most one request returns on the free plan. */
const PAGE = 20;
/** Below this, a second request is made. The free plan allows 250 a day, so there is never a third. */
const ENOUGH = 3;

/** Quoted, so that AND, OR, NOT and brackets inside a name stay plain words. */
export function currentsUrl(name: string, company: boolean, filter: { category?: string; page_number?: string } = {}): string | null {
  const words = phrase(company ? coreName(name) : name).replace(/[^\p{L}\p{N}&'’.-]+/gu, ' ').trim();
  if (words.length < 2) return null;
  return `${HOST}/v2/search?${new URLSearchParams({ query: `"${words}"`, language: 'en', page_size: String(PAGE), ...filter })}`;
}

/**
 * Headlines of the past week from Currents, or null when no key is set. For a company, business stories come first and others only
 * fill up to ENOUGH, because product and shopping stories outnumber them for well-known brands.
 * The free plan does not include keeping headlines, so nothing is cached or saved.
 */
export async function currentsHeadlines(name: string, company: boolean, http: HttpClient, signal?: AbortSignal): Promise<Headline[] | null> {
  const key = process.env.CURRENTS_API_KEY?.trim();
  if (!key) return null;
  const ask = async (filter: Parameters<typeof currentsUrl>[2]) => {
    const url = currentsUrl(name, company, filter);
    if (!url) return [];
    const { news } = await fetchJson(http, url, newsSchema, { source: 'CURRENTS', ttlSeconds: 0, headers: { Authorization: `Bearer ${key}` }, signal, timeoutMs: 8_000, retries: 0 });
    // "2026-03-24 12:05:00 +0000", always UTC.
    return news.map((n) => ({ title: n.title, url: n.url, seendate: (n.published ?? '').replace(/\D/g, '').slice(0, 14) }));
  };
  const first = await ask(company ? { category: 'economy_business_finance' } : {});
  const picked = pickHeadlines(first, name, company);
  if (picked.length >= ENOUGH || (!company && first.length < PAGE)) return picked;
  // What the first request found is still worth showing when the second fails.
  const more = await ask(company ? {} : { page_number: '2' }).catch(() => []);
  const all = pickHeadlines([...first, ...more], name, company);
  return company ? all.slice(0, ENOUGH) : all;
}
