import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem, PublicRecord } from '@/lib/types/contracts';
import { recordName } from './entity';
import { htmlToText, MAX_SAID, sentences, shorten } from './filing-text';
import { fetchJson } from './http';
import { fullDay } from './sec-search';
import {
  type Agent, aboutTarget, coreName, countMeasurement, countWindows, DAY, describeError, evidence, isoDate, output, quoted, safeUrl, startOfDay, trailingWindows, windowDays,
} from './shared';
import { namePattern, plain } from './text';

// `results` is left out when the count is zero.
const documentsSchema = z.object({
  count: z.number().int().nonnegative(),
  results: z.array(z.object({
    document_number: z.string(), title: z.string(), abstract: z.string().nullish(), type: z.string().nullish(), html_url: z.string(), publication_date: z.string().nullish(),
    comments_close_on: z.string().nullish(), effective_on: z.string().nullish(), agency_names: z.array(z.string().nullable()).nullish(), action: z.string().nullish(),
  })).optional(),
});
type Doc = NonNullable<z.infer<typeof documentsSchema>['results']>[number];
const HISTORY = 8;
/** The most one request may return. */
const PAGE = 1000;

const MAX_DATED = 4;
const FIELDS = ['document_number', 'title', 'abstract', 'type', 'html_url', 'publication_date', 'comments_close_on', 'effective_on', 'agency_names', 'action'];

const BODY = '(?:Agency|Administration|Bureau|Commission|Office|Board|Committee|Council|Center|Directorate|Division|Laborator(?:y|ies))';
/** "Cybersecurity and Infrastructure Security Agency" is who writes, not what about. */
function withoutBodies(text: string, topic: string): string {
  return text.replace(new RegExp(`\\b(?:Office|Bureau|Division|Center) (?:of|for) (?:the )?(?=${topic})`, 'gi'), '#').replace(new RegExp(`(?:#|\\b)${topic}(?:[ ,]+(?:and|of|for|the|\\p{Lu}[\\p{L}-]*)){0,5}[ ,]+${BODY}\\b`, 'giu'), ' ').replace(new RegExp(`#${topic}`, 'gi'), ' ');
}
/** Stock exchanges file these by the dozen, whatever they are about. */
const EXCHANGE_FILING = /^Self-Regulatory Organizations;/i;
/** The subject is in the title, or the summary comes back to it. Twice in one sentence is a passing remark: the title of a report on oil rigs. */
export function isAboutTopic(name: string, title: string, abstract: string | null | undefined): boolean {
  const pattern = namePattern(name, false);
  if (!pattern || EXCHANGE_FILING.test(title)) return false;
  const names = (s: string) => withoutBodies(plain(s), pattern.source).search(pattern) >= 0;
  return names(title) || sentences((abstract ?? '').replace(/\s+/g, ' ')).filter(names).length >= 2;
}

/** What a document does comes with one of these; sentences before it give the history. */
const DOES = /\b(?:propos|amend|establish|requir|seek|issu|extend|revis|adopt|finaliz|announc|request|updat|implement|clarif|remov|rescind|delay|withdraw|modif|invit|solicit|set)(?:e|es|ed|s|ing|al|ment|ies|ying)?\b/i;
/** Makes no sense without the sentence before it, or was cut at "(Pub. L. 117-169)". */
const isWhole = (s: string) => !/^(?:Specifically|Additionally|Further|Furthermore|Also|Moreover|In addition|These|Those|It|They|Such|However|Finally|Second|Third)\b/.test(s) && s.split('(').length === s.split(')').length;
function wordsOf(d: Doc): string[] {
  const all = sentences(htmlToText(d.abstract ?? '').replace(/\s+/g, ' ')).filter((s) => s.length >= 30 && isWhole(s));
  const short = all.filter((s) => s.length <= MAX_SAID);
  const pick = short.slice(0, 4).find((s) => DOES.test(s)) ?? short[0] ?? all[0];
  return pick ? [shorten(pick, MAX_SAID)] : [];
}
const isDay = (s: string | null | undefined): s is string => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '');
function dueOf(d: Doc, today: string): PublicRecord['due'] {
  if (d.type === 'Rule' && isDay(d.effective_on) && d.effective_on >= today) return { what: 'takes_effect', date: d.effective_on };
  return isDay(d.comments_close_on) && d.comments_close_on >= today ? { what: 'comments_close', date: d.comments_close_on } : undefined;
}
function toItem(d: Doc, today: string): EvidenceItem[] {
  const url = safeUrl(d.html_url);
  if (!url) return [];
  const due = dueOf(d, today);
  const label = due ? `${due.what === 'comments_close' ? 'Comments close' : 'Takes effect'} ${fullDay(due.date)}` : d.type;
  const published = isDay(d.publication_date) ? d.publication_date : null;
  const item = evidence('FEDREG', d.document_number, shorten(htmlToText(label ? `${label}: ${d.title}` : d.title), 180), url, d.publication_date ?? null);
  const words = wordsOf(d);
  if (!due && (words.length === 0 || !published)) return [item];
  // The most specific office comes last: "Agriculture Department", "Food and Nutrition Service".
  const names = [...new Set((d.agency_names ?? []).filter((n): n is string => !!n))].reverse().map((name) => ({ name }));
  return [{ ...item, record: { kind: 'rule_date', value: null, prior: null, unit: 'count', since: published ?? today, until: due?.date ?? published ?? today, ...(names.length > 0 && { names }), ...(words.length > 0 && { words }), ...(due && { due }) } }];
}

export const fedreg: Agent = async (ctx) => {
  const days = windowDays(ctx.mission.horizon_days);
  const windows = trailingWindows(startOfDay(ctx.now), days, HISTORY);
  const today = isoDate(startOfDay(ctx.now));
  const company = isCompany(ctx.mission.target_type);
  const name = recordName(ctx.entity);
  const term = quoted(company ? coreName(name) : name);
  const ask = async (conditions: Record<string, string>, perPage: number) => {
    const params = new URLSearchParams({ 'conditions[term]': term, ...conditions, per_page: String(perPage), order: 'relevance' });
    for (const f of FIELDS) params.append('fields[]', f);
    const { count, results = [] } = await fetchJson(ctx.http, `https://www.federalregister.gov/api/v1/documents.json?${params}`, documentsSchema,
      { source: 'FEDREG', ttlSeconds: 12 * 3600, limit: { max: 60, windowSeconds: 60 }, signal: ctx.signal });
    return { count, results };
  };
  // Days ahead are the reason to read a rule now, whenever it was published.
  const ahead = company ? Promise.resolve([]) : Promise.allSettled([
    ask({ 'conditions[type][]': 'PRORULE', 'conditions[comment_date][gte]': today }, 100),
    ask({ 'conditions[type][]': 'RULE', 'conditions[effective_date][gte]': today }, 100),
  ]);
  const found: Doc[][] = [];
  let cut = false;
  let broken: unknown = null;
  const { counts: answered, issue } = await countWindows(windows, async (w, i) => {
    const { count, results } = await ask({ 'conditions[publication_date][gte]': isoDate(w.start), 'conditions[publication_date][lte]': isoDate(w.end - DAY) }, PAGE);
    cut ||= count > results.length;
    found[i] = results;
    return results.length;
  }).catch((e: unknown) => { broken = e; return { counts: [] as number[], issue: null }; });
  // The search covers full texts, where a name is mostly a footnote or a dial-in instruction. Title and summary say what a document is about.
  const docs = found.slice(0, answered.length);
  const about = aboutTarget(name, company, docs.flat().map((d) => `${d.title}\n${d.abstract ?? ''}`));
  const relevant = docs.map((list, w) => {
    const offset = docs.slice(0, w).reduce((n, l) => n + l.length, 0);
    return list.filter((_, i) => about[offset + i]);
  });
  const counts = relevant.map((list) => list.length);
  const settled = await ahead;
  const dated = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value.results : []))
    .filter((d) => dueOf(d, today) && isAboutTopic(name, d.title, d.abstract))
    .sort((a, b) => dueOf(a, today)!.date.localeCompare(dueOf(b, today)!.date)).slice(0, MAX_DATED);
  // Without the counts there may still be a date worth knowing.
  if (broken && dated.length === 0) throw broken;
  const recent = (relevant[0] ?? []).filter((d) => company || isAboutTopic(name, d.title, d.abstract)).slice(0, 5);
  const items = [...new Map([...dated, ...recent].map((d) => [d.document_number, d])).values()].flatMap((d) => toItem(d, today));
  const page = `https://www.federalregister.gov/documents/search?${new URLSearchParams({ 'conditions[term]': term })}`;
  const m = counts.length > 0 ? countMeasurement('regulatory_activity', windows, counts, days, page) : null;
  const failed = settled.flatMap((r) => (r.status === 'rejected' ? [describeError(r.reason).text] : []));
  const errors = [...new Set([...(broken ? [describeError(broken).text] : []), ...(issue ? [issue] : []), ...failed, ...(cut ? ['incomplete: more documents than one request returns, counts may be low'] : [])])];
  return output(ctx, m ? [m] : [], items, errors, about.length);
};
