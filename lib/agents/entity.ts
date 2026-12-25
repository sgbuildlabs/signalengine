import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import { entityKey } from '@/lib/types/keys';
import type { EvidenceMode, ResolvedEntity, TargetType } from '@/lib/types/contracts';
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

/** The file is ordered by company size; beyond this rank a one-word partial match is too likely to be someone else. */
const LARGE_COMPANY_RANK = 1500;

export function matchCompany(target: string, rows: Array<{ cik_str: number; ticker: string; title: string }>): Company | null {
  const toCompany = (r: (typeof rows)[number], byTicker = false): Company =>
    ({ cik: String(r.cik_str).padStart(10, '0'), ticker: r.ticker, title: r.title, byTicker });
  const typed = target.trim().replace(/^\$/, '');
  const ticker = /^[A-Z][A-Z.-]{1,5}$/.test(typed) ? rows.find((r) => r.ticker.toUpperCase() === typed.replace('.', '-')) : undefined;
  if (ticker && target.trim().startsWith('$')) return toCompany(ticker, true);
  const wanted = nameTokens(target);
  if (wanted.length === 0) return null;
  const named = rows.map((row, rank) => ({ row, rank, tokens: nameTokens(row.title) })).filter((r) => startsWithTokens(r.tokens, wanted));
  const distinct = (list: typeof named) => [...new Map(list.map((r) => [r.row.cik_str, r])).values()]
    .sort((a, b) => a.rank - b.rank);
  const exact = distinct(named.filter((r) => r.tokens.length === wanted.length));
  // Names win over tickers: "HP" is HP Inc, although Helmerich & Payne trades as HP.
  if (exact.length > 0) return toCompany(firstShareClass(rows, exact[0].row));
  if (ticker) return toCompany(ticker, true);
  const partial = distinct(named);
  if (partial.length !== 1) return null;
  const only = firstShareClass(rows, partial[0].row);
  return wanted.length > 1 || rows.indexOf(only) < LARGE_COMPANY_RANK ? toCompany(only) : null;
}
/** Companies with several share classes appear once per ticker; the main one comes first. */
const firstShareClass = <T extends { cik_str: number }>(rows: T[], row: T): T => rows.find((r) => r.cik_str === row.cik_str) ?? row;

export async function findCompany(target: string, http: HttpClient, headers: Record<string, string>, signal?: AbortSignal): Promise<Company | null> {
  const rows = await fetchJson(http, 'https://www.sec.gov/files/company_tickers.json', tickersSchema,
    { source: 'EDGAR', ttlSeconds: 7 * 86_400, limit: SEC_LIMIT, headers, signal });
  return matchCompany(target, Object.values(rows));
}

// ---------- Wikipedia ----------
export const WIKI_LIMIT = { max: 8, windowSeconds: 60 };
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

const COMPANY_WORDS = /\b(compan(y|ies)|corporation|conglomerate|bank|banking|retailer|manufacturer|firm|airline|insurer|chain|brand|business|provider|operator|producer|supplier|utility|publisher|consultancy|multinational|organi[sz]ation|carrier|automaker|brewer|developer|subsidiary|enterprise|startup)\b/i;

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

export async function findWikipediaTitle(target: string, targetType: TargetType, http: HttpClient, signal?: AbortSignal): Promise<string | null> {
  const company = isCompany(targetType);
  // | separates titles and #<>[]{} are illegal in them; / and : would reach other namespaces or subpages.
  const name = phrase(target).replace(/[|#<>[\]{}:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  const opts: HttpOptions = { source: 'WIKIMEDIA', ttlSeconds: 7 * 86_400, limit: WIKI_LIMIT, signal };
  const ask = (params: Record<string, string>) => fetchJson(http, `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'pageprops', ppprop: 'disambiguation|wikibase-shortdesc', ...params,
  })}`, pagesSchema, opts);

  const direct = (await ask({ titles: name })).query;
  const page = direct?.pages?.[0];
  // A redirect into a section means the topic has no page of its own, so its views would be someone else's.
  if (page && plausible(page, company) && !direct?.redirects?.some((r) => r.tofragment)) return page.title;

  const found = (await ask({ generator: 'search', gsrsearch: company ? `${name} company` : `"${name}"`, gsrlimit: '8', gsrnamespace: '0' })).query?.pages ?? [];
  return pickTitle(name, found, company);
}

// ---------- Resolution ----------
export async function resolveCompany(target: string, http: HttpClient, signal?: AbortSignal): Promise<Company | null> {
  const headers = secHeaders();
  if (!headers) throw new AgentIssue('not_connected', 'SEC_USER_AGENT is not set');
  return findCompany(target, http, headers, signal);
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
  const signal = AbortSignal.timeout(15_000);
  if (isCompany(input.targetType)) {
    const company = await resolveCompany(name, input.http, signal).catch(() => null);
    if (company) {
      entity.cik = company.cik;
      entity.ticker = company.ticker;
      if (company.byTicker) entity.name = displayName(company.title);
    }
  }
  entity.wikipedia_title = await findWikipediaTitle(entity.name, input.targetType, input.http, signal).catch(() => null);
  return entity;
}
