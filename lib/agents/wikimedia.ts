import { z } from 'zod';
import { pageFor, WIKI_HEADERS, WIKI_LIMIT } from './entity';
import { fetchJson, HttpError } from './http';
import { type Agent, AgentIssue, DAY, evidence, isoDate, lastDay, MIN_HISTORY, output, startOfDay, trailingWindows, windowDays } from './shared';

const viewsSchema = z.object({ items: z.array(z.object({ timestamp: z.string(), views: z.number() })) });
const HISTORY = 12;

export const wikimedia: Agent = async (ctx) => {
  // Ask again only if the first lookup got no answer. "No such page" is an answer.
  const title = ctx.entity.wikipedia_title === undefined ? (await pageFor(ctx.entity, ctx.mission.target_type, ctx.http, ctx.signal)).title : ctx.entity.wikipedia_title;
  if (!title) throw new AgentIssue('no_page', 'no confident article match');

  const today = startOfDay(ctx.now);
  const days = windowDays(ctx.mission.horizon_days);
  const compact = (ms: number) => isoDate(ms).replaceAll('-', '');
  const path = encodeURIComponent(title.replaceAll(' ', '_'));
  // The extra days allow for figures that are published late.
  const from = today - ((HISTORY + 1) * days + 4) * DAY;
  let items;
  try {
    ({ items } = await fetchJson(ctx.http,
      `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${path}/daily/${compact(from)}/${compact(today - DAY)}`,
      viewsSchema, { source: 'WIKIMEDIA', ttlSeconds: 6 * 3600, limit: WIKI_LIMIT, headers: WIKI_HEADERS, signal: ctx.signal }));
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) throw new AgentIssue('no_results', 'no page views recorded');
    throw e;
  }
  const views = new Map(items.map((i) => [Date.parse(`${i.timestamp.slice(0, 4)}-${i.timestamp.slice(4, 6)}-${i.timestamp.slice(6, 8)}`), i.views]));
  const recorded = [...views.keys()].filter((d) => Number.isFinite(d) && d < today);
  if (recorded.length === 0) throw new AgentIssue('no_results', 'no page views recorded');
  const first = Math.min(...recorded);
  const newest = Math.max(...recorded);
  // Days without a single view are simply absent, but nothing for days on end means the feed is behind.
  const end = Math.max(newest + DAY, today - 3 * DAY);

  // Drop windows from before the article existed.
  const windows = trailingWindows(end, days, HISTORY).filter((w, i) => i === 0 || w.start >= first);
  if (windows.length <= MIN_HISTORY) throw new AgentIssue('no_results', 'too little page view history');
  const means = windows.map((w) => {
    let sum = 0;
    for (let d = w.start; d < w.end; d += DAY) sum += views.get(d) ?? 0;
    return sum / days;
  });
  const url = `https://en.wikipedia.org/wiki/${path}`;
  return output(ctx, [{
    type: 'public_attention', value: means[0], timestamp: new Date(newest).toISOString(), windowDays: days, url,
    history: means.slice(1).map((value, i) => ({ ts: lastDay(windows[i + 1]), value })).reverse(),
  }], [evidence('WIKIMEDIA', title, `Wikipedia article: ${title}`, url, null)], [], items.length);
};
