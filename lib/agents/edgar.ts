import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem, Figure, HistoryPoint, OneOff } from '@/lib/types/contracts';
import { resolveCompany, SEC_LIMIT, secHeaders } from './entity';
import { htmlToText, itemQuote, pickRelease } from './filing-text';
import { fetchJson, type HttpClient, HttpError, type HttpOptions } from './http';
import { amountIn, readPlan, readRelease, type Release, statementOf } from './release-text';
import { adjustedProfit, boughtInDivision, chooseParts, fiscalOf, oneOffsIn, partNamed, partsInReport, trafficIn } from './report-facts';
import { reportTotals, type ReportTotals } from './report-totals';
import {
  type Agent, AgentIssue, countMeasurement, DAY, describeError, evidence, isoDate, type Measurement, MIN_HISTORY, output, startOfDay,
  trailingWindows,
} from './shared';

const filingsSchema = z.object({
  accessionNumber: z.array(z.string()), filingDate: z.array(z.string()), form: z.array(z.string()),
  primaryDocument: z.array(z.string()), items: z.array(z.string()).optional(), primaryDocDescription: z.array(z.string()).optional(),
  /** Last day of the period a report covers. */
  reportDate: z.array(z.string()).optional(),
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
const wholeSchema = z.object({ facts: z.record(z.string(), z.record(z.string(), z.unknown())) });
export type Fact = { start?: string; end: string; val: number; filed: string; accn?: string };
interface Span { start: number; end: number; value: number }
export interface Quarter extends Span {
  /** Percent on a year earlier, both figures from the report that first gave this quarter. */ growth?: number;
  /** The same quarter a year earlier as that report has it. */ before?: Span;
  /** The report that has the value. */ accn?: string;
}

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
/** Agreements opened to see if one is a merger. */
const MAX_SIGNED = 3;
const MAX_HIGHLIGHTS = 6;
/** Filings about people come in bunches, and the one that matters is not always the newest. */
const MAX_LEADERSHIP = 3;
const QUARTER_HISTORY = 12;
/** Newer than this or the company has stopped reporting the figure. */
const MAX_FACT_AGE_DAYS = 300;

// Companies switched tags with the 2018 revenue standard. Banks and utilities use their own.
const REVENUE_TAGS = [
  'Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax',
  'SalesRevenueNet', 'RevenuesNetOfInterestExpense',
];
const UTILITY_TAGS = ['RegulatedAndUnregulatedOperatingRevenue', 'RegulatedOperatingRevenue', 'RegulatedOperatingRevenueWater'];
/** A bank's revenue is these two together. Some banks tag no total. */
const BANK_TAGS = ['InterestIncomeExpenseNet', 'NoninterestIncome'];
const BANK = /^6(?:02|03|1|71)/;
const SALES_TAGS = [...REVENUE_TAGS, ...UTILITY_TAGS];
/** The others count sales to customers under contract, which can leave out interest, rent or regulated sales. */
const TOTAL_TAGS = new Set(['Revenues', 'SalesRevenueNet', 'RevenuesNetOfInterestExpense', ...UTILITY_TAGS]);
/** "Revenues" can also be one small line. A total far below the largest figure is not the total. */
const WHOLE = 0.7;

const days = (a: number, b: number) => Math.round((b - a) / DAY);
/** 12 to 17 weeks: some retailers run three short quarters and a long one. */
const isQuarter = (n: number) => n >= 80 && n <= 120;
const isYear = (n: number) => n >= 350 && n <= 380;
/** One filing's answer for a period differs from another's by more than rounding. */
const SAME_BASIS = 0.005;
const shift = (now: number, then: number) => (now === then ? 0 : Math.abs(now - then) / Math.max(Math.abs(now), Math.abs(then)));

/**
 * Discrete quarters, oldest first. Filings repeat periods (latest filing wins) and often report only
 * year-to-date totals, so a missing quarter is the difference between two totals that start together.
 */
export function toQuarters(facts: Fact[]): Quarter[] {
  /** Every filing's answer for a period, oldest filing first. */
  const periods = new Map<string, { start: number; end: number; said: Fact[] }>();
  for (const f of [...facts].sort((a, b) => a.filed.localeCompare(b.filed))) {
    const [start, end] = [Date.parse(f.start ?? ''), Date.parse(f.end)];
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(f.val)) continue;
    const known = periods.get(`${start}|${end}`) ?? { start, end, said: [] };
    known.said.push(f);
    periods.set(`${start}|${end}`, known);
  }
  type Period = { start: number; end: number; said: Fact[] };
  const all = [...periods.values()];
  const quarters = new Map<number, Quarter>();
  const byStart = new Map<number, Period[]>();
  for (const p of all) {
    const { val, accn } = p.said.at(-1)!;
    if (isQuarter(days(p.start, p.end))) quarters.set(p.end, { start: p.start, end: p.end, value: val, ...(accn && { accn }) });
    byStart.set(p.start, [...(byStart.get(p.start) ?? []), p]);
  }
  const yearBefore = (p: Period) => all.find((x) => isYear(days(x.start, p.start)) && isYear(days(x.end, p.end)));
  const sameFiling = (a: Fact, b: Fact) => a.filed === b.filed && a.accn === b.accn;
  /** What the filing that has `f` says about the year before, and what was said until then. */
  const compared = (p: Period, f: Fact) => {
    const said = yearBefore(p)?.said ?? [];
    return { now: said.find((x) => sameFiling(x, f))?.val, until: said.filter((x) => x.filed < f.filed).at(-1)?.val };
  };
  for (const group of byStart.values()) {
    group.sort((a, b) => a.end - b.end);
    for (let i = 1; i < group.length; i++) {
      const [prev, cur] = [group[i - 1], group[i]];
      if (!isQuarter(days(prev.end, cur.end)) || days(cur.start, cur.end) > 380 || quarters.has(cur.end)) continue;
      // Next year's reports restate both totals, and not always both of them. The difference takes them as they stood when the longer one came out.
      const whole = cur.said[0];
      const part = prev.said.filter((f) => f.filed <= whole.filed).at(-1);
      if (!part) continue;
      const [w, p] = [compared(cur, whole), compared(prev, part)];
      const moved = [w, p].map(({ now, until }) => (now === undefined || until === undefined ? 0 : shift(now, until)));
      // One total was put on a new basis and the other was not.
      if (Math.max(...moved) > SAME_BASIS && Math.min(...moved) < Math.max(...moved) / 4) continue;
      const [was, wasPart] = [yearBefore(cur), yearBefore(prev)];
      const before = was && wasPart && w.now !== undefined && p.now !== undefined ? { start: wasPart.end + DAY, end: was.end, value: w.now - p.now } : undefined;
      const value = whole.val - part.val;
      quarters.set(cur.end, { start: prev.end + DAY, end: cur.end, value, ...(whole.accn && { accn: whole.accn }), ...(before && { before }), ...(before && before.value > 0 && { growth: (value / before.value - 1) * 100 }) });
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
      const prior = report.find((p) => isYear(days(Date.parse(p.end), Date.parse(f.end))));
      if (!q || !prior) continue;
      if (f.val === q.value) q.before = { start: Date.parse(prior.start!), end: Date.parse(prior.end), value: prior.val };
      if (prior.val > 0) q.growth = (f.val / prior.val - 1) * 100;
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

/** Sales as a whole. Several tags can cover the newest quarter, and some of them hold only a part. */
export function totalSales(byTag: Array<[tag: string, quarters: Quarter[]]>): Quarter[] {
  const newest = Math.max(...byTag.map(([, q]) => newestEnd(q)));
  const rivals = byTag.filter(([, q]) => q.length > 0 && newestEnd(q) === newest).map(([tag, q]) => ({ tag, q, value: q.at(-1)!.value }))
    // Where both stand in a report, the difference is a tax collected for the state.
    .filter(({ tag }, _, all) => tag !== 'RevenueFromContractWithCustomerIncludingAssessedTax' || !all.some((r) => r.tag === 'RevenueFromContractWithCustomerExcludingAssessedTax'))
    .sort((a, b) => b.value - a.value);
  const lead = rivals.find(({ tag, value }) => TOTAL_TAGS.has(tag) && value >= WHOLE * rivals[0].value) ?? rivals[0];
  return lead ? mergeTags([lead.q, ...byTag.map(([, q]) => q).filter((q) => q !== lead.q)]) : [];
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
    const prior = quarters.find((p) => isYear(days(p.end, q.end)));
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

const filingUrl = (cik: string, r: Submissions['filings']['recent'], i: number) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${r.accessionNumber[i].replace(/\D/g, '')}/${encodeURIComponent(r.primaryDocument[i] ?? '')}`;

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
  const urlOf = (i: number) => filingUrl(cik, r, i);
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
  // A merger that was agreed and is not done yet. Later filings say when one closed or was called off. Only the text tells it from any other agreement, so it is an item of its own until read.
  const over = listed.find(({ form, i }) => form === '8-K' && itemsOf(r, i).some((c) => ['1.02', '2.01', '5.01'].includes(c)))?.i ?? Infinity;
  filed.push(...listed.filter(({ form, i }) => form === '8-K' && i < over && lately(i, DEAL_DAYS) && itemsOf(r, i).includes('1.01') && !itemsOf(r, i).includes('2.03')).slice(0, MAX_SIGNED)
    .map(({ form, i }) => ({ ...evidence('EDGAR', `${r.accessionNumber[i]}-signed`, `${s.name}: Merger agreement signed (${form})`, urlOf(i), r.filingDate[i], supportedBy(form, itemsOf(r, i))), event: '1.01' })));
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
      reportDate: [...(recent.reportDate ?? recent.form.map(() => '')), ...(older.reportDate ?? older.form.map(() => ''))],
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

// ---------- Reading what was announced ----------
/** Opening more would take longer than the extra detail is worth. */
const MAX_QUOTED = MAX_HIGHLIGHTS + MAX_SIGNED;
const QUOTED_EVENTS = new Set(['1.01', '1.03', '1.05', '2.01', '2.05', '2.06', '4.02', '5.01', '5.02']);

type Text = (url: string, keep: boolean) => Promise<string>;
type Opened = { url: string; words: string; release: Release } | { why: string };
/** An index page names the type of every document: "EX-99.1" is the release, whatever its file is called. Slides and data tables come last. */
export function exhibitsIn(index: string): string[] {
  const rows = [...index.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].flatMap(([row]) => {
    const type = />\s*EX-99(?:\.(\d+))?\s*</i.exec(row);
    const file = /href="[^"]*\/([^"/]+\.html?)"/i.exec(row)?.[1];
    return type && file ? [{ file: decodeURIComponent(file), late: /presentation|slide|deck|supplement/i.test(file) ? 1 : 0, no: Number(type[1] ?? 1) }] : [];
  });
  return rows.sort((a, b) => a.late - b.late || a.no - b.no).map((r) => r.file);
}
const MAX_MORE_EXHIBITS = 2;
/** Finds the release behind an announcement of results and reads it. `underway` is told once it has been asked for. */
async function openRelease(form: string, name: string, text: Text, underway: () => void): Promise<Opened> {
  const at = form.lastIndexOf('/') + 1;
  const folder = form.slice(0, at);
  const tried: string[] = [];
  const read = async (file: string) => {
    tried.push(file);
    const asked = text(folder + encodeURIComponent(file), false);
    underway();
    const words = htmlToText(await asked);
    return { url: folder + encodeURIComponent(file), words, release: readRelease(words, name) };
  };
  const tells = ({ words, release }: { words: string; release: Release }) => release.sales !== null || release.said.length > 0 || trafficIn(words) !== null;
  try {
    const listing = z.object({ directory: z.object({ item: z.array(z.object({ name: z.string() })) }) }).parse(JSON.parse(await text(`${folder}index.json`, true)));
    const file = pickRelease(listing.directory.item.map((f) => f.name), decodeURIComponent(form.slice(at)));
    const first = file ? await read(file) : null;
    if (first && tells(first)) return first;
    // The name of the file was no help, or misleading.
    const accession = /\/(\d{10})(\d{2})(\d{6})\/$/.exec(folder);
    const typed = accession ? exhibitsIn(await text(`${folder}${accession.slice(1).join('-')}-index.htm`, true).catch(() => '')) : [];
    let opened = first;
    for (const other of typed.filter((f) => !tried.includes(f)).slice(0, MAX_MORE_EXHIBITS)) {
      const next = await read(other).catch(() => null);
      if (next && tells(next)) return next;
      opened ??= next;
    }
    return opened ?? { why: 'no document in it looks like one' };
  } catch (e) { return { why: describeError(e).text }; }
}

/** Adds the company's own words to an event. An announcement that cannot be read keeps its label and link. */
async function withQuote(e: EvidenceItem, text: Text): Promise<EvidenceItem> {
  try {
    const filing = htmlToText(await text(e.url, true));
    const quote = itemQuote(filing, e.event!);
    const said = e.event === '2.05' ? readPlan(filing) : [];
    return { ...e, ...(quote && { quote }), ...(said.length > 0 && { said }) };
  } catch { return e; }
}
/** What a release says, on the announcement it came with. */
function withRelease(e: EvidenceItem, opened: Opened, quarters: Quarter[], profit: { value: number; prior: number } | null, errors: string[]): EvidenceItem {
  const unread = (why: string, url = e.url) => { errors.push(`incomplete: results release of ${e.published_at} not read: ${why}`); return { ...e, url, opened: false }; };
  if ('why' in opened) return unread(opened.why);
  const { url, words, release: { sales, said } } = opened;
  const published = Date.parse(e.published_at ?? '');
  const value = sales && (sales.value ?? amountIn(sales.quote));
  // A total that cannot be this company's quarter means the release was misread, so none of it is used.
  if (sales && !plausible(value, quarters.at(-1)?.value ?? null)) return unread('its total does not fit the company', url);
  const [traffic, oneOffs, adjusted] = [trafficIn(words), oneOffsIn(words, null, published).filter((o) => o.on === 'profit'), profit ? adjustedProfit(words, profit.value, profit.prior) : null];
  const read = { ...e, url, opened: true, ...(said.length > 0 && { said }), ...(traffic && { traffic }), ...(oneOffs.length > 0 && { one_offs: oneOffs }), ...(adjusted && { adjusted }) };
  if (!sales) return read;
  const change = sales.yearly || matchesYearAgo(value, sales.change, published, quarters) ? sales.change : filedChange(value, published, quarters);
  const figure: Figure = { kind: 'sales', value: sales.value, prior: null, change, currency: /€/.test(sales.quote) ? 'EUR' : /£/.test(sales.quote) ? 'GBP' : 'USD', period: 'quarter', end: null };
  return { ...read, quote: sales.quote, ...(change !== null && { figure }) };
}

/** A results release comes out within this many days of the quarter it is about. */
const MAX_RELEASE_DAYS = 80;
const isAbout = (end: number, published: number) => { const n = days(end, published); return n >= 0 && n <= MAX_RELEASE_DAYS; };
/** The income statement of a release, once a sentence in the same release gives the same total. */
function totalsOf(opened: Opened | null) {
  if (!opened || 'why' in opened) return null;
  const { words, release: { sales } } = opened;
  const value = sales?.value ?? null;
  if (!sales || value === null || !/\$/.test(sales.quote)) return null;
  const st = statementOf(words);
  const row = (r: { now: number; before: number } | null | undefined) => (r && st ? { value: r.now * st.unit, prior: r.before * st.unit } : null);
  const agreed = st && Math.abs((st.sales.now * st.unit) / value - 1) <= 0.01;
  return { value, sales: agreed ? row(st.sales) : null, change: sales.yearly ? sales.change : null, profit: agreed ? row(st.profit) : null };
}
/** "including $470 million Initech contribution": sales a bought business brought along. The release has to say it was bought. */
export function boughtIn(quote: string, words: string): OneOff | null {
  const NAME = String.raw`([A-Z][\w&-]*(?: [A-Z][\w&-]*)?)`;
  const money = String.raw`\bincluding (?:approximately |about |a )?(?:contribution of )?\$\s?([\d,.]*\d) (million|billion)`;
  const m = new RegExp(String.raw`${money} ${NAME} contribution\b`).exec(quote) ?? new RegExp(String.raw`${money} (?:of (?:net )?(?:revenues?|sales) |contribution )?from (?:the )?(?:acquisition of |acquired )?${NAME}`).exec(quote);
  if (!m || !new RegExp(String.raw`\bacqui\w+[^.\n]{0,80}\b${m[3]}\b|\b${m[3]}\b[^.\n]{0,40}\bacqui`, 'i').test(words)) return null;
  return { what: 'bought', on: 'sales', amount: Number(m[1].replace(/,/g, '')) * (m[2] === 'billion' ? 1e9 : 1e6), name: m[3], text: quote };
}
/** The total in a release should be near the last quarter we know. A division or a full year is not. */
const plausible = (value: number | null, latest: number | null): boolean => value === null || latest === null || (value > latest * 0.5 && value < latest * 2);
/** "Increased 3 percent" does not say since when. It counts as a year only if the filed figure from a year ago agrees. */
function matchesYearAgo(value: number | null, change: number | null, published: number, quarters: Quarter[]): boolean {
  const before = quarters.find((q) => isAbout(q.end + 365 * DAY, published));
  return change !== null && value !== null && !!before && Math.abs((value / before.value - 1) * 100 - change) <= 1.5;
}
/** Some releases give the total and no change. Once the same quarter is in a filed report, that has it. */
function filedChange(value: number | null, published: number, quarters: Quarter[]): number | null {
  const q = quarters.find((x) => isAbout(x.end, published));
  if (!q || value === null || Math.abs(value / q.value - 1) > 0.006) return null;
  const change = yearOnYear(quarters).find((x) => x.end === q.end)?.value;
  return change === undefined ? null : Math.round(change * 10) / 10;
}

const OPERATING = 'OperatingIncomeLoss';
const PRETAX_TAGS = ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'];
/** Figures many companies do not report. Leaving one out is ordinary, so only failed requests are mentioned. */
const FIGURES: Array<{ type: string; tags: string[]; level?: true }> = [
  { type: 'rd_intensity', tags: ['ResearchAndDevelopmentExpense'] },
  { type: 'overhead_ratio', tags: ['SellingGeneralAndAdministrativeExpense'] },
  { type: 'restructuring_cost', tags: ['RestructuringCharges'] },
  { type: 'debt_level', tags: ['LongTermDebtNoncurrent', 'LongTermDebt'], level: true },
  { type: 'cash_level', tags: ['CashAndCashEquivalentsAtCarryingValue'], level: true },
];
/** These explain the others and count for the same quarter only. Many companies do not report them, and nothing is missing without them. */
const EXTRAS: Array<{ kind: Figure['kind']; tag: string }> = [
  { kind: 'gross_profit', tag: 'GrossProfit' }, { kind: 'net_result', tag: 'NetIncomeLoss' }, { kind: 'research_cost', tag: 'ResearchAndDevelopmentExpense' },
  { kind: 'overhead_cost', tag: 'SellingGeneralAndAdministrativeExpense' }, { kind: 'backlog', tag: 'RevenueRemainingPerformanceObligation' },
];
/** Building, machinery, electronics, vehicles and aircraft, instruments, software and engineering: they sell work before they do it. */
const WORKS_TO_ORDER = /^(?:1[5-7]|3[5-8]|73|87)/;
const UTILITY = /^49/;
/** Banks and insurers put the operating profit tag on what their divisions earned. */
const FINANCE = /^6[0-4]/;
/** Ours and the release's total for one quarter differ by more than this: ours is a part. */
const MOST_APART = 0.02;
/** A figure this much older than the newest report on file belongs to an earlier quarter. */
const MAX_LAG_DAYS = 45;

/** A yearly report is the latest word until the next one. */
const MAX_YEAR_AGE_DAYS = 550;
/** Two values a year apart, with the report they are from and the length of each period where that differs. */
interface Pair { value: number; prior: number; end: number; accn?: string; days?: [number, number] }
/** As a reader gets it: without the year before when a release gave only the change. */
type Told = Omit<Pair, 'prior'> & { prior: number | null; change?: number };
/** A 14-week quarter against one of 13 looks like growth. */
const MIN_EXTRA_DAYS = 5;
const pairOfQuarters = (quarters: Quarter[]): Pair | null => {
  const last = quarters.at(-1);
  const prior = last && (last.before ?? quarters.find((q) => isYear(days(q.end, last.end))));
  if (!last || !prior) return null;
  const lengths: [number, number] = [days(last.start, last.end) + 1, days(prior.start, prior.end) + 1];
  return { value: last.value, prior: prior.value, end: last.end, ...(last.accn && { accn: last.accn }), ...(Math.abs(lengths[0] - lengths[1]) >= MIN_EXTRA_DAYS && { days: lengths }) };
};
/** The latest full year and the one before, preferring the pair a single filing reported: later ones restate. */
export function yearPair(facts: Fact[]): (Pair & { oneReport?: boolean }) | null {
  const spans = facts.filter((f) => f.start && isYear(days(Date.parse(f.start), Date.parse(f.end)))).sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
  const last = spans[0];
  if (!last) return null;
  const earlier = spans.filter((f) => isYear(days(Date.parse(f.end), Date.parse(last.end))));
  const prior = earlier.find((f) => f.accn && f.accn === last.accn) ?? earlier[0];
  return prior ? { value: last.val, prior: prior.val, end: Date.parse(last.end), ...(prior.accn && prior.accn === last.accn && { oneReport: true }) } : null;
}

/** Names a yearly figure is filed under, best first. Which one a company uses can change from one report to the next. */
const YEARLY: Array<{ kind: Figure['kind']; ifrs: string[]; gaap: string[] }> = [
  // Banks report the second one. Their customer contracts are only a part of it, so of equally new ones the largest counts.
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

const FIGURE_LABEL: Record<Figure['kind'], string> = { sales: 'Sales', operating_profit: 'Operating profit', pretax_profit: 'Profit before tax', contracts: 'US government contracts', backlog: 'Revenue under contract but not yet earned', gross_profit: 'Gross profit', net_result: 'Net result', research_cost: 'Research cost', overhead_cost: 'Overhead cost' };
const monthYear = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const amount = (n: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
function figureEvidence(kind: Figure['kind'], pair: Told | null, period: Figure['period'], currency: string, name: string, url: string): EvidenceItem[] {
  if (!pair) return [];
  const { value, prior, end } = pair;
  const change = prior === null ? pair.change ?? null : prior > 0 ? (value / prior - 1) * 100 : null;
  const day = isoDate(end);
  return [{
    ...evidence('EDGAR', `${kind}-${day}`, `${name}: ${FIGURE_LABEL[kind]} ${amount(value, currency)} ${kind === 'backlog' ? 'on' : `in the ${period} to`} ${monthYear(end)}${prior === null ? '' : `, ${amount(prior, currency)} a year earlier`}`, url, day,
      kind === 'sales' ? ['revenue_growth'] : kind === 'operating_profit' || kind === 'pretax_profit' ? ['operating_margin'] : []),
    figure: { kind, value, prior, change, currency, period, end: day, ...(pair.days && { days: pair.days }) },
  }];
}

/** The newest balance and the one a year before. Some companies stopped reporting theirs years ago. */
function pairOfLevels(levels: Array<{ end: number; value: number }>): Pair | null {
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
export async function againstStatement(amounts: EvidenceItem[], statement: { of: NonNullable<Release['statement']>; published: number; /** Where the release is. */ url?: string } | null, instead: () => Promise<EvidenceItem[]>): Promise<{ amounts: EvidenceItem[]; dropped: boolean; /** The release has the same operating profit. */ checked?: boolean }> {
  const [sales, profit] = (['sales', 'operating_profit'] as const).map((kind) => amounts.find((e) => e.figure?.kind === kind && e.figure.period === 'quarter')?.figure);
  if (!statement || !sales?.value || !profit?.value || !profit.end) return { amounts, dropped: false };
  const { of, published } = statement;
  const late = days(Date.parse(profit.end), published);
  // Only the same quarter in the same units can be checked.
  if (late < 0 || late > MAX_RELEASE_DAYS || Math.abs(of.sales / sales.value - 1) > 0.01) return { amounts, dropped: false };
  if (of.stated && Math.abs(of.stated.now - profit.value) > 0.02 * Math.abs(profit.value)) {
    const { now, before } = of.stated;
    return { amounts: amounts.map((e) => (e.figure === profit ? { ...e, url: statement.url ?? e.url, title: e.title.split(':')[0] + ': Operating profit, from the results release', figure: { ...profit, value: now, prior: before, change: (now / before - 1) * 100 } } : e)), dropped: true, checked: true };
  }
  if (of.profit === null) return { amounts, dropped: false, checked: of.stated !== null };
  if (Math.abs(of.profit - profit.value) > 0.02 * Math.abs(profit.value)) return { amounts: [...amounts.filter((e) => e.figure !== profit), ...await instead()], dropped: true };
  if (of.gain && of.gain.value >= 0.1 * Math.abs(profit.value)) return { amounts: amounts.map((e) => (e.figure === profit ? { ...e, figure: { ...profit, gain: of.gain! } } : e)), dropped: false, checked: true };
  return { amounts, dropped: false, checked: true };
}

// ---------- The report itself ----------
type Report = ReturnType<typeof partsInReport> & { words: string; totals: ReportTotals | null; fiscal: ReturnType<typeof fiscalOf> };
/** Reports run to megabytes, so nobody waits long. It is only missed when it has figures the data service lacks. */
const readReport = (http: HttpClient, { url, external_id, published_at }: EvidenceItem, opts: HttpOptions): Promise<Report | null> => http.text(url, { ...opts, ttlSeconds: 0, timeoutMs: 15_000, retries: 0 })
  .then((html) => ({ ...partsInReport(html), words: htmlToText(html), totals: reportTotals(html, published_at ?? '', external_id ?? ''), fiscal: fiscalOf(html) })).catch(() => null);
/** Puts the split and the one-time amounts on the sales figure, when the report is about the same period. */
function withReport(sales: EvidenceItem | undefined, report: Report | null): void {
  const f = sales?.figure;
  if (!sales || !f || !report || f.value === null || !f.end) return;
  const parts = chooseParts(report.sets.filter((p) => p.end === f.end && p.period === f.period && p.currency === f.currency && Math.abs(p.total / f.value! - 1) <= 0.01));
  if (parts) sales.parts = parts;
  if (f.period !== 'quarter') return;
  const once = oneOffsIn(report.words, f.end).filter((o) => o.on === 'sales' && Math.abs(o.amount) < f.value!);
  if (once.length > 0) sales.one_offs = once;
}

/** A division files nothing itself. Its parent's report says what it brought in. */
async function divisionEvidence(ctx: Parameters<Agent>[0], parent: string, opts: HttpOptions): Promise<EvidenceItem[]> {
  const company = await resolveCompany(parent, ctx.http, ctx.signal);
  if (!company) return [];
  const s = await fetchJson(ctx.http, `https://data.sec.gov/submissions/CIK${company.cik}.json`, submissionsSchema, opts);
  const listed = filingEvidence(company.cik, s, ctx.now).find((e) => /\((?:10-Q|10-K|20-F)\)$/.test(e.title));
  const report = listed && await readReport(ctx.http, listed, opts);
  const parts = report && partNamed(report.sets, ctx.entity.name, parent);
  const own = parts?.list.find((p) => p.name === parts.own);
  if (!listed || !report || !parts || !own || days(Date.parse(parts.end), Number(ctx.now)) > (parts.period === 'year' ? MAX_YEAR_AGE_DAYS : MAX_FACT_AGE_DAYS)) return [];
  const pair = (p: { value: number; prior: number }) => ({ ...p, end: Date.parse(parts.end) });
  const [sales] = figureEvidence('sales', pair(own), parts.period, parts.currency, own.name, listed.url);
  const bought = parts.period === 'quarter' ? [boughtInDivision(report.words, own.name, parts.end)].filter((o) => o !== null) : [];
  const profit = parts.by === 'segment' ? report.profits[own.name] : undefined;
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

  /** Everything the company ever tagged, in one request instead of twenty. The file runs to megabytes, so it is not kept. */
  const whole = ctx.http.text(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, { ...opts, ttlSeconds: 0, timeoutMs: 10_000, retries: 0 })
    .then((body) => wholeSchema.parse(JSON.parse(body)).facts).catch(() => null);
  /** Tag by tag when that file did not come. A company that never used a tag gets a 404. */
  const units = async (taxonomy: 'us-gaap' | 'ifrs-full', tag: string): Promise<Record<string, Fact[]>> => {
    const everything = await whole;
    if (everything) { const own = everything[taxonomy]?.[tag]; return own === undefined ? {} : conceptSchema.parse(own).units; }
    try {
      return (await fetchJson(ctx.http, `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/${taxonomy}/${tag}.json`, conceptSchema, { ...opts, missingTtlSeconds: 86_400 })).units;
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return {};
      throw e;
    }
  };
  /** The newest full year under any of these tags, whatever the currency. */
  const yearly = async (tags: string[], unitsOf: (tag: string) => Promise<Record<string, Fact[]>>) => {
    const answers = await Promise.allSettled(tags.map(unitsOf));
    const pairs = answers.flatMap((a) => (a.status === 'fulfilled' ? Object.entries(a.value) : []))
      .flatMap(([unit, list]) => { const pair = /^[A-Z]{3}$/.test(unit) ? yearPair(list) : null; return pair ? [{ unit, pair: { ...pair, accn: list.filter((f) => Date.parse(f.end) === pair.end && f.val === pair.value).at(-1)?.accn } }] : []; });
    const failed = answers.find((a) => a.status === 'rejected');
    // Figures translated to dollars cover one year per report, each at its own rate. The company's own currency has both years in one.
    return { best: pairs.sort((a, b) => b.pair.end - a.pair.end || Number(b.pair.oneReport ?? false) - Number(a.pair.oneReport ?? false) || (a.unit === b.unit ? b.pair.value - a.pair.value : 0))[0] ?? null, failure: failed ? describeError(failed.reason).text : null };
  };
  const facts = async (tag: string) => (await units('us-gaap', tag)).USD ?? [];
  /** What the data service has under each tag. One request that fails costs that tag only. */
  const service = new Map<string, Fact[]>();
  const failures = new Map<string, unknown>();
  const ask = (tags: string[]) => Promise.all(tags.map(async (tag) => { try { service.set(tag, await facts(tag)); } catch (e) { failures.set(tag, e); } }));

  // ---------- Asking ----------
  // The service takes a few requests a second and the run has a time limit. What a reader misses most goes first: sales, profit
  // and the newest results release. Everything else waits until the release has been asked for.
  let asked!: () => void;
  const underway = new Promise<void>((resolve) => { asked = resolve; });
  const text: Text = (url, keep) => ctx.http.text(url, { ...opts, ttlSeconds: keep ? 86_400 : 0, timeoutMs: 12_000, retries: 1 });
  const isResults = (e: EvidenceItem) => e.event === '2.02';
  const releases = new Map<string, Promise<Opened>>();
  const open = (e: EvidenceItem, name: string) => {
    if (!releases.has(e.url)) releases.set(e.url, openRelease(e.url, name, text, asked).finally(asked));
    return releases.get(e.url)!;
  };
  const first = fetchJson(ctx.http, `https://data.sec.gov/submissions/CIK${cik}.json`, submissionsSchema, opts);
  const listing = first.then(async (s) => {
    const newest = filingEvidence(cik, s, ctx.now).find(isResults);
    if (newest) { void open(newest, s.name); await underway; }
    const all = await withOlderFilings(s, startOfDay(ctx.now) - KIND_DAYS * (KIND_HISTORY + 1) * DAY, (file) => fetchJson(ctx.http, `https://data.sec.gov/submissions/${encodeURIComponent(file)}`, filingsSchema, opts));
    const listed = filingEvidence(cik, all, ctx.now);
    // A bank's first page can be filled by a few weeks of notes and leave the results on the next.
    const older = newest ? undefined : listed.find(isResults);
    if (older) { void open(older, s.name); await underway; }
    return { all, listed };
  }).finally(asked);
  const reading = listing.then(async ({ all, listed }) => {
    const telling = listed.filter((e) => e.event && QUOTED_EVENTS.has(e.event)).slice(0, MAX_QUOTED);
    const newestReport = listed.find((e) => /\((?:10-Q|10-K|20-F)\)$/.test(e.title));
    const [items, inReport] = await Promise.all([
      // Announcements never change once filed. Results releases can run to megabytes, so those are not kept.
      Promise.all(listed.map(async (e) => ({ e: telling.includes(e) ? await withQuote(e, text) : e, opened: isResults(e) ? await open(e, all.name) : null }))),
      newestReport ? readReport(ctx.http, newestReport, opts) : null,
    ]);
    const kept = items.filter(({ e }) => e.event !== '1.01' || e.quote).map((x) => (x.e === newestReport && inReport?.fiscal ? { ...x, e: { ...x.e, fiscal: inReport.fiscal } } : x));
    return { all, items: kept, newestReport, inReport };
  });
  const [filings] = await Promise.allSettled([
    reading, ask([...REVENUE_TAGS, OPERATING]),
    first.then((s) => (UTILITY.test(s.sic ?? '') ? ask(UTILITY_TAGS) : BANK.test(s.sic ?? '') ? ask(BANK_TAGS) : undefined)),
    underway.then(() => ask([...PRETAX_TAGS, ...FIGURES.flatMap((f) => f.tags), ...EXTRAS.map((x) => x.tag)].filter((tag, i, all) => all.indexOf(tag) === i))),
  ]);
  if (filings.status === 'rejected' && REVENUE_TAGS.every((tag) => failures.has(tag))) throw filings.reason;

  // ---------- Which figures ----------
  const page = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}`;
  const { all, items, newestReport, inReport } = filings.status === 'fulfilled' ? filings.value : { all: null, items: [], newestReport: undefined, inReport: null };
  const recent = all?.filings.recent;
  const name = all?.name ?? ctx.entity.name;
  const totals = inReport?.totals ?? null;
  const errors: string[] = [];
  const found: Array<Measurement | null> = [];
  const issue = (e: unknown) => { const { text: said } = describeError(e); if (!errors.includes(said)) errors.push(said); };
  if (all) found.push(...eventCounts(all, ctx.now, page, errors));
  else if (filings.status === 'rejected') issue(filings.reason);
  const failed = SALES_TAGS.find((tag) => failures.has(tag));
  if (failed) issue(failures.get(failed));
  if (failures.has(OPERATING)) issue(failures.get(OPERATING));

  /** The newest report has its own figures, whether or not the data service has taken them in. */
  const withOwn = (tag: string, known: Fact[]) => (totals && !known.some((f) => f.accn === newestReport?.external_id) ? [...known, ...totals.facts(tag)] : known);
  const factsOf = (tag: string) => withOwn(tag, service.get(tag) ?? []);
  const quartersOf = (tags: string[]) => mergeTags(tags.map((tag) => toQuarters(factsOf(tag))));
  /** A figure links to the filing that has it. */
  const linkTo = (accn: string | undefined) => {
    const i = recent && accn ? recent.accessionNumber.indexOf(accn) : -1;
    return i < 0 ? newestReport?.url ?? page : filingUrl(cik, recent!, i);
  };
  const newestForm = recent?.form.find((form) => PERIODIC.has(form)) ?? null;
  const covered = totals?.end ?? recent?.reportDate?.[recent.form.findIndex((form) => PERIODIC.has(form))];
  /** Last day of the newest period on file. */
  const onFile = covered ? Date.parse(covered) : NaN;
  const recentEnough = <P extends { end: number }>(pair: P | null, limit: number) => (pair && days(pair.end, Number(ctx.now)) <= limit ? pair : null);
  /** Only the newest quarter on file is told. An older one is history, even when it is all the data service has. */
  const current = (pair: Pair | null) => { const p = recentEnough(pair, MAX_FACT_AGE_DAYS); return p && !(days(p.end, onFile) > MAX_LAG_DAYS) ? p : null; };

  let revenue = totalSales(SALES_TAGS.map((tag) => [tag, toQuarters(factsOf(tag))]));
  if (!current(pairOfQuarters(revenue)) && BANK.test(all?.sic ?? '')) {
    const [interest, fees] = BANK_TAGS.map(factsOf);
    const both = toQuarters(interest.flatMap((i) => { const f = fees.find((x) => x.start === i.start && x.end === i.end && x.accn === i.accn); return f ? [{ ...i, val: i.val + f.val }] : []; }));
    if (current(pairOfQuarters(both))) revenue = both;
  }
  const income = toQuarters(factsOf(OPERATING));
  let sales: Told | null = current(pairOfQuarters(revenue));
  let salesUrl = linkTo(sales?.accn);
  /** Oldest first: the first release after a quarter is about it, and a later one can look ahead to the next. */
  const published = items.flatMap(({ e, opened }) => (opened ? [{ at: Date.parse(e.published_at ?? ''), opened }] : [])).sort((a, b) => a.at - b.at);
  /** The release about a quarter, when its total could be checked. */
  const releaseOf = (end: number) => published.filter((r) => isAbout(end, r.at)).map(({ opened }) => ({ opened, totals: totalsOf(opened) })).find((r) => r.totals !== null) ?? null;
  // The company's own headline total is the whole. Where ours is smaller for the same quarter, a tag held only a part.
  let partial = false;
  let fromRelease = false;
  const inRelease = releaseOf(sales?.end ?? onFile);
  // Without a quarter to compare it with, the total next to a yearly report can be the year's.
  const known = revenue.at(-1)?.value ?? null;
  if (inRelease?.totals && 'url' in inRelease.opened && (known !== null || newestForm === '10-Q') && plausible(inRelease.totals.value, known)) {
    const { url, totals: { value, change, sales: row, profit } } = { url: inRelease.opened.url, totals: inRelease.totals };
    partial = sales !== null && value > sales.value * (1 + MOST_APART);
    const end = sales?.end ?? onFile;
    if (partial) sales = row ? { ...row, end } : change !== null ? { value, prior: null, change, end } : null;
    else if (!sales && row) {
      // The quarter is in no report by itself, or not in one we could read. The release has it next to the year before.
      const start = Math.max((revenue.at(-1)?.end ?? 0) + DAY, end - 90 * DAY);
      const quarter = (r: { value: number; prior: number }): Quarter => ({ start, end, value: r.value, before: { start: start - 364 * DAY, end: end - 364 * DAY, value: r.prior }, ...(r.prior > 0 && { growth: (r.value / r.prior - 1) * 100 }) });
      revenue.push(quarter(row));
      if (profit) income.push(quarter(profit));
      sales = current(pairOfQuarters(revenue));
      fromRelease = true;
    }
    if (partial || fromRelease) salesUrl = url;
  }

  // ---------- Signals ----------
  if (partial) errors.push('incomplete: the filed quarterly sales are only a part of the total');
  else {
    const growth = quarterly('revenue_growth', sales ? yearOnYear(revenue) : [], ctx.now, salesUrl);
    if (!growth) errors.push('incomplete: no usable quarterly revenue');
    found.push(growth);
  }
  const amounts: EvidenceItem[] = [];
  const quarterFigure = (kind: Figure['kind'], pair: Pair | null) => figureEvidence(kind, pair, 'quarter', 'USD', name, linkTo(pair?.accn));
  /** Profit and costs count next to sales, so they have to be of the same quarter. */
  const alongside = (pair: Pair | null) => (pair && sales && Math.abs(days(pair.end, sales.end)) <= 3 ? pair : null);
  if (sales) {
    amounts.push(...figureEvidence('sales', sales, 'quarter', 'USD', name, salesUrl));
    const figure = amounts[0].figure!;
    if (SALES_TAGS.some((tag) => wasRestated(factsOf(tag), sales!.end))) figure.restated = true;
    withReport(amounts[0], inReport);
    const bought = inRelease && 'url' in inRelease.opened && inRelease.opened.release.sales ? boughtIn(inRelease.opened.release.sales.quote, inRelease.opened.words) : null;
    if (bought && bought.amount < sales.value && !amounts[0].one_offs?.some((o) => o.what === 'bought')) amounts[0].one_offs = [...(amounts[0].one_offs ?? []), bought];

    const own = alongside(pairOfQuarters(income));
    const net = alongside(pairOfQuarters(quartersOf(['NetIncomeLoss'])));
    const instead = () => quarterFigure('pretax_profit', alongside(pairOfQuarters(quartersOf(PRETAX_TAGS))));
    const statement = published.flatMap(({ at, opened }) => ('release' in opened && opened.release.statement && isAbout(sales!.end, at) ? [{ of: opened.release.statement, published: at, url: opened.url }] : []))[0] ?? null;
    const checked = await againstStatement([...amounts, ...figureEvidence('operating_profit', own, 'quarter', 'USD', name, fromRelease ? salesUrl : linkTo(own?.accn))], statement, async () => instead());
    const profit = checked.amounts.find((e) => e.figure?.kind === 'operating_profit');
    // Without the income statement to look at, a lender's figure and one below the final result are not taken for what the company earned.
    const doubtful = profit && !checked.checked && !fromRelease && (totals && days(Date.parse(totals.end), sales.end) === 0 && totals.operatingLine !== null ? !totals.operatingLine
      : FINANCE.test(all?.sic ?? '') || statement?.of.profit === null || (net !== null && own !== null && own.value > 0 && net.value > own.value));
    amounts.splice(0, amounts.length, ...(doubtful ? [...checked.amounts.filter((e) => e !== profit), ...instead()] : checked.amounts));
    if (!own) amounts.push(...instead());
    else if (!amounts.some((e) => e.figure?.kind === 'operating_profit' || e.figure?.kind === 'pretax_profit')) errors.push('incomplete: the filed operating profit could not be confirmed');
    if (!partial && !doubtful && !checked.dropped && service.has(OPERATING)) {
      const margin = quarterly('operating_margin', own ? marginSeries(revenue, income) : [], ctx.now, linkTo(own?.accn));
      if (!margin) errors.push('incomplete: no usable quarterly operating income');
      found.push(margin);
    }
    for (const { kind, tag } of EXTRAS) {
      if (kind !== 'backlog') { amounts.push(...quarterFigure(kind, alongside(pairOfQuarters(toQuarters(factsOf(tag)))))); continue; }
      const orders = alongside(pairOfLevels(toLevels(factsOf(tag))));
      // A small remainder of contracts explains nothing at a company that does not work from an order book.
      if (orders && (orders.value >= 4 * sales.value || !all?.sic || WORKS_TO_ORDER.test(all.sic))) amounts.push(...figureEvidence(kind, orders, 'quarter', 'USD', name, linkTo(undefined)));
    }
  } else if (newestForm === '10-Q') errors.push(`incomplete: the sales of the quarter to ${covered} could not be read`);
  else {
    // Companies listed at home and abroad report once a year, mostly under international rules and in their own currency.
    const newest = recent ? recent.form.indexOf('20-F') : -1;
    let opened: Promise<(tag: string) => Record<string, Fact[]>> | null = null;
    const openReport = () => (opened ??= ctx.http.text(filingUrl(cik, recent!, newest).replace(/\.html?$/, '_htm.xml'),
      { ...opts, ttlSeconds: 0, timeoutMs: 10_000, retries: 1 }).then((xml) => factsInReport(xml, recent!.filingDate[newest])));
    for (const { kind, ifrs, gaap } of YEARLY) {
      if (kind === 'operating_profit' && totals?.operatingLine === false) continue;
      let international = await yearly(ifrs, (tag) => units('ifrs-full', tag));
      // A report comes out within half a year of the year it covers. If the figures are older than that, the data service missed it.
      if (newest >= 0 && days(international.best?.pair.end ?? 0, Date.parse(recent!.filingDate[newest])) > 300) {
        const own = await yearly(ifrs, async (tag) => (await openReport())(tag));
        if (own.best) international = own;
        else if (own.failure) errors.push(own.failure);
      }
      const usable = (y: typeof international) => (recentEnough(y.best?.pair ?? null, MAX_YEAR_AGE_DAYS) ? y.best : null);
      // Alibaba and others use US rules. Those answers are remembered from above.
      const american = usable(international) ? null : await yearly(gaap, async (tag) => { const known = await units('us-gaap', tag); return { ...known, USD: withOwn(tag, known.USD ?? []) }; });
      const best = usable(international) ?? (american && usable(american));
      if (best) amounts.push(...figureEvidence(kind, best.pair, 'year', best.unit, name, linkTo(best.pair.accn)));
      else {
        const old = Math.max(international.best?.pair.end ?? 0, american?.best?.pair.end ?? 0);
        errors.push(international.failure ?? american?.failure ?? `incomplete: ${old ? `newest yearly figure for ${kind} ends ${isoDate(old)}` : `no yearly figure for ${kind} under the names we know`}`);
      }
    }
    withReport(amounts.find((e) => e.figure?.kind === 'sales'), inReport);
  }
  for (const { type, tags, level } of partial ? [] : FIGURES) {
    const failure = tags.find((tag) => failures.has(tag));
    if (failure) issue(failures.get(failure));
    const series = tags.map((tag) => shareOfRevenue(level ? toLevels(factsOf(tag)) : trailingYear(toQuarters(factsOf(tag))), revenue));
    found.push(series.map((points) => quarterly(type, points, ctx.now, linkTo(undefined))).find((m) => m !== null) ?? null);
  }

  const profitNow = amounts.find((e) => e.figure?.kind === 'operating_profit')?.figure;
  const reported = profitNow?.value != null && profitNow.prior !== null ? { value: profitNow.value, prior: profitNow.prior } : null;
  const read = items.map(({ e, opened }) => (opened ? withRelease(e, opened, revenue, reported, errors) : e));
  const examined = (recent?.form.length ?? 0) + SALES_TAGS.reduce((n, tag) => n + toQuarters(service.get(tag) ?? []).length, 0);
  return output(ctx, found.filter((m) => m !== null), [...read, ...amounts], errors, examined);
};
