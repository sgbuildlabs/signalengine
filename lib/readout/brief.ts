import { isCompany, SOURCES, TOO_SHORT } from '@/lib/catalog/sources';
import type { EvidenceItem, HistoryPoint, RunRecord, SourceId } from '@/lib/types/contracts';
import { pickHeadlines } from '@/lib/agents/headlines';
import { coreName, escaped, nameTokens } from '@/lib/agents/text';
import { readable, webFacts, webSigns, webSteps, webSure } from './web';
import { DAY, day, midSentence, money, pct, possessive, rise, signed } from './words';
import { type FactKind, type Goal, SO_WHAT, type Tone } from './brief-copy';
import { amountIn, lastYear, stillAhead, learn, pointOf, said, type Sign, type Sure } from './point';
import { recordFacts } from './records';
import { type Step, stepsFor } from './steps';
import { topicPoint } from './topic';

/**
 * Turns a finished run into one page: what happened, what it usually means, what to ask. Worked out when the page is shown,
 * so briefs saved before a change here read the same as new ones. Pure, and every number in it comes from the record.
 */
export interface Fact {
  id: string;
  kind: FactKind;
  /** How much this deserves the reader's attention. Below MIN_ROW it stays out of the first screen. */
  points: number;
  tone: Tone;
  title: string;
  detail: string | null;
  /** The company's own words. */
  quote: string | null;
  /** When the document behind it was published, which is weeks after the period it covers. null when we only know the period. */
  published: string | null;
  /** What it means for this name in particular, or a caution. Never a line that would fit any other. */
  soWhat: string | null;
  source: string;
  /** The record it was read from, whatever its label says. WEB: a page the web study cites. */
  by: SourceId | 'WEB';
  /** Other pages that say the same. */
  also?: Array<{ label: string; url: string }>;
  /** Replaces the usual word next to the sign. */
  tag?: string;
  url: string;
  date: string | null;
  /** What stretch of time a figure covers. Missing for announcements. */
  period?: 'quarter' | 'year';
  /** Dollars behind a public record. */
  amount?: number;
  /** How that amount moved on the year before, in percent. */
  move?: number | null;
  /** The figure is out of the ordinary, so nothing is concluded from it. */
  unusual?: boolean;
  /** "Nike’s sales fell 11%" to start a headline, "its sales fell 11%" to continue one. */
  lead: string | null;
  follow: string | null;
  /** Growth on a year earlier, in percent, and when: "last quarter". */
  change?: number;
  when?: string;
  /** Share of revenue kept as operating profit, now and a year earlier. */
  margins?: [number, number];
  /** How much commitment a public record shows: 3 money or a rule in force, 2 work under way, 1 talk. */
  rung?: 1 | 2 | 3;
  names?: Array<{ name: string; note: string | null; url: string | null }>;
  /** More exact words from the same record. */
  words?: string[];
  due?: { text: string; date: string };
}
export interface Tile { id: string; label: string; value: string; before: string | null; period: string; tone: Tone; trend: { points: HistoryPoint[]; unit: string; /** What the bars show, with the first and last of them. */ label: string } | null; url: string }
export interface Line { text: string; source: string; url: string; date: string | null }
/**
 * How much the records could tell us about this name. Finding nothing, having nothing to look in, getting no answer and
 * reading a quiet company are four different things, and only the last one may be called quiet.
 */
export type Coverage =
  /** Filings with figures or announcements were read; for a subject, several records had something. */
  | 'read'
  /** It files in the US, but no figure or announcement could be taken from the filings. */
  | 'unreadable'
  /** It exists, but no US filings were found; for a subject, hardly any record covers it. */
  | 'thin'
  /** The records that would know did not answer. */
  | 'unanswered'
  /** They answered, and none of them knows the name. */
  | 'not_found';
export interface Brief {
  name: string;
  /** What the reader typed, when the page shows something else. */
  typed: string | null;
  ticker: string | null;
  topic: boolean;
  coverage: Coverage;
  /** Text is null when there is a page but its summary could not be had. */
  about: { text: string | null; url: string } | null;
  headline: string;
  summary: string;
  /** The facts behind the headline. */
  changes: Fact[];
  /** What to do with it. The only part that depends on why the reader is looking. */
  steps: Step[];
  sure: Sure | null;
  /** `leads`: the headline, the steps and the facts come from the web study. `adds`: they come from records and `web` stands next to them. */
  study: 'leads' | 'adds' | null;
  web: Fact[];
  /** What the reader asked, when it is more than the name. */
  asked: string | null;
  /** The company this belongs to. */
  parent: string | null;
  signs: Sign[];
  /** What the company says will come next, word for word. */
  outlook: { lines: string[]; url: string; date: string | null } | null;
  /** The name belongs to several. The page may be about another one. */
  shared: boolean;
  person: boolean;
  tiles: Tile[];
  /** Other facts about the target that did not make the first screen. */
  more: Fact[];
  news: Line[];
  around: Line[];
  suppliers: { title: string; note: string; rows: Array<{ name: string; count: number; isNew: boolean }>; url: string } | null;
  /** One line about what is not covered, or null when nothing is worth saying. */
  gap: string | null;
  /** The newest filing, for when we could not take the figures out of it ourselves. */
  filing: Line | null;
  /** True when asking again could fill in something that matters. */
  recheck: boolean;
  /** `used` is on this page, `other` answered with nothing worth showing here, `empty` does not know the name. */
  sources: { /** The name is too short to search these. */ tooShort: SourceId[]; used: SourceId[]; other: SourceId[]; empty: SourceId[]; failed: SourceId[]; /** We could not tell the industry, so its figures were never looked up. */ noIndustry: boolean };
  newsUrl: string;
}

const MAX_ROWS = 3;
const MIN_ROW = 2;
/** An announcement older than this is history. */
const EVENT_DAYS = 180;

/** "-$4.8B" reads as a typing error. */
const profitText = (n: number, currency: string) => (n < 0 ? `a loss of ${money(-n, currency)}` : money(n, currency));
/** By now another quarter has ended, and usually been reported too. */
const isOld = (date: string, now: number) => (now - Date.parse(date)) / DAY > 200;
/** "last quarter" while that is true, otherwise the period by name. A year may end a few days into January. */
function spanOf(period: 'quarter' | 'year', end: string, now: number): string {
  if (period === 'quarter' && !isOld(end, now)) return 'last quarter';
  const d = new Date(Date.parse(end) - 7 * DAY);
  return period === 'year' && d.getUTCMonth() === 11 ? `in ${d.getUTCFullYear()}` : `in the ${period} to ${new Date(end).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
}
const PROVIDER: Partial<Record<SourceId, string>> = { EDGAR: 'SEC filing', USASPENDING: 'USAspending.gov', FEDREG: 'Federal Register', LCA: 'US Department of Labor', SECTOR: 'US Census Bureau and Bureau of Labor Statistics', WIKIMEDIA: 'Wikipedia page views', GITHUB: 'GitHub', HACKERNEWS: 'Hacker News' };
const provider = (id: SourceId) => PROVIDER[id] ?? SOURCES[id].provider;

const ACRONYMS = new Set(['ibm', 'hsbc', 'sap', 'ups', 'amd', 'ge', 'gm', 'hp', 'bmw', 'bp', 'kpmg', 'pwc', 'tcs', 'ubs', 'ing', 'nhs', 'nasa', 'ai', 'esg', 'iot']);
/** What people call it. A name typed in small letters gets its capitals from whoever knows them. */
function nameOf(r: RunRecord): string {
  const typed = r.entity.name.trim();
  if (/\p{Lu}/u.test(typed)) return typed;
  if (ACRONYMS.has(typed) || (typed.length <= 5 && /[&\d]/.test(typed))) return typed.toUpperCase();
  if (typed === 'jpmorgan') return 'JPMorgan';
  const page = r.entity.wikipedia_title?.replace(/\s*\([^)]*\)$/, '').replace(/,? (?:Inc|Ltd|plc|LLC|Corporation|Company|Corp|SE|AG|SA)\.?$/i, '');
  if (page && page.toLowerCase().startsWith(typed.toLowerCase())) return page.slice(0, typed.length) + (isCompany(r.mission.target_type) ? '' : page.slice(typed.length));
  return isCompany(r.mission.target_type) ? typed.replace(/(^|[\s-])\p{Ll}/gu, (c) => c.toUpperCase()) : typed.charAt(0).toUpperCase() + typed.slice(1);
}

/** The reading a year before the newest one, by date. */
function yearBefore(points: HistoryPoint[], at: string): HistoryPoint | null {
  const gap = (p: HistoryPoint) => Math.abs((Date.parse(at) - Date.parse(p.ts)) / DAY - 365);
  const best = points.reduce<HistoryPoint | null>((a, p) => (!a || gap(p) < gap(a) ? p : a), null);
  return best && gap(best) <= 25 ? best : null;
}

const CHIEF_EXECUTIVE = '(?:[Cc]hief [Ee]xecutive(?: [Oo]fficer|(?! [Oo]fficer))|CEO)';
const CHIEF_FINANCIAL = '(?:[Cc]hief [Ff]inancial [Oo]fficer|CFO)';
const REGION = 'North|South|Latin|Asia|Europe|EMEA|Americas?|International|U\\.?S\\.?|China|India|Global';
const LEGAL_FORM = 'Inc|Incorporated|Corp|Corporation|Company|Co|Group|Holdings|plc|Ltd';
/** What may follow a title and a comma without naming a division: another title, a person, a date. */
const NOT_A_UNIT = 'Chief|President|Vice|Senior|Executive|Chair\\w*|Director|Treasurer|Secretary|General Counsel|Principal|Controller|Head|Interim|Member|Mr|Ms|Mrs|Dr|Effective|January|February|March|April|May|June|July|August|September|October|November|December';
const PAY = /award|compensation|deferred|retention|severance|bonus|incentive|salary|equity|stock option|\bplan\b/i;
/** Somebody comes or goes, said so plainly that a word about pay next to it does not matter. */
const PLAIN_MOVE = /\b(?:appointed|named (?!executive)|resign(?:s|ed|ing)?|retires?|step(?:s|ped|ping)? (?:down|aside)|elected|ceas(?:e|es|ed|ing) (?:to (?:serve|be)|serving|being)|(?:leave|leaves|leaving|left) (?:the Company|her|his|their|its)|died|pass(?:ed|es|ing) away)\b/i;
const MOVE = /appoint|elect|succe(?:ed|ssor)|retir|resign|transition|depart|terminat\w+ (?:of )?(?:[\w.’']+ ){0,4}employment|will (?:become|serve)|not (?:to )?stand/i;
/** Whose job a leadership filing is about. The title has to be the one changing hands at this company: a boss, an old job or the head of a region is not. When unsure, the answer claims less. */
export function leadershipKind(said: string | undefined, name = '', legalName = ''): FactKind {
  if (!said) return 'executive';
  const legalWords = legalName.split(/[\s,]+/).filter((w) => /^\p{L}+$/u.test(w)).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
  const longer = [LEGAL_FORM, ...legalWords].join('|');
  let quote = said.replace(/,? (?:who (?:will )?)?report(?:s|ing)? (?:directly )?to [^.;]*/g, '')
    .replace(/,? who (?:has |had |have |previously |formerly |most recently |currently )*(?:serve[sd]|was|is|held|been)\b[^,.;]*/g, '')
    // "retired Chief Executive Officer and Chairman of Acme Corp.": what somebody used to be.
    .replace(/,? (?:the |a )?(?:[Rr]etired|[Ff]ormer|[Ff]ormerly|[Pp]reviously|[Ee]x-?) ?(?=Chief|C[EF]O|Chair|President|Vice|Executive|Senior)[^,;]*?(?=[,;]|\.?$| (?:as|to|and (?:as|to|will|has|was)) )/g, '')
    // "elected Jane Doe, Chief Executive Officer of Acme, as a director": the new job comes after "as".
    .replace(/((?:[Aa]ppoint|[Ee]lect|[Nn]am)(?:s|es|ed|ing|ment of)? [^,;]{1,80}), [^;]{1,160}?,(?= (?:as|to serve as|to (?:the|its|our|[\w.&’]+’s?)(?: [\w.&’]+){0,3} Board)\b)/g, '$1');
  // "of Walmart" and ", Walmart Inc." are the company, "of Walmart U.S." is a part of it.
  for (const own of new Set([name, coreName(legalWords.join(' '))].filter(Boolean))) {
    quote = quote.replaceAll(new RegExp(`(?: (?:of|at|for)|(?<=Officer|Executive|CEO|CFO),)(?: [Tt]he)? ${escaped(own)}(?=(?:,? (?:${longer}|&)\\b\\.?)*(?!\\s\\p{Lu}))(?!\\s(?!${longer}|&)\\p{Lu})`, 'gu'), ' of the Company');
  }
  // Someone is dismissed "from" or "as" something. A plan is terminated too, and that is about pay.
  const dismissed = /\b(?:terminated|removed|dismissed|ousted) (?:(?!\b(?:plan|agreement|award|program)\b)[^.;]){0,60}?\b(?:from|as) (?!of\b)/i.test(quote);
  const plainly = dismissed || PLAIN_MOVE.test(quote);
  if (!plainly && PAY.test(quote)) return 'pay';
  if (!plainly && !MOVE.test(quote)) return 'unread';
  const elsewhere = `(?! (?:of|at) (?!(?:the|our|its) (?:Company|Firm|Corporation|Registrant)))(?! for \\p{Lu})(?! and (?:[\\p{L}-]+ ){1,3}(?:of|at|for) (?!the\\b)\\p{Lu})(?![\\s,–—-]*(?:${REGION})\\b)`;
  // ", Old Navy" is a division. After "the Company’s" the comma is followed by the person who has the job.
  const unit = `(?:(?<=(?:[’']s|\\b[Oo]ur|\\b[Ii]ts|\\b[Tt]he) (?:(?:[Cc]hairman|[Pp]resident|[Ii]nterim|[Cc]urrent|and),? )*${'TITLE'})|(?!, (?:the )?(?!(?:${NOT_A_UNIT})\\b)\\p{Lu}))`;
  const arriving = `(?:(?<!${/\b(?:died|passed away)\b/i.test(quote) ? 'never ' : 'serv(?:ed|es|ing) '})\\bas|\\b(?:appointed|named|elected|become)|\\b(?:role|position|office|retirement|resignation|departure|appointment|transition|death|passing) of|\\bnew|\\bceas\\w+ (?:to (?:serve|be)|serving|being)(?: as)?)`;
  // "Jane Doe, Chief Financial Officer, will retire": no other job may be named in between.
  const leaving = '(?:(?!Chief|President|Officer)[^.;]){0,80}\\b(?:retir|resign|step(?:s|ped|ping)? (?:down|aside)|depart|dismiss|ceas|leav(?:e|es|ing)\\b|left\\b|died\\b|pass(?:ed|es|ing) away|(?:was|been|is) (?:terminat|remov|oust))';
  const changesHands = (title: string) => {
    const here = `${title}${unit.replace('TITLE', title)}${elsewhere}`;
    return new RegExp(`${arriving} (?:(?!(?:to|for|with|by|[Aa]dvis[eo]r|[Aa]ssistant)\\b)[\\w’'&-]+,? ){0,8}?${here}|${here}${leaving}`, 'u').test(quote);
  };
  if (changesHands(CHIEF_EXECUTIVE)) return 'ceo';
  if (changesHands(CHIEF_FINANCIAL)) return 'cfo';
  if (/accounting officer|controller/i.test(quote)) return 'finance_role';
  return /(?:as an?|as a new|an) (?:\w+ ){0,3}director|members? of (?:the|its) Board|to the (?:[\w&.-]+ ){0,3}Board|from (?:the|its|our) (?:Company’s )?Board|serve on (?:the|its) Board|appointed (?:[\w.’'-]+ ){1,8}to (?:the|its) (?:[\w,&-]+ ){1,6}Committee\b|Fill the resulting vacancy|elected .{0,80} as a director|not (?:to )?stand/i.test(quote) ? 'board' : 'executive';
}

interface EventCopy { points: number; tone: Tone; title: string; lead: string | null; follow: string | null }
const EVENTS: Partial<Record<FactKind, (name: string) => EventCopy>> = {
  bankruptcy: (n) => ({ points: 9, tone: 'hard', title: 'Filed for bankruptcy protection or receivership', lead: `${n} is in bankruptcy or receivership`, follow: 'it is in bankruptcy or receivership' }),
  cyber: (n) => ({ points: 8, tone: 'hard', title: 'Reported a serious cybersecurity incident', lead: `${n} reported a serious cybersecurity incident`, follow: 'it reported a serious cybersecurity incident' }),
  accounts: (n) => ({ points: 8, tone: 'hard', title: 'Said past accounts can no longer be relied on', lead: `${n} says past accounts can no longer be relied on`, follow: 'it says past accounts are unreliable' }),
  control: (n) => ({ points: 8, tone: 'ask', title: 'Control of the company changed', lead: `Control of ${n} has changed`, follow: 'control has changed' }),
  restructuring: (n) => ({ points: 7, tone: 'hard', title: 'Announced a restructuring or closure', lead: `${n} plans to restructure or close part of its business`, follow: 'it plans cuts or closures' }),
  writedown: (n) => ({ points: 7, tone: 'hard', title: 'Wrote down the value of assets', lead: `${n} wrote down the value of assets`, follow: 'it wrote down the value of assets' }),
  deal: (n) => ({ points: 7, tone: 'ask', title: 'Completed a big purchase or sale', lead: `${n} completed a big purchase or sale`, follow: 'it completed a big deal' }),
  asset_deal: (n) => ({ points: 7, tone: 'ask', title: 'Completed a big purchase or sale', lead: `${n} completed a big purchase or sale`, follow: 'it completed a big deal' }),
  ceo: (n) => ({ points: 7, tone: 'ask', title: 'Change involving the chief executive', lead: `The chief executive role is changing at ${n}`, follow: 'the chief executive role is changing' }),
  cfo: (n) => ({ points: 6, tone: 'ask', title: 'Change involving the finance chief', lead: `The finance chief role is changing at ${n}`, follow: 'the finance chief role is changing' }),
  executive: (n) => ({ points: 4, tone: 'ask', title: 'Change in senior leadership', lead: `Senior leadership is changing at ${n}`, follow: 'senior leadership is changing' }),
  board: (n) => ({ points: 3, tone: 'ask', title: 'Change on the board', lead: `${n} is changing its board`, follow: null }),
  auditor: (n) => ({ points: 3, tone: 'ask', title: 'Changed its auditor', lead: `${n} changed its auditor`, follow: null }),
  finance_role: () => ({ points: 2, tone: 'ask', title: 'Change involving the head of accounting', lead: null, follow: null }),
  unread: () => ({ points: 1, tone: 'ask', title: 'Filing on leadership, the board or pay', lead: null, follow: null }),
  pay: () => ({ points: 1, tone: 'ask', title: 'Decision on executive pay', lead: null, follow: null }),
};
const KIND_OF: Record<string, FactKind> = { '1.03': 'bankruptcy', '1.05': 'cyber', '4.02': 'accounts', '5.01': 'control', '2.05': 'restructuring', '2.06': 'writedown', '2.01': 'deal', '4.01': 'auditor' };

/** Says which way a deal went, when the filing plainly does. */
function dealCopy(name: string, quote = ''): Pick<EventCopy, 'title' | 'lead' | 'follow'> | null {
  if (/\bParent\b|merger sub|surviving corporation|(?:acquisition|purchase) of (?:the Company|the Registrant)/i.test(quote)) return null;
  const bought = /complet\w+ (?:its|the) (?:[\w-]+ ){0,4}(?:acquisition|purchase) of/i.test(quote);
  const sold = /complet\w+ (?:its|the) (?:[\w-]+ ){0,4}(?:sale|divestiture|disposition|separation|spin-?off) of/i.test(quote);
  if (bought === sold) return null;
  const what = bought ? 'completed an acquisition' : 'completed a sale or split-off';
  return { title: bought ? 'Completed an acquisition' : 'Completed a sale or split-off', lead: `${name} ${what}`, follow: `it ${what}` };
}
/** The same form covers companies and buildings. Teams are merged only after the first kind. */
const isBusiness = (quote = '') => /\b(?:Inc|Corp|LLC|Ltd|plc|N\.V|S\.A|GmbH|merger|business|subsidiary|outstanding (?:shares|equity|stock)|Parent)\b/i.test(quote)
  && !/\b(?:propert(?:y|ies)|buildings?|real estate|land|acres|square feet|portfolio of)\b/i.test(quote);

/** The size and the end of a plan, which matter more than its name. */
function planDetail(e: EvidenceItem, now: number): string | null {
  const of = (about: string) => e.said?.find((x) => x.about === about)?.text ?? null;
  const [cost, savings, until] = [amountIn(of('plan_cost')), amountIn(of('plan_savings')), stillAhead(lastYear(of('plan_when')), now)];
  // Cash is often paid long after a cost was booked.
  const booked = /recogni[sz]ed|recorded|incurred/i.test(of('plan_when') ?? '') && !/paid in cash|cash (?:payments|expenditures)/i.test(of('plan_when') ?? '');
  return [cost && `It costs ${cost}${until && booked ? `, booked until ${until}` : ''}.`, savings && `It expects to save ${savings}.`, until && !(cost && booked) && `It runs to ${until}.`].filter(Boolean).join(' ') || null;
}
function eventFacts(r: RunRecord, name: string, now: number): Fact[] {
  return r.evidence.flatMap((e): Fact[] => {
    if (!e.event || e.event === '2.02' || !e.published_at) return [];
    const age = (now - Date.parse(e.published_at)) / DAY;
    const known = e.event === '5.02' ? !e.quote ? 'unread' : leadershipKind(e.quote, name, r.entity.legal_name ?? '') : KIND_OF[e.event];
    const kind = known === 'deal' && !isBusiness(e.quote) ? 'asset_deal' : known;
    const copy = kind && EVENTS[kind]?.(name);
    if (!copy || age > EVENT_DAYS) return [];
    const deal = known === 'deal' ? dealCopy(name, e.quote) : null;
    return [{ id: e.id, kind, ...copy, ...deal, points: kind === 'pay' || kind === 'unread' ? 1 : copy.points + (age <= 30 ? 1 : age > 90 ? -2 : 0), detail: kind === 'restructuring' ? planDetail(e, now) : kind === 'unread' && !e.quote ? 'We could not read what changed. Open the filing before you mention it.' : null, quote: e.said?.find((x) => x.about === 'plan_what')?.text ?? e.quote ?? null, soWhat: SO_WHAT[kind] ?? null, source: provider(e.source), by: e.source, url: e.url, date: e.published_at, published: e.published_at }];
  });
}

/** Some closures are announced with the results and never get a filing of their own. */
function leavingFact(r: RunRecord, name: string, now: number): Fact[] {
  const e = r.evidence.filter((x) => x.event === '2.02').sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0];
  const text = e?.said?.find((x) => x.about === 'leaving')?.text;
  if (!text || !e?.published_at || (now - Date.parse(e.published_at)) / DAY > EVENT_DAYS || r.evidence.some((x) => x.event === '2.05' && x.published_at && (now - Date.parse(x.published_at)) / DAY <= EVENT_DAYS)) return [];
  return [{ id: `${e.id}:leaving`, kind: 'restructuring', points: 6, tone: 'hard', title: 'Announced that it is giving something up', detail: null, quote: text, soWhat: null, source: 'Results release', by: 'EDGAR', url: e.url, date: e.published_at, published: e.published_at,
    lead: `${name} plans to close or leave part of its business`, follow: null }];
}

const signalOf = (r: RunRecord, type: string) => r.raw_signals.find((s) => s.signal_type === type);
const historyOf = (r: RunRecord, type: string) => r.series.find((s) => s.signal_type === type)?.points ?? [];
const figureOf = (r: RunRecord, kind: string) => r.evidence.find((e) => e.figure?.kind === kind && e.figure.end !== null);
const REPORT = /\((?:10-Q|10-K|20-F)\)$/;

/** Results come out weeks before the quarterly report that the figures are read from. */
function freshResults(r: RunRecord): EvidenceItem | null {
  const results = r.evidence.find((e) => e.event === '2.02');
  const report = r.evidence.find((e) => REPORT.test(e.title));
  return results?.published_at && (!report?.published_at || results.published_at > report.published_at) ? results : null;
}

/** The filing at the same address, if it is one of those listed. */
const publishedOn = (r: RunRecord, url: string) => r.evidence.find((e) => e.url === url && !e.figure && e.published_at)?.published_at ?? null;

function salesFact(r: RunRecord, name: string, now: number): Fact[] {
  const fresh = freshResults(r);
  const reported = figureOf(r, 'sales');
  const history = historyOf(r, 'revenue_growth');
  const old = signalOf(r, 'revenue_growth');
  let change: number | null;
  let at: { url: string; date: string | null; detail: string | null; quote: string | null };
  let before: number | null;
  let span = 'last quarter';
  let period: Fact['period'];
  if (fresh) {
    if (!fresh.figure) {
      return [{ id: fresh.id, kind: 'results', points: 4, tone: 'ask', title: `Published new results on ${day(fresh.published_at!)}`, detail: reported ? 'The figures further down are from the report before.' : null, quote: fresh.quote ?? null,
        soWhat: null, source: 'Results release', by: 'EDGAR', url: fresh.url, date: fresh.published_at, published: fresh.published_at, lead: `${name} has just published new results`, follow: null }];
    }
    change = fresh.figure.change;
    before = old?.raw_value ?? null;
    at = { url: fresh.url, date: fresh.published_at, detail: null, quote: said(r, 'sales_reason') ?? said(r, 'regions') ?? fresh.quote ?? null };
  } else if (reported?.figure) {
    const f = reported.figure;
    change = f.change;
    before = history.at(-1)?.value ?? null;
    period = f.period;
    span = spanOf(period, f.end!, now);
    at = { url: reported.url, date: f.end, quote: null, detail: f.value !== null && f.prior !== null ? `${money(f.value, f.currency)} in the ${f.period} to ${day(f.end!)}, against ${money(f.prior, f.currency)} a year earlier.` : null };
  } else if (old) {
    change = old.raw_value;
    before = history.at(-1)?.value ?? null;
    period = 'quarter';
    span = spanOf(period, old.timestamp, now);
    at = { url: old.source_url ?? '', date: old.timestamp, quote: null, detail: `In the quarter to ${day(old.timestamp)}, against the same quarter a year earlier.` };
  } else return [];
  if (change === null) return [];
  const flat = Math.abs(change) < 1;
  const kind: FactKind = flat || (change > 0 && change < 5) ? 'sales_flat' : change < 0 ? 'sales_down' : 'sales_up';
  const turned = kind === 'sales_down' && before !== null && before > 1;
  const points = flat ? 4 : turned ? 8 : change <= -3 || change >= 10 ? 7 : 5;
  const yearAgo = !fresh && period === 'quarter' && at.date ? yearBefore(history, at.date) : null;
  const slower = !reported?.figure?.restated && yearAgo && change > 0 && yearAgo.value - change >= 5 && change < yearAgo.value * 0.67 ? yearAgo : null;
  const words = flat ? 'revenue was flat' : `revenue ${change < 0 ? 'fell' : 'grew'} ${pct(change)}`;
  const stale = at.date !== null && (period === 'year' ? (now - Date.parse(at.date)) / DAY > 400 : isOld(at.date, now));
  return [{ id: 'sales', kind, points: stale ? points - 2 : points, tone: change < 0 && !flat ? 'hard' : kind === 'sales_flat' ? 'ask' : 'good', title: `${words[0].toUpperCase()}${words.slice(1)} ${span}`, ...at, published: publishedOn(r, at.url), detail: at.detail && turned ? `${at.detail} The quarter before, it grew ${pct(before!)}.` : at.detail && slower ? `${at.detail} A year ago it was growing ${pct(slower.value)}, so growth is slowing.` : at.detail,
    soWhat: SO_WHAT[kind] ?? null, change, when: span, source: fresh ? 'Results release' : provider('EDGAR'), by: 'EDGAR', period, lead: `${possessive(name)} ${words} ${span}`, follow: `its ${words}` }];
}

function profitFact(r: RunRecord, name: string, now: number): Fact[] {
  const item = figureOf(r, 'operating_profit') ?? figureOf(r, 'pretax_profit');
  const f = item?.figure;
  if (!item || !f || f.value === null || f.prior === null) return [];
  const s = figureOf(r, 'sales')?.figure;
  const label = f.kind === 'operating_profit' ? 'Operating profit' : 'Profit before tax';
  const margins = s?.end === f.end && s?.value && s.prior ? [(f.value / s.value) * 100, (f.prior / s.prior) * 100] : null;
  const loss = f.value < 0;
  const wasLoss = f.prior < 0;
  const down = f.value < f.prior;
  // The comparison is with a year ago. Only the quarter in between says whether the company has just crossed zero or did so long since.
  const previous = f.period === 'year' ? f.prior : f.kind === 'operating_profit' ? historyOf(r, 'operating_margin').find((p) => { const gap = (Date.parse(f.end!) - Date.parse(p.ts)) / DAY; return gap >= 70 && gap <= 110; })?.value ?? null : null;
  const crossed = loss !== wasLoss;
  const justCrossed = crossed && previous !== null && previous < 0 !== loss;
  const moved = f.prior === 0 ? 100 : (Math.abs(f.value - f.prior) / Math.abs(f.prior)) * 100;
  const big = margins ? Math.abs(margins[0] - margins[1]) : 0;
  // Sales up and profit down, or the other way round, is worth a line even when both are small.
  const opposite = s?.change != null && Math.abs(s.change) >= 1 && moved >= 3 && (s.change > 0) === down;
  const points = freshResults(r) ? 0 : opposite && big < 1 ? 4 : justCrossed ? 7 : crossed ? (loss ? 6 : 5) : big >= 1 && moved >= 3 ? 6 : big >= 1 || moved >= 10 ? 4 : moved >= 3 ? 2 : 0;
  const noun = loss && wasLoss ? (f.kind === 'operating_profit' ? 'Operating loss' : 'Loss before tax') : label;
  const verb = loss && wasLoss ? (down ? 'widened' : 'narrowed') : loss ? 'turned into a loss' : wasLoss ? 'returned after a loss' : down ? `fell ${pct(moved)}` : rise(moved);
  // A smaller loss, a first profit after one and a profit that grew less than revenue are not money to spend.
  const thinner = margins !== null && Number((f.gain && f.value > f.gain.value && s?.value ? ((f.value - f.gain.value) / s.value) * 100 : margins[0]).toFixed(1)) < Number(margins[1].toFixed(1));
  // A year ago was a low point, so "up 52%" describes the hole and not the climb.
  const usual = s?.restated ? [] : historyOf(r, 'operating_margin').map((p) => p.value).slice(-8).sort((a, b) => a - b);
  // Money that came once says nothing about how well it sells.
  const gain = f.gain && f.value > f.gain.value ? f.gain : null;
  const without = gain && margins && s?.value ? ((f.value - gain.value) / s.value) * 100 : null;
  const middle = usual[Math.floor(usual.length / 2)] ?? 0;
  const calm = s?.change == null || Math.abs(s.change) < 10;
  const strange = !gain && f.period === 'quarter' && margins !== null && usual.length >= 6 && calm && middle > 0
    && (down ? margins[0] < usual[0] - 5 : margins[0] > usual.at(-1)! + 5 || (margins[0] > 1.4 * middle && margins[0] > usual.at(-1)!));
  const yearBeforeThat = historyOf(r, 'operating_margin').find((p) => { const gap = (Date.parse(f.end!) - Date.parse(p.ts)) / DAY; return gap >= 700 && gap <= 760; });
  const lowBase = !down && !loss && !wasLoss && moved >= 25 && f.period === 'quarter' && margins !== null && usual.length >= 6 && margins[1] < 0.6 * usual[Math.floor(usual.length / 2)]
    // Some quarters are low every year.
    && yearBeforeThat !== undefined && margins[1] < 0.6 * yearBeforeThat.value;
  const kind: FactKind = loss ? 'loss' : down ? 'profit_down' : justCrossed ? 'profit_back' : wasLoss ? 'profit_swing' : thinner ? 'profit_thin' : 'profit_up';
  const span = spanOf(f.period, f.end!, now);
  // "Operating profit returned after a loss last quarter" would say the loss was last quarter.
  const when = span !== 'last quarter' || !wasLoss ? ` ${span}` : '';
  const made = `made ${loss ? (f.kind === 'operating_profit' ? 'an operating loss' : 'a loss before tax') : f.kind === 'operating_profit' ? 'an operating profit' : 'a profit before tax'}`;
  const against = `against a ${loss ? 'profit' : 'loss'} a year earlier`;
  const words = crossed && !justCrossed
    ? { title: `M${made.slice(1)}, ${against}`, lead: `${name} ${made} ${span}, ${against}`, follow: `it ${made}, ${against}` }
    : { title: `${noun} ${verb}${span !== 'last quarter' ? when : ''}`, lead: `${possessive(name)} ${midSentence(noun)} ${verb}${when}`, follow: `${midSentence(noun)} ${verb}` };
  return [{ id: 'profit', kind, points, tone: down ? 'hard' : loss || lowBase || strange || kind === 'profit_thin' ? 'ask' : 'good', ...words, period: f.period,
    detail: `${loss ? 'A' : ''}${profitText(f.value, f.currency).slice(loss ? 1 : 0)} in the ${f.period} to ${day(f.end!)}, against ${profitText(f.prior, f.currency)} a year earlier.${margins && !loss ? ` That is ${margins[0].toFixed(1)}% of revenue${wasLoss ? '' : `, against ${margins[1].toFixed(1)}%`}.` : ''}${gain ? ` It includes a gain of ${money(gain.value, f.currency)}, listed as “${gain.label}”.` : ''}`,
    quote: null, soWhat: without !== null ? `Without that gain it keeps ${without.toFixed(1)}% of revenue, against ${margins![1].toFixed(1)}% a year earlier.` : strange ? 'This is far from its usual level. Find out why before you quote it.' : lowBase ? 'The quarter a year ago was unusually weak, so the rise looks stronger than it is.' : kind === 'profit_swing' && usual.length < 4 ? 'A loss a year ago makes this comparison look strong.' : SO_WHAT[kind] ?? null, ...(margins && { margins: [without ?? margins[0], margins[1]] as [number, number] }), ...((strange || lowBase || (kind === 'profit_swing')) && { unusual: true }), source: provider('EDGAR'), by: 'EDGAR', url: item.url, date: f.end, published: publishedOn(r, item.url) }];
}

/** Whether contracts are a real part of the business: null when its revenue is unknown or in another currency. */
function contractsMatter(r: RunRecord): boolean | null {
  const f = figureOf(r, 'contracts')?.figure;
  const s = figureOf(r, 'sales')?.figure;
  if (!f || !s?.value || s.currency !== 'USD') return null;
  return Math.max(f.value ?? 0, f.prior ?? 0) >= s.value * (s.period === 'quarter' ? 4 : 1) * 0.01;
}
function contractFact(r: RunRecord, name: string): Fact[] {
  const item = figureOf(r, 'contracts');
  const f = item?.figure;
  if (!item || !f || f.value === null || f.prior === null || f.change === null || Math.abs(f.change) < 25 || Math.max(f.value, f.prior) < 1e6) return [];
  // A big change in something small is still small.
  const matters = contractsMatter(r);
  const abroad = matters === null && figureOf(r, 'sales') !== undefined;
  // Cancelled contracts can outweigh new ones, and a total below zero is not an amount anyone was paid.
  const cancelled = f.value <= 0;
  const up = f.change > 0;
  const kind: FactKind = up ? 'contracts_up' : 'contracts_down';
  const words = cancelled ? 'No new US government contract money on balance' : `US government contracts ${up ? rise(f.change) : `fell ${pct(f.change)}`}`;
  return [{ id: 'contracts', kind, points: matters ? 5 : matters === null && !abroad ? 4 : 1, tone: up ? 'good' : 'hard', title: words,
    detail: cancelled ? `Cancellations and corrections outweighed new awards in the year to ${day(f.end!)}, against ${money(f.prior, 'USD')} the year before.` : `${money(f.value, 'USD')} in the year to ${day(f.end!)}, against ${money(f.prior, 'USD')} the year before.`, quote: null,
    soWhat: matters ? null : abroad ? 'Its revenue is in another currency, so we do not say how large a part this is.' : matters === null ? 'We have no figure for its total income, so we cannot say how much this matters.' : 'This is a small part of what it does.',
    source: provider('USASPENDING'), by: 'USASPENDING', amount: f.value, move: f.change, ...(cancelled ? {} : { rung: 3 as const }), url: item.url, date: f.end, published: null, lead: matters !== false && !abroad && !cancelled ? `${possessive(name)} ${words}` : null, follow: matters && !cancelled ? `its ${words}` : null }];
}

const INTEREST: Record<string, { noun: string; unit: string; min: number }> = {
  public_attention: { noun: 'Views of its Wikipedia page', unit: 'views a day', min: 50 },
  open_source_activity: { noun: 'New open-source projects', unit: 'new ones', min: 20 },
  community_discussion: { noun: 'Discussion among software people', unit: 'stories', min: 10 },
};
/** Paperwork agencies publish every week. */
const ROUTINE = /application from|information collection|(?:request|solicitation|call) (?:of|for) nominations|submission for (?:omb )?review|renewal of|meeting|comment request/i;
const median = (values: number[]) => { const v = [...values].sort((a, b) => a - b); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
/** For a subject rather than a company: rules, conditions and interest. */
function topicFacts(r: RunRecord, name: string, now: number): Fact[] {
  const out: Fact[] = [];
  const rules = r.evidence.filter((e) => e.source === 'FEDREG' && e.published_at && (now - Date.parse(e.published_at)) / DAY <= 90);
  // The search reads whole documents, so many only mention the subject in passing. The title says what one is about.
  const words = nameTokens(name);
  const about = (title: string) => { const said = nameTokens(title); return words.length > 0 && words.every((w) => said.some((t) => (w.length > 3 ? t.includes(w.slice(0, 6)) : t === w))); };
  for (const e of rules.sort((a, b) => Number(about(b.title)) - Number(about(a.title))).slice(0, 2)) {
    const [, type = 'Document', full = e.title] = /^(Rule|Proposed Rule|Notice|Presidential Document): (.*)$/.exec(e.title) ?? [];
    const title = full.replace(/\s+\S*\.\.\.$/, '…');
    const kind: FactKind = type === 'Proposed Rule' ? 'proposal' : type === 'Notice' ? 'notice' : 'rule';
    const weight = !about(title) || (kind === 'notice' && ROUTINE.test(title)) ? 1 : kind === 'rule' ? 6 : kind === 'proposal' ? 5 : 4;
    out.push({ id: e.id, kind, points: weight, tone: 'ask', title, detail: `${type === 'Presidential Document' ? 'Signed by the US President' : `${type === 'Rule' && /\binterim\b/i.test(title) ? 'Interim rule' : type} from a US agency`}.${/\bcomment period\b/i.test(title) ? ' It asks for comments.' : ''}${about(title) ? '' : ` It mentions ${name}.`}`, quote: null, soWhat: SO_WHAT[kind] ?? null, source: provider('FEDREG'), by: 'FEDREG', ...(weight >= 4 && kind !== 'notice' && { rung: 3 as const }), url: e.url, date: e.published_at, published: e.published_at,
      lead: weight >= 4 ? `${name}: ${type === 'Rule' ? 'a new US rule' : kind === 'proposal' ? 'a proposed US rule' : kind === 'notice' ? 'a new US government notice' : 'a new document signed by the US President'}` : null, follow: null });
  }
  for (const l of industry(r)) {
    if (l.move === null || Math.abs(l.move) < l.least) continue;
    out.push({ id: l.type, kind: 'industry', points: 5, tone: l.move > 0 ? 'good' : 'hard', title: l.title, detail: l.text, quote: null, soWhat: l.meaning, source: provider('SECTOR'), by: 'SECTOR', url: l.url, date: l.date, published: l.date, lead: `${name}: ${midSentence(l.title)}`, follow: null });
  }
  for (const [type, d] of Object.entries(INTEREST)) {
    // Code projects say something about a technology and little about an industry.
    if (type !== 'public_attention' && !['offering', 'capability'].includes(r.mission.target_type)) continue;
    const s = signalOf(r, type);
    const history = historyOf(r, type);
    if (!s || history.length < 3) continue;
    const before = yearBefore(history, s.timestamp);
    const base = before?.value ?? median(history.map((p) => p.value));
    if (Math.max(base, s.raw_value) < d.min || base <= 0) continue;
    const change = (s.raw_value / base - 1) * 100;
    // Up and down inside its usual range is no news.
    const readings = history.map((p) => p.value);
    // Interest in most pages dips at weekends and holidays.
    if (s.source === 'WIKIMEDIA' && !before && change < 0 && change > -50) continue;
    if (Math.abs(change) < 15 || (s.raw_value <= Math.max(...readings) && s.raw_value >= Math.min(...readings))) continue;
    const kind: FactKind = change > 0 ? 'interest' : 'interest_down';
    const item = r.evidence.find((e) => e.source === s.source);
    const round = (v: number) => Math.round(v).toLocaleString('en-US');
    out.push({ id: type, kind, points: change > 0 ? 3 : 2, tone: change > 0 ? 'good' : 'hard', title: `${d.noun} ${change > 0 ? 'up' : 'down'} ${pct(change)}`, detail: `${round(s.raw_value)} ${d.unit}${d.unit === 'views a day' || !s.window_days ? '' : ` in ${s.window_days} days`}, against ${round(base)} ${before ? 'a year earlier' : 'usually'}.`, quote: null,
      soWhat: SO_WHAT[kind] ?? null, source: provider(s.source as SourceId), by: s.source as SourceId, url: s.source_url ?? item?.url ?? '', date: s.timestamp, published: s.timestamp,
      // Fewer page views say too little to be the finding of a page.
      lead: kind === 'interest_down' ? null : `${name}: ${midSentence(d.noun)} ${change > 0 ? 'up' : 'down'} ${pct(change)}`, follow: null });
  }
  return out;
}

interface Condition { type: string; title: string; text: string; meaning: string; move: number | null; least: number; url: string; date: string }
function industry(r: RunRecord): Condition[] {
  const titleOf = (type: string) => r.evidence.find((e) => e.source === 'SECTOR' && e.signal_types?.includes(type))?.title ?? '';
  const named = /in (?:US )?([a-z][a-z, ]*?)(?: rate| use|$)/.exec(titleOf('sector_outlook') || titleOf('sector_ai_use'))?.[1] ?? null;
  const field = named ? `US ${named}` : 'the industry';
  return ([
    ['sector_outlook', 'Business conditions', 1, (v: number) => `Firms in ${field} rate their own business ${v.toFixed(0)} out of 100`, (v: number) => v.toFixed(0), 'Firms were asked how their own business is doing.'],
    // Monthly job counts jump around, so a small change says little.
    ['sector_job_openings', 'Open jobs', 10, (v: number) => `${Math.round(v).toLocaleString('en-US')} thousand open jobs in ${field}`, (v: number) => `${Math.round(v).toLocaleString('en-US')} thousand`, 'Open jobs are an early sign of whether firms plan to grow.'],
    ['sector_ai_use', 'Use of AI', 2, (v: number) => `${v.toFixed(0)}% of firms in ${field} use AI`, (v: number) => `${v.toFixed(0)}%`, 'Adoption shows where budgets and habits are moving.'],
  ] as const).flatMap(([type, noun, least, say, amount, meaning]) => {
    const s = signalOf(r, type);
    if (!s) return [];
    const history = historyOf(r, type);
    const before = yearBefore(history, s.timestamp);
    const move = before ? (type === 'sector_job_openings' ? (s.raw_value / before.value - 1) * 100 : s.raw_value - before.value) : null;
    const direction = move === null || Math.abs(move) < least ? null : move > 0;
    const verb = type === 'sector_outlook' ? (direction ? 'got better' : 'got worse') : `${direction ? 'rose' : 'fell'}${type === 'sector_job_openings' ? ` ${pct(move ?? 0)}` : ''}`;
    // Some surveys are younger than a year. Their oldest reading still gives the number something to stand next to.
    const first = history[0];
    const than = before ? `, against ${amount(before.value)} a year earlier` : first ? `, against ${amount(first.value)} in ${new Date(first.ts).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}` : '';
    return [{ type, title: direction === null ? `${noun} in ${field}` : `${noun} in ${field} ${verb} in a year`, text: `${say(s.raw_value)}${than}.`, meaning, move, least, url: s.source_url ?? '', date: s.timestamp }];
  });
}

function tilesOf(r: RunRecord): Tile[] {
  const out: Tile[] = [];
  /** Bars often show something other than the big number above them, so they say what, and from where to where. */
  const captioned = (label: string, points: HistoryPoint[], say: (v: number) => string) => `${label}, last ${points.length} quarters: from ${say(points[0].value)} to ${say(points.at(-1)!.value)} now`;
  const growthTrend = (all: HistoryPoint[]) => { const points = all.slice(-9); return { points, unit: '%', label: captioned('Growth on a year earlier', points, signed) }; };
  const fresh = freshResults(r);
  const growth = signalOf(r, 'revenue_growth');
  const past = [...historyOf(r, 'revenue_growth'), ...(growth ? [{ ts: growth.timestamp, value: growth.raw_value }] : [])];
  const sales = figureOf(r, 'sales');
  const tone = (v: number): Tone => (Math.abs(v) < 1 ? 'ask' : v > 0 ? 'good' : 'hard');
  if (fresh?.figure?.change != null) {
    const v = fresh.figure.change;
    out.push({ id: 'sales', label: 'Revenue on a year earlier', value: signed(v), before: past.length ? `${signed(past.at(-1)!.value)} the quarter before` : null, period: `Latest quarter, announced ${day(fresh.published_at!)}`, tone: tone(v),
      trend: past.length ? growthTrend([...past, { ts: fresh.published_at!, value: v }]) : null, url: fresh.url });
  } else if (sales?.figure && sales.figure.value !== null) {
    const f = sales.figure;
    out.push({ id: 'sales', label: `Revenue in the ${f.period}`, value: money(f.value!, f.currency), before: f.change === null ? null : `${signed(f.change)} on a year earlier`, period: `To ${day(f.end!)}`, tone: tone(f.change ?? 0),
      trend: past.length > 3 && f.period === 'quarter' ? growthTrend(past) : null, url: sales.url });
  } else if (growth) {
    out.push({ id: 'sales', label: 'Revenue on a year earlier', value: signed(growth.raw_value), before: past.length > 1 ? `${signed(past.at(-2)!.value)} the quarter before` : null, period: `Quarter to ${day(growth.timestamp)}`, tone: tone(growth.raw_value),
      trend: past.length > 3 ? growthTrend(past) : null, url: growth.source_url ?? '' });
  }
  const profit = figureOf(r, 'operating_profit') ?? figureOf(r, 'pretax_profit');
  if (profit?.figure?.value != null) {
    const f = profit.figure;
    const margin = signalOf(r, 'operating_margin');
    const points = margin && f.kind === 'operating_profit' ? [...historyOf(r, 'operating_margin'), { ts: margin.timestamp, value: margin.raw_value }].slice(-9) : [];
    out.push({ id: 'profit', label: f.kind === 'operating_profit' ? 'Operating profit' : 'Profit before tax', value: money(f.value!, f.currency).replace('-', '−'), before: f.change === null || f.value! < 0 || f.prior! < 0 ? (f.prior === null ? null : `${profitText(f.prior, f.currency)} a year earlier`.replace(/^a /, 'A ')) : `${signed(f.change)} on a year earlier`,
      period: `${f.period === 'quarter' ? 'Quarter' : 'Year'} to ${day(f.end!)}${fresh ? ', before the latest results' : ''}${f.gain ? '. Includes a one-time gain' : ''}`, tone: f.prior === null || (f.value! < 0 && f.value! >= f.prior) ? 'ask' : f.value! >= f.prior ? 'good' : 'hard',
      trend: points.length > 3 ? { points, unit: '%', label: captioned('Share of revenue', points, (v) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`) } : null, url: profit.url });
  }
  const contracts = figureOf(r, 'contracts');
  // A sliver of a large company's income is not one of its key numbers.
  if (contracts?.figure?.value != null && contracts.figure.value >= 1e6 && (sales ? contractsMatter(r) : true)) {
    const f = contracts.figure;
    const s = signalOf(r, 'federal_awards');
    const points = s ? [...historyOf(r, 'federal_awards'), { ts: s.timestamp, value: s.raw_value }].slice(-9) : [];
    out.push({ id: 'contracts', label: 'US government contracts', value: money(f.value!, 'USD'), before: f.change === null ? null : `${signed(f.change)} on the year before`, period: `Year to ${day(f.end!)}`, tone: f.change === null ? 'ask' : tone(f.change),
      trend: points.length > 3 ? { points, unit: ' million dollars', label: captioned('Total for the 12 months to each quarter', points, (v) => money(v * 1e6, 'USD')) } : null, url: contracts.url });
  }
  return out;
}

/** One or two filings say nothing about who works with whom. */
const MIN_STAFF = 5;
function suppliersOf(r: RunRecord, name: string): Brief['suppliers'] {
  const rows = r.evidence.flatMap((e) => {
    const m = e.source === 'LCA' ? /^(.*?): visa filings for (\d+) IT roles? at (.*?), (\w+ \d{4} to \w+ \d{4})/.exec(e.title) : null;
    return m && Number(m[2]) >= MIN_STAFF ? [{ isNew: /looks new here/.test(e.highlight ?? ''), vendor: m[1], count: Number(m[2]), client: m[3], span: m[4], url: e.url }] : [];
  });
  if (rows.length === 0 || (rows.length === 1 && rows[0].count < 2 * MIN_STAFF)) return null;
  const rival = r.mission.target_type === 'competitor';
  return {
    title: rival ? `Where ${name} places IT people` : 'IT firms that filed to place people here', note: `IT roles in US work visa filings, ${rows[0].span}. Filings show plans, not contracts. Fewer than ${MIN_STAFF} roles are left out.`,
    rows: rows.map((x) => ({ name: rival ? x.client : x.vendor, count: x.count, isNew: x.isNew })), url: rows[0].url,
  };
}

/** Who already works there is the best an unlisted company has to offer somebody selling the same. */
function staffingFact(r: RunRecord, name: string): Fact[] {
  const s = suppliersOf(r, name);
  if (!s || r.mission.target_type === 'competitor' || figureOf(r, 'sales') || signalOf(r, 'revenue_growth')) return [];
  const [top] = s.rows;
  return [{ id: 'staffing', kind: 'staffing', rung: 2, points: 5, tone: 'ask', title: `${s.rows.length === 1 ? 'An IT firm' : `${s.rows.length} IT firms`} filed to place people here`, detail: s.note, quote: null, soWhat: null, source: provider('LCA'), by: 'LCA', url: s.url, date: null, published: null,
    names: s.rows.map((x) => ({ name: x.name, note: `${x.count} IT roles`, url: null })), lead: `${top.name} filed to place ${top.count} IT people at ${name}`, follow: null }];
}

/** Records that are about this name, not about the economy, and had something. */
function known(r: RunRecord, id: SourceId): boolean {
  if (id === 'SECTOR') return industry(r).length > 0;
  return r.evidence.some((e) => e.source === id) || r.raw_signals.some((s) => s.source === id && s.raw_value !== 0);
}

/** The records that would know about a subject. The others only add colour. */
const TOPIC_SOURCES: SourceId[] = ['WIKIMEDIA', 'FEDREG', 'SECTOR'];
/** The company was found among those that file in the US, whatever became of its filings. */
const isRegistered = (r: RunRecord) => !!(r.entity.cik || r.entity.ticker);
const edgarStatus = (r: RunRecord) => r.sources.find((s) => s.source === 'EDGAR')?.status;

function coverageOf(r: RunRecord, topic: boolean, ok: SourceId[], failed: SourceId[]): Coverage {
  if (topic) {
    const had = ok.filter((id) => id !== 'FRED' && (id !== 'GITHUB' || ['offering', 'capability'].includes(r.mission.target_type)) && known(r, id)).length;
    return had >= 2 ? 'read' : had === 0 && failed.some((id) => TOPIC_SOURCES.includes(id)) ? 'unanswered' : 'thin';
  }
  // Not asked is not the same as nothing found.
  if (edgarStatus(r) !== 'no_data' && !ok.includes('EDGAR')) return 'unanswered';
  if (ok.includes('EDGAR')) {
    const read = r.evidence.some((e) => e.source === 'EDGAR' && (e.event || e.figure)) || r.raw_signals.some((s) => s.source === 'EDGAR');
    return read ? 'read' : 'unreadable';
  }
  if (isRegistered(r)) return 'unreadable';
  // The other records match on the words alone, and those can be anybody's.
  const exists = r.entity.wikipedia_title || (['WIKIMEDIA', 'LCA', 'USASPENDING', 'GITHUB'] as const).some((id) => known(r, id));
  // The company records said no. Asking again will not change that.
  return exists || failed.includes('WIKIMEDIA') ? 'thin' : 'not_found';
}

/** Top of the page when no single fact leads it. Says what was looked at, never more. */
/** Said by its own description: it never files as a company, so the lack of filings is no finding. */
const PUBLIC_BODY = /\b(?:department|ministry|government|municipal\w*|city|county|university|college|school district|nonprofit|non-profit|not-for-profit|charit\w+|humanitarian|(?:federal|state|public|government) agency)\b/i;
const isPublicBody = (r: RunRecord) => PUBLIC_BODY.test(/^.*?[.](?:\s|$)/.exec(r.entity.description ?? '')?.[0] ?? r.entity.description ?? '') || /^(?:city|county|state|town|department|ministry|university) of\b|\buniversity$/i.test(r.entity.name);

function openingOf(r: RunRecord, name: string, topic: boolean, coverage: Coverage, failed: SourceId[], figures: boolean, facts: Fact[]): [headline: string, summary: string] {
  const next = facts.some((f) => f.points >= MIN_ROW) ? 'What we did find is below. None of it shows money or a decision.' : 'Start with recent news, where there is any.';
  if (topic) {
    if (coverage === 'unanswered') return [`Could not check the records on ${name} this time`, 'Some of the public records we rely on did not answer. Check again in a few minutes.'];
    if (coverage === 'thin' && failed.some((id) => TOPIC_SOURCES.includes(id))) return [`${name}: little found this time`, `Some of the public records we rely on did not answer. ${next}`];
    if (coverage === 'thin') return [`${name}: little on public record`, `Few of the public records we check cover this subject. ${next}`];
    const missing = failed.some((id) => TOPIC_SOURCES.includes(id)) ? ' Some records did not answer.' : '';
    if (facts.some((f) => f.points >= MIN_ROW)) return [`${name}: no big change on record`, `What we found is below, and it is minor.${missing}`];
    return [`${name}: nothing unusual on record`, `Nothing stood out from the usual level in the records that answered.${missing} ${next}`];
  }
  switch (coverage) {
    case 'unanswered':
      if (edgarStatus(r) === 'no_data') return [`Could not check ${name} properly this time`, 'Some of the records we rely on did not answer, and we found no US company filings under this name. Check again in a few minutes.'];
      return [`Could not read company filings for ${name} this time`, notConnected(r) ? 'This copy of the site is not set up to read company filings, where most company facts come from.' : 'We got no answer from the US filings service, where most company facts come from. Check again in a few minutes.'];
    case 'not_found': return [`Nothing found on record for ${name}`, 'None of the records that answered know this name. Check the spelling, or try the full name or the ticker, like $NKE.'];
    case 'thin':
      if (isPublicBody(r)) return [`${name}: little on public record here`, `Most of what we report comes from company filings, and organizations like this do not make them. ${next}`];
      return [`No US company filings found for ${name}`, `Most of what we report comes from US stock market filings, and we found none under this name. It may be private, foreign, renamed or no longer listed. If its shares trade in the US, try the ticker, like $NKE.${failed.includes('WIKIMEDIA') ? ' Wikipedia, which would say who they are, did not answer.' : ''} ${next}`];
    case 'unreadable':
      if (edgarStatus(r) === 'no_data') return [`Could not read ${possessive(name)} US filings`, `It is registered to file in the US, but we found no report of a kind we can read. ${next}`];
      return [`Could not read the figures in ${possessive(name)} US filings`, `It files in the US, but we could not take revenue, profit or announcements from its filings. ${next}`];
    case 'read':
      // Saying that nothing stood out would be a claim about a filing we have not read.
      if (facts.some((f) => f.kind === 'unread' && !f.quote)) return [`Could not read a leadership filing from ${name}`, 'It filed something on leadership, the board or pay that we could not read. Open it under “Also on record” before you rely on this page.'];
      if (!figures) return [`No big announcement in ${possessive(name)} recent US filings`, `We could not read its revenue or profit. ${next}`];
      return [`No big change in ${possessive(name)} latest US filings`, `Nothing stood out in the figures and announcements we could read. ${next}`];
  }
}
const notConnected = (r: RunRecord) => r.sources.some((s) => s.source === 'EDGAR' && /^Not connected/.test(s.message ?? ''));

/** Facts from filings already say what a contract record would repeat, and a rule with a date says more than the same rule without. */
function withoutRepeats(facts: Fact[], extra: Fact[]): Fact[] {
  const dated = new Set(extra.filter((f) => f.due).map((f) => f.url));
  const contracts = facts.find((f) => f.id === 'contracts');
  const payers = contracts && extra.find((f) => f.kind === 'agencies');
  return [...facts.filter((f) => !dated.has(f.url)).map((f) => (f === contracts && payers ? { ...f, names: payers.names } : f)), ...extra.filter((f) => f !== payers)];
}

export function buildBrief(r: RunRecord, goal: Goal = 'general'): Brief {
  const now = Date.parse(r.created_at);
  const topic = !isCompany(r.mission.target_type);
  const name = nameOf(r);
  const person = !!r.entity.is_person;
  const facts = person ? [] : withoutRepeats(topic ? topicFacts(r, name, now) : [...salesFact(r, name, now), ...profitFact(r, name, now), ...eventFacts(r, name, now), ...leavingFact(r, name, now), ...contractFact(r, name), ...staffingFact(r, name)], recordFacts(r, name, topic, now))
    .sort((a, b) => b.points - a.points || (b.date ?? '').localeCompare(a.date ?? ''));

  const status = (list: string[]) => r.sources.filter((s) => list.includes(s.status)).map((s) => s.source);
  const failed = status(['failed', 'rate_limited']);
  const answered = status(['success', 'partial']);
  const coverage = coverageOf(r, topic, answered, failed);

  const figures = !!figureOf(r, 'sales') || !!figureOf(r, 'operating_profit') || !!figureOf(r, 'pretax_profit') || !!signalOf(r, 'revenue_growth');
  const reader = learn(r, name, facts, now);
  const point = topic ? null : pointOf(reader, facts, now);
  const subject = topic ? topicPoint(name, facts, now) : null;
  // Figures a company has filed come before anything an AI read. Everywhere else the web study knows more than a contract or a staffing count.
  const study = person ? null : readable(r.research);
  const leads = !!study && (!point || !r.entity.cik);
  const web = study ? webFacts(study, topic) : [];
  const found = !leads && point ? point : (study ? { headline: study.headline, facts: web, sure: webSure(study), signs: webSigns(study) } : subject);
  const changes = found?.facts ?? facts.filter((f) => f.points >= MIN_ROW).slice(0, MAX_ROWS);
  const more = facts.filter((f) => !changes.some((c) => c.id === f.id)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const [quietHeadline, quietSummary] = person ? [`${name} is a person`, 'We report on companies, industries and topics, not on people. Try the company they work for.'] : openingOf(r, name, topic, coverage, failed, figures, facts);
  const headline = found?.headline ?? quietHeadline;
  // A company that reports once a year, or late, can have had a different year since.
  const old = changes.find((f) => f.period && f.date && isOld(f.date, now));
  const warning = old && `${old.period === 'year' ? 'These are yearly figures.' : `These figures are from the quarter to ${day(old.date!)}, the newest we could read.`} Check recent news for what has happened since.`;
  const summary = !found ? quietSummary : leads ? study!.why : [`${found.sure.reading[0].toUpperCase()}${found.sure.reading.slice(1)}`, ...(warning ? [warning] : [])].join(' ');
  const steps = point && !leads ? stepsFor(point, reader, goal, now) : study ? webSteps(study, goal, topic) : subject?.steps ?? [];
  const results = r.evidence.find((e) => e.event === '2.02');
  const outlookLines = (results?.said ?? []).filter((x) => x.about === 'outlook').map((x) => x.text).slice(0, 3);

  const page = r.entity.wikipedia_title ?? /^Wikipedia article: (.+)$/.exec(r.evidence.find((e) => e.source === 'WIKIMEDIA')?.title ?? '')?.[1];
  const about = page ? { text: r.entity.description ?? null, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.replaceAll(' ', '_'))}` } : null;
  const line = (e: EvidenceItem): Line => ({ text: e.title, source: provider(e.source), url: e.url, date: e.published_at });
  const host = (e: EvidenceItem) => { try { return new URL(e.url).hostname.replace(/^www\./, ''); } catch { return 'News'; } };
  // Discussion titles have to pass as news like any headline. Someone showing their own project does not.
  const talk = r.evidence.filter((e) => e.source === 'HACKERNEWS' && e.published_at && !/^(?:show|ask|tell|launch) hn\b/i.test(e.title));
  const newsworthy = new Set(pickHeadlines(talk, name, !topic, { ticker: r.entity.ticker ?? undefined }).map((h) => h.url));
  const news = [...r.evidence.filter((e) => e.source === 'GDELT').map((e) => ({ ...line(e), source: host(e) })), ...talk.filter((e) => newsworthy.has(e.url)).map(line)].slice(0, 5);
  // Which industry a shared name belongs to is a guess, and a wrong one misleads.
  const around = (r.entity.is_shared || person ? [] : industry(r)).filter((c) => !facts.some((f) => f.id === c.type)).map((c) => ({ text: c.text, source: provider('SECTOR'), url: c.url, date: c.date }));
  const own = topic ? [] : tilesOf(r).map((t) => ({ ...t, tone: changes.find((f) => f.id === t.id)?.tone ?? t.tone }));
  // The number in the headline comes first among the key numbers.
  const public_ = changes[0]?.amount && !own.some((t) => t.id === changes[0].id) && !topic ? changes[0] : null;
  const tiles: Tile[] = [...(public_ ? [{ id: public_.id, label: public_.kind === 'grants' ? 'US government grants' : 'US government contracts', value: money(public_.amount!), before: public_.move == null ? null : `${signed(public_.move)} on the year before`, period: public_.date ? `Year to ${day(public_.date)}` : 'Latest year', tone: public_.tone, trend: null, url: public_.url }] : []), ...own].slice(0, 3);
  const suppliers = topic ? null : suppliersOf(r, name);

  const newest = r.evidence.filter((e) => e.source === 'EDGAR' && !e.figure).sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0];
  const noFigures = !topic && answered.includes('EDGAR') && !figures;
  const latin = /\p{Script=Latin}/u.test(name);
  const unlisted = !topic && edgarStatus(r) === 'no_data' && !isRegistered(r);
  const gap = leads ? (unlisted && r.entity.maybe ? `Did you mean ${r.entity.maybe}? Search for that name to see its filings.` : null) : noFigures ? (coverage === 'read' && !/revenue or profit/.test(summary) ? 'We could not read revenue or profit from its filings.' : null)
    : unlisted && !latin ? 'Try its name in English letters, or its ticker, like $NKE.'
      : unlisted && r.entity.maybe ? `Did you mean ${r.entity.maybe}? Search for that name to see its filings.`
        : unlisted && coverage !== 'not_found' && !about?.text && !isPublicBody(r) && !/renamed or no longer listed/.test(summary) ? 'It may be private, foreign, renamed or no longer listed. If its shares trade in the US, try the ticker, like $NKE.' : null;

  // What the page shows, not what a source sent: a figure on the whole economy is not something about this name.
  const shown = new Set<Fact['by']>([...changes, ...more.filter((f) => f.points > 0)].map((x) => x.by));
  if (around.length > 0) shown.add('SECTOR');
  if (news.some((l) => l.source === provider('HACKERNEWS'))) shown.add('HACKERNEWS');
  const uses = (id: SourceId) => id === 'EDGAR' || (id === 'WIKIMEDIA' && about !== null) || (id === 'GDELT' && news.some((l) => l.source !== provider('HACKERNEWS')))
    || (id === 'LCA' && suppliers !== null) || (id === 'USASPENDING' && tiles.some((t) => t.id === 'contracts')) || shown.has(id);
  const tooShort = r.sources.filter((s) => s.status === 'no_data' && s.message === TOO_SHORT).map((s) => s.source);
  const nothing = status(['no_data']).filter((id) => !tooShort.includes(id));
  /** The SEC knows a registered company, even when it holds nothing we can use. */
  const knownThere = (id: SourceId) => id === 'EDGAR' && isRegistered(r);
  return {
    name, typed: r.entity.typed && r.entity.typed.replace(/^\$/, '') !== r.entity.ticker ? r.entity.typed : null, ticker: r.entity.ticker ?? null, topic, coverage, about, headline, summary, changes, steps, sure: found?.sure ?? null, signs: found?.signs ?? [], study: study ? (leads ? 'leads' : 'adds') : null, web: leads ? [] : web, asked: r.mission.question && r.mission.question.toLowerCase() !== name.toLowerCase() ? r.mission.question : null, parent: r.entity.parent ?? null, outlook: outlookLines.length > 0 ? { lines: outlookLines, url: results!.url, date: results!.published_at } : null, shared: !!r.entity.is_shared, person, tiles, more, news, around, suppliers, gap,
    filing: noFigures && newest ? { ...line(newest), text: newest.title.replace(/^.*?: /, '') } : null,
    recheck: !notConnected(r) && ((coverage === 'unanswered' && !leads) || failed.some((id) => id === 'EDGAR' || (id === 'WIKIMEDIA' && !about?.text) || (id === 'USASPENDING' && !topic) || (topic && !leads && TOPIC_SOURCES.includes(id)))),
    sources: { tooShort, used: answered.filter(uses), other: [...answered.filter((id) => !uses(id)), ...nothing.filter(knownThere)], empty: nothing.filter((id) => !knownThere(id) && id !== 'SECTOR'), failed, noIndustry: nothing.includes('SECTOR') },
    newsUrl: `https://news.google.com/search?${new URLSearchParams({ q: `"${name}" when:30d` })}`,
  };
}
