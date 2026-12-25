import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem, HistoryPoint } from '@/lib/types/contracts';
import { resolveCompany, SEC_LIMIT, secHeaders } from './entity';
import { fetchJson, HttpError, type HttpOptions } from './http';
import {
  type Agent, AgentIssue, countMeasurement, DAY, describeError, evidence, type Measurement, MIN_HISTORY, output, startOfDay,
  trailingWindows,
} from './shared';

const filingsSchema = z.object({
  accessionNumber: z.array(z.string()), filingDate: z.array(z.string()), form: z.array(z.string()),
  primaryDocument: z.array(z.string()), items: z.array(z.string()).optional(),
});
export const submissionsSchema = z.object({
  name: z.string(),
  /** Standard industrial classification, four digits. */
  sic: z.string().nullish(),
  filings: z.object({ recent: filingsSchema, files: z.array(z.object({ name: z.string(), filingTo: z.string().optional() })).optional() }),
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
/** Single kinds of announcement are rare, so they are counted over longer periods. */
const KIND_DAYS = 90;
const KIND_HISTORY = 8;
/** Older filings come in files of their own. Banks have hundreds, so only the newest are worth the wait. */
const MAX_OLDER_FILES = 2;
/** How recent an event must be to be pointed out by itself. */
const HIGHLIGHT_DAYS = 180;
const MAX_HIGHLIGHTS = 4;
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

/** Balance-sheet figures: one value per date, latest filing wins. */
export function toLevels(facts: Fact[]): Array<{ end: number; value: number }> {
  const byEnd = new Map<number, { end: number; value: number; filed: string }>();
  for (const f of facts) {
    const end = Date.parse(f.end);
    if (f.start || !Number.isFinite(end) || !Number.isFinite(f.val)) continue;
    const known = byEnd.get(end);
    if (!known || f.filed >= known.filed) byEnd.set(end, { end, value: f.val, filed: f.filed });
  }
  return [...byEnd.values()].map(({ end, value }) => ({ end, value })).sort((a, b) => a.end - b.end);
}

/** Totals of the last four quarters at each quarter end, which takes the seasons out. */
export function trailingYear(quarters: Quarter[]): Array<{ end: number; value: number }> {
  return quarters.flatMap((q, i) => {
    const year = quarters.slice(i - 3, i + 1);
    const whole = i >= 3 && year.every((x, k) => k === 0 || isQuarter(days(year[k - 1].end, x.end)));
    return whole ? [{ end: q.end, value: year.reduce((n, x) => n + x.value, 0) }] : [];
  });
}
/** A figure as a percentage of the past year's revenue. */
export function shareOfRevenue(figure: Array<{ end: number; value: number }>, revenue: Quarter[]): Array<{ end: number; value: number }> {
  const yearly = trailingYear(revenue);
  return consecutive(figure.flatMap((f) => {
    const r = yearly.find((x) => Math.abs(days(x.end, f.end)) <= 3);
    return r && r.value > 0 ? [{ end: f.end, value: (f.value / r.value) * 100 }] : [];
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
  '2.06': 'Material impairment', '4.01': 'Change of auditor', '4.02': 'Past accounts no longer reliable', '5.01': 'Change in control', '5.02': 'Leadership or board change',
  '5.07': 'Shareholder vote', '7.01': 'Disclosure to investors', '8.01': 'Other event',
};
const FORM_LABELS: Record<string, string> = { '10-K': 'Annual report', '10-Q': 'Quarterly report', '20-F': 'Annual report', '6-K': 'Company announcement', '8-K': 'Company announcement' };

const PERIODIC = new Set(['10-K', '10-Q', '20-F']);
/** Company announcements on form 6-K are worth reading but no signal is computed from them. */
const FINANCIALS = ['revenue_growth', 'operating_margin', 'rd_intensity', 'overhead_ratio', 'restructuring_cost', 'debt_level', 'cash_level'];
/** Kinds of announcement with a signal of their own, by 8-K item number. */
const KINDS: Record<string, string[]> = {
  leadership_changes: ['5.02', '5.01'], restructuring_events: ['2.05', '2.06'], deal_activity: ['1.01', '2.01'],
};
/** An agreement filed together with a new financial obligation is a loan or a bond, not a deal. */
const isKind = (kind: string, items: string[]) => KINDS[kind].some((c) => items.includes(c))
  && !(kind === 'deal_activity' && items.includes('2.03') && !items.includes('2.01'));
const supportedBy = (form: string, items: string[]) => (PERIODIC.has(form) ? FINANCIALS
  : form === '8-K' ? ['material_events', ...Object.keys(KINDS).filter((k) => isKind(k, items))] : []);
const itemsOf = (r: Submissions['filings']['recent'], i: number) => (r.items?.[i] ?? '').split(',').map((c) => c.trim()).filter(Boolean);

/** Events worth knowing before a meeting, most telling first, and what they can mean. */
const HIGHLIGHTS: Record<string, string> = {
  '1.03': 'Bankruptcy or receivership. Check your exposure before anything else.',
  '1.05': 'A cybersecurity incident it judged material. Security and resilience will be on the agenda.',
  '4.02': 'It said earlier accounts can no longer be relied on. Expect scrutiny of controls.',
  '5.01': 'Control of the company changed. Sponsors and priorities may change with it.',
  '2.05': 'A restructuring with material costs. Expect a savings target.',
  '2.06': 'A write-down of assets. Expect pressure on spending.',
  '2.01': 'It completed a purchase or sale of a business. Integration or separation work usually follows.',
  '5.02': 'An executive move, a board change or a pay decision. Open the filing to see which.',
  '4.01': 'It changed its auditor. Finance teams will be busy.',
};

function filingEvidence(cik: string, s: Submissions, now: Date): EvidenceItem[] {
  const r = s.filings.recent;
  const listed = r.form.map((form, i) => ({ form, i })).filter(({ form }) => FORM_LABELS[form]);
  const kept = listed.slice(0, 5);
  // A run of announcements must not push out the report behind the revenue figures.
  const report = listed.find(({ form }) => PERIODIC.has(form));
  if (report && !kept.includes(report)) kept[kept.length - 1] = report;
  // The latest event of each telling kind is worth a mention even when routine announcements have come since.
  const recent = listed.filter(({ form, i }) => form === '8-K' && Number(now) - Date.parse(r.filingDate[i]) <= HIGHLIGHT_DAYS * DAY);
  const highlights = new Map<number, string>();
  for (const code of Object.keys(HIGHLIGHTS)) {
    const event = recent.find(({ i }) => itemsOf(r, i).includes(code));
    if (event && highlights.size < MAX_HIGHLIGHTS && !highlights.has(event.i)) {
      highlights.set(event.i, code);
      if (!kept.some(({ i }) => i === event.i)) kept.push(event);
    }
  }
  return kept.sort((a, b) => a.i - b.i).map(({ form, i }) => {
    const accession = r.accessionNumber[i];
    const items = itemsOf(r, i);
    const code = highlights.get(i);
    const label = EVENT_LABELS[code ?? items.find((c) => EVENT_LABELS[c]) ?? ''] ?? FORM_LABELS[form];
    const url = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/\D/g, '')}/${encodeURIComponent(r.primaryDocument[i] ?? '')}`;
    return evidence('EDGAR', accession, `${s.name}: ${label} (${form})`, url, r.filingDate[i] ?? null, supportedBy(form, items), code && HIGHLIGHTS[code]);
  });
}

/** Adds older filings until the list is long enough for `since`, or gives up quietly: windows it cannot see are left out later. */
async function withOlderFilings(s: Submissions, since: number, load: (name: string) => Promise<Submissions['filings']['recent']>): Promise<Submissions> {
  let recent = s.filings.recent;
  let files = [...(s.filings.files ?? [])].filter((f) => f.filingTo).sort((a, b) => b.filingTo!.localeCompare(a.filingTo!));
  const known = s.filings.files?.length ?? 0;
  let n = 0;
  for (; n < MAX_OLDER_FILES && files.length && Math.min(...recent.filingDate.map((d) => Date.parse(d))) > since; n++) {
    const older = await load(files[0].name).catch(() => null);
    if (!older) break;
    files = files.slice(1);
    const pad = (r: typeof recent) => r.items ?? r.form.map(() => '');
    recent = {
      accessionNumber: [...recent.accessionNumber, ...older.accessionNumber], filingDate: [...recent.filingDate, ...older.filingDate],
      form: [...recent.form, ...older.form], primaryDocument: [...recent.primaryDocument, ...older.primaryDocument], items: [...pad(recent), ...pad(older)],
    };
  }
  return { ...s, filings: { recent, files: n === known ? [] : s.filings.files } };
}

/** All announcements, then each telling kind. `errors` hears only about the first: a short history shortens them all. */
function eventCounts(s: Submissions, now: Date, url: string, errors: string[]): Array<Measurement | null> {
  const r = s.filings.recent;
  const dates = r.filingDate.map((d) => Date.parse(d));
  // Older filings live in separate files, so windows before the oldest one listed here are unknown, not zero.
  // A complete list starts with registration papers, months before the company owes any 8-K.
  const reporting = dates.filter((_, i) => ['8-K', '10-Q', '10-K'].includes(r.form[i]));
  const oldest = (s.filings.files?.length ? dates : reporting).reduce((a, b) => Math.min(a, b), Infinity);
  const measure = (type: string, length: number, history: number, matches: (i: number) => boolean) => {
    const windows = trailingWindows(startOfDay(now), length, history).filter((w) => w.start >= oldest);
    if (windows.length <= MIN_HISTORY) return undefined;
    const events = dates.filter((_, i) => r.form[i] === '8-K' && matches(i));
    return countMeasurement(type, windows, windows.map((w) => events.filter((d) => d >= w.start && d < w.end).length), length, url);
  };
  const all = measure('material_events', EVENT_DAYS, EVENT_HISTORY, () => true);
  if (all === undefined) errors.push('incomplete: too little filing history');
  const kinds = Object.keys(KINDS).map((type) => measure(type, KIND_DAYS, KIND_HISTORY, (i) => isKind(type, itemsOf(r, i))));
  return [all, ...kinds].map((m) => m ?? null);
}

/** Figures many companies do not report. Leaving one out is ordinary, so only failed requests are mentioned. */
const FIGURES: Array<{ type: string; tags: string[]; level?: true }> = [
  { type: 'rd_intensity', tags: ['ResearchAndDevelopmentExpense'] },
  { type: 'overhead_ratio', tags: ['SellingGeneralAndAdministrativeExpense'] },
  { type: 'restructuring_cost', tags: ['RestructuringCharges'] },
  { type: 'debt_level', tags: ['LongTermDebtNoncurrent', 'LongTermDebt'], level: true },
  { type: 'cash_level', tags: ['CashAndCashEquivalentsAtCarryingValue'], level: true },
];

export const edgar: Agent = async (ctx) => {
  if (!isCompany(ctx.mission.target_type)) throw new AgentIssue('not_applicable', 'filings exist for companies only');
  const headers = secHeaders();
  if (!headers) throw new AgentIssue('not_connected', 'SEC_USER_AGENT is not set');
  const cik = ctx.entity.cik ?? (await resolveCompany(ctx.entity.name, ctx.http, ctx.signal))?.cik;
  if (!cik || !/^\d{10}$/.test(cik)) throw new AgentIssue('not_listed', 'no confident match among SEC registrants');

  const opts: HttpOptions = { source: 'EDGAR', ttlSeconds: 6 * 3600, limit: SEC_LIMIT, headers, signal: ctx.signal };
  /** A company that never used a tag gets a 404. */
  const facts = async (tag: string): Promise<Fact[]> => {
    try {
      const { units } = await fetchJson(ctx.http, `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/us-gaap/${tag}.json`, conceptSchema, { ...opts, missingTtlSeconds: 86_400 });
      return units.USD ?? [];
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return [];
      throw e;
    }
  };
  const concept = async (tag: string) => toQuarters(await facts(tag));
  const listing = async () => {
    const s = await fetchJson(ctx.http, `https://data.sec.gov/submissions/CIK${cik}.json`, submissionsSchema, opts);
    const since = startOfDay(ctx.now) - KIND_DAYS * (KIND_HISTORY + 1) * DAY;
    return withOlderFilings(s, since, (name) => fetchJson(ctx.http, `https://data.sec.gov/submissions/${encodeURIComponent(name)}`, filingsSchema, opts));
  };
  const [filings, revenues, income, figures] = await Promise.allSettled([
    listing(),
    Promise.all(REVENUE_TAGS.map(concept)),
    concept('OperatingIncomeLoss'),
    Promise.allSettled(FIGURES.map((f) => Promise.all(f.tags.map(facts)))),
  ]);
  if (filings.status === 'rejected' && revenues.status === 'rejected') throw filings.reason;

  const page = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}`;
  const errors: string[] = [];
  const found: Array<Measurement | null> = [];
  if (filings.status === 'fulfilled') found.push(...eventCounts(filings.value, ctx.now, page, errors));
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
    for (const [i, answer] of (figures.status === 'fulfilled' ? figures.value : []).entries()) {
      const { type, level } = FIGURES[i];
      if (answer.status === 'rejected') { errors.push(describeError(answer.reason).text); continue; }
      const series = answer.value.map((f) => shareOfRevenue(level ? toLevels(f) : trailingYear(toQuarters(f)), revenue));
      found.push(series.map((points) => quarterly(type, points, ctx.now, page)).find((m) => m !== null) ?? null);
    }
  } else errors.push(describeError(revenues.reason).text);
  if (income.status === 'rejected') errors.push(describeError(income.reason).text);

  const items = filings.status === 'fulfilled' ? filingEvidence(cik, filings.value, ctx.now) : [];
  const examined = (filings.status === 'fulfilled' ? filings.value.filings.recent.form.length : 0)
    + (revenues.status === 'fulfilled' ? revenues.value.flat().length : 0);
  return output(ctx, found.filter((m) => m !== null), items, errors, examined);
};
