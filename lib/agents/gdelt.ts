import { z } from 'zod';
import type { EvidenceItem } from '@/lib/types/contracts';
import { fetchJson, HttpError, type HttpOptions } from './http';
import {
  type Agent, AgentIssue, DAY, describeError, evidence, lastDay, type Measurement, MIN_HISTORY, output, phrase, safeUrl, startOfDay, trailingWindows,
  type Window, windowDays,
} from './shared';

// GDELT answers {} when nothing matches.
const timelineSchema = z.object({
  timeline: z.array(z.object({ series: z.string().optional(), data: z.array(z.object({ date: z.string(), value: z.number() })) })).optional(),
});
const articlesSchema = z.object({
  articles: z.array(z.object({ url: z.string(), title: z.string(), seendate: z.string().optional(), domain: z.string().optional() })).optional(),
});

const HISTORY = 11;

/** "20261210T000000Z" -> epoch ms */
export function parseGdeltDate(s: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?(\d{2})?Z?$/.exec(s);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) : NaN;
}

/** Letters, digits and hyphens only: colons, brackets and signs are query operators. Single words must stay unquoted. */
export function gdeltQuery(name: string): string {
  const words = phrase(name).replace(/[^\p{L}\p{N}-]+/gu, ' ').replace(/(^|\s)-+|-+(?=\s|$)/g, '$1').trim().replace(/\s+/g, ' ');
  if (words.length < 2) throw new AgentIssue('too_short', 'search phrase too short');
  return /[\s-]/.test(words) || /^(or|and|not)$/i.test(words) ? `"${words}"` : words;
}

/** GDELT reports problems as plain sentences, sometimes with HTTP 200. */
function translate(e: unknown): unknown {
  if (!(e instanceof HttpError) || e.kind !== 'not_json' || !e.body) return e;
  if (/limit requests|too many requests/i.test(e.body)) return new HttpError('rate_limited', 'api.gdeltproject.org: asked to slow down');
  if (/too short/i.test(e.body)) return new AgentIssue('too_short', 'search phrase too short');
  return new HttpError('schema', 'api.gdeltproject.org: query was rejected');
}

type Daily = Map<number, number>;
function toDaily(t: z.infer<typeof timelineSchema>, today: number): Daily {
  const sums = new Map<number, { sum: number; n: number }>();
  for (const p of t.timeline?.[0]?.data ?? []) {
    const day = startOfDay(parseGdeltDate(p.date));
    // Today is still being written.
    if (!Number.isFinite(day) || day >= today) continue;
    const s = sums.get(day) ?? { sum: 0, n: 0 };
    sums.set(day, { sum: s.sum + p.value, n: s.n + 1 });
  }
  return new Map([...sums].map(([d, s]) => [d, s.sum / s.n]));
}

/** Weighted mean over a window; null when fewer than half its days were reported. */
function average(daily: Daily, w: Window, weight: (day: number) => number): number | null {
  let sum = 0;
  let total = 0;
  let reported = 0;
  for (let d = w.start; d < w.end; d += DAY) {
    const v = daily.get(d);
    if (v === undefined) continue;
    reported++;
    sum += v * weight(d);
    total += weight(d);
  }
  return reported * 2 * DAY >= w.end - w.start && total > 0 ? sum / total : null;
}

function measure(type: string, url: string, daily: Daily, windows: Window[], days: number, weight: (day: number) => number = () => 1): Measurement | null {
  const values: number[] = [];
  for (const w of windows) {
    const v = average(daily, w, weight);
    if (v === null) break;
    values.push(v);
  }
  if (values.length <= MIN_HISTORY) return null;
  const newest = Math.max(...[...daily.keys()].filter((d) => d < windows[0].end));
  return {
    type, value: values[0], timestamp: new Date(newest).toISOString(), windowDays: days, url,
    history: values.slice(1).map((value, i) => ({ ts: lastDay(windows[i + 1]), value })).reverse(),
  };
}

export const gdelt: Agent = async (ctx) => {
  const query = gdeltQuery(ctx.entity.name);
  const today = startOfDay(ctx.now);
  const days = windowDays(ctx.mission.horizon_days);
  const windows = trailingWindows(today, days, HISTORY);
  const stop = new AbortController();
  const opts: HttpOptions = {
    source: 'GDELT', ttlSeconds: 6 * 3600, limit: { max: 1, windowSeconds: 6 }, retries: 1, backoffMs: 7_000,
    // It often takes more than ten seconds to answer, even just to refuse.
    timeoutMs: 20_000, signal: ctx.signal ? AbortSignal.any([ctx.signal, stop.signal]) : stop.signal,
  };
  const url = (params: Record<string, string>) =>
    `https://api.gdeltproject.org/api/v2/doc/doc?${new URLSearchParams({ query, format: 'json', ...params })}`;
  const ask = async <S extends z.ZodType>(params: Record<string, string>, schema: S) => {
    try { return await fetchJson(ctx.http, url(params), schema, opts); } catch (e) { throw translate(e); }
  };

  // The limiter starts one every six seconds, as the service asks; a slow answer does not hold up the next question.
  // Articles before tone: they are the evidence, and time may run out.
  const volumeAsked = ask({ mode: 'timelinevol', timespan: '1y' }, timelineSchema);
  const later = Promise.allSettled([
    ask({ mode: 'artlist', timespan: `${days}d`, maxrecords: '10', sort: 'hybridrel' }, articlesSchema),
    ask({ mode: 'timelinetone', timespan: '1y' }, timelineSchema),
  ]);
  const volume = toDaily(await volumeAsked.catch((e: unknown) => { stop.abort(); throw e; }), today);
  if (![...volume.values()].some((v) => v > 0)) {
    stop.abort();
    throw new AgentIssue('no_results', 'no coverage in the past year');
  }
  const [articlesAnswer, toneAnswer] = await later;
  /** The chart a reader can open to check a measure. */
  const page = (mode: string) => url({ mode, timespan: '1y', format: 'html' });
  const found = [measure('news_velocity', page('timelinevol'), volume, windows, days)];
  const errors: string[] = [];
  let items: EvidenceItem[] = [];
  if (articlesAnswer.status === 'fulfilled') {
    const { articles = [] } = articlesAnswer.value;
    const seen = new Set<string>();
    items = articles.flatMap((a) => {
      const link = safeUrl(a.url);
      const title = a.title.trim().toLowerCase();
      if (!link || !title || seen.has(title)) return [];
      seen.add(title);
      const at = parseGdeltDate(a.seendate ?? '');
      return [evidence('GDELT', link, a.title, link, Number.isFinite(at) ? new Date(at).toISOString() : null)];
    }).slice(0, 5);
  } else {
    errors.push(describeError(articlesAnswer.reason).text);
  }
  if (toneAnswer.status === 'fulfilled') {
    const tone = toDaily(toneAnswer.value, today);
    // A day without articles is reported as tone 0, so days count in proportion to their coverage.
    found.push(measure('news_tone', page('timelinetone'), tone, windows, days, (d) => volume.get(d) ?? 0));
  } else {
    errors.push(describeError(toneAnswer.reason).text);
  }
  if (found.some((m) => m === null)) errors.push('incomplete: too few days of coverage for one measure');
  return output(ctx, found.filter((m) => m !== null), items, errors, volume.size);
};
