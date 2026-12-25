import { z } from 'zod';
import { describeError, type Agent, DAY, evidence, isoDate, type Measurement, MIN_HISTORY, output, trailingWindows, windowDays } from './shared';
import { fetchJson, HttpError, type HttpOptions } from './http';

const SERIES = [
  { id: 'INDPRO', type: 'industrial_output', title: 'Industrial production index', monthly: true },
  { id: 'BAA10Y', type: 'credit_spread', title: 'Corporate bond spread over 10-year Treasuries', monthly: false },
  { id: 'JTS540099JOL', type: 'services_job_openings', title: 'Job openings in professional and business services', monthly: true },
] as const;
const HISTORY = 12;

export interface Observation { day: number; value: number }

/** Two columns, date then value; missing readings are "." or empty. */
export function parseFredCsv(csv: string, id: string): Observation[] {
  const [header = '', ...lines] = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (!/^"?(observation_date|DATE)"?,/i.test(header) || !header.includes(id)) throw new HttpError('schema', 'fred.stlouisfed.org: reply was not the expected table');
  return toObservations(lines.map((line) => {
    const [date, value = ''] = line.split(',').map((c) => c.trim().replace(/"/g, ''));
    return { date, value };
  }));
}

const observationsSchema = z.object({ observations: z.array(z.object({ date: z.string(), value: z.string() })) });

const toObservations = (rows: Array<{ date: string; value: string }>): Observation[] => rows.flatMap(({ date, value: raw }) => {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
  const value = raw === '' || raw === '.' ? NaN : Number(raw);
  return Number.isFinite(day) && Number.isFinite(value) ? [{ day, value }] : [];
}).sort((a, b) => a.day - b.day);

/** With a key: the official service. Without one: the public chart download, which does not answer every hosting provider. */
async function fetchSeries(ctx: Parameters<Agent>[0], id: string, from: string): Promise<Observation[]> {
  const opts: HttpOptions = { source: 'FRED', ttlSeconds: 6 * 3600, limit: { max: 60, windowSeconds: 60 }, signal: ctx.signal, timeoutMs: 8_000 };
  const key = process.env.FRED_API_KEY?.trim();
  if (key) {
    const params = new URLSearchParams({ series_id: id, api_key: key, file_type: 'json', observation_start: from });
    return toObservations((await fetchJson(ctx.http, `https://api.stlouisfed.org/fred/series/observations?${params}`, observationsSchema, { ...opts, retries: 1 })).observations);
  }
  return parseFredCsv(await ctx.http.text(`https://fred.stlouisfed.org/graph/fredgraph.csv?${new URLSearchParams({ id, cosd: from })}`, { ...opts, retries: 0 }), id);
}

/** Monthly readings are dated the 1st but describe the whole month. */
function monthEnd(day: number): string {
  const d = new Date(day);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString();
}

export function monthlyMeasurement(type: string, obs: Observation[], url: string): Measurement | null {
  const last = obs.at(-1);
  if (!last || obs.length <= MIN_HISTORY) return null;
  return {
    type, value: last.value, timestamp: monthEnd(last.day), windowDays: 30, url,
    history: obs.slice(-1 - HISTORY, -1).map((o) => ({ ts: monthEnd(o.day), value: o.value })),
  };
}

/** Windows end at the newest reading, because daily series arrive a day or more late. */
export function dailyMeasurement(type: string, obs: Observation[], days: number, url: string): Measurement | null {
  const newest = obs.at(-1)?.day;
  if (newest === undefined) return null;
  const points: Array<{ ts: string; value: number }> = [];
  for (const w of trailingWindows(newest + DAY, days, HISTORY)) {
    const inside = obs.filter((o) => o.day >= w.start && o.day < w.end);
    if (inside.length === 0) break;
    points.push({ ts: new Date(inside[inside.length - 1].day).toISOString(), value: inside.reduce((s, o) => s + o.value, 0) / inside.length });
  }
  if (points.length <= MIN_HISTORY) return null;
  return { type, value: points[0].value, timestamp: points[0].ts, windowDays: days, url, history: points.slice(1).reverse() };
}

export const fred: Agent = async (ctx) => {
  const days = windowDays(ctx.mission.horizon_days);
  const from = `${ctx.now.getUTCFullYear() - 2}-01-01`;
  const results = await Promise.allSettled(SERIES.map(async (s) => {
    const obs = (await fetchSeries(ctx, s.id, from)).filter((o) => o.day <= ctx.now.getTime());
    const url = `https://fred.stlouisfed.org/series/${s.id}`;
    const m = s.monthly ? monthlyMeasurement(s.type, obs, url) : dailyMeasurement(s.type, obs, days, url);
    return { s, m, url, examined: obs.length };
  }));
  const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = results.find((r) => r.status === 'rejected');
  if (ok.length === 0 && failed) throw failed.reason;
  const errors = results.flatMap((r) => (r.status === 'rejected' ? [describeError(r.reason).text]
    : r.value.m ? [] : [`incomplete: too few readings for ${r.value.s.id}`]));
  const used = ok.flatMap((r) => (r.m ? [{ ...r, m: r.m }] : []));
  return output(ctx, used.map((r) => r.m),
    used.map((r) => evidence('FRED', r.s.id, `${r.s.title}, latest reading ${isoDate(Date.parse(r.m.timestamp))}`, r.url, r.m.timestamp, [r.s.type])),
    errors, ok.reduce((n, r) => n + r.examined, 0));
};
