import type { EvidenceItem, Figure, HistoryPoint, OneOff, Parts, PublicRecord, RecordKind, RunRecord, Said } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { FactKind } from './brief-copy';
import { ahead, behind, broken, closedWithin, CONDUCT, type Ctx, falling, farBehind, fasterBefore, heavyLoss, heldUp, keep, lags, lossKind, lowest, market, moreVisits, mostlyBought, mustShow, namesProfit, netApart, ordersMatter, ordersMoved, otherQuarter, OUR_ARITHMETIC, priceOrVolumeKnown, quiet, sentencesOf, sharp, splitFits, toldWhy, topJob } from './claims';
import { allCauses, beforeCause, brief, type Cost, type Deal, dealOf, firstCause, leadPart, mergerWith, movedCost, onceLine, partsLine, partsSaid, plus, PRICE, type Reason, reasonIn, VOLUME, weakestPart, withinItself } from './explain';
import { chartOf } from './exhibit';
import { NO_PART } from '@/lib/agents/report-facts';
import type { Leadership } from './leadership';
import { DAY, grew, midSentence, monthYear, pct, money, moneyPair, possessive, rise, shortDay, wordCount } from './words';

export { ahead, behind, firstCause, splitFits };

/**
 * Works out the point of a page: what the facts say together. The rules are borrowed from people who judge evidence for a
 * living. Rival explanations are tried first (is it the market, or a change in what is counted?), then one diagnosis is
 * picked from a fixed order, and what was stated is kept apart from what we make of it. What may be said is in claims.ts.
 */
export type Diagnosis =
  /** Bankruptcy, unreliable accounts, a serious security incident. */
  | 'trouble' | 'new_owner'
  /** The change comes from deals, currency or an extra week, not from customers. */
  | 'recount'
  /** Its release names openings, and they are most of the growth. */
  | 'new_sites'
  | 'shrink_plan' | 'shrink'
  /** It has a plan to cut while sales hold up or grow. */
  | 'refocus'
  /** It has agreed to a merger, or pays for joining with another company. */
  | 'merger'
  | 'deal'
  /** Sells more, keeps less. */
  | 'thin'
  /** Sales moved little, and profit moved a lot. */
  | 'profit'
  /** Still growing, at less than half the pace. */
  | 'slow'
  | 'new_boss' | 'grow' | 'lag' | 'loss' | 'steady'
  /** No figures of its own to read, but public records about it. */
  | 'public_money' | 'record';

export interface Sign { text: string; date: string | null; /** The page that states the day. */ url?: string }
export interface Grade { word: 'Solid' | 'Fair' | 'Thin'; why: string }
/** Two questions, because right figures can carry a wrong reading. A reading that is only ours is never better than Fair. */
export interface Sure { numbers: Grade; ours: Grade; /** The line under the headline. */ reading: string; /** A full sentence. */ unknown: string }
export interface Point { id: Diagnosis; headline: string; facts: Fact[]; sure: Sure; signs: Sign[] }

/** A profit figure of the same period as the sales. `change` is null when it crossed zero or stayed below it. */
export interface Result { kind: 'operating_profit' | 'pretax_profit' | 'net_result'; value: number; prior: number; change: number | null; currency: string; /** What came once is taken out. */ clean?: boolean; /** Larger than sales, so something other than sales is in it. */ over?: boolean }
export interface Boss {
  role: 'chief executive' | 'finance chief';
  /** Still to come: "July 1" or "its first-quarter 2027 results". */
  from: string | null; date: string | null;
  /** The filing says it will happen, and we could not read when. */
  pending: boolean;
  /** Within 60 days of now, before or after. */
  near: boolean;
  how: 'forced' | 'sudden' | 'planned' | null;
  /** The filing is about somebody taking the job, or names who does. */
  arrives: boolean; name: string | null;
  /** The new one is there only until a permanent one is found. */
  interim: boolean;
  /** Who has or had the job, when the filing says so. */
  holder: string | null;
  /** Other senior people whose leaving was filed in the past six months. */
  others: number;
  /** What the filing says happened, "resigned over conduct violations". */
  left: string | null;
  /** No filing names anybody else, so a page may say that nobody is named. */
  open?: boolean;
}
export interface Plan {
  cost: string | null; savings: string | null;
  /** When the whole plan ends, once that is known to be ahead. */
  until: string | null;
  /** "Cologne Niehl plant", when the plan is about that one place. */
  site: string | null;
  /** What the filing says happens there. */
  act: string;
  /** The day it was due to be finished has passed. */
  over?: boolean;
  /** "about 2.5%", when the filing says how much of its workforce goes. */
  staff?: string | null;
  /** The filing speaks of putting the money somewhere else. */
  moves?: boolean;
}
/** Lends or insures; lets property; sells power, gas or water; digs or refines what has a world price; makes things; sells to people who can not bargain; anything else. */
export type Trade = 'money' | 'rent' | 'power' | 'ground' | 'goods' | 'shop' | 'other';
/** What the records say, reduced to what the rules and the advice need. */
export interface Known {
  name: string;
  /** What it belongs to, for a division. */
  parent: string | null;
  sales: { change: number; when: string; date: string | null; end: string | null; value: number | null; prior: number | null; currency: string; /** Growth a year ago, unless the company was built differently then. */ yearAgo: number | null; /** Growth in the quarter before. */ before: number | null; period: 'quarter' | 'year' } | null;
  /** By quarter, the newest last. */
  history: { growth: HistoryPoint[]; margin: HistoryPoint[] };
  /** Growth is below the quarters before it and well below this earlier one. */
  slowing: { from: number; when: 'a year ago' | 'the quarter before' | 'two quarters before' } | null;
  profit: Result | null; net: Result | null;
  /** From the last full report, when newer results say nothing about profit. */
  lastProfit: Result | null;
  /** The year since which this quarter kept a smaller share of sales every time. */
  fallingSince: number | null;
  /** More than half of the profit is gone while sales held up. */
  collapsed: boolean;
  /** Any quarter on record with a profit. */
  everProfit: boolean;
  /** A year ago sales had dropped and it made a loss, so that quarter is no yardstick. */
  oddYearAgo: boolean;
  /** Share of sales kept as operating profit, now and a year ago, without amounts that came once. */
  margins: [now: number, before: number] | null;
  /** How the same total splits up. */
  parts: Parts | null;
  /** Amounts in the sales of this quarter that will not come again. */
  once: OneOff[];
  /** What profit did without refunds and last year's one-time costs. Our arithmetic. */
  cleanProfit: { change: number; how: string } | null;
  backlog: { value: number; prior: number; change: number } | null;
  /** The cost that covers most of the move in profit, up or down, as a share of the same quarter's sales. */
  cost: Cost | null;
  /** Lines of the accounts that cannot be why profit fell or lagged, because they did better. */
  cleared: Array<{ name: 'Gross profit' | 'Research cost'; change: number }>;
  /** How fast it says its costs grew, when that is at least 3 points faster than sales. */
  costs: number | null;
  /** Its reason for those costs, or for the overhead in `cost`. */
  costWhy: { text: string; whole: boolean } | null;
  traffic: { visits: number; spend: number } | null;
  /** What it gives as the reason for the change in sales, word for word. */
  reason: Reason | null;
  /** The same for its profit or margin. `once`: the first thing it names came once. */
  profitWhy: (Reason & { what: string; down: boolean; once: boolean }) | null;
  /** A reason short and plain enough to repeat in a question, with nothing left out. */
  credit: string | null;
  /** What it names as driving its sales. */
  drivers: { price: boolean; volume: boolean };
  /** Whether the newest announcement of results was read. `unknown`: the run did not say. */
  release: { state: 'read' | 'unread' | 'unknown'; date: string | null };
  /** A business that came or went in the past 12 months. */
  deal: Deal | null;
  /** Companies in the same field by name, the largest first, and its own growth in that quarter. */
  rivals: { own: number; list: Array<{ name: string; value: number }> } | null;
  /** The same change without deals and currency, per week, or at locations open a year or more. */
  like: { change: number; how: 'underlying' | 'existing' | 'without' | 'week'; /** "at existing locations" */ words: string } | null;
  /** What it calls its own growth in the newest results and in those of the quarter before. */
  likes: [now: number, before: number] | null;
  /** Its release names new locations as a source of the growth, and nothing it bought. */
  opened: boolean;
  /** A comparable figure that is about one part: the amount next to it is the sales of that part. */
  partLike?: Known['like'] & { name: string } | null;
  /** What it says about two halves of its sales: "product revenue grew 32% and services revenue grew 1%". */
  halves: string | null;
  /** The company's own sentence behind `like`, and where it stands. */
  basis: { quote: string; url: string; date: string | null } | null;
  /** The first reason given is a change in what is counted, or the quarter had another length. */
  counted: 'left' | 'joined' | 'week' | null;
  /** Days in the quarter, now and a year ago, when they differ by a week. */
  days: [now: number, prior: number] | null;
  /** Any of its reasons is a business sold or sites closed. */
  smaller: boolean;
  /** Places the company itself names for a fall. */
  where: string | null;
  /** The company named the place. Otherwise it is the part that fell most. */
  whereSaid: boolean;
  plan: Plan | null;
  /** The merger it signed in the past six months, or is spending on by its own plan. Which side it is on is not read. */
  merger?: { name: string | null; signed: boolean; /** The day of the agreement. */ date?: string | null } | null;
  /** The split of the last full report, when the newest results give only a total. */
  partsBefore?: Parts | null;
  /** The figures of a year ago were changed since. */
  restated?: boolean;
  /** The plan comes on top of one before it. */
  earlierPlan: boolean;
  /** A business it bought that its results name as a cause, when nothing says how much that brought. */
  joined: string | null;
  /** Its words for job cuts in the newest results. */
  cutting: string | null;
  /** Whether it keeps a smaller or larger share of what it sells as operating profit, unless a one-off explains it. */
  kept: 'less' | 'more' | null;
  peers: { own: number; median: number; weighted: number | null; of: number; group: string; date: string } | null;
  /** Its own growth in the comparison, and the quarter that covers. */
  compared: { own: number; until: string | null } | null;
  /** What it sells has a world market price, going by the field it is compared with. */
  commodity: boolean;
  /** What kind of business it is, from the field it is compared with or its industry code. Null when neither is on record. */
  trade: Trade | null;
  boss: Boss | null;
  /** The next results, from the day they came out a year ago. */
  next: string | null;
  /** The same in words: "February 4", or "late January" when it reports on another calendar than a year ago. */
  nextAbout: string | null;
  /** It says refunds of import duties helped its margin. */
  refund: boolean;
  /** It has printed a forecast for sales. */
  forecast: boolean;
  /** It says it raised or lowered that forecast. */
  forecastMoved: 'raised' | 'lowered' | null;
  /** How its public money moved on the year before, in percent. */
  publicMove: number | null;
}

/** Sentences may only come from the newest results or plan, never from an older one. */
const newestOf = (r: RunRecord, event: string) => r.evidence.filter((e) => e.event === event).sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0] as EvidenceItem | undefined;
export const said = (r: RunRecord, about: Said['about']): string | null => newestOf(r, about.startsWith('plan_') ? '2.05' : '2.02')?.said?.find((s) => s.about === about)?.text ?? null;
/** The same measure in both, or nothing. */
export function likesOf(r: RunRecord): Known['likes'] {
  const [now, before] = r.evidence.filter((e) => e.event === '2.02').sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''));
  const [a, b] = [now, before].map((e) => likeOf(e?.said?.find((s) => s.about === 'comparable')?.text ?? null));
  return a && b && a.words === b.words && daysBetween(now.published_at!, before.published_at!) <= 130 ? [a.change, b.change] : null;
}
export const recordsOf = (r: RunRecord, kind: RecordKind): Array<EvidenceItem & { record: PublicRecord }> => r.evidence.filter((e): e is EvidenceItem & { record: PublicRecord } => e.record?.kind === kind);

const UP = 'increas\\w*|up|grew|grow\\w*|rose|ris\\w*|higher|gain\\w*|improv\\w*|expand\\w*';
const DOWN = 'decreas\\w*|down|declin\\w*|fell|fall\\w*|lower|drop\\w*|contract\\w*';
/** "13-15%", "1.2% to 1.6%", "at least 2%": what somebody aims at. A finished quarter has one figure. */
const aimed = (text: string, from: number, to: number) => /(?:\d(?:\.\d+)?\s?(?:%|percent)?\s?(?:-|–|—|to)|\bbetween [^.;]{1,20} and|\bat least|\bmore than|[~<>≥])\s?[+-]?$/i.test(text.slice(0, from)) || /^\s?(?:-|–|—|to)\s?[+-]?\d+(?:\.\d+)?\s?(?:%|percent)/i.test(text.slice(to));
/** The first percentage in a sentence and its direction, or null when the words around it do not say. */
export function changeIn(text: string): number | null {
  const m = /(-|−|\()?(\d+(?:\.\d+)?)\s?(?:%|percent\b)/.exec(text);
  if (!m || aimed(text, m.index + (m[1]?.length ?? 0), m.index + m[0].length)) return null;
  const value = Number(m[2]);
  const before = text.slice(Math.max(0, m.index - 60), m.index);
  const after = text.slice(m.index + m[0].length, m.index + m[0].length + 25);
  const last = [...before.matchAll(new RegExp(`\\b(?:(${UP})|(${DOWN}))\\b`, 'gi'))].at(-1);
  const next = new RegExp(`^\\)?\\s*(?:[\\w-]+\\s){0,2}?(?:(${UP})|(${DOWN}))\\b`, 'i').exec(after);
  const found = last ?? next;
  if (!found) return m[1] ? -value : null;
  return found[1] ? value : -value;
}
/** "approximately $1.0 billion" as people say it. Only the first amount: later ones are parts of it or something else. */
export function amountIn(text: string | null): string | null {
  const m = text && /(up to |at least |between )?(?:about |approximately |an? (?:aggregate|total) of )?\$\s?([\d.,]+)\s?(million|billion)?(?:\s?(?:to|and|-|–)\s?\$\s?([\d.,]+)\s?(million|billion))?/i.exec(text);
  if (!m || (!m[3] && !m[5])) return null;
  const tidy = (n: string) => n.replace(/[.,]$/, '').replace(/\.0+$/, '');
  if (m[4]) return `$${tidy(m[2])}${m[3] ? ` ${m[3]}` : ''} to $${tidy(m[4])} ${m[5]}`;
  return `${/up to/i.test(m[1] ?? '') ? 'up to ' : 'about '}$${tidy(m[2])} ${m[3]}`;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LAST = new RegExp(`\\b(?:(?:(${MONTHS.join('|')})(?: \\d{1,2},)? )|(end of )?(?:the )?(?:(first|second|third|fourth) quarter (?:of )?)?(?:the )?(fiscal |calendar )?(?:year )?)(20\\d\\d)\\b`, 'gi');
type Fiscal = NonNullable<EvidenceItem['fiscal']>;
/** The latest day a sentence names, and the days it can stand for. A fiscal year ends in its own year or early in the next, unless a report says which quarter is which. */
export function lastDay(text: string | null, fiscal: Fiscal | null = null): { words: string; from: number; to: number } | null {
  const all = [...(text ?? '').matchAll(LAST)].map(([, month, end, quarter, kind, y]) => {
    const year = Number(y);
    const n = quarter ? ['first', 'second', 'third', 'fourth'].indexOf(quarter.toLowerCase()) + 1 : 0;
    const on = (day: number) => ({ words: monthYear(new Date(day).toISOString()), from: day, to: day });
    if (month) return on(Date.UTC(year, MONTHS.findIndex((m) => m.toLowerCase() === month.toLowerCase()) + 1, 0));
    if (/fiscal/i.test(kind ?? '')) return fiscal ? on(Date.parse(fiscal.end) + ((year - fiscal.year) * 4 + (n || 4) - fiscal.quarter) * 91.31 * DAY) : { words: `fiscal ${year}`, from: Date.UTC(year, 0, 1), to: Date.UTC(year + 1, 1, 7) };
    return n ? on(Date.UTC(year, n * 3, 0)) : { words: `${year}`, from: end ? Date.UTC(year, 11, 31) : Date.UTC(year, 0, 1), to: Date.UTC(year, 11, 31) };
  });
  return all.sort((a, b) => b.to - a.to)[0] ?? null;
}
/** A plan that ends within two months has no time left to sell into. */
const AHEAD = 60 * DAY;
/** "The actions associated with the office space", "the majority of the closures": the end of a part is not the end of the plan. */
const PORTION = /\bassociated with\b|\brelat(?:ed|ing) to\b|\bremain\w*|\bmajority\b|\bportion\b|\bsome of\b|\bphase\b/i;
const SAVED = /^[^$]*\$[\d.,]+ (?:million|billion)(?: (?:to|and) \$[\d.,]+ (?:million|billion))?(?! in connection)[^.;$]{0,80}?\b(?:savings|reductions?)\b|^[^$]*\b(?:save|savings of|reduc\w+ [^.;$]{0,60}\bby)\b[^$]{0,30}\$/i;
/** "charges of $700 million, and reduce annual expenses by approximately $500 million": the saving comes after the cost. */
const ALSO_SAVES = /\b(?:reduc\w+ (?:[\w-]+ ){0,6}(?:expenses?|costs?) by|sav(?:e|ings? of)) (?:(?:approximately|about|up to|at least) )?\$/i;
const SHARE = String.raw`(up to |approximately |about )?(?<!\bto |\band |[-–\d.])(\d+(?:\.\d+)?)(?:%| percent)`;
const PEOPLE = String.raw`(?:workforce|headcount|employees|employee base)\b(?! (?:of|in|at|within)\b)`;
const CUTS = String.raw`\b(?:reduc\w+|cut\w*|eliminat\w+|lay\w* off)\b`;
/** A share of the whole workforce, before or after the word, and not of one unit or as one end of a range. */
const STAFF = [`${CUTS}[^.;$%]{0,160}?${SHARE} of (?:[^.;,%]{0,40} )?${PEOPLE}`, `${CUTS} [^.;$%]{0,80}?\\b${PEOPLE} by (?:[^.;$%]{0,40}\\bor )?${SHARE}(?! (?:to|and) \\d)`, `${SHARE} (?:reduction|cut) (?:of|in|to) (?:[^.;,%]{0,30} )?${PEOPLE}`].map((re) => new RegExp(re, 'i'));
/** Everything the page says about a plan comes from here: what it costs, what it saves, when the whole of it ends. */
export function planOf(e: EvidenceItem, now: number, fiscal: Fiscal | null = null): Plan & { end: ReturnType<typeof lastDay>; /** The last day on which its cost is booked. */ booked: string | null; joins: { name: string | null } | null } {
  const text = (about: Said['about']) => e.said?.find((x) => x.about === about)?.text ?? null;
  const [what, costs, when] = [text('plan_what'), text('plan_cost'), text('plan_when')];
  const words = [what, e.quote].filter(Boolean).join(' ');
  const site = /\bclos|\bcease|\bend\w* (?:\w+ ){0,2}production|shut/i.test(words) && !/company-wide|across the (?:company|organi[sz]ation)|workforce|headcount|positions/i.test(words)
    ? /\b(?:its|the|our) ((?:[A-Z][\w-]*,? ){1,4}(?:plant|facility|factory|site|distribution center))\b/.exec(words)?.[1] ?? null : null;
  // The quotation has the cost when no sentence was kept for it. The noun has to stand before the amount.
  const cost = amountIn(costs && !SAVED.test(costs) ? costs : !costs && e.quote && /^[^$]*\b(?:charges?|costs?|expenses?|expenditures)\b[^.$]{0,60}\$/i.test(e.quote) && !SAVED.test(e.quote) ? e.quote : null);
  const whole = /([^,;]*)\bcomplet/i.exec(when ?? '');
  const end = whole && !PORTION.test(whole[1]) ? lastDay(when, fiscal) : site ? lastDay(what ?? e.quote ?? null, fiscal) : null;
  const paid = !whole && /recogni[sz]ed|recorded|incurred|\bcharges\b/i.test(when ?? '') && !/paid in cash|cash (?:payments|expenditures)/i.test(when ?? '') ? lastDay(when, fiscal) : null;
  const all = [words, when, text('plan_savings')].join(' ');
  // "The Kenvue Integration Program" pays for a merger, whatever else it closes.
  const joins = /\b((?:[A-Z][\w&’-]+ )*)Integration (?:Program|Plan)\b/.exec(words) ?? /\b(?:program|plan)\b[^.]{0,80}\bin connection with the Mergers?\b/i.exec(words);
  const staff = STAFF.map((re) => re.exec(words)).find(Boolean);
  const name = joins?.[1]?.trim().replace(/^(?:The|Its|Our|Merger|Company) ?/, '') || null;
  return {
    cost, savings: amountIn(text('plan_savings') ?? (costs && SAVED.test(costs) ? costs : null)) ?? (costs && ALSO_SAVES.test(costs) ? amountIn(costs.slice(ALSO_SAVES.exec(costs)!.index)) : null), site, act: /\bend\w* (?:\w+ ){0,2}production/i.test(words) ? 'ending production at' : 'closing',
    until: end && end.from - now > AHEAD ? end.words : null, over: !!end && end.to < now, end, booked: paid && paid.from - now > AHEAD ? paid.words : null,
    moves: /\bre-?invest|\bre-?allocat|\bre-?deploy|\bto invest (?:more )?(?:in|into)\b|\bsavings\b[^.]{0,60}\bto fund\b/i.test(all), joins: joins && { name }, staff: staff && `${staff[1]?.replace(/approximately/i, 'about') ?? ''}${staff[2]}%`,
  };
}
export const fiscalIn = (r: RunRecord): Fiscal | null => r.evidence.find((e) => e.fiscal)?.fiscal ?? null;
const BASIS = {
  organic: String.raw`organic(?:ally)?\b|like-for-like|underlying (?=sales|revenue|growth|basis)`,
  comparable: String.raw`(?:comparable|pro forma) basis|comparable (?:[\w-]+ ){0,2}(?:sales|revenues?|growth)\b|comp sales|same[- ][a-z]+ (?:sales|revenues?|NOI)\b|identical (?:[\w-]+ ){0,2}sales`,
  currency: String.raw`constant[- ](?:currenc(?:y|ies)|dollars?)|local currenc(?:y|ies)|currency[- ]neutral|F\/?X[- ]neutral|cc\b`,
};
/** The figure that stands next to these words, "10% in constant currency" or "organic sales up 0.2%". Any other figure in the sentence is about something else. */
export function besideOf(text: string, basis: keyof typeof BASIS): number | null {
  const RATE = String.raw`((?<![\d%])[+−-])?(\d+(?:\.\d+)?)\s?(?:%|percent\b)`;
  const words = [...text.matchAll(new RegExp(`${RATE}\\)?(?: (?:growth|increase|decrease|decline|higher|lower)(?! in))? \\(?(?:(?:on an?${basis === 'currency' ? '|on|in|at' : ''}) )?(?:${BASIS[basis]})(?<tail>[^.;,\\d]{0,40})`, 'gi')), ...text.matchAll(new RegExp(`\\b(?:${BASIS[basis]})(?<tail>(?:(?!percent)[^.;%]){0,70}?)${RATE}`, 'gi'))].sort((a, b) => a.index - b.index);
  const way = (t: string, at: 0 | -1) => { const w = [...t.matchAll(new RegExp(`\\b(?:(${UP})|(${DOWN}))\\b`, 'gi'))].at(at); return w ? (w[2] ? -1 : 1) : null; };
  for (const m of words) {
    const first = /^[+−\d-]/.test(m[0]);
    const [sign, n] = first ? [m[1], m[2]] : [m[2], m[3]];
    const at = m.index + (first ? 0 : m[0].search(new RegExp(`${RATE}$`, 'i')));
    if (aimed(text, at, at + /^[+−-]?[\d.]+\s?(?:%|percent)/i.exec(text.slice(at))![0].length)) continue;
    const tail = m.groups!.tail;
    const side = sign ? (sign === '+' ? 1 : -1) : first ? (/^ (?:[\w-]+ ){0,3}(?:growth|increase|decrease|decline)\b/i.test(tail) ? way(tail, 0) : null) ?? way(text.slice(0, at), -1) : way(tail, -1) ?? way(m[0], -1) ?? way(text.slice(m.index + m[0].length, m.index + m[0].length + 20), 0);
    if (side !== null) return side * Number(n);
  }
  return null;
}
const SHOPS = /\b(?:stores?|restaurants?|coffeehouses?|same[- ](?:property|club)|identical|retailers?|retail (?:operations|locations))\b/i;
/** The growth figure a company gives next to the reported one, and in its own terms what is left out. `own`: the sentence was picked for such a figure. `shops`: its sales are made at places that open and close. */
export function likeOf(text: string | null, own = true, shops = false): Known['like'] {
  if (!text) return null;
  const of = (change: number | null, how: 'underlying' | 'existing' | 'without', words: string) => (change === null ? null : { change, how, words });
  // Revenue per visit or per patient is not sales.
  if (/\bper [a-z]+ (?:admission|visit|day)|\bper equivalent/i.test(text)) return null;
  const places = own && (SHOPS.test(text) || shops) && !/(?:comparable|pro forma) basis|\bonline\b|\bdigital|e-?commerce/i.test(text);
  if (own) {
    if (/pro forma|as if /i.test(text) && !/pro forma basis\W*$/i.test(text)) return of(/consistent with|in line with|\bflat\b|unchanged/i.test(text) ? 0 : changeIn(text.replace(/20\d\d/g, '')), 'underlying', 'without the parts that left');
    const except = /^excluding (?:the )?(.+?), (?:[\w-]+ ){0,4}(?:sales|revenues?) (.*)/i.exec(text);
    if (except && /foreign exchange|currenc/i.test(except[1])) return of(changeIn(except[2]), 'underlying', 'without currency');
    if (except && /^\p{Ll}/u.test(except[1]) && !SHOPS.test(text)) { const items = except[1].replace(/^contributions? from /, '').split(/, (?:and )?| and /); return of(changeIn(except[2]), 'without', `without ${items.length > 2 ? `${items[0]} and other items` : items.join(' and ')}`); }
    const left = /^excluding (?:contributions? from |sales of |the impact of )?((?:[A-Z][\w®™-]*|and|,|the)(?:\s(?:[A-Z][\w®™-]*|and))*)(?=,)/i.exec(text)?.[1];
    if (left && left.split(' ').length <= 5 && /[A-Z]/.test(left)) return of(changeIn(text.slice(text.indexOf(left) + left.length)), 'without', `without ${left}`);
  }
  const organic = of(besideOf(text, 'organic'), 'underlying', /acqui|divest|disposi|\bM&A\b/i.test(text) && /currenc|exchange|\bF\/?X\b/i.test(text) ? 'without deals and currency' : 'on its own organic measure');
  if (organic) return organic;
  // In a sentence about something else, only "7% on a comparable basis" is about all sales.
  const same = own || /(?:comparable|pro forma) basis/i.test(text) ? besideOf(text, 'comparable') : null;
  const out = /\b(?:without|excluding) (?:the impact of )?([a-z]+)(?= (?:increas|decreas|declin|grew|rose|fell|were|was|up|down)|,)/i.exec(text)?.[1];
  return of(same, places ? 'existing' : 'underlying', `${places ? 'at existing locations' : 'on a comparable basis'}${out ? ` and without ${out}` : ''}`) ?? of(besideOf(text, 'currency'), 'underlying', 'without currency');
}
/** "Product sales increased 13% to $8.3 billion" on the very amount the report has as its total: a year ago that total held more than these sales. */
export function countedOf(text: string | null, value: number, change: number): Known['like'] {
  const m = /\b(product|service|merchandise|subscription|passenger) (?:sales|revenues?) (?:increased|grew|rose) (\d+(?:\.\d+)?)(?:%| percent) to \$([\d.]+) (million|billion)\b/i.exec(text ?? '');
  return m && Math.abs((Number(m[3]) * (m[4].toLowerCase() === 'billion' ? 1e9 : 1e6)) / value - 1) <= 0.01 && Number(m[2]) - change >= 3 ? { change: Number(m[2]), how: 'without', words: `counting ${m[1].toLowerCase()} sales only` } : null;
}
/** The company's forecast for its own sales: sales first, then the figure, and no cost or profit between them. */
const FORECAST = /(?<!(?:cost|costs|percentage|percent|%) of (?:\w+ )?|(?:less|&|and) (?:\w+ )?(?:lease )?)\b(?:revenues?|sales)\b(?! (?:&|and) (?:marketing|cost)| related)(?:(?!margin|income|expense|cost|EBITDA|earnings|\bEPS\b|cash flow|compared (?:to|with))[^;]){0,90}?(?:\$\s?\d|\d\s?(?:%|percent)|\b(?:high|mid|low)-(?:single|double)[- ]digit|\bflat\b)|\d\s?(?:%|percent) (?:(?:organic|total|net|comparable|consolidated) )+(?:revenues?|sales) growth/i;
export const salesForecast = (text: string) => FORECAST.test(text);
/** "$43.0 billion to $43.3 billion, compared to prior guidance of $42.3 billion to $42.8 billion", or "(previously $92.0 billion)". Both ends have to go the same way. */
const against = (text: string): Known['forecastMoved'] => {
  const [now, before] = text.split(/,? (?:compared to|from) (?:our |its )?(?:prior|previous) (?:guidance|outlook|forecast) of |\(previously /).map((t) => [...t.matchAll(/\$([\d.]+) (?=billion)/g)].map((m) => Number(m[1])));
  const by = before?.length && now.length === before.length ? now.map((v, i) => v - before[i]) : [];
  return !by.some((v) => v !== 0) ? null : by.every((v) => v >= 0) ? 'raised' : by.every((v) => v <= 0) ? 'lowered' : null;
};
const forecastMove = (text: string): Known['forecastMoved'] => (!salesForecast(text) ? null : against(text) ?? (/\b(?:raise[sd]?|raising)\b[^.;]{0,60}\b(?:outlook|guidance|forecast)\b|\b(?:outlook|guidance|forecast) (?:was |is )?raised\b/i.test(text) ? 'raised' : /\b(?:lower(?:s|ed|ing)|cuts?|reduce[sd])\b[^.;]{0,60}\b(?:outlook|guidance|forecast)\b/i.test(text) ? 'lowered' : null));
/** New places among what it says sales grew by, and no purchase next to them. */
const OPENED = /\bnew (?:[\w-]+ ){0,2}(?:stores?|restaurants?|coffeehouses?|locations?|clubs?|shops?|branches|openings?)\b|\b(?:store|restaurant|location) openings?\b/i;
const ONE_OFF = /impairment|goodwill|restructuring|mark-to-market|litigation|settlement|divest|gain (?:on|from)|loss on|(?:prior|last|previous)[- ]year[^.]{0,60}includ[^.]{0,80}(?:expense|charge)|charge|write-?down/i;

/** Part of it left or came, said about a business. "Homes sold" and "new customer acquisition" are ordinary trade. */
const LEFT = /\bthe [\w &-]+ separation|joint venture|licens(?:ed|ing) (?:model|business)|\bdivest(?:iture|ed|ment)|\b(?:sale|separation|disposition) of (?:(?:the|its|our) )?(?:[\w&’'-]+ ){0,4}(?:business|division|operations|brand|stake|subsidiary)\b|deconsolidat|spin-?off|refranchis/i;
const JOINED = /(?<!customer |talent |user |subscriber )\bacquisitions?\b(?! costs?)|\bacquired (?:business|compan|brand)|\bmerger\b/i;
const WEEK = /53rd|(?:extra|additional) week|(?:fourteenth|14th) week/i;
const PLACE = String.raw`[A-Z][\w&.’'-]*(?:(?:, and |, | and | & | of the | of | )[A-Z][\w&.’'-]*)*`;
/** Where sales fell: named in a list of declines, or the region with the largest fall. */
export function placesOf(text: string | null): string | null {
  const listed = new RegExp(String.raw`declines? (?:in|across) (${PLACE})`).exec(text ?? '')?.[1]?.replace(/[\s.,]+$/, '');
  if (listed) return listed;
  const falls = [...(text ?? '').matchAll(new RegExp(String.raw`(${PLACE}) (?:net )?(?:revenues?|sales) (?:decreased|declined|fell|(?:were|was) down)(?: by)? (\d+(?:\.\d+)?)\s?%`, 'g'))]
    .filter((m) => !/^(?:Total|Net|Our|The|Consolidated|Comparable)\b/.test(m[1])).sort((a, b) => Number(b[2]) - Number(a[2]));
  return falls[0]?.[1] ?? null;
}
const NEAR = 60;
/** When somebody new takes over, or the old one goes: a day or a quarter still ahead, or only that it will happen. */
export function handover({ when, pending }: Pick<Leadership, 'when' | 'pending'>, now: number, published: string | null = null): { from: string | null; date: string | null; pending: boolean; near: boolean } {
  const near = (ms: number) => Math.abs(ms - now) / DAY <= NEAR;
  if (!when) return { from: null, date: null, pending, near: near(Date.parse(published ?? '')) };
  if (when.last <= now) return { from: null, date: null, pending: false, near: near(when.last) };
  return { from: when.text, date: when.day ? new Date(when.first).toISOString().slice(0, 10) : null, pending: false, near: when.first <= now || near(when.first) };
}

/** What the filing says happened to whoever had the job, in its own terms and no further. */
export function leftAs({ left, done, conduct, how }: Leadership, ahead: boolean): string | null {
  if (!left || left === 'has died' || left === 'was dismissed' || left === 'was removed') return left;
  if (ahead || (!done && how !== 'forced' && how !== 'sudden')) return `is ${{ resigned: 'resigning', 'stepped down': 'stepping down', retired: 'retiring', left: 'leaving' }[left]}`;
  return `${left}${conduct ? ' over conduct violations' : how === 'sudden' ? ' with immediate effect' : ''}`;
}
/** The first thing it names, whole: "acquisition and divestiture-related charges". */
const onceOnly = (text: string | null) => ONE_OFF.test(firstCause(text)) || ONE_OFF.test(allCauses(text).split(/,|;/)[0]);
function bossOf(facts: Fact[], now: number): Boss | null {
  const others = facts.filter((f) => f.kind === 'executive' && f.post?.left).length;
  const of = (kind: 'ceo' | 'cfo'): Boss | null => {
    const all = facts.filter((f) => f.kind === kind && f.post && !f.post.away && topJob(f));
    // Two filings on one departure: the one that says how it came about tells more.
    const f = all.find((x) => x.how === 'forced') ?? all.find((x) => x.how === 'sudden') ?? all[0];
    if (!f?.post) return null;
    const when = handover(f.post, now, f.published);
    const how = f.how ?? null;
    // Who comes is the news, unless the last one was made to go or left at once.
    const left = f.post.arrives && how !== 'forced' && how !== 'sudden' ? null : leftAs(f.post, !!when.from || when.pending);
    return { role: kind === 'ceo' ? 'chief executive' : 'finance chief', ...when, near: when.near || (kind === 'ceo' && f.post.effect !== null && f.post.effect <= now && (now - f.post.effect) / DAY <= 90) || (when.pending && (now - Date.parse(f.published ?? f.date ?? '')) / DAY <= 365), how,
      arrives: f.post.arrives, name: f.successor?.name ?? null, interim: !!f.successor?.interim, left, holder: f.post.holder, others, open: !!f.open };
  };
  const both = [of('ceo'), of('cfo')].filter((b) => b !== null);
  return both.find((b) => b.near && b.how === 'forced') ?? both.find((b) => b.near) ?? both[0] ?? null;
}

const pointsOf = (r: RunRecord, type: string): HistoryPoint[] => {
  const now = r.raw_signals.find((s) => s.signal_type === type);
  return [...(r.series.find((s) => s.signal_type === type)?.points ?? []), ...(now ? [{ ts: now.timestamp, value: now.raw_value }] : [])];
};
const daysBetween = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / DAY;
const about = (points: HistoryPoint[], end: string, days: number, slack: number) => points.find((p) => Math.abs(daysBetween(end, p.ts) - days) <= slack);
/** Quarters of 13 and 14 weeks do not compare. Older runs do not say how long theirs are, but the ends of the quarters around them do. */
function lengths(f: Figure | undefined, growth: HistoryPoint[]): [number, number] | null {
  if (f?.days) return Math.abs(f.days[0] - f.days[1]) >= 5 && Math.abs(f.days[0] - f.days[1]) <= 9 ? f.days : null;
  if (!f?.end || f.period !== 'quarter') return null;
  const [last, yearAgo] = [about(growth, f.end, 91, 12), about(growth, f.end, 365, 12)];
  const before = yearAgo && about(growth, yearAgo.ts, 91, 12);
  if (!last || !yearAgo || !before) return null;
  const days: [number, number] = [Math.round(daysBetween(f.end, last.ts)), Math.round(daysBetween(yearAgo.ts, before.ts))];
  return Math.abs(days[0] - days[1]) >= 5 && Math.abs(days[0] - days[1]) <= 9 ? days : null;
}
/** A quarter with an extra week grew by that week too. Those points say nothing about pace. */
export function even(growth: HistoryPoint[]): HistoryPoint[] {
  const span = (p?: HistoryPoint) => { const before = p && about(growth, p.ts, 91, 12); return before ? daysBetween(p.ts, before.ts) : null; };
  return growth.filter((p) => { const [now, then] = [span(p), span(about(growth, p.ts, 365, 12))]; return now === null || then === null || Math.abs(now - then) < 5 || Math.abs(now - then) > 9; });
}
/** Growth that jumps for four quarters and falls back is a business that was bought, coming into the comparison and leaving it. */
function stepped(growth: number[]): boolean {
  const up = growth.findIndex((v, i) => i > 0 && v - growth[i - 1] >= 20);
  const down = growth.reduce((at, v, i) => (i > 0 && growth[i - 1] - v >= 20 ? i : at), -1);
  return up > 0 && down - up >= 3 && down - up <= 5 && growth.slice(up, down).every((v) => v > growth[up - 1] + 15) && growth[down] < growth[up - 1] + 10;
}
const resultOf = (f: Figure | null | undefined): Result | null => {
  if (!f || f.value === null || f.prior === null || !['operating_profit', 'pretax_profit', 'net_result'].includes(f.kind)) return null;
  const clean = f.gain && f.value > f.gain.value ? f.value - f.gain.value : null;
  const value = clean ?? f.value;
  return { kind: f.kind as Result['kind'], value, prior: f.prior, change: value > 0 && f.prior > 0 ? (value / f.prior - 1) * 100 : null, currency: f.currency, ...(clean !== null && { clean: true }) };
};
/** A closure is announced by the company as its own act. A definition of adjusted figures only mentions such things. */
const DEFINITION = /such as|typically|non-GAAP|\badjust(?:ed|ments?)\b|\bmay (?:be|include|occur)\b/i;
export const announced = (f: Fact) => f.kind !== 'restructuring' || f.source !== 'Results release' || !DEFINITION.test(f.quote ?? '');
const MARKET_PRICED = /\b(?:oil|gas|petroleum|coal|metals?|steel|mining|miners?|gold|copper|aluminum|chemicals?|fertilizers?)\b/i;
const FIELD: Array<[Trade, RegExp]> = [['power', /utilit/], ['rent', /real estate investment trust/], ['money', /payments|finance and insurance/], ['ground', /^(?:mining companies|oil and gas producers|steel and aluminum)|^oil refiners/], ['goods', /\bmakers\b|^manufacturing$|aerospace|homebuilders|\bbrands\b/], ['shop', /\bstores?\b|\bretail|restaurant|\bhotels?\b|casino|airlines|streaming|online shopping/]];
/** The field it is compared with knows more than its industry code. */
function tradeOf(r: RunRecord): Trade | null {
  const field = /\bother (.+?)(?: (?:grew|fell|barely)\b.*)?$/.exec(recordsOf(r, 'peers')[0]?.title ?? '')?.[1];
  const name = field ?? r.evidence.flatMap((e) => (e.source === 'SECTOR' ? /^(?:US firms|\d+% of US firms) in (.+) (?:rate|use) /.exec(e.title)?.[1] ?? [] : []))[0];
  return name ? FIELD.find(([, re]) => re.test(name))?.[0] ?? 'other' : null;
}
const NAME = "[A-Z][\\w&-]*(?:[’'](?:s|S) (?:[a-z]+ ){1,4}business|(?: [A-Z][\\w&-]*){0,3})";
/** "increased, due to the impact of the Acme acquisition": it is in this year's figures and was not in last year's. */
function joinedIn(text: string | null): string | null {
  if (!text || !new RegExp(`\\b(?:${UP})\\b`, 'i').test(beforeCause(text))) return null;
  const m = new RegExp(`\\b(?:impact|effect|addition|results|contribution) (?:of|from) (?:the |its |our )?(${NAME}) acquisition\\b|\\bimpact of [^.;,]{0,40}\\bacquisition of (?:the |its )?(${NAME})|\\bcontribution from (?:the )?(?:newly |recently )?acquired (${NAME})`).exec(text);
  return m?.[1] ?? m?.[2] ?? m?.[3] ?? null;
}
/** "including $470 million Informatica contribution" */
function contribution(quote: string | undefined): OneOff[] {
  const m = /including (?:an? |approximately |about )?\$([\d.,]+) (million|billion) (?:of |from )?([A-Z][\w’'-]+(?: [A-Z][\w’'-]+)?) contribution/.exec(quote ?? '');
  return m ? [{ what: 'bought', on: 'sales', amount: Number(m[1].replace(/,/g, '')) * (m[2] === 'billion' ? 1e9 : 1e6), name: m[3], text: m[0] }] : [];
}

const lastOf = (r: RunRecord) => (['operating_profit', 'pretax_profit'] as const).map((kind) => r.evidence.find((e) => e.figure?.kind === kind && e.figure.end)?.figure).find((x) => x);
/** Every level the sentence gives before its reason is the one on record: today's, and after "from" the one of a year ago. */
function fitsMargin(text: string, [now, before]: [number, number]): boolean {
  const lead = beforeCause(text);
  return [...lead.matchAll(/\b(\d{1,2}(?:\.\d+)?)\s?(?:%|percent\b)(?! points?)/gi)]
    .every((m) => Math.abs(Number(m[1]) - (/\b(?:from|versus|vs\.?|against|compared (?:to|with))(?: \w+){0,2} ?$/i.test(lead.slice(0, m.index)) ? before : now)) <= 0.3);
}

export function learn(r: RunRecord, name: string, facts: Fact[], now: number): Known {
  const sales = facts.find((f) => f.id === 'sales');
  const change = sales?.change ?? null;
  const release = newestOf(r, '2.02');
  const plan = facts.find((f) => f.kind === 'restructuring' && announced(f));
  const profit = facts.find((f) => f.id === 'profit');
  // Results that are newer than the report say how profit moved; the report's own margins would be a quarter old.
  const fresh = sales?.source === 'Results release';
  // The report on the same quarter follows weeks later with the exact amounts. What the company said about that quarter still holds.
  const published = Date.parse(release?.published_at ?? '');
  const covered = fresh || (!!sales?.date && published >= Date.parse(sales.date) && (published - Date.parse(sales.date)) / DAY <= 80);
  const told = (about: Said['about']) => (covered ? said(r, about) : null);
  const [salesWords, profitWords, costWords] = [told('sales_reason'), told('profit_reason'), told('overheads')];
  const item = !fresh ? r.evidence.find((e) => e.figure?.kind === 'sales' && e.figure.end !== null) : undefined;
  const f = item?.figure;
  const same = (kind: string) => { const x = r.evidence.find((e) => e.figure?.kind === kind && e.figure.end)?.figure; return f?.end && x?.end && Math.abs(daysBetween(x.end, f.end)) <= 5 ? x : null; };
  const [profitNow, backlog] = [same('operating_profit'), same('backlog')];
  const above = resultOf(profitNow) ?? resultOf(same('pretax_profit'));
  const over = (p: Result | null) => (p && f?.value && p.currency === f.currency && p.value > f.value ? { ...p, over: true } : p);
  const net = over(resultOf(same('net_result')));
  // A split with a name nobody can read says nothing about the change.
  const readableParts = (p?: Parts) => (p && !p.list.some((x) => NO_PART.test(x.name)) ? p : null);
  const split = readableParts(item?.parts);
  // A margin of another unit is no margin of this company. Where its own is on record, the sentence has to give that one.
  const words = told('margin_reason');
  const measured = /\bgross\b/i.test(words ?? '') ? same('gross_profit') : profitNow;
  const marginWords = words && measured && f?.value && f.prior && !fitsMargin(words, [(measured.value ?? 0) / f.value * 100, (measured.prior ?? 0) / f.prior * 100]) ? null : words;

  const growth = pointsOf(r, 'revenue_growth');
  const margin = pointsOf(r, 'operating_margin');
  const end = f?.end ?? null;
  const days = lengths(f, growth);
  const restated = !!f?.restated || stepped(growth.map((p) => p.value));
  const yearAgo = end && !restated ? about(growth, end, 365, 25)?.value ?? null : null;
  const before = fresh ? r.raw_signals.find((s) => s.signal_type === 'revenue_growth')?.raw_value ?? null : end ? about(growth, end, 91, 21)?.value ?? null : null;
  const lossThen = end ? [about(margin, end, 456, 25), about(margin, end, 365, 25), about(margin, end, 274, 25)] : [];

  // Where sales grew or fell can stand in a sentence of its own.
  const where_ = told('regions');
  const agrees = (t: string | null) => { const w = t && [...beforeCause(t).matchAll(new RegExp(`\\b(?:(${UP})|(${DOWN}))\\b`, 'gi'))].at(-1); return !w || (change ?? 0) * (w[2] ? -1 : 1) > 0; };
  const about_ = { on: 'sales' as const, up: change === null ? null : change >= 0, names: split?.list.map((p) => p.name) };
  const placed = agrees(where_) ? reasonIn(where_, about_) : null;
  // "Growth in all segments" names none, and a list that was cut off leaves some out. A cause counts only when the sentence is about the whole:
  // "The increase was driven by a decline in ...", said after one that only splits the total up.
  const fits = placed && (placed.where ? placed.whole && !/\b(?:all|each|every)\b/i.test(placed.text) : /^(?:The|This) (?:\w+ ){0,2}(?:increase|growth|decrease|decline)\b/i.test(where_!));
  // Without a sentence picked for it, the one it opens with counts when that gives this very rate. A reason for its own measure counts when both went the same way.
  const opening = !salesWords && covered && change !== null ? sentencesOf(release?.quote ?? '').find((s) => { const lead = beforeCause(s); return lead !== s && /\brevenues?\b|\bnet sales\b/i.test(lead) && [...lead.matchAll(/(\d+(?:\.\d+)?)\s?(?:%|percent\b)/g)].some((m) => Math.abs(Number(m[1]) - Math.abs(change)) <= 0.6) && agrees(s); }) ?? null : null;
  const openingWhy = reasonIn(opening, about_);
  const ownWhy = reasonIn(told('comparable'), about_);
  const ownRate = likeOf(told('comparable'))?.change ?? 0;
  const reason = reasonIn(salesWords, about_) ?? (fits ? placed : null) ?? (openingWhy?.where ? null : openingWhy) ?? (ownRate * (change ?? 0) > 0 ? ownWhy && { ...ownWhy, whole: ownWhy.whole && Math.abs(ownRate - change!) < 1 } : null);
  const shops = SHOPS.test([salesWords, release?.quote].join(' ')) || r.evidence.some((e) => (e.source === 'SECTOR' && /firms in (?:retail|hotels and restaurants)\b/.test(e.title)) || (e.record?.kind === 'peers' && /\b(?:stores?|chains?|retailers)\b/.test(e.title)));
  const week = change !== null && days && f?.value && f.prior ? { change: (f.value / days[0] / (f.prior / days[1]) - 1) * 100, how: 'week' as const, words: days[0] > days[1] ? 'without the extra week' : 'with weeks compared one to one' } : null;
  // The first sentence with a figure of its own. Equal to the reported one, it adds nothing.
  const sentences: Array<[string | null, Known['like']]> = change === null || !covered || week ? [] : [[told('comparable'), likeOf(told('comparable'), true, shops)], [salesWords, likeOf(salesWords, false)], [release?.quote ?? null, likeOf(release?.quote ?? null, false)],
    ...(f?.value ? [where_, salesWords, release?.quote ?? null].map((t): [string | null, Known['like']] => [t, countedOf(t, f.value!, change)]) : [])];
  const [basis, like] = sentences.find(([, l]) => l && Math.abs(l.change - change!) >= 0.05) ?? [null, week];
  const parts = like?.words.startsWith('counting') ? null : split;
  const [, amount, unit] = /\$([\d.,]+) (million|billion)\b/.exec(told('comparable') ?? '') ?? [];
  const ofPart = amount ? split?.list.find((p) => Math.abs(Number(amount.replace(/,/g, '')) * (unit === 'billion' ? 1e9 : 1e6) / p.value - 1) <= 0.005) : undefined;
  const partChange = ofPart ? changeIn(told('comparable')!) : null;
  const cause = covered ? firstCause(salesWords) : '';
  const left = change !== null && change < 0 && (LEFT.test(cause) || (like?.words === 'without the parts that left' && LEFT.test(said(r, 'comparable') ?? '')));
  const counted: Known['counted'] = change === null ? null : days || WEEK.test(cause) ? 'week' : left ? 'left' : change > 0 && !LEFT.test(cause) && JOINED.test(cause) ? 'joined' : null;

  // What it says about its profit counts only when the sentence is about a move the figures show.
  const down = (text: string) => { const words = [...beforeCause(text).matchAll(new RegExp(`\\b(?:(${UP}|expand\\w*)|(${DOWN}))\\b`, 'gi'))].at(-1); return words ? !!words[2] : null; };
  const why = (text: string | null, what: string, fell: boolean | null): Known['profitWhy'] => {
    const x = reasonIn(text, { on: 'profit', up: fell === null ? null : !fell });
    const d = text && down(text);
    return !x || x.where || fell === null || (d !== null && d !== fell) || !text ? null : { ...x, what, down: fell, once: onceOnly(text) && !/mark-to-market/i.test(x.text) };
  };
  const profitChange = profitWords && !/\bloss(?:es)?\b/i.test(beforeCause(profitWords)) ? changeIn(profitWords) : null;
  const moved = above ? above.value - above.prior : profitChange;
  const marginFell = above && f?.value && f.prior ? above.value / f.value < above.prior / f.prior : marginWords ? down(marginWords) : null;
  const profitWhy = why(marginWords, /\bgross\b/i.test(marginWords ?? '') ? 'gross margin' : 'margin', marginFell) ?? why(profitWords, 'profit', moved === null ? null : moved < 0);
  const oneOff = [marginWords, profitWords].some((t) => onceOnly(t));

  // After a loss or an unusually weak quarter, any profit looks like progress.
  const refund = covered && /refund/i.test(marginWords ?? '');
  const fairBase = !refund && !oneOff && profit?.margins && profit.margins[1] > 0 && !profit.unusual && profitNow && profitNow.value! <= (f?.value ?? 0);
  const once = [...(item?.one_offs ?? []), ...(fresh || !covered || item?.one_offs?.some((o) => o.what === 'bought') ? [] : contribution(release?.quote))];
  const refunds = !fresh && covered && profitNow?.value ? (release?.one_offs ?? []).filter((o) => o.on === 'profit').reduce((n, o) => n + o.amount, 0) : 0;
  const base = refunds && profitNow?.prior && profitNow.prior > 0 ? release?.adjusted?.prior ?? profitNow.prior : null;
  const cleanProfit = refunds && base && profitNow!.value! > refunds ? { change: ((profitNow!.value! - refunds) / base - 1) * 100, how: `Without ${money(refunds, profitNow!.currency)} of duty refunds${release?.adjusted ? ' and last year’s one-time costs' : ''}` } : null;
  const result = over(cleanProfit && above ? { ...above, value: above.value - refunds, prior: base!, change: cleanProfit.change, clean: true } : above);
  const cleanMargins: [number, number] | null = cleanProfit && f?.value && f.prior ? [((profitNow!.value! - refunds) / f.value) * 100, (base! / f.prior) * 100] : null;
  const margins = cleanMargins ?? (fairBase && !fresh ? profit!.margins! : null);
  const points = margins ? margins[0] - margins[1] : fresh && !oneOff && profitChange !== null && change !== null && Math.abs(profitChange) < 200 ? (profitChange - change) / 4 : 0;
  const collapsed = !!result && change !== null && change > -5 && result.prior > 0 && result.value < result.prior / 2;
  // A share that rose says little while less was left at the end.
  const netFell = !!net && net.value < net.prior && Math.abs(net.value - net.prior) >= 0.03 * Math.abs(net.prior);
  const opposite = margins !== null && change !== null && change >= 1 && (result?.change ?? 0) <= -3;
  const kept: Known['kept'] = collapsed ? null : points <= -1 || (opposite && points < 0) ? 'less' : points >= 1 && !netFell ? 'more' : null;
  const costs = costWords && /^(?:GAAP |total |our )?(?:non-?interest expenses?|(?:total |operating |total operating )expenses)/i.test(costWords) ? changeIn(costWords) : null;
  // Costs that grew at this rate have to lead to the profit on record, or something else moved it.
  const implied = costs !== null && result && f?.value && f.prior ? f.value - (f.prior - result.prior) * (1 + costs / 100) - result.prior : null;
  const outran = costs !== null && change !== null && costs - change >= 3 && (implied === null || result!.value >= result!.prior || implied <= (result!.value - result!.prior) / 2);
  const [gross, research, overhead] = [same('gross_profit'), same('research_cost'), same('overhead_cost')];
  const costFigures: Array<{ name: Cost['name']; figure: Figure }> = [
    ...(gross?.value != null && gross.prior !== null && f?.value && f.prior && gross.value <= f.value ? [{ name: 'The cost of what it sells' as const, figure: { ...gross, value: f.value - gross.value, prior: f.prior - gross.prior } }] : []),
    ...(research ? [{ name: 'Research' as const, figure: research }] : []), ...(overhead ? [{ name: 'Overhead' as const, figure: overhead }] : [])];
  const share: [number, number] | null = result && f?.value && f.prior ? [(result.value / f.value) * 100, (result.prior / f.prior) * 100] : null;
  // A loss that got smaller needs no cost to explain it, whatever share of sales it is.
  const cost = share && f && !(result!.prior < 0 && result!.value > result!.prior && share[0] < share[1]) ? movedCost(f, share, costFigures) : null;
  // Gross profit that rose is not why profit fell, and one that kept up with sales is not why profit did not.
  const least = !share || share[0] >= share[1] ? null : result!.value < result!.prior ? 0 : change;
  const cleared: Known['cleared'] = cost || least === null || !gross || (result!.prior < 0 && result!.value > result!.prior) || (gross.change ?? -1) < Math.max(least, 0) ? [] : [{ name: 'Gross profit', change: gross.change! }, ...(research?.change != null && research.change <= 0 ? [{ name: 'Research cost' as const, change: research.change }] : [])];
  const costSaid = outran ? costWords : cost?.name === 'Overhead' && costWords && /\b(?:selling|SG&A)\b/i.test(beforeCause(costWords)) && down(costWords) === cost.now < cost.before ? costWords : null;
  const costReason = reasonIn(costSaid, { on: 'costs', up: outran || (!!cost && cost.now > cost.before) }, outran ? 24 : 16);
  // The same quarter of each year before, for as long as the share kept went down.
  const sameQuarter = end && share && result!.kind === 'operating_profit' ? [share[0], ...[365, 730, 1095].flatMap((d) => about(margin, end, d, 25)?.value ?? [])] : [];
  const falls = sameQuarter.findIndex((v, i) => i > 0 && v < sameQuarter[i - 1] + 0.3);
  const years = (falls < 0 ? sameQuarter.length : falls) - 1;

  const finished = r.evidence.filter((e) => e.event === '2.01' && !withinItself(e.quote ?? '', name) && e.published_at && (now - Date.parse(e.published_at)) / DAY <= 370).sort((a, b) => b.published_at!.localeCompare(a.published_at!));
  const closed = finished.filter((e) => e.quote);
  const deals = closed.flatMap((e) => dealOf(e.quote!, e.published_at!, e.url) ?? []);
  const joined = once.find((o) => o.what === 'bought' && o.name);
  /** The announcement about this business and no other. */
  const closedFor = (who: string) => { const e = closed.find((x) => x.quote!.includes(who)); return e && { date: dealOf(e.quote!, e.published_at!, e.url)?.date ?? e.published_at!, url: e.url }; };
  // A gain on a sale names what was sold.
  const sold = /\b(?:sale|separation|dispos\w+|divestiture|spin-?off) of (?:the |its )?([A-Z][\w&’-]+(?: [A-Z][\w&’-]+){0,3})|[Gg]ain on (?:the )?([A-Z][\w&’-]+) (?:[Ss]eparation|[Ss]ale|[Dd]ivestiture)/.exec((profitNow ?? same('pretax_profit'))?.gain?.label ?? '')
    // So does the company's own figure without it: "to reflect the Lakes separation".
    ?? (left ? /\b(?:reflect|for|excluding) the ([A-Z][\w&’-]+(?: [A-Z][\w&’-]+){0,3}) (?:separation|sale|spin-?off|divestiture)/.exec(said(r, 'comparable') ?? '') : null);

  // A plan told with the results has only its quotation. The other sentences there are about the quarter.
  const planned = plan && planOf(r.evidence.find((e) => e.id === plan.id) ?? { ...release!, said: [], quote: plan.quote ?? undefined }, now, fiscalIn(r));
  // Months later, or once its results speak of joining up a business it bought, the agreement is a dated card and not the news.
  const signed = facts.find((x) => x.kind === 'signed' && (now - Date.parse(x.date!)) / DAY <= 183 && !r.evidence.some((e) => e.event === '2.02' && e.published_at! > x.date! && /\bintegration (?:costs?|expenses?|of)\b|\brecent(?:ly acquired| acquisitions?)\b/i.test([e.quote, ...(e.said ?? []).map((s) => s.text)].join(' '))));
  const agreed = signed && /\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d\b/.exec(signed.quote ?? '')?.[0];

  const peers = recordsOf(r, 'peers')[0]?.record;
  const field = recordsOf(r, 'peers')[0]?.title ?? '';
  const dates = r.evidence.find((e) => e.results_dates)?.results_dates ?? [];
  // The next one comes a year after the oldest whose day has not come round again. A filing in between that reports no quarter changes nothing. When that is too far off, it reports on another calendar now.
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const known = !!dates[3] && (now - Date.parse(dates[0])) / DAY < 120;
  const byYear = known ? dates.map((d) => Date.parse(d) + 364 * DAY).filter((d) => d > now && d - Date.parse(dates[0]) <= 140 * DAY).at(-1) : undefined;
  const next = byYear ? iso(byYear) : null;
  const byQuarter = known && !next ? Date.parse(dates[0]) + 91 * DAY : null;
  const third = (ms: number) => { const d = new Date(ms); return `${d.getUTCDate() <= 10 ? 'early' : d.getUTCDate() <= 20 ? 'mid' : 'late'}${d.getUTCDate() > 10 && d.getUTCDate() <= 20 ? '-' : ' '}${d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })}`; };

  const named = placesOf(told('regions')) ?? placesOf(salesWords);
  // What lifted its profit can be what it sold, but "lower prices" of what it buys are not.
  const lifted = profitWhy && !profitWhy.down && (change ?? 0) > 0 ? profitWhy.text.split(',').filter((t) => /\b(?:higher|increas\w+|grow\w*|gains?)\b/i.test(t) && !/\bcosts?\b|derivative|commodit/i.test(t)) : [];
  const driverText = [reason && !reason.where ? reason.text : allCauses(salesWords), covered && like?.how === 'existing' ? said(r, 'comparable') : '', ...lifted].join(' ');
  const cutting = covered ? /(?:\ban? \d+(?:\.\d+)?(?:%| percent) )?\b(?:headcount reductions?|job cuts|layoffs?|workforce reductions?|reduction in (?:headcount|force|workforce))\b/i.exec((release?.said ?? []).map((x) => x.text).join(' '))?.[0] ?? null : null;
  const outlooks = (release?.said ?? []).flatMap((x) => (x.about === 'outlook' ? [x.text] : []));
  const publicMoney = facts.filter((x) => x.rung === 3 && ['grants', 'contracts_up', 'contracts_down', 'agencies'].includes(x.kind)).sort((a, b) => b.points - a.points)[0];
  return {
    name, parent: r.entity.parent ?? null,
    sales: change === null ? null : { change, when: sales!.when ?? 'last quarter', date: sales!.date, end, value: f?.value ?? null, prior: f?.prior ?? null, currency: f?.currency ?? 'USD', yearAgo, before: restated ? null : before, period: f?.period ?? 'quarter' },
    history: { growth, margin }, slowing: sales?.slowing ?? null,
    profit: result, net, lastProfit: fresh && !profitWords ? resultOf(lastOf(r)) : null, fallingSince: years >= 2 && end ? Number(end.slice(0, 4)) - years : null, collapsed, everProfit: margin.some((p) => p.value > 0) || (result?.prior ?? 0) > 0 || (result?.value ?? 0) > 0,
    oddYearAgo: !!sales?.unusual || (yearAgo ?? 0) <= -10 && !!lossThen[1] && lossThen[1].value < 0 && lossThen.every((p) => !p || p === lossThen[1] || p.value > 0),
    margins, parts, partsBefore: fresh ? readableParts(r.evidence.find((e) => e.figure?.kind === 'sales' && e.figure.end)?.parts) : null, once, cleanProfit, kept,
    backlog: backlog?.value != null && backlog.change !== null ? { value: backlog.value, prior: backlog.prior!, change: backlog.change } : null,
    cost, cleared, costs: outran ? costs : null, costWhy: costReason && !costReason.where ? { text: costReason.text, whole: costReason.whole } : null,
    traffic: covered ? release?.traffic ?? null : null, reason, profitWhy,
    credit: reason && !reason.where && reason.whole && reason.text.split(' ').length <= 8 && !/[$\d“”"]|\bour\b/i.test(reason.text) && reason.text.length >= 8 ? reason.text : null,
    drivers: { price: PRICE.test(driverText), volume: VOLUME.test(driverText) },
    release: { state: !release || !covered || release.opened === undefined ? 'unknown' : release.opened ? 'read' : 'unread', date: release?.published_at ?? null },
    // The newest that took part of the company away says most about its totals. Of the bought ones, the amount names the one that counts.
    deal: deals.find((d) => d.what === 'left') ?? (sold ? { what: 'left', name: sold[1] ?? sold[2], date: null, url: '' } : joined ? { what: 'bought', name: joined.name!, date: null, url: '', ...closedFor(joined.name!) } : deals[0] ?? finished.map((e): Deal => ({ what: 'closed', name: null, date: e.published_at!, url: e.url }))[0] ?? null),
    rivals: peers?.value != null && change !== null && !like?.words.startsWith('counting') && Math.abs(peers.value - change) < 1.5 ? { own: Math.abs(peers.value - change) <= 0.1 ? change : peers.value, list: (peers.names ?? []).flatMap((n) => (typeof n.value === 'number' ? [{ name: n.name, value: n.value }] : [])) } : null,
    like, likes: likesOf(r), partLike: ofPart && partChange !== null ? { name: ofPart.name, change: partChange, how: 'underlying', words: 'on a comparable basis' } : null, opened: covered && (change ?? 0) > 0 && OPENED.test(allCauses(salesWords)) && !JOINED.test(allCauses(salesWords)), halves: covered ? partsSaid(release?.quote ?? null) ?? partsSaid(where_) ?? partsSaid(salesWords) : null,
    basis: basis && release ? { quote: basis, url: release.url, date: release.published_at } : null, counted, days,
    smaller: covered && (LEFT.test(allCauses(salesWords)) || /\bclosures?\b/i.test(allCauses(salesWords))),
    where: change !== null && change < 0 ? named ?? weakestPart(parts) : null, whereSaid: named !== null,
    plan: planned ?? null, merger: signed ? { name: mergerWith(signed.quote ?? '', [name, r.entity.legal_name ?? '']), signed: true, date: agreed ? iso(Date.parse(`${agreed} UTC`)) : signed.date } : planned?.joins && !planned.over ? { name: planned.joins.name, signed: false } : null, restated: !!f?.restated,
    earlierPlan: /\bin addition to (?:approximately |about )?\$[\d.,]+ (?:million|billion)|\bin addition to the [^.]{0,40}plan/i.test(['plan_cost', 'plan_what', 'plan_when'].map((a) => said(r, a as Said['about'])).join(' ')), cutting,
    peers: peers?.value != null && peers.prior !== null ? { own: peers.value, median: peers.prior, weighted: peers.weighted ?? null, of: peers.of ?? 0, group: /\bof \d+ other (.+?) (?:grew|fell|barely)\b/.exec(field)?.[1] ?? 'similar companies', date: peers.until ?? '' } : null,
    compared: peers?.value != null ? { own: peers.value, until: peers.until ?? null } : null, commodity: MARKET_PRICED.test(field) && !/utilit/i.test(field), trade: tradeOf(r),
    joined: once.some((o) => o.what === 'bought') || counted ? null : [salesWords, marginWords, profitWords, costWords, covered ? release?.quote ?? null : null].map(joinedIn).find(Boolean) ?? null,
    boss: bossOf(facts, now),
    next, nextAbout: next ? shortDay(next) : byQuarter && byQuarter > now ? third(byQuarter) : null,
    refund, forecast: outlooks.some(salesForecast), forecastMoved: covered ? outlooks.map(forecastMove).find((x) => x) ?? null : null, publicMove: publicMoney?.move ?? null,
  };
}

const TROUBLE = new Set<FactKind>(['bankruptcy', 'accounts', 'cyber']);
/** An incident is the news for two months. After that the filing is a dated card, because nothing says it still goes on. */
const lasting = (f: Fact, now: number) => TROUBLE.has(f.kind) && (f.kind !== 'cyber' || (now - Date.parse(f.date ?? '')) / DAY <= 60);
/** Half of the pace, on figures that compare. */
const halved = (k: Known) => !!k.slowing && k.sales!.change < k.slowing.from / 2;
/** Net profit moved and the profit above it hardly did, so prices and running costs are not the question. */
export const below = (k: Known) => !!k.profit && mover(k) === k.net && netApart(k) !== null;
/** The profit that moved most among those that can be compared. */
export const mover = (k: Known): Result | null => [k.profit, k.net].find((p) => p && (p.change === null || Math.abs(p.change) >= 10)) ?? null;
/** The profit a page about profit speaks of, in its signs and in its questions. */
export const subject = (k: Known): Result | null => (k.kept ? k.profit : null) ?? mover(k) ?? k.profit;
/** Sells more and earns less, or hardly more, by whichever profit it reports. */
const squeezed = (k: Known) => { const s = k.sales!; const p = k.profit?.change ?? null; return k.kept === 'less' || (k.costs !== null && k.kept !== 'more') || k.collapsed || (p !== null && s.change > -1 && (p <= -3 || (s.change >= 3 && p < s.change / 2))); };

export function diagnose(k: Known, facts: Fact[], now: number): Diagnosis {
  const has = (...kinds: FactKind[]) => facts.some((f) => kinds.includes(f.kind) && f.points >= 4);
  if (facts.some((f) => lasting(f, now))) return 'trouble';
  if (has('control')) return 'new_owner';
  const b = k.boss;
  if (b?.near && b.how === 'forced') return 'new_boss';
  if (k.merger?.signed) return 'merger';
  // A new chief executive within a month changes who reads the figures.
  if (b?.near && b.role === 'chief executive' && b.arrives && b.date && (Date.parse(b.date) - now) / DAY <= 30) return 'new_boss';
  // What was due to be finished by now is a dated card. A loss that eats a quarter of sales outweighs any plan.
  const plan = k.plan && !k.plan.over && !heavyLoss(k);
  const s = k.sales;
  const losing = has('loss');
  if (s) {
    const apart = k.like && Math.abs(k.like.change - s.change) >= Math.max(1.5, Math.abs(s.change) / 2);
    const worse = apart && k.like!.how === 'existing' && s.change > k.like!.change && !k.counted;
    if (worse && s.change >= 1) return k.opened ? 'new_sites' : 'recount';
    if (k.counted || (apart && !worse)) return 'recount';
    if (b?.near && b.how === 'sudden' && b.role === 'chief executive') return 'new_boss';
    if (plan && k.merger) return 'merger';
    if (s.change <= -1) return plan ? 'shrink_plan' : k.plan && !k.plan.over ? 'loss' : 'shrink';
    if (plan) return 'refocus';
  } else if (plan) return k.merger ? 'merger' : 'shrink_plan';
  // A loss that is new or growing is the news. One that has lasted and gets smaller is not.
  // One that eats a quarter of sales outweighs a change of finance chief all the same.
  if (losing && (!(k.profit && k.profit.prior < 0 && k.profit.value > k.profit.prior) || (heavyLoss(k) && b?.role === 'finance chief'))) return 'loss';
  // A change that is far off, or long done, is a line on the page.
  if (b?.near) return 'new_boss';
  if (losing) return 'loss';
  // A purchase nobody could read about, or one from months ago, is a line on the page and not its point.
  if (facts.some((f) => f.kind === 'deal' && f.points >= 4 && f.quote && (now - Date.parse(f.date ?? '')) / DAY <= 90)) return 'deal';
  if (s) {
    if (squeezed(k)) return 'thin';
    // Next to a field that grew twice as much, growth is not the story.
    if (lags(k) && k.kept !== 'more' && (s.change < 5 ? !has('profit_up') : k.peers!.median >= 2 * s.change)) return 'lag';
    // Growth before and after a part was sold does not compare, so the sale is the news and not the pace.
    if (halved(k)) return leftLately(k) ? 'deal' : 'slow';
    if (s.change >= 5) return 'grow';
    if (k.kept === 'more' || mover(k)) return 'profit';
    return 'steady';
  }
  // The subject of the page is the one that can lead it.
  const top = facts.filter((f) => f.rung && f.lead).sort((x, y) => y.points - x.points)[0];
  return top ? (CARRY.public_money!.includes(top.kind) ? 'public_money' : 'record') : facts.some((f) => f.rung === 3) ? 'public_money' : facts.some((f) => f.rung) ? 'record' : 'steady';
}

/** Part of it left in the last quarter or the one before. */
const leftLately = (k: Known) => { const [d, end] = [k.deal, k.sales?.end]; return d?.what === 'left' && !!d.date && !!end && d.date.slice(0, 10) <= end.slice(0, 10) && daysBetween(end, d.date) <= 185; };
const LABEL: Record<Result['kind'], string> = { operating_profit: 'operating profit', pretax_profit: 'profit before tax', net_result: 'net profit' };
const LOSS: Record<Result['kind'], string> = { operating_profit: 'operating loss', pretax_profit: 'loss before tax', net_result: 'net loss' };
export const aLoss = (p: Result) => `${p.kind === 'operating_profit' ? 'an' : 'a'} ${LOSS[p.kind]}`;
/** "Its operating loss was $2.3B, against a profit of $539M a year earlier": which profit it is, and both signs when they differ. */
function bothAmounts(p: Result, more = ''): string {
  const [then, now] = moneyPair(Math.abs(p.prior), Math.abs(p.value), p.currency);
  return `Its ${(p.value < 0 ? LOSS : LABEL)[p.kind]} was ${now}, against ${p.prior < 0 === p.value < 0 ? '' : p.prior < 0 ? 'a loss of ' : 'a profit of '}${then} a year earlier${more}.`;
}
/** "operating profit fell 21%", or what happened when it crossed zero. */
export function resultWords(p: Result): string {
  const label = LABEL[p.kind];
  if (p.change === null) return p.value < 0 ? (p.prior < 0 ? `the ${LOSS[p.kind]} ${p.value > p.prior ? 'got smaller' : 'got bigger'}` : `it made ${aLoss(p)}, against a profit a year earlier`) : `it made ${p.kind === 'operating_profit' ? 'an' : 'a'} ${label}, against a loss a year earlier`;
  if (p.over) return `${label} was more than sales`;
  return `${p.clean ? 'without a one-time gain, ' : ''}${label} ${Math.abs(p.change) < 0.5 ? 'was flat' : p.change < 0 ? `fell ${pct(p.change)}` : rise(p.change)}`;
}
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const amountWords = (p: Result) => { const [then, now] = moneyPair(p.prior, p.value, p.currency); return p.value > 0 && p.prior > 0 && Math.abs(p.change ?? 0) >= 0.5 ? `${p.change! >= 300 ? ',' : ''} from ${then} to ${now}` : ''; };
const cleanLine = (k: Known, label: string) => { const c = k.cleanProfit!; return `${c.how}, ${label} ${Math.abs(c.change) < 0.5 ? 'was flat' : `${c.change < 0 ? 'fell' : 'rose'} about ${pct(c.change)}`} (our arithmetic).`; };
/** How profit moved next to sales, when the two tell different stories. */
export function profitLine(k: Known, p: Result | null = k.profit ?? mover(k)): string | null {
  if (!p || !k.sales) return null;
  if (p.over) return `${cap(LABEL[p.kind])} was more than sales, so something other than sales is in it.`;
  if (p === k.profit && k.cleanProfit) return cleanLine(k, LABEL[p.kind]);
  if (p.change === null) return `${cap(resultWords(p))}.`;
  // A rise that came once is no better business, so the reason stands where the bare figure would.
  if (p === k.profit && k.profitWhy?.once && !k.profitWhy.down) return profitReason(k);
  // With an extra week taken out of sales, profit is told without it too.
  if (k.like?.how === 'week' && k.days && !p.clean) { const v = (p.value / k.days[0] / (p.prior / k.days[1]) - 1) * 100; return `Per day, ${LABEL[p.kind]} ${Math.abs(v) < 0.5 ? 'was flat' : `${v < 0 ? 'fell' : 'rose'} about ${pct(v)}`} (our arithmetic).`; }
  if (Math.abs(p.change - k.sales.change) < 2 && Math.abs(p.change) < 10) return null;
  return `${cap(resultWords(p))}${p.clean ? '' : `${amountWords(p)}${p.change >= 0.5 && k.sales.change - p.change >= 5 ? ', less than sales' : ''}`}.`;
}
/** The bottom line next to the profit above it. `all`: also when both moved the same way, one far more than the other. */
function netLine(k: Known, all = false): string | null {
  const [p, n, how] = [k.profit, k.net, netApart(k)];
  if (p?.clean && !k.cleanProfit && n && n.value > n.prior) return `${cap(resultWords(n))}, with that gain in it.`;
  if (!p || !n || !how) return null;
  const [label, items] = [LABEL[p.kind], p.kind === 'operating_profit' ? 'interest, tax' : 'tax'];
  if (how === 'loss') return bothAmounts(n, `, despite ${p.kind === 'operating_profit' ? 'an operating profit' : 'a profit before tax'}`);
  if (how === 'against') return `${cap(resultWords(n))}, although ${p.value < 0 && p.prior < 0 ? resultWords(p) : `${label} ${p.value > p.prior ? 'rose' : 'fell'}`}.`;
  if (!all || n.change === null || p.change === null) return null;
  if (n.prior > p.prior && n.prior - p.prior > n.value - p.value) return `${cap(resultWords(n))}. A year ago it was more than ${label}, so something else was in it.`;
  if (p.kind === 'operating_profit' && n.value > p.value) return `${cap(resultWords(n))} to ${money(n.value, n.currency)}, more than operating profit. Something outside operations is in it.`.replace('was more than sales to', 'was');
  return `${cap(resultWords(n))}, and ${resultWords(p)}. The difference comes from ${items} and other items.`;
}
/** The first profit that moved by a tenth or crossed zero. */
const moveLine = (k: Known) => { const p = mover(k); return (p === k.net && netLine(k)) || profitLine(k, p); };
/** The summary with the sharp move in it. What it pushes out stands on a card or is less than that. */
function withProfit(id: Diagnosis, k: Known, reading: string): string {
  const against = netApart(k) === 'against';
  const p = against ? sharp(k) && k.net : sharp(k);
  const line = p && (against ? netLine(k) : profitLine({ ...k, profitWhy: null }, p));
  if (!line || namesProfit(`${headline(id, k)} ${reading}`, p) || reading.includes(line)) return reading;
  const list = sentencesOf(reading);
  while (list.length > 1 && wordCount([...list, line].join(' ')) > 46) list.pop();
  return [...list, line].join(' ');
}
/** A loss at the bottom under a profit above it changes how everything else reads. */
const lossLine = (k: Known) => (netApart(k) === 'loss' ? netLine(k) : null);
/** Growth that has already lost pace says so wherever growth is told. */
export const slowLine = (k: Known): string | null => (k.slowing && !leftLately(k) ? `Growth slowed to ${pct(k.sales!.change)}, from ${pct(k.slowing.from)} ${k.slowing.when}.` : null);
/** The newest growth is below every quarter on record, two years of them or more. */
const lowLine = (k: Known): string | null => { const n = k.slowing ? null : lowest(k); return n === null ? null : `Growth of ${pct(k.sales!.change)} is the lowest of the last ${n} quarters.`; };
/** Growth that was much faster a quarter ago, where nothing says that the business lost pace. */
export const paceLine = (k: Known): string | null => { const v = k.slowing || leftLately(k) ? null : fasterBefore(k); return v === null ? null : `The quarter before, its revenue grew ${pct(v)}.`; };
const fallsLine = (k: Known): string | null => { const f = falling(k); return !f ? null : `Revenue ${f.row >= 3 ? 'has been' : 'was'} below a year earlier ${f.row >= 3 ? `for ${f.row === f.of ? 'at least ' : ''}${f.row} quarters in a row` : `in ${f.times} of the last ${f.of} quarters`}.`; };
export const oddLine = (k: Known): string | null => (k.oddYearAgo ? 'A year ago it made an unusual loss, so take this comparison with care.' : null);

/** One sentence that joins two facts. Null when the page has nothing to join, and the strongest fact speaks for itself. */
function headline(id: Diagnosis, k: Known): string | null {
  const n = k.name;
  const its = possessive(n);
  const s = k.sales;
  const p = k.profit;
  const cost = k.plan?.cost ?? null;
  const while_ = !s ? '' : slowLine(k) && s.change >= 1 && !heldUp(k.likes) ? ` while its growth slows to ${pct(s.change)}` : ` while its revenue ${Math.abs(s.change) < 1 ? 'stands still' : `${s.change < 0 ? 'falls' : 'grows'} ${pct(s.change)}`}`;
  /** Said only when the figure is not from the last quarter. */
  const whenOld = s && s.when !== 'last quarter' ? ` ${s.when}` : '';
  const like = k.like && `${grew(k.like.change)} ${k.like.words}`;
  const did = s && (Math.abs(s.change) < 1 ? 'stood still' : grew(s.change));
  switch (id) {
    case 'recount':
      if (like) return `${its} revenue ${grew(s!.change)}, but ${k.like!.change * s!.change > 0 && Math.min(Math.abs(k.like!.change), Math.abs(s!.change)) >= 0.5 ? `${pct(k.like!.change)} ${k.like!.words}` : `it ${like}`}`;
      return k.counted === 'joined' ? `${n} ${grew(s!.change)}, mostly by buying another business` : k.counted === 'week' ? `${its} revenue ${grew(s!.change)}, in a quarter with another number of weeks` : `${its} revenue ${grew(s!.change)} because part of the business is no longer counted`;
    case 'new_sites': return `${n} ${grew(s!.change)}, but ${k.like!.change < 0.5 ? 'not' : `only ${pct(k.like!.change)}`} at the locations it already had`;
    case 'shrink_plan': return k.plan!.site ? `${n} is ${k.plan!.act} its ${k.plan!.site}${cost ? `, at a cost of ${cost}` : ''}` : !s ? (cost ? `${n} is restructuring at a cost of ${cost}` : null) : `${n} is restructuring${cost ? ` at a cost of ${cost}` : ''}${while_}`;
    case 'merger': {
      const other = k.merger!.name ?? 'another company';
      return k.merger!.signed ? `${n} signed a merger agreement${k.merger!.name ? ` with ${other}` : ''}${while_}` : cost ? `${n} puts the cost of combining with ${other} at ${cost}${while_}` : `${n} has a plan for combining with ${other}${while_}`;
    }
    case 'deal': { const d = k.deal; return d?.what === 'left' && d.name && s && leftLately(k) ? `${d.sold ? `${n} sold ${d.name}` : `${d.name} left ${n}`}, and its revenue ${grew(s.change)}` : null; }
    case 'refocus': return `${n} is cutting${k.plan!.staff ? ` ${k.plan!.staff} of its workforce` : cost ? ` at a cost of ${cost}` : ''}${while_}`;
    case 'shrink': {
      const fell = `${its} revenue fell ${pct(s!.change)}${whenOld}`;
      if (p && k.kept !== 'less' && (p.change === null ? p.value < 0 : p.change < s!.change - 3)) return `${fell}, and ${resultWords(p)}`;
      return behind(k) && k.peers!.median > 0 ? `${fell} while its field grew ${pct(k.peers!.median)}` : market(k) && k.peers && k.peers.median < 0 ? `${fell}, and so did most of its field` : k.kept === 'less' ? `${fell}, and ${p ? LABEL[p.kind] : 'profit'} fell faster` : k.kept === 'more' ? `${fell}, yet it keeps more of what it sells` : null;
    }
    case 'thin': {
      if (k.costs !== null && k.kept !== 'less' && !((p?.change ?? 0) <= -3)) return `${its} costs grew ${pct(k.costs)} while its revenue ${grew(s!.change)}`;
      const rest = p && k.collapsed ? (p.value > 0 ? (p.value < p.prior / 10 ? `almost all of its ${LABEL[p.kind]} is gone` : resultWords(p)) : resultWords(p))
        : p?.change != null && p.change <= -3 ? resultWords(p) : k.kept === 'less' ? 'it keeps less of each dollar' : p?.change != null && p.change >= 0.5 ? `${LABEL[p.kind]} rose only ${pct(p.change)}` : p ? resultWords(p) : 'profit did not keep up';
      return `${its} revenue ${did}${whenOld}, ${Math.abs(s!.change) < 1 ? 'and' : 'but'} ${rest}`;
    }
    case 'profit': {
      const m = mover(k);
      if (k.kept === 'more' && (Math.abs(s!.change) >= 1 || !m)) return `${its} revenue ${did}${whenOld}, and it keeps more of each dollar`;
      return !m ? null : `${its} revenue ${grew(s!.change)}${whenOld}, ${m.value < m.prior === s!.change < 0.5 ? 'and' : 'but'} ${resultWords(m)}`;
    }
    case 'slow': return `Growth at ${n} slowed to ${pct(s!.change)}, from ${pct(k.slowing!.from)} ${k.slowing!.when}`;
    case 'loss': return s && heavyLoss(k) ? `${n} made ${aLoss(p!)} of ${money(-p!.value, p!.currency)} on ${money(s.value!, s.currency)} of sales${whenOld}` : s ? `${n} ${p && (k.net?.value ?? 0) > 0 ? `made ${aLoss(p)}` : 'is losing money'}${while_}` : null;
    case 'new_boss': {
      const b = k.boss!;
      if (b.left) return `${its} ${b.role} ${b.left}${b.how === 'forced' ? '' : while_}`;
      const next = `${b.interim ? 'an interim' : 'a new'} ${b.role}`;
      if (b.arrives && b.from) return b.date || /^(?:early|mid|late|[A-Z]\w+) 20/.test(b.from) ? `${n} gets ${next} ${b.date ? 'on' : 'in'} ${b.from}${while_}` : `${n} is changing its ${b.role}${while_}`;
      return b.arrives && !b.pending ? `${n} has ${next}${while_}` : `${n} is changing its ${b.role}${while_}`;
    }
    case 'lag': return `${its} revenue ${did}${whenOld} while its field grew ${pct(k.peers!.median)}`;
    case 'grow': return k.slowing ? null : ahead(k) ? `${n} is growing faster than its field: ${pct(s!.change)} against ${k.peers!.median < 0 ? '−' : ''}${pct(k.peers!.median)}` : k.kept === 'more' ? `${n} grew ${pct(s!.change)}${whenOld} and keeps more of each dollar` : null;
    default: return null;
  }
}

/** A business it bought, by its own account part of these figures. With an amount, what is left without it. */
const boughtLine = (k: Known): string | null => (mostlyBought(k) ? onceLine(k.once, k.sales!.value!, k.sales!.prior!, k.sales!.currency, !!k.parts?.own)
  : k.joined ? `It bought ${k.joined}, and that is part of these figures.${(k.sales?.change ?? 0) >= 1 ? ' We do not know how much of the growth it brought.' : ''}` : null);
/** The sentence went on with what pulled the other way. */
const quoted = (x: Reason) => `“${x.text}”${x.against ? ', with other things working against it' : ''}.`;
export const cutLine = (k: Known) => (k.cutting ? `Its results speak of “${k.cutting}”.` : null);
/** Nothing fell or grew when sales stood still, so a reason for one side would hide the other. */
const reasonLine = (k: Known) => { const move = k.sales && k.sales.change < 0 ? 'fall' : 'growth'; return !k.reason || (k.sales && Math.abs(k.sales.change) < 0.5) ? null : k.reason.where ? `It says the ${move} came${k.reason.whole ? '' : ', among other things,'} from ${quoted(k.reason)}` : `It puts the ${move} down${k.reason.whole ? '' : ', among other things,'} to ${quoted(k.reason)}`; };
const profitReason = (k: Known) => { const w = k.profitWhy; return w ? `It puts the ${w.down ? 'lower' : 'higher'} ${w.what} down${w.whole ? '' : ', among other things,'} to ${quoted(w)}${/\bFAS\/CAS\b|\bpension\b/i.test(w.text) ? ' That is pension accounting.' : ''}` : null; };
/** What the company calls its own growth, when it is not the reported one. */
const likeLine = (k: Known) => { const gap = k.like && k.sales ? Math.abs(k.like.change - k.sales.change) : 0; return gap >= 1 || (gap >= 0.5 && (Math.abs(k.sales!.change) < 0.5 || Math.abs(k.like!.change) < Math.abs(k.sales!.change) / 2)) ? `${cap(k.like!.words)} it ${grew(k.like!.change)}.` : null; };
/** Total growth that the locations it already had do not explain, and no word on where the rest came from. */
export const elsewhere = (k: Known) => k.like?.how === 'existing' && !!k.sales && !k.counted && !k.opened && k.sales.change > k.like.change;
/** Its field moved the same way by about as much. How far that explains its own sales is not on record. */
const fieldLine = (k: Known) => (market(k) && k.peers ? `The middle company in its field ${grew(k.peers.median)}.` : null);
const movedLine = (k: Known) => (k.forecastMoved ? `It has ${k.forecastMoved} its own sales forecast.` : null);

/** What a fact means for this company in particular. Nothing is said when the same line would fit any other. */
function soOf(f: Fact, id: Diagnosis, k: Known, bought: boolean): string | null {
  if (f.id === 'sales') {
    if (id === 'recount' && k.like?.how === 'week') return 'Take the difference in weeks out before you compare.';
    if (id === 'recount') return k.counted === 'left' ? 'Do not read the fall as customers leaving.' : k.counted === 'joined' ? 'Do not read the rise as customers buying more.' : k.counted === 'week' ? 'Take the difference in weeks out before you compare.' : k.like!.how === 'without' ? null : `Quote the ${grew(k.like!.change).replace(/^\w+ /, '')} figure, not the reported one, when you talk about demand.`;
    const once = k.sales?.value && k.sales.prior ? onceLine(k.once, k.sales.value, k.sales.prior, k.sales.currency, !!k.parts?.own) : null;
    if (once) return once;
    if (k.like?.how === 'existing' && f.change! <= -1 && k.like.change < f.change! - 1) return `At existing locations the fall was bigger: ${pct(k.like.change)}.`;
    if (likeLine(k) && id !== 'new_sites') return [likeLine(k), ownReason(k)].filter(Boolean).join(' ');
    // A place we picked from the split is on the chart already.
    if (k.where && k.whereSaid && f.change! < 0) return `The company itself points at ${k.where}.`;
    if (bought && f.change! >= 30) return 'Part of this may come from the business it bought.';
    return oddLine(k) ?? ([reasonLine(k), boughtLine(k)].filter(Boolean).join(' ') || null) ?? k.halves ?? movedLine(k);
  }
  if (f.kind === 'restructuring' && k.plan) {
    const { savings, until } = k.plan;
    if (k.earlierPlan) return 'This comes on top of an earlier plan, by the filing’s own words.';
    if (k.plan.over) return 'That date has passed. We have not read whether it is finished.';
    if (savings && until) return `Anything that helps reach ${savings.replace(/^about /, '')} of savings fits the plan.`;
    if (until) return `Someone has to deliver this by ${until}.`;
  }
  // The newest results came after this report, so nothing they say explains it.
  if ((f.id === 'profit' || f.id === 'net') && k.sales && !k.sales.end && !k.profit) return k.lastProfit ? 'This is from the last full report. The newer results give no profit we could read.' : 'This is from before the newest results.';
  if (f.id === 'net' && dealLine(k, true)) return `${f.soWhat ? `${f.soWhat} ` : ''}${dealLine(k, true)}${k.restated ? ' Last year’s figures were restated.' : ''} We do not know how much of this it explains.`;
  if (f.id === 'profit') {
    if (k.cleanProfit) return cleanLine(k, LABEL[k.profit!.kind]);
    const said = profitReason(k);
    if (k.refund && !said) return f.tone === 'hard' ? 'Without refunds of import duties the fall would be larger.' : 'Part of this comes from refunds of import duties, by its own account.';
    return (k.profit?.clean || k.profit?.over ? f.soWhat : null) ?? ([onceInProfit(k), k.profitWhy?.down && !k.costWhy && costLine(k), said].filter(Boolean).join(' ') || null) ?? (k.counted === 'left' ? 'The figure of a year ago can still include the parts that left.' : null) ?? costWhyLine(k) ?? clearedLine(k) ?? netLine(k) ?? f.soWhat;
  }
  if ((f.kind === 'deal' || f.kind === 'asset_deal') && k.deal?.what === 'closed' && f.url === k.deal.url && k.joined) return `Its results name ${k.joined} as a business it bought.`;
  // The title has both figures.
  if (f.kind === 'peers') return otherQuarter(k) ? 'This compares a different quarter, the last one we can compare it in.' : null;
  if ((f.kind === 'ceo' || f.kind === 'cfo') && k.boss && (f.kind === 'ceo') === (k.boss.role === 'chief executive')) {
    const b = k.boss;
    if (f.post?.away) return null;
    return b.from ? `The current ${b.role} still decides until ${b.from}.` : b.pending ? 'We could not read when this happens.' : b.left && !b.arrives && b.open && !f.detail?.includes('no successor') ? 'What we read names no successor.' : null;
  }
  return f.soWhat;
}

const ordersLine = (k: Known) => (ordersMoved(k) && !ordersMatter(k) ? `Revenue under contract but not yet earned is ${money(k.backlog!.value, k.sales!.currency)}, against ${money(k.backlog!.prior, k.sales!.currency)} a year earlier.` : ordersMatter(k) ? `Revenue under contract but not yet earned is ${money(k.backlog!.value, k.sales!.currency)}, ${k.backlog!.change > 0 ? 'up' : 'down'} ${pct(k.backlog!.change)} in a year.` : null);
const splitLine = (k: Known) => (k.parts && splitFits(k) ? partsLine(k.parts) : null);
/** The cause it gives, not the place. It comes before a deal, which only stands next to the figures. */
const ownReason = (k: Known) => (k.reason?.where ? null : reasonLine(k));
/** What the company says about its sales. Where it only names places, our own split says the same with amounts. */
const ownWords = (k: Known): Array<string | null | false> => [!splitLine(k) && k.halves, k.reason?.where && splitLine(k) ? `${splitLine(k)}.` : reasonLine(k)];
const visitsLine = ({ traffic: t, name }: Known) => (t && Math.abs(t.visits) >= 0.5 ? `${t.visits > 0 ? 'More' : 'Fewer'} people came to ${name}: visits ${plus(t.visits)}, spend per visit ${plus(t.spend)}.` : t && Math.abs(t.spend) >= 0.5 ? `People spent ${t.spend > 0 ? 'more' : 'less'} per visit at ${name}: ${plus(t.spend)}, with visits ${plus(t.visits)}.` : null);
/** What the filings themselves say about the change in sales, best first. The split has a chart of its own. */
export function reasonsFor(k: Known): Array<string | null | false> {
  const visits = visitsLine(k);
  const split = splitLine(k);
  return [visits, ...ownWords(k), ordersMatter(k) && ordersLine(k), !visits && !reasonLine(k) && split ? `${split}.` : null];
}
/** Three different things: read without a reason, listed but not read, and not known which. */
const noReason = (k: Known, /** A page about profit. */ profit = false) => profitReason(k) ?? (k.reason?.where ? null : reasonLine(k)) ?? (k.reason && !k.reason.where ? `Its results release names “${k.reason.text}” as a reason.` : k.release.state === 'read' ? `Its results release gives no reason ${profit ? 'for its profit ' : ''}that we could read.` : k.release.state === 'unread' && k.release.date ? `Its results came out on ${shortDay(k.release.date)}, but we could not read them.` : `We could not read a reason for ${profit ? 'its profit' : 'this'} from its filings.`);
/** `unread`: also a deal that no filing names. It says nothing beyond the day, so only a net profit that something moved has it. */
export const dealLine = (k: Known, unread = false) => {
  const d = k.deal;
  // What came or went after the quarter does not explain it.
  if (!d || (d.date && k.sales?.date && d.date.slice(0, 10) > k.sales.date.slice(0, 10))) return null;
  const on = d.date ? `on ${shortDay(d.date)}, ${d.date.slice(0, 4)}` : 'in the past year';
  if (d.what === 'closed') return !unread ? null : `It reported a completed purchase or sale ${on}.`;
  return d.what === 'left' ? (d.sold && d.name ? `It sold ${d.name} ${on}.` : `${d.name ?? 'Part of the business'} left the company ${on}.`) : d.name ? `It bought ${d.name} ${on}.` : `It completed a purchase ${on}.`;
};
/** Arithmetic on its own accounts. It says which cost moved, not why. */
const costLine = (k: Known) => (k.cost ? `${k.cost.name} ${k.cost.now > k.cost.before ? 'rose' : 'fell'} from ${k.cost.before.toFixed(1)}% to ${k.cost.now.toFixed(1)}% of sales in a year.` : null);
const clearedLine = (k: Known) => {
  const [first, second] = k.cleared;
  const p = k.profit;
  const why = !p ? '' : p.value < 0 ? 'the reason for the loss' : p.value < p.prior ? `why ${LABEL[p.kind]} fell` : `why ${LABEL[p.kind]} lagged sales`;
  return !first ? null : `${first.name} ${grew(first.change).replace('grew', 'rose')}${second ? ` and ${midSentence(second.name)} ${grew(second.change)}, so neither is ${why}.` : `, so the cost of what it sells is not ${why}.`}`;
};
const costWhyLine = (k: Known) => (k.costs === null && k.cost && k.costWhy ? `${costLine(k)} It puts this down${k.costWhy.whole ? '' : ', among other things,'} to “${k.costWhy.text}”.` : costLine(k));
/** Its own words first, then a cost that is large enough, then only the amounts. */
const costLines = (k: Known): Array<string | null> => [
  k.costs !== null ? (k.costWhy ? `It says costs grew ${pct(k.costs)}, ${k.costWhy.whole ? '' : 'among other things '}because of “${k.costWhy.text}”.` : `It says costs grew ${pct(k.costs)}.`) : null,
  k.profitWhy?.down ? profitReason(k) : null,
  costWhyLine(k),
  clearedLine(k),
  k.fallingSince ? `Each year since ${k.fallingSince}, it has kept less of each dollar in this quarter of the year.` : null,
];
/** What came once in its sales reached its profit too, by how much is not on record. */
const onceInProfit = (k: Known) => { const n = k.once.filter((o) => o.what !== 'bought').reduce((a, o) => a + o.amount, 0); const p = k.profit; return !p || p.clean || n * (p.value - p.prior) <= 0 || Math.abs(n) < 0.1 * Math.abs(p.value - p.prior) ? null : `The items that ${n < 0 ? 'cut' : 'added'} ${money(Math.abs(n), p.currency)} ${n < 0 ? 'from' : 'to'} its sales may have ${n < 0 ? 'cut' : 'raised'} ${LABEL[p.kind]} too.`; };
const collapse = (k: Known) => (k.collapsed ? bothAmounts(k.profit!) : null);
/** The business it bought as its results speak of it, else the deal its filings report. */
const dealTold = (k: Known) => boughtLine(k) ?? dealLine(k);
const filedOn = (facts: Fact[], ...kinds: FactKind[]) => { const f = facts.find((x) => kinds.includes(x.kind)); return f?.date ? shortDay(f.date) : null; };

const READING: Record<Diagnosis, (k: Known, facts: Fact[]) => string> = {
  trouble: (_k, f) => `It reported this${filedOn(f, 'bankruptcy', 'accounts', 'cyber') ? ` on ${filedOn(f, 'bankruptcy', 'accounts', 'cyber')}` : ''}. We have not read how far it has come since.`,
  new_owner: () => 'A new owner can open decisions that were settled.',
  recount: (k) => {
    const diff = k.like && k.sales ? k.like.change - k.sales.change : 0;
    const out = k.like?.how === 'week' ? `The quarter had ${k.days![0]} days, against ${k.days![1]} a year ago. Per day, sales ${Math.abs(k.like.change) < 0.5 ? 'were flat' : `${k.like.change < 0 ? 'fell' : 'grew'} about ${pct(k.like.change)}`} (our arithmetic).`
      : elsewhere(k) ? `The locations it already had ${grew(k.like!.change).replace('was', 'were')}${/( and without \w+)$/.exec(k.like!.words)?.[1].replace(' and', '') ?? ''}.${dealLine(k) ? '' : ` ${k.like!.change < 0.5 ? 'All' : 'The rest'} of the growth came from elsewhere.`}`
      : k.like?.words.startsWith('counting') ? `${likeLine(k)} A year ago its total held more other revenue.`
      : k.like?.how === 'without' ? `${cap(k.like.words.replace(/^without /, ''))} pull the total ${diff > 0 ? 'down' : 'up'}. Together, the rest ${grew(k.like.change)}.`
        : k.like && /^without (?:deals and )?currency$/.test(k.like.words) ? `${cap(k.like.words.slice(8))} ${diff > 0 ? 'took about' : 'added about'} ${pct(diff).replace('%', '')} points ${diff > 0 ? 'off its growth' : 'to its growth'}.` : null;
    // The same measure in the results before says whether it holds.
    const before = k.likes && k.like && k.likes[0] === k.like.change && Math.abs(k.likes[0] - k.likes[1]) >= 3 ? `The quarter before, the same measure ${grew(k.likes[1])}.` : null;
    return brief([out ?? (before && likeLine(k)), before, ordersMoved(k) && ordersLine(k), ownReason(k), dealLine(k), reasonLine(k), netLine(k), ...costLines(k), profitLine(k), !out && likeLine(k)]) || noReason(k);
  },
  new_sites: (k) => brief(['Most of the growth comes from openings.', lossLine(k), profitLine(k), costLine(k), ...reasonsFor(k)]),
  shrink_plan: (k) => (k.plan?.site ? brief([k.plan.until && `The filing gives ${k.plan.until} as the end.`, k.sales && k.profit && `In the last ${k.sales.period}, ${resultWords(k.profit)}.`]) || 'This is about one site.' : brief([fallsLine(k), ...reasonsFor(k), k.plan?.savings && `It expects to save ${k.plan.savings}.`]) || 'It announced a plan to restructure.'),
  shrink: (k) => brief([ownReason(k), fallsLine(k), k.deal?.what === 'left' && dealLine(k), k.smaller && reasonLine(k), ...reasonsFor(k), (k.profit?.change ?? 0) <= -3 && costLine(k), k.profitWhy?.down && profitReason(k), profitLine(k)]) || noReason(k),
  refocus: (k) => brief([moveLine(k), lowLine(k), netLine(k), ...reasonsFor(k)]) || 'It cuts in some places while sales hold up or grow.',
  merger: (k) => brief([k.merger!.signed ? `${k.merger!.date ? `It signed the agreement on ${shortDay(k.merger!.date)}, ${k.merger!.date.slice(0, 4)}` : 'The agreement is signed'}. We found no filing that says the merger is done.` : 'The plan pays for joining the two companies, by its own words.', moveLine(k), likeLine(k)?.replace(/ it (?:was(?= flat))?/, (t) => (t === ' it was' ? ', sales were' : ', sales ')), netLine(k, true), ...reasonsFor(k)]),
  deal: (k) => brief([dealLine(k), k.slowing && leftLately(k) && 'Growth before and after that day cannot be compared.']) || 'Its filing says that the deal is closed.',
  thin: (k) => brief([collapse(k), onceInProfit(k), ...costLines(k), ordersLine(k), netLine(k, true), dealTold(k) ?? (sharp(k) && closedWithin(k) ? dealLine(k, true) : null), k.kept === 'less' && (k.profit?.change ?? -9) > -3 ? profitLine(k) : null, noReason(k, true)]),
  profit: (k) => brief([lossLine(k), profitReason(k), ...(below(k) ? [netLine(k, true), dealTold(k)] : [costLine(k), dealTold(k), cutLine(k), slowLine(k), netLine(k) ?? profitLine(k, k.kept ? k.profit : mover(k))]), ...reasonsFor(k)]) || noReason(k, true),
  slow: (k) => brief([ownReason(k), dealTold(k), cutLine(k), ...reasonsFor(k), profitLine(k)]) || noReason(k),
  // The card has the day, so this line repeats its words.
  new_boss: (k, f) => brief([k.boss!.name ? sentencesOf(f.find((x) => x.successor?.name === k.boss!.name)?.detail ?? '')[0] || `${k.boss!.name} takes over${k.boss!.interim ? ' for now' : ''}.` : k.boss!.open ? 'What we read names no successor.' : null, lossLine(k), profitLine(k), slowLine(k), ...reasonsFor(k)]) || 'Open the filing for who takes over, and when.',
  loss: (k) => { const p = k.profit; return p && p.value < 0 ? brief([bothAmounts(p), k.net && (k.net.value > 0 || k.net.prior < 0 !== p.prior < 0 || Math.abs(k.net.value / p.value - 1) >= 0.1) && bothAmounts(k.net), p.value < p.prior && costLine(k), clearedLine(k)]) : 'New spending has to wait for, or lead to, a profit.'; },
  lag: (k) => brief([ownReason(k), dealTold(k), slowLine(k), lowLine(k), ...reasonsFor(k), cutLine(k), likeLine(k), netLine(k, true)]) || 'The figures show the gap, not the reason for it.',
  // What explains the headline comes first, then what no card shows, then the profit figure, which has a card.
  grow: (k) => brief([slowLine(k), paceLine(k), lowLine(k), cutLine(k), lossLine(k), visitsLine(k), ...ownWords(k), dealTold(k), ordersMoved(k) && ordersLine(k), fieldLine(k), k.kept === 'more' && !k.slowing && profitLine(k), netLine(k), ...reasonsFor(k), likeLine(k), profitLine(k) ?? netLine(k, true)]) || noReason(k),
  steady: (k) => brief([ownReason(k), paceLine(k), lowLine(k), k.deal?.what === 'left' && dealLine(k), boughtLine(k), slowLine(k), ...reasonsFor(k), cutLine(k), likeLine(k)]) || (quiet(k) ? 'Sales and profit moved little on a year earlier.' : noReason(k)),
  public_money: (k) => ((k.publicMove ?? 0) < 0 ? 'It was awarded less government work than the year before.' : 'Public records show what it was awarded, not what else it earns.'),
  record: () => 'This shows what it is working on, not what it will spend.',
};
/** What each part did is only open when the page shows the parts. */
export const partsShown = (k: Known) => !!k.parts && splitFits(k) && (!!k.parts.own || partsLine(k.parts) !== null);
/** What is still open once the sentences above have been read. A reason that did not fit there is not mentioned. */
function openCause(k: Known, reading: string): string {
  const told = toldWhy({ ...k, profitWhy: null }, reading);
  const part = splitFits(k) ? leadPart(k.parts) : null;
  if (k.joined) return `how much of the growth ${k.joined} brought.`;
  if (mostlyBought(k)) return 'whether its own growth will last.';
  if (told && (k.drivers.price || k.drivers.volume)) return k.drivers.price && k.drivers.volume ? 'whether both price and volume will keep rising.' : k.drivers.price ? 'whether it also sells more.' : 'whether the higher volume will last.';
  if (k.traffic) return moreVisits(k) ? 'whether the higher number of visits will last.' : 'whether visits will grow again.';
  if (k.commodity) return 'how much of this is the market price of what it sells.';
  if (told || (k.reason && reading.includes(k.reason.text))) return 'how long this can last.';
  if (part) return `whether the growth in ${part} will last.`;
  if (partsShown(k)) return 'why each part moved the way it did.';
  return !priceOrVolumeKnown(k) && ['goods', 'shop', 'other'].includes(k.trade ?? '') ? 'whether the growth comes from more customers or higher prices.' : 'how long this growth will last.';
}
const shareOpen = (c: Cost) => `why ${midSentence(c.name)} ${c.now > c.before ? 'takes a larger' : 'takes a smaller'} share of sales.`;
export const LOSS_OPEN = { turned: 'What turned its profit into a loss', leapt: 'What made the loss so much larger in one quarter', small: 'What the loss came from' };
const UNKNOWN: Record<Diagnosis, (k: Known, reading: string) => string> = {
  trouble: () => 'how long it will take, and what it will cost.',
  new_owner: () => 'what the new owner wants to change.',
  recount: (k, reading) => (elsewhere(k) && k.reason && reading.includes(k.reason.text) ? 'how much of the growth each of these brought.' : elsewhere(k) ? `whether the rest came from ${[/without (\w+)$/.exec(k.like!.words)?.[1], 'openings'].filter(Boolean).join(', ')}, something it bought or other sales.` : partsShown(k) ? 'why each part moved the way it did.' : 'how each part of the business did.'),
  new_sites: () => 'whether the older locations are losing customers to the new ones.',
  shrink_plan: () => 'which teams and suppliers are affected.',
  shrink: (k) => (k.where || k.reason ? 'what it will do about it, and by when.' : k.trade === 'money' ? 'whether it came from the business itself or from other items, such as investments.' : 'which part of the business it came from.'),
  refocus: (k) => (k.plan?.moves ? 'which teams lose money and which ones gain it.' : k.plan?.savings ? 'what it will do with the money it saves.' : 'whether it saves this money or spends it somewhere else.'),
  merger: () => 'what the merger will change for its teams, sites and suppliers.',
  deal: (k) => (k.deal?.what === 'left' ? 'what it plans for the parts it kept.' : 'which systems, sites and suppliers will be kept.'),
  thin: (k) => (k.profitWhy?.down ? 'how long this will hold profit down.' : k.costWhy || k.costs !== null ? 'whether these costs will keep rising.' : k.cost ? shareOpen(k.cost) : k.profit?.kind === 'pretax_profit' ? 'whether it came from the business itself or from other items, such as investments.' : k.profit && k.profit.value < k.profit.prior ? `why ${LABEL[k.profit.kind]} fell${k.profit.clean ? ' without the one-time gain' : ''}.` : 'why profit did not keep up with sales.'),
  profit: (k) => (k.profitWhy ? 'whether this comes again next quarter.' : below(k) ? 'which item after ' + LABEL[k.profit!.kind] + ' moved the final result.' : k.cost ? shareOpen(k.cost) : 'why profit moved so much more than sales.'),
  slow: () => 'whether growth will slow further.',
  new_boss: (k) => (k.boss?.arrives && k.boss.interim ? 'who gets the job for good, and what will change.' : k.boss?.open ? 'who takes over, and what will change.' : k.boss?.arrives ? 'what the new person wants to change.' : 'what the next one wants to change.'),
  loss: (k) => (lossKind(k) ? `${midSentence(LOSS_OPEN[lossKind(k)!])}.` : 'how long it can go on like this.'),
  lag: () => 'why others in its field grew faster.',
  grow: openCause,
  steady: (k) => (k.cutting ? 'which teams the job cuts touch.' : 'what it plans next beyond what it had to publish.'),
  public_money: () => 'how much this matters next to its total income.',
  record: () => 'its sales, profit and plans. We found no company filings under this name.',
};

/** One thing that would back the reading and one that would turn it, each with a date when there is one. */
function signsOf(id: Diagnosis, k: Known, /** What the page has said by then. */ said: string): Sign[] {
  const results = k.nextAbout ? `Next results around ${k.nextAbout}` : 'When the next results come out';
  const two = (yes: string, no: string): Sign[] => [{ text: `${results}. ${yes}`, date: k.next }, { text: no, date: null }];
  /** What the company itself expects is a better yardstick than what happened last time. */
  const forecast = k.forecast ? `Compare them with its own forecast, ${k.forecastMoved ? `which it has ${k.forecastMoved}` : 'quoted on this page'}.` : null;
  const p = k.profit ?? k.lastProfit;
  const fell = (x: Result | null) => !!x && x.value < x.prior;
  // The quarter to come made a loss a year ago, so it does not compare with this one.
  const lossNext = p?.kind === 'operating_profit' && p.value > 0 && k.sales?.end && (about(k.history.margin, k.sales.end, 274, 25)?.value ?? 0) < 0 ? 'That quarter made an operating loss a year ago, so compare the two.' : null;
  const cost = k.cost && midSentence(k.cost.name);
  const label = LABEL[(id === 'profit' ? subject(k) : p ?? k.net)?.kind ?? 'operating_profit'];
  const once = 'The same item comes again. Then it was no one-time matter.';
  switch (id) {
    case 'shrink_plan':
      if (k.plan?.site) return two('Look for what the plan has cost so far.', 'A buyer for the site, or a new date for its end.');
      return two(forecast ?? (k.sales ? 'See whether the fall gets smaller or bigger.' : 'Look for what the plan has cost so far.'), 'A filing that adds to the plan’s cost.');
    case 'shrink': return two(forecast ?? 'See whether the fall gets smaller or bigger.', k.smaller ? 'Sales still fall once the closures and sales of businesses are a year old.' : 'A filing about closures or job cuts. That would show its answer is to cut cost.');
    case 'refocus': return k.plan?.moves ? two('Look for what the savings are being spent on.', 'Sales start to fall. Then this is saving money, not moving it.') : two('See whether sales and profit hold up after the cuts.', 'It names what gets the money. Then it is not only saving.');
    case 'merger': return k.merger!.signed ? [{ text: 'A filing that says the merger is done, or called off.', date: null }, { text: 'New terms, or a later date. Then the merger is not going to plan.', date: null }] : two('Look for what the plan has cost so far.', 'A filing that adds to the plan’s cost.');
    case 'thin': return two(lossNext ?? (k.collapsed ? 'See whether profit is back near its old level.' : k.profit?.clean && !k.cleanProfit ? `See whether ${label} grows without a one-time gain.` : fell(k.profit) ? `See whether ${label} falls again.` : `See whether ${label} still grows more slowly than sales.`), k.profitWhy?.once ? once : cost ? `Sales grow faster than ${cost}. Then the squeeze is easing.` : fell(k.profit) && !k.profitWhy && !k.costWhy ? `A filing that says why ${label} fell${k.profit!.clean ? ' without the one-time gain' : ''}.` : `${cap(label)} grows faster than sales. Then it is catching up.`);
    case 'profit': return two(forecast ?? lossNext ?? ((subject(k)?.change ?? 0) < 0 ? `See whether ${label} falls again.` : `See whether ${label} holds at this level.`), k.profitWhy?.once ? once : k.profitWhy ? (/,| and /.test(k.profitWhy.text) ? 'One of the reasons it gives falls away. Then part of the move goes with it.' : 'The reason it gives falls away. Then the move goes with it.') : below(k) ? `${cap(LABEL[k.profit!.kind])} moves as much as net profit. Then it is the business itself.` : cost && k.cost!.now < k.cost!.before ? `${k.cost!.name} takes a larger share of sales again. Then the gain is gone.` : `${cap(label)} goes back to where it was a year ago. Then the move did not last.`);
    case 'slow': return two(forecast ?? `Growth below ${pct(k.sales!.change)} would mean it is still slowing.`, 'A new cut in spending. That would show it expects less growth.');
    case 'lag': return two('If it grows as fast as its field, the gap is closing.', 'Its field slows down too. Then the gap closes without a change on its side.');
    case 'grow': return two(forecast ?? (k.slowing ? `Growth below ${pct(k.sales!.change)} would mean it is still slowing.` : `See whether growth is above or below ${pct(k.sales!.change)}.`),
      p && p.value < 0 ? 'A plan to cut costs in spite of growth. Then the money is going somewhere else.' : fell(p) ? `${cap(LABEL[p!.kind])} falls again${k.lastProfit ? `. In its last full report it fell ${pct(p!.change ?? 0)}` : ' while sales grow'}.` : fell(k.net) && k.net!.prior <= (k.profit?.prior ?? Infinity) && /\bnet profit[^.]* fell\b/i.test(said) ? 'Net profit falls again. Then growth is not reaching the bottom line.' : `${p ? cap(LABEL[p.kind]) : 'Profit'} falls while sales grow. Then the growth costs more than it brings.`);
    case 'recount':
      // The next quarter has no extra week to take out, so its total is the figure to look at.
      if (k.like?.how === 'week') return two(k.like.change >= 1 ? `See whether sales grow near ${pct(k.like.change)}, the rate per day this time.` : 'See whether sales grow when the weeks are the same.', k.like.change >= 1 ? 'Growth falls far below that rate. Then this was a good quarter, not a pace.' : 'Sales fall again. Then the length of the quarter hid nothing.');
      if (elsewhere(k)) return two('Compare the figure for existing locations again, not the total.', 'Sales at existing locations start to fall. Then the total hides a weaker business.');
      return two(`Compare the figure ${k.like?.words.replace(/^at /, 'for ') ?? 'without the change'} again, not the total.`, (k.like?.change ?? 1) < 0 ? 'That figure falls faster. Then the business itself is getting weaker.' : k.sales!.change < 0 ? 'That figure falls too. Then the change in what is counted is not the whole story.' : k.counted ? 'That figure starts to fall. Then only the change holds the total up.' : k.like && k.like.change > k.sales!.change ? 'That figure starts to fall. Then the business itself is getting weaker.' : 'That figure starts to fall. Then the total hides a weaker business.');
    case 'new_sites': return two('Compare the figure for existing locations again, not the total.', 'Sales at existing locations start to fall. Then new openings hide a weaker business.');
    case 'new_boss': {
      const b = k.boss!;
      // A second departure is a sign only as long as there is none.
      const more: Sign = b.others ? { text: b.from ? 'The last day moves. Then the handover is not going to plan.' : 'Someone is named only for now. Then the search goes on.', date: null } : { text: 'More departures in the same team. Then the change is bigger than one job.', date: null };
      if (!b.arrives) return [{ text: b.open ? 'A filing that names who takes over.' : 'A filing that says when the next one starts.', date: null }, more];
      if (b.interim) return [{ text: 'A filing that names who gets the job for good.', date: null }, b.others ? { text: 'A new plan or new targets before that. Then the interim one sets the direction already.', date: null } : more];
      return b.pending ? [{ text: 'A filing with the start date. Until then the old plans stand.', date: null }, { text: 'Somebody else is named. Then the handover is not going to plan.', date: null }] : b.from ? [{ text: `The new ${b.role} starts, planned for ${b.from}.`, date: b.date }, { text: 'The start date moves or somebody else is named. Then the handover is not going to plan.', date: null }] : two(`Listen for what the new ${b.role} puts first.`, b.others ? 'A new plan or new targets. Those would be the first sign of a new direction.' : more.text);
    }
    case 'loss': return two('See whether the loss got smaller or bigger.', lossKind(k) ? 'The next loss is as large. Then this was not one odd quarter.' : 'New borrowing or a sale of part of the business.');
    case 'deal': if (k.deal?.what === 'left') return two('See how sales did without the part that left.', 'Another part is sold or split off. Then this was not the only one.');
    // falls through
    case 'trouble': case 'new_owner': return two('Look for the cost and the timetable.', 'A new filing with the SEC. Check this page again when there is one.');
    case 'steady': return two(forecast ?? 'See whether sales or profit move more than this time.', 'An announcement between results. Those come without warning.');
    case 'public_money': return k.publicMove !== null && k.publicMove < 0
      ? [{ text: 'A new contract or grant from the same agency. Then the fall was a matter of timing.', date: null }, { text: 'The next yearly total falls again. Then it is a trend.', date: null }]
      : [k.publicMove === null || k.publicMove >= 50 ? { text: 'One large award explains it all. Then it is a single project, not a trend.', date: null } : { text: 'The next yearly total rises again. Then it is a trend.', date: null }, { text: 'The agency’s budget is cut. Then this money is at risk.', date: null }];
    case 'record': return [{ text: 'A government contract, a grant or a funding round. That would show money, not only activity.', date: null }];
  }
}

/** Counts who says it and how old it is, then says whose reading it is. It never says how likely something is. */
function sureOf(id: Diagnosis, k: Known, facts: Fact[], now: number, c: Ctx): Sure {
  const reading = keep(id === 'record' && facts[0]?.kind === 'staffing' ? 'Outside firms planned to put IT people there, so it may buy this kind of help.' : withProfit(id, k, READING[id](k, facts)), k, { ...c, at: 'summary' }) ?? noReason(k);
  const filed = (f: Fact) => /^(?:SEC filing|Results release)$/.test(f.source);
  // The figures are its own. A public record from today does not make them newer.
  const [own, others] = [facts.filter(filed), [...new Set(facts.filter((f) => !filed(f)).map((f) => f.source))]];
  const newest = Math.max(0, ...(own.length ? own : facts).map((f) => Date.parse(f.published ?? f.date ?? '')).filter(Number.isFinite));
  const records = others.length > (own.length ? 1 : 2) ? `${others.length}${own.length ? ' other' : ''} public records` : others.join(' and ');
  const old = !newest || (now - newest) / DAY > 200 || facts.some((f) => f.id === 'sales' && f.date !== null && (now - Date.parse(f.date)) / DAY > 200);
  const numbers: Grade = { word: old ? 'Fair' : 'Solid', why: `from ${own.length ? 'its own filings' : records}${newest ? `, the newest from ${monthYear(new Date(newest).toISOString())}` : ''}${own.length && others.length ? `${newest ? ', and from' : ' and'} ${records}` : ''}` };
  // Only a cause the reading above really quotes counts as told. Where it changed is no cause.
  const told = (id !== 'lag' && toldWhy(id === 'thin' || id === 'profit' ? { ...k, reason: null } : k, reading)) || (id === 'new_sites' && k.opened) || (id === 'thin' && (k.costs !== null || (!!k.costWhy && reading.includes(k.costWhy.text)))) || (id === 'recount' && !!k.like && k.like.how !== 'week') || (id === 'new_boss' && CONDUCT.test(facts.find((f) => f.kind === 'ceo' || f.kind === 'cfo')?.quote ?? ''));
  const thin = facts.length < 2 || id === 'record' || (['grow', 'shrink'].includes(id) && !told && k.kept === null && !ordersMatter(k) && !splitFits(k));
  // It explains its own sales. That others grew faster is our comparison.
  const gap = id === 'lag' && !!k.reason;
  const ours: Grade = told && !old ? { word: 'Solid', why: 'the company says so itself' }
    : { word: thin ? 'Thin' : 'Fair', why: told ? 'the company says so, on older figures' : gap ? 'the gap to its field is our comparison. The company explains only its own sales' : `we worked it out from ${facts.length === 1 ? 'one fact' : `${facts.length} facts`}${OUR_ARITHMETIC.test(reading) && !reading.includes('“') ? '. The company does not say it' : ''}` };
  const unknown = `We do not know ${UNKNOWN[id](k, reading)}`;
  return { numbers, ours, reading, unknown: broken(unknown, k, { ...c, at: 'unknown' }).length ? 'We do not know what it plans next.' : unknown };
}

/** The facts that carry the point, strongest first. Others stay further down. */
const CARRY: Partial<Record<Diagnosis, FactKind[]>> = {
  trouble: ['bankruptcy', 'accounts', 'cyber'], new_owner: ['control'],
  shrink_plan: ['restructuring'], refocus: ['restructuring'], merger: ['signed', 'restructuring'], new_boss: ['ceo', 'cfo'], deal: ['deal', 'asset_deal'], loss: ['loss'], thin: ['profit_thin', 'profit_down'], public_money: ['grants', 'agencies', 'contracts_up', 'contracts_down'],
};
const SHOWN = 3;
/** Three facts a reader sees. The chart stands in for one of them, so that one comes on top. */
function choose(id: Diagnosis, k: Known, facts: Fact[]): Fact[] {
  const carry = CARRY[id] ?? [];
  // The figure in the headline has its card, even when a gain dresses it up.
  const carries = (f: Fact) => carry.includes(f.kind) || (f.id === 'profit' && (id === 'thin' || id === 'profit')) || (f.id === 'net' && id === 'profit' && mover(k) === k.net);
  const yearly = k.sales?.value ? k.sales.value * (k.sales.period === 'quarter' ? 4 : 1) : null;
  const fits = (f: Fact) => announced(f) && f.kind !== 'board' && (f.points >= 3 || carries(f) || mustShow(f, k) || (f.kind === 'finance_role' && f.points >= 2 && !!k.plan))
    && !(f.kind === 'peers' && id === 'recount' && k.like?.how !== 'without')
    // One trial says nothing about a company that does not live from them.
    && !(f.kind === 'trials' && k.sales && !/drug|medical device/.test(k.peers?.group ?? '') && /\b1 clinical trial\b/.test(f.title))
    // What it asks Washington for says little about a company whose figures we have.
    && !(f.kind === 'lobbying' && k.sales)
    // Next to a listed company's sales, a grant of a few million is nothing, and neither is a contract below a hundredth of them.
    && !(f.kind === 'grants' && k.sales && (f.amount ?? 0) < 1e8) && !(f.kind === 'agencies' && yearly !== null && (f.amount ?? 0) < yearly / 100);
  // These are the news whatever sales did.
  const first = ['trouble', 'new_owner', 'deal', 'merger', 'new_boss'].includes(id);
  // A comparison fills a place that nothing about the company itself needs.
  const weight = (f: Fact) => (carries(f) ? (first ? 300 : 150) : f.id === 'sales' ? 200 : mustShow(f, k) ? 100 : f.kind === 'peers' ? (['lag', 'shrink'].includes(id) && (behind(k) || farBehind(k)) ? 90 : id === 'grow' && ahead(k) ? 90 : -50) : f.kind === 'restructuring' || f.kind === 'signed' ? 10 : 0) + f.points;
  const ranked = facts.filter(fits).sort((a, b) => weight(b) - weight(a));
  // Two filings on the same job say it once, and next to a new chief nobody else's move is needed.
  const job = (f: Fact) => (f.kind === 'ceo' || f.kind === 'cfo' || f.kind === 'executive' ? f.kind : null);
  const told = (f: Fact) => k.boss !== null && job(f) === (k.boss.role === 'chief executive' ? 'ceo' : 'cfo') && k.boss.how === 'forced' && !CONDUCT.test(f.quote ?? '') && ranked.some((x) => x.kind === f.kind && CONDUCT.test(x.quote ?? ''));
  // The card on net profit tells what was sold.
  const twice = (f: Fact) => f.kind === 'deal' && id !== 'deal' && ranked.some((x) => x.kind === 'restructuring') && f.url === k.deal?.url && !!k.deal.name && ranked.some((x) => x.id === 'net');
  const list = ranked.filter((f, i) => !told(f) && !twice(f) && !(job(f) && ranked.some((x, j) => j < i && !told(x) && job(x) && (job(x) === job(f) || job(f) === 'executive'))));
  // A page with room says how profit did, even when it did little.
  const profit = facts.find((f) => f.id === 'profit');
  if (profit && (k.profit ?? k.lastProfit) && !list.includes(profit) && list.length < SHOWN) list.push(profit);
  const stands = chartOf(id, k, [...list, ...facts], '')?.stands;
  // A chart that is the comparison needs no card for it.
  const free = list.filter((f) => f.id !== stands);
  // The sales figure stays before a net profit that can be told in the summary, never before a net loss.
  const runs = (f: Fact) => f.kind === 'executive' && f.post?.left != null && /\bchief operating officer\b/i.test(f.post.office ?? '');
  const due = (f: Fact) => (carries(f) || runs(f) || (mustShow(f, k) && (f.id !== 'net' || netApart(k) === 'loss' || k.profit?.over)) ? 2 : Number(f.id === 'sales' || f.id === 'net'));
  const cards = [...free].sort((a, b) => due(b) - due(a)).slice(0, SHOWN);
  const chart = list.find((f) => f.id === stands);
  return list.filter((f) => cards.includes(f) || (f === chart && (cards.length < SHOWN || f.id === 'sales' || mustShow(f, k) || carries(f))));
}
export function pointOf(k: Known, all: Fact[], now: number): Point | null {
  const facts = all.map((f): Fact => (topJob(f) ? f : { ...f, kind: 'unread', points: 1, title: 'Filing on leadership, the board or pay' }));
  const id = diagnose(k, facts, now);
  const top = choose(id, k, facts);
  if (top.length === 0) return null;
  const c: Ctx = { id, facts: top, at: 'card' };
  const bought = facts.some((x) => x.kind === 'deal' && /acquisition|merger/i.test(`${x.title} ${x.quote}`) && ((x.quote && dealOf(x.quote, x.published ?? '', x.url)?.date) || x.date || '').slice(0, 10) <= (k.sales?.date ?? '9').slice(0, 10));
  const sure = sureOf(id, k, top, now, c);
  const shown = top.map((f) => {
    const so = keep(soOf(f, id, k, bought), k, c);
    // What the line above already says is not said again.
    const beside = f.id === 'profit' && so === netLine(k) && top.some((x) => x.id === 'net');
    const left = f.id === 'profit' && so ? sentencesOf(so).filter((s) => !sure.reading.includes(s)).join(' ') || null : so && sure.reading.includes(so) ? null : so;
    const card = { ...f, soWhat: beside ? null : left };
    if (f.id === 'profit' && k.profitWhy && (k.profitWhy.once || /mark-to-market/i.test(k.profitWhy.text)) && card.tone === 'good') card.tone = 'ask';
    if (f.kind === 'deal' && k.deal?.name && f.url === k.deal.url) card.title = k.deal.what === 'left' ? (k.deal.sold ? `Sold ${k.deal.name}` : `${k.deal.name} left the company`) : `Bought ${k.deal.name}`;
    if (f.id === 'profit' && id === 'loss' && heavyLoss(k)) card.tone = 'hard';
    if (f.id !== 'sales') return card;
    // Growth a year ago was that of a differently built company, and one earlier quarter does not make a trend.
    if (id === 'recount' && k.like && k.like.change < 1 && card.tone === 'good') card.tone = 'ask';
    card.detail = keep(id === 'recount' ? f.detail?.replace(/ (?:A year ago it was growing|The quarter before, it grew) .*$/, '') ?? null : f.detail, k, c);
    // A number in the headline has to be on the page, in the company's own words.
    return k.basis && (id === 'recount' || id === 'new_sites') ? { ...card, quote: k.basis.quote, url: k.basis.url, published: k.basis.date, source: 'Results release' } : card;
  });
  // Weak facts are not the point of a page. The caller says what was and was not read instead.
  const carry = CARRY[id];
  // Cents belong to dollars.
  const line = headline(id, k);
  const own = k.sales && k.sales.currency !== 'USD' ? line?.replace('keeps less of each dollar', 'keeps a smaller share of its sales').replace('keeps more of each dollar', 'keeps a larger share of its sales') ?? null : line;
  const lead = (list: Fact[]) => list.find((f) => f.lead && f.points >= 3 && (f.kind !== 'signed' || k.merger))?.lead ?? null;
  // Whoever takes the top job is a day to watch, whatever leads the page.
  const starts: Sign[] = id !== 'new_boss' && k.boss?.role === 'chief executive' && k.boss.arrives && !k.boss.interim && k.boss.date ? [{ text: `The new chief executive starts, planned for ${k.boss.from}.`, date: k.boss.date }] : [];
  // A borrowed headline has to be about the same subject as the rest of the page.
  const words = own && broken(own, k, { ...c, at: 'headline' }).length === 0 ? own : lead(carry && !k.sales ? top.filter((f) => carry.includes(f.kind)) : top);
  return words === null ? null : { id, headline: words, facts: shown, sure, signs: signsOf(id, k, [sure.reading, ...shown.flatMap((f) => [f.title, f.soWhat])].join('\n')).concat(starts).flatMap((s) => { const text = keep(s.text, k, { ...c, at: 'sign' }); return text ? [{ ...s, text }] : []; }) };
}

