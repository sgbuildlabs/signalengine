import { z } from 'zod';
import type { EvidenceItem } from '@/lib/types/contracts';
import { fetchJson } from './http';
import { type Agent, countMeasurement, countWindows, DAY, evidence, isoDate, output, quoted, safeUrl, startOfDay, trailingWindows, windowDays } from './shared';

const searchSchema = z.object({
  total_count: z.number().int().nonnegative(),
  incomplete_results: z.boolean(),
  items: z.array(z.object({ full_name: z.string(), html_url: z.string(), description: z.string().nullish(), created_at: z.string().nullish() })),
});
const HISTORY = 8;
/** One request per window. Without a token only ten a minute are allowed, so five each lets two runs share a minute. */
const HISTORY_NO_TOKEN = 4;

export const github: Agent = async (ctx) => {
  const token = process.env.GITHUB_TOKEN?.trim();
  const days = windowDays(ctx.mission.horizon_days);
  const windows = trailingWindows(startOfDay(ctx.now), days, token ? HISTORY : HISTORY_NO_TOKEN);
  const term = quoted(ctx.entity.name);
  let items: EvidenceItem[] = [];
  let truncated = false;
  const { counts, issue } = await countWindows(windows, async (w, i) => {
    const params = new URLSearchParams({
      q: `${term} created:${isoDate(w.start)}..${isoDate(w.end - DAY)}`, per_page: i === 0 ? '5' : '1', sort: 'stars', order: 'desc',
    });
    const r = await fetchJson(ctx.http, `https://api.github.com/search/repositories?${params}`, searchSchema, {
      source: 'GITHUB', ttlSeconds: 12 * 3600, limit: { max: token ? 28 : 10, windowSeconds: 60 }, signal: ctx.signal, ...(!token && { maxWaitMs: 40_000 }),
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token && { Authorization: `Bearer ${token}` }) },
    });
    truncated ||= r.incomplete_results;
    if (i === 0) {
      items = r.items.flatMap((x) => {
        const url = safeUrl(x.html_url);
        return url ? [evidence('GITHUB', x.full_name, x.description ? `${x.full_name}: ${x.description}` : x.full_name, url, x.created_at ?? null)] : [];
      });
    }
    return r.total_count;
  }, 2);
  const errors = [...(issue ? [issue] : []), ...(truncated ? ['incomplete: search timed out on some periods, counts may be low'] : [])];
  const page = `https://github.com/search?${new URLSearchParams({ q: term, type: 'repositories' })}`;
  const m = countMeasurement('open_source_activity', windows, counts, days, page);
  return output(ctx, m ? [m] : [], items, errors, counts.reduce((a, b) => a + b, 0));
};
