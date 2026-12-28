import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem, Figure, HistoryPoint, OneOff } from '@/lib/types/contracts';
import { resolveCompany, SEC_LIMIT, secHeaders } from './entity';
import { htmlToText, itemQuote, pickRelease } from './filing-text';
import { fetchJson, type HttpClient, HttpError, type HttpOptions } from './http';
import { amountIn, readPlan, readRelease, type Release } from './release-text';
import { adjustedProfit, boughtInDivision, chooseParts, oneOffsIn, partNamed, partsInReport, trafficIn } from './report-facts';
import {
  type Agent, AgentIssue, countMeasurement, DAY, describeError, evidence, isoDate, type Measurement, MIN_HISTORY, output, startOfDay,
  trailingWindows,
} from './shared';

const filingsSchema = z.object({
  accessionNumber: z.array(z.string()), filingDate: z.array(z.string()), form: z.array(z.string()),
  primaryDocument: z.array(z.string()), items: z.array(z.string()).optional(), primaryDocDescription: z.array(z.string()).optional(),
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
    start: z.string().optional(), end: z.string(), val: z.number(), filed: z.string(), form: z.string().optional(), accn: z.string().optional(),
  }))),
});
export type Fact = { start?: string; end: string; val: number; filed: string; accn?: string };
export interface Quarter { start: number; end: number; value: number; /** Percent on a year earlier, both figures from the report that first gave this quarter. */ growth?: number }

const EVENT_DAYS = 30;
const EVENT_HISTORY = 12;
/** Single kinds of announcement are rare, so they are counted over longer periods. */
const KIND_DAYS = 90;
const KIND_HISTORY = 8;
/** Older filings come in files of their own. Banks have hundreds, so only the newest are worth the wait. */
const MAX_OLDER_FILES = 2;
/** How recent an event must be to be pointed out by itself. */
const HIGHLIGHT_DAYS = 180;
/** A purchase or a sale changes what is counted for a full year. */
const DEAL_DAYS = 365;
const MAX_DEALS = 2;
const MAX_HIGHLIGHTS = 6;
/** Filings about people come in bunches, and the one that matters is not always the newest. */
const MAX_LEADERSHIP = 3;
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
  // Later reports restate a year ago. Growth compares two figures from one report, or it mixes the old basis with the new.
  const byReport = new Map<string, Fact[]>();
  for (const f of facts) if (f.accn && f.start && isQuarter(days(Date.parse(f.start), Date.parse(f.end)))) byReport.set(f.accn, [...(byReport.get(f.accn) ?? []), f]);
  for (const report of [...byReport.values()].sort((a, b) => a[0].filed.localeCompare(b[0].filed))) {
    // Only for the quarter a report is about. A corrected report replaces the first one; next year's does not.
    const newest = report.reduce((max, f) => (f.end > max ? f.end : max), '');
    for (const f of report.filter((x) => x.end === newest)) {
      const q = quarters.get(Date.parse(f.end));
      const prior = report.find((p) => { const gap = days(Date.parse(p.end), Date.parse(f.end)); return gap >= 350 && gap <= 380; });
      if (q && prior && prior.val > 0) q.growth = (f.val / prior.val - 1) * 100;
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
    if (q.growth !== undefined) return [{ end: q.end, value: q.growth }];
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

/** Told to the SEC when a report will miss its deadline. */
const LATE: Record<string, string> = { 'NT 10-K': 'Annual report late', 'NT 10-Q': 'Quarterly report late' };
/** Enough to see the same season a year ago. */
const RESULTS_DATES = 5;
const SEASON_DAYS = 45;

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

const sentenceCase = (s: string) => (s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);

function filingEvidence(cik: string, s: Submissions, now: Date): EvidenceItem[] {
  const r = s.filings.recent;
  const listed = r.form.map((form, i) => ({ form, i })).filter(({ form }) => FORM_LABELS[form]);
  const kept = listed.slice(0, 5);
  // A run of announcements must not push out the report behind the revenue figures.
  const report = listed.find(({ form }) => PERIODIC.has(form));
  if (report && !kept.includes(report)) kept[kept.length - 1] = report;
  // The latest event of each telling kind is worth a mention even when routine announcements have come since.
  const lately = (i: number, limit = HIGHLIGHT_DAYS) => Number(now) - Date.parse(r.filingDate[i]) <= limit * DAY;
  const recent = listed.filter(({ form, i }) => form === '8-K' && lately(i));
  const highlights = new Map<number, string>();
  for (const code of Object.keys(HIGHLIGHTS)) {
    const from = code === '2.01' ? listed.filter(({ form, i }) => form === '8-K' && lately(i, DEAL_DAYS)) : recent;
    for (const event of from.filter(({ i }) => itemsOf(r, i).includes(code)).slice(0, code === '5.02' ? MAX_LEADERSHIP : code === '2.01' ? MAX_DEALS : 1)) {
      if (highlights.size >= MAX_HIGHLIGHTS || highlights.has(event.i)) continue;
      highlights.set(event.i, code);
      if (!kept.some(({ i }) => i === event.i)) kept.push(event);
    }
  }
  // Sales figures come from quarterly reports, which trail the results announcement by weeks.
  const results = recent.find(({ i }) => itemsOf(r, i).includes('2.02'));
  if (results && !kept.includes(results)) kept.push(results);
  const urlOf = (i: number) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${r.accessionNumber[i].replace(/\D/g, '')}/${encodeURIComponent(r.primaryDocument[i] ?? '')}`;
  // Some announce their figures weeks before the full results, or correct them. Only the last filing of a season counts, or a quarter would be counted twice.
  const results_dates = r.form.flatMap((form, i) => (form === '8-K' && itemsOf(r, i).includes('2.02') ? [r.filingDate[i]] : [])).sort().reverse()
    .reduce<string[]>((kept, d) => (kept.length && days(Date.parse(d), Date.parse(kept.at(-1)!)) < SEASON_DAYS ? kept : [...kept, d]), []).slice(0, RESULTS_DATES);
  const filed = kept.sort((a, b) => a.i - b.i).flatMap(({ form, i }): EvidenceItem[] => {
    const accession = r.accessionNumber[i];
    const items = itemsOf(r, i);
    const code = highlights.get(i);
    // Foreign companies describe their announcements in a free field: "RESULTS ANNOUNCEMENT" beats "6-K".
    const described = form === '6-K' ? (r.primaryDocDescription?.[i] ?? '').replace(/\s+/g, ' ').trim() : '';
    const label = EVENT_LABELS[code ?? items.find((c) => EVENT_LABELS[c]) ?? '']
      ?? (described.length > 6 && !/^(?:form )?6-?k|\.htm|exhibit/i.test(described) ? sentenceCase(described) : FORM_LABELS[form]);
    const item = (id: string, title: string, event?: string): EvidenceItem => ({
      ...evidence('EDGAR', id, `${s.name}: ${title} (${form})`, urlOf(i), r.filingDate[i] ?? null, supportedBy(form, items), code && event === code ? HIGHLIGHTS[code] : undefined),
      ...(event && { event }), ...(event === '2.02' && { results_dates }),
    });
    // Results often come with news of a new chief or a restructuring in the same filing. Neither may hide the other.
    const both = code && results?.i === i ? [item(`${accession}-results`, EVENT_LABELS['2.02'], '2.02')] : [];
    return [item(accession, label, code ?? (form === '8-K' && items.includes('2.02') ? '2.02' : undefined)), ...both];
  });
  const late = r.form.findIndex((form, i) => LATE[form] !== undefined && lately(i));
  return late < 0 ? filed : [...filed, {
    ...evidence('EDGAR', r.accessionNumber[late], `${s.name}: ${LATE[r.form[late]]} (${r.form[late]})`, urlOf(late), r.filingDate[late], [],
      'It told the SEC that a report would miss its deadline. Ask what is holding it up.'), event: 'NT',
  }];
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
      primaryDocDescription: [...(recent.primaryDocDescription ?? recent.form.map(() => '')), ...(older.primaryDocDescription ?? older.form.map(() => ''))],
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

// ---------- Reading what was announced ----------
/** Opening more would take longer than the extra detail is worth. */
const MAX_QUOTED = MAX_HIGHLIGHTS;
const QUOTED_EVENTS = new Set(['1.03', '1.05', '2.01', '2.05', '2.06', '4.02', '5.01', '5.02']);

/** Adds the company's own words to the events. An announcement that cannot be read keeps its label and link. */
async function withQuotes(items: EvidenceItem[], text: (url: string, keep: boolean) => Promise<string>, quarters: Quarter[], name: string, onStatement?: (s: NonNullable<Release['statement']>, published: number) => void, profit?: { value: number; prior: number } | null): Promise<EvidenceItem[]> {
  const telling = items.filter((e) => e.event && QUOTED_EVENTS.has(e.event)).slice(0, MAX_QUOTED);
  return Promise.all(items.map(async (e): Promise<EvidenceItem> => {
    try {
      if (telling.includes(e)) {
        const filing = htmlToText(await text(e.url, true));
        const quote = itemQuote(filing, e.event!);
        const said = e.event === '2.05' ? readPlan(filing) : [];
        return { ...e, ...(quote && { quote }), ...(said.length > 0 && { said }) };
      }
      if (e.event !== '2.02') return e;
      const at = e.url.lastIndexOf('/') + 1;
      const folder = e.url.slice(0, at);
      const listing = z.object({ directory: z.object({ item: z.array(z.object({ name: z.string() })) }) }).parse(JSON.parse(await text(`${folder}index.json`, true)));
      const file = pickRelease(listing.directory.item.map((f) => f.name), decodeURIComponent(e.url.slice(at)));
      if (!file) return e;
      const words = htmlToText(await text(folder + encodeURIComponent(file), false));
      const { sales, said, statement } = readRelease(words, name);
      const published = Date.parse(e.published_at ?? '');
      // A total that cannot be this company's quarter means the release was misread, so none of it is used.
      if (sales && !plausible(sales.value ?? amountIn(sales.quote), quarters.at(-1)?.value ?? null)) return e;
      if (statement) onStatement?.(statement, published);
      const [traffic, oneOffs, adjusted] = [trafficIn(words), oneOffsIn(words).filter((o) => o.on === 'profit'), profit ? adjustedProfit(words, profit.value, profit.prior) : null];
      if (!sales && said.length === 0 && !traffic) return e;
      const read = { ...e, url: folder + encodeURIComponent(file), ...(said.length > 0 && { said }), ...(traffic && { traffic }), ...(oneOffs.length > 0 && { one_offs: oneOffs }), ...(adjusted && { adjusted }) };
      if (!sales) return read;
      const value = sales.value ?? amountIn(sales.quote);
      const change = sales.yearly || matchesYearAgo(value, sales.change, published, quarters) ? sales.change : filedChange(value, published, quarters);
      const figure: Figure = { kind: 'sales', value: sales.value, prior: null, change, currency: /€/.test(sales.quote) ? 'EUR' : /£/.test(sales.quote) ? 'GBP' : 'USD', period: 'quarter', end: null };
      return { ...read, quote: sales.quote, ...(change !== null && { figure }) };
    } catch { return e; }
  }));
}
/** The total in a release should be near the last quarter we know. A division or a full year is not. */
const plausible = (value: number | null, latest: number | null): boolean => value === null || latest === null || (value > latest * 0.5 && value < latest * 2);
/** "Increased 3 percent" does not say since when. It counts as a year only if the filed figure from a year ago agrees. */
function matchesYearAgo(value: number | null, change: number | null, published: number, quarters: Quarter[]): boolean {
  const before = quarters.find((q) => { const n = days(q.end, published) - 365; return n >= 0 && n <= 80; });
  return change !== null && value !== null && !!before && Math.abs((value / before.value - 1) * 100 - change) <= 1.5;
}
/** Some releases give the total and no change. Once the same quarter is in a filed report, that has it. */
function filedChange(value: number | null, published: number, quarters: Quarter[]): number | null {
  const q = quarters.find((x) => { const n = days(x.end, published); return n >= 0 && n <= 80; });
  if (!q || value === null || Math.abs(value / q.value - 1) > 0.006) return null;
  const change = yearOnYear(quarters).find((x) => x.end === q.end)?.value;
  return change === undefined ? null : Math.round(change * 10) / 10;
}

const PRETAX_TAGS = ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'];
/** A yearly report is the latest word until the next one. */
const MAX_YEAR_AGE_DAYS = 550;
const pairOfQuarters = (quarters: Quarter[]) => {
  const last = quarters.at(-1);
  const prior = last && quarters.find((q) => isYear(days(q.end, last.end)));
  return last && prior ? { value: last.value, prior: prior.value, end: last.end } : null;
};
const isYear = (n: number) => n >= 350 && n <= 380;
/** The latest full year and the one before, preferring the pair a single filing reported: later ones restate. */
export function yearPair(facts: Fact[]): { value: number; prior: number; end: number; oneReport?: boolean } | null {
  const spans = facts.filter((f) => f.start && isYear(days(Date.parse(f.start), Date.parse(f.end)))).sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
  const last = spans[0];
  if (!last) return null;
  const earlier = spans.filter((f) => isYear(days(Date.parse(f.end), Date.parse(last.end))));
  const prior = earlier.find((f) => f.accn && f.accn === last.accn) ?? earlier[0];
  return prior ? { value: last.val, prior: prior.val, end: Date.parse(last.end), ...(prior.accn && prior.accn === last.accn && { oneReport: true }) } : null;
}

/** Names a yearly figure is filed under, best first. Which one a company uses can change from one report to the next. */
const YEARLY: Array<{ kind: Figure['kind']; ifrs: string[]; gaap: string[] }> = [
  // Banks report the second one. Their customer contracts are only a part of it.
  { kind: 'sales', ifrs: ['Revenue', 'RevenueAndOperatingIncome', 'RevenueFromContractsWithCustomers'], gaap: REVENUE_TAGS },
  { kind: 'operating_profit', ifrs: ['ProfitLossFromOperatingActivities'], gaap: ['OperatingIncomeLoss'] },
];

/**
 * Yearly figures out of the report itself. The SEC's data service took in only the share count of many 2026 reports under
 * international rules (Toyota, Infosys and Sony among them), while the tagged report has everything.
 */
export function factsInReport(xml: string, filed: string): (tag: string) => Record<string, Fact[]> {
  const periods = new Map<string, { start: string; end: string }>();
  for (const [, id, body] of xml.matchAll(/<(?:\w+:)?context\s+id="([^"]+)"\s*>([\s\S]*?)<\/(?:\w+:)?context>/g)) {
    const [start, end] = ['startDate', 'endDate'].map((t) => new RegExp(`<(?:\\w+:)?${t}>\\s*(\\d{4}-\\d{2}-\\d{2})`).exec(body)?.[1]);
    // A segment is one product line or region, not the company.
    if (start && end && !/<(?:\w+:)?(?:segment|scenario)\b/.test(body)) periods.set(id, { start, end });
  }
  const units = new Map([...xml.matchAll(/<(?:\w+:)?unit\s+id="([^"]+)"\s*>\s*<(?:\w+:)?measure>\s*iso4217:([A-Z]{3})\s*</g)].map((m) => [m[1], m[2]]));
  return (tag) => {
    const found: Record<string, Fact[]> = {};
    for (const [, attributes, value] of xml.matchAll(new RegExp(`<ifrs-full:${tag}\\s([^>]*)>\\s*(-?\\d+(?:\\.\\d+)?)\\s*<`, 'g'))) {
      const attribute = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
      const [period, unit] = [periods.get(attribute('contextRef')), units.get(attribute('unitRef'))];
      if (period && unit) (found[unit] ??= []).push({ ...period, val: Number(value), filed, accn: 'report' });
    }
    return found;
  };
}

const FIGURE_LABEL: Record<Figure['kind'], string> = { sales: 'Sales', operating_profit: 'Operating profit', pretax_profit: 'Profit before tax', contracts: 'US government contracts', backlog: 'Signed work still to be delivered', gross_profit: 'Gross profit', net_result: 'Net result' };
const monthYear = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const amount = (n: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
function figureEvidence(kind: Figure['kind'], pair: ReturnType<typeof yearPair>, period: Figure['period'], currency: string, name: string, url: string): EvidenceItem[] {
  if (!pair) return [];
  const { value, prior, end } = pair;
  const change = prior > 0 ? (value / prior - 1) * 100 : null;
  const day = isoDate(end);
  return [{
    ...evidence('EDGAR', `${kind}-${day}`, `${name}: ${FIGURE_LABEL[kind]} ${amount(value, currency)} ${kind === 'backlog' ? 'on' : `in the ${period} to`} ${monthYear(end)}, ${amount(prior, currency)} a year earlier`, url, day,
      kind === 'sales' ? ['revenue_growth'] : kind === 'operating_profit' || kind === 'pretax_profit' ? ['operating_margin'] : []),
    figure: { kind, value, prior, change, currency, period, end: day },
  }];
}

/** The newest balance and the one a year before. Some companies stopped reporting theirs years ago. */
function pairOfLevels(levels: Array<{ end: number; value: number }>) {
  const last = levels.at(-1);
  const prior = last && levels.find((l) => isYear(days(l.end, last.end)));
  return last && prior && prior.value > 0 ? { value: last.value, prior: prior.value, end: last.end } : null;
}

/** Two reports give different sales for the same quarter a year ago: part of the company was taken out since. */
export function wasRestated(facts: Fact[], end: number): boolean {
  const values = facts.filter((f) => f.start && isQuarter(days(Date.parse(f.start), Date.parse(f.end))) && isYear(days(Date.parse(f.end), end))).map((f) => f.val);
  return values.length > 1 && Math.min(...values) > 0 && Math.max(...values) / Math.min(...values) > 1.05;
}
/**
 * The results release has the income statement itself. What a company files as operating profit is sometimes the sum of its
 * divisions, and what it earned can be a business it sold.
 */
export async function againstStatement(amounts: EvidenceItem[], statement: { of: NonNullable<Release['statement']>; published: number } | null, instead: () => Promise<EvidenceItem[]>): Promise<{ amounts: EvidenceItem[]; dropped: boolean }> {
  const [sales, profit] = (['sales', 'operating_profit'] as const).map((kind) => amounts.find((e) => e.figure?.kind === kind && e.figure.period === 'quarter')?.figure);
  if (!statement || !sales?.value || !profit?.value || !profit.end) return { amounts, dropped: false };
  const { of, published } = statement;
  const late = days(Date.parse(profit.end), published);
  // Only the same quarter in the same units can be checked.
  if (late < 0 || late > 80 || Math.abs(of.sales / sales.value - 1) > 0.01) return { amounts, dropped: false };
  if (of.stated && Math.abs(of.stated.now - profit.value) > 0.02 * Math.abs(profit.value)) {
    const { now, before } = of.stated;
    return { amounts: amounts.map((e) => (e.figure === profit ? { ...e, title: e.title.split(':')[0] + ': Operating profit, from the results release', figure: { ...profit, value: now, prior: before, change: (now / before - 1) * 100 } } : e)), dropped: true };
  }
  if (of.profit === null) return { amounts, dropped: false };
  if (Math.abs(of.profit - profit.value) > 0.02 * Math.abs(profit.value)) return { amounts: [...amounts.filter((e) => e.figure !== profit), ...await instead()], dropped: true };
  if (of.gain && of.gain.value >= 0.1 * Math.abs(profit.value)) return { amounts: amounts.map((e) => (e.figure === profit ? { ...e, figure: { ...profit, gain: of.gain! } } : e)), dropped: false };
  return { amounts, dropped: false };
}

// ---------- The report itself ----------
type Report = ReturnType<typeof partsInReport> & { words: string };
/** Reports run to megabytes. A brief stands without what is in them, so nobody waits long and nothing is reported as missing. */
const readReport = (http: HttpClient, url: string, opts: HttpOptions): Promise<Report | null> => http.text(url, { ...opts, ttlSeconds: 0, timeoutMs: 10_000, retries: 0 })
  .then((html) => ({ ...partsInReport(html), words: htmlToText(html) })).catch(() => null);
/** Only sentences about this quarter: a report also tells what came once a year ago. */
function oneOffsOf(found: OneOff[], end: string): OneOff[] {
  const written = new Date(`${end}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return found.filter((o) => { const first = /(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d/.exec(o.text)?.[0]; return !first || first === written; });
}
/** Puts the split and the one-time amounts on the sales figure, when the report is about the same period. */
function withReport(sales: EvidenceItem | undefined, report: Report | null, filings: EvidenceItem[]): void {
  const f = sales?.figure;
  if (!sales || !f || !report || f.value === null || !f.end) return;
  const parts = chooseParts(report.sets.filter((p) => p.end === f.end && p.period === f.period && p.currency === f.currency && Math.abs(p.total / f.value! - 1) <= 0.01));
  if (parts) sales.parts = parts;
  if (f.period !== 'quarter') return;
  const start = Date.parse(f.end) - 95 * DAY;
  // A business bought before the quarter began was in it from the first day, and may have been in the year before too.
  const boughtNow = filings.some((e) => e.event === '2.01' && Date.parse(e.published_at ?? '') >= start);
  const once = oneOffsOf(oneOffsIn(report.words), f.end).filter((o) => o.on === 'sales' && (o.what !== 'bought' || boughtNow) && Math.abs(o.amount) < f.value!);
  if (once.length > 0) sales.one_offs = once;
}

/** A division files nothing itself. Its parent's report says what it brought in. */
async function divisionEvidence(ctx: Parameters<Agent>[0], parent: string, opts: HttpOptions): Promise<EvidenceItem[]> {
  const company = await resolveCompany(parent, ctx.http, ctx.signal);
  if (!company) return [];
  const s = await fetchJson(ctx.http, `https://data.sec.gov/submissions/CIK${company.cik}.json`, submissionsSchema, opts);
  const listed = filingEvidence(company.cik, s, ctx.now).find((e) => /\((?:10-Q|10-K|20-F)\)$/.test(e.title));
  const report = listed && await readReport(ctx.http, listed.url, opts);
  const parts = report && partNamed(report.sets, ctx.entity.name, parent);
  const own = parts?.list.find((p) => p.name === parts.own);
  if (!listed || !report || !parts || !own || days(Date.parse(parts.end), Number(ctx.now)) > (parts.period === 'year' ? MAX_YEAR_AGE_DAYS : MAX_FACT_AGE_DAYS)) return [];
  const pair = (p: { value: number; prior: number }) => ({ ...p, end: Date.parse(parts.end) });
  const [sales] = figureEvidence('sales', pair(own), parts.period, parts.currency, own.name, listed.url);
  const bought = parts.period === 'quarter' ? oneOffsOf([boughtInDivision(report.words, own.name)].filter((o) => o !== null), parts.end) : [];
  const profit = report.profits[own.name];
  return [{ ...sales, parts, ...(bought.length > 0 && { one_offs: bought }) }, ...(profit ? figureEvidence('operating_profit', pair(profit), parts.period, parts.currency, own.name, listed.url) : []), listed];
}

export const edgar: Agent = async (ctx) => {
  if (!isCompany(ctx.mission.target_type)) throw new AgentIssue('not_applicable', 'filings exist for companies only');
  const headers = secHeaders();
  if (!headers) throw new AgentIssue('not_connected', 'SEC_USER_AGENT is not set');
  const cik = ctx.entity.cik !== undefined ? ctx.entity.cik : (await resolveCompany(ctx.entity.name, ctx.http, ctx.signal))?.cik;
  const opts: HttpOptions = { source: 'EDGAR', ttlSeconds: 6 * 3600, limit: SEC_LIMIT, headers, signal: ctx.signal };
  if (!cik || !/^\d{10}$/.test(cik)) {
    const division = ctx.entity.parent ? await divisionEvidence(ctx, ctx.entity.parent, opts).catch(() => []) : [];
    if (division.length > 0) return output(ctx, [], division, [], division.length);
    throw new AgentIssue('not_listed', 'no confident match among SEC registrants');
  }

  /** A company that never used a tag gets a 404. */
  const units = async (taxonomy: 'us-gaap' | 'ifrs-full', tag: string): Promise<Record<string, Fact[]>> => {
    try {
      return (await fetchJson(ctx.http, `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/${taxonomy}/${tag}.json`, conceptSchema, { ...opts, missingTtlSeconds: 86_400 })).units;
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return {};
      throw e;
    }
  };
  const facts = async (tag: string) => (await units('us-gaap', tag)).USD ?? [];
  /** The newest full year under any of these tags, whatever the currency. Of equally new ones the first tag wins. */
  const yearly = async (tags: string[], unitsOf: (tag: string) => Promise<Record<string, Fact[]>>) => {
    const answers = await Promise.allSettled(tags.map(unitsOf));
    const pairs = answers.flatMap((a) => (a.status === 'fulfilled' ? Object.entries(a.value) : []))
      .flatMap(([unit, list]) => { const pair = /^[A-Z]{3}$/.test(unit) ? yearPair(list) : null; return pair ? [{ unit, pair }] : []; });
    const failed = answers.find((a) => a.status === 'rejected');
    // Figures translated to dollars cover one year per report, each at its own rate. The company's own currency has both years in one.
    return { best: pairs.sort((a, b) => b.pair.end - a.pair.end || Number(b.pair.oneReport ?? false) - Number(a.pair.oneReport ?? false))[0] ?? null, failure: failed ? describeError(failed.reason).text : null };
  };
  const concept = async (tag: string) => toQuarters(await facts(tag));
  const listing = async () => {
    const s = await fetchJson(ctx.http, `https://data.sec.gov/submissions/CIK${cik}.json`, submissionsSchema, opts);
    const since = startOfDay(ctx.now) - KIND_DAYS * (KIND_HISTORY + 1) * DAY;
    return withOlderFilings(s, since, (name) => fetchJson(ctx.http, `https://data.sec.gov/submissions/${encodeURIComponent(name)}`, filingsSchema, opts));
  };
  const [filings, revenueFacts, income, figures, extras] = await Promise.allSettled([
    listing(),
    Promise.all(REVENUE_TAGS.map(facts)),
    facts('OperatingIncomeLoss'),
    Promise.allSettled(FIGURES.map((f) => Promise.all(f.tags.map(facts)))),
    // These explain the others. Many companies do not report them, and nothing is missing without them.
    Promise.all(['RevenueRemainingPerformanceObligation', 'GrossProfit', 'NetIncomeLoss'].map((tag) => facts(tag).catch((): Fact[] => []))),
  ]);
  const revenues = revenueFacts.status === 'fulfilled' ? { status: 'fulfilled' as const, value: revenueFacts.value.map(toQuarters) } : revenueFacts;
  if (filings.status === 'rejected' && revenues.status === 'rejected') throw filings.reason;

  const page = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}`;
  const name = filings.status === 'fulfilled' ? filings.value.name : ctx.entity.name;
  const listed = filings.status === 'fulfilled' ? filingEvidence(cik, filings.value, ctx.now) : [];
  /** The newest report carries the figures, so they link to it. */
  const newestReport = listed.find((e) => /\((?:10-Q|10-K|20-F)\)$/.test(e.title))?.url ?? null;
  const report = newestReport ?? page;
  // Read while everything else is worked out.
  const opened = newestReport ? readReport(ctx.http, newestReport, opts) : Promise.resolve(null);
  const errors: string[] = [];
  const found: Array<Measurement | null> = [];
  if (filings.status === 'fulfilled') found.push(...eventCounts(filings.value, ctx.now, page, errors));
  else errors.push(describeError(filings.reason).text);

  if (revenues.status === 'fulfilled') {
    const revenue = mergeTags(revenues.value);
    const growth = quarterly('revenue_growth', yearOnYear(revenue), ctx.now, report);
    if (!growth) errors.push('incomplete: no usable quarterly revenue');
    found.push(growth);
    if (income.status === 'fulfilled') {
      const margin = quarterly('operating_margin', marginSeries(revenue, toQuarters(income.value)), ctx.now, report);
      if (!margin) errors.push('incomplete: no usable quarterly operating income');
      found.push(margin);
    }
    for (const [i, answer] of (figures.status === 'fulfilled' ? figures.value : []).entries()) {
      const { type, level } = FIGURES[i];
      if (answer.status === 'rejected') { errors.push(describeError(answer.reason).text); continue; }
      const series = answer.value.map((f) => shareOfRevenue(level ? toLevels(f) : trailingYear(toQuarters(f)), revenue));
      found.push(series.map((points) => quarterly(type, points, ctx.now, report)).find((m) => m !== null) ?? null);
    }
  } else errors.push(describeError(revenues.reason).text);
  if (income.status === 'rejected') errors.push(describeError(income.reason).text);

  // ---------- What the reader sees ----------
  const amounts: EvidenceItem[] = [];
  let recentQuarters: Quarter[] = [];
  const recentEnough = (pair: ReturnType<typeof yearPair>, limit: number) => (pair && days(pair.end, Number(ctx.now)) <= limit ? pair : null);
  if (revenueFacts.status === 'fulfilled') {
    // The fourth quarter is never reported by itself, so derived quarters stand in.
    const quarters = mergeTags(revenueFacts.value.map(toQuarters));
    const q = pairOfQuarters(quarters);
    const sales = recentEnough(q, MAX_FACT_AGE_DAYS);
    if (sales) recentQuarters = quarters;
    amounts.push(...figureEvidence('sales', sales, 'quarter', 'USD', name, report));
    if (sales && revenueFacts.value.some((list) => wasRestated(list, sales.end))) amounts.at(-1)!.figure!.restated = true;
    const profit = income.status === 'fulfilled' && income.value.length ? income.value : null;
    if (sales) {
      const own = recentEnough(profit && pairOfQuarters(toQuarters(profit)), MAX_FACT_AGE_DAYS);
      if (own) amounts.push(...figureEvidence('operating_profit', own, 'quarter', 'USD', name, report));
      else {
        const pretax = await Promise.all(PRETAX_TAGS.map(facts)).catch(() => []);
        amounts.push(...figureEvidence('pretax_profit', recentEnough(pairOfQuarters(mergeTags(pretax.map(toQuarters))), MAX_FACT_AGE_DAYS), 'quarter', 'USD', name, report));
      }
    } else {
      // Companies listed at home and abroad report once a year, mostly under international rules and in their own currency.
      const all = filings.status === 'fulfilled' ? filings.value.filings.recent : null;
      const newest = all ? all.form.indexOf('20-F') : -1;
      let opened: Promise<(tag: string) => Record<string, Fact[]>> | null = null;
      const openReport = () => (opened ??= ctx.http.text(`https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${all!.accessionNumber[newest].replace(/\D/g, '')}/${encodeURIComponent(all!.primaryDocument[newest].replace(/\.html?$/, '_htm.xml'))}`,
        { ...opts, ttlSeconds: 0, timeoutMs: 10_000, retries: 1 }).then((xml) => factsInReport(xml, all!.filingDate[newest])));
      for (const { kind, ifrs, gaap } of YEARLY) {
        let international = await yearly(ifrs, (tag) => units('ifrs-full', tag));
        // A report comes out within half a year of the year it covers. If the figures are older than that, the data service missed it.
        if (newest >= 0 && days(international.best?.pair.end ?? 0, Date.parse(all!.filingDate[newest])) > 300) {
          const own = await yearly(ifrs, async (tag) => (await openReport())(tag));
          if (own.best) international = own;
          else if (own.failure) errors.push(own.failure);
        }
        const usable = (y: typeof international) => (recentEnough(y.best?.pair ?? null, MAX_YEAR_AGE_DAYS) ? y.best : null);
        // Alibaba and others use US rules. Those answers are remembered from above.
        const american = usable(international) ? null : await yearly(gaap, (tag) => units('us-gaap', tag));
        const best = usable(international) ?? (american && usable(american));
        if (best) amounts.push(...figureEvidence(kind, best.pair, 'year', best.unit, name, report));
        else {
          const old = Math.max(international.best?.pair.end ?? 0, american?.best?.pair.end ?? 0);
          errors.push(international.failure ?? american?.failure ?? `incomplete: ${old ? `newest yearly figure for ${kind} ends ${isoDate(old)}` : `no yearly figure for ${kind} under the names we know`}`);
        }
      }
    }
  }
  // Announcements never change once filed. Results releases can run to megabytes, so those are not kept.
  const text = (url: string, keep: boolean) => ctx.http.text(url, { ...opts, ttlSeconds: keep ? 86_400 : 0, timeoutMs: 8_000, retries: 1 });
  if (recentQuarters.length > 0 && extras.status === 'fulfilled') {
    const [backlog, gross, net] = extras.value;
    const extra = (kind: Figure['kind'], pair: ReturnType<typeof yearPair>) => amounts.push(...figureEvidence(kind, recentEnough(pair, MAX_FACT_AGE_DAYS), 'quarter', 'USD', name, report));
    extra('backlog', pairOfLevels(toLevels(backlog)));
    extra('gross_profit', pairOfQuarters(toQuarters(gross)));
    extra('net_result', pairOfQuarters(toQuarters(net)));
  }
  let statement: { of: NonNullable<Release['statement']>; published: number } | null = null;
  const profitNow = amounts.find((e) => e.figure?.kind === 'operating_profit')?.figure;
  const [read, inReport] = await Promise.all([
    withQuotes(listed, text, recentQuarters, name, (of, published) => { if (!statement || published > statement.published) statement = { of, published }; }, profitNow?.value != null && profitNow.prior !== null ? { value: profitNow.value, prior: profitNow.prior } : null),
    opened,
  ]);
  withReport(amounts.find((e) => e.figure?.kind === 'sales'), inReport, read);
  const checked = await againstStatement(amounts, statement, async () => {
    const pretax = await Promise.all(PRETAX_TAGS.map(facts)).catch(() => []);
    return figureEvidence('pretax_profit', recentEnough(pairOfQuarters(mergeTags(pretax.map(toQuarters))), MAX_FACT_AGE_DAYS), 'quarter', 'USD', name, report);
  });
  const items = [...read, ...checked.amounts];
  const examined = (filings.status === 'fulfilled' ? filings.value.filings.recent.form.length : 0)
    + (revenues.status === 'fulfilled' ? revenues.value.flat().length : 0);
  return output(ctx, found.filter((m) => m !== null && !(checked.dropped && m.type === 'operating_margin')) as Measurement[], items, errors, examined);
};
