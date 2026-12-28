import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { ResolvedEntity } from '@/lib/types/contracts';
import { displayName, secHeaders } from './entity';
import { fetchJson, HttpError } from './http';
import { type Agent, AgentIssue, coreName, DAY, describeError, evidence, isoDate, nameTokens, output, phrase, quoted, safeUrl, startOfDay } from './shared';

// The SEC runs this search for its own site and does not document it: nothing beyond the count and the hits is relied on.
const searchSchema = z.object({
  timed_out: z.boolean().optional(),
  hits: z.object({
    total: z.object({ value: z.number().int().nonnegative(), relation: z.string().optional() }),
    hits: z.array(z.object({
      _id: z.string(), _score: z.number().nullish(),
      _source: z.object({ adsh: z.string(), ciks: z.array(z.string()).min(1), display_names: z.array(z.string()).min(1), sics: z.array(z.string()).nullish(), file_date: z.string().nullish() }),
    })),
  }),
});
type Hit = z.infer<typeof searchSchema>['hits']['hits'][number];

const DAYS = 90;
const PAGE = 100;
/** Beyond this a phrase is in most companies' reports, as "cybersecurity" is by law, and says nothing about anyone. */
const MAX_DOCUMENTS = 800;
/** Every annual report names its auditor. */
const AUDITORS = /^(?:deloitte|kpmg|pwc|pricewaterhouse ?coopers|ey|ernst (?:and )?young|bdo|rsm|grant thornton|crowe|forvis|marcum|cohn ?reznick|baker tilly|mazars)\b/;
/** Whole industries. Such a word turns up in documents about anything. */
const EVERYDAY = new Set(['retail', 'energy', 'health', 'healthcare', 'technology', 'banking', 'banks', 'insurance', 'education', 'manufacturing', 'transportation', 'transport',
  'agriculture', 'finance', 'media', 'travel', 'construction', 'mining', 'software', 'hardware', 'defense', 'security', 'data', 'cloud', 'privacy', 'automotive', 'logistics', 'government',
  'telecom', 'telecommunications', 'pharma', 'pharmaceuticals', 'services', 'utilities', 'food', 'water', 'housing', 'staffing', 'training', 'research', 'safety', 'compliance', 'risk',
  'innovation', 'infrastructure', 'marketing', 'sales', 'consulting', 'hospitality', 'chemicals', 'materials', 'power', 'electricity', 'oil', 'gas', 'internet', 'networks', 'automation', 'procurement']);
export const isEverydayTopic = (name: string) => { const words = nameTokens(name); return words.length === 0 || (words.length === 1 && EVERYDAY.has(words[0])); };
/** "28 December 2026" */
export const fullDay = (day: string | number) => new Date(day).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const LEGAL = /[,\s]+(?:incorporated|inc|corporation|corp|company|co|llc|l\.l\.c|llp|lp|l\.p|ltd|limited|plc|n\.v|s\.a)\.?$/i;
/** "CME GROUP INC." -> "CME Group". Unlike the name people say, it keeps "Group": nobody knows a firm called "Ball" or "BRC". */
export function filedName(registered: string): string {
  // The extra word keeps the tidying from dropping more than the legal form.
  const full = displayName(`${registered.replace(/\s*\/\s*[A-Z]{2,3}\s*\/?$/, '').replace(/^THE\s+/i, '')} Zz`).replace(/ Zz$/, '').trim();
  const short = full.replace(LEGAL, '');
  return /[\s&-]/.test(short) || short.length > 5 ? short : full;
}

/**
 * Whether the name in a stranger's document can only be this organisation. Its encyclopedia page settles it: the page
 * "Deloitte" belongs to the firm, while "Stripe, Inc." and "Mercury (bank)" say that the plain word means something else.
 */
export function isDistinctive(e: ResolvedEntity): boolean {
  if (e.is_shared || e.is_person || !e.wikipedia_title) return false;
  const words = nameTokens(e.name);
  if (nameTokens(e.wikipedia_title).join(' ') !== words.join(' ')) return false;
  return words.length > 1 || (words[0].length > 3 && phrase(e.wikipedia_title).toLowerCase() === words[0] && !/^(?:discord|indeed|signal|notion|figure|oracle|subway|twitch|chase)$/.test(words[0]));
}

/** Shell companies and funds: they list industries by the hundred and buy nothing. */
const isShell = (h: Hit) => { const codes = h._source.sics ?? []; return codes.length === 0 || codes.every((c) => /^(?:6770|6726|6189|6221)$/.test(c)); };
const nameOf = (h: Hit) => h._source.display_names[0].replace(/\s+\(.*$/, '');
function linkOf(h: Hit): string | null {
  const [, file] = /^[^:]+:([\w.-]+)$/.exec(h._id) ?? [];
  const { adsh, ciks } = h._source;
  return file && /^\d{10}-\d{2}-\d{6}$/.test(adsh) && /^\d{1,10}$/.test(ciks[0]) ? safeUrl(`https://www.sec.gov/Archives/edgar/data/${Number(ciks[0])}/${adsh.replaceAll('-', '')}/${file}`) : null;
}

export const secSearch: Agent = async (ctx) => {
  const { entity } = ctx;
  const company = isCompany(ctx.mission.target_type);
  const headers = secHeaders();
  if (!headers) throw new AgentIssue('not_connected', 'SEC_USER_AGENT is not set');
  if (entity.is_shared || entity.is_person) throw new AgentIssue('not_applicable', 'the name does not say who is meant');
  if (company) {
    // A listed company's own filings are read elsewhere. Without the list, nobody knows whether this is one.
    if (entity.cik !== null) throw new AgentIssue('not_applicable', 'files its own reports, or that is not known');
    if (AUDITORS.test(nameTokens(entity.name).join(' '))) throw new AgentIssue('not_applicable', 'an auditor is named in every report it signs');
    if (!isDistinctive(entity)) throw new AgentIssue('not_applicable', 'the name also means other things');
  }
  const name = phrase(company ? coreName(entity.name) : entity.name);
  if (name.length < 4) throw new AgentIssue('too_short', 'search phrase too short');
  if (!company && isEverydayTopic(name)) throw new AgentIssue('no_results', 'the word is in most filings');

  const end = startOfDay(ctx.now) - DAY;
  const yearAgo = new Date(end).setUTCFullYear(new Date(end).getUTCFullYear() - 1);
  const ask = async (last: number, from: number) => (await fetchJson(ctx.http, `https://efts.sec.gov/LATEST/search-index?${new URLSearchParams({
    q: quoted(name), forms: '10-K,10-Q,8-K', startdt: isoDate(last - (DAYS - 1) * DAY), enddt: isoDate(last), ...(from > 0 && { from: String(from) }),
  })}`, searchSchema, {
    // The SEC counts requests per caller, so this shares the allowance of the other SEC questions.
    source: 'EDGAR', ttlSeconds: 86_400, limit: { max: 5, windowSeconds: 1 }, headers, signal: ctx.signal, timeoutMs: 6_000, retries: 1, backoffMs: 500,
    refusal: (v) => ((v as z.infer<typeof searchSchema>).timed_out ? new HttpError('timeout', 'efts.sec.gov: the search gave up part-way') : null),
  })).hits;
  /** All hits of one period, or null when there are too many to read. Hits are single documents, and one filing holds several. */
  const all = async (last: number): Promise<Hit[] | null> => {
    const first = await ask(last, 0);
    const total = first.total.value;
    if (total > MAX_DOCUMENTS || (first.total.relation ?? 'eq') !== 'eq') return null;
    const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / PAGE) - 1) }, (_, i) => ask(last, (i + 1) * PAGE)));
    const hits = [...new Map([first, ...rest].flatMap((p) => p.hits).map((h) => [h._id, h])).values()];
    // A page that came back short would turn into a fall in interest that never happened.
    if (hits.length < total * 0.98) throw new AgentIssue('incomplete', 'the search returned fewer documents than it counted');
    return hits;
  };
  const filings = (hits: Hit[]) => new Set(hits.map((h) => h._source.adsh)).size;

  const [now, before] = await Promise.allSettled([all(end), all(yearAgo)]);
  if (now.status === 'rejected') throw now.reason;
  if (now.value === null) throw new AgentIssue('no_results', 'the phrase is in most filings');
  // SpaceX files as Space Exploration Technologies, and what it says about itself is not a mention.
  const own = [entity.name, entity.wikipedia_title ?? ''].map((n) => nameTokens(n).join(' '));
  const described = ` ${nameTokens(entity.description ?? '').join(' ')} `;
  const isOwn = (h: Hit) => { const filer = nameTokens(nameOf(h)); return company && (own.includes(filer.join(' ')) || (filer.length > 1 && described.includes(` ${filer.join(' ')} `))); };
  const mentions = now.value.filter((h) => !isOwn(h));
  const value = filings(mentions);
  if (value === 0) throw new AgentIssue('no_results', 'no filing mentions it');

  const byScore = [...mentions].sort((a, b) => (b._score ?? 0) - (a._score ?? 0) || (b._source.file_date ?? '').localeCompare(a._source.file_date ?? ''));
  const seen = new Set<number>();
  const companies = byScore.filter((h) => {
    const cik = Number(h._source.ciks[0]);
    if (seen.has(cik)) return false;
    return seen.add(cik);
  });
  // "IT services" is a column heading in the holdings of investment funds. Who files most shows what the words mean here.
  const top = companies.slice(0, 20);
  if (!company && top.length >= 6 && top.filter(isShell).length * 2 >= top.length) throw new AgentIssue('no_results', 'mostly lists of fund holdings');
  const names = companies.filter((h) => !isShell(h)).flatMap((h) => { const url = linkOf(h); return url ? [{ name: nameTokens(nameOf(h)).join(' ') === nameTokens(name).join(' ') ? nameOf(h) : filedName(nameOf(h)), url }] : []; }).slice(0, 5);
  if (names.length === 0) throw new AgentIssue('no_results', 'no operating company mentions it');

  const prior = before.status === 'fulfilled' && before.value ? filings(before.value.filter((h) => !isOwn(h))) : null;
  const until = isoDate(end);
  const subject = company ? name : `“${name}”`;
  const title = `${value.toLocaleString('en-US')} company ${value === 1 ? 'filing' : 'filings'} mentioned ${subject} in the ${DAYS} days to ${fullDay(until)}${prior === null ? '' : `, against ${prior.toLocaleString('en-US')} a year earlier`}`;
  const page = `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(quoted(name))}&dateRange=custom&startdt=${isoDate(end - (DAYS - 1) * DAY)}&enddt=${until}&forms=10-K,10-Q,8-K`;
  return output(ctx, [], [{
    ...evidence('SECSEARCH', `mentions-${until}`, title, page, new Date(end).toISOString()),
    record: { kind: 'mentions', value, prior, unit: 'count', since: isoDate(end - (DAYS - 1) * DAY), until, names },
  }], before.status === 'rejected' ? [describeError(before.reason).text] : [], now.value.length);
};
