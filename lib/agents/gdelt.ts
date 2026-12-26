import { isCompany } from '@/lib/catalog/sources';
import { articlesSchema, headlinesUrl, pickHeadlines } from './headlines';
import { fetchJson, HttpError } from './http';
import { type Agent, AgentIssue, evidence, output } from './shared';

/** GDELT reports problems as plain sentences, sometimes with HTTP 200. */
function translate(e: unknown): unknown {
  if (!(e instanceof HttpError) || e.kind !== 'not_json' || !e.body) return e;
  if (/limit requests|too many requests/i.test(e.body)) return new HttpError('rate_limited', 'api.gdeltproject.org: asked to slow down');
  if (/too short/i.test(e.body)) return new AgentIssue('too_short', 'search phrase too short');
  return new HttpError('schema', 'api.gdeltproject.org: query was rejected');
}

/** One question only: the service wants six seconds between them, and a second one would hold up the brief. */
export const gdelt: Agent = async (ctx) => {
  const url = headlinesUrl(ctx.entity.name);
  if (!url) throw new AgentIssue('too_short', 'search phrase too short');
  let articles;
  try {
    ({ articles = [] } = await fetchJson(ctx.http, url, articlesSchema, { source: 'GDELT', ttlSeconds: 6 * 3600, limit: { max: 1, windowSeconds: 6 }, retries: 0, timeoutMs: 20_000, signal: ctx.signal }));
  } catch (e) { throw translate(e); }
  const items = pickHeadlines(articles, ctx.entity.name, isCompany(ctx.mission.target_type), { ticker: ctx.entity.ticker ?? undefined }).map((h) => evidence('GDELT', h.url, h.title, h.url, h.date));
  if (items.length === 0) throw new AgentIssue('no_results', 'no recent headlines');
  return output(ctx, [], items, [], articles.length);
};
