import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import { entityKey } from '@/lib/types/keys';
import type { EvidenceMode, ResolvedEntity, TargetType } from '@/lib/types/contracts';
import { sentences, shorten } from './filing-text';
import { fetchJson, type HttpClient, type HttpOptions } from './http';
import { AgentIssue, nameTokens, phrase, startsWithTokens } from './shared';

// ---------- SEC ----------
export const SEC_LIMIT = { max: 5, windowSeconds: 1 };
/** The SEC asks automated clients to identify themselves with a contact. */
export function secHeaders(): Record<string, string> | null {
  const ua = process.env.SEC_USER_AGENT?.trim();
  return ua ? { 'User-Agent': ua } : null;
}

const tickersSchema = z.record(z.string(), z.object({ cik_str: z.number().int().positive(), ticker: z.string(), title: z.string() }));
export interface Company { cik: string; ticker: string; title: string; byTicker: boolean }

/** Names people use that share no word with the registered one. */
const ALSO_KNOWN: Record<string, string> = {
  toyota: 'Toyota Motor', google: 'Alphabet', facebook: 'Meta Platforms', disney: 'Walt Disney', 'j&j': 'Johnson & Johnson', 'p&g': 'Procter & Gamble', amex: 'American Express', citi: 'Citigroup', citibank: 'Citigroup',
  tsmc: 'Taiwan Semiconductor', bofa: 'Bank of America', 'jp morgan': 'JPMorgan Chase', coke: 'Coca Cola', chase: 'JPMorgan Chase', wendys: "Wendy's",
  ibm: 'International Business Machines', ups: 'United Parcel Service', amd: 'Advanced Micro Devices', gm: 'General Motors', bny: 'Bank of New York Mellon', ge: 'General Electric',
  adp: 'Automatic Data Processing', hpe: 'Hewlett Packard Enterprise', bms: 'Bristol Myers Squibb', aig: 'American International Group', wm: 'Waste Management', rbc: 'Royal Bank of Canada',
  td: 'Toronto Dominion Bank', bmo: 'Bank of Montreal', aep: 'American Electric Power',
};
/** Letters that mean someone else to almost everybody, although a listed company trades under them. */
const NOT_THE_TICKER = new Set(['BCG', 'REI', 'LEGO', 'NHS', 'EDF', 'NASA', 'FIFA', 'BBC', 'KPMG', 'PWC', 'EY']);
/** The file is ordered by company size; beyond this rank a one-word partial match is too likely to be someone else. */
const LARGE_COMPANY_RANK = 1500;

export function matchCompany(target: string, rows: Array<{ cik_str: number; ticker: string; title: string }>, wellKnown = false): Company | null {
  const toCompany = (r: (typeof rows)[number], byTicker = false): Company =>
    ({ cik: String(r.cik_str).padStart(10, '0'), ticker: r.ticker, title: r.title, byTicker });
  const typed = target.trim().replace(/^\$/, '');
  const marked = target.trim().startsWith('$');
  const ticker = (marked ? /^[A-Z][A-Z.-]{0,5}$/ : /^[A-Z][A-Z.-]{1,5}$/).test(typed) ? rows.find((r) => r.ticker.toUpperCase() === typed.replace('.', '-')) : undefined;
  if (marked) return ticker ? toCompany(ticker, true) : null;
  const wanted = nameTokens(ALSO_KNOWN[typed.toLowerCase()] ?? target);
  if (wanted.length === 0) return null;
  const named = rows.map((row, rank) => ({ row, rank, tokens: nameTokens(row.title) })).filter((r) => startsWithTokens(r.tokens, wanted));
  const distinct = (list: typeof named) => [...new Map(list.map((r) => [r.row.cik_str, r])).values()]
    .sort((a, b) => a.rank - b.rank);
  const exact = distinct(named.filter((r) => r.tokens.length === wanted.length));
  // Names win over tickers: "HP" is HP Inc, although Helmerich & Payne trades as HP.
  if (exact.length > 0) return toCompany(firstShareClass(rows, exact[0].row));
  // Without the $ sign, letters that only a small company trades under are more likely another organisation's initials.
  if (ticker && !NOT_THE_TICKER.has(typed) && rows.indexOf(ticker) < LARGE_COMPANY_RANK) return toCompany(ticker, true);
  const partial = distinct(named);
  // "Toyota" also starts smaller names. One giant far ahead of the rest is the one meant, if the plain name is known to be a company.
  if (partial.length > 1 && !(wellKnown && partial[0].rank < 400 && partial[1].rank > partial[0].rank * 4 + 400)) return null;
  if (partial.length === 0) return null;
  const only = firstShareClass(rows, partial[0].row);
  return wanted.length > 1 || rows.indexOf(only) < LARGE_COMPANY_RANK ? toCompany(only) : null;
}
/** Companies with several share classes appear once per ticker; the main one comes first. */
const firstShareClass = <T extends { cik_str: number }>(rows: T[], row: T): T => rows.find((r) => r.cik_str === row.cik_str) ?? row;

export async function findCompany(target: string, http: HttpClient, headers: Record<string, string>, signal?: AbortSignal, wellKnown = false): Promise<Company | null> {
  const rows = await fetchJson(http, 'https://www.sec.gov/files/company_tickers.json', tickersSchema,
    { source: 'EDGAR', ttlSeconds: 7 * 86_400, limit: SEC_LIMIT, headers, signal });
  return matchCompany(target, Object.values(rows), wellKnown);
}

// ---------- Wikipedia ----------
export const WIKI_LIMIT = { max: 30, windowSeconds: 60 };
/** Wikimedia asks automated clients to say where they can be found. */
export const WIKI_HEADERS = { 'User-Agent': 'SignalEngine/1.0 (+https://signalengine-five.vercel.app)' };
const pagesSchema = z.object({
  batchcomplete: z.unknown().optional(),
  error: z.never().optional(),
  query: z.object({
    redirects: z.array(z.object({ from: z.string(), to: z.string(), tofragment: z.string().optional() })).optional(),
    pages: z.array(z.object({
      title: z.string(), ns: z.number().optional(), index: z.number().optional(), missing: z.boolean().optional(), invalid: z.boolean().optional(),
      pageprops: z.record(z.string(), z.string()).optional(),
    })).optional(),
  }).optional(),
});
type Page = { title: string; ns?: number; index?: number; missing?: boolean; invalid?: boolean; pageprops?: Record<string, string> };

const COMPANY_WORDS = /\b(compan(y|ies)|corporation|conglomerate|bank|banking|retailer|manufacturer|firm|airline|insurer|chain|brand|business|provider|operator|producer|supplier|utility|publisher|consultancy|multinational|organi[sz]ation|carrier|automaker|brewer|developer|subsidiary|enterprise|startup|maker|store|stores|supermarket|restaurants?|studio|network|platform|exchange|agency|airport|hospitals?|clinic|cent(?:er|re)|medical|health ?care|health system|university|college|school|institute|laborator(?:y|ies)|museum|foundation|charity|nonprofit|non-profit|not-for-profit|union|association|society|cooperative|authority|department|ministry|team|club|partnership|holding|group)\b/i;

/** Ordinary article that is plausibly the thing asked about; for companies "Apple" must not become the fruit. */
function plausible(p: Page, company: boolean): boolean {
  if (p.missing || p.invalid || (p.ns ?? 0) !== 0 || p.pageprops?.disambiguation !== undefined) return false;
  return !company || COMPANY_WORDS.test(p.pageprops?.['wikibase-shortdesc'] ?? '');
}

export function pickTitle(target: string, pages: Page[], company: boolean): string | null {
  const wanted = nameTokens(target);
  const candidates = pages.filter((p) => plausible(p, company))
    .map((p) => ({ p, tokens: nameTokens(p.title.replace(/\s*\([^)]*\)$/, '')) }))
    .sort((a, b) => (a.p.index ?? 0) - (b.p.index ?? 0));
  const same = candidates.find((c) => c.tokens.length === wanted.length && startsWithTokens(c.tokens, wanted));
  // A longer title is only trusted for companies ("Ford" -> "Ford Motor Company"); for themes it is usually a narrower topic.
  return (same ?? (company ? candidates.find((c) => startsWithTokens(c.tokens, wanted)) : undefined))?.p.title ?? null;
}

/** The matching page, and whether the exact name turned out to belong to something that is not an organisation. */
export async function findWikipediaPage(target: string, targetType: TargetType, http: HttpClient, signal?: AbortSignal): Promise<{ title: string | null; topic: string | null }> {
  const company = isCompany(targetType);
  // | separates titles and #<>[]{} are illegal in them; / and : would reach other namespaces or subpages.
  const name = phrase(target).replace(/[|#<>[\]{}:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return { title: null, topic: null };
  const opts: HttpOptions = { source: 'WIKIMEDIA', ttlSeconds: 7 * 86_400, limit: WIKI_LIMIT, signal, headers: WIKI_HEADERS };
  const ask = (params: Record<string, string>) => fetchJson(http, `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'pageprops', ppprop: 'disambiguation|wikibase-shortdesc', ...params,
  })}`, pagesSchema, opts);

  const direct = (await ask({ titles: name })).query;
  const page = direct?.pages?.[0];
  // A redirect into a section means the topic has no page of its own, so its views would be someone else's.
  if (page && plausible(page, company) && !direct?.redirects?.some((r) => r.tofragment)) return { title: page.title, topic: null };

  const found = (await ask({ generator: 'search', gsrsearch: company ? `${name} company` : `"${name}"`, gsrlimit: '8', gsrnamespace: '0' })).query?.pages ?? [];
  const title = pickTitle(name, found, company);
  const topic = company && !title && page && plausible(page, false) && page.pageprops?.['wikibase-shortdesc'] ? page.title : null;
  return { title, topic };
}
export const findWikipediaTitle = async (...args: Parameters<typeof findWikipediaPage>) => (await findWikipediaPage(...args)).title;

const extractSchema = z.object({ query: z.object({ pages: z.array(z.object({ extract: z.string().optional() })) }).optional() });
/** Who or what this is, in the first sentence or two of its page. */
export async function describe(title: string, http: HttpClient, signal?: AbortSignal): Promise<string | null> {
  const page = (await fetchJson(http, `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', prop: 'extracts', exintro: '1', explaintext: '1', titles: title,
  })}`, extractSchema, { source: 'WIKIMEDIA', ttlSeconds: 7 * 86_400, limit: WIKI_LIMIT, signal, headers: WIKI_HEADERS })).query?.pages[0];
  // Pronunciations and former names in brackets get in the way of the point.
  let text = (page?.extract ?? '').split('\n')[0];
  for (let i = 0; i < 3; i++) text = text.replace(/\s*\([^()]*\)/g, '');
  const [first, second] = sentences(text.replace(/\s+([,.;])/g, '$1').replace(/\s+/g, ' ').trim());
  if (!first || first.length < 20) return null;
  return second && first.length + second.length < 300 ? `${first} ${second}` : shorten(first, 300);
}

// ---------- Resolution ----------
export async function resolveCompany(target: string, http: HttpClient, signal?: AbortSignal, wellKnown = false): Promise<Company | null> {
  const headers = secHeaders();
  if (!headers) throw new AgentIssue('not_connected', 'SEC_USER_AGENT is not set');
  return findCompany(target, http, headers, signal, wellKnown);
}

/** "MICROSOFT CORP" -> "Microsoft": the phrase people actually write. */
export function displayName(title: string): string {
  const words = title.replace(/\/[A-Z]{2,3}\/?$/, '').replace(/,/g, '').split(/\s+/);
  const core = nameTokens(title).join(' ');
  while (words.length > 1 && nameTokens(words.slice(0, -1).join(' ')).join(' ') === core) words.pop();
  return words.map((w) => (w.length > 3 && /^[A-Z]+$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(' ');
}

/** Agents repeat a failed lookup themselves, so a problem here surfaces with its real reason later. */
export async function resolveEntity(input: { target: string; targetType: TargetType; mode: EvidenceMode; http: HttpClient }): Promise<ResolvedEntity> {
  const name = input.target.normalize('NFKC').replace(/\s+/g, ' ').trim();
  // The key stays with what was typed: a lookup that fails today must not split an entity's memory.
  const entity: ResolvedEntity = { key: entityKey(input.target), name };
  if (input.mode === 'demo') return entity;
  // Rules, headlines and reference pages write it as one word, and they are searched by phrase.
  if (/^cyber[\s-]security$/i.test(name)) entity.name = 'Cybersecurity';
  const listed = (c: Company) => { entity.cik = c.cik; entity.ticker = c.ticker; entity.legal_name = c.title; };
  const signal = AbortSignal.timeout(15_000);
  if (isCompany(input.targetType)) {
    const company = await resolveCompany(name, input.http, signal).catch(() => null);
    if (company) {
      listed(company);
      if (company.byTicker) entity.name = displayName(company.title);
    }
  }
  const page = await findWikipediaPage(entity.name, input.targetType, input.http, signal).catch(() => ({ title: null, topic: null }));
  entity.wikipedia_title = page.title;
  // Its page often carries the fuller name the registry uses.
  if (page.title && !entity.cik && isCompany(input.targetType)) {
    const company = await resolveCompany(page.title, input.http, signal, true).catch(() => null);
    if (company) listed(company);
  }
  // Nobody was asked whether a name is a company, so a plain guess gives way to a page that says otherwise.
  if (!page.title && page.topic && !entity.cik && input.targetType === 'client') { entity.is_topic = true; entity.wikipedia_title = page.topic; }
  if (entity.wikipedia_title) entity.description = await describe(entity.wikipedia_title, input.http, signal).catch(() => null);
  return entity;
}
