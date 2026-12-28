import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem } from '@/lib/types/contracts';
import { submissionsSchema } from './edgar';
import { resolveCompany, SEC_LIMIT, secHeaders } from './entity';
import { fetchJson, HttpError, type HttpOptions } from './http';
import { INDUSTRIES, type Industry, industryOfDescription, industryOfName, industryOfSic } from './industries';
import { type Agent, type AgentContext, AgentIssue, DAY, describeError, evidence, isoDate, type Measurement, MIN_HISTORY, output } from './shared';

const HISTORY = 12;
interface Reading { end: number; value: number }

/** Periodic readings: the newest is judged against up to a year of earlier ones. */
function measured(type: string, readings: Reading[], days: number, url: string): Measurement | null {
  const last = readings.at(-1);
  if (!last || readings.length <= MIN_HISTORY) return null;
  return {
    type, value: last.value, timestamp: new Date(last.end).toISOString(), windowDays: days, url,
    history: readings.slice(-1 - HISTORY, -1).map((r) => ({ ts: new Date(r.end).toISOString(), value: r.value })),
  };
}

async function industryFor(ctx: AgentContext): Promise<Industry | null> {
  if (ctx.mission.target_type === 'sector') return industryOfName(ctx.entity.name);
  if (!isCompany(ctx.mission.target_type)) return null;
  // Hospitals and private companies have no industry code on file, but their description names the trade.
  // A charity or a city does many things, and the first one named is not its trade.
  const place = /^(?:city|county|state|town|village) of\b/i.test(ctx.entity.name);
  const charity = /\b(?:humanitarian|charitable organi[sz]ation|non-?profit|not-for-profit)\b/i.test(ctx.entity.description ?? '');
  const described = () => {
    const found = ctx.entity.description ? industryOfDescription(ctx.entity.description) : null;
    return place || (charity && (found === 61 || found === 31)) ? null : found;
  };
  const headers = secHeaders();
  const cik = ctx.entity.cik !== undefined ? ctx.entity.cik : (headers ? (await resolveCompany(ctx.entity.name, ctx.http, ctx.signal))?.cik : null);
  if (!cik || !headers) return described();
  const { sic } = await fetchJson(ctx.http, `https://data.sec.gov/submissions/CIK${cik}.json`, submissionsSchema,
    { source: 'EDGAR', ttlSeconds: 6 * 3600, limit: SEC_LIMIT, headers, signal: ctx.signal });
  return industryOfSic(sic) ?? described();
}

// ---------- Census Bureau: Business Trends and Outlook Survey ----------
const SURVEY = 'https://www.census.gov/hfp/btos';
const periodsSchema = z.array(z.object({ PERIOD_ID: z.string(), COLLECTION_END: z.string() }));
// A period without published results answers null.
const answersSchema = z.record(z.string(), z.object({
  QUESTION: z.string(), ANSWER: z.string(), ESTIMATE_PERCENTAGE: z.string().nullable(), INDEX_ESTIMATE_PERCENTAGE: z.string().nullish(),
})).nullable();
type Answers = NonNullable<z.infer<typeof answersSchema>>;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** "31-JUL-22 12.00.00.000000 AM" */
export function parseSurveyDate(s: string): number {
  const m = /^(\d{1,2})-([A-Z]{3})-(\d{2})\b/i.exec(s);
  const month = m ? MONTHS.indexOf(m[2].toUpperCase()) : -1;
  return m && month >= 0 ? Date.UTC(2000 + Number(m[3]), month, Number(m[1])) : NaN;
}
const number = (s: string | null | undefined) => (s === null || s === undefined || s === '' ? NaN : Number(s));
/** Score from 0 (all poor) to 100 (all excellent), as the Bureau publishes it with every answer. */
const performance = (a: Answers) => number(Object.values(a).find((x) => /describe this business's current performance/i.test(x.QUESTION))?.INDEX_ESTIMATE_PERCENTAGE);
/**
 * Until October 2025 the survey asked about AI "in producing goods or services", which far fewer firms said yes to. Those periods
 * are not comparable. The later change of name (it now says "Super Intelligence, formerly AI") left the level where it was.
 */
const aiUse = (a: Answers) => number(Object.values(a).find((x) => x.ANSWER === 'Yes' && /^In the last two weeks, did this business use .*in any of its business functions/i.test(x.QUESTION))?.ESTIMATE_PERCENTAGE);

async function survey(ctx: AgentContext, industry: Industry, errors: string[]): Promise<Array<Measurement | null>> {
  const opts: HttpOptions = { source: 'CENSUS', limit: { max: 120, windowSeconds: 60 }, signal: ctx.signal, retries: 1 };
  const periods = (await fetchJson(ctx.http, `${SURVEY}/api/periods`, periodsSchema, { ...opts, ttlSeconds: 86_400 }))
    .map((p) => ({ id: p.PERIOD_ID, end: parseSurveyDate(p.COLLECTION_END) }))
    .filter((p) => /^\d+$/.test(p.id) && p.end < Number(ctx.now)).sort((a, b) => b.end - a.end)
    // Results come out a few days after a period ends, so the newest may still be empty.
    .slice(0, HISTORY + 2);
  const replies = await Promise.allSettled(periods.map(async (p) => {
    // A published period is never revised; one that has just ended may be filled in any day.
    const ttlSeconds = Number(ctx.now) - p.end > 30 * DAY ? 30 * 86_400 : 3 * 3600;
    const answers = await fetchJson(ctx.http, `${SURVEY}/api/periods/${p.id}/data/naics2/${industry}`, answersSchema, { ...opts, ttlSeconds });
    return { end: p.end, answers };
  }));
  // As with counts elsewhere, history stops at the first period that could not be read.
  const broken = replies.findIndex((r) => r.status === 'rejected');
  const answered = replies.slice(0, broken < 0 ? undefined : broken).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (broken >= 0) {
    const { reason } = replies[broken] as PromiseRejectedResult;
    if (answered.filter((a) => a.answers).length <= MIN_HISTORY) throw reason;
    errors.push(describeError(reason).text);
  }
  const readings = (read: (a: Answers) => number) => answered.flatMap(({ end, answers }) => {
    const value = answers ? read(answers) : NaN;
    return Number.isFinite(value) ? [{ end, value }] : [];
  }).reverse();
  return [measured('sector_outlook', readings(performance), 14, `${SURVEY}/data`), measured('sector_ai_use', readings(aiUse), 14, `${SURVEY}/data`)];
}

// ---------- Bureau of Labor Statistics ----------
const blsSchema = z.object({
  status: z.string(), message: z.array(z.string()).optional(),
  Results: z.object({ series: z.array(z.object({ seriesID: z.string(), data: z.array(z.object({ year: z.string(), period: z.string(), value: z.string() })) })).optional() }).optional(),
});
const IT_JOBS = 'CES6054150001';
/** Sectors with a seasonally adjusted series. Professional services are left out: the economic backdrop already covers them. */
const OPENINGS: Partial<Record<Industry, string>> = { 23: '230000', 31: '300000', 44: '440000', 62: '620000', 72: '720000' };

async function labor(ctx: AgentContext, key: string, industry: Industry | null): Promise<Array<Measurement | null>> {
  const openings = industry && OPENINGS[industry] ? `JTS${OPENINGS[industry]}000000000JOL` : null;
  const year = ctx.now.getUTCFullYear();
  const reply = await fetchJson(ctx.http, 'https://api.bls.gov/publicAPI/v2/timeseries/data/', blsSchema, {
    // Refusals arrive as HTTP 200 and must not be remembered. The message may repeat the key, so it goes no further.
    refusal: (value) => {
      const { status, message } = value as z.infer<typeof blsSchema>;
      return status === 'REQUEST_SUCCEEDED' ? null
        : new HttpError(message?.some((m) => /threshold/i.test(m)) ? 'rate_limited' : message?.some((m) => /key/i.test(m)) ? 'key_refused' : 'http', 'api.bls.gov: request was refused');
    },
    source: 'BLS', ttlSeconds: 12 * 3600, limit: { max: 20, windowSeconds: 60 }, method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctx.signal, retries: 1,
    body: JSON.stringify({ seriesid: [IT_JOBS, ...(openings ? [openings] : [])], startyear: String(year - 2), endyear: String(year), registrationkey: key }),
  });
  const read = (type: string, id: string) => measured(type, (reply.Results?.series?.find((s) => s.seriesID === id)?.data ?? []).flatMap((d) => {
    const month = /^M(0[1-9]|1[0-2])$/.exec(d.period);
    // Months lost to the 2025 government shutdown carry a dash.
    const value = Number(d.value.replace(/,/g, ''));
    return month && d.value.trim() !== '' && Number.isFinite(value) ? [{ end: Date.UTC(Number(d.year), Number(month[1]), 0), value }] : [];
  }).sort((a, b) => a.end - b.end), 30, `https://data.bls.gov/timeseries/${id}`);
  return [read('it_services_jobs', IT_JOBS), ...(openings ? [read('sector_job_openings', openings)] : [])];
}

// ---------- Census Bureau: economic indicators ----------
const tableSchema = z.array(z.array(z.string().nullable()));
/** "2026-Q3" or "2026-11" -> last day of the period */
export function parseCensusTime(s: string): number {
  const m = /^(\d{4})-(?:Q([1-4])|(\d{2}))$/.exec(s);
  return m ? Date.UTC(Number(m[1]), m[2] ? Number(m[2]) * 3 : Number(m[3]), 0) : NaN;
}

async function indicator(ctx: AgentContext, key: string, dataset: string, category: string, kind: string, adjusted: 'yes' | 'no', years: number): Promise<Reading[]> {
  const params = new URLSearchParams({
    // The place is required for some datasets. Census returns the columns that are filtered on as well.
    get: 'cell_value,time_slot_id', for: 'us:*', category_code: category, data_type_code: kind, seasonally_adj: adjusted,
    time: `from ${ctx.now.getUTCFullYear() - years}`, key,
  });
  const [header = [], ...rows] = await fetchJson(ctx.http, `https://api.census.gov/data/timeseries/eits/${dataset}?${params}`, tableSchema,
    { source: 'CENSUS_DATA', ttlSeconds: 12 * 3600, limit: { max: 20, windowSeconds: 60 }, signal: ctx.signal, retries: 1 });
  const at = (name: string) => header.indexOf(name);
  const [value, time, cat, type, adj] = ['cell_value', 'time', 'category_code', 'data_type_code', 'seasonally_adj'].map(at);
  if (value < 0 || time < 0) throw new HttpError('schema', 'api.census.gov: reply was not the expected table');
  const readings = new Map<number, number>();
  for (const r of rows) {
    if ((cat >= 0 && r[cat] !== category) || (type >= 0 && r[type] !== kind) || (adj >= 0 && r[adj] !== adjusted)) continue;
    const end = parseCensusTime(r[time] ?? '');
    const v = number(r[value]);
    if (Number.isFinite(end) && Number.isFinite(v)) readings.set(end, v);
  }
  return [...readings].map(([end, v]) => ({ end, value: v })).sort((a, b) => a.end - b.end);
}

async function servicesRevenue(ctx: AgentContext, key: string): Promise<Array<Measurement | null>> {
  const revenue = await indicator(ctx, key, 'qss', '5415T', 'QREV', 'no', 5);
  const growth = revenue.flatMap((r) => {
    const before = revenue.find((p) => Math.abs((r.end - p.end) / DAY - 365) <= 3);
    return before && before.value > 0 ? [{ end: r.end, value: (r.value / before.value - 1) * 100 }] : [];
  });
  return [measured('it_services_revenue', growth, 91, 'https://www.census.gov/services/index.html')];
}
const equipmentOrders = async (ctx: AgentContext, key: string) =>
  [measured('equipment_orders', await indicator(ctx, key, 'advm3', 'NXA', 'NO', 'yes', 2), 30, 'https://www.census.gov/manufacturing/m3/adv/index.html')];

export const sector: Agent = async (ctx) => {
  const bls = process.env.BLS_API_KEY?.trim();
  const census = process.env.CENSUS_API_KEY?.trim();
  const errors: string[] = [];
  const industry = await industryFor(ctx).catch((e: unknown) => {
    if (!bls && !census) throw e;
    errors.push(describeError(e).text);
    return null;
  });
  if (!industry && !bls && !census) throw new AgentIssue('no_sector', 'no industry known for this target');

  const answers = await Promise.allSettled([
    ...(industry ? [survey(ctx, industry, errors)] : []), ...(bls ? [labor(ctx, bls, industry)] : []), ...(census ? [servicesRevenue(ctx, census), equipmentOrders(ctx, census)] : []),
  ]);
  const failed = answers.flatMap((a) => (a.status === 'rejected' ? [a.reason as unknown] : []));
  if (failed.length === answers.length) throw failed[0];
  errors.push(...failed.map((e) => describeError(e).text));
  const found = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : [])).filter((m) => m !== null);

  const name = industry ? INDUSTRIES[industry] : '';
  const titles: Record<string, (v: number) => string> = {
    sector_outlook: (v) => `US firms in ${name} rate their business ${v.toFixed(0)} out of 100`,
    sector_ai_use: (v) => `${v.toFixed(0)}% of US firms in ${name} use AI`,
    sector_job_openings: (v) => `${Math.round(v).toLocaleString('en-US')} thousand open jobs in US ${name}`,
    it_services_jobs: (v) => `${Math.round(v).toLocaleString('en-US')} thousand people work in US IT services`,
    it_services_revenue: (v) => `US IT services revenue ${v < 0 ? 'fell' : 'grew'} ${Math.abs(v).toFixed(1)}% in a year`,
    equipment_orders: (v) => `US businesses ordered $${(v / 1000).toFixed(1)} billion of equipment in the month`,
  };
  const items: EvidenceItem[] = found.map((m) => evidence('SECTOR', `${m.type}-${isoDate(Date.parse(m.timestamp))}`, titles[m.type](m.value), m.url!, m.timestamp, [m.type]));
  return output(ctx, found, items, errors, found.reduce((n, m) => n + m.history.length + 1, 0));
};
