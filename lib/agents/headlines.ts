import { z } from 'zod';
import { aboutTarget, coreName, phrase, safeUrl } from './text';

/**
 * News headlines from GDELT. It allows one question every six seconds per address, and a hosted server shares its address with
 * strangers. The service lets any web page ask directly, so the reader's own browser asks when the server got no answer.
 */
// GDELT answers {} when nothing matches.
export const articlesSchema = z.object({
  articles: z.array(z.object({ url: z.string(), title: z.string(), seendate: z.string().optional() })).optional(),
});
type Article = NonNullable<z.infer<typeof articlesSchema>['articles']>[number];
export interface Headline { title: string; url: string; date: string | null }

const NEWS_DAYS = 30;
const MAX_HEADLINES = 5;
/** Offers to shoppers, not news about the seller. A plain "deal" may be a merger, and "Black Friday sales" may be results. */
const SHOPPING = /(?<!\w)(?:on sale (?:for|now|at)|save (?:up to )?(?:[$£€]\s?\d|\d+%)|(?:up to )?\d+% off\b(?! (?:its|their|the|high|peak|record))|[$£€]\d+ off|(?:boxing day|black friday|cyber monday|prime day|christmas|holiday) deals?|best [\w\s'’-]{0,30}deals|(?:promo|discount|coupon) codes?)/i;

/** "20261210T000000Z" or "20261210000000" -> epoch ms */
export function parseGdeltDate(s: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?(\d{2})?Z?$/.exec(s);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) : NaN;
}

/** Letters, digits and hyphens only: colons, brackets and signs are query operators. Single words must stay unquoted. */
export function gdeltQuery(name: string): string | null {
  const words = phrase(name).replace(/[^\p{L}\p{N}-]+/gu, ' ').replace(/(^|\s)-+|-+(?=\s|$)/g, '$1').trim().replace(/\s+/g, ' ');
  if (words.length < 2) return null;
  return /[\s-]/.test(words) || /^(or|and|not)$/i.test(words) ? `"${words}"` : words;
}

/** null when the name is too short to search for. */
export function headlinesUrl(name: string): string | null {
  const query = gdeltQuery(coreName(name));
  return query && `https://api.gdeltproject.org/api/v2/doc/doc?${new URLSearchParams({ query: `${query} sourcelang:english`, format: 'json', mode: 'artlist', timespan: `${NEWS_DAYS}d`, maxrecords: '50', sort: 'hybridrel' })}`;
}

export function pickHeadlines(articles: Article[], name: string, company: boolean): Headline[] {
  // A long article mentions many names in passing. The headline says what it is about.
  const about = aboutTarget(name, company, articles.map((a) => a.title));
  const seen = new Set<string>();
  return articles.filter((a, i) => about[i] && !(company && SHOPPING.test(a.title))).flatMap((a) => {
    const url = safeUrl(a.url);
    const title = a.title.replace(/\s+([.,:;!?'’%])/g, '$1').replace(/\s+[|–-]\s+[^|–-]{2,40}$/, '').trim();
    // The same story runs in many papers under one headline.
    const key = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').slice(0, 60);
    if (!url || !title || seen.has(key)) return [];
    seen.add(key);
    const at = parseGdeltDate(a.seendate ?? '');
    return [{ title, url, date: Number.isFinite(at) ? new Date(at).toISOString() : null }];
  }).slice(0, MAX_HEADLINES);
}
