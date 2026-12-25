import { z } from 'zod';
import type { EvidenceItem } from '@/lib/types/contracts';
import { fetchJson } from './http';
import { type Agent, countMeasurement, countWindows, DAY, evidence, isoDate, output, quoted, safeUrl, startOfDay, trailingWindows, windowDays } from './shared';

// `results` is left out when the count is zero.
const documentsSchema = z.object({
  count: z.number().int().nonnegative(),
  results: z.array(z.object({
    document_number: z.string(), title: z.string(), type: z.string().nullish(), html_url: z.string(), publication_date: z.string().nullish(),
  })).optional(),
});
const HISTORY = 8;

export const fedreg: Agent = async (ctx) => {
  const days = windowDays(ctx.mission.horizon_days);
  const windows = trailingWindows(startOfDay(ctx.now), days, HISTORY);
  let items: EvidenceItem[] = [];
  const { counts, issue } = await countWindows(windows, async (w, i) => {
    const params = new URLSearchParams({
      'conditions[term]': quoted(ctx.entity.name),
      'conditions[publication_date][gte]': isoDate(w.start), 'conditions[publication_date][lte]': isoDate(w.end - DAY),
      per_page: i === 0 ? '5' : '1', order: 'relevance',
    });
    for (const f of ['document_number', 'title', 'type', 'html_url', 'publication_date']) params.append('fields[]', f);
    const r = await fetchJson(ctx.http, `https://www.federalregister.gov/api/v1/documents.json?${params}`, documentsSchema,
      { source: 'FEDREG', ttlSeconds: 12 * 3600, limit: { max: 60, windowSeconds: 60 }, signal: ctx.signal });
    if (i === 0) {
      items = (r.results ?? []).flatMap((d) => {
        const url = safeUrl(d.html_url);
        return url ? [evidence('FEDREG', d.document_number, d.type ? `${d.type}: ${d.title}` : d.title, url, d.publication_date ?? null)] : [];
      });
    }
    return r.count;
  });
  const page = `https://www.federalregister.gov/documents/search?${new URLSearchParams({ 'conditions[term]': quoted(ctx.entity.name) })}`;
  const m = countMeasurement('regulatory_activity', windows, counts, days, page);
  return output(ctx, m ? [m] : [], items, issue ? [issue] : [], counts.reduce((a, b) => a + b, 0));
};
