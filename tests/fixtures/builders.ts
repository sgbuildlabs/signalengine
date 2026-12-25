import type { Mission, ResolvedEntity, TargetType } from '@/lib/types/contracts';
import { createHttpClient, type HttpClient } from '@/lib/agents/http';
import { createMemoryCache, createMemoryLimiter } from '@/lib/agents/http-memory';

export const DAY = 86_400_000;
export const NOW = new Date('2026-06-10T15:30:00Z');
export const TODAY = Date.parse('2026-06-10');
export const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const mission = (over: Partial<Mission> = {}): Mission => ({
  role: 'client_partner', business_situation: 'qbr', target_type: 'client', target: 'Example Corp', business_question: 'growth',
  horizon_days: 90, selected_dimensions: ['account_growth'], ...over,
});
export const entity = (name = 'Example Corp', over: Partial<ResolvedEntity> = {}): ResolvedEntity => ({ key: name.toLowerCase(), name, ...over });

export type Reply = unknown | Response | Error;
/** Test client over a fake network. The handler returns JSON data, a Response, or an Error to throw. Waiting is instant. */
export function fakeHttp(handler: (url: URL, init: RequestInit) => Reply): { http: HttpClient; calls: Array<{ url: URL; init: RequestInit }>; waits: number[] } {
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  const waits: number[] = [];
  let clock = Number(NOW);
  const now = () => clock;
  const http = createHttpClient({
    cache: createMemoryCache(now), limiter: createMemoryLimiter(now), now,
    sleep: async (ms) => { waits.push(ms); clock += ms; },
    fetch: (async (input: string, init: RequestInit) => {
      const url = new URL(input);
      calls.push({ url, init });
      const reply = handler(url, init);
      if (reply instanceof Error) throw reply;
      return reply instanceof Response ? reply : Response.json(reply);
    }) as typeof fetch,
  });
  return { http, calls, waits };
}

/** GDELT timeline with one point per day for the past year, today's partial day included. */
export const gdeltTimeline = (series: string, value: (daysAgo: number) => number) => ({
  query_details: { title: '"example corp"', date_resolution: 'day' },
  timeline: [{ series, data: Array.from({ length: 365 }, (_, i) => 364 - i).map((ago) => ({ date: `${iso(TODAY - ago * DAY).replaceAll('-', '')}T000000Z`, value: value(ago) })) }],
});

export const pageviews = (count: number, views: (daysAgo: number) => number | null) => ({
  items: Array.from({ length: count }, (_, i) => count - i).flatMap((ago) => {
    const v = views(ago);
    return v === null ? [] : [{ project: 'en.wikipedia', article: 'Example', granularity: 'daily', timestamp: `${iso(TODAY - ago * DAY).replaceAll('-', '')}00`, access: 'all-access', agent: 'user', views: v }];
  }),
});

export const wikiPage = (title: string, shortdesc: string, over: Record<string, unknown> = {}) => ({
  batchcomplete: true, query: { pages: [{ pageid: 1, ns: 0, title, pageprops: { 'wikibase-shortdesc': shortdesc }, ...over }] },
});

type FactRow = { start: string; end: string; val: number; accn: string; fy: number; fp: string; form: string; filed: string; frame?: string };
/** companyconcept body from (start, end, value, filed) rows. */
export const concept = (tag: string, rows: Array<[string, string, number, string]>) => ({
  cik: 1, taxonomy: 'us-gaap', tag, label: tag, description: '', entityName: 'EXAMPLE CORP',
  units: { USD: rows.map(([start, end, val, filed]): FactRow => ({ start, end, val, filed, accn: '0000000001-26-000001', fy: 2026, fp: 'Q1', form: '10-Q' })) },
});

/** Columnar submissions body. */
export const submissions = (rows: Array<{ form: string; date: string; items?: string }>, files: unknown[] = []) => ({
  cik: '1', name: 'EXAMPLE CORP', tickers: ['EXM'], filings: {
    recent: {
      accessionNumber: rows.map((_, i) => `0000000001-26-${String(i).padStart(6, '0')}`), filingDate: rows.map((r) => r.date), reportDate: rows.map((r) => r.date),
      form: rows.map((r) => r.form), items: rows.map((r) => r.items ?? ''), primaryDocument: rows.map((_, i) => `exm-${i}.htm`),
    },
    files,
  },
});
