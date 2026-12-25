import { z } from 'zod';
import { fetchJson, type HttpOptions } from './http';
import { type Agent, AgentIssue, countMeasurement, DAY, describeError, evidence, isoDate, output, quoted, startOfDay, trailingWindows, windowDays } from './shared';

const tokenSchema = z.object({ access_token: z.string().min(1) });
const listingSchema = z.object({
  data: z.object({
    after: z.string().nullish(),
    children: z.array(z.object({ data: z.object({ id: z.string(), title: z.string(), permalink: z.string(), created_utc: z.number(), score: z.number().optional() }) })),
  }),
});
const HISTORY = 8;
const MAX_PAGES = 5;
/** Search stops at a few hundred posts (about 250) without saying so; from here on the list may be cut off. */
const POSSIBLY_CAPPED = 200;

export const reddit: Agent = async (ctx) => {
  const id = process.env.REDDIT_CLIENT_ID?.trim();
  const secret = process.env.REDDIT_CLIENT_SECRET?.trim();
  if (!id || !secret) throw new AgentIssue('not_connected', 'REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET are not set');

  const limit = { max: 60, windowSeconds: 60 };
  // Never cached: the reply is a credential.
  const { access_token } = await fetchJson(ctx.http, 'https://www.reddit.com/api/v1/access_token', tokenSchema, {
    source: 'REDDIT', limit, signal: ctx.signal, method: 'POST', body: 'grant_type=client_credentials',
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const opts: HttpOptions = { source: 'REDDIT', limit, signal: ctx.signal, ttlSeconds: 3600, headers: { Authorization: `Bearer ${access_token}` } };

  const today = startOfDay(ctx.now);
  const wanted = windowDays(ctx.mission.horizon_days);
  const errors: string[] = [];
  const posts = new Map<string, { id: string; title: string; permalink: string; created_utc: number; score?: number }>();
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params: URLSearchParams = new URLSearchParams({ q: quoted(ctx.entity.name), sort: 'new', t: 'year', type: 'link', limit: '100', raw_json: '1', ...(after && { after }) });
    try {
      const { data }: z.infer<typeof listingSchema> = await fetchJson(ctx.http, `https://oauth.reddit.com/search?${params}`, listingSchema, opts);
      for (const c of data.children) posts.set(c.data.id, c.data);
      after = data.after ?? null;
    } catch (e) {
      if (posts.size === 0) throw e;
      errors.push(describeError(e).text);
      break;
    }
    if (!after) break;
  }
  if (posts.size === 0) throw new AgentIssue('no_results', 'no posts found');

  // Reddit gives posts, not totals. When there are too many to page through, count over shorter equal windows instead.
  const all = [...posts.values()];
  const complete = !after && posts.size < POSSIBLY_CAPPED;
  const reach = complete ? Infinity : Math.floor((today - Math.min(...all.map((p) => p.created_utc * 1000))) / DAY);
  const days = Math.min(wanted, Math.floor(reach / (HISTORY + 1)));
  if (days < 1) throw new AgentIssue('no_results', `too many posts to count reliably, only ${Math.max(0, reach)} days reachable`);
  const windows = trailingWindows(today, days, HISTORY);
  const inside = (p: { created_utc: number }, w: { start: number; end: number }) => p.created_utc * 1000 >= w.start && p.created_utc * 1000 < w.end;
  const m = countMeasurement('forum_discussion', windows, windows.map((w) => all.filter((p) => inside(p, w)).length), days);
  const items = all.filter((p) => inside(p, windows[0])).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 5)
    .map((p) => evidence('REDDIT', p.id, p.title, new URL(p.permalink, 'https://www.reddit.com').href, isoDate(p.created_utc * 1000)));
  return output(ctx, m ? [m] : [], items, errors, posts.size);
};
