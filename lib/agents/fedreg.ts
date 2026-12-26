import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem } from '@/lib/types/contracts';
import { recordName } from './entity';
import { fetchJson } from './http';
import {
  type Agent, aboutTarget, coreName, countMeasurement, countWindows, DAY, evidence, isoDate, output, quoted, safeUrl, startOfDay, trailingWindows, windowDays,
} from './shared';

// `results` is left out when the count is zero.
const documentsSchema = z.object({
  count: z.number().int().nonnegative(),
  results: z.array(z.object({
    document_number: z.string(), title: z.string(), abstract: z.string().nullish(), type: z.string().nullish(), html_url: z.string(), publication_date: z.string().nullish(),
  })).optional(),
});
type Doc = NonNullable<z.infer<typeof documentsSchema>['results']>[number];
const HISTORY = 8;
/** The most one request may return. */
const PAGE = 1000;

export const fedreg: Agent = async (ctx) => {
  const days = windowDays(ctx.mission.horizon_days);
  const windows = trailingWindows(startOfDay(ctx.now), days, HISTORY);
  const company = isCompany(ctx.mission.target_type);
  const name = recordName(ctx.entity);
  const term = quoted(company ? coreName(name) : name);
  const found: Doc[][] = [];
  let cut = false;
  const { counts: answered, issue } = await countWindows(windows, async (w, i) => {
    const params = new URLSearchParams({
      'conditions[term]': term,
      'conditions[publication_date][gte]': isoDate(w.start), 'conditions[publication_date][lte]': isoDate(w.end - DAY),
      per_page: String(PAGE), order: 'relevance',
    });
    for (const f of ['document_number', 'title', 'abstract', 'type', 'html_url', 'publication_date']) params.append('fields[]', f);
    const { count, results = [] } = await fetchJson(ctx.http, `https://www.federalregister.gov/api/v1/documents.json?${params}`, documentsSchema,
      { source: 'FEDREG', ttlSeconds: 12 * 3600, limit: { max: 60, windowSeconds: 60 }, signal: ctx.signal });
    cut ||= count > results.length;
    found[i] = results;
    return results.length;
  });
  // The search covers full texts, where a name is mostly a footnote or a dial-in instruction. Title and summary say what a document is about.
  const docs = found.slice(0, answered.length);
  const about = aboutTarget(name, company, docs.flat().map((d) => `${d.title}\n${d.abstract ?? ''}`));
  const relevant = docs.map((list, w) => {
    const offset = docs.slice(0, w).reduce((n, l) => n + l.length, 0);
    return list.filter((_, i) => about[offset + i]);
  });
  const counts = relevant.map((list) => list.length);
  const items: EvidenceItem[] = relevant[0].slice(0, 5).flatMap((d) => {
    const url = safeUrl(d.html_url);
    return url ? [evidence('FEDREG', d.document_number, d.type ? `${d.type}: ${d.title}` : d.title, url, d.publication_date ?? null)] : [];
  });
  const page = `https://www.federalregister.gov/documents/search?${new URLSearchParams({ 'conditions[term]': term })}`;
  const m = countMeasurement('regulatory_activity', windows, counts, days, page);
  const errors = [...(issue ? [issue] : []), ...(cut ? ['incomplete: more documents than one request returns, counts may be low'] : [])];
  return output(ctx, m ? [m] : [], items, errors, about.length);
};
