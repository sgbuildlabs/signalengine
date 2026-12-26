import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import { fetchJson, type HttpOptions } from './http';
import { type Agent, AgentIssue, coreName, DAY, evidence, isoDate, MIN_HISTORY, nameTokens, output, phrase, startsWithTokens } from './shared';

const recipientsSchema = z.object({
  results: z.array(z.object({ name: z.string().nullish(), uei: z.string().nullish(), recipient_id: z.string().nullish(), amount: z.number() })),
});
const timelineSchema = z.object({
  results: z.array(z.object({ aggregated_amount: z.number(), time_period: z.object({ fiscal_year: z.string(), quarter: z.string() }) })),
});
type Recipient = z.infer<typeof recipientsSchema>['results'][number];

const HISTORY = 12;
/** Defence contracts are published 90 days late, so a quarter counts only once they are in. */
const DELAY_DAYS = 92;
/** The search looks inside words, so a short name can bring hundreds of strangers before the company itself. */
const PAGE_SIZE = 100;
const MAX_PAGES = 3;
const CONTRACTS = ['A', 'B', 'C', 'D'];

/** Words that turn a company name into the name of its public-sector or national arm. */
const ARM = /\b(?:federal|government|us|usa|americas?|public sector|national security)\b/;
const FILLER = new Set(['federal', 'government', 'us', 'usa', 'america', 'americas', 'north', 'public', 'sector', 'national', 'security', 'defense',
  'services', 'service', 'solutions', 'systems', 'of', 'and', 'corp', 'inc']);
const GROUP = /\b(?:group|holdings?)\b/i;
/**
 * "ACCENTURE FEDERAL SERVICES LLC" is Accenture; "TARGET CONTRACTORS LLC" is not Target. Registered names are all there is
 * to go by, so anything beyond the plain name must say it is the government or national arm. "Security" alone does not.
 */
export function isRecipient(company: string, registered: string, legalName = ''): boolean {
  const wanted = nameTokens(company);
  const tokens = nameTokens(registered);
  const legal = nameTokens(legalName);
  if (wanted.length === 1 && legal.length > 0) {
    if (startsWithTokens(legal, wanted) && startsWithTokens(tokens, legal) && tokens.length === legal.length) return !GROUP.test(registered) || GROUP.test(legalName);
    // "Zoom Inc." sells office furniture; the company asked about is registered as Zoom Communications.
    if (startsWithTokens(legal, wanted) && tokens.length === 1) return false;
    if (GROUP.test(registered) && !GROUP.test(legalName)) return false;
  }
  if (!startsWithTokens(tokens, wanted)) return false;
  const rest = tokens.slice(wanted.length);
  return rest.length === 0 || (rest.every((t) => FILLER.has(t)) && ARM.test(rest.join(' ')));
}

/** Calendar quarters, oldest first; `end` is exclusive. */
export function completeQuarters(now: Date, count: number): Array<{ start: number; end: number; fiscal: string }> {
  const settled = new Date(Number(now) - DELAY_DAYS * DAY);
  const current = settled.getUTCFullYear() * 4 + Math.floor(settled.getUTCMonth() / 3);
  const at = (q: number) => Date.UTC(Math.floor(q / 4), (q % 4) * 3, 1);
  return Array.from({ length: count }, (_, i) => {
    const q = current - count + i;
    // The federal year starts in October: calendar Q4 is Q1 of the next one.
    return { start: at(q), end: at(q + 1), fiscal: `${Math.floor((q + 1) / 4)}Q${((q + 1) % 4) + 1}` };
  });
}

const monthName = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const money = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)} billion` : n >= 1e6 ? `$${Math.round(n / 1e6)} million` : `$${Math.round(n / 1e3)} thousand`);

export const usaspending: Agent = async (ctx) => {
  if (!isCompany(ctx.mission.target_type)) throw new AgentIssue('not_applicable', 'contracts are awarded to companies only');
  // Contracts are signed in the full name: "International Business Machines", never "IBM".
  const legal = ctx.entity.legal_name;
  const company = legal && ctx.entity.name.length <= 4 && !startsWithTokens(nameTokens(legal), nameTokens(ctx.entity.name)) ? legal : ctx.entity.name;
  const name = phrase(coreName(company));
  // The search looks inside words and insists on three characters.
  if (name.length < 3) throw new AgentIssue('too_short', 'search phrase too short');
  const quarters = completeQuarters(ctx.now, HISTORY + 4);
  const time_period = [{ start_date: isoDate(quarters[0].start), end_date: isoDate(quarters.at(-1)!.end - DAY) }];
  const opts: HttpOptions = {
    source: 'USASPENDING', ttlSeconds: 86_400, limit: { max: 30, windowSeconds: 60 }, method: 'POST', headers: { 'Content-Type': 'application/json' },
    signal: ctx.signal, timeoutMs: 15_000, retries: 1,
  };
  const found: Recipient[] = [];
  let complete = false;
  for (let page = 1; page <= MAX_PAGES && !complete; page++) {
    const { results } = await fetchJson(ctx.http, 'https://api.usaspending.gov/api/v2/search/spending_by_category/recipient/', recipientsSchema, {
      ...opts, body: JSON.stringify({ filters: { recipient_search_text: [name], award_type_codes: CONTRACTS, time_period }, limit: PAGE_SIZE, page }),
    });
    found.push(...results);
    complete = results.length < PAGE_SIZE;
  }
  const own = found.filter((r): r is Recipient & { name: string; uei: string } => !!r.name && !!r.uei && isRecipient(company, r.name, legal ?? undefined));
  if (own.length === 0) throw complete ? new AgentIssue('no_results', 'no contracts under this name') : new AgentIssue('incomplete', 'too many other recipients match this name');

  // Siemens sells to the government as Siemens Medical, Siemens Industry and so on. When most of the money is under such
  // names, the parent's own total would mislead, and adding up everyone who shares the word would too.
  const wanted = nameTokens(ctx.entity.name);
  const total = (list: Recipient[]) => list.reduce((n, r) => n + r.amount, 0);
  const related = found.filter((r) => r.name && !own.includes(r as (typeof own)[number]) && startsWithTokens(nameTokens(r.name), wanted));
  if (total(related) > 3 * total(own)) throw new AgentIssue('no_results', 'most contracts are held under related names');

  const { results } = await fetchJson(ctx.http, 'https://api.usaspending.gov/api/v2/search/spending_over_time/', timelineSchema, {
    ...opts, body: JSON.stringify({ group: 'quarter', filters: { recipient_search_text: [...new Set(own.map((r) => r.uei))].sort(), award_type_codes: CONTRACTS, time_period } }),
  });
  const byQuarter = new Map(results.map((r) => [`${r.time_period.fiscal_year}Q${r.time_period.quarter}`, r.aggregated_amount]));
  const amounts = quarters.map((q) => byQuarter.get(q.fiscal) ?? 0);
  // Agencies spend most at the end of their year, so quarters are only comparable as running yearly totals.
  const yearly = quarters.slice(3).map((q, i) => ({ ts: new Date(q.end - DAY).toISOString(), value: (amounts[i] + amounts[i + 1] + amounts[i + 2] + amounts[i + 3]) / 1e6 }));
  const last = yearly.at(-1)!;
  // Corrections alone, or a contract long finished, are not a business relationship.
  if (yearly.filter((y) => y.value > 0).length <= MIN_HISTORY) throw new AgentIssue('no_results', 'too few contracts under this name');
  const page = `https://www.usaspending.gov/keyword_search/${encodeURIComponent(name)}`;
  const since = new Date(quarters[0].start).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  // One company can hold several registrations under the same name. Results come largest first.
  const named = new Map<string, (typeof own)[number]>();
  for (const r of own) named.set(r.name, { ...(named.get(r.name) ?? r), amount: (named.get(r.name)?.amount ?? 0) + r.amount });
  const items = [...named.values()].filter((r) => r.amount >= 1e3).slice(0, 4).map((r) => evidence('USASPENDING', r.uei, `${r.name}: ${money(r.amount)} in US government contracts since ${since}`,
    r.recipient_id ? `https://www.usaspending.gov/recipient/${encodeURIComponent(r.recipient_id)}/latest` : page, last.ts));
  const before = yearly.at(-5);
  if (before) {
    const day = last.ts.slice(0, 10);
    items.unshift({
      ...evidence('USASPENDING', `total-${day}`, `${ctx.entity.name}: ${money(last.value * 1e6)} in US government contracts in the year to ${monthName(last.ts)}, ${money(before.value * 1e6)} the year before`, page, last.ts),
      figure: { kind: 'contracts', value: last.value * 1e6, prior: before.value * 1e6, change: before.value > 0 ? (last.value / before.value - 1) * 100 : null, currency: 'USD', period: 'year', end: day },
    });
  }
  return output(ctx, [{ type: 'federal_awards', value: last.value, timestamp: last.ts, windowDays: 365, history: yearly.slice(0, -1), url: page }], items, complete ? [] : ['incomplete: more recipients match this name than were read'], found.length);
};
