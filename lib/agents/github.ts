import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem } from '@/lib/types/contracts';
import { fetchJson, HttpError } from './http';
import {
  type Agent, type AgentContext, AgentIssue, countMeasurement, countWindows, DAY, evidence, isoDate, nameTokens, output, phrase, quoted, safeUrl, startOfDay, startsWithTokens,
  trailingWindows, windowDays,
} from './shared';

const searchSchema = z.object({
  total_count: z.number().int().nonnegative(),
  incomplete_results: z.boolean(),
  items: z.array(z.object({ full_name: z.string(), html_url: z.string(), description: z.string().nullish(), created_at: z.string().nullish() })),
});
const orgSchema = z.object({ login: z.string(), name: z.string().nullish(), is_verified: z.boolean().nullish() });
const HISTORY = 8;
/** One request per window. Without a token only ten a minute are allowed, so five each lets two runs share a minute. */
const HISTORY_NO_TOKEN = 4;

/** Words that may differ between what a company is called and what its account is called. */
const GENERIC = new Set(['systems', 'technologies', 'technology', 'software', 'platforms', 'labs', 'open', 'source', 'opensource', 'oss', 'github']);
function sameCompany(a: string[], b: string[]): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (startsWithTokens(long, short) && long.slice(short.length).every((w) => GENERIC.has(w))) return true;
  // "IBM" and "International Business Machines"
  return short.length === 1 && long.length > 2 && long.map((w) => w[0]).join('') === short[0];
}

/** Names a company is likely to have registered: "Nike" -> nike, nike-inc, nikeinc, nikehq. */
export function orgCandidates(name: string): string[] {
  const words = nameTokens(name).map((w) => w.replace(/[^a-z0-9]/g, '')).filter(Boolean);
  if (words.length === 0) return [];
  const joined = words.join('');
  const short = [...words];
  while (short.length > 1 && GENERIC.has(short[short.length - 1])) short.pop();
  return [...new Set([joined, short.join(''), words.join('-'), `${words.join('-')}-inc`, `${joined}inc`, `${joined}hq`])].filter((c) => c.length <= 39);
}

/** The company's own account: GitHub has confirmed it controls its website, and it carries the same name. */
async function officialOrg(ctx: AgentContext, headers: Record<string, string>): Promise<string> {
  const wanted = nameTokens(ctx.entity.name);
  for (const candidate of orgCandidates(ctx.entity.name)) {
    try {
      const org = await fetchJson(ctx.http, `https://api.github.com/orgs/${candidate}`, orgSchema,
        // Its own allowance: running out of lookups must not pause searches.
        { source: 'GITHUB_ORGS', ttlSeconds: 7 * 86_400, missingTtlSeconds: 86_400, limit: { max: headers.Authorization ? 1000 : 50, windowSeconds: 3600 }, signal: ctx.signal, headers, retries: 1, maxWaitMs: 5_000 });
      if (org.is_verified && sameCompany(nameTokens(org.name || org.login), wanted)) return org.login;
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 404)) throw e;
    }
  }
  throw new AgentIssue('no_account', 'no verified organisation carries this name');
}

export const github: Agent = async (ctx) => {
  const token = process.env.GITHUB_TOKEN?.trim();
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token && { Authorization: `Bearer ${token}` }) };
  const days = windowDays(ctx.mission.horizon_days);
  const windows = trailingWindows(startOfDay(ctx.now), days, token ? HISTORY : HISTORY_NO_TOKEN);
  // Anyone can put a company's name on a project, so for companies only their own account counts.
  const org = isCompany(ctx.mission.target_type) ? await officialOrg(ctx, headers) : null;
  const term = org ? `org:${org}` : quoted(ctx.entity.name);
  const searchPage = (q: string) => `https://github.com/search?${new URLSearchParams({ q, type: 'repositories' })}`;
  let items: EvidenceItem[] = [];
  let truncated = false;
  const { counts, issue } = await countWindows(windows, async (w, i) => {
    const q = `${term} created:${isoDate(w.start)}..${isoDate(w.end - DAY)}`;
    const params = new URLSearchParams({ q, per_page: i === 0 && org ? '5' : '1', sort: 'stars', order: 'desc' });
    const r = await fetchJson(ctx.http, `https://api.github.com/search/repositories?${params}`, searchSchema, {
      source: 'GITHUB', ttlSeconds: 12 * 3600, limit: { max: token ? 28 : 10, windowSeconds: 60 }, signal: ctx.signal, headers,
    });
    truncated ||= r.incomplete_results;
    if (i === 0 && org) {
      items = r.items.flatMap((x) => {
        const url = safeUrl(x.html_url);
        return url ? [evidence('GITHUB', x.full_name, x.description ? `${x.full_name}: ${x.description}` : x.full_name, url, x.created_at ?? null)] : [];
      });
    } else if (i === 0 && r.total_count > 0) {
      // Projects by strangers are counted but never recommended one by one: some are spam or worse.
      items = [evidence('GITHUB', `search:${q}`, `New open-source projects mentioning ${phrase(ctx.entity.name)}`, searchPage(q), null)];
    }
    return r.total_count;
  }, 2);
  const errors = [...(issue ? [issue] : []), ...(truncated ? ['incomplete: search timed out on some periods, counts may be low'] : [])];
  const m = countMeasurement('open_source_activity', windows, counts, days, searchPage(term));
  return output(ctx, m ? [m] : [], items, errors, counts.reduce((a, b) => a + b, 0));
};
