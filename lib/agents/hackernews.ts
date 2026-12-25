import { z } from 'zod';
import type { EvidenceItem } from '@/lib/types/contracts';
import { fetchJson, type HttpOptions } from './http';
import {
  type Agent, countMeasurement, countWindows, describeError, evidence, output, quoted, startOfDay, trailingWindows, type Window, windowDays,
} from './shared';

const searchSchema = z.object({
  nbHits: z.number().int().nonnegative(),
  hits: z.array(z.object({ objectID: z.string(), title: z.string().nullish(), created_at: z.string().nullish() })),
});
const HISTORY = 8;

/** Hiring talk is dominated by a thread posted on the first weekday of the month; by the 8th it has settled. */
const SETTLED_DATE = 8;
/** Complete months from the 8th to the 8th, so every window holds exactly one hiring thread whatever today's date is. */
export function monthWindows(today: number, history: number): Window[] {
  const d = new Date(today);
  const newest = d.getUTCMonth() - (d.getUTCDate() < SETTLED_DATE ? 1 : 0);
  const back = (months: number) => Date.UTC(d.getUTCFullYear(), newest - months, SETTLED_DATE);
  return Array.from({ length: history + 1 }, (_, i) => ({ start: back(i + 1), end: back(i) }));
}

export const hackernews: Agent = async (ctx) => {
  const today = startOfDay(ctx.now);
  const days = windowDays(ctx.mission.horizon_days);
  const opts: HttpOptions = { source: 'HACKERNEWS', ttlSeconds: 12 * 3600, limit: { max: 120, windowSeconds: 60 }, signal: ctx.signal };
  const term = quoted(ctx.entity.name);
  const hiringQuery = `${term} hiring`;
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
          evidence('HACKERNEWS', h.objectID, h.title!, `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}`, h.created_at ?? null, ['community_discussion']));
      }
      return r.nbHits;
    }),
    countWindows(months, async (w) => (await search(hiringQuery, 'comment', 'comment_text', w, 0)).nbHits),
  ]);
  if (stories.status === 'rejected' && hiring.status === 'rejected') throw stories.reason;

  const errors: string[] = [];
  const found = [];
  let examined = 0;
  /** The same search on the public site, for the period behind the number. */
  const page = (q: string, type: string, w: Window) =>
    `https://hn.algolia.com/?${new URLSearchParams({ q, type, dateRange: 'custom', dateStart: String(w.start / 1000), dateEnd: String(w.end / 1000) })}`;
  for (const [result, type, spans, length, url] of [
    [stories, 'community_discussion', windows, days, page(term, 'story', windows[0])],
    [hiring, 'hiring_mentions', months, 30, page(hiringQuery, 'comment', months[0])],
  ] as const) {
    if (result.status === 'rejected') { errors.push(describeError(result.reason).text); continue; }
    if (result.value.issue) errors.push(result.value.issue);
    examined += result.value.counts.reduce((a, b) => a + b, 0);
    found.push(countMeasurement(type, spans, result.value.counts, length, url));
  }
  return output(ctx, found.filter((m) => m !== null), items, errors, examined);
};
