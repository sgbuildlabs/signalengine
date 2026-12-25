import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem, HistoryPoint } from '@/lib/types/contracts';
import { resolveCompany, SEC_LIMIT, secHeaders } from './entity';
import { fetchJson, HttpError, type HttpOptions } from './http';
import {
  type Agent, AgentIssue, countMeasurement, DAY, describeError, evidence, type Measurement, MIN_HISTORY, output, startOfDay,
  trailingWindows,
} from './shared';

const submissionsSchema = z.object({
  name: z.string(),
  filings: z.object({
    recent: z.object({
      accessionNumber: z.array(z.string()), filingDate: z.array(z.string()), form: z.array(z.string()),
      primaryDocument: z.array(z.string()), items: z.array(z.string()).optional(),
    }),
    files: z.array(z.unknown()).optional(),
  }),
});
type Submissions = z.infer<typeof submissionsSchema>;

const conceptSchema = z.object({
  units: z.record(z.string(), z.array(z.object({
    start: z.string().optional(), end: z.string(), val: z.number(), filed: z.string(), form: z.string().optional(),
  }))),
});
export type Fact = { start?: string; end: string; val: number; filed: string };
export interface Quarter { start: number; end: number; value: number }

const EVENT_DAYS = 30;
const EVENT_HISTORY = 12;
const QUARTER_HISTORY = 12;
/** Newer than this or the company has stopped reporting the figure. */
const MAX_FACT_AGE_DAYS = 300;

// Companies switched tags with the 2018 revenue standard and banks use their own.
const REVENUE_TAGS = [
  'Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax',
  'SalesRevenueNet', 'RevenuesNetOfInterestExpense',
];

const days = (a: number, b: number) => Math.round((b - a) / DAY);
const isQuarter = (n: number) => n >= 80 && n <= 100;

/**
 * Discrete quarters, oldest first. Filings repeat periods (latest filing wins) and often report only
 * year-to-date totals, so a missing quarter is the difference between two totals that start together.
 */
export function toQuarters(facts: Fact[]): Quarter[] {
  const periods = new Map<string, Quarter & { filed: string }>();
  for (const f of facts) {
    const start = Date.parse(f.start ?? '');
    const end = Date.parse(f.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(f.val)) continue;
    const key = `${start}|${end}`;
    const known = periods.get(key);
    if (!known || f.filed >= known.filed) periods.set(key, { start, end, value: f.val, filed: f.filed });
  }
  const quarters = new Map<number, Quarter>();
  const byStart = new Map<number, Quarter[]>();
  for (const { start, end, value } of periods.values()) {
    if (isQuarter(days(start, end))) quarters.set(end, { start, end, value });
    byStart.set(start, [...(byStart.get(start) ?? []), { start, end, value }]);
  }
  for (const group of byStart.values()) {
    group.sort((a, b) => a.end - b.end);
    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1];
      const cur = group[i];
      if (isQuarter(days(prev.end, cur.end)) && days(cur.start, cur.end) <= 380 && !quarters.has(cur.end)) {
        quarters.set(cur.end, { start: prev.end + DAY, end: cur.end, value: cur.value - prev.value });
      }
    }
  }
  return [...quarters.values()].sort((a, b) => a.end - b.end);
}

const newestEnd = (quarters: Quarter[]) => quarters.at(-1)?.end ?? -Infinity;
/**
 * One revenue series from several tags: the tag with the newest quarter, extended with older quarters from
 * tags that report the same figures where they overlap. Tags that disagree measure something else.
 */
export function mergeTags(tags: Quarter[][]): Quarter[] {
  const [first = [], ...others] = tags.filter((t) => t.length > 0).sort((a, b) => newestEnd(b) - newestEnd(a));
  return others.reduce((merged, tag) => {
    const twin = (q: Quarter) => merged.find((m) => Math.abs(days(m.end, q.end)) <= 3);
    const shared = tag.filter(twin);
    const agree = shared.every((q) => Math.abs(twin(q)!.value - q.value) <= 0.01 * Math.abs(q.value));
    if (shared.length === 0 || !agree) return merged;
    return [...merged, ...tag.filter((q) => !twin(q))].sort((a, b) => a.end - b.end);
  }, first);
}

/** Unbroken run of quarters ending with the newest. */
function consecutive<T extends { end: number }>(quarters: T[]): T[] {
  let from = quarters.length - 1;
  while (from > 0 && isQuarter(days(quarters[from - 1].end, quarters[from].end))) from--;
  return quarters.slice(Math.max(0, from));
}

export function yearOnYear(quarters: Quarter[]): Array<{ end: number; value: number }> {
  return consecutive(quarters.flatMap((q) => {
    const prior = quarters.find((p) => days(p.end, q.end) >= 350 && days(p.end, q.end) <= 380);
    return prior && prior.value > 0 ? [{ end: q.end, value: (q.value / prior.value - 1) * 100 }] : [];
  }));
}
export function marginSeries(revenue: Quarter[], income: Quarter[]): Array<{ end: number; value: number }> {
  return consecutive(income.flatMap((q) => {
    const r = revenue.find((x) => Math.abs(days(x.end, q.end)) <= 3);
    return r && r.value > 0 ? [{ end: q.end, value: (q.value / r.value) * 100 }] : [];
  }));
}

function quarterly(type: string, points: Array<{ end: number; value: number }>, now: Date, url: string): Measurement | null {
  const last = points.at(-1);
  if (!last || points.length <= MIN_HISTORY || days(last.end, Number(now)) > MAX_FACT_AGE_DAYS) return null;
  const history: HistoryPoint[] = points.slice(-1 - QUARTER_HISTORY, -1).map((p) => ({ ts: new Date(p.end).toISOString(), value: p.value }));
  return { type, value: last.value, timestamp: new Date(last.end).toISOString(), windowDays: 91, history, url };
}

const EVENT_LABELS: Record<string, string> = {
  '1.01': 'Material agreement signed', '1.02': 'Material agreement ended', '1.03': 'Bankruptcy or receivership', '1.05': 'Cybersecurity incident',
  '2.01': 'Acquisition or disposal completed', '2.02': 'Results announced', '2.03': 'New financial obligation', '2.05': 'Restructuring or exit costs',
  '2.06': 'Material impairment', '4.01': 'Change of auditor', '5.01': 'Change in control', '5.02': 'Leadership or board change',
  '5.07': 'Shareholder vote', '7.01': 'Disclosure to investors', '8.01': 'Other event',
};
const FORM_LABELS: Record<string, string> = { '10-K': 'Annual report', '10-Q': 'Quarterly report', '20-F': 'Annual report', '6-K': 'Company announcement', '8-K': 'Company announcement' };

const PERIODIC = new Set(['10-K', '10-Q', '20-F']);
/** Company announcements on form 6-K are worth reading but no signal is computed from them. */
const supportedBy = (form: string) => (PERIODIC.has(form) ? ['revenue_growth', 'operating_margin'] : form === '8-K' ? ['material_events'] : []);

function filingEvidence(cik: string, s: Submissions): EvidenceItem[] {
  const r = s.filings.recent;
  const listed = r.form.map((form, i) => ({ form, i })).filter(({ form }) => FORM_LABELS[form]);
  const kept = listed.slice(0, 5);
  // A run of announcements must not push out the report behind the revenue figures.
  const report = listed.find(({ form }) => PERIODIC.has(form));
  if (report && !kept.includes(report)) kept[kept.length - 1] = report;
  return kept.map(({ form, i }) => {
    const accession = r.accessionNumber[i];
    const label = (r.items?.[i] ?? '').split(',').map((c) => EVENT_LABELS[c.trim()]).find(Boolean) ?? FORM_LABELS[form];
    const url = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/\D/g, '')}/${encodeURIComponent(r.primaryDocument[i] ?? '')}`;
    return evidence('EDGAR', accession, `${s.name}: ${label} (${form})`, url, r.filingDate[i] ?? null, supportedBy(form));
  });
}

function materialEvents(s: Submissions, now: Date, url: string, errors: string[]): Measurement | null {
  const dates = s.filings.recent.filingDate.map((d) => Date.parse(d));
  // Older filings live in separate files, so windows before the oldest one listed here are unknown, not zero.
  // A complete list starts with registration papers, months before the company owes any 8-K.
  const reporting = dates.filter((_, i) => ['8-K', '10-Q', '10-K'].includes(s.filings.recent.form[i]));
  const oldest = Math.min(...(s.filings.files?.length ? dates : reporting));
  const windows = trailingWindows(startOfDay(now), EVENT_DAYS, EVENT_HISTORY).filter((w) => w.start >= oldest);
  if (windows.length <= MIN_HISTORY) {
    errors.push('incomplete: too little filing history');
    return null;
  }
  const events = dates.filter((_, i) => s.filings.recent.form[i] === '8-K');
  const counts = windows.map((w) => events.filter((d) => d >= w.start && d < w.end).length);
  return countMeasurement('material_events', windows, counts, EVENT_DAYS, url);
}

export const edgar: Agent = async (ctx) => {
  if (!isCompany(ctx.mission.target_type)) throw new AgentIssue('not_applicable', 'filings exist for companies only');
  const headers = secHeaders();
  if (!headers) throw new AgentIssue('not_connected', 'SEC_USER_AGENT is not set');
  const cik = ctx.entity.cik ?? (await resolveCompany(ctx.entity.name, ctx.http, ctx.signal))?.cik;
  if (!cik || !/^\d{10}$/.test(cik)) throw new AgentIssue('not_listed', 'no confident match among SEC registrants');

  const opts: HttpOptions = { source: 'EDGAR', ttlSeconds: 6 * 3600, limit: SEC_LIMIT, headers, signal: ctx.signal };
  /** A company that never used a tag gets a 404. */
  const concept = async (tag: string): Promise<Quarter[]> => {
    try {
      const { units } = await fetchJson(ctx.http, `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/us-gaap/${tag}.json`, conceptSchema, opts);
      return toQuarters(units.USD ?? []);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return [];
      throw e;
    }
  };
  const [filings, revenues, income] = await Promise.allSettled([
    fetchJson(ctx.http, `https://data.sec.gov/submissions/CIK${cik}.json`, submissionsSchema, opts),
    Promise.all(REVENUE_TAGS.map(concept)),
    concept('OperatingIncomeLoss'),
  ]);
  if (filings.status === 'rejected' && revenues.status === 'rejected') throw filings.reason;

  const page = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}`;
  const errors: string[] = [];
  const found: Array<Measurement | null> = [];
  if (filings.status === 'fulfilled') found.push(materialEvents(filings.value, ctx.now, page, errors));
  else errors.push(describeError(filings.reason).text);

  if (revenues.status === 'fulfilled') {
    const revenue = mergeTags(revenues.value);
    const growth = quarterly('revenue_growth', yearOnYear(revenue), ctx.now, page);
    if (!growth) errors.push('incomplete: no usable quarterly revenue');
    found.push(growth);
    if (income.status === 'fulfilled') {
      const margin = quarterly('operating_margin', marginSeries(revenue, income.value), ctx.now, page);
      if (!margin) errors.push('incomplete: no usable quarterly operating income');
      found.push(margin);
    }
  } else errors.push(describeError(revenues.reason).text);
  if (income.status === 'rejected') errors.push(describeError(income.reason).text);

  const items = filings.status === 'fulfilled' ? filingEvidence(cik, filings.value) : [];
  const examined = (filings.status === 'fulfilled' ? filings.value.filings.recent.form.length : 0)
    + (revenues.status === 'fulfilled' ? revenues.value.flat().length : 0);
  return output(ctx, found.filter((m) => m !== null), items, errors, examined);
};
