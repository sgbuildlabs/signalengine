import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import { entityKey } from '@/lib/types/keys';
import type { EvidenceMode, ResolvedEntity, TargetType } from '@/lib/types/contracts';
import { sentences, shorten } from './filing-text';
import { fetchJson, HttpError, type HttpClient, type HttpOptions, sleep } from './http';
import { AgentIssue, coreName, nameTokens, phrase, startsWithTokens } from './shared';
import { escaped } from './text';

// ---------- SEC ----------
/** The SEC allows ten requests a second. */
export const SEC_LIMIT = { max: 8, windowSeconds: 1 };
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
  tsmc: 'Taiwan Semiconductor', bofa: 'Bank of America', 'jp morgan': 'JPMorgan Chase', coke: 'Coca Cola', pepsi: 'PepsiCo', chase: 'JPMorgan Chase', wendys: "Wendy's",
  ibm: 'International Business Machines', ups: 'United Parcel Service', amd: 'Advanced Micro Devices', gm: 'General Motors', bny: 'Bank of New York Mellon', ge: 'General Electric',
  adp: 'Automatic Data Processing', hpe: 'Hewlett Packard Enterprise', bms: 'Bristol Myers Squibb', aig: 'American International Group', wm: 'Waste Management', rbc: 'Royal Bank of Canada',
  td: 'Toronto Dominion Bank', bmo: 'Bank of Montreal', aep: 'American Electric Power',
  honeywell: 'Honeywell International', 'ge aerospace': 'General Electric', grainger: 'W.W. Grainger', wabtec: 'Westinghouse Air Brake Technologies', "o'reilly auto parts": 'O Reilly Automotive', "o'reilly automotive": 'O Reilly Automotive',
  lululemon: 'Lululemon Athletica', supermicro: 'Super Micro Computer', instacart: 'Maplebear', spacex: 'Space Exploration Technologies', unity: 'Unity Software', smucker: 'J M Smucker', smuckers: 'J M Smucker', "smucker's": 'J M Smucker',
  'us bank': 'US Bancorp', 'bny mellon': 'Bank of New York Mellon', 'john deere': 'Deere', "o'reilly": 'O Reilly Automotive', gallagher: 'Arthur J. Gallagher', "levi's": 'Levi Strauss', square: 'Block', raytheon: 'RTX', schlumberger: 'SLB', robinhood: 'Robinhood Markets', peloton: 'Peloton Interactive', wtw: 'Willis Towers Watson',
};
/** "J.P. Morgan" and "U.S. Bank" are the same names with dots. */
const alsoKnown = (typed: string): string | undefined => ALSO_KNOWN[typed.toLowerCase()] ?? ALSO_KNOWN[typed.toLowerCase().replace(/\./g, '')];
/** Letters that mean someone else to almost everybody, although a listed company trades under them. */
const NOT_THE_TICKER = new Set(['BCG', 'REI', 'LEGO', 'NHS', 'EDF', 'NASA', 'FIFA', 'BBC', 'KPMG', 'PWC', 'EY']);
/** The file is ordered by company size; beyond this rank a one-word partial match is too likely to be someone else. */
const LARGE_COMPANY_RANK = 1500;
const GIANT_RANK = 400;
const farAhead = (rank: number, next: number) => next > rank * 4 + 400;
/** Words that follow a company's name without being the name: "Ford Motor", "Meta Platforms", "Uber Technologies". */
const CORPORATE = new Set(['motor', 'motors', 'platforms', 'technologies', 'technology', 'solutions', 'systems', 'international', 'global', 'worldwide', 'communications',
  'pharmaceuticals', 'therapeutics', 'laboratories', 'industries', 'enterprises', 'brands', 'stores', 'wholesale', 'software', 'services', 'financial', 'restaurants', 'automotive',
  // The country it files in: "T-Mobile US".
  'us', 'usa', 'america', 'americas']);
/** The same, for telling whether a single word can stand for the whole name. "Home" cannot stand for Home Depot. */
const DESCRIBES = new Set([...CORPORATE, 'air', 'lines', 'airlines', 'airways']);
const describes = (rest: string[]) => rest.join(' ').replace(/\bnorth america$/, 'america').split(' ').every((t) => !t || DESCRIBES.has(t));

/** "Emmerson plc", "Equinox Group": whoever writes the legal form names one firm in particular. A web address is not one. */
const hasLegalForm = (s: string) => { const name = s.replace(/\.com$/i, ''); return nameTokens(`${name} x`).length - 1 > nameTokens(name).length; };

const FORMS: Record<string, string> = { inc: 'company', incorporated: 'company', corp: 'company', corporation: 'company', co: 'company', company: 'company', ltd: 'company', limited: 'company',
  holding: 'holdings', holdings: 'holdings', group: 'group', plc: 'plc', ag: 'ag', sa: 'sa', nv: 'nv', se: 'se' };
const formsOf = (s: string) => s.toLowerCase().replace(/[.']/g, '').split(/[^\p{L}\p{N}]+/u).slice(1).flatMap((w) => FORMS[w] ?? []);
/** "Compass Group" is a caterer; "Compass, Inc." sells houses. */
function contradicts(typed: string, title: string): boolean {
  const [asked, registered] = [formsOf(typed), formsOf(title)];
  return asked.length > 0 && registered.length > 0 && !asked.some((f) => registered.includes(f));
}

type Row = z.infer<typeof tickersSchema>[string];
const toCompany = (r: Row, byTicker = false): Company => ({ cik: String(r.cik_str).padStart(10, '0'), ticker: r.ticker, title: r.title, byTicker });

export function matchCompany(target: string, rows: Row[], wellKnown = false): Company | null {
  const typed = target.trim().replace(/^\$/, '');
  const marked = target.trim().startsWith('$');
  const ticker = (marked ? /^[A-Z][A-Z.-]{0,5}$/ : /^[A-Z][A-Z.-]{1,5}$/).test(typed) ? rows.find((r) => r.ticker.toUpperCase() === typed.replace('.', '-')) : undefined;
  if (marked) return ticker ? toCompany(ticker, true) : null;
  const wanted = nameTokens(alsoKnown(typed) ?? target);
  if (wanted.length === 0) return null;
  const named = rows.map((row, rank) => ({ row, rank, tokens: nameTokens(row.title) })).filter((r) => startsWithTokens(r.tokens, wanted) && !contradicts(typed, r.row.title));
  // Each company once, at its best rank: preferred shares and bonds are listed again further down.
  const distinct = (list: typeof named) => list.filter((r, i) => list.findIndex((o) => o.row.cik_str === r.row.cik_str) === i);
  const exact = distinct(named.filter((r) => r.tokens.length === wanted.length));
  // "Vertex" is the large Vertex Pharmaceuticals to almost everybody, not the small Vertex, Inc.
  const giant = exact.length > 0 && !hasLegalForm(typed) ? distinct(named).find((r) => r.tokens.length > wanted.length && describes(r.tokens.slice(wanted.length))) : undefined;
  if (giant && giant.rank < GIANT_RANK && farAhead(giant.rank, exact[0].rank)) return toCompany(firstShareClass(rows, giant.row));
  // Names win over tickers: "HP" is HP Inc, although Helmerich & Payne trades as HP.
  if (exact.length > 0) return toCompany(firstShareClass(rows, exact[0].row));
  // Without the $ sign, letters that only a small company trades under are more likely another organisation's initials.
  if (ticker && !NOT_THE_TICKER.has(typed) && rows.indexOf(ticker) < LARGE_COMPANY_RANK) return toCompany(ticker, true);
  const partial = distinct(named);
  // "J.B. Hunt" is registered as "HUNT J B", "VF" as "V F" and "Gaming and Leisure" with an ampersand. So is
  // "T. Rowe Price", as "PRICE T ROWE GROUP", while its funds start with the name as typed.
  const key = spelling(typed);
  const same = key.length > 1 && (partial.length === 0 || wanted.length > 1)
    ? distinct(rows.map((row, rank) => ({ row, rank, tokens: [] as string[] })).filter((r) => r.rank < LARGE_COMPANY_RANK && spelling(r.row.title) === key && !contradicts(typed, r.row.title))) : [];
  if (same.length === 1) return { ...toCompany(firstShareClass(rows, same[0].row)), title: typed };
  if (partial.length === 0) {
    // "Exxon Mobil" is registered as "ExxonMobil".
    const letters = joined(typed);
    const run = letters.length < 6 ? [] : distinct(rows.slice(0, LARGE_COMPANY_RANK).map((row, rank) => ({ row, rank, tokens: [] as string[] })).filter((r) => joined(r.row.title) === letters && !contradicts(typed, r.row.title)));
    if (run.length === 1) return toCompany(firstShareClass(rows, run[0].row));
    // "Hershey's" is Hershey, if a large company has exactly that name.
    const owner = /['’]s$/i.test(typed) ? matchCompany(typed.slice(0, -2), rows) : null;
    return owner && nameTokens(owner.title).join() === nameTokens(typed.slice(0, -2)).join() && rows.findIndex((r) => r.ticker === owner.ticker) < LARGE_COMPANY_RANK ? owner : null;
  }
  // "Toyota" also starts smaller names. One giant far ahead of the rest is the one meant, if the plain name is known to be a company,
  // or if nothing but words like "Platforms" is missing from it.
  const plainly = describes(partial[0].tokens.slice(wanted.length));
  const plain = wellKnown || plainly;
  if (partial.length > 1 && !(plain && partial[0].rank < GIANT_RANK && farAhead(partial[0].rank, partial[1].rank))) return null;
  const only = firstShareClass(rows, partial[0].row);
  // An airline can be small on the stock market and still be the only one of its name.
  return wanted.length > 1 || (wellKnown && plainly) || rows.indexOf(only) < LARGE_COMPANY_RANK ? toCompany(only) : null;
}
/** The same words in any order, with initials joined. */
function anyOrder(words: string[]): string {
  const initials = words.filter((w) => w.length === 1).join('');
  return [...words.filter((w) => w.length > 1), ...(initials ? [initials] : [])].sort().join(' ');
}
/** Words like "Transport Services" do not count at the end. In front they are the name: "Global Payments" is not "Payments". */
function spelling(name: string): string {
  const words = nameTokens(name.replace(/\s*\/.*$/, '').replace(/&/g, ' ').replace(/\band\b/gi, ' ').replace(/['’]/g, ''));
  while (words.length > 1 && (DESCRIBES.has(words.at(-1)!) || words.at(-1) === 'transport') && words.at(-2) !== 'of') words.pop();
  return anyOrder(words);
}
/** Matched on the first words only, and what is missing says who it is: "Tencent" is not Tencent Music, "Equinox" not Equinox Gold. */
const isGuess = (typed: string, company: Company) => !company.byTicker && !alsoKnown(typed) && spelling(typed) !== spelling(company.title)
  && !describes(nameTokens(company.title).slice(nameTokens(typed).length));
/** Companies with several share classes appear once per ticker; the main one comes first. */
const firstShareClass = <T extends { cik_str: number }>(rows: T[], row: T): T => rows.find((r) => r.cik_str === row.cik_str) ?? row;

/** Letters added, dropped, changed or swapped between two spellings. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
const joined = (s: string) => nameTokens(s).join('');
/** One slip in a name, two in a long one. Short names are too close to each other to tell. */
export function isMisspelling(typed: string, name: string): boolean {
  const [a, b] = [joined(typed), joined(name)];
  // "Restaurants" is not a slip for "Restaurant".
  if (a === b || `${a}s` === b || a === `${b}s` || a[0] !== b[0] || Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 2) return false;
  return distance(a, b) <= (a.length < 9 ? 1 : 2);
}
/** Only household names are worth guessing at: a small company is more likely to be spelled like that than mistyped. */
const HOUSEHOLD_RANK = 300;
export function matchMisspelled(target: string, rows: Row[]): Company | null {
  const length = nameTokens(target).length;
  const near = rows.slice(0, HOUSEHOLD_RANK).filter((r) => {
    // Typed in part, the corrected part must lead to this company too: "Generall" could be several.
    const part = nameTokens(r.title).slice(0, length).join(' ');
    return isMisspelling(target, r.title) || (isMisspelling(target, part) && Number(matchCompany(part, rows)?.cik) === r.cik_str);
  });
  const found = new Set(near.map((r) => r.cik_str));
  return found.size === 1 ? toCompany(near[0]) : null;
}

/** The one listed company whose name starts with these words. A small foreign share has no reports we can read. */
function onlyStart(typed: string, rows: Row[]): Company | null {
  const words = nameTokens(typed);
  const starts = rows.filter((r) => startsWithTokens(nameTokens(r.title), words) && !contradicts(typed, r.title) && !/^[A-Z]{4}[FY]$/.test(r.ticker));
  return new Set(starts.map((r) => r.cik_str)).size === 1 ? toCompany(starts[0]) : null;
}

const listedCompanies = async (http: HttpClient, headers: Record<string, string>, signal?: AbortSignal): Promise<Row[]> =>
  Object.values(await fetchJson(http, 'https://www.sec.gov/files/company_tickers.json', tickersSchema, { source: 'EDGAR', ttlSeconds: 7 * 86_400, limit: SEC_LIMIT, headers, signal }));

// ---------- Wikipedia ----------
export const WIKI_LIMIT = { max: 30, windowSeconds: 60 };
/** Wikimedia asks automated clients to say where they can be found. */
export const WIKI_HEADERS = { 'User-Agent': 'SignalEngine/1.0 (+https://signalengine-five.vercel.app)' };
const pagesSchema = z.object({
  batchcomplete: z.unknown().optional(),
  error: z.object({ code: z.string() }).optional(),
  query: z.object({
    normalized: z.array(z.object({ from: z.string(), to: z.string() })).optional(),
    redirects: z.array(z.object({ from: z.string(), to: z.string(), tofragment: z.string().optional() })).optional(),
    pages: z.array(z.object({
      title: z.string(), ns: z.number().optional(), index: z.number().optional(), missing: z.boolean().optional(), invalid: z.boolean().optional(),
      pageprops: z.record(z.string(), z.string()).optional(), extract: z.string().optional(),
    })).optional(),
  }).optional(),
});
type Query = NonNullable<z.infer<typeof pagesSchema>['query']>;
type Page = NonNullable<Query['pages']>[number];

const COMPANY_WORDS = /\b(compan(y|ies)|corporation|conglomerate|bank|banking|retailer|manufacturer|firm|airline|insurer|chain|brand|business|provider|operator|producer|supplier|utility|publisher|consultancy|multinational|organi[sz]ation|carrier|automaker|brewer|developer|subsidiary|enterprise|startup|maker|store|stores|supermarket|restaurants?|studio|network|platform|exchange|agency|airport|hospitals?|clinic|cent(?:er|re)|medical|health ?care|health system|university|college|school|institute|laborator(?:y|ies)|museum|foundation|charity|nonprofit|non-profit|not-for-profit|union|association|society|cooperative|authority|department|ministry|team|club|partnership|holding|group|broadcaster|newspaper|magazine|website|online marketplace|(?:news|television|tv|cable|sports) channel|(?:fashion|auction|publishing|media|production|design) house|(?:networking|social media|streaming|messaging|hosting|sharing|video|music|delivery|postal|ride-hailing) service)\b/i;
const LEGAL_FORM = /\b(?:Inc|Incorporated|Ltd|Limited|LLC|LLP|plc|Corp|Corporation|GmbH|AG|S\.A|N\.V)\b/;
/**
 * The short description often says it. If not, the first sentence may: "Acme Limited is...", or "is a French fashion house".
 * Only the thing it is said to be counts, so "a European Union regulation" is not a union.
 */
function isOrganisation(p: Page): boolean {
  // "In a race, the peloton is the main group of riders": written small, it is a word and not a name.
  if (new RegExp(`\\b(?:[Aa]n?|[Tt]he) ${escaped(plainTitle(p.title).toLowerCase())}(?![\\p{L}\\p{N}])`, 'u').test(p.extract ?? '')) return false;
  if (COMPANY_WORDS.test(p.pageprops?.['wikibase-shortdesc'] ?? '')) return true;
  const [, name = '', what = ''] = /^(.*?)\b(?:is|was) an? (.*?)(?=[,.;]|\s(?:that|which|who|of|for|in|on|by|to|from|with|at|based|headquartered|founded|owned|operated|run|established)\b|$)/.exec(summaryOf(p) ?? '') ?? [];
  const last = what.split(' ').slice(-2).join(' ');
  return LEGAL_FORM.test(name) || [...last.matchAll(new RegExp(COMPANY_WORDS, 'gi'))].some((m) => m.index + m[0].length === last.length);
}

/** Ordinary article that is plausibly the thing asked about; for companies "Apple" must not become the fruit. */
function plausible(p: Page, company: boolean): boolean {
  if (p.missing || p.invalid || (p.ns ?? 0) !== 0 || p.pageprops?.disambiguation !== undefined) return false;
  return !company || isOrganisation(p);
}

/** "batteries" and "battery" are one subject. */
const singular = (w: string) => (w.length < 4 ? w : w.replace(/ies$/, 'y').replace(/([^siu])s$/, '$1'));
/** "American businessman (born 1985)", "German physicist (1879-1955)". */
const isPerson = (p: Page) => /\(born (?:c\. )?\d{4}|\(\d{4}\s?[–-]\s?\d{4}\)$|\bborn \d{4}\)?$/.test(p.pageprops?.['wikibase-shortdesc'] ?? '') || /^[^.]{0,120}\((?:[^()]*[;,] )?born\b/.test(p.extract ?? '');

export function pickTitle(target: string, pages: Page[], company: boolean): string | null {
  const wanted = nameTokens(target);
  const candidates = pages.filter((p) => plausible(p, company))
    .map((p) => ({ p, tokens: nameTokens(p.title.replace(/\s*\([^)]*\)$/, '')) }))
    .sort((a, b) => (a.p.index ?? 0) - (b.p.index ?? 0));
  const same = candidates.find((c) => c.tokens.length === wanted.length && startsWithTokens(c.tokens, wanted))
    ?? (company ? undefined : candidates.find((c) => c.tokens.map(singular).join(' ') === wanted.map(singular).join(' ')));
  // A longer title is only trusted for companies ("Ford" -> "Ford Motor Company"); for themes it is usually a narrower topic.
  return (same ?? (company ? candidates.find((c) => startsWithTokens(c.tokens, wanted)) : undefined))?.p.title ?? null;
}

/** Who or what this is, in the first sentence or two of its page. */
function summaryOf(p: Page): string | null {
  // Pronunciations and former names in brackets get in the way of the point.
  let text = (p.extract ?? '').split('\n')[0];
  for (let i = 0; i < 3; i++) text = text.replace(/\s*\([^()]*\)/g, '');
  const [first, second] = sentences(text.replace(/\s+([,.;])/g, '$1').replace(/\s+/g, ' ').trim());
  if (!first || first.length < 20) return null;
  return second && first.length + second.length < 300 ? `${first} ${second}` : shorten(first, 300);
}
const plainTitle = (title: string) => title.replace(/\s*\([^)]*\)$/, '');
/** The page carries the registered name as its title or opens with it. "DELTA is a cable operator" is not Delta Air Lines. */
function isAbout(p: Page, legalName: string): boolean {
  const legal = nameTokens(legalName);
  if (anyOrder(nameTokens(plainTitle(p.title))) === anyOrder(legal)) return true;
  const opening = summaryOf(p) ?? '';
  if (!startsWithTokens(nameTokens(opening), legal)) return false;
  // One word is not enough when the name goes on: "Vertex Pharmaceuticals" is not Vertex, Inc., and "Premier Inn" is not Premier, Inc.
  const [first, next = ''] = opening.replace(/^The /, '').split(' ');
  return legal.length > 1 || /[,;:]$/.test(first) || !/^\p{Lu}/u.test(next) || nameTokens(`x ${next}`).length === 1 || /^(?:ASA|AB|S\.p\.A|Oyj|KGaA|A\/S)\b/.test(next);
}
/** "General Electric was a conglomerate": not a description of a company that files accounts today. */
const PART_OF = /\b(?:is|are) (?:[^.]{0,80}?\b)?(?:division|subsidiary|business unit|unit|arm|segment|brand) of (?:the )?((?:\p{Lu}[\p{L}\p{N}&'’-]*(?:\.com)?)(?: (?:(?:of|and|&) )?\p{Lu}[\p{L}\p{N}&'’-]*)*)/u;
/** The company a page says its subject belongs to today. */
const parentOf = (p: Page): string | null => PART_OF.exec(summaryOf(p) ?? '')?.[1] ?? null;
/** A name on products, or part of the listed company itself, is no other organisation. */
const BRAND = /\b(?:is|was|are) (?:an? |the )?(?:[^.,;]{0,40} )?(?:brand names?|trademarks?|trade names?|brands? (?:of|owned by|used by))\b/i;
/** An organisation that goes by exactly this name, and is neither the listed company nor something of it. */
function isRival(typed: string, page: FoundPage, legalName: string): boolean {
  if (!page.title || !(page.direct || nameTokens(plainTitle(page.title)).join(' ') === nameTokens(typed).join(' '))) return false;
  const [about, legal] = [{ title: page.title, extract: page.description ?? '' }, nameTokens(legalName)];
  const parent = parentOf(about);
  return !/\(brand\)$/i.test(page.title) && !BRAND.test(about.extract) && !isAbout(about, legalName)
    && !` ${nameTokens(about.extract).join(' ')} `.includes(` ${legal.join(' ')} `) && !(parent && startsWithTokens(legal, nameTokens(parent)));
}
const isPast = (p: Page) => /\b(?:is|are|was|were)\b/.exec(summaryOf(p) ?? '')?.[0].startsWith('w') ?? false;

/** | separates titles and #<>[]{} are illegal in them; / and : would reach other namespaces or subpages. */
const searchable = (s: string) => phrase(s).replace(/[|#<>[\]{}:]/g, ' ').replace(/\s+/g, ' ').trim();

async function askWikipedia(params: Record<string, string>, http: HttpClient, signal?: AbortSignal): Promise<Query> {
  const opts: HttpOptions = {
    source: 'WIKIMEDIA', ttlSeconds: 7 * 86_400, limit: WIKI_LIMIT, signal, headers: WIKI_HEADERS, timeoutMs: 5_000, retries: 1,
    // A busy search service says so with HTTP 200. That is not an answer, and must not be remembered as one.
    refusal: (value) => {
      const code = (value as z.infer<typeof pagesSchema>).error?.code;
      return code ? new HttpError(/limit|busy|maxlag/i.test(code) ? 'rate_limited' : 'http', `en.wikipedia.org: ${/^[\w-]{1,60}$/.test(code) ? code : 'request was refused'}`) : null;
    },
  };
  // The introduction comes along, so describing the page takes no request of its own.
  const ask = () => fetchJson(http, `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'pageprops|extracts', ppprop: 'disambiguation|wikibase-shortdesc',
    exintro: '1', explaintext: '1', exlimit: 'max', ...params,
  })}`, pagesSchema, opts);
  const reply = await ask().catch(async (e: unknown) => {
    // The client has already repeated anything that failed with an error status.
    if (!(e instanceof HttpError && e.kind === 'rate_limited' && e.status === null)) throw e;
    await sleep(1_000, signal).catch(() => { throw e; });
    return ask();
  });
  return reply.query ?? {};
}

export interface FoundPage {
  title: string | null;
  description: string | null;
  /** The exact name turned out to belong to something that is not an organisation. */
  topic: string | null;
  /** The name as typed has a page or a list of meanings, whether or not it is any use here. So it is not a slip. */
  exists: boolean;
  /** The name as typed leads straight to this page, so everybody understands it. */
  direct: boolean;
  /** The name as typed leads to a list of meanings. */
  shared?: boolean;
  person?: boolean;
}
/** Not a company, but an organisation all the same. */
const PLACE = /^(?:city|county|state|town|village) of\b/i;
const NO_PAGE: FoundPage = { title: null, description: null, topic: null, exists: false, direct: false };

/** Looks a name up. With a listed company, only a page about that company will do. Throws when Wikipedia does not answer. */
export async function findWikipediaPage(target: string, targetType: TargetType, http: HttpClient, signal?: AbortSignal, legalName?: string | null): Promise<FoundPage> {
  const company = isCompany(targetType);
  const typed = searchable(target);
  const legal = legalName ? searchable(written(legalName)) : '';
  const names = [...new Set(legal ? [legal, searchable(displayName(legalName!)), typed] : [typed])].filter(Boolean);
  if (names.length === 0) return NO_PAGE;

  const direct = await askWikipedia({ titles: names.join('|') }, http, signal);
  const pageOf = (name: string): Page | undefined => {
    const title = direct.normalized?.find((n) => n.from === name)?.to ?? name;
    const redirect = direct.redirects?.find((r) => r.from === title);
    // A redirect into a section means the topic has no page of its own, so its views would be someone else's.
    if (redirect?.tofragment) return undefined;
    return direct.pages?.find((p) => p.title === (redirect?.to ?? title)) ?? (direct.pages?.length === 1 ? direct.pages[0] : undefined);
  };
  const own = pageOf(typed);
  const exists = !!own && !own.missing && !own.invalid;
  const search = async () => (await askWikipedia({ generator: 'search', gsrsearch: company ? `${legal ? searchable(displayName(legalName!)) : typed} company` : `"${typed}"`, gsrlimit: '8', gsrnamespace: '0' }, http, signal)).pages ?? [];

  if (legalName) {
    const fits = (p: Page) => plausible(p, true) && isAbout(p, legalName);
    // A page reached by the registered name is the company's, whatever its first words are.
    const hits = names.flatMap((n) => { const p = pageOf(n); return p && (n === typed ? fits(p) : plausible(p, true)) ? [p] : []; });
    const page = hits.find((p) => !isPast(p)) ?? (await search()).filter((p) => fits(p) && !isPast(p)).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))[0] ?? hits[0];
    if (!page) return NO_PAGE;
    return { title: page.title, description: isPast(page) ? null : summaryOf(page), topic: null, exists, direct: !!own && own.title === page.title };
  }
  const shared = company && own?.pageprops?.disambiguation !== undefined;
  if (own && exists && isPerson(own)) return { title: own.title, description: summaryOf(own), topic: null, exists, direct: true, person: true };
  if (own && (plausible(own, company) || (PLACE.test(typed) && plausible(own, false)))) return { title: own.title, description: summaryOf(own), topic: null, exists, direct: true };
  const found = await search();
  const title = pickTitle(typed, found, company);
  if (title) {
    const page = found.find((p) => p.title === title)!;
    // Of several with one name, a firm that is gone is not the one meant.
    if (!shared) return { title, description: summaryOf(page), topic: null, exists, direct: false };
    // Several things go by this word. One organisation called exactly that is the one meant: Stripe. "Notion Press" is not Notion.
    const words = (t: string) => nameTokens(plainTitle(t)).join(' ');
    const same = found.filter((p) => plausible(p, true) && !isPast(p) && words(p.title) === words(typed));
    return same.length === 1 && same[0].title === title ? { title, description: summaryOf(page), topic: null, exists, direct: false } : { ...NO_PAGE, exists, shared };
  }
  if (shared) return { ...NO_PAGE, exists, shared };
  if (company && !exists) {
    const subject = pickTitle(typed, (await askWikipedia({ generator: 'search', gsrsearch: `"${typed}"`, gsrlimit: '8', gsrnamespace: '0' }, http, signal)).pages ?? [], false);
    if (subject && nameTokens(typed).length > 1) return { title: null, description: null, topic: subject, exists: true, direct: false };
  }
  // "Verizon Business is a division of Verizon Communications" is about an organization, whatever else its page looks like.
  if (company && own && plausible(own, false) && parentOf(own)) return { title: own.title, description: summaryOf(own), topic: null, exists, direct: true };
  return company && own && plausible(own, false) && own.pageprops?.['wikibase-shortdesc'] ? { title: null, description: summaryOf(own), topic: own.title, exists, direct: false } : { ...NO_PAGE, exists };
}
export const findWikipediaTitle = async (...args: Parameters<typeof findWikipediaPage>) => (await findWikipediaPage(...args)).title;
/** The page for something already resolved. Asking twice costs one request: replies are remembered. */
export const pageFor = (e: ResolvedEntity, targetType: TargetType, http: HttpClient, signal?: AbortSignal) => findWikipediaPage(e.typed ?? e.name, targetType, http, signal, e.legal_name);

// ---------- Resolution ----------
/** Whether a phrase that reads like a subject is the full name of a large listed company: "energy transfer", "owens corning". */
export async function isListedName(name: string, http: HttpClient): Promise<boolean> {
  const headers = secHeaders();
  if (!headers || nameTokens(name).length < 2) return false;
  const rows = await listedCompanies(http, headers, AbortSignal.timeout(3_000)).catch(() => []);
  const company = matchCompany(name.toLowerCase(), rows);
  return !!company && nameTokens(company.title).length === nameTokens(name).length && rows.findIndex((r) => r.ticker === company.ticker) < LARGE_COMPANY_RANK;
}
export async function resolveCompany(target: string, http: HttpClient, signal?: AbortSignal): Promise<Company | null> {
  const headers = secHeaders();
  if (!headers) throw new AgentIssue('not_connected', 'SEC_USER_AGENT is not set');
  return matchCompany(target, await listedCompanies(http, headers, signal));
}

/** Short words that are words or first names. Other short capitals are initials: "HP", "CVS Health". */
const SHORT_WORDS = /^(?:air|art|bed|big|box|car|eli|gap|gas|jet|key|new|oil|old|one|red|sea|sun|two)$/i;
/** The registered name without shouting: "DELTA AIR LINES, INC." -> "Delta Air Lines, Inc." */
const written = (title: string) => title.replace(/\s*\/\s*(?:[A-Z]{2,3}\/?)?$/, '').split(/\s+/).map((w, i) => (i > 0 && /^(?:OF|AND|THE|FOR)$/.test(w) ? w.toLowerCase()
  : w.replace(/[A-Z]+/g, (part) => (w === w.toUpperCase() && !w.includes('&') && (part.length > 3 || SHORT_WORDS.test(part) || /^(?:INC|LTD|CO)$/.test(part)) ? part[0] + part.slice(1).toLowerCase() : part)))).join(' ');
/** "MICROSOFT CORP" -> "Microsoft": the phrase people actually write. */
export function displayName(title: string): string {
  const words = written(title).replace(/,/g, '').split(' ');
  const core = nameTokens(title).join(' ');
  while (words.length > 1 && nameTokens(words.slice(0, -1).join(' ')).join(' ') === core) words.pop();
  return words.join(' ');
}

const sameWords = (a: string, b: string) => joined(a) === joined(b);
/** "jpmorgan" -> "JPMorgan": the typed words as a better source writes them, or simply with capitals. */
function cased(typed: string, sources: Array<string | null | undefined>): string {
  if (/\p{Lu}/u.test(typed) && (typed.length < 5 || typed !== typed.toUpperCase())) return typed;
  for (const source of sources) {
    const words = source?.split(' ') ?? [];
    for (let n = 1; n <= words.length; n++) if (sameWords(words.slice(0, n).join(' '), typed)) return words.slice(0, n).join(' ');
  }
  return typed.toLowerCase().replace(/(^|[\s-])\p{Ll}/gu, (c) => c.toUpperCase());
}

/** Another listed company goes by exactly these words, or a larger one starts with them. */
function isShared(words: string[], company: Company, rows: Row[]): boolean {
  const own = nameTokens(company.title).length === words.length;
  const rank = rows.findIndex((r) => Number(company.cik) === r.cik_str);
  return rows.some((r, i) => {
    if (r.cik_str === Number(company.cik)) return false;
    const tokens = nameTokens(r.title);
    return startsWithTokens(tokens, words) && (tokens.length === words.length || (own && i < rank));
  });
}

/** The one name a listed company goes by here, on the page and in every search: complete enough to be clear, no longer than people write it. */
function canonicalName(typed: string, company: Company, page: FoundPage | null, rows: Row[]): string {
  const legal = nameTokens(company.title);
  const wanted = nameTokens(typed);
  const title = page?.title ? coreName(plainTitle(page.title)) : null;
  // "Amazon", but "Trip.com".
  const core = coreName(typed).replace(/ (?:and|&)$/i, '');
  const plain = title && /\.com\b/i.test(page!.title!) ? core : core.replace(/\.com$/i, '');
  if (!company.byTicker && alsoKnown(typed)) {
    const initials = plain.length <= 3 || nameTokens(company.title).map((w) => w[0]).join('').startsWith(plain.toLowerCase());
    return plain === plain.toLowerCase() && initials ? plain.toUpperCase() : cased(plain, [title]);
  }
  // A name that is an ordinary word without its last one keeps that one.
  if (/^\S+ Corp\.?$/.test(page?.title ?? '') && nameTokens(page!.title!).join() === legal.join()) return page!.title!;
  const full = displayName(company.title);
  // Two firms called Prudential: the registered form is what tells them apart.
  // But nobody takes the retailer for the tiny Target Group Inc.
  const rank = rows.findIndex((r) => r.cik_str === Number(company.cik));
  if (isShared(legal, company, rows.filter((_, i) => !farAhead(rank, i)))) return written(company.title);
  // A small foreign share is easily mistaken for a private firm of that name.
  if (!company.byTicker && legal.length === 1 && rank >= LARGE_COMPANY_RANK && /^[A-Z]{4}[FY]$/.test(company.ticker) && !hasLegalForm(typed)) return written(company.title);
  // Registered as "SCHWAB CHARLES", known as Charles Schwab.
  let name = title && (startsWithTokens(legal, nameTokens(title)) || anyOrder(legal) === anyOrder(nameTokens(title))) ? title : full;
  if (!company.byTicker && startsWithTokens(legal, wanted)) {
    const own = cased(plain, [title, full]);
    const rest = legal.slice(wanted.length);
    // "Chipotle" is enough; "Delta" is a letter, a river mouth and an airline.
    if (rest.length > 0 && isShared(wanted, company, rows)) name = full;
    else if (page?.direct || rest.every((t) => CORPORATE.has(t))) name = own;
    else if (!title) name = full.replace(/\./g, '').startsWith(own.replace(/\./g, '')) ? full : [own, ...full.split(' ').slice(wanted.length)].join(' ');
  }
  // Headlines say "Ford", not "Ford Motor". But "General" would not lead back to General Motors, and "Republic" is not what anyone calls Republic Services.
  for (let words = name.split(' '); words.length > 1 && /^(?:motors?|platforms)$/i.test(words.at(-1)!);) {
    words = words.slice(0, -1);
    if (matchCompany(words.join(' '), rows)?.cik === company.cik && !isShared(nameTokens(words.join(' ')), company, rows)) name = words.join(' ');
  }
  return name;
}

/** What a name stands for, decided once so that every source looks for the same organisation. Agents repeat a failed lookup, so its real reason surfaces later. */
/** Several words that end in a common noun written small. Firms are written with capitals, or do not end in one of these. */
const SUBJECT = /^\S+ (?:\S+ )*(?:drugs|medicines|vaccines|devices|vehicles|cars|trucks|batteries|chips|semiconductors|centers|computing|software|security|storage|energy|power|staffing|hiring|governance|compliance|regulation|analytics|automation|robotics|robots|drones|insurance|logistics|manufacturing|marketing|retail|banking|payments|lending|farming|agriculture|housing|construction|education|training|tourism|travel|infrastructure|networks|learning|intelligence|agents|care|services|management|industry|market|technology)$/;

export async function resolveEntity(input: { target: string; targetType: TargetType; mode: EvidenceMode; http: HttpClient }): Promise<ResolvedEntity> {
  const { http, targetType } = input;
  const typed = input.target.normalize('NFKC').replace(/\s+/g, ' ').trim();
  // The key stays with what was typed: a lookup that fails today must not split an entity's memory.
  const entity: ResolvedEntity = { key: entityKey(input.target), name: typed };
  if (input.mode === 'demo') return entity;
  // Rules, headlines and reference pages write it as one word, and they are searched by phrase.
  if (/^cyber[\s-]security$/i.test(typed)) entity.name = 'Cybersecurity';

  const headers = secHeaders();
  const rows = isCompany(targetType) && headers ? await listedCompanies(http, headers, AbortSignal.timeout(15_000)).catch(() => []) : [];
  let company = matchCompany(typed, rows);
  // Everything else waits for this, and a busy Wikipedia rarely recovers within seconds.
  const signal = AbortSignal.timeout(6_000);
  /** null when Wikipedia did not answer, which is not the same as having no page. */
  const lookUp = () => findWikipediaPage(entity.name, targetType, http, signal, company?.title).catch(() => null);
  let page: FoundPage | null = null;
  // Names of small foreign shares are often those of better known private firms, and such shares have no reports we can read.
  let passedOver = false;
  const rank = company ? rows.findIndex((x) => x.cik_str === Number(company!.cik)) : -1;
  if (company && !company.byTicker && !hasLegalForm(typed) && rank >= LARGE_COMPANY_RANK && /^[A-Z]{4}[FY]$/.test(company.ticker)) {
    let answered = true;
    const own = await findWikipediaPage(typed, targetType, http, signal).catch(() => { answered = false; return null; });
    if (!answered) { entity.maybe = written(company.title); company = null; }
    else if (own?.title && nameTokens(plainTitle(own.title)).join(' ') === nameTokens(typed).join(' ')) { company = null; page = own; }
    passedOver = !company;
  }
  if (company && isGuess(typed, company)) {
    // Somebody else may go by exactly this name.
    let answered = true;
    const own = await findWikipediaPage(typed, targetType, http, signal).catch(() => { answered = false; return null; });
    const rank = rows.findIndex((r) => r.cik_str === Number(company!.cik));
    // An everyday word or a subject is no rival for a large company: a company was asked for.
    const subject = own?.topic && (rank >= LARGE_COMPANY_RANK || SUBJECT.test(typed));
    if (own && (subject || isRival(typed, own, company.title))) {
      if (!subject && rank < LARGE_COMPANY_RANK) entity.maybe = displayName(company.title);
      company = null;
      page = own;
    }
    // Nobody could say. Another firm's figures are worse than none, unless it is large enough to be the one meant.
    else if (!answered && rank >= GIANT_RANK) { entity.maybe = displayName(company.title); company = null; }
  }
  page ??= await lookUp();
  if (!company && page?.title) {
    // Its page often carries the fuller name the registry uses. Both must be the same organisation.
    const listed = passedOver ? null : matchCompany(plainTitle(page.title), rows, true);
    if (listed && !listed.byTicker && isAbout({ title: page.title, extract: page.description ?? '' }, listed.title)) {
      company = listed;
      // The page may describe what the company used to be.
      if (isPast({ title: page.title, extract: page.description ?? '' })) page = await lookUp();
    } else if (page.direct && isMisspelling(typed, plainTitle(page.title))) entity.name = coreName(plainTitle(page.title));
    else if (isCompany(targetType)) entity.name = typed === typed.toLowerCase() ? cased(typed, [plainTitle(page.title)]) : typed;
  } else if (!company && page && !page.topic && !page.exists && !hasLegalForm(typed)) {
    // Only when nobody else goes by that spelling.
    company = matchMisspelled(typed, rows);
    if (company) page = await lookUp();
  }
  if (!company && !page && isCompany(targetType)) {
    // Wikipedia is silent, so the wording has to do: "data centers" is a subject, "Mayo Clinic" is not.
    if (targetType === 'client' && rows.length > 0 && SUBJECT.test(typed)) entity.is_topic = true;
    const near = hasLegalForm(typed) ? null : matchMisspelled(typed, rows);
    if (near) entity.maybe ??= displayName(near.title);
  }
  // Too small to be taken without asking, but no reason to say that nobody has this name.
  const start = company || passedOver || entity.maybe || entity.is_topic || page?.topic || page?.person ? null : onlyStart(typed, rows);
  if (start && page?.title && isAbout({ title: page.title, extract: page.description ?? '' }, start.title)) company = start;
  else if (start) entity.maybe = displayName(start.title);
  if (company) {
    Object.assign(entity, { cik: company.cik, ticker: company.ticker, legal_name: company.title, name: canonicalName(typed, company, page, rows) });
  }
  // Decided here, so that no source decides again and finds Tencent Music for Tencent.
  else if (rows.length > 0) entity.cik = null;
  if (page?.person && !company) entity.is_person = true;
  if (page?.shared && !company) entity.is_shared = true;
  if (page) {
    entity.wikipedia_title = page.title;
    // Nobody was asked whether a name is a company, so a plain guess gives way to a page that says otherwise.
    // Not when the list of companies could not be read: "Target" would become a goal.
    if (page.topic && !company && !/^(?:city|county|town|state|village|borough|commonwealth|department|ministry|port|university) of\b/i.test(typed) && targetType === 'client' && (rows.length > 0 || !headers)) { entity.is_topic = true; entity.wikipedia_title = page.topic; }
    if (entity.wikipedia_title) entity.description = page.description;
    const parent = !company && !entity.is_topic && isCompany(targetType) ? PART_OF.exec(page.description ?? '')?.[1] : null;
    if (parent && !sameWords(parent, entity.name)) entity.parent = parent;
  }
  // "Meta Platforms" shown as "Meta" needs no explanation; "microsft" shown as "Microsoft" does.
  if (!startsWithTokens(nameTokens(typed), nameTokens(entity.name)) && !sameWords(typed, entity.name)) entity.typed = typed;
  // Shown with its legal form because the plain name could be somebody else.
  else if (company && hasLegalForm(entity.name) && !hasLegalForm(typed)) entity.typed = typed;
  return entity;
}

/** The name public records use. They write "International Business Machines", never "IBM". */
export function recordName(e: ResolvedEntity): string {
  const legal = e.legal_name;
  return legal && e.name.length <= 4 && !startsWithTokens(nameTokens(legal), nameTokens(e.name)) ? coreName(displayName(legal)) : e.name;
}
