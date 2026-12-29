import { isCompany, SOURCES, TOO_SHORT } from '@/lib/catalog/sources';
import { RULES } from '@/lib/catalog/rules';
import type { EvidenceItem, Figure, HistoryPoint, RunRecord, SourceId } from '@/lib/types/contracts';
import { pickHeadlines } from '@/lib/agents/headlines';
import { NO_PART } from '@/lib/agents/report-facts';
import { escaped, nameTokens } from '@/lib/agents/text';
import { beside, heldUp } from './claims';
import { readable, webFacts, webSigns, webSteps, webSure } from './web';
import { DAY, day, grew, midSentence, money, moneyPair, monthYear, pct, possessive, rise, shortDay, signed } from './words';
import { type FactKind, type Goal, SO_WHAT, type Tone } from './brief-copy';
import { even, fiscalIn, learn, likesOf, planOf, pointOf, said, type Sign, type Sure } from './point';
import { type Exhibit, exhibitOf } from './exhibit';
import { dealOf, mergerWith, partsLine, withinItself } from './explain';
import { leadershipKind, type Leadership, readLeadership, surname } from './leadership';
import { recordFacts } from './records';
import { type Step, stepsFor } from './steps';
import { topicPoint } from './topic';

export { leadershipKind };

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
  /** The title leaves out a one-time gain that the record names. */
  clean?: boolean;
  /** Growth is slowing, and from what. Decided once, here, for the whole page. */
  slowing?: { from: number; when: 'a year ago' | 'the quarter before' | 'two quarters before' };
  /** For a change at the top, from the filing's own words: made to go, gone at once, or arranged ahead. null: it does not say. */
  how?: 'forced' | 'sudden' | 'planned' | null;
  /** Who takes over, when the filing names one. `interim`: only for now. */
  successor?: { name: string; interim: boolean } | null;
  /** All that the filing proves about who comes and goes. */
  post?: Leadership;
  /** The holder goes, and no filing we read names anybody else. */
  open?: boolean;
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
export interface Tile { id: string; label: string; value: string; before: string | null; period: string; tone: Tone; url: string }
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
  /** Advice for somebody with a purpose, or a reading for somebody without. */
  stepsTitle: 'Do this' | 'Our read';
  exhibit: Exhibit | null;
  /** Collected before the page learned to read what it shows now. */
  older: boolean;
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
/** Never left out while there is room for a card. */
const IMPORTANT = 5;
/** An announcement older than this is history. */
const EVENT_DAYS = 180;

/** "-$4.8B" reads as a typing error. */
const profitText = (n: number, currency: string) => (n < 0 ? `a loss of ${money(-n, currency)}` : money(n, currency));
/** A fall of 99.5% leaves something, and so does a rise of 99.6%. */
const share = (v: number) => (Math.abs(v) >= 99.5 && Math.abs(v) < 100 ? 'more than 99%' : pct(v));
const signedShare = (v: number) => (share(v) === pct(v) ? signed(v) : `${v < 0 ? 'Down' : 'Up'} ${share(v)}`);
const climbed = (v: number) => (v < 100 ? `rose ${share(v)}` : rise(v));
/** By now another quarter has ended, and usually been reported too. */
const isOld = (date: string, now: number) => (now - Date.parse(date)) / DAY > 200;
/** "last quarter" while that is true and nothing newer has come out, otherwise the period by name. A year may end a few days into January. */
function spanOf(period: 'quarter' | 'year', end: string, now: number, replaced = false): string {
  if (period === 'quarter' && !isOld(end, now) && !replaced) return 'last quarter';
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

interface EventCopy { points: number; tone: Tone; title: string; lead: string | null; follow: string | null }
const EVENTS: Partial<Record<FactKind, (name: string) => EventCopy>> = {
  bankruptcy: (n) => ({ points: 9, tone: 'hard', title: 'Filed for bankruptcy protection or receivership', lead: `${n} is in bankruptcy or receivership`, follow: 'it is in bankruptcy or receivership' }),
  cyber: (n) => ({ points: 8, tone: 'hard', title: 'Reported a serious cybersecurity incident', lead: `${n} reported a serious cybersecurity incident`, follow: 'it reported a serious cybersecurity incident' }),
  accounts: (n) => ({ points: 8, tone: 'hard', title: 'Said past accounts can no longer be relied on', lead: `${n} says past accounts can no longer be relied on`, follow: 'it says past accounts are unreliable' }),
  control: (n) => ({ points: 8, tone: 'ask', title: 'Control of the company changed', lead: `Control of ${n} has changed`, follow: 'control has changed' }),
  restructuring: (n) => ({ points: 7, tone: 'hard', title: 'Announced a restructuring or closure', lead: `${n} plans to restructure or close part of its business`, follow: 'it plans cuts or closures' }),
  writedown: (n) => ({ points: 7, tone: 'hard', title: 'Wrote down the value of assets', lead: `${n} wrote down the value of assets`, follow: 'it wrote down the value of assets' }),
  deal: (n) => ({ points: 7, tone: 'ask', title: 'Completed a big purchase or sale', lead: `${n} completed a big purchase or sale`, follow: 'it completed a big deal' }),
  signed: (n) => ({ points: 8, tone: 'ask', title: 'Signed a merger agreement', lead: `${n} signed a merger agreement`, follow: 'it signed a merger agreement' }),
  asset_deal: (n) => ({ points: 7, tone: 'ask', title: 'Completed a big purchase or sale', lead: `${n} completed a big purchase or sale`, follow: 'it completed a big deal' }),
  ceo: (n) => ({ points: 7, tone: 'ask', title: 'Change involving the chief executive', lead: `The chief executive role is changing at ${n}`, follow: 'the chief executive role is changing' }),
  cfo: (n) => ({ points: 6, tone: 'ask', title: 'Change involving the finance chief', lead: `The finance chief role is changing at ${n}`, follow: 'the finance chief role is changing' }),
  executive: (n) => ({ points: 4, tone: 'ask', title: 'Change in senior leadership', lead: `Senior leadership is changing at ${n}`, follow: 'senior leadership is changing' }),
  late: (n) => ({ points: 7, tone: 'hard', title: 'Could not file a report on time', lead: `${n} could not file a report on time`, follow: 'it could not file a report on time' }),
  board: (n) => ({ points: 3, tone: 'ask', title: 'Change on the board', lead: `${n} is changing its board`, follow: null }),
  auditor: (n) => ({ points: 3, tone: 'ask', title: 'Changed its auditor', lead: `${n} changed its auditor`, follow: null }),
  finance_role: () => ({ points: 2, tone: 'ask', title: 'Change involving the head of accounting', lead: null, follow: null }),
  unread: () => ({ points: 1, tone: 'ask', title: 'Filing on leadership, the board or pay', lead: null, follow: null }),
  pay: () => ({ points: 1, tone: 'ask', title: 'Decision on executive pay', lead: null, follow: null }),
};
export const EVENT_KINDS: Record<string, FactKind> = { '1.03': 'bankruptcy', '1.05': 'cyber', '4.02': 'accounts', '5.01': 'control', '2.05': 'restructuring', '2.06': 'writedown', '2.01': 'deal', '1.01': 'signed', '4.01': 'auditor', NT: 'late', /** Told apart by leadershipKind. */ '5.02': 'executive' };
/** Results are read by salesFact and leavingFact. */
export const NOT_EVENTS = new Set(['2.02']);
/** After this many days these are history, unless a new filing brings them back. */
const LEADS_FOR = 60;
const FADES = new Set<FactKind>(['cyber', 'accounts']);

/** What a leadership filing says plainly about how somebody left. */
function leftCopy(name: string, { kind, how, left, conduct }: Leadership): Partial<EventCopy> {
  if (how !== 'forced' && how !== 'sudden') return {};
  const role = kind === 'ceo' ? 'chief executive' : kind === 'cfo' ? 'finance chief' : kind === 'executive' ? 'senior leader' : null;
  if (!role) return {};
  const did = left === 'has died' ? left : how === 'sudden' ? 'left at once' : left === 'was dismissed' || left === 'was removed' ? left : conduct ? 'left over questions about conduct' : 'was asked to leave';
  const at = kind === 'executive' ? `A ${role} at ${name}` : `${possessive(name)} ${role}`;
  return { points: { ceo: 8, cfo: 7 }[kind as string] ?? 6, tone: 'hard', title: `${kind === 'executive' ? 'A' : 'The'} ${role} ${did}`, lead: `${at} ${did}`, follow: `${kind === 'executive' ? 'a' : 'its'} ${role} ${did}` };
}

/** The same form covers companies and buildings. Teams are merged only after the first kind. */
const isBusiness = (quote = '') => /\b(?:Inc|Corp|LLC|Ltd|plc|N\.V|S\.A|GmbH|merger|business|subsidiary|outstanding (?:shares|equity|stock)|Parent)\b/i.test(quote)
  && !/\b(?:propert(?:y|ies)|buildings?|real estate|land|acres|square feet|portfolio of)\b/i.test(quote);

/** The size and the end of a plan, which matter more than its name. */
function planDetail(p: ReturnType<typeof planOf>, now: number): string | null {
  const end = !p.end ? null : p.over ? `It was due to be finished by ${p.end.words}.` : p.until ? `It runs to ${p.until}.` : p.end.from >= now ? `It is due to be finished by ${p.end.words}.` : `Its filing gives ${p.end.words} as the end.`;
  return [p.cost && `${p.over ? 'The company put the cost at' : 'It costs'} ${p.cost}${p.booked ? `, booked until ${p.booked}` : ''}.`, p.savings && `It expects to save ${p.savings}.`, end].filter(Boolean).join(' ') || null;
}
/** A late report is no longer missing once a report came out after the notice. */
function lateDetail(r: RunRecord, e: EvidenceItem): { filed: boolean; detail: string } {
  const report = r.evidence.filter((x) => REPORT.test(x.title) && x.published_at && x.published_at > e.published_at!).sort((a, b) => a.published_at!.localeCompare(b.published_at!))[0];
  const which = /annual/i.test(e.title) ? 'annual' : /quarterly/i.test(e.title) ? 'quarterly' : null;
  return { filed: !!report, detail: `It told the SEC that its ${which ? `${which} report` : 'report'} would be late. ${report ? `A report followed on ${day(report.published_at!)}.` : 'We found no report since.'}` };
}
/** The head of a part that the company reports by itself matters more than another vice president. */
function partLed(r: RunRecord, quote: string): string | null {
  const own = escaped(r.entity.name);
  const names = r.evidence.flatMap((e) => e.parts?.list ?? []).map((p) => p.name.replace(/ (?:Global )?(?:Division|Segment)$/, '')).filter((n) => (n.length > 2 || n === 'US') && !/^(?:Head office|Other|All other|Corporate)\b/i.test(n));
  const said = quote.replace(/’/g, "'");
  return names.find((n) => { const part = /^(?:USA?|U\.S\.|United States)$/.test(n) ? '(?:USA?|U\\.S\\.|United States)(?! \\p{Lu})' : escaped(n); return new RegExp(`(?:Chief Executive(?: Officer)?|CEO|President|Chair\\w*|[Hh]ead)(?:[\\s,—–-]|\\bof\\b|\\bthe\\b|${own})+${part}(?![\\p{L}\\d])|(?<![\\p{L}\\d])${part} (?:Chief Executive|CEO|President)`, 'u').test(said); }) ?? null;
}
function eventFacts(r: RunRecord, name: string, now: number): Fact[] {
  const facts = r.evidence.flatMap((e): Fact[] => {
    if (!e.event || NOT_EVENTS.has(e.event) || !e.published_at) return [];
    const since = (ms: number) => (now - ms) / DAY;
    const age = since(Date.parse(e.published_at));
    const who = e.event === '5.02' && e.quote ? readLeadership(e.quote, { name, legalName: r.entity.legal_name ?? '', published: e.published_at }) : null;
    const known = e.event === '5.02' ? who?.kind ?? 'unread' : EVENT_KINDS[e.event];
    const kind = known === 'deal' && !isBusiness(e.quote) ? 'asset_deal' : known;
    const base = kind && EVENTS[kind]?.(name);
    if (!base) return [];
    if (known === 'deal' && withinItself(e.quote ?? '', name)) return [];
    const which = known === 'deal' && e.quote ? dealOf(e.quote, e.published_at, e.url)?.what : undefined;
    const did = which && (which === 'left' ? 'completed a sale or split-off' : 'completed an acquisition');
    const plan = kind === 'restructuring' ? planOf(e, now, fiscalIn(r)) : null;
    const other = kind === 'signed' ? mergerWith(e.quote ?? '', [name, r.entity.legal_name ?? '']) : null;
    const told = did ? { title: `C${did.slice(1)}`, lead: `${name} ${did}`, follow: `it ${did}` } : other ? { title: `Signed a merger agreement with ${other}`, lead: `${name} signed a merger agreement with ${other}`, follow: `it signed a merger agreement with ${other}` }
      : plan?.joins ? { title: `Announced a plan for combining with ${plan.joins.name ?? 'another company'}`, lead: `${name} has a plan for combining with ${plan.joins.name ?? 'another company'}`, follow: `it has a plan for combining with ${plan.joins.name ?? 'another company'}` } : plan?.over ? { title: `Announced a restructuring or closure in ${monthYear(e.published_at)}`, lead: null, follow: null } : null;
    // What came or left within a year still explains the figures, read or not. A change at the top is news until it has taken effect.
    const gone = known === 'deal' || kind === 'signed';
    const ahead = !!who && ((who.effect !== null && who.effect > now) || (who.pending && !r.evidence.some((x) => x.event === '5.02' && x.quote && x.published_at! > e.published_at! && leadershipKind(x.quote, name, r.entity.legal_name ?? '') === kind)));
    if (age > (gone || ahead ? 365 : EVENT_DAYS)) return [];
    const counted = ahead ? 0 : who?.effect ? Math.min(age, since(who.effect)) : age;
    const late = kind === 'late' ? lateDetail(r, e) : null;
    const faded = FADES.has(kind) && age > LEADS_FOR;
    const month = ` in ${monthYear(e.published_at)}`;
    const away = who?.away ? { title: `The ${kind === 'ceo' ? 'chief executive' : 'finance chief'} went on leave`, lead: `${possessive(name)} ${kind === 'ceo' ? 'chief executive' : 'finance chief'} went on leave`, follow: null } : null;
    const part = kind === 'executive' && e.quote ? partLed(r, e.quote) : null;
    const copy: EventCopy = { ...base, ...told, ...(part && { points: 5, title: `Change at the top of ${part}`, lead: `The top of ${part} is changing at ${name}` }), ...(who && leftCopy(name, who)), ...away, ...(faded && { title: `${base.title}${month}`, lead: `${base.lead}${month}`, follow: `${base.follow}${month}` }) };
    if (part && who?.how === 'forced') copy.title = `The head of ${part} was made to leave`;
    const closing = who?.left ? /\bin connection with the (?:closing|completion) of the ([A-Z][\w&’'-]*(?: [A-Z][\w&’'-]*){0,4} (?:Transaction|Sale|Separation))\b/.exec(e.quote!)?.[1] : null;
    const points = kind === 'pay' || kind === 'unread' ? 1 : late?.filed ? 3 : plan?.over ? 4 : faded ? (kind === 'cyber' ? 6 : 4) : copy.points + (age <= 30 ? 1 : late ? 0 : counted > 90 ? (age > EVENT_DAYS ? -3 : -2) : 0);
    return [{ id: e.id, kind, ...copy, points, detail: late ? late.detail : who?.away ? stillAway(r, e) : plan ? planDetail(plan, now) : kind === 'unread' && !e.quote ? 'We could not read what changed. Open the filing before you mention it.' : closing ? `The filing ties this to the closing of the “${closing}”. We have not read what that covers.` : null, quote: e.said?.find((x) => x.about === 'plan_what')?.text ?? e.quote ?? null, soWhat: SO_WHAT[kind] ?? null, source: provider(e.source), by: e.source, url: e.url, date: e.published_at, published: e.published_at,
      ...(who && { how: who.how, successor: who.successor, post: who }) }];
  });
  return withPeople(facts, now);
}
/** Someone on leave has the job until a filing says otherwise, and one we could not read may be that filing. */
function stillAway(r: RunRecord, e: EvidenceItem): string {
  const later = r.evidence.filter((x) => x.event === '5.02' && x.published_at && x.published_at > e.published_at!);
  const closed = later.find((x) => !x.quote);
  return later.some((x) => /\breturn(?:s|ed|ing)? (?:to|from|as)\b/i.test(x.quote ?? '')) ? 'A later filing speaks of a return.' : closed ? `We found no filing that reports a return. We could not read the one from ${day(closed.published_at!)}.` : 'We found no filing that reports a return.';
}
/** Two filings on the same job: one says how the old chief left, the other who comes. */
function withPeople(facts: Fact[], now: number): Fact[] {
  /** Nobody but the one who goes is named, in that filing or in any later one, and we could read them all. */
  const open = (f: Fact) => !!f.post && facts.every((x) => x.date! < f.date! || (x.post ? x.post.people.every((p) => f.post!.holder && surname(p) === surname(f.post!.holder)) : x.kind !== 'unread'));
  const newest = (a: Fact, b: Fact) => b.date!.localeCompare(a.date!);
  /** Another senior person who goes, by any filing of the past six months: then the change is bigger than one job. */
  const too = (f: Fact) => {
    const x = facts.filter((x) => x !== f && ['ceo', 'cfo', 'executive'].includes(x.kind) && (x.kind !== f.kind || f.kind === 'executive') && x.post?.left && x.post.holder && !f.quote?.includes(surname(x.post.holder))).sort(newest)[0];
    const gone = !!x && (x.post!.effect !== null ? x.post!.effect <= now : x.post!.done);
    return x && `Another change: ${x.post!.holder} ${gone ? 'left' : 'is leaving'}${x.post!.office ? ` as ${x.post!.office}` : ''}, by a filing of ${day(x.date!)}.`;
  };
  return facts.map((f) => {
    if (f.kind === 'executive') return { ...f, detail: [f.detail, too(f)].filter(Boolean).join(' ') || null };
    if ((f.kind !== 'ceo' && f.kind !== 'cfo') || !f.post || f.post.away) return f;
    const others = facts.filter((x) => x !== f && x.kind === f.kind && x.post && !x.post.away && Math.abs(Date.parse(x.date!) - Date.parse(f.date!)) / DAY <= 120).sort(newest);
    const from = f.successor ? f : others.find((x) => x.successor && !f.quote?.includes(surname(x.successor.name)));
    const next = from?.successor ?? null;
    const post = from && from !== f ? { ...f.post, arrives: true, successor: next, when: from.post!.when, effect: from.post!.effect, starts: from.post!.starts, pending: from.post!.pending } : f.post;
    const starts = post.starts;
    const on = starts?.day ? ` on ${shortDay(starts.first)}` : /^[A-Z]\w+ 20\d\d$/.test(starts?.text ?? '') ? ` in ${starts!.text}` : '';
    const detail = [next ? `${next.name} ${starts && starts.last <= now ? 'took' : !on && (post.pending || ((starts ?? post.when)?.last ?? 0) > now) ? 'is to take' : 'takes'} over${next.interim ? ' for now' : ''}${on}.` : (f.how === 'forced' || f.how === 'sudden') && open(f) ? 'What we read names no successor.' : f.detail, too(f)].filter(Boolean).join(' ') || null;
    return { ...f, post, how: f.how ?? others.find((x) => x.how && x.date! < f.date!)?.how ?? null, successor: next, detail, open: !next && !post.arrives && open(f) };
  });
}

/** Some closures are announced with the results and never get a filing of their own. */
function leavingFact(r: RunRecord, name: string, now: number): Fact[] {
  const e = r.evidence.filter((x) => x.event === '2.02').sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0];
  const text = e?.said?.find((x) => x.about === 'leaving')?.text;
  // What a release says about its own arithmetic announces nothing.
  if (!text || /non-GAAP|\bsuch as\b|\btypically\b|\bmay\b|adjustments/i.test(text) || !e?.published_at || (now - Date.parse(e.published_at)) / DAY > EVENT_DAYS || r.evidence.some((x) => x.event === '2.05' && x.published_at && (now - Date.parse(x.published_at)) / DAY <= EVENT_DAYS)) return [];
  return [{ id: `${e.id}:leaving`, kind: 'restructuring', points: 6, tone: 'hard', title: 'Announced that it is giving something up', detail: null, quote: text, soWhat: null, source: 'Results release', by: 'EDGAR', url: e.url, date: e.published_at, published: e.published_at,
    lead: `${name} plans to close or leave part of its business`, follow: null }];
}

const signalOf = (r: RunRecord, type: string) => r.raw_signals.find((s) => s.signal_type === type);
const historyOf = (r: RunRecord, type: string) => r.series.find((s) => s.signal_type === type)?.points ?? [];
/** The filed figure for the latest period. What a release says about itself is read by freshResults. */
const figureOf = (r: RunRecord, kind: string) => r.evidence.filter((e) => e.figure?.kind === kind && e.figure.end !== null && e.event !== '2.02').sort((a, b) => b.figure!.end!.localeCompare(a.figure!.end!))[0] as EvidenceItem | undefined;
const REPORT = /\((?:10-Q|10-K|20-F)\)$/;
const newestResults = (r: RunRecord) => r.evidence.filter((e) => e.event === '2.02').sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0] as EvidenceItem | undefined;

/** Results or a quarterly report that come out this long after a period ended are about a later one. A yearly report takes longer. */
const isLater = (e: EvidenceItem, end: string, period: 'quarter' | 'year') => !!e.published_at && (Date.parse(e.published_at) - Date.parse(end)) / DAY > (period === 'year' && /\((?:10-K|20-F)\)$/.test(e.title) ? 400 : 95);
/** The company has reported on a later period than this one. */
const replaced = (r: RunRecord, end: string, period: 'quarter' | 'year') => r.evidence.some((e) => (REPORT.test(e.title) || e.event === '2.02') && !e.figure?.end && isLater(e, end, period));
/** When a release does not say which day its quarter ended, it was about 40 days before. */
const endOf = (e: EvidenceItem) => (e.figure?.end ? Date.parse(e.figure.end) : Date.parse(e.published_at!) - 40 * DAY);
/** The last full report is about the quarter right before the newest results. */
const justBefore = (r: RunRecord, end: string | null) => { const e = freshResults(r); return !!e?.figure && !!end && endOf(e) - Date.parse(end) <= 130 * DAY; };
/** The reading this many quarters before a day. */
const quarterBack = (points: HistoryPoint[], end: number, back: number): HistoryPoint | null => {
  const off = (p: HistoryPoint) => Math.abs((end - Date.parse(p.ts)) / DAY - back * 91.25);
  return points.reduce<HistoryPoint | null>((a, p) => (off(p) <= 45 && (!a || off(p) < off(a)) ? p : a), null);
};

/** The newest results, when they cover a later quarter than any figure we hold. The day of filing decides nothing. */
function freshResults(r: RunRecord): EvidenceItem | null {
  const results = newestResults(r);
  if (!results?.published_at) return null;
  const filed = figureOf(r, 'sales')?.figure;
  const old = signalOf(r, 'revenue_growth');
  const [end, period] = filed ? [filed.end!, filed.period] : [old?.timestamp ?? null, 'quarter' as const];
  if (end === null) return results.figure ? results : null;
  // A quarter without a figure takes nothing away from a whole year.
  if (period === 'year' && !results.figure) return null;
  return (results.figure?.end ? Date.parse(results.figure.end) - Date.parse(end) > 45 * DAY : isLater(results, end, period)) ? results : null;
}

/** When the report at this address came out, if it is about the period that ended on this day. */
const publishedOn = (r: RunRecord, url: string, end: string | null, period: 'quarter' | 'year') => {
  const report = r.evidence.find((e) => e.url === url && !e.figure?.end && e.published_at);
  return !report || (end && isLater(report, end, period)) ? null : report.published_at;
};

/** A quarter of 14 weeks sells more than one of 13. */
function daysNote(f: Figure, noun: string): string | null {
  if (!f.days || f.days[0] === f.days[1]) return null;
  const both = `This ${f.period} had ${f.days[0]} days, against ${f.days[1]} a year earlier.`;
  if (f.value === null || f.prior === null || f.value <= 0 || f.prior <= 0) return both;
  const perDay = (f.value / f.days[0] / (f.prior / f.days[1]) - 1) * 100;
  return `${both} Per day, ${noun} ${Math.abs(perDay) < 0.5 ? 'was flat' : `${perDay < 0 ? 'fell' : 'rose'} ${share(perDay)}`}.`;
}

/**
 * Growth is called slowing when it is below a year ago, below the quarter before and below the average between, or when it
 * lost more than a third in one quarter, or half in two. Growth that a purchase added for a year and that now ends is no slowdown.
 */
function slowdown(all: HistoryPoint[], end: number, change: number): NonNullable<Fact['slowing']> | null {
  const points = even(all);
  const [before, yearAgo] = [quarterBack(points, end, 1), quarterBack(points, end, 4)];
  if (change < 0 || !before) return null;
  const step = [5, 6, 7].some((n) => { const base = quarterBack(all, end, n); return base && change >= base.value - 5 && [1, 2, 3, 4, 5].filter((k) => k < n && (quarterBack(all, end, k)?.value ?? -Infinity) >= base.value + 20).length >= 3; });
  if (step) return null;
  // One strong quarter is no pace that was lost.
  const two = quarterBack(points, end, 2);
  if (before.value - change >= 5 && change < before.value * (2 / 3) && (!two || (two.value - change > 4.5 && change <= two.value * 0.8))) return { from: before.value, when: 'the quarter before' };
  const between = [1, 2, 3].flatMap((n) => quarterBack(points, end, n)?.value ?? []);
  const slower = yearAgo && yearAgo.value - change >= 5 && change < yearAgo.value * 0.8 && change < before.value && change < between.reduce((a, b) => a + b, 0) / between.length;
  if (slower) return { from: yearAgo.value, when: 'a year ago' };
  // The pace two quarters ago was one it had held, and it has lost more each time since.
  const three = quarterBack(points, end, 3);
  if (two && three && two.value - change >= 5 && three.value - change >= 5 && change < before.value && before.value < two.value && change < two.value / 2) return { from: two.value, when: 'two quarters before' };
  return null;
}
/** A year ago one bad quarter stood out from those around it, so growth on it says little. */
function oddYearAgo(r: RunRecord, end: string | null): boolean {
  if (!end) return false;
  const gross = figureOf(r, 'gross_profit')?.figure;
  if (gross?.end === end && gross.prior !== null && gross.prior < 0) return true;
  const margins = historyOf(r, 'operating_margin');
  const [then, ...around] = [4, 3, 5].map((n) => quarterBack(margins, Date.parse(end), n)?.value);
  return then !== undefined && then < 0 && around.every((v) => v !== undefined && v >= then + 10);
}

function salesFact(r: RunRecord, name: string, now: number): Fact[] {
  const fresh = freshResults(r);
  const reported = figureOf(r, 'sales');
  const history = historyOf(r, 'revenue_growth');
  const old = signalOf(r, 'revenue_growth');
  const amounts = (f: Figure) => (f.value !== null && f.prior !== null && f.end ? `${money(f.value, f.currency)} in the ${f.period} to ${day(f.end)}, against ${money(f.prior, f.currency)} a year earlier.` : null);
  let change: number | null;
  let at: { url: string; date: string | null; detail: string | null; quote: string | null; published: string | null };
  let points = history;
  let end: number;
  let span = 'last quarter';
  let period: Fact['period'];
  let stale = false;
  const figure = fresh ? fresh.figure : reported?.figure;
  if (fresh) {
    end = endOf(fresh);
    const recent = (now - Date.parse(fresh.published_at!)) / DAY <= 30;
    if (!fresh.figure) {
      const before = reported?.figure && (end - Date.parse(reported.figure.end!)) / DAY > 140 ? `quarter to ${day(reported.figure.end!)}` : 'report before';
      return [{ id: fresh.id, kind: 'results', points: 4, tone: 'ask', title: `Published new results on ${day(fresh.published_at!)}`, detail: [fresh.opened === false && 'We could not open them.', reported && `The figures further down are from the ${before}.`].filter(Boolean).join(' ') || null, quote: fresh.quote ?? null,
        soWhat: null, source: 'Results release', by: 'EDGAR', url: fresh.url, date: fresh.published_at, published: fresh.published_at, lead: recent ? `${name} has just published new results` : `${name} published new results on ${day(fresh.published_at!)}`, follow: null }];
    }
    change = fresh.figure.change;
    if (old) points = [...history, { ts: old.timestamp, value: old.raw_value }];
    stale = isOld(new Date(end).toISOString(), now);
    span = fresh.figure.end ? spanOf('quarter', fresh.figure.end, now) : stale ? `in the quarter reported in ${monthYear(fresh.published_at!)}` : span;
    at = { url: fresh.url, date: fresh.published_at, published: fresh.published_at, detail: amounts(fresh.figure), quote: said(r, 'sales_reason') ?? said(r, 'regions') ?? fresh.quote ?? null };
  } else if (reported?.figure) {
    const f = reported.figure;
    [change, period, end] = [f.change, f.period, Date.parse(f.end!)];
    stale = replaced(r, f.end!, f.period) || (period === 'year' ? (now - end) / DAY > 400 : isOld(f.end!, now));
    span = spanOf(period, f.end!, now, stale);
    at = { url: reported.url, date: f.end, published: publishedOn(r, reported.url, f.end, f.period), quote: null, detail: amounts(f) };
  } else if (old) {
    [change, period, end] = [old.raw_value, 'quarter', Date.parse(old.timestamp)];
    stale = replaced(r, old.timestamp, period) || isOld(old.timestamp, now);
    span = spanOf(period, old.timestamp, now, stale);
    at = { url: old.source_url ?? '', date: old.timestamp, published: publishedOn(r, old.source_url ?? '', old.timestamp, period), quote: null, detail: `In the quarter to ${day(old.timestamp)}, against the same quarter a year earlier.` };
  } else return [];
  if (change === null) return [];
  const flat = Math.abs(change) < 1;
  const kind: FactKind = flat || (change > 0 && change < 5) ? 'sales_flat' : change < 0 ? 'sales_down' : 'sales_up';
  const before = period === 'year' ? null : quarterBack(points, end, 1)?.value ?? null;
  const turned = kind === 'sales_down' && before !== null && before > 1;
  const weight = flat ? 4 : turned ? 8 : change <= -3 || change >= 10 ? 7 : 5;
  const days = figure ? daysNote(figure, 'revenue') : null;
  // Growth rates of a company put together differently, of a longer quarter or of an old one say nothing about its pace.
  const slowing = turned || stale || days || period === 'year' || reported?.figure?.restated || heldUp(likesOf(r)) ? null : slowdown(points, end, change);
  const pace = fresh && change <= -1 && before !== null && before <= -1 ? `The quarter before, it fell ${share(before)}.` : turned ? `The quarter before, it grew ${share(before!)}.` : slowing && (slowing.when === 'a year ago' ? `A year ago it was growing ${share(slowing.from)}, so growth is slowing.` : slowing.when === 'two quarters before' ? `Two quarters before, it grew ${share(slowing.from)}, so growth is slowing.` : `The quarter before, it grew ${share(slowing.from)}, so growth slowed sharply.`);
  const odd = !fresh && period === 'quarter' && oddYearAgo(r, at.date);
  const words = flat ? 'revenue was flat' : `revenue ${change < 0 ? 'fell' : 'grew'} ${share(change)}`;
  return [{ id: 'sales', kind, points: stale ? weight - 2 : weight, tone: change < 0 && !flat ? 'hard' : kind === 'sales_flat' ? 'ask' : 'good', title: `${words[0].toUpperCase()}${words.slice(1)} ${span}`, ...at, detail: [at.detail, days, pace].filter(Boolean).join(' ') || null,
    soWhat: odd ? 'A year ago it made an unusual loss, so take this comparison with care.' : SO_WHAT[kind] ?? null, ...(odd && { unusual: true }), ...(slowing && { slowing }), change, when: span, source: fresh ? 'Results release' : provider('EDGAR'), by: 'EDGAR', period, lead: `${possessive(name)} ${words} ${span}`, follow: `its ${words}` }];
}

/** The newest results give a total only. Where sales moved in the quarter before is still the best answer to where, with its date. */
function partsBefore(r: RunRecord): Fact[] {
  const item = figureOf(r, 'sales');
  const f = item?.figure;
  const p = item?.parts;
  if (!item || !justBefore(r, f?.end ?? null) || !f?.value || !p || p.own || p.list.some((x) => NO_PART.test(x.name)) || Math.abs(p.total / f.value - 1) > 0.01) return [];
  const line = partsLine(p);
  return !line ? [] : [{ id: 'before', kind: 'results', points: 3, tone: 'ask', title: `Where sales moved in the ${f.period} to ${monthYear(f.end!)}`, detail: `${line}.`, quote: null, soWhat: 'This is from before the newest results.', source: provider('EDGAR'), by: 'EDGAR', url: item.url, date: f.end, period: f.period, published: publishedOn(r, item.url, f.end, f.period), lead: null, follow: null }];
}

/** Only operating profit is what is left of each dollar sold. The other two include investments, interest or tax, so they get no share of sales. */
const PROFIT: Partial<Record<Figure['kind'], { name: string; loss: string; a: string }>> = {
  operating_profit: { name: 'Operating profit', loss: 'Operating loss', a: 'an operating profit' },
  pretax_profit: { name: 'Profit before tax', loss: 'Loss before tax', a: 'a profit before tax' },
  net_result: { name: 'Net profit', loss: 'Net loss', a: 'a net profit' },
};
const usable = (e: EvidenceItem | undefined) => (e?.figure && e.figure.value !== null && e.figure.prior !== null ? e : undefined);
const aboveNet = (r: RunRecord) => usable(figureOf(r, 'operating_profit')) ?? usable(figureOf(r, 'pretax_profit'));
const profitOf = (r: RunRecord) => aboveNet(r) ?? usable(figureOf(r, 'net_result'));
const samePeriod = (a: Figure | undefined, b: Figure) => !!a?.end && a.period === b.period && Math.abs(Date.parse(a.end) - Date.parse(b.end!)) <= 5 * DAY;

/** What changed in a profit, in words, whichever profit it is. */
function profitWords(f: Figure, value: number, prior: number, name: string, span: string, justCrossed: boolean) {
  const label = PROFIT[f.kind]!;
  const [loss, wasLoss, down] = [value < 0, prior < 0, value < prior];
  const moved = prior === 0 ? 100 : (Math.abs(value - prior) / Math.abs(prior)) * 100;
  const noun = loss && wasLoss ? label.loss : label.name;
  const verb = loss && wasLoss ? (down ? 'widened' : 'narrowed') : loss ? 'turned into a loss' : wasLoss ? 'returned after a loss' : value === prior ? 'was flat' : down ? `fell ${share(moved)}` : climbed(moved);
  // "Operating profit returned after a loss last quarter" would say the loss was last quarter.
  const when = span !== 'last quarter' || !wasLoss ? ` ${span}` : '';
  const made = `made ${loss ? `a${/^O/.test(label.loss) ? 'n' : ''} ${midSentence(label.loss)}` : label.a}`;
  const against = `against a ${loss ? 'profit' : 'loss'} a year earlier`;
  return { loss, wasLoss, down, moved, words: loss !== wasLoss && !justCrossed
    ? { title: `M${made.slice(1)}, ${against}`, lead: `${name} ${made} ${span}, ${against}`, follow: `it ${made}, ${against}` }
    : { title: `${noun} ${verb}${span !== 'last quarter' ? when : ''}`, lead: `${possessive(name)} ${midSentence(noun)} ${verb}${when}`, follow: `${midSentence(noun)} ${verb}` } };
}
function profitAmounts(f: Figure): string {
  const [now, then] = moneyPair(Math.abs(f.value!), Math.abs(f.prior!), f.currency);
  return `${f.value! < 0 ? 'A loss of ' : ''}${now} in the ${f.period} to ${day(f.end!)}, against ${f.prior! < 0 ? 'a loss of ' : f.value! < 0 ? 'a profit of ' : ''}${then} a year earlier.`;
}
/** More than half of it is gone although sales held, whatever the quarters before looked like. */
const collapsed = (value: number, prior: number, sales: Figure | undefined) => prior > 0 && value < prior / 2 && sales?.change != null && sales.change > -5;

function profitFact(r: RunRecord, name: string, now: number): Fact[] {
  const item = profitOf(r);
  const f = item?.figure;
  if (!item || !f || f.value === null || f.prior === null) return [];
  const { value: raw, prior } = f;
  const net = f.kind === 'net_result';
  const own = figureOf(r, 'sales')?.figure;
  const s = samePeriod(own, f) ? own : undefined;
  // Money that came once says nothing about how well it sells, so the card is about the rest.
  const gain = f.gain && raw > f.gain.value ? f.gain : null;
  const value = gain ? raw - gain.value : raw;
  const margins = f.kind === 'operating_profit' && s?.value && s.prior ? [(value / s.value) * 100, (prior / s.prior) * 100] as [number, number] : null;
  const history = historyOf(r, 'operating_margin');
  // The comparison is with a year ago. Only the quarter in between says whether the company has just crossed zero or did so long since.
  const previous = f.period === 'year' ? prior : f.kind === 'operating_profit' ? quarterBack(history, Date.parse(f.end!), 1)?.value ?? null : null;
  const justCrossed = value < 0 !== prior < 0 && previous !== null && previous < 0 !== value < 0;
  const fresh = !!freshResults(r);
  const old = fresh || replaced(r, f.end!, f.period);
  const span = spanOf(f.period, f.end!, now, old);
  const { loss, wasLoss, down, moved, words } = profitWords(f, value, prior, name, span, justCrossed);
  const crossed = loss !== wasLoss;
  const big = margins ? Math.abs(margins[0] - margins[1]) : 0;
  const plain = !loss && !wasLoss;
  // Sales up and profit down, or the other way round, is worth a line even when both are small.
  const opposite = s?.change != null && Math.abs(s.change) >= 1 && moved >= 3 && (s.change > 0) === down;
  // Sales grew and profit hardly did.
  const lags = plain && s?.change != null && s.change >= 3 && (down ? -moved : moved) < s.change / 2;
  const gone = collapsed(value, prior, s);
  const weight = gone && (!margins || margins[1] >= 2) ? 7 : justCrossed ? 7 : crossed ? (loss ? 6 : 5) : !margins && moved >= 10 ? (moved >= 20 ? 6 : 5) : opposite && big < 1 ? 4 : big >= 1 && moved >= 3 ? 6 : big >= 1 || moved >= 10 || lags ? 4 : moved >= 3 ? 2 : 0;
  // After newer results it is the last we know of its profit: a dated card, and never the point of the page.
  const points = !fresh ? weight : justBefore(r, f.end) ? Math.min(weight, 3) : 0;
  // A smaller loss, a first profit after one and a profit that grew less than revenue are not money to spend.
  const thinner = margins ? Number(margins[0].toFixed(1)) < Number(margins[1].toFixed(1)) : lags;
  // A year ago was a low point, so "up 52%" describes the hole and not the climb.
  const usual = s?.restated ? [] : history.map((p) => p.value).slice(-8).sort((a, b) => a - b);
  const middle = usual[Math.floor(usual.length / 2)] ?? 0;
  const calm = s?.change == null || Math.abs(s.change) < 10;
  const strange = !gain && f.period === 'quarter' && margins !== null && usual.length >= 6 && calm && middle > 0
    && (down ? margins[0] < usual[0] - 5 : margins[0] > usual.at(-1)! + 5 || (margins[0] > 1.4 * middle && margins[0] > usual.at(-1)!));
  const yearBeforeThat = history.find((p) => { const gap = (Date.parse(f.end!) - Date.parse(p.ts)) / DAY; return gap >= 700 && gap <= 760; });
  const lowBase = !down && plain && moved >= 25 && f.period === 'quarter' && margins !== null && usual.length >= 6 && margins[1] < 0.6 * middle
    // Some quarters are low every year.
    && yearBeforeThat !== undefined && margins[1] < 0.6 * yearBeforeThat.value;
  // More than doubled, with no history to say which of the two quarters is the odd one.
  const leap = !margins && plain && !down && moved >= 100;
  const kind: FactKind = net ? 'net_result' : loss ? 'loss' : down ? 'profit_down' : justCrossed ? 'profit_back' : wasLoss ? 'profit_swing' : thinner ? 'profit_thin' : 'profit_up';
  // Costs alone cannot leave more than what came in.
  const over = !gain && !!s?.value && s.currency === f.currency && raw > s.value;
  const unusual = strange || lowBase || gone || leap || over || kind === 'profit_swing';
  const soWhat = gain && margins ? `Without that gain it keeps ${margins[0].toFixed(1)}% of revenue, against ${margins[1].toFixed(1)}% a year earlier.`
    : over ? 'It is more than sales, so something other than sales is in it.' : gone ? 'Sales held up, so the fall is not a matter of selling less.'
      : strange ? 'This is far from its usual level. Find out why before you quote it.' : leap ? `A rise this large can come from a weak ${f.period} a year ago.` : lowBase ? 'The quarter a year ago was unusually weak, so the rise looks stronger than it is.'
        : kind === 'profit_swing' && usual.length < 4 ? 'A loss a year ago makes this comparison look strong.' : lags && !down ? `Sales grew ${share(s!.change!)}, so profit did not keep up.` : f.kind === 'pretax_profit' && moved >= 10 ? 'Profit before tax can include gains and losses on investments.' : SO_WHAT[kind] ?? null;
  const once = gain ? { title: `Without a one-time gain, ${words.follow}`, lead: `Without a one-time gain, ${words.lead}`, follow: `without a one-time gain, ${words.follow}` } : null;
  const shares = margins && raw >= 0 && s?.value ? ` That is ${((raw / s.value) * 100).toFixed(1)}% of revenue${wasLoss ? '' : ((raw / s.value) * 100).toFixed(1) === margins[1].toFixed(1) ? ', the same as a year earlier' : `, against ${margins[1].toFixed(1)}%`}.` : '';
  return [{ id: net ? 'net' : 'profit', kind, points, tone: down ? 'hard' : loss || unusual || thinner ? 'ask' : 'good', ...(once ?? words), period: f.period,
    detail: [`${profitAmounts(f)}${shares}`, gain && `It includes a gain of ${money(gain.value, f.currency)}, listed as “${gain.label}”.`, daysNote(f, midSentence(PROFIT[f.kind]!.name))].filter(Boolean).join(' '),
    quote: null, soWhat, ...(margins && { margins }), ...(gain && { clean: true }), ...(unusual && { unusual: true }), source: provider('EDGAR'), by: 'EDGAR', url: item.url, date: f.end, published: publishedOn(r, item.url, f.end, f.period) }];
}

/** The bottom line, when it tells another story than the profit above it. */
function netFact(r: RunRecord, name: string, now: number): Fact[] {
  const [above, item] = [aboveNet(r)?.figure, usable(figureOf(r, 'net_result'))];
  const f = item?.figure;
  if (!item || !f || !above || !samePeriod(above, f)) return [];
  const { loss, wasLoss, down, moved, words } = profitWords(f, f.value!, f.prior!, name, spanOf(f.period, f.end!, now, replaced(r, f.end!, f.period)), false);
  const other = PROFIT[above.kind]!;
  const how = beside({ value: above.value!, prior: above.prior! }, { value: f.value!, prior: f.prior! });
  if (!how || (how === 'against' && moved < 10)) return [];
  const [label, items] = [midSentence(other.name), above.kind === 'operating_profit' ? 'interest, tax' : 'tax'];
  const helped = above.gain && !(above.value! < 0) && down ? ' with a one-time gain' : '';
  const tail = how === 'loss' ? `although it made ${other.a}` : how === 'against' ? `while ${above.value! >= 0 ? `${label} ${down ? 'rose' : 'fell'}${helped}` : above.prior! < 0 ? `the ${midSentence(other.loss)} ${down ? 'narrowed' : 'widened'}` : `${label} turned into a loss`}` : loss === wasLoss ? `far more than ${label}` : null;
  const with_ = (t: string) => [t, tail].filter(Boolean).join(', ');
  const said_ = how === 'loss' ? { title: 'Made a net loss', lead: `${name} made a net loss`, follow: 'it made a net loss' } : words;
  return [{ id: 'net', kind: 'net_result', points: freshResults(r) ? 0 : (loss && !wasLoss) || (down && moved > 50) ? 6 : 5, tone: down ? 'hard' : 'ask', title: with_(said_.title), lead: with_(said_.lead), follow: with_(said_.follow), period: f.period,
    detail: profitAmounts(f), quote: null, soWhat: how === 'loss' ? `${items[0].toUpperCase()}${items.slice(1)} and other items took more than the ${label}.`
      : down && f.prior! > above.prior! && f.prior! - above.prior! > f.value! - above.value! ? `A year ago it was more than ${label}, so something else was in it then.`
        : above.kind === 'operating_profit' && above.value! > 0 && f.value! > above.value! ? 'It is more than operating profit, so something outside operations is in it.' : above.kind === 'operating_profit' ? 'Something below operating profit moved it: interest, tax, investments or a business it left.' : 'Something below profit before tax moved it: tax, or a business it left.',
    source: provider('EDGAR'), by: 'EDGAR', url: item.url, date: f.end, published: publishedOn(r, item.url, f.end, f.period) }];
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
  const words = cancelled ? 'No new US government contract money on balance' : `US government contracts ${up ? climbed(f.change) : `fell ${share(f.change)}`}`;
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
  const fresh = freshResults(r);
  const growth = signalOf(r, 'revenue_growth');
  const past = [...historyOf(r, 'revenue_growth'), ...(growth ? [{ ts: growth.timestamp, value: growth.raw_value }] : [])];
  const sales = figureOf(r, 'sales');
  const tone = (v: number): Tone => (Math.abs(v) < 1 ? 'ask' : v > 0 ? 'good' : 'hard');
  if (fresh?.figure?.change != null) {
    const v = fresh.figure.change;
    const previous = quarterBack(past, endOf(fresh), 1);
    out.push({ id: 'sales', label: 'Revenue on a year earlier', value: signed(v), before: previous ? `${signed(previous.value)} the quarter before` : null, period: `Latest quarter, announced ${day(fresh.published_at!)}`, tone: tone(v),
      url: fresh.url });
  } else if (sales?.figure && sales.figure.value !== null) {
    const f = sales.figure;
    out.push({ id: 'sales', label: `Revenue in the ${f.period}`, value: money(f.value!, f.currency), before: f.change === null ? null : `${signed(f.change)} on a year earlier`, period: `To ${day(f.end!)}`, tone: tone(f.change ?? 0),
      url: sales.url });
  } else if (growth) {
    out.push({ id: 'sales', label: 'Revenue on a year earlier', value: signed(growth.raw_value), before: past.length > 1 ? `${signed(past.at(-2)!.value)} the quarter before` : null, period: `Quarter to ${day(growth.timestamp)}`, tone: tone(growth.raw_value),
      url: growth.source_url ?? '' });
  }
  const profit = profitOf(r);
  if (profit?.figure?.value != null) {
    const f = profit.figure;
    out.push({ id: 'profit', label: PROFIT[f.kind]!.name, value: money(f.value!, f.currency).replace('-', '−'), before: f.change === null || f.value! < 0 || f.prior! < 0 ? (f.prior === null ? null : `${profitText(f.prior, f.currency)} a year earlier`.replace(/^a /, 'A ')) : `${signedShare(f.change)} on a year earlier`,
      period: `${f.period === 'quarter' ? 'Quarter' : 'Year'} to ${day(f.end!)}${fresh ? ', before the latest results' : ''}${f.gain ? '. Includes a one-time gain' : ''}`, tone: f.prior === null || (f.value! < 0 && f.value! >= f.prior) ? 'ask' : f.value! >= f.prior ? 'good' : 'hard',
      url: profit.url });
  }
  const contracts = figureOf(r, 'contracts');
  // A sliver of a large company's income is not one of its key numbers.
  if (contracts?.figure?.value != null && contracts.figure.value >= 1e6 && (sales ? contractsMatter(r) : true)) {
    const f = contracts.figure;
    out.push({ id: 'contracts', label: 'US government contracts', value: money(f.value!, 'USD'), before: f.change === null ? null : `${signedShare(f.change)} on the year before`, period: `Year to ${day(f.end!)}`, tone: f.change === null ? 'ask' : tone(f.change),
      url: contracts.url });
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
  // A near match on the list is the better answer, and then nothing may say that there is none.
  if (r.entity.maybe && edgarStatus(r) === 'no_data' && !isRegistered(r)) return [`Did you mean ${r.entity.maybe}?`, 'That is the closest name on the SEC’s list of companies. Search for that name to see its filings.'];
  switch (coverage) {
    case 'unanswered':
      if (edgarStatus(r) === 'no_data') return [`Could not check ${name} properly this time`, 'Some of the records we rely on did not answer, and we found no US company filings under this name. Check again in a few minutes.'];
      return [`Could not read company filings for ${name} this time`, notConnected(r) ? 'This copy of the site is not set up to read company filings, where most company facts come from.' : 'We got no answer from the US filings service, where most company facts come from. Check again in a few minutes.'];
    case 'not_found': return [`Nothing found on record for ${name}`, 'None of the records that answered know this name. Check the spelling, or try the full name or the ticker, like $NKE.'];
    case 'thin':
      if (isPublicBody(r)) return [`${name}: little on public record here`, `Most of what we report comes from company filings, and organizations like this do not make them. ${next}`];
      // Its page speaks of it in the past, and the list was read and does not have it.
      if (/^was$|^were$/.test(/\b(?:is|are|was|were)\b/.exec(r.entity.description ?? '')?.[0] ?? '') && r.entity.cik === null) return [`${name} is not on the SEC’s list of listed companies today`, `Its Wikipedia page describes it in the past tense. We did not search the filings it made before. ${next}`];
      return [`No US company filings found for ${name}`, `Most of what we report comes from US stock market filings, and we found none under this name. It may be private, foreign, renamed, or bought by another company. If its shares trade in the US, try the ticker, like $NKE.${failed.includes('WIKIMEDIA') && !r.entity.description ? ' Wikipedia, which would say who they are, did not answer.' : ''} ${next}`];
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
  const rough = person ? [] : withoutRepeats(topic ? topicFacts(r, name, now) : [...salesFact(r, name, now), ...partsBefore(r), ...profitFact(r, name, now), ...netFact(r, name, now), ...eventFacts(r, name, now), ...leavingFact(r, name, now), ...contractFact(r, name), ...staffingFact(r, name)], recordFacts(r, name, topic, now))
    .sort((a, b) => b.points - a.points || (b.date ?? '').localeCompare(a.date ?? ''));

  const status = (list: string[]) => r.sources.filter((s) => list.includes(s.status)).map((s) => s.source);
  const failed = status(['failed', 'rate_limited']);
  const answered = status(['success', 'partial']);
  const coverage = coverageOf(r, topic, answered, failed);

  const figures = !!figureOf(r, 'sales') || !!profitOf(r) || !!freshResults(r)?.figure || !!signalOf(r, 'revenue_growth');
  const reader = learn(r, name, rough, now);
  // The comparison holds its own growth to one decimal. Rounded once more it would differ from the headline.
  const facts = rough.map((f) => (f.kind === 'peers' && reader.sales && reader.compared && Math.abs(reader.compared.own - reader.sales.change) <= 0.1 ? { ...f, title: [grew(reader.compared.own), 'stood still'].reduce((t, w) => t.replace(`${name} ${w}`, `${name} ${grew(reader.sales!.change)}`), f.title) } : f));
  const point = topic ? null : pointOf(reader, facts, now);
  const subject = topic ? topicPoint(name, facts, now) : null;
  // Figures a company has filed come before anything an AI read. Everywhere else the web study knows more than a contract or a staffing count.
  const study = person ? null : readable(r.research);
  const leads = !!study && (!point || !r.entity.cik);
  const web = study ? webFacts(study, topic) : [];
  const found = !leads && point ? point : (study ? { headline: study.headline, facts: web, sure: webSure(study), signs: webSigns(study) } : subject);
  const picked = found?.facts ?? facts.filter((f) => f.points >= MIN_ROW).slice(0, MAX_ROWS);
  const [quietHeadline, quietSummary] = person ? [`${name} is a person`, 'We report on companies, industries and topics, not on people. Try the company they work for.'] : openingOf(r, name, topic, coverage, failed, figures, facts);
  const headline = found?.headline ?? quietHeadline;
  // A company that reports once a year, or late, can have had a different year since.
  const old = freshResults(r) ? undefined : picked.find((f) => f.period && f.date && (isOld(f.date, now) || replaced(r, f.date, f.period)));
  const warning = old && `${old.period === 'year' ? 'These are yearly figures.' : `These figures are from the quarter to ${day(old.date!)}, the newest we could read.${replaced(r, old.date!, old.period!) ? ' A newer report is out.' : ''}`} Check recent news for what has happened since.`;
  const summary = !found ? quietSummary : leads ? study!.why : [`${found.sure.reading[0].toUpperCase()}${found.sure.reading.slice(1)}`, ...(warning ? [warning] : [])].join(' ');
  const exhibit = person || topic ? null : exhibitOf(r, leads ? null : point?.id ?? null, reader, leads ? facts : picked.some((c) => c.id === 'sales') ? [...picked, ...facts] : [], summary, !leads && picked.length < 2);
  // The chart stands for one of the cards. The next important fact takes its place.
  const room = point && !leads ? MAX_ROWS - shownFacts({ changes: picked, exhibit }).length : 0;
  const people = (f: Fact) => ['ceo', 'cfo', 'executive'].includes(f.kind);
  const changes = room > 0 ? [...picked, ...facts.filter((f) => f.by === 'EDGAR' && f.points >= IMPORTANT && !picked.some((c) => c.id === f.id || (people(c) && people(f)))).slice(0, room)] : picked;
  const more = facts.filter((f) => !changes.some((c) => c.id === f.id)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  // A page without a chart may have no room for its job cuts. Then the steps do not speak of them either.
  const cutsShown = !!reader.cutting && [summary, exhibit?.note, ...picked.map((f) => f.soWhat)].some((t) => t?.includes(reader.cutting!));
  const steps = point && !leads ? stepsFor(point, cutsShown ? reader : { ...reader, cutting: null }, goal, now) : study ? webSteps(study, goal, topic) : subject?.steps ?? [];
  const results = newestResults(r);
  // "Revenues increased, to cover expected increases in cost" looks back.
  const looksBack = (t: string) => /\b(?:increased|decreased|grew|declined|rose|fell)\b/i.test(t) && !/\b(?:expects?|anticipates?|will|forecasts?|guidance|outlook|projects?|raises?|raising|reaffirm\w*|estimates?|targets?|(?:is|are|be|now) expect\w+)\b/i.test(t);
  const outlookLines = (results?.said ?? []).filter((x) => x.about === 'outlook' && !looksBack(x.text)).map((x) => x.text).slice(0, 3);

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
  const tiles: Tile[] = [...(public_ ? [{ id: public_.id, label: public_.kind === 'grants' ? 'US government grants' : 'US government contracts', value: money(public_.amount!), before: public_.move == null ? null : `${signed(public_.move)} on the year before`, period: public_.date ? `Year to ${day(public_.date)}` : 'Latest year', tone: public_.tone, url: public_.url }] : []), ...own].slice(0, 3);
  const suppliers = topic ? null : suppliersOf(r, name);

  const newest = r.evidence.filter((e) => e.source === 'EDGAR' && !e.figure).sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0];
  const noFigures = !topic && answered.includes('EDGAR') && !figures;
  const latin = /\p{Script=Latin}/u.test(name);
  const unlisted = !topic && edgarStatus(r) === 'no_data' && !isRegistered(r);
  const closed = facts.find((f) => f.kind === 'unread' && !f.quote && f.date && (now - Date.parse(f.date)) / DAY <= 90);
  const missing = !point || leads || !answered.includes('EDGAR') ? null
    : closed ? `It filed something on leadership or pay on ${day(closed.date!)} that we could not read. It is under “Also on record”.`
      : figures && !profitOf(r) && !r.entity.parent ? 'We could not read its profit from its filings.' : null;
  const gap = leads ? (unlisted && r.entity.maybe ? `Did you mean ${r.entity.maybe}? Search for that name to see its filings.` : null) : noFigures ? (coverage === 'read' && !/revenue or profit/.test(summary) ? 'We could not read revenue or profit from its filings.' : null)
    : unlisted && !latin ? 'Try its name in English letters, or its ticker, like $NKE.'
      : unlisted && r.entity.maybe ? (headline.startsWith('Did you mean') ? null : `Did you mean ${r.entity.maybe}? Search for that name to see its filings.`)
        : unlisted && coverage !== 'not_found' && !about?.text && !isPublicBody(r) && !/bought by another company/.test(summary) ? 'It may be private, foreign, renamed, or bought by another company. If its shares trade in the US, try the ticker, like $NKE.' : missing;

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
    name, typed: r.entity.typed && r.entity.typed.replace(/^\$/, '') !== r.entity.ticker ? r.entity.typed : null, ticker: r.entity.ticker ?? null, topic, coverage, about, headline, summary, changes, steps, exhibit, stepsTitle: point && !leads && goal === 'general' ? 'Our read' : 'Do this', older: r.evidence_mode === 'live' && !person && !topic && !!(r.entity.cik || r.entity.parent) && (r.rules ?? 1) < RULES, sure: found?.sure ?? null, signs: found?.signs ?? [], study: study ? (leads ? 'leads' : 'adds') : null, web: leads ? [] : web, asked: r.mission.question && r.mission.question.toLowerCase() !== name.toLowerCase() ? r.mission.question : null, parent: r.entity.parent ?? null, outlook: outlookLines.length > 0 ? { lines: outlookLines, url: results!.url, date: results!.published_at } : null, shared: !!r.entity.is_shared, person, tiles, more, news, around, suppliers, gap,
    filing: noFigures && newest ? { ...line(newest), text: newest.title.replace(/^.*?: /, '') } : null,
    recheck: !notConnected(r) && ((coverage === 'unanswered' && !leads) || failed.some((id) => id === 'EDGAR' || (id === 'WIKIMEDIA' && !about?.text) || (id === 'USASPENDING' && !topic) || (topic && !leads && TOPIC_SOURCES.includes(id)))),
    sources: { tooShort, used: answered.filter(uses), other: [...answered.filter((id) => !uses(id)), ...nothing.filter(knownThere)], empty: nothing.filter((id) => !knownThere(id) && id !== 'SECTOR'), failed, noIndustry: nothing.includes('SECTOR') },
    newsUrl: `https://news.google.com/search?${new URLSearchParams({ q: `"${name}" when:30d` })}`,
  };
}

/** How many names a card lists. */
export const MOST_NAMES = 5;
/** The chart shows one of the facts, unless that would leave no card at all. The page and the copy show the same. */
export const shownFacts = (b: Pick<Brief, 'changes' | 'exhibit'>): Fact[] => (b.changes.length < 2 ? b.changes : b.changes.filter((f) => f.id !== b.exhibit?.stands));
