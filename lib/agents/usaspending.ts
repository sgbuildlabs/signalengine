import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { EvidenceItem, PublicRecord, ResolvedEntity } from '@/lib/types/contracts';
import { displayName, recordName } from './entity';
import { MAX_QUOTE, shorten } from './filing-text';
import { fetchJson, type HttpOptions } from './http';
import { filedName, fullDay, isDistinctive, isEverydayTopic } from './sec-search';
import {
  type Agent, type AgentContext, AgentIssue, coreName, DAY, describeError, evidence, isoDate, type Measurement, MIN_HISTORY, nameTokens, output, phrase, startOfDay, startsWithTokens,
} from './shared';
import { namePattern } from './text';

const recipientsSchema = z.object({
  results: z.array(z.object({ name: z.string().nullish(), uei: z.string().nullish(), recipient_id: z.string().nullish(), amount: z.number() })),
});
const timelineSchema = z.object({
  results: z.array(z.object({ aggregated_amount: z.number(), time_period: z.object({ fiscal_year: z.string(), quarter: z.string() }) })),
});
const agenciesSchema = z.object({
  page_metadata: z.object({ hasNext: z.boolean().nullish() }).nullish(),
  results: z.array(z.object({ name: z.string().nullish(), amount: z.number().nullish(), agency_name: z.string().nullish() })),
});
const registeredSchema = z.object({ results: z.array(z.object({ id: z.string().nullish(), name: z.string().nullish(), uei: z.string().nullish(), recipient_level: z.string().nullish(), amount: z.number().nullish() })) });
const awardsSchema = z.object({
  results: z.array(z.object({
    'Recipient Name': z.string().nullish(), 'Award Amount': z.number().nullish(), 'End Date': z.string().nullish(), Description: z.string().nullish(), generated_internal_id: z.string().nullish(),
  })),
});
type Recipient = z.infer<typeof recipientsSchema>['results'][number];

const HISTORY = 12;
/** Defence contracts are published 90 days late, so a quarter counts only once they are in. */
const DELAY_DAYS = 92;
/** The search looks inside words, so a short name can bring hundreds of strangers before the company itself. */
const PAGE_SIZE = 100;
const MAX_PAGES = 3;
const CONTRACTS = ['A', 'B', 'C', 'D'];
/**
 * Grants and cooperative agreements. The F codes replaced the old ones in fiscal 2026: with 02 to 05 alone, everything the
 * health agencies gave since October 2025 is missing, and Mayo Clinic drops from $291 million to $8 million.
 */
const GRANTS = ['02', '03', '04', '05', 'F001', 'F002'];
/** Less than this is a formality. */
const WORTH_SAYING = 1e5;
/** Grants matter to those who live on them, not to a company that had help with one barn. */
const WORTH_APPLYING = 1e6;
/** Money taken back is booked as negative. When there is much of it, one agency can come out above the total, and the parts explain nothing. */
const addsUp = (p: { total: number; names: Array<{ value: number }> }) => p.names.length > 0 && p.names[0].value <= p.total * 1.02;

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
  const plain = registered.replace(OF_TRUSTEES, '').replace(/,? (?:board of )?(?:trustees|regents|president (?:and|&) fellows) of(?: the)?$/i, '').replace(/ in the city of new york$/i, '');
  return [company, ...(REGISTERED_AS[nameTokens(company).join(' ')] ?? [])].some((c) => isSameRecipient(c, plain, legalName));
}
/** Universities are registered under the people who run them. */
const OF_TRUSTEES = /^(?:the )?(?:(?:board of )?(?:trustees|regents)|president (?:and|&) fellows) of (?:the )?/i;
/** Registered names that do not contain the usual one, or are a school within it. */
const REGISTERED_AS: Record<string, string[]> = {
  'stanford university': ['Leland Stanford Junior University'],
  'harvard university': ['Harvard College'],
  'cleveland clinic': ['Cleveland Clinic Lerner College of Medicine of Case Western Reserve University'],
};
/** What to search the register for. */
const searchedAs = (name: string) => ({ 'stanford university': 'Leland Stanford Junior University', 'harvard university': 'Harvard College' })[nameTokens(name).join(' ')] ?? name;
/** Campuses of one organisation are registered by place: "Mayo Clinic Jacksonville", "Mayo Clinic Arizona". */
const PLACES = new Set(('alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming '
  + 'jacksonville rochester phoenix scottsdale houston dallas austin denver seattle portland chicago boston philadelphia pittsburgh cleveland detroit atlanta miami orlando tampa').split(' '));
export function isCampus(company: string, registered: string): boolean {
  const wanted = nameTokens(company);
  const tokens = nameTokens(registered.replace(/\([^)]*\)?/g, ' '));
  // "University of Texas Austin" and "First National Bank Texas" are others.
  if (wanted.length < 2 || /\b(?:university of|bank|college)\b/i.test(company) || !startsWithTokens(tokens, wanted)) return false;
  const rest = tokens.slice(wanted.length);
  return rest.length === 1 && (PLACES.has(rest[0]) || rest[0] === 'foundation');
}
function isSameRecipient(company: string, registered: string, legalName: string): boolean {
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
const money = (n: number) => (n >= 1e9 ? `$${Number((n / 1e9).toFixed(1))}B` : n >= 1e6 ? `$${Math.round(n / 1e6)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : 'under $1,000');

const API = 'https://api.usaspending.gov/api/v2';
const searchPage = (name: string) => `https://www.usaspending.gov/keyword_search/${encodeURIComponent(name)}`;
const optionsFor = (ctx: AgentContext): HttpOptions => ({
  source: 'USASPENDING', ttlSeconds: 86_400, limit: { max: 60, windowSeconds: 60 }, method: 'POST', headers: { 'Content-Type': 'application/json' },
  signal: ctx.signal, timeoutMs: 20_000, retries: 2, backoffMs: 500,
});
const period = (start: number, end: number) => [{ start_date: isoDate(start), end_date: isoDate(end - DAY) }];
/** The newest settled twelve months and the twelve before. */
function settledYears(now: Date) {
  const q = completeQuarters(now, 8);
  return { year: period(q[4].start, q[7].end), before: period(q[0].start, q[3].end), since: isoDate(q[4].start), until: isoDate(q[7].end - DAY), start: q[0].start };
}
const sum = (list: Array<{ amount?: number | null }>) => list.reduce((n, r) => n + (r.amount ?? 0), 0);
/** Buying offices nobody has heard of are shown as the department they buy for. */
const BUYING_OFFICE = /^(?:Office of|Federal Acquisition Service|Public Buildings Service|Departmental Offices|Immediate Office)/;

/** Asked for more than about twenty recipients at once, the service answers 503. Boeing has 42 registrations. */
const RECIPIENTS = 15;
const inParts = <T>(list: T[], size = RECIPIENTS) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

interface Paying { total: number; names: Array<{ name: string; value: number }> }
/** Every agency that paid under these filters, largest first. The sum of all of them is the total. */
async function agencies(ctx: AgentContext, filters: Record<string, unknown>, recipients?: string[]): Promise<Paying> {
  const read = async (some?: string[]) => {
    const rows: z.infer<typeof agenciesSchema>['results'] = [];
    for (let page = 1; ; page++) {
      const reply = await fetchJson(ctx.http, `${API}/search/spending_by_category/awarding_subagency/`, agenciesSchema,
        { ...optionsFor(ctx), body: JSON.stringify({ filters: { ...filters, ...(some && { recipient_search_text: some }) }, limit: PAGE_SIZE, page }) });
      rows.push(...reply.results);
      if (!reply.page_metadata?.hasNext) return rows;
      if (page === MAX_PAGES) throw new AgentIssue('incomplete', 'more agencies than were read');
    }
  };
  const all = (await Promise.all(recipients ? inParts(recipients).map((some) => read(some)) : [read()])).flat();
  const byName = new Map<string, number>();
  for (const r of all) {
    const name = ((r.name && !BUYING_OFFICE.test(r.name) ? r.name : r.agency_name ?? r.name) ?? '').replace(/^.* \/ /, '').trim();
    if (name) byName.set(name, (byName.get(name) ?? 0) + (r.amount ?? 0));
  }
  return { total: sum(all), names: [...byName].filter(([, value]) => value >= 1e3).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value: Math.round(value) })) };
}
const inBrackets = (names: Paying['names']) => names.map((n) => `${n.name} (${money(n.value)})`).join(', ');
/** As many names as fit in a title that is not cut. */
function titleWith(lead: string, names: Paying['names']): string {
  for (let n = Math.min(3, names.length); n > 1; n--) { const t = lead + inBrackets(names.slice(0, n)); if (t.length <= 180) return t; }
  return lead + inBrackets(names.slice(0, 1));
}
const item = (kind: PublicRecord['kind'], title: string, url: string, day: string, record: Omit<PublicRecord, 'kind' | 'unit'>, supports?: string[]): EvidenceItem =>
  ({ ...evidence('USASPENDING', `${kind}-${day}`, title, url, new Date(`${day}T00:00:00Z`).toISOString(), supports), record: { kind, unit: 'usd', ...record } });

interface Part { items: EvidenceItem[]; measurements: Measurement[]; errors: string[]; examined: number }

async function contractsWon(ctx: AgentContext, company: string, name: string): Promise<Part> {
  const legal = ctx.entity.legal_name;
  const quarters = completeQuarters(ctx.now, HISTORY + 4);
  const time_period = [{ start_date: isoDate(quarters[0].start), end_date: isoDate(quarters.at(-1)!.end - DAY) }];
  const opts = optionsFor(ctx);
  // Searching the contracts by name took 4 to 26 seconds. The register of who was paid answers in under one.
  // It comes largest first, so later pages are read only until the company turns up.
  const isOwn = (r: { name?: string | null; uei?: string | null }) => !!r.name && !!r.uei && isRecipient(company, r.name, legal ?? undefined);
  const results: z.infer<typeof registeredSchema>['results'] = [];
  let complete = false;
  for (let page = 1; page <= MAX_PAGES && !complete && !results.some(isOwn); page++) {
    const next = (await fetchJson(ctx.http, `${API}/recipient/`, registeredSchema, { ...opts, body: JSON.stringify({ keyword: searchedAs(name), award_type: 'contracts', order: 'desc', sort: 'amount', limit: PAGE_SIZE, page }) })).results;
    results.push(...next);
    complete = next.length < PAGE_SIZE;
  }
  // Asked for a parent, the service adds everybody it owns, on top of the companies asked for next to it. And parents change:
  // Deloitte's present one goes from nothing to $1.8 billion to $3.9 billion in three years. So only direct rows are used.
  const byId = new Map<string, Recipient & { name: string; uei: string }>();
  for (const r of results) if (r.name && r.uei && r.recipient_level !== 'P') byId.set(r.uei, { name: r.name, uei: r.uei, amount: r.amount ?? 0, recipient_id: r.id });
  const owns = new Set(results.filter((r) => r.uei && r.recipient_level === 'P' && (r.amount ?? 0) > 1.2 * Math.max(byId.get(r.uei)?.amount ?? 0, 1e6)).map((r) => r.uei!));
  const found = [...byId.values()];
  const direct = found.filter(isOwn);
  const own = direct.filter((r) => !owns.has(r.uei));
  const amountOf = (list: Recipient[]) => list.reduce((n, r) => n + r.amount, 0);
  if (amountOf(own) < 0.9 * amountOf(direct)) throw new AgentIssue('incomplete', 'its own contracts cannot be told from those of companies it owns');
  if (own.length === 0) throw complete ? new AgentIssue('no_results', 'no contracts under this name') : new AgentIssue('incomplete', 'too many other recipients match this name');

  // Siemens sells to the government as Siemens Medical, Siemens Industry and so on. When most of the money is under such
  // names, the parent's own total would mislead, and adding up everyone who shares the word would too.
  const wanted = nameTokens(ctx.entity.name);
  const related = found.filter((r) => !own.includes(r) && startsWithTokens(nameTokens(r.name), wanted));
  if (amountOf(related) > 3 * amountOf(own)) throw new AgentIssue('no_results', 'most contracts are held under related names');

  const recipients = [...new Set(own.map((r) => r.uei))].sort();
  const { year, since: yearStart, until } = settledYears(ctx.now);
  const errors: string[] = [];
  const [timelines, paying] = await Promise.all([
    Promise.all(inParts(recipients).map((some) => fetchJson(ctx.http, `${API}/search/spending_over_time/`, timelineSchema, {
      ...opts, body: JSON.stringify({ group: 'quarter', filters: { recipient_search_text: some, award_type_codes: CONTRACTS, time_period } }),
    }))),
    agencies(ctx, { award_type_codes: CONTRACTS, time_period: year }, recipients).catch((e: unknown) => { errors.push(describeError(e).text); return null; }),
  ]);
  const byQuarter = new Map<string, number>();
  for (const r of timelines.flatMap((t) => t.results)) {
    const quarter = `${r.time_period.fiscal_year}Q${r.time_period.quarter}`;
    byQuarter.set(quarter, (byQuarter.get(quarter) ?? 0) + r.aggregated_amount);
  }
  const amounts = quarters.map((q) => byQuarter.get(q.fiscal) ?? 0);
  // Agencies spend most at the end of their year, so quarters are only comparable as running yearly totals.
  const yearly = quarters.slice(3).map((q, i) => ({ ts: new Date(q.end - DAY).toISOString(), value: (amounts[i] + amounts[i + 1] + amounts[i + 2] + amounts[i + 3]) / 1e6 }));
  const last = yearly.at(-1)!;
  // Corrections alone, or a contract long finished, are not a business relationship.
  if (yearly.filter((y) => y.value > 0).length <= MIN_HISTORY) throw new AgentIssue('no_results', 'too few contracts under this name');
  // Both cover about the last year. Far more here means somebody else was counted along.
  if (last.value * 1e6 > Math.max(1e6, 2 * amountOf(own))) throw new AgentIssue('incomplete', 'the total does not match the register');
  const page = searchPage(name);
  // One company can hold several registrations under the same name. Results come largest first.
  const named = new Map<string, (typeof own)[number]>();
  for (const r of own) named.set(r.name, { ...(named.get(r.name) ?? r), amount: (named.get(r.name)?.amount ?? 0) + r.amount });
  const items = [...named.values()].filter((r) => r.amount >= 1e3).slice(0, 4).map((r) => evidence('USASPENDING', r.uei, `${r.name}: ${money(r.amount)} in US government contracts in the last 12 months`,
    r.recipient_id ? `https://www.usaspending.gov/recipient/${encodeURIComponent(r.recipient_id)}/latest` : page, last.ts));
  const before = yearly.at(-5);
  if (before) {
    const day = last.ts.slice(0, 10);
    items.unshift({
      ...evidence('USASPENDING', `total-${day}`, `${ctx.entity.name}: ${money(last.value * 1e6)} in US government contracts in the year to ${monthName(last.ts)}, ${money(before.value * 1e6)} the year before`, page, last.ts),
      figure: { kind: 'contracts', value: last.value * 1e6, prior: before.value * 1e6, change: before.value > 0 ? (last.value / before.value - 1) * 100 : null, currency: 'USD', period: 'year', end: day },
    });
  }
  const value = last.value * 1e6;
  // Two ways of adding up the same year must agree, or one of them left something out.
  if (paying && before && value >= WORTH_SAYING && addsUp(paying) && Math.abs(paying.total - value) <= Math.max(1e3, Math.abs(value) * 0.01)) {
    items.push(item('contract_agencies', titleWith(`US agencies that committed most to contracts with ${ctx.entity.name} in the year to ${monthName(until)}: `, paying.names), page, until,
      { value: Math.round(value), prior: Math.round(before.value * 1e6), since: yearStart, until, names: paying.names.slice(0, 5) }));
  }
  return { items, measurements: [{ type: 'federal_awards', value: last.value, timestamp: last.ts, windowDays: 365, history: yearly.slice(0, -1), url: page }], errors, examined: results.length };
}

/** Hospitals and universities live on these, and seldom on contracts. */
async function grantsWon(ctx: AgentContext, company: string, name: string): Promise<Part> {
  const { entity } = ctx;
  // The register holds everybody who was ever paid, and "Mercury" is many of them.
  const known = !!entity.legal_name || isDistinctive(entity) || (entity.wikipedia_title === undefined && nameTokens(entity.name).length > 1);
  if (!known) throw new AgentIssue('no_results', 'the name also belongs to others');
  // This list is quick, sorted by money and holds only who had a grant in the last twelve months.
  const { results } = await fetchJson(ctx.http, `${API}/recipient/`, registeredSchema, { ...optionsFor(ctx), body: JSON.stringify({ keyword: searchedAs(name), award_type: 'grants', order: 'desc', sort: 'amount', limit: PAGE_SIZE, page: 1 }) });
  // Each organisation appears again as its own parent.
  const byId = new Map<string, { id?: string | null; name: string; amount: number }>();
  for (const r of results) if (r.uei && r.name && (r.amount ?? 0) >= (byId.get(r.uei)?.amount ?? -Infinity)) byId.set(r.uei, { id: r.id, name: r.name, amount: r.amount ?? 0 });
  const own = [...byId].filter(([, r]) => isRecipient(company, r.name.replace(/\([^)]*\)?/g, ' ').trim(), entity.legal_name ?? undefined) || isCampus(company, r.name));
  if (own.length === 0) throw new AgentIssue('no_results', 'no grants under this name');
  const related = [...byId].filter(([id, r]) => !own.some(([o]) => o === id) && startsWithTokens(nameTokens(r.name), nameTokens(entity.name)));
  if (sum(related.map(([, r]) => r)) > 3 * sum(own.map(([, r]) => r))) throw new AgentIssue('no_results', 'most grants are held under related names');
  const { year, before, since, until } = settledYears(ctx.now);
  const recipients = own.map(([id]) => id).sort();
  const [now, prior] = await Promise.all([year, before].map((time_period) => agencies(ctx, { award_type_codes: GRANTS, time_period }, recipients)));
  if (now.total < WORTH_APPLYING || !addsUp(now)) throw new AgentIssue('no_results', 'no grants worth naming');
  const profile = [...own].sort((a, b) => b[1].amount - a[1].amount)[0][1].id;
  const title = `${entity.name}: ${money(now.total)} in US government grants in the year to ${monthName(until)}${prior.total > 0 ? `, ${money(prior.total)} the year before` : ''}`;
  return {
    measurements: [], errors: [], examined: results.length,
    items: [item('grants_won', title, profile ? `https://www.usaspending.gov/recipient/${encodeURIComponent(profile)}/latest` : searchPage(name), until, { value: Math.round(now.total), prior: prior.total >= 0 ? Math.round(prior.total) : null, since, until, names: now.names.slice(0, 5) }, [])],
  };
}

/** Names the register uses when it may not say who was paid. */
const NOBODY = /undisclosed|miscellaneous|redacted|\bawardees\b|multiple recipients/i;
const LARGE = 1e6;
const YEAR = 365;
/** What ends sooner has been decided. */
const LEAD_DAYS = 30;

const awardSchema = z.object({
  period_of_performance: z.object({ potential_end_date: z.string().nullish() }).nullish(),
  awarding_agency: z.object({ toptier_agency: z.object({ name: z.string().nullish() }).nullish(), subtier_agency: z.object({ name: z.string().nullish() }).nullish() }).nullish(),
});
/** Descriptions are typed in capitals. */
const workOf = (words: string) => { const s = shorten(words, 90); return /[a-z]/.test(s) ? s : s.toLowerCase(); };

/** Who buys a subject, who sells it and what is up for renewal. Counts contracts whose description names it. */
async function contractsAbout(ctx: AgentContext, entity: ResolvedEntity): Promise<Part> {
  const topic = phrase(entity.name);
  const pattern = namePattern(topic, false);
  if (nameTokens(topic).join('').length < 4 || !pattern) throw new AgentIssue('too_short', 'search phrase too short');
  if (isEverydayTopic(topic)) throw new AgentIssue('no_results', 'the word is in unrelated contracts');
  const { year, before, since, until, start } = settledYears(ctx.now);
  const today = startOfDay(ctx.now);
  // Not `keywords`: that also searches the names of the sellers, and "healthcare staffing" is what several are called.
  const filters = { description: topic, award_type_codes: CONTRACTS };
  const [now, prior, sellers, awards] = await Promise.allSettled([
    agencies(ctx, { ...filters, time_period: year }),
    agencies(ctx, { ...filters, time_period: before }),
    fetchJson(ctx.http, `${API}/search/spending_by_category/recipient/`, recipientsSchema, { ...optionsFor(ctx), body: JSON.stringify({ filters: { ...filters, time_period: year }, limit: 10, page: 1 }) }),
    fetchJson(ctx.http, `${API}/search/spending_by_award/`, awardsSchema, {
      ...optionsFor(ctx), body: JSON.stringify({
        filters: { ...filters, time_period: period(start, today + DAY) }, fields: ['Award ID', 'Recipient Name', 'Award Amount', 'End Date', 'Description'],
        sort: 'Award Amount', order: 'desc', limit: PAGE_SIZE, page: 1,
      }),
    }),
  ]);
  const failures = [now, prior, sellers, awards].flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
  if (failures.length === 4) throw failures[0];
  const items: EvidenceItem[] = [];
  const page = searchPage(topic);
  const list = awards.status === 'fulfilled' ? awards.value.results.map((a) => ({ ...a, words: (a.Description ?? '').replace(/\s+/g, ' ').trim(), amount: a['Award Amount'] ?? 0 })) : [];
  // "IT, services, software" is a list, not the subject.
  const matching = list.filter((a) => [...a.words.matchAll(pattern)].some((m) => !m[0].includes(',')));
  // The search is loose about word endings: "AI governance" also finds the governance of ship tracking (AIS). Then the totals are not about the subject.
  const clear = sum(list) > 0 && sum(matching) >= 0.95 * sum(list);
  if (clear && now.status === 'fulfilled' && now.value.total >= WORTH_SAYING && addsUp(now.value)) {
    const past = prior.status === 'fulfilled' && prior.value.total >= 0 ? Math.round(prior.value.total) : null;
    items.push(item('contract_agencies', `US agencies committed ${money(now.value.total)} to contracts that mention “${topic}” in the year to ${monthName(until)}${past ? `, against ${money(past)} the year before` : ''}`, page, until,
      { value: Math.round(now.value.total), prior: past, since, until, names: now.value.names.slice(0, 3) }));
  }
  if (clear && sellers.status === 'fulfilled') {
    const names = sellers.value.results.filter((r) => r.name && r.amount >= WORTH_SAYING && !NOBODY.test(r.name)).slice(0, 5)
      .map((r) => ({ name: filedName(r.name!), value: Math.round(r.amount), ...(r.recipient_id && { url: `https://www.usaspending.gov/recipient/${encodeURIComponent(r.recipient_id)}/latest` }) }));
    if (names.length > 0) items.push(item('contract_winners', titleWith(`Largest winners of contracts that mention “${topic}” in the year to ${monthName(until)}: `, names), names[0].url ?? page, until, { value: null, prior: null, since, until, names }));
  }
  const allEnding = matching.filter((a) => {
    const end = Date.parse(a['End Date'] ?? '');
    return a.amount >= LARGE && a['Recipient Name'] && !NOBODY.test(a['Recipient Name']) && a.generated_internal_id && end >= today + LEAD_DAYS * DAY && end <= today + YEAR * DAY;
  });
  // About the subject first, then those with time to prepare.
  const onSubject = (a: (typeof allEnding)[number]) => [...a.words.matchAll(pattern)].some((m) => m.index <= 60);
  const inTime = (a: (typeof allEnding)[number]) => { const d = (Date.parse(a['End Date']!) - today) / DAY; return d >= 90; };
  const picked = [...allEnding].sort((a, b) => Number(onSubject(b)) - Number(onSubject(a)) || Number(inTime(b)) - Number(inTime(a)) || b.amount - a.amount).slice(0, 5);
  // The end of a year is not the end of a contract that has option years left.
  const ending = await Promise.all(picked.map(async (a) => {
    const d = await fetchJson(ctx.http, `${API}/awards/${encodeURIComponent(a.generated_internal_id!)}/`, awardSchema, { ...optionsFor(ctx), method: 'GET', headers: undefined, body: undefined, timeoutMs: 6_000, retries: 1 }).catch(() => null);
    const last = d?.period_of_performance?.potential_end_date?.slice(0, 10) ?? null;
    return { ...a, extends: last && Date.parse(last) > Date.parse(a['End Date']!) + 60 * DAY ? last : null, agency: d?.awarding_agency?.subtier_agency?.name ?? d?.awarding_agency?.toptier_agency?.name ?? null, checked: d !== null };
  }));
  const sure = ending.filter((a) => a.checked && !a.extends);
  const final = sure.length > 0 ? sure : ending.filter((a) => !a.checked);
  if (ending.length > 0) {
    const n = ending.length;
    const date = isoDate(Math.min(...(final.length ? final : ending).map((a) => Date.parse(a['End Date']!))));
    const url = (a: (typeof ending)[number]) => `https://www.usaspending.gov/award/${encodeURIComponent(a.generated_internal_id!)}`;
    items.push(item('contract_ending', `${n === 1 ? 'A large US contract' : allEnding.length > n ? `${n} of the largest US contracts` : `${n} large US contracts`} that ${n === 1 ? 'mentions' : 'mention'} “${topic}” ${n === 1 ? 'ends' : 'end'} within 12 months unless extended, ${n === 1 ? '' : 'the first '}on ${fullDay(date)}`, url((final[0] ?? ending[0])), isoDate(today), {
      value: null, prior: null, since: isoDate(today), until: isoDate(today + YEAR * DAY), ...(final.length > 0 && { due: { what: 'contract_ends' as const, date } }),
      names: ending.map((a) => ({ name: `${filedName(a['Recipient Name']!)} (ends ${fullDay(a['End Date']!)}${a.extends ? `, can be extended to ${fullDay(a.extends)}` : ''})`, value: Math.round(a.amount), url: url(a),
        ...(a.agency && { note: `for ${a.agency}: ${workOf(a.words)}` }) })),
      words: ending.map((a) => shorten(a.words, MAX_QUOTE)),
    }));
  }
  if (items.length === 0 && failures.length === 0) throw new AgentIssue('no_results', 'no contracts clearly about this');
  return { items, measurements: [], errors: [...new Set(failures.map((e) => describeError(e).text))], examined: list.length };
}

/** Contracts are signed under the legal name: nobody called "SpaceX" is registered, Space Exploration Technologies is. */
export function registeredName(e: Parameters<typeof recordName>[0]): string {
  const name = recordName(e);
  const legal = nameTokens(coreName(e.legal_name ?? ''));
  return legal.length > 1 && !nameTokens(name).some((t) => legal.join('').includes(t)) ? displayName(e.legal_name!) : name;
}

export const usaspending: Agent = async (ctx) => {
  const { entity } = ctx;
  if (entity.is_shared || entity.is_person) throw new AgentIssue('not_applicable', 'the name does not say who is meant');
  if (!isCompany(ctx.mission.target_type)) {
    const { items, errors, examined } = await contractsAbout(ctx, entity);
    return output(ctx, [], items, errors, examined);
  }
  const company = registeredName(entity);
  const name = phrase(coreName(company));
  // The search looks inside words and insists on three characters.
  if (name.length < 3) throw new AgentIssue('too_short', 'search phrase too short');
  const [won, given] = await Promise.allSettled([contractsWon(ctx, company, name), grantsWon(ctx, company, name)]);
  // No answer on grants must not be told as finding nothing.
  if (won.status === 'rejected' && given.status === 'rejected') {
    const nothing = (e: unknown) => e instanceof AgentIssue && e.code === 'no_results';
    throw nothing(won.reason) && !nothing(given.reason) ? given.reason : won.reason;
  }
  const parts = [won, given].flatMap((p) => (p.status === 'fulfilled' ? [p.value] : []));
  // Having no contracts, or no grants, is normal and nothing to report.
  const problems = [won, given].flatMap((p) => (p.status === 'rejected' && !(p.reason instanceof AgentIssue && p.reason.code === 'no_results') ? [describeError(p.reason).text] : []));
  return output(ctx, parts.flatMap((p) => p.measurements), parts.flatMap((p) => p.items), [...parts.flatMap((p) => p.errors), ...problems], parts.reduce((n, p) => n + p.examined, 0));
};
