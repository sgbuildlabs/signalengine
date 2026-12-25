import { z } from 'zod';
import type { EvidenceItem } from '@/lib/types/contracts';
import { fetchJson, type HttpOptions } from './http';
import {
  type Agent, countMeasurement, countWindows, DAY, describeError, evidence, output, phrase, quoted, startOfDay, trailingWindows, type Window, windowDays,
} from './shared';

const searchSchema = z.object({
  nbHits: z.number().int().nonnegative(),
  hits: z.array(z.object({ objectID: z.string(), title: z.string().nullish(), created_at: z.string().nullish() })),
});
const HISTORY = 8;

/**
 * Month-long windows ending today. Hiring talk is dominated by a thread posted once a month, so shorter
 * or fixed 30-day windows would swing on whether they happen to contain it.
 */
export function monthWindows(today: number, history: number): Window[] {
  const d = new Date(today);
  const back = (months: number) => {
    const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months, 1));
    const lastDate = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return first.setUTCDate(Math.min(d.getUTCDate(), lastDate));
  };
  return Array.from({ length: history + 1 }, (_, i) => ({ start: back(i + 1), end: back(i) }));
}

export const hackernews: Agent = async (ctx) => {
  const today = startOfDay(ctx.now);
  const days = windowDays(ctx.mission.horizon_days);
  const opts: HttpOptions = { source: 'HACKERNEWS', ttlSeconds: 12 * 3600, limit: { max: 120, windowSeconds: 60 }, signal: ctx.signal };
  const term = quoted(ctx.entity.name);
  const search = (query: string, tags: string, field: string, w: Window, hits: number) =>
    fetchJson(ctx.http, `https://hn.algolia.com/api/v1/search?${new URLSearchParams({
      query, tags, restrictSearchableAttributes: field, advancedSyntax: 'true', typoTolerance: 'false', hitsPerPage: String(hits),
      numericFilters: `created_at_i>=${w.start / 1000},created_at_i<${w.end / 1000}`,
    })}`, searchSchema, opts);

  let items: EvidenceItem[] = [];
  const windows = trailingWindows(today, days, HISTORY);
  const months = monthWindows(today, HISTORY);
  const [stories, hiring] = await Promise.allSettled([
    countWindows(windows, async (w, i) => {
      const r = await search(term, 'story', 'title', w, i === 0 ? 5 : 0);
      if (i === 0) {
        items = r.hits.filter((h) => h.title).map((h) =>
          evidence('HACKERNEWS', h.objectID, h.title!, `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}`, h.created_at ?? null));
      }
      return r.nbHits;
    }),
    countWindows(months, async (w) => (await search(`${term} hiring`, 'comment', 'comment_text', w, 0)).nbHits),
  ]);
  if (stories.status === 'rejected' && hiring.status === 'rejected') throw stories.reason;

  const errors: string[] = [];
  const found = [];
  let examined = 0;
  const page = `https://hn.algolia.com/?${new URLSearchParams({ q: phrase(ctx.entity.name), dateRange: 'custom', dateStart: String((today - days * DAY) / 1000), dateEnd: String(today / 1000) })}`;
  for (const [result, type, spans, length] of [
    [stories, 'community_discussion', windows, days], [hiring, 'hiring_mentions', months, 30],
  ] as const) {
    if (result.status === 'rejected') { errors.push(describeError(result.reason).text); continue; }
    if (result.value.issue) errors.push(result.value.issue);
    examined += result.value.counts.reduce((a, b) => a + b, 0);
    found.push(countMeasurement(type, spans, result.value.counts, length, page));
  }
  return output(ctx, found.filter((m) => m !== null), items, errors, examined);
};
