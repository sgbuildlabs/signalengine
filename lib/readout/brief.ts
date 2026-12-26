import { isCompany, SOURCES } from '@/lib/catalog/sources';
import type { EvidenceItem, HistoryPoint, RunRecord, SourceId } from '@/lib/types/contracts';
import { nameTokens } from '@/lib/agents/text';
import { type FactKind, type Goal, OPENERS, QUESTIONS_FOR, SO_WHAT, type Tone, TOPIC_QUESTIONS } from './brief-copy';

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
  soWhat: string;
  source: string;
  url: string;
  date: string | null;
  /** "Nike’s sales fell 11%" to start a headline, "its sales fell 11%" to continue one. */
  lead: string | null;
  follow: string | null;
}
export interface Tile { id: string; label: string; value: string; before: string | null; period: string; tone: Tone; trend: { points: HistoryPoint[]; unit: string; label: string } | null; url: string }
export interface Line { text: string; source: string; url: string; date: string | null }
export interface Brief {
  name: string;
  topic: boolean;
  about: { text: string; url: string } | null;
  headline: string;
  summary: string;
  changes: Fact[];
  questions: Array<{ text: string; because: string }>;
  tiles: Tile[];
  /** Other facts about the target that did not make the first screen. */
  more: Fact[];
  news: Line[];
  around: Line[];
  suppliers: { title: string; note: string; rows: Array<{ name: string; count: number }>; url: string } | null;
  /** One line about what is not covered, or null when nothing is worth saying. */
  gap: string | null;
  sources: { used: SourceId[]; empty: SourceId[]; failed: SourceId[] };
  newsUrl: string;
}

const DAY = 86_400_000;
const MAX_ROWS = 3;
const MIN_ROW = 2;
const MAX_HEADLINE_WORDS = 14;
/** An announcement older than this is history. */
const EVENT_DAYS = 180;

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const pct = (v: number) => { const a = Math.abs(v); return `${a >= 10 ? Math.round(a) : Number(a.toFixed(1))}%`; };
const signed = (v: number) => v >= 1000 ? 'more than 10 times' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${pct(v)}`;
const money = (n: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
/** Mid-sentence, but "US rules" keeps its capitals. */
export const midSentence = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/** "-$4.8B" reads as a typing error. */
const profitText = (n: number, currency: string) => (n < 0 ? `a loss of ${money(-n, currency)}` : money(n, currency));
/** Growth from a small base makes silly percentages. */
const rise = (v: number) => (v >= 200 ? 'more than tripled' : v >= 100 ? 'more than doubled' : `rose ${pct(v)}`);
const possessive = (name: string) => /['’]s$/i.test(name) ? name : `${name}${/s$/i.test(name) ? '’' : '’s'}`;
const PROVIDER: Partial<Record<SourceId, string>> = { EDGAR: 'SEC filing', USASPENDING: 'USAspending.gov', FEDREG: 'Federal Register', LCA: 'US Department of Labor', SECTOR: 'US Census Bureau and BLS', WIKIMEDIA: 'Wikipedia page views', GITHUB: 'GitHub', HACKERNEWS: 'Hacker News' };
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
/** Whose job a leadership filing is about. The title has to be the one changing hands at this company: a boss, an old job or the head of a region is not. */
export function leadershipKind(said: string | undefined, name = '', legalName = ''): FactKind {
  if (!said) return 'executive';
  const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const longer = [LEGAL_FORM, ...legalName.split(/[\s,]+/).filter((w) => /^\p{L}+$/u.test(w)).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())].join('|');
  let quote = said.replace(/,? (?:who (?:will )?)?report(?:s|ing)? (?:directly )?to [^.;]*/g, '')
    .replace(/,? who (?:has |had |have |previously |formerly |most recently |currently )*(?:serve[sd]|was|is|held|been)\b[^,.;]*/g, '');
  // "of Walmart" is the company, "of Walmart U.S." is a part of it.
  if (name) quote = quote.replaceAll(new RegExp(`(?:of|at) ${escaped(name)}(?=(?:,? (?:${longer}|&)\\b\\.?)*(?!\\s\\p{Lu}))(?!\\s(?!${longer}|&)\\p{Lu})`, 'gu'), 'of the Company');
  const moves = /appoint|elect|succe(?:ed|ssor)|step(?:s|ped|ping)? down|retir|resign|transition|depart|will (?:become|serve)|not (?:to )?stand/i.test(quote);
  if (!moves || (/award|deferred|retention|severance|bonus|incentive|salary/i.test(quote) && !/\b(?:appointed|resign|retire|step down|elected)\b/i.test(quote))) return 'pay';
  const elsewhere = `(?! (?:of|at) (?!the (?:Company|Firm|Corporation|Registrant)))(?!,? (?:${REGION})\\b)`;
  const arriving = '(?:(?<!serv(?:ed|es|ing) )\\bas|\\b(?:appointed|named|elected|become)|\\b(?:role|position|office|retirement|resignation|departure|appointment|transition) of|\\bnew)';
  // "Jane Doe, Chief Financial Officer, will retire": no other job may be named in between.
  const leaving = '(?:(?!Chief|President|Officer)[^.;]){0,80}\\b(?:retir|resign|step(?:s|ped|ping)? down|depart)';
  const changesHands = (title: string) => new RegExp(`${arriving} (?:(?!(?:to|for|with|by|[Aa]dvis[eo]r|[Aa]ssistant)\\b)[\\w’'&-]+,? ){0,8}?${title}${elsewhere}|${title}${elsewhere}${leaving}`, 'u').test(quote);
  if (changesHands(CHIEF_EXECUTIVE)) return 'ceo';
  if (changesHands(CHIEF_FINANCIAL)) return 'cfo';
  if (/accounting officer|controller/i.test(quote)) return 'finance_role';
  return /(?:as an?|as a new|an) (?:\w+ ){0,3}director|members? of (?:the|its) Board|to the (?:[\w&.-]+ ){0,3}Board|from (?:the|its|our) (?:Company’s )?Board|Fill the resulting vacancy|elected .{0,80} as a director|not (?:to )?stand/i.test(quote) ? 'board' : 'executive';
}

interface EventCopy { points: number; tone: Tone; title: string; lead: string | null; follow: string | null }
const EVENTS: Partial<Record<FactKind, (name: string) => EventCopy>> = {
  bankruptcy: (n) => ({ points: 9, tone: 'hard', title: 'Filed for bankruptcy protection or receivership', lead: `${n} is in bankruptcy or receivership`, follow: 'it is in bankruptcy or receivership' }),
  cyber: (n) => ({ points: 8, tone: 'hard', title: 'Reported a serious cybersecurity incident', lead: `${n} reported a serious cybersecurity incident`, follow: 'it reported a serious cybersecurity incident' }),
  accounts: (n) => ({ points: 8, tone: 'hard', title: 'Said past accounts can no longer be relied on', lead: `${n} says past accounts can no longer be relied on`, follow: 'it says past accounts are unreliable' }),
  control: (n) => ({ points: 8, tone: 'ask', title: 'Control of the company changed', lead: `Control of ${n} has changed`, follow: 'control has changed' }),
  restructuring: (n) => ({ points: 7, tone: 'hard', title: 'Announced a restructuring', lead: `${n} is restructuring`, follow: 'it is restructuring' }),
  writedown: (n) => ({ points: 7, tone: 'hard', title: 'Wrote down the value of assets', lead: `${n} wrote down the value of assets`, follow: 'it wrote down the value of assets' }),
  deal: (n) => ({ points: 7, tone: 'ask', title: 'Completed a purchase or sale of a business', lead: `${n} completed a purchase or sale of a business`, follow: 'it completed a big deal' }),
  ceo: (n) => ({ points: 7, tone: 'ask', title: 'Change involving the chief executive', lead: `The chief executive role is changing at ${n}`, follow: 'the chief executive role is changing' }),
  cfo: (n) => ({ points: 6, tone: 'ask', title: 'Change involving the finance chief', lead: `The finance chief role is changing at ${n}`, follow: 'the finance chief role is changing' }),
  executive: (n) => ({ points: 4, tone: 'ask', title: 'Change in senior leadership or the board', lead: `Senior people are changing at ${n}`, follow: null }),
  board: (n) => ({ points: 3, tone: 'ask', title: 'Change on the board', lead: `${n} is changing its board`, follow: null }),
  auditor: (n) => ({ points: 3, tone: 'ask', title: 'Changed its auditor', lead: `${n} changed its auditor`, follow: null }),
  finance_role: () => ({ points: 2, tone: 'ask', title: 'Change involving the head of accounting', lead: null, follow: null }),
  pay: () => ({ points: 1, tone: 'ask', title: 'Decision on executive pay', lead: null, follow: null }),
};
const KIND_OF: Record<string, FactKind> = { '1.03': 'bankruptcy', '1.05': 'cyber', '4.02': 'accounts', '5.01': 'control', '2.05': 'restructuring', '2.06': 'writedown', '2.01': 'deal', '4.01': 'auditor' };

/** Says which way a deal went, when the filing plainly does. */
function dealCopy(name: string, quote = ''): Pick<EventCopy, 'title' | 'lead' | 'follow'> | null {
  if (/\bParent\b|merger sub|surviving corporation|(?:acquisition|purchase) of (?:the Company|the Registrant)/i.test(quote)) return null;
  const bought = /complet\w+ (?:its|the) (?:[\w-]+ ){0,4}(?:acquisition|purchase) of/i.test(quote);
  const sold = /complet\w+ (?:its|the) (?:[\w-]+ ){0,4}(?:sale|divestiture|disposition|separation|spin-?off) of/i.test(quote);
  if (bought === sold) return null;
  const what = bought ? 'bought another business' : 'sold or split off a business';
  return { title: bought ? 'Bought another business' : 'Sold or split off a business', lead: `${name} ${what}`, follow: `it ${what}` };
}

function eventFacts(r: RunRecord, name: string, now: number): Fact[] {
  return r.evidence.flatMap((e): Fact[] => {
    if (!e.event || e.event === '2.02' || !e.published_at) return [];
    const age = (now - Date.parse(e.published_at)) / DAY;
    const kind = e.event === '5.02' ? leadershipKind(e.quote, name, r.entity.legal_name ?? '') : KIND_OF[e.event];
    const copy = kind && EVENTS[kind]?.(name);
    if (!copy || age > EVENT_DAYS) return [];
    const deal = kind === 'deal' ? dealCopy(name, e.quote) : null;
    return [{ id: e.id, kind, ...copy, ...deal, points: copy.points - (kind === 'executive' && !e.quote ? 1 : 0) + (age <= 30 ? 1 : age > 90 ? -2 : 0), detail: null, quote: e.quote ?? null, soWhat: SO_WHAT[kind], source: provider(e.source), url: e.url, date: e.published_at }];
  });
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

function salesFact(r: RunRecord, name: string, now: number): Fact[] {
  const fresh = freshResults(r);
  const reported = figureOf(r, 'sales');
  const history = historyOf(r, 'revenue_growth');
  const old = signalOf(r, 'revenue_growth');
  let change: number | null;
  let at: { url: string; date: string | null; detail: string | null; quote: string | null };
  let before: number | null;
  let span = 'last quarter';
  if (fresh) {
    if (!fresh.figure) {
      return [{ id: fresh.id, kind: 'results', points: 4, tone: 'ask', title: `Published new results on ${day(fresh.published_at!)}`, detail: reported ? 'The figures further down are from the report before.' : null, quote: fresh.quote ?? null,
        soWhat: SO_WHAT.results, source: 'Results release', url: fresh.url, date: fresh.published_at, lead: `${name} has just published new results`, follow: null }];
    }
    change = fresh.figure.change;
    before = old?.raw_value ?? null;
    at = { url: fresh.url, date: fresh.published_at, detail: null, quote: fresh.quote ?? null };
  } else if (reported?.figure) {
    const f = reported.figure;
    change = f.change;
    before = history.at(-1)?.value ?? null;
    if (f.period === 'year') span = 'last year';
    at = { url: reported.url, date: f.end, quote: null, detail: f.value !== null && f.prior !== null ? `${money(f.value, f.currency)} in the ${f.period} to ${day(f.end!)}, against ${money(f.prior, f.currency)} a year earlier.` : null };
  } else if (old) {
    change = old.raw_value;
    before = history.at(-1)?.value ?? null;
    at = { url: old.source_url ?? '', date: old.timestamp, quote: null, detail: `In the quarter to ${day(old.timestamp)}, against the same quarter a year earlier.` };
  } else return [];
  if (change === null) return [];
  const flat = Math.abs(change) < 1;
  const kind: FactKind = flat || (change > 0 && change < 3) ? 'sales_flat' : change < 0 ? 'sales_down' : 'sales_up';
  const turned = kind === 'sales_down' && before !== null && before > 1;
  const points = flat ? 4 : turned ? 8 : change < 0 || change >= 10 ? 7 : 5;
  const said = flat ? 'revenue was flat' : `revenue ${change < 0 ? 'fell' : 'grew'} ${pct(change)}`;
  const stale = at.date !== null && (now - Date.parse(at.date)) / DAY > (span === 'last year' ? 400 : 200);
  return [{ id: 'sales', kind, points: stale ? points - 2 : points, tone: flat ? 'ask' : change < 0 ? 'hard' : 'good', title: `${said[0].toUpperCase()}${said.slice(1)} ${span}`, ...at, detail: at.detail && turned ? `${at.detail} The quarter before, it grew ${pct(before!)}.` : at.detail,
    soWhat: SO_WHAT[kind], source: fresh ? 'Results release' : provider('EDGAR'), lead: `${possessive(name)} ${said} ${span}`, follow: `its ${said}` }];
}

function profitFact(r: RunRecord, name: string): Fact[] {
  const item = figureOf(r, 'operating_profit') ?? figureOf(r, 'pretax_profit');
  const f = item?.figure;
  if (!item || !f || f.value === null || f.prior === null) return [];
  const s = figureOf(r, 'sales')?.figure;
  const label = f.kind === 'operating_profit' ? 'Operating profit' : 'Profit before tax';
  const margins = s?.end === f.end && s?.value && s.prior ? [(f.value / s.value) * 100, (f.prior / s.prior) * 100] : null;
  const loss = f.value < 0;
  const wasLoss = f.prior < 0;
  const down = f.value < f.prior;
  const moved = f.prior === 0 ? 100 : (Math.abs(f.value - f.prior) / Math.abs(f.prior)) * 100;
  const big = margins ? Math.abs(margins[0] - margins[1]) : 0;
  const points = freshResults(r) ? 0 : loss !== wasLoss ? 7 : big >= 1 && moved >= 3 ? 6 : big >= 1 || moved >= 10 ? 4 : moved >= 3 ? 2 : 0;
  const noun = loss && wasLoss ? (f.kind === 'operating_profit' ? 'Operating loss' : 'Loss before tax') : label;
  const verb = loss && wasLoss ? (down ? 'widened' : 'narrowed') : loss ? 'turned into a loss' : wasLoss ? 'returned after a loss' : down ? `fell ${pct(moved)}` : rise(moved);
  // A smaller loss is better, but it is not money to spend.
  const kind: FactKind = loss ? 'loss' : down ? 'profit_down' : 'profit_up';
  return [{ id: 'profit', kind, points, tone: down ? 'hard' : loss ? 'ask' : 'good', title: `${noun} ${verb}`,
    detail: `${loss ? 'A' : ''}${profitText(f.value, f.currency).slice(loss ? 1 : 0)} in the ${f.period} to ${day(f.end!)}, against ${profitText(f.prior, f.currency)} a year earlier.${margins && !loss && !wasLoss ? ` That is ${margins[0].toFixed(1)}% of revenue, against ${margins[1].toFixed(1)}%.` : ''}`,
    quote: null, soWhat: SO_WHAT[kind], source: provider('EDGAR'), url: item.url, date: f.end, lead: `${possessive(name)} ${midSentence(noun)} ${verb}`, follow: `${midSentence(noun)} ${verb}` }];
}

function contractFact(r: RunRecord, name: string): Fact[] {
  const item = figureOf(r, 'contracts');
  const f = item?.figure;
  if (!item || !f || f.value === null || f.prior === null || f.change === null || Math.abs(f.change) < 25 || Math.max(f.value, f.prior) < 1e6) return [];
  const s = figureOf(r, 'sales')?.figure;
  const yearly = s?.value && s.currency === 'USD' ? s.value * (s.period === 'quarter' ? 4 : 1) : null;
  // A big change in something small is still small.
  const matters = yearly !== null && Math.max(f.value, f.prior) >= yearly * 0.01;
  const up = f.change > 0;
  const kind: FactKind = up ? 'contracts_up' : 'contracts_down';
  const said = `US government contracts ${up ? rise(f.change) : `fell ${pct(f.change)}`}`;
  return [{ id: 'contracts', kind, points: matters ? 5 : yearly === null ? 2 : 1, tone: up ? 'good' : 'hard', title: said, detail: `${money(f.value, 'USD')} in the year to ${day(f.end!)}, against ${money(f.prior, 'USD')} the year before.`, quote: null,
    soWhat: matters ? SO_WHAT[kind] : yearly === null ? 'How much this matters depends on its total income, which it does not publish here.' : 'This is a small part of what it does.', source: provider('USASPENDING'), url: item.url, date: f.end, lead: matters ? `${possessive(name)} ${said}` : null, follow: matters ? `its ${said}` : null }];
}

/** Cash and debt, only when they moved a lot against a year's sales. */
function balanceFacts(r: RunRecord): Fact[] {
  const out: Fact[] = [];
  for (const [type, kind, noun] of [['cash_level', 'cash_down', 'Cash in hand'], ['debt_level', 'debt_up', 'Long-term debt']] as const) {
    const s = signalOf(r, type);
    const before = s && yearBefore(historyOf(r, type), s.timestamp);
    if (!s || !before) continue;
    const move = s.raw_value - before.value;
    if (kind === 'cash_down' ? move > -3 : move < 3) continue;
    out.push({ id: type, kind, points: freshResults(r) ? 1 : 3, tone: 'hard', title: `${noun} is ${move < 0 ? 'down' : 'up'} on a year ago`, detail: `Worth ${s.raw_value.toFixed(0)}% of a year’s revenue on ${day(s.timestamp)}, against ${before.value.toFixed(0)}% a year earlier.`, quote: null,
      soWhat: SO_WHAT[kind], source: provider('EDGAR'), url: s.source_url ?? '', date: s.timestamp, lead: null, follow: null });
  }
  return out;
}

const INTEREST: Record<string, { noun: string; unit: string; min: number }> = {
  public_attention: { noun: 'Views of its Wikipedia page', unit: 'views a day', min: 50 },
  open_source_activity: { noun: 'New open-source projects', unit: 'new ones', min: 20 },
  community_discussion: { noun: 'Discussion among software people', unit: 'stories', min: 10 },
};
/** For a subject rather than a company: rules, conditions and interest. */
function topicFacts(r: RunRecord, name: string, now: number): Fact[] {
  const out: Fact[] = [];
  const rules = r.evidence.filter((e) => e.source === 'FEDREG' && e.published_at && (now - Date.parse(e.published_at)) / DAY <= 90);
  // The search reads whole documents, so many only mention the subject in passing. The title says what one is about.
  const words = nameTokens(name).filter((w) => w.length > 3).map((w) => w.slice(0, 6));
  const about = (title: string) => words.length > 0 && words.every((w) => title.toLowerCase().includes(w));
  for (const e of rules.sort((a, b) => Number(about(b.title)) - Number(about(a.title))).slice(0, 2)) {
    const [, type = 'Document', title = e.title] = /^(Rule|Proposed Rule|Notice|Presidential Document): (.*)$/.exec(e.title) ?? [];
    const weight = !about(title) ? 1 : type === 'Rule' || type === 'Presidential Document' ? 6 : type === 'Proposed Rule' ? 5 : 3;
    out.push({ id: e.id, kind: 'rule', points: weight, tone: 'ask', title, detail: `${type === 'Rule' ? 'Final rule' : type} from a US agency${about(title) ? '' : `. It mentions ${name.toLowerCase() === name ? name : midSentence(name)}`}.`, quote: null, soWhat: SO_WHAT.rule, source: provider('FEDREG'), url: e.url, date: e.published_at,
      lead: weight >= 5 ? `${name}: ${type === 'Rule' ? 'a new US rule' : type === 'Proposed Rule' ? 'a proposed US rule' : 'a new presidential document'}` : null, follow: null });
  }
  for (const l of industry(r)) {
    if (l.move === null || Math.abs(l.move) < l.least) continue;
    out.push({ id: l.type, kind: 'industry', points: 4, tone: l.move > 0 ? 'good' : 'hard', title: l.title, detail: l.text, quote: null, soWhat: l.meaning, source: provider('SECTOR'), url: l.url, date: l.date, lead: `${name}: ${midSentence(l.title)}`, follow: null });
  }
  for (const [type, d] of Object.entries(INTEREST)) {
    // Code projects say something about a technology and little about an industry.
    if (type !== 'public_attention' && !['offering', 'capability'].includes(r.mission.target_type)) continue;
    const s = signalOf(r, type);
    const history = historyOf(r, type);
    if (!s || history.length < 3) continue;
    const before = yearBefore(history, s.timestamp);
    const base = before?.value ?? history.reduce((n, p) => n + p.value, 0) / history.length;
    if (Math.max(base, s.raw_value) < d.min || base <= 0) continue;
    const change = (s.raw_value / base - 1) * 100;
    if (Math.abs(change) < 15) continue;
    const item = r.evidence.find((e) => e.source === s.source);
    const round = (v: number) => Math.round(v).toLocaleString('en-US');
    out.push({ id: type, kind: 'interest', points: 3, tone: change > 0 ? 'good' : 'hard', title: `${d.noun} ${change > 0 ? 'up' : 'down'} ${pct(change)}`, detail: `${round(s.raw_value)} ${d.unit}${d.unit === 'views a day' || !s.window_days ? '' : ` in ${s.window_days} days`}, against ${round(base)} ${before ? 'a year earlier' : 'usually'}.`, quote: null,
      soWhat: SO_WHAT.interest, source: provider(s.source as SourceId), url: s.source_url ?? item?.url ?? '', date: s.timestamp, lead: `${name}: ${midSentence(d.noun)} ${change > 0 ? 'up' : 'down'} ${pct(change)}`, follow: null });
  }
  return out;
}

interface Condition { type: string; title: string; text: string; meaning: string; move: number | null; least: number; url: string; date: string }
function industry(r: RunRecord): Condition[] {
  const titleOf = (type: string) => r.evidence.find((e) => e.source === 'SECTOR' && e.signal_types?.includes(type))?.title ?? '';
  const named = /in (?:US )?([a-z][a-z, ]*?)(?: rate| use|$)/.exec(titleOf('sector_outlook') || titleOf('sector_ai_use'))?.[1] ?? null;
  const field = named ? `US ${named}` : 'the industry';
  return ([['sector_outlook', 'Business conditions', 1, (v: number) => `rated ${v.toFixed(0)} out of 100`, 'Firms were asked how their own business is doing.'], ['sector_job_openings', 'Open jobs', 5, (v: number) => `${Math.round(v).toLocaleString('en-US')} thousand`, 'Open jobs are an early sign of whether firms plan to grow.'],
    ['sector_ai_use', 'Use of AI', 2, (v: number) => `${v.toFixed(0)}% of firms`, 'Adoption shows where budgets and habits are moving.']] as const).flatMap(([type, noun, least, say, meaning]) => {
    const s = signalOf(r, type);
    if (!s) return [];
    const before = yearBefore(historyOf(r, type), s.timestamp);
    const move = before ? (type === 'sector_job_openings' ? (s.raw_value / before.value - 1) * 100 : s.raw_value - before.value) : null;
    const direction = move === null || Math.abs(move) < least ? null : move > 0;
    const verb = type === 'sector_outlook' ? (direction ? 'better' : 'worse') : direction ? 'up' : 'down';
    return [{ type, title: direction === null ? `${noun} in ${field}` : `${noun} in ${field} ${noun === 'Business conditions' ? 'are' : noun === 'Open jobs' ? 'are' : 'is'} ${verb} on a year ago`,
      text: `${noun} in ${field}: ${say(s.raw_value)}${before ? `, against ${say(before.value).replace('rated ', '')} a year earlier` : ''}.`, meaning, move, least, url: s.source_url ?? '', date: s.timestamp }];
  });
}

/** Two facts when both matter and fit, otherwise the first. */
function headlineOf(facts: Fact[], name: string, topic: boolean): string {
  const [first, second] = facts.filter((f) => f.lead);
  if (!first || first.points < (topic ? 3 : MIN_ROW + 1)) return topic ? `${name}: no big change on record` : `No big announcement found for ${name}`;
  if (!topic && second?.follow && second.points >= 5) {
    const joined = `${first.lead} ${first.tone === second.tone || first.tone === 'ask' || second.tone === 'ask' ? 'and' : 'while'} ${second.follow}`;
    if (joined.split(' ').length <= MAX_HEADLINE_WORDS) return joined;
  }
  return first.lead!;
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
    out.push({ id: 'sales', label: 'Revenue on a year earlier', value: signed(v), before: past.length ? `${signed(past.at(-1)!.value)} the quarter before` : null, period: `Latest quarter, announced ${day(fresh.published_at!)}`, tone: tone(v),
      trend: past.length ? { points: [...past, { ts: fresh.published_at!, value: v }].slice(-8), unit: '%', label: 'Revenue growth by quarter' } : null, url: fresh.url });
  } else if (sales?.figure && sales.figure.value !== null) {
    const f = sales.figure;
    out.push({ id: 'sales', label: `Revenue in the ${f.period}`, value: money(f.value!, f.currency), before: f.change === null ? null : `${signed(f.change)} on a year earlier`, period: `To ${day(f.end!)}`, tone: tone(f.change ?? 0),
      trend: past.length > 3 && f.period === 'quarter' ? { points: past.slice(-8), unit: '%', label: 'Revenue growth by quarter' } : null, url: sales.url });
  } else if (growth) {
    out.push({ id: 'sales', label: 'Revenue on a year earlier', value: signed(growth.raw_value), before: past.length > 1 ? `${signed(past.at(-2)!.value)} the quarter before` : null, period: `Quarter to ${day(growth.timestamp)}`, tone: tone(growth.raw_value),
      trend: past.length > 3 ? { points: past.slice(-8), unit: '%', label: 'Revenue growth by quarter' } : null, url: growth.source_url ?? '' });
  }
  const profit = figureOf(r, 'operating_profit') ?? figureOf(r, 'pretax_profit');
  if (profit?.figure?.value != null) {
    const f = profit.figure;
    const margin = signalOf(r, 'operating_margin');
    const points = margin && f.kind === 'operating_profit' ? [...historyOf(r, 'operating_margin'), { ts: margin.timestamp, value: margin.raw_value }].slice(-8) : [];
    out.push({ id: 'profit', label: f.kind === 'operating_profit' ? 'Operating profit' : 'Profit before tax', value: money(f.value!, f.currency).replace('-', '−'), before: f.change === null || f.value! < 0 || f.prior! < 0 ? (f.prior === null ? null : `${profitText(f.prior, f.currency)} a year earlier`.replace(/^a /, 'A ')) : `${signed(f.change)} on a year earlier`,
      period: `${f.period === 'quarter' ? 'Quarter' : 'Year'} to ${day(f.end!)}${fresh ? ', before the latest results' : ''}`, tone: f.prior === null || (f.value! < 0 && f.value! >= f.prior) ? 'ask' : f.value! >= f.prior ? 'good' : 'hard',
      trend: points.length > 3 ? { points, unit: '%', label: 'Operating profit as a share of revenue, by quarter' } : null, url: profit.url });
  }
  const contracts = figureOf(r, 'contracts');
  if (contracts?.figure?.value != null && contracts.figure.value >= 1e6) {
    const f = contracts.figure;
    const s = signalOf(r, 'federal_awards');
    const points = s ? [...historyOf(r, 'federal_awards'), { ts: s.timestamp, value: s.raw_value }].slice(-8) : [];
    out.push({ id: 'contracts', label: 'US government contracts', value: money(f.value!, 'USD'), before: f.change === null ? null : `${signed(f.change)} on the year before`, period: `Year to ${day(f.end!)}`, tone: f.change === null ? 'ask' : tone(f.change),
      trend: points.length > 3 ? { points, unit: ' million dollars', label: 'US government contracts, yearly totals by quarter' } : null, url: contracts.url });
  }
  return out;
}

function suppliersOf(r: RunRecord, name: string): Brief['suppliers'] {
  const rows = r.evidence.flatMap((e) => {
    const m = e.source === 'LCA' ? /^(.*?): visa filings for (\d+) IT roles? at (.*?), (\w+ \d{4} to \w+ \d{4})/.exec(e.title) : null;
    return m ? [{ vendor: m[1], count: Number(m[2]), client: m[3], span: m[4], url: e.url }] : [];
  });
  if (rows.length === 0) return null;
  const rival = r.mission.target_type === 'competitor';
  return {
    title: rival ? `Where ${name} places IT people` : 'IT firms that place people here', note: `IT roles in US work visa filings, ${rows[0].span}. Filings show plans, not contracts.`,
    rows: rows.map((x) => ({ name: rival ? x.client : x.vendor, count: x.count })), url: rows[0].url,
  };
}

function gapOf(r: RunRecord, name: string, topic: boolean, failed: SourceId[]): string | null {
  const parts: string[] = [];
  const filings = r.sources.find((s) => s.source === 'EDGAR');
  if (!topic && filings?.status === 'no_data') parts.push(r.entity.cik ? `No usable company filings were found for ${name}.` : `No US-listed company clearly matches “${name}”, so there are no official accounts to quote. If it is listed, try its full name or its ticker, like $NKE.`);
  const names = failed.filter((id) => id !== 'GDELT').map((id) => provider(id));
  if (names.length) parts.push(`Could not reach: ${names.join(', ')}.`);
  return parts.join(' ') || null;
}

export function buildBrief(r: RunRecord, goal: Goal = 'general'): Brief {
  const now = Date.parse(r.created_at);
  const topic = !isCompany(r.mission.target_type);
  const name = nameOf(r);
  const facts = (topic ? topicFacts(r, name, now) : [...salesFact(r, name, now), ...profitFact(r, name), ...eventFacts(r, name, now), ...contractFact(r, name), ...balanceFacts(r)])
    .sort((a, b) => b.points - a.points || (b.date ?? '').localeCompare(a.date ?? ''));
  // One row about people says enough; the rest of a reshuffle goes below.
  const people = new Set<FactKind>(['ceo', 'cfo', 'board', 'executive', 'finance_role', 'pay']);
  const leading = facts.filter((f, i) => f.points >= MIN_ROW && !(people.has(f.kind) && facts.slice(0, i).some((x) => people.has(x.kind))));
  const changes = leading.slice(0, MAX_ROWS);
  const more = facts.filter((f) => !changes.includes(f)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

  const questions: Brief['questions'] = topic ? TOPIC_QUESTIONS.map((text) => ({ text, because: '' }))
    : changes.flatMap((f) => (QUESTIONS_FOR[f.kind] ? [{ text: QUESTIONS_FOR[f.kind]![goal], because: f.title }] : []));
  for (const o of OPENERS) if (questions.length < 3) questions.push({ text: o[goal], because: '' });

  const status = (list: string[]) => r.sources.filter((s) => list.includes(s.status)).map((s) => s.source);
  const failed = status(['failed', 'rate_limited']);
  const top = changes[0];
  // Silence from the main source is not the same as nothing happening.
  const unread = !topic && failed.includes('EDGAR') && !changes.some((f) => f.lead);
  const headline = unread ? `Could not read company filings for ${name} this time` : headlineOf(changes, name, topic);
  const extract = r.entity.description;
  const about = extract && r.entity.wikipedia_title ? { text: extract, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.entity.wikipedia_title.replaceAll(' ', '_'))}` } : null;
  const line = (e: EvidenceItem): Line => ({ text: e.title, source: provider(e.source), url: e.url, date: e.published_at });
  const host = (e: EvidenceItem) => { try { return new URL(e.url).hostname.replace(/^www\./, ''); } catch { return 'News'; } };
  return {
    name, topic, about, headline, changes, questions, tiles: topic ? [] : tilesOf(r).slice(0, 3), more,
    summary: unread && r.sources.some((s) => s.source === 'EDGAR' && /^Not connected/.test(s.message ?? '')) ? 'This copy of the site is not set up to read company filings, where most company facts come from.' : unread ? 'The US filings service, where most company facts come from, did not answer. Check again in a few minutes.' : !top || top.points < MIN_ROW + 1 ? 'The public records we check show no big change in the past six months. Recent news and the questions here are the best place to start.' : changes.slice(0, headline === top.lead ? 1 : 2).map((f) => f.soWhat).join(' '),
    news: [...r.evidence.filter((e) => e.source === 'GDELT').map((e) => ({ ...line(e), source: host(e) })), ...(topic ? r.evidence.filter((e) => e.source === 'HACKERNEWS' && e.published_at).map(line) : [])].slice(0, 5),
    around: industry(r).filter((c) => !facts.some((f) => f.id === c.type)).map((c) => ({ text: c.text, source: provider('SECTOR'), url: c.url, date: c.date })),
    suppliers: topic ? null : suppliersOf(r, name), gap: gapOf(r, name, topic, failed),
    sources: { used: status(['success', 'partial']), empty: status(['no_data']), failed },
    newsUrl: `https://news.google.com/search?${new URLSearchParams({ q: `"${name}" when:30d` })}`,
  };
}
