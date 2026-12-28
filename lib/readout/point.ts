import type { EvidenceItem, Figure, HistoryPoint, OneOff, Parts, PublicRecord, RecordKind, RunRecord, Said } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { FactKind } from './brief-copy';
import { behind, ahead, broken, CONDUCT, type Ctx, keep, market, moreVisits, mustShow, netAgainst, ordersMatter, otherQuarter, quiet, slower, splitFits, toldWhy, topJob } from './claims';
import { allCauses, beforeCause, brief, type Deal, dealOf, firstCause, onceLine, partsLine, plus, PRICE, type Reason, reasonIn, risingCost, VOLUME, weakestPart } from './explain';
import { chartOf } from './exhibit';
import { DAY, grew, monthYear, pct, money, possessive, rise, shortDay } from './words';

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
  /** Growth comes from new locations, not from the ones it has. */
  | 'new_sites'
  | 'shrink_plan' | 'shrink'
  /** It grows and cuts at the same time, so money is being moved. */
  | 'refocus'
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
export interface Result { kind: 'operating_profit' | 'pretax_profit' | 'net_result'; value: number; prior: number; change: number | null; currency: string; /** A gain that came once is taken out. */ clean?: boolean }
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
  /** What the filing says happened, "resigned over conduct violations". */
  left: string | null;
}
/** What the records say, reduced to what the rules and the advice need. */
export interface Known {
  name: string;
  /** What it belongs to, for a division. */
  parent: string | null;
  sales: { change: number; when: string; date: string | null; end: string | null; value: number | null; prior: number | null; currency: string; /** Growth a year ago, unless the company was built differently then. */ yearAgo: number | null; /** Growth in the quarter before. */ before: number | null; period: 'quarter' | 'year' } | null;
  /** By quarter, the newest last. */
  history: { growth: HistoryPoint[]; margin: HistoryPoint[] };
  /** Growth is below the quarters before it and well below this earlier one. */
  slowing: { from: number; when: 'a year ago' | 'the quarter before' } | null;
  profit: Result | null; net: Result | null;
  /** More than half of the profit is gone while sales held up. No cost creeps up like that. */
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
  backlog: { value: number; change: number } | null;
  /** The cost that explains most of a lower margin, as a share of the same quarter's sales. */
  cost: { name: string; now: number; before: number } | null;
  /** How fast it says its costs grew, when that is at least 3 points faster than sales. */
  costs: number | null;
  costWhy: string | null;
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
  plan: { cost: string | null; savings: string | null; until: string | null; /** "Cologne Niehl plant", when the plan is about that one place. */ site: string | null; /** What the filing says happens there. */ act: string } | null;
  /** The plan comes on top of one before it. */
  earlierPlan: boolean;
  /** Its words for job cuts in the newest results. */
  cutting: string | null;
  /** Whether it keeps a smaller or larger share of what it sells as operating profit, unless a one-off explains it. */
  kept: 'less' | 'more' | null;
  peers: { own: number; median: number; weighted: number | null; of: number; group: string; date: string } | null;
  /** Its own growth in the comparison, and the quarter that covers. */
  compared: { own: number; until: string | null } | null;
  /** What it sells has a world market price, going by the field it is compared with. */
  commodity: boolean;
  boss: Boss | null;
  /** The next results, from the day they came out a year ago. */
  next: string | null;
  /** The same in words: "February 4", or "late January" when it reports on another calendar than a year ago. */
  nextAbout: string | null;
  /** It says refunds of import duties helped its margin. */
  refund: boolean;
  /** It has printed a forecast for sales. */
  forecast: boolean;
  /** How its public money moved on the year before, in percent. */
  publicMove: number | null;
}

/** Sentences may only come from the newest results or plan, never from an older one. */
const newestOf = (r: RunRecord, event: string) => r.evidence.filter((e) => e.event === event).sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0] as EvidenceItem | undefined;
export const said = (r: RunRecord, about: Said['about']): string | null => newestOf(r, about.startsWith('plan_') ? '2.05' : '2.02')?.said?.find((s) => s.about === about)?.text ?? null;
export const recordsOf = (r: RunRecord, kind: RecordKind): Array<EvidenceItem & { record: PublicRecord }> => r.evidence.filter((e): e is EvidenceItem & { record: PublicRecord } => e.record?.kind === kind);

const UP = 'increas\\w*|up|grew|grow\\w*|rose|ris\\w*|higher|gain\\w*|improv\\w*|expand\\w*';
const DOWN = 'decreas\\w*|down|declin\\w*|fell|fall\\w*|lower|drop\\w*|contract\\w*';
/** The first percentage in a sentence and its direction, or null when the words around it do not say. */
export function changeIn(text: string): number | null {
  const m = /(-|−|\()?(\d+(?:\.\d+)?)\s?(?:%|percent\b)/.exec(text);
  if (!m) return null;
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
/** The latest year a sentence names: "fiscal 2031". */
export function lastYear(text: string | null): string | null {
  const all = [...(text ?? '').matchAll(/\b(fiscal )?(?:year )?(20\d\d)\b/gi)].sort((a, b) => Number(b[2]) - Number(a[2]));
  return all[0] ? `${all[0][1] ? 'fiscal ' : ''}${all[0][2]}` : null;
}
/** The last day of a year named in a plan, when that is still ahead. A plan that ends within two months has no time left to sell into. */
export const stillAhead = (until: string | null, now: number) => (until && (Date.UTC(Number(until.slice(-4)), 11, 31) - now) / DAY > 60 ? until : null);
/** The growth figure a company gives next to the reported one, and in its own terms what is left out. */
export function likeOf(comparable: string | null, reason: string | null): Known['like'] {
  const of = (change: number | null, how: 'underlying' | 'existing' | 'without', words: string) => (change === null ? null : { change, how, words });
  // "14.5 percent on a reported basis and 7.0 percent on a comparable basis": the number next to the word counts.
  const basis = (t: string | null) => { const m = new RegExp(`([^.;]*?)(\\d+(?:\\.\\d+)?)\\s?(?:%|percent) (?:on an? )?(?:organic|comparable|constant[- ]currency|pro forma|underlying) basis`, 'i').exec(t ?? ''); return m && of(new RegExp(`\\b(?:${DOWN})\\b`, 'i').test(m[1]) ? -Number(m[2]) : Number(m[2]), 'underlying', 'without deals and currency'); };
  if (basis(comparable) ?? basis(reason)) return basis(comparable) ?? basis(reason);
  if (comparable) {
    // Revenue per visit or per patient is not sales.
    if (/\bper [a-z]+ (?:admission|visit|day)|\bper equivalent/i.test(comparable)) return null;
    if (/pro forma|as if /i.test(comparable)) return of(/consistent with|in line with|\bflat\b|unchanged/i.test(comparable) ? 0 : changeIn(comparable.replace(/20\d\d/g, '')), 'underlying', 'without the parts that left');
    const except = /^excluding (?:the )?(.+?), (?:[\w-]+ ){0,4}(?:sales|revenues?) (.*)/i.exec(comparable);
    if (except && /foreign exchange|currenc/i.test(except[1])) return of(changeIn(except[2]), 'underlying', 'without currency');
    if (except && /^\p{Ll}/u.test(except[1])) { const items = except[1].replace(/^contributions? from /, '').split(/, (?:and )?| and /); return of(changeIn(except[2]), 'without', `without ${items.length > 2 ? `${items[0]} and other items` : items.join(' and ')}`); }
    if (/organic|constant.currenc/i.test(comparable)) {
      const at = /(?:organic|constant.currenc)[^.;]{0,40}?\d+(?:\.\d+)?\s?(?:%|percent)/i.exec(comparable)?.[0];
      return of(changeIn(at ?? '') ?? changeIn(comparable), 'underlying', 'without deals and currency');
    }
    if (!/^excluding/i.test(comparable) && /\bcomparable|\bcomp (?:sales|store)|same[- ](?:store|restaurant|property)|identical|like-for-like|existing/i.test(comparable)) return of(changeIn(comparable), 'existing', 'at existing locations');
    const left = /^excluding (?:contributions? from |sales of |the impact of )?((?:[A-Z][\w®™-]*|and|,|the)(?:\s(?:[A-Z][\w®™-]*|and))*)(?=,)/i.exec(comparable)?.[1];
    return left && left.split(' ').length <= 5 && /[A-Z]/.test(left) ? of(changeIn(comparable.slice(comparable.indexOf(left) + left.length)), 'without', `without ${left}`) : null;
  }
  const grown = /organic (?:[\w-]+ ){0,3}growth of (\d+(?:\.\d+)?)\s?(?:%|percent)/i.exec(reason ?? '');
  if (grown) return of(Number(grown[1]), 'underlying', 'without deals and currency');
  const organic = /((?:up|down|grew|rose|fell|increased|decreased|declined)\b[^.;]{0,60}?)(\d+(?:\.\d+)?)\s?(?:%|percent)\s+(?:on an )?organic/i.exec(reason ?? '');
  const within = /(?:due to|driven by|reflect(?:s|ing)|includ(?:es|ing))[^.;]{0,40}?(\d+(?:\.\d+)?)\s?(?:%|percent)\s+(?:in |of )?organic/i.exec(reason ?? '');
  if (!organic && within) return of(Number(within[1]) * (/(?:declin|decreas)/i.test(within[0]) ? -1 : 1), 'underlying', 'without deals and currency');
  return organic ? of(changeIn(`${/(?:down|fell|decreased|declined)[^\d]*$/i.test(organic[1]) ? 'down' : 'up'} ${organic[2]}%`), 'underlying', 'without deals and currency') : null;
}
const ONE_OFF = /impairment|FAS\/CAS|pension|goodwill|restructuring|mark-to-market|litigation|settlement|divest|gain (?:on|from)|loss on|(?:prior|last|previous)[- ]year[^.]{0,60}includ[^.]{0,80}(?:expense|charge)|charge|write-?down/i;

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
const DATE = '(?:January|February|March|April|May|June|July|August|September|October|November|December) \\d{1,2}, 20\\d\\d';
/** When somebody new takes over: a day or a quarter still ahead, or only that it will happen. */
export function handover(quote: string, now: number, published: string | null = null): { from: string | null; date: string | null; pending: boolean; near: boolean } {
  const days = [...quote.matchAll(new RegExp(DATE, 'g'))].map((m) => Date.parse(`${m[0]} UTC`)).sort((a, b) => a - b);
  const ahead = days.find((d) => d > now);
  if (ahead) { const date = new Date(ahead).toISOString().slice(0, 10); return { from: shortDay(date), date, pending: false, near: (ahead - now) / DAY <= NEAR }; }
  const m = /following (?:(?:the|its|our|announcement|release|publication|of|Company’s|Firm’s) )*(first|second|third|fourth)[- ]quarter (?:of )?(20\d\d) (?:financial )?(?:earnings|results|report)/i.exec(quote);
  if (m) {
    const quarter = ['first', 'second', 'third', 'fourth'].indexOf(m[1].toLowerCase());
    // Results are out within about ten weeks of the quarter's end.
    const end = Date.UTC(Number(m[2]), quarter * 3 + 3, 0);
    if (end + 75 * DAY > now) return { from: `its ${m[1].toLowerCase()} quarter ${m[2]} results`, date: null, pending: false, near: (end - now) / DAY <= NEAR - 14 };
    return { from: null, date: null, pending: false, near: (now - end - 75 * DAY) / DAY <= NEAR };
  }
  // "in early 2027", "mid-2027": no day, but more than nothing.
  const loose = /\b(early|mid|late)[- ](?:in )?(20\d\d)/i.exec(quote);
  if (loose) {
    const start = Date.UTC(Number(loose[2]), { early: 0, mid: 5, late: 9 }[loose[1].toLowerCase() as 'early' | 'mid' | 'late'], 1);
    if (start + 60 * DAY > now) return { from: `${loose[1].toLowerCase()} ${loose[2]}`, date: null, pending: false, near: (start - now) / DAY <= NEAR };
  }
  const started = new RegExp(`(?:effective|begin\\w*|start\\w*|assum\\w*)[^.;]{0,60}${DATE}`, 'i').test(quote);
  const latest = Math.max(days.at(-1) ?? 0, started ? 0 : Date.parse(published ?? '') || 0);
  return { from: null, date: null, near: (now - latest) / DAY <= NEAR, pending: !started && /\bwill (?:\w+ )?(?:succeed|step down|retire|become|depart|leave|transition|serve|assume|join)|\bbegins employment|\bto succeed\b/i.test(quote) };
}

/** What the filing says happened to whoever had the job, in its own terms and no further. */
export function leftAs(quote: string, now: number): string | null {
  const text = quote.replace(/(?:Company|Firm)[’']s/g, 'its');
  if (/\b(?:died|passed away)\b/i.test(text)) return 'has died';
  const verb = /\b(?:terminated|dismissed|ousted)\b/i.test(text) ? 'was dismissed' : /\bremoved\b/i.test(text) ? 'was removed' : /\bresign/i.test(text) ? 'resigned' : /\bstep(?:s|ped|ping)? (?:down|aside)/i.test(text) ? 'stepped down' : /\bretir/i.test(text) ? 'retired' : null;
  if (!verb) return null;
  const { from, pending } = handover(quote, now);
  if (from || pending) return `${({ resigned: 'is resigning', 'stepped down': 'is stepping down', retired: 'is retiring' } as Record<string, string>)[verb] ?? verb}`;
  return `${verb}${CONDUCT.test(text) ? ' over conduct violations' : /effective immediately|immediate effect/i.test(text) ? ' with immediate effect' : ''}`;
}
const ARRIVES = /\b(?:appoint|elect|succeed|named|will (?:become|begin)|begins employment|new (?:chief|CEO|CFO))/i;
/** The first thing it names, whole: "acquisition and divestiture-related charges". */
const onceOnly = (text: string | null) => ONE_OFF.test(firstCause(text)) || ONE_OFF.test(allCauses(text).split(/,|;/)[0]);
function bossOf(facts: Fact[], now: number): Boss | null {
  const of = (kind: FactKind) => {
    const all = facts.filter((f) => f.kind === kind && topJob(f));
    // Two filings on one departure: the one that says how it came about tells more.
    return all.find((f) => f.how === 'forced' || CONDUCT.test(f.quote ?? '')) ?? all.find((f) => f.how === 'sudden') ?? all[0];
  };
  const [ceo, cfo] = [of('ceo'), of('cfo')];
  const f = ceo ?? cfo;
  if (!f) return null;
  const quote = f.quote ?? '';
  const when = handover(quote, now, f.published);
  const filed = (now - Date.parse(f.published ?? f.date ?? '')) / DAY;
  const left = ARRIVES.test(quote.replace(/\bresign\w*|re-?elect\w*/gi, '')) && !/\b(?:terminated|removed|dismissed|resigned)\b/i.test(quote) ? null : leftAs(quote, now);
  return { role: f.kind === 'ceo' ? 'chief executive' : 'finance chief', ...when, near: when.near || (when.pending && filed <= 365), how: f.how ?? (CONDUCT.test(quote) && left ? 'forced' : null),
    arrives: !!f.successor || (left === null && ARRIVES.test(quote)), name: f.successor?.name ?? null, left };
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
/** Growth that jumps for four quarters and falls back is a business that was bought, coming into the comparison and leaving it. */
function stepped(growth: number[]): boolean {
  const up = growth.findIndex((v, i) => i > 0 && v - growth[i - 1] >= 20);
  const down = growth.reduce((at, v, i) => (i > 0 && growth[i - 1] - v >= 20 ? i : at), -1);
  return up > 0 && down - up >= 3 && down - up <= 5 && growth.slice(up, down).every((v) => v > growth[up - 1] + 15) && growth[down] < growth[up - 1] + 10;
}
/** Below the quarter before, below the ones in between, and well below where it was. */
function slowingOf(growth: number[], change: number, yearAgo: number | null, before: number | null): Known['slowing'] {
  if (before === null || change < 1 || change > before - 0.5) return null;
  const between = growth.slice(-4, -1);
  if (between.length && change > between.reduce((a, b) => a + b, 0) / between.length) return null;
  const well = (from: number | null) => from !== null && from - change >= 5 && change <= 0.8 * from;
  // One strong quarter in between is no pace that was lost.
  return well(yearAgo) ? { from: yearAgo!, when: 'a year ago' } : well(before) && well(growth.at(-3) ?? null) ? { from: before, when: 'the quarter before' } : null;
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
/** "including $470 million Informatica contribution" */
function contribution(quote: string | undefined): OneOff[] {
  const m = /including (?:an? |approximately |about )?\$([\d.,]+) (million|billion) (?:of |from )?([A-Z][\w’'-]+(?: [A-Z][\w’'-]+)?) contribution/.exec(quote ?? '');
  return m ? [{ what: 'bought', on: 'sales', amount: Number(m[1].replace(/,/g, '')) * (m[2] === 'billion' ? 1e9 : 1e6), name: m[3], text: m[0] }] : [];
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
  const [salesWords, profitWords, marginWords, costWords] = [told('sales_reason'), told('profit_reason'), told('margin_reason'), told('overheads')];
  const item = !fresh ? r.evidence.find((e) => e.figure?.kind === 'sales' && e.figure.end !== null) : undefined;
  const f = item?.figure;
  const same = (kind: string) => { const x = r.evidence.find((e) => e.figure?.kind === kind && e.figure.end)?.figure; return f?.end && x?.end && Math.abs(daysBetween(x.end, f.end)) <= 5 ? x : null; };
  const [profitNow, backlog] = [same('operating_profit'), same('backlog')];
  const result = resultOf(profitNow) ?? resultOf(same('pretax_profit'));
  const net = resultOf(same('net_result'));
  const parts = item?.parts ?? null;

  const growth = pointsOf(r, 'revenue_growth');
  const margin = pointsOf(r, 'operating_margin');
  const end = f?.end ?? null;
  const days = lengths(f, growth);
  const restated = !!f?.restated || stepped(growth.map((p) => p.value));
  const yearAgo = end && !restated ? about(growth, end, 365, 25)?.value ?? null : null;
  const before = fresh ? r.raw_signals.find((s) => s.signal_type === 'revenue_growth')?.raw_value ?? null : end ? about(growth, end, 91, 21)?.value ?? null : null;
  const lossThen = end ? [about(margin, end, 456, 25), about(margin, end, 365, 25), about(margin, end, 274, 25)] : [];

  const reason = reasonIn(salesWords, parts?.list.map((p) => p.name));
  const like0 = change === null ? null : days && f?.value && f.prior ? { change: (f.value / days[0] / (f.prior / days[1]) - 1) * 100, how: 'week' as const, words: days[0] > days[1] ? 'without the extra week' : 'with weeks compared one to one' } : covered ? likeOf(said(r, 'comparable'), salesWords) ?? likeOf(null, release?.quote ?? null) : null;
  // Equal to the reported figure, it adds nothing.
  const like = like0 && change !== null && Math.abs(like0.change - change) >= 0.05 ? like0 : null;
  const basis = like && like.how !== 'week' && (said(r, 'comparable') ?? salesWords ?? release?.quote);
  const cause = covered ? firstCause(salesWords) : '';
  const left = change !== null && change < 0 && (LEFT.test(cause) || (like?.words === 'without the parts that left' && LEFT.test(said(r, 'comparable') ?? '')));
  const counted: Known['counted'] = change === null ? null : days || WEEK.test(cause) ? 'week' : left ? 'left' : change > 0 && !LEFT.test(cause) && JOINED.test(cause) ? 'joined' : null;

  // What it says about its profit counts only when the sentence is about a move the figures show.
  const down = (text: string) => { const words = [...beforeCause(text).matchAll(new RegExp(`\\b(?:(${UP}|expand\\w*)|(${DOWN}))\\b`, 'gi'))].at(-1); return words ? !!words[2] : null; };
  const why = (text: string | null, what: string, fell: boolean | null): Known['profitWhy'] => {
    const x = reasonIn(text);
    const d = text && down(text);
    return !x || x.where || fell === null || (d !== null && d !== fell) || !text ? null : { ...x, what, down: fell, once: onceOnly(text) };
  };
  const profitChange = profitWords && !/\bloss(?:es)?\b/i.test(beforeCause(profitWords)) ? changeIn(profitWords) : null;
  const moved = result ? result.value - result.prior : profitChange;
  const marginFell = result && f?.value && f.prior ? result.value / f.value < result.prior / f.prior : marginWords ? down(marginWords) : null;
  const profitWhy = why(marginWords, /\bgross\b/i.test(marginWords ?? '') ? 'gross margin' : 'margin', marginFell) ?? why(profitWords, 'profit', moved === null ? null : moved < 0);
  const oneOff = [marginWords, profitWords].some((t) => onceOnly(t));

  // After a loss or an unusually weak quarter, any profit looks like progress.
  const refund = covered && /refund/i.test(marginWords ?? '');
  const fairBase = !refund && !oneOff && profit?.margins && profit.margins[1] > 0 && !profit.unusual && profitNow;
  const once = [...(item?.one_offs ?? []), ...(fresh || !covered || item?.one_offs?.some((o) => o.what === 'bought') ? [] : contribution(release?.quote))];
  const refunds = !fresh && covered && profitNow?.value ? (release?.one_offs ?? []).filter((o) => o.on === 'profit').reduce((n, o) => n + o.amount, 0) : 0;
  const base = refunds && profitNow?.prior && profitNow.prior > 0 ? release?.adjusted?.prior ?? profitNow.prior : null;
  const cleanProfit = refunds && base && profitNow!.value! > refunds ? { change: ((profitNow!.value! - refunds) / base - 1) * 100, how: `Without ${money(refunds, profitNow!.currency)} of duty refunds${release?.adjusted ? ' and last year’s one-time costs' : ''}` } : null;
  const cleanMargins: [number, number] | null = cleanProfit && f?.value && f.prior ? [((profitNow!.value! - refunds) / f.value) * 100, (base! / f.prior) * 100] : null;
  const margins = cleanMargins ?? (fairBase && !fresh ? profit!.margins! : null);
  const points = margins ? margins[0] - margins[1] : fresh && !oneOff && profitChange !== null && change !== null && Math.abs(profitChange) < 200 ? (profitChange - change) / 4 : 0;
  const collapsed = !!result && change !== null && change > -5 && result.prior > 0 && result.value < result.prior / 2;
  // A share that rose says little while less was left at the end.
  const netFell = !!net && net.value < net.prior && Math.abs(net.value - net.prior) >= 0.03 * Math.abs(net.prior);
  const opposite = margins !== null && change !== null && change >= 1 && (result?.change ?? 0) <= -3;
  const kept: Known['kept'] = collapsed ? null : points <= -1 || (opposite && points < 0) ? 'less' : points >= 1 && !netFell ? 'more' : null;
  const costs = costWords && /^(?:GAAP |total |our )?(?:non-?interest expenses?|(?:total |operating |total operating )expenses)/i.test(costWords) ? changeIn(costWords) : null;
  const outran = costs !== null && change !== null && costs - change >= 3;
  const costFigures = ([['research_cost', 'Research'], ['overhead_cost', 'Overhead']] as const).flatMap(([kind, label]) => { const x = same(kind); return x ? [{ name: label, figure: x }] : []; });

  const closed = r.evidence.filter((e) => e.event === '2.01' && e.quote && e.published_at && (now - Date.parse(e.published_at)) / DAY <= 370).sort((a, b) => b.published_at!.localeCompare(a.published_at!));
  const deals = closed.flatMap((e) => dealOf(e.quote!, e.published_at!, e.url) ?? []);
  const joined = once.find((o) => o.what === 'bought' && o.name);
  /** The announcement about this business and no other. */
  const closedFor = (who: string) => { const e = closed.find((x) => x.quote!.includes(who)); return e && { date: dealOf(e.quote!, e.published_at!, e.url)?.date ?? e.published_at!, url: e.url }; };
  // A gain on a sale names what was sold.
  const sold = /\b(?:sale|separation|dispos\w+|divestiture|spin-?off) of (?:the |its )?([A-Z][\w&’-]+(?: [A-Z][\w&’-]+){0,3})|[Gg]ain on (?:the )?([A-Z][\w&’-]+) (?:[Ss]eparation|[Ss]ale|[Dd]ivestiture)/.exec((profitNow ?? same('pretax_profit'))?.gain?.label ?? '')
    // So does the company's own figure without it: "to reflect the Lakes separation".
    ?? (left ? /\b(?:reflect|for|excluding) the ([A-Z][\w&’-]+(?: [A-Z][\w&’-]+){0,3}) (?:separation|sale|spin-?off|divestiture)/.exec(said(r, 'comparable') ?? '') : null);

  const planWords = [said(r, 'plan_what'), plan?.quote].filter(Boolean).join(' ');
  const act = /\bend\w* (?:\w+ ){0,2}production/i.test(planWords) ? 'ending production at' : 'closing';
  const site = /\bclos|\bcease|\bend\w* (?:\w+ ){0,2}production|shut/i.test(planWords) && !/company-wide|across the (?:company|organi[sz]ation)|workforce|headcount|positions/i.test(planWords)
    ? /\b(?:its|the|our) ((?:[A-Z][\w-]*,? ){1,4}(?:plant|facility|factory|site|distribution center))\b/.exec(planWords)?.[1] ?? null : null;
  // What a plan saves is not what it costs.
  const costOf = said(r, 'plan_cost');
  const planCost = costOf && !/\bsavings?\b|annualized (?:reduction|benefit)/i.test(costOf) ? amountIn(costOf) : null;

  const peers = recordsOf(r, 'peers')[0]?.record;
  const field = recordsOf(r, 'peers')[0]?.title ?? '';
  const dates = r.evidence.find((e) => e.results_dates)?.results_dates ?? [];
  // The fourth newest came out a year before the next one will. When that day has passed, it reports on another calendar now.
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const byYear = dates[3] && (now - Date.parse(dates[0])) / DAY < 120 ? iso(Date.parse(dates[3]) + 364 * DAY) : null;
  const next = byYear && Date.parse(byYear) > now ? byYear : null;
  const byQuarter = byYear && !next ? Date.parse(dates[0]) + 91 * DAY : null;
  const third = (ms: number) => { const d = new Date(ms); return `${d.getUTCDate() <= 10 ? 'early' : d.getUTCDate() <= 20 ? 'mid' : 'late'}${d.getUTCDate() > 10 && d.getUTCDate() <= 20 ? '-' : ' '}${d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })}`; };

  const named = placesOf(told('regions')) ?? placesOf(salesWords);
  const driverText = [reason && !reason.where ? reason.text : allCauses(salesWords), covered && like?.how === 'existing' ? said(r, 'comparable') : ''].join(' ');
  const cutting = covered ? /\b(?:headcount reductions?|job cuts|layoffs?|workforce reductions?|reduction in (?:headcount|force|workforce))\b/i.exec((release?.said ?? []).map((x) => x.text).join(' '))?.[0] ?? null : null;
  const publicMoney = facts.filter((x) => x.rung === 3 && ['grants', 'contracts_up', 'contracts_down', 'agencies'].includes(x.kind)).sort((a, b) => b.points - a.points)[0];
  return {
    name, parent: r.entity.parent ?? null,
    sales: change === null ? null : { change, when: sales!.when ?? 'last quarter', date: sales!.date, end, value: f?.value ?? null, prior: f?.prior ?? null, currency: f?.currency ?? 'USD', yearAgo, before: restated ? null : before, period: f?.period ?? 'quarter' },
    history: { growth, margin }, slowing: change === null || restated || days || fresh ? null : slowingOf(growth.map((p) => p.value), change, yearAgo, before),
    profit: result, net, collapsed, everProfit: margin.some((p) => p.value > 0) || (result?.prior ?? 0) > 0 || (result?.value ?? 0) > 0,
    oddYearAgo: (yearAgo ?? 0) <= -10 && !!lossThen[1] && lossThen[1].value < 0 && lossThen.every((p) => !p || p === lossThen[1] || p.value > 0),
    margins, parts, once, cleanProfit, kept,
    backlog: backlog?.value != null && backlog.change !== null ? { value: backlog.value, change: backlog.change } : null,
    cost: kept === 'less' && margins && f ? risingCost({ sales: f, margins, costs: costFigures }) : null, costs: outran ? costs : null, costWhy: outran ? reasonIn(costWords)?.text ?? null : null,
    traffic: covered ? release?.traffic ?? null : null, reason, profitWhy,
    credit: reason && !reason.where && reason.whole && reason.text.split(' ').length <= 8 && !/[$\d“”"]|\bour\b/i.test(reason.text) && reason.text.length >= 8 ? reason.text : null,
    drivers: { price: PRICE.test(driverText), volume: VOLUME.test(driverText) },
    release: { state: !release || !covered || release.opened === undefined ? 'unknown' : release.opened ? 'read' : 'unread', date: release?.published_at ?? null },
    // The newest that took part of the company away says most about its totals. Of the bought ones, the amount names the one that counts.
    deal: deals.find((d) => d.what === 'left') ?? (sold ? { what: 'left', name: sold[1] ?? sold[2], date: null, url: '' } : joined ? { what: 'bought', name: joined.name!, date: null, url: '', ...closedFor(joined.name!) } : deals[0] ?? null),
    rivals: peers?.value != null && change !== null && Math.abs(peers.value - change) < 1.5 ? { own: peers.value, list: (peers.names ?? []).flatMap((n) => (typeof n.value === 'number' ? [{ name: n.name, value: n.value }] : [])) } : null,
    like, basis: basis && release ? { quote: basis, url: release.url, date: release.published_at } : null, counted, days,
    smaller: covered && (LEFT.test(allCauses(salesWords)) || /\bclosures?\b/i.test(allCauses(salesWords))),
    where: change !== null && change < 0 ? named ?? weakestPart(parts) : null, whereSaid: named !== null,
    plan: plan ? { cost: planCost, savings: amountIn(said(r, 'plan_savings') ?? (planCost ? null : costOf)), until: stillAhead(lastYear(said(r, 'plan_when')), now), site, act } : null,
    earlierPlan: /\bin addition to (?:approximately |about )?\$[\d.,]+ (?:million|billion)|\bin addition to the [^.]{0,40}plan/i.test(['plan_cost', 'plan_what', 'plan_when'].map((a) => said(r, a as Said['about'])).join(' ')), cutting,
    peers: peers?.value != null && peers.prior !== null ? { own: peers.value, median: peers.prior, weighted: peers.weighted ?? null, of: peers.of ?? 0, group: /\bof \d+ other (.+?) (?:grew|fell|barely)\b/.exec(field)?.[1] ?? 'similar companies', date: peers.until ?? '' } : null,
    compared: peers?.value != null ? { own: peers.value, until: peers.until ?? null } : null, commodity: MARKET_PRICED.test(field) && !/utilit/i.test(field),
    boss: bossOf(facts, now),
    next, nextAbout: next ? shortDay(next) : byQuarter && byQuarter > now ? third(byQuarter) : null,
    refund, forecast: (release?.said ?? []).some((x) => x.about === 'outlook' && /(?:revenues?|sales)\b/i.test(x.text) && /\$|\d\s?(?:%|percent)/.test(x.text) && !/(?:%|percent) of (?:\w+ )?(?:revenues?|sales)|margin|operating income/i.test(x.text)), publicMove: publicMoney?.move ?? null,
  };
}

const TROUBLE = new Set<FactKind>(['bankruptcy', 'accounts', 'cyber']);
/** An incident is the news for two months. After that the filing is a dated card, because nothing says it still goes on. */
const lasting = (f: Fact, now: number) => TROUBLE.has(f.kind) && (f.kind !== 'cyber' || (now - Date.parse(f.date ?? '')) / DAY <= 60);
/** Half of the pace, on figures that compare. */
const halved = (k: Known) => !!k.slowing && k.sales!.change < k.slowing.from / 2;
/** The profit that moved most among those that can be compared. */
export const mover = (k: Known): Result | null => [k.profit, k.net].find((p) => p && (p.change === null || Math.abs(p.change) >= 10)) ?? null;
/** Sells more and earns less, or hardly more, by whichever profit it reports. */
const squeezed = (k: Known) => { const s = k.sales!; const p = k.profit?.change ?? null; return k.kept === 'less' || (k.costs !== null && k.kept !== 'more') || k.collapsed || (p !== null && s.change > -1 && (p <= -3 || (s.change >= 3 && p < s.change / 2))); };

export function diagnose(k: Known, facts: Fact[], now: number): Diagnosis {
  const has = (...kinds: FactKind[]) => facts.some((f) => kinds.includes(f.kind) && f.points >= 4);
  if (facts.some((f) => lasting(f, now))) return 'trouble';
  if (has('control')) return 'new_owner';
  const b = k.boss;
  if (b?.near && b.how === 'forced') return 'new_boss';
  const s = k.sales;
  const losing = has('loss');
  if (s) {
    const apart = k.like && Math.abs(k.like.change - s.change) >= Math.max(1.5, Math.abs(s.change) / 2);
    const worse = apart && k.like!.how === 'existing' && s.change > k.like!.change && !k.counted;
    if (worse && s.change >= 1) return 'new_sites';
    if (k.counted || (apart && !worse)) return 'recount';
    if (b?.near && b.how === 'sudden' && b.role === 'chief executive') return 'new_boss';
    if (s.change <= -1) return k.plan ? 'shrink_plan' : 'shrink';
    if (k.plan) return 'refocus';
  } else if (k.plan) return 'shrink_plan';
  // A loss that is new or growing is the news. One that has lasted and gets smaller is not.
  if (losing && !(k.profit && k.profit.prior < 0 && k.profit.value > k.profit.prior)) return 'loss';
  // A change that is far off, or long done, is a line on the page.
  if (b?.near) return 'new_boss';
  if (losing) return 'loss';
  // A purchase nobody could read about, or one from months ago, is a line on the page and not its point.
  if (facts.some((f) => f.kind === 'deal' && f.points >= 4 && f.quote && (now - Date.parse(f.date ?? '')) / DAY <= 90)) return 'deal';
  if (s) {
    if (squeezed(k)) return 'thin';
    // Next to a field that grew twice as much, growth is not the story.
    if (behind(k) && k.kept !== 'more' && (s.change < 5 ? !has('profit_up') : k.peers!.median >= 2 * s.change)) return 'lag';
    if (halved(k)) return 'slow';
    if (s.change >= 5) return 'grow';
    if (k.kept === 'more' || mover(k)) return 'profit';
    return 'steady';
  }
  // The subject of the page is the one that can lead it.
  const top = facts.filter((f) => f.rung && f.lead).sort((x, y) => y.points - x.points)[0];
  return top ? (CARRY.public_money!.includes(top.kind) ? 'public_money' : 'record') : facts.some((f) => f.rung === 3) ? 'public_money' : facts.some((f) => f.rung) ? 'record' : 'steady';
}

const LABEL: Record<Result['kind'], string> = { operating_profit: 'operating profit', pretax_profit: 'profit before tax', net_result: 'net profit' };
/** "operating profit fell 21%", or what happened when it crossed zero. */
function resultWords(p: Result): string {
  const label = LABEL[p.kind];
  const loss = { operating_profit: 'an operating loss', pretax_profit: 'a loss before tax', net_result: 'a net loss' }[p.kind];
  if (p.change === null) return p.value < 0 ? (p.prior < 0 ? `the ${loss.replace(/^an? /, '')} ${p.value > p.prior ? 'got smaller' : 'got bigger'}` : `it made ${loss}, against a profit a year earlier`) : `it made ${p.kind === 'operating_profit' ? 'an' : 'a'} ${label}, against a loss a year earlier`;
  return `${p.clean ? 'without a one-time gain, ' : ''}${label} ${Math.abs(p.change) < 0.5 ? 'was flat' : p.change < 0 ? `fell ${pct(p.change)}` : rise(p.change)}`;
}
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const amountWords = (p: Result) => (p.value > 0 && p.prior > 0 && Math.abs(p.change ?? 0) >= 0.5 ? ` from ${money(p.prior, p.currency)} to ${money(p.value, p.currency)}` : '');
/** How profit moved next to sales, when the two tell different stories. */
export function profitLine(k: Known, p: Result | null = k.profit ?? mover(k)): string | null {
  if (!p || !k.sales) return null;
  if (p.change === null) return `${cap(resultWords(p))}.`;
  if (Math.abs(p.change - k.sales.change) < 2 && Math.abs(p.change) < 10) return null;
  return `${cap(resultWords(p))}${p.clean ? '' : amountWords(p)}.`;
}
const netLine = (k: Known): string | null => (netAgainst(k) ? `${cap(resultWords(k.net!))}, although ${LABEL[k.profit!.kind]} ${k.profit!.value > k.profit!.prior ? 'rose' : 'fell'}.` : null);
/** Growth that has already lost pace says so wherever growth is told. */
export const slowLine = (k: Known): string | null => (k.slowing ? `Growth slowed to ${pct(k.sales!.change)}, from ${pct(k.slowing.from)} ${k.slowing.when}.` : null);
export const oddLine = (k: Known): string | null => (k.oddYearAgo ? 'A year ago was a weak quarter: sales had dropped and it made a loss.' : null);

/** One sentence that joins two facts. Null when the page has nothing to join, and the strongest fact speaks for itself. */
function headline(id: Diagnosis, k: Known): string | null {
  const n = k.name;
  const its = possessive(n);
  const s = k.sales;
  const p = k.profit;
  const cost = k.plan?.cost ?? null;
  const moved = s && `${s.change < 0 ? 'fall' : 'grow'} ${pct(s.change)}`;
  const while_ = s ? ` while its sales ${Math.abs(s.change) < 1 ? 'stand still' : moved}` : '';
  /** Said only when the figure is not from the last quarter. */
  const whenOld = s && s.when !== 'last quarter' ? ` ${s.when}` : '';
  const like = k.like && `${grew(k.like.change)} ${k.like.words}`;
  const did = s && (Math.abs(s.change) < 1 ? 'stood still' : grew(s.change));
  switch (id) {
    case 'recount':
      if (like) return `${its} revenue ${grew(s!.change)}, but ${k.like!.change * s!.change > 0 && Math.min(Math.abs(k.like!.change), Math.abs(s!.change)) >= 0.5 ? `${pct(k.like!.change)} ${k.like!.words}` : `it ${like}`}`;
      return k.counted === 'joined' ? `${n} ${grew(s!.change)}, mostly by buying another business` : k.counted === 'week' ? `${its} revenue ${grew(s!.change)}, in a quarter with another number of weeks` : `${its} revenue ${grew(s!.change)} because part of the business is no longer counted`;
    case 'new_sites': return `${n} ${grew(s!.change)}, but ${k.like!.change < 0.5 ? 'not' : `only ${pct(k.like!.change)}`} at the locations it already had`;
    case 'shrink_plan': return k.plan!.site ? `${n} is ${k.plan!.act} its ${k.plan!.site}${cost ? `, at a cost of ${cost}` : ''}` : !s ? (cost ? `${n} is spending ${cost} on a plan to restructure` : null) : `${n} is ${cost ? `spending ${cost} to restructure` : 'restructuring'}${while_}`;
    case 'refocus': return `${n} is cutting${cost ? ` at a cost of ${cost}` : ''}${while_}`;
    case 'shrink': {
      const fell = `${its} sales fell ${pct(s!.change)}${whenOld}`;
      if (p && k.kept !== 'less' && (p.change === null ? p.value < 0 : p.change < s!.change - 3)) return `${fell}, and ${resultWords(p)}`;
      return behind(k) && k.peers!.median > 0 ? `${fell} while its field grew ${pct(k.peers!.median)}` : market(k) && k.peers && k.peers.median < 0 ? `${fell}, and so did most of its field` : k.kept === 'less' ? `${fell}, and ${p ? LABEL[p.kind] : 'profit'} fell faster` : k.kept === 'more' ? `${fell}, yet it keeps more of what it sells` : null;
    }
    case 'thin': {
      if (k.costs !== null && k.kept !== 'less' && !((p?.change ?? 0) <= -3)) return `${its} costs grew ${pct(k.costs)} while its revenue ${grew(s!.change)}`;
      const rest = p && k.collapsed ? (p.value > 0 ? (p.value < p.prior / 10 ? `almost all of its ${LABEL[p.kind]} is gone` : resultWords(p)) : resultWords(p))
        : p?.change != null && p.change <= -3 ? resultWords(p) : k.kept === 'less' ? 'it keeps less of each dollar' : p?.change != null && p.change >= 0.5 ? `${LABEL[p.kind]} rose only ${pct(p.change)}` : p ? resultWords(p) : 'profit did not keep up';
      return `${its} sales ${did}${whenOld}, ${Math.abs(s!.change) < 1 ? 'and' : 'but'} ${rest}`;
    }
    case 'profit': {
      const m = mover(k);
      if (k.kept === 'more' && (Math.abs(s!.change) >= 1 || !m)) return `${its} sales ${did}${whenOld}, and it keeps more of each dollar`;
      return !m || m.change === null ? null : `${its} revenue ${grew(s!.change)}${whenOld}, ${m.change < 0 === s!.change < 0.5 ? 'and' : 'but'} ${resultWords(m)}`;
    }
    case 'slow': return `Growth at ${n} slowed to ${pct(s!.change)}, from ${pct(k.slowing!.from)} ${k.slowing!.when}`;
    case 'loss': return s ? `${n} is losing money${while_}` : null;
    case 'new_boss': {
      const b = k.boss!;
      if (b.left) return `${its} ${b.role} ${b.left}`;
      if (b.arrives && b.from) return b.date ? `${n} gets a new ${b.role} on ${b.from}` : `${n} is changing its ${b.role}`;
      return b.arrives && !b.pending ? `${n} has a new ${b.role}${while_}` : `${n} is changing its ${b.role}${while_}`;
    }
    case 'lag': return `${its} sales ${did}${whenOld} while its field grew ${pct(k.peers!.median)}`;
    case 'grow': return k.slowing ? null : ahead(k) ? `${n} is growing faster than its field: ${pct(s!.change)} against ${k.peers!.median < 0 ? '−' : ''}${pct(k.peers!.median)}` : k.kept === 'more' ? `${n} grew ${pct(s!.change)}${whenOld} and keeps more of each dollar` : null;
    default: return null;
  }
}

const reasonLine = (k: Known) => (!k.reason ? null : k.reason.where ? `It says where it changed: “${k.reason.text}”.` : `It puts the ${k.sales && k.sales.change < 0 ? 'fall' : 'growth'} down${k.reason.whole ? '' : ', among other things,'} to “${k.reason.text}”.`);
const profitReason = (k: Known) => { const w = k.profitWhy; return w ? `It puts the ${w.down ? 'lower' : 'higher'} ${w.what} down${w.whole ? '' : ', among other things,'} to “${w.text}”.` : null; };
/** What the company calls its own growth, when it is not the reported one. */
const likeLine = (k: Known) => (k.like && k.sales && Math.abs(k.like.change - k.sales.change) >= 1 ? `${cap(k.like.words)} it ${grew(k.like.change)}.` : null);

/** What a fact means for this company in particular. Nothing is said when the same line would fit any other. */
function soOf(f: Fact, id: Diagnosis, k: Known, bought: boolean): string | null {
  if (f.id === 'sales') {
    if (id === 'recount' && k.like?.how === 'week') return 'Take the difference in weeks out before you compare.';
    if (id === 'recount') return k.counted === 'left' ? 'Do not read the fall as customers leaving.' : k.counted === 'joined' ? 'Do not read the rise as customers buying more.' : k.counted === 'week' ? 'Take the difference in weeks out before you compare.' : k.like!.how === 'without' ? null : `Quote the ${grew(k.like!.change).replace(/^\w+ /, '')} figure, not the reported one, when you talk about demand.`;
    const once = k.sales?.value && k.sales.prior ? onceLine(k.once, k.sales.value, k.sales.prior, k.sales.currency, !!k.parts?.own) : null;
    if (once) return once;
    if (k.like?.how === 'existing' && f.change! <= -1 && k.like.change < f.change! - 1) return `At existing locations the fall was bigger: ${pct(k.like.change)}.`;
    if (likeLine(k) && id !== 'new_sites') return likeLine(k);
    // A place we picked from the split is on the chart already.
    if (k.where && k.whereSaid && f.change! < 0) return `The company itself points at ${k.where}.`;
    if (bought && f.change! >= 30) return 'Part of this may come from the business it bought.';
    return oddLine(k) ?? reasonLine(k);
  }
  if (f.kind === 'restructuring' && k.plan) {
    const { savings, until } = k.plan;
    if (k.earlierPlan) return 'This comes on top of an earlier plan, by the filing’s own words.';
    if (savings && until) return `Anything that helps reach ${savings.replace(/^about /, '')} of savings fits the plan. It runs to ${until}.`;
    if (until) return `Someone has to deliver this by ${until}.`;
  }
  if (f.id === 'profit') {
    if (k.cleanProfit) return `${k.cleanProfit.how}, profit ${Math.abs(k.cleanProfit.change) < 0.5 ? 'was flat' : `${k.cleanProfit.change < 0 ? 'fell' : 'rose'} about ${pct(k.cleanProfit.change)}`} (our arithmetic).`;
    if (k.refund) return f.tone === 'hard' ? 'Without refunds of import duties the fall would be larger.' : 'Part of this comes from refunds of import duties, by its own account.';
    return (k.profit?.clean ? f.soWhat : null) ?? profitReason(k) ?? netLine(k) ?? f.soWhat;
  }
  if (f.kind === 'peers') {
    if (otherQuarter(k)) return 'This compares a different quarter, the last one most of them have reported.';
    return behind(k) ? 'Most of its field grew faster, so the market does not explain the gap.' : market(k) ? 'Most of this is the market, not the company.' : slower(k) ? 'It grew more slowly than its field.' : null;
  }
  if ((f.kind === 'ceo' || f.kind === 'cfo') && k.boss && (f.kind === 'ceo') === (k.boss.role === 'chief executive')) {
    const b = k.boss;
    if (b.name && !b.from) return `${b.name} takes over.`;
    return b.from && b.arrives ? `The current ${b.role} still decides until ${b.from}.` : b.pending ? 'We could not read when this happens.' : b.left && !b.arrives ? 'What we read names no successor.' : null;
  }
  return f.soWhat;
}

/** What the filings themselves say about the change in sales, best first. The split has a chart of its own. */
export function reasonsFor(k: Known): Array<string | null> {
  const { traffic: t, backlog: b } = k;
  const visits = t && Math.abs(t.visits) >= 0.5 ? `${t.visits > 0 ? 'More' : 'Fewer'} people came to ${k.name}: visits ${plus(t.visits)}, spend per visit ${plus(t.spend)}.` : t && Math.abs(t.spend) >= 0.5 ? `People spent ${t.spend > 0 ? 'more' : 'less'} per visit at ${k.name}: ${plus(t.spend)}, with visits ${plus(t.visits)}.` : null;
  const orders = ordersMatter(k) ? `Signed work still to be delivered is ${money(b!.value, k.sales!.currency)}, ${b!.change > 0 ? 'up' : 'down'} ${pct(b!.change)} in a year.` : null;
  const split = k.parts && splitFits(k) ? partsLine(k.parts) : null;
  const words = reasonLine(k);
  return [visits, k.reason?.where ? null : words, split && k.reason?.where ? `${split}.` : words, orders, !visits && !words && split ? `${split}.` : null];
}
/** Three different things: read without a reason, listed but not read, and not known which. */
const noReason = (k: Known) => profitReason(k) ?? (k.release.state === 'read' ? 'Its results release gives no reason that we could read.' : k.release.state === 'unread' && k.release.date ? `Its results came out on ${shortDay(k.release.date)}, but we could not read them.` : 'We could not read a reason for this from its filings.');
export const dealLine = (k: Known) => {
  const d = k.deal;
  // What came or went after the quarter does not explain it.
  if (!d || (d.date && k.sales?.date && d.date.slice(0, 10) > k.sales.date.slice(0, 10))) return null;
  const on = d.date ? `on ${shortDay(d.date)}, ${d.date.slice(0, 4)}` : 'in the past year';
  return d.what === 'left' ? `${d.name ?? 'Part of the business'} left the company ${on}.` : `It bought ${d.name ?? 'another business'} ${on}.`;
};
/** Its own words first, then a cost that is large enough, then only the amounts. */
const costLines = (k: Known): Array<string | null> => [
  k.costs !== null ? (k.costWhy ? `It says costs grew ${pct(k.costs)}, because of “${k.costWhy}”.` : `It says costs grew ${pct(k.costs)}.`) : null,
  k.profitWhy?.down ? profitReason(k) : null,
  k.cost ? `${k.cost.name} rose from ${k.cost.before.toFixed(1)}% to ${k.cost.now.toFixed(1)}% of sales in a year.` : null,
];
const collapse = (k: Known) => (k.collapsed ? `${cap(LABEL[k.profit!.kind])} was ${k.profit!.value < 0 ? `a loss of ${money(-k.profit!.value, k.profit!.currency)}` : money(k.profit!.value, k.profit!.currency)}, against ${money(k.profit!.prior, k.profit!.currency)} a year earlier. Check for a one-time charge.` : null);
const filedOn = (facts: Fact[], ...kinds: FactKind[]) => { const f = facts.find((x) => kinds.includes(x.kind)); return f?.date ? shortDay(f.date) : null; };

const READING: Record<Diagnosis, (k: Known, facts: Fact[]) => string> = {
  trouble: (_k, f) => `It reported this${filedOn(f, 'bankruptcy', 'accounts', 'cyber') ? ` on ${filedOn(f, 'bankruptcy', 'accounts', 'cyber')}` : ''}. We have not read how far it has come since.`,
  new_owner: () => 'A new owner can open decisions that were settled.',
  recount: (k) => {
    const diff = k.like && k.sales ? k.like.change - k.sales.change : 0;
    const out = k.like?.how === 'week' ? `The quarter had ${k.days![0]} days, against ${k.days![1]} a year ago. Per day, sales ${Math.abs(k.like.change) < 0.5 ? 'were flat' : `${k.like.change < 0 ? 'fell' : 'grew'} about ${pct(k.like.change)}`} (our arithmetic).`
      : k.like?.how === 'without' ? `${cap(k.like.words.replace(/^without /, ''))} pull the total ${diff > 0 ? 'down' : 'up'}. The rest ${grew(k.like.change)}.`
        : k.like?.words === 'without deals and currency' ? `Deals and currency ${diff > 0 ? 'took about' : 'added about'} ${pct(diff).replace('%', '')} points ${diff > 0 ? 'off its growth' : 'to its growth'}.` : null;
    return brief([out, dealLine(k), reasonLine(k), !out && likeLine(k)]) || noReason(k);
  },
  new_sites: () => 'Most of the growth comes from openings. The locations it has grew far less.',
  shrink_plan: (k) => (k.plan?.site ? brief([k.sales && k.profit ? `${k.plan.cost ? `The cost is ${k.plan.cost}. ` : ''}In the last ${k.sales.period}, ${resultWords(k.profit)}.` : null]) || 'This is about one site.' : brief([...reasonsFor(k)]) || 'It is cutting costs, so new spending may have to wait.'),
  shrink: (k) => brief([k.deal?.what === 'left' && dealLine(k), k.smaller && reasonLine(k), behind(k) && k.peers!.median > 0 ? `Its field grew ${pct(k.peers!.median)}, so the market does not explain the fall.` : market(k) && k.peers ? `The middle company in its field fell ${pct(k.peers.median)}, so much of this is the market.` : null, ...reasonsFor(k), k.profitWhy?.down && profitReason(k), profitLine(k)]) || noReason(k),
  refocus: (k) => brief([...reasonsFor(k)]) || 'It cuts in some places while sales hold up or grow.',
  deal: (k) => dealLine(k) ?? 'The deal is closed. Joining or separating the businesses comes next.',
  thin: (k) => brief([...costLines(k), collapse(k), netLine(k), k.kept === 'less' && (k.profit?.change ?? -9) > -3 ? profitLine(k) : null, noReason(k)]),
  profit: (k) => brief([profitReason(k), netLine(k) ?? profitLine(k, k.kept ? k.profit : mover(k)), ...reasonsFor(k)]) || noReason(k),
  slow: (k) => brief([...reasonsFor(k), profitLine(k)]) || noReason(k),
  new_boss: (k) => brief([k.boss!.name ? `${k.boss!.name} ${k.boss!.from ? 'is to take' : 'takes'} over.` : k.boss!.arrives ? null : 'What we read names no successor.', 'Plans agreed before the change may be looked at again.']),
  loss: (k) => { const p = k.profit; return p && p.value < 0 ? `It lost ${money(-p.value, p.currency)}, ${p.prior < 0 ? `${p.value > p.prior ? 'less' : 'more'} than the ${money(-p.prior, p.currency)} of a year earlier` : `against a profit of ${money(p.prior, p.currency)} a year earlier`}.` : 'New spending has to wait for, or lead to, a profit.'; },
  lag: (k) => brief([k.deal && dealLine(k), slowLine(k), ...reasonsFor(k), likeLine(k)]) || 'The figures show the gap, not the reason for it.',
  grow: (k) => brief([slowLine(k), k.commodity && market(k) ? 'Most of this is the market: prices or demand moved for its whole trade.' : market(k) ? 'Much of this is the market, not the company.' : null, netLine(k), k.kept === 'more' && !k.slowing ? profitLine(k) : null, ...reasonsFor(k), k.cutting ? `Its results also speak of “${k.cutting}”.` : null, profitLine(k)]) || noReason(k),
  steady: (k) => brief([k.deal?.what === 'left' && dealLine(k), slowLine(k), ...reasonsFor(k), likeLine(k)]) || (quiet(k) ? 'Sales and profit moved little on a year earlier.' : noReason(k)),
  public_money: (k) => ((k.publicMove ?? 0) < 0 ? 'It was awarded less government work than the year before.' : 'Public records show what it was awarded, not what else it earns.'),
  record: () => 'This shows what it is working on, not what it will spend.',
};
/** What each part did is only open when the page shows the parts. */
const partsShown = (k: Known) => !!k.parts && splitFits(k) && (!!k.parts.own || partsLine(k.parts) !== null);
const openCause = (k: Known) => (k.drivers.price && k.drivers.volume ? 'whether both price and volume will keep rising.' : k.drivers.price ? 'whether it also sells more.' : k.drivers.volume || moreVisits(k) ? 'whether the higher volume will last.' : k.traffic ? 'whether visits will grow again.'
  : k.commodity ? 'how much of this is the market price of what it sells.' : k.reason && !k.reason.where ? 'how long this can last.' : partsShown(k) ? 'why each part moved the way it did.' : 'whether the growth comes from more customers or higher prices.');
const UNKNOWN: Record<Diagnosis, (k: Known) => string> = {
  trouble: () => 'how long it will take, and what it will cost.',
  new_owner: () => 'what the new owner wants to change.',
  recount: (k) => (partsShown(k) ? 'why each part moved the way it did.' : 'how each part of the business did.'),
  new_sites: () => 'whether the older locations are losing customers to the new ones.',
  shrink_plan: () => 'which teams and suppliers are affected.',
  shrink: (k) => (k.where || k.reason ? 'what it will do about it, and by when.' : 'where the sales were lost.'),
  refocus: () => 'which teams lose money and which ones gain it.',
  deal: () => 'which systems, sites and suppliers will be kept.',
  thin: (k) => (k.profitWhy?.down || k.costWhy || k.cost ? 'whether this cost stays.' : 'which cost or charge is behind it.'),
  profit: (k) => (k.profitWhy ? 'whether this comes again next quarter.' : 'why profit moved so much more than sales.'),
  slow: () => 'whether growth will slow further.',
  new_boss: (k) => (k.boss?.arrives ? 'what the new person wants to change.' : 'who takes over, and what will change.'),
  loss: () => 'how long it can go on like this.',
  lag: () => 'why others in its field grew faster.',
  grow: openCause,
  steady: () => 'what it plans next beyond what it had to publish.',
  public_money: () => 'how much this matters next to its total income.',
  record: () => 'its sales, profit and plans. We found no company filings under this name.',
};

/** One thing that would back the reading and one that would turn it, each with a date when there is one. */
function signsOf(id: Diagnosis, k: Known): Sign[] {
  const results = `Next results${k.nextAbout ? ` around ${k.nextAbout}` : ''}`;
  const two = (yes: string, no: string): Sign[] => [{ text: `${results}. ${yes}`, date: k.next }, { text: no, date: null }];
  /** What the company itself expects is a better yardstick than what happened last time. */
  const forecast = k.forecast ? 'Compare them with its own forecast, quoted on this page.' : null;
  const profitFell = (k.profit?.change ?? 0) < 0 || (k.profit?.value ?? 1) < 0;
  switch (id) {
    case 'shrink_plan':
      if (k.plan?.site) return two('Look for the first part of the cost.', 'A buyer for the site, or a new date for its end.');
      return two(forecast ?? (k.sales ? 'See whether the fall gets smaller or bigger.' : 'Look for the cost of the plan, and whether it has grown.'), 'A filing that adds to the plan’s cost.');
    case 'shrink': return two(forecast ?? 'See whether the fall gets smaller or bigger.', k.smaller ? 'Sales still fall once the closures and sales of businesses are a year old.' : 'A filing about closures or job cuts. That would show its answer is to cut cost.');
    case 'refocus': return two('Look for what the savings are being spent on.', 'Sales start to fall. Then this is saving money, not moving it.');
    case 'thin': return two(k.collapsed ? 'See whether profit is back near its old level.' : (k.profit?.change ?? 0) < 0 ? 'See whether profit falls again.' : 'See whether profit still grows more slowly than sales.', k.profitWhy?.once || k.collapsed ? 'The same charge comes again. Then it was no one-time matter.' : 'A one-time cost turns out to be behind it. Then the problem goes away by itself.');
    case 'profit': return two((k.profit ?? k.net)?.change != null && mover(k)?.change != null && mover(k)!.change! < 0 ? 'See whether profit falls again.' : 'See whether profit holds at this level.', 'A one-time gain or charge behind the move. Then it goes away by itself.');
    case 'slow': return two(forecast ?? `Growth below ${pct(k.sales!.change)} would mean it is still slowing.`, 'A new cut in spending. That would show it expects less growth.');
    case 'lag': return two('If it grows as fast as its field, the gap is closing.', 'Its field slows down too. Then the gap closes without a change on its side.');
    case 'grow': return two(forecast ?? (k.slowing ? `Growth below ${pct(k.sales!.change)} would mean it is still slowing.` : `See whether growth holds near ${pct(k.sales!.change)}.`), profitFell ? 'A plan to cut costs in spite of growth. Then the money is going somewhere else.' : 'Profit falls while sales grow. Then the growth costs more than it brings.');
    case 'recount': return two(`Compare the figure ${k.like?.words.replace(/^at /, 'for ') ?? 'without the change'} again, not the total.`, (k.like?.change ?? 1) < 0 ? 'That figure falls faster. Then the business itself is getting weaker.' : k.sales!.change < 0 ? 'That figure falls too. Then the change in what is counted is not the whole story.' : 'That figure starts to fall. Then only the change holds the total up.');
    case 'new_sites': return two('Compare the figure for existing locations again, not the total.', 'Sales at existing locations start to fall. Then new openings hide a weaker business.');
    case 'new_boss': {
      const b = k.boss!;
      if (!b.arrives) return [{ text: 'A filing that names who takes over.', date: null }, { text: 'More departures in the same team. Then the change is bigger than one job.', date: null }];
      return b.pending ? [{ text: 'A filing with the start date. Until then the old plans stand.', date: null }, { text: 'Somebody else is named. Then the handover is not going to plan.', date: null }] : b.from ? [{ text: `The new ${b.role} starts, planned for ${b.from}.`, date: b.date }, { text: 'The start date moves or somebody else is named. Then the handover is not going to plan.', date: null }] : two(`Listen for what the new ${b.role} puts first.`, 'More departures in the same team. Then the change is bigger than one job.');
    }
    case 'loss': return two('See whether the loss got smaller or bigger.', 'New borrowing or a sale of part of the business.');
    case 'trouble': case 'new_owner': case 'deal': return two('Look for the cost and the timetable.', 'A new filing with the SEC. Check this page again when there is one.');
    case 'steady': return two(forecast ?? 'See whether sales or profit move more than this time.', 'An announcement between results. Those come without warning.');
    case 'public_money': return k.publicMove !== null && k.publicMove < 0
      ? [{ text: 'A new contract or grant from the same agency. Then the fall was a matter of timing.', date: null }, { text: 'The next yearly total falls again. Then it is a trend.', date: null }]
      : [k.publicMove === null || k.publicMove >= 50 ? { text: 'One large award explains it all. Then it is a single project, not a trend.', date: null } : { text: 'The next yearly total rises again. Then it is a trend.', date: null }, { text: 'The agency’s budget is cut. Then this money is at risk.', date: null }];
    case 'record': return [{ text: 'A government contract, a grant or a funding round. That would show money, not only activity.', date: null }];
  }
}

/** Counts who says it and how old it is, then says whose reading it is. It never says how likely something is. */
function sureOf(id: Diagnosis, k: Known, facts: Fact[], now: number, c: Ctx): Sure {
  const reading = keep(id === 'record' && facts[0]?.kind === 'staffing' ? 'Outside firms planned to put IT people there, so it may buy this kind of help.' : READING[id](k, facts), k, { ...c, at: 'summary' }) ?? noReason(k);
  const filed = (f: Fact) => /^(?:SEC filing|Results release)$/.test(f.source);
  const sources = [...new Set(facts.map((f) => (filed(f) ? 'its own filings' : f.source)))];
  const newest = Math.max(0, ...facts.map((f) => Date.parse(f.published ?? f.date ?? '')).filter(Number.isFinite));
  const old = !newest || (now - newest) / DAY > 200 || facts.some((f) => f.id === 'sales' && f.date !== null && (now - Date.parse(f.date)) / DAY > 200);
  const numbers: Grade = { word: old ? 'Fair' : 'Solid', why: `from ${sources.length > 2 ? `${facts.some(filed) ? 'its own filings and ' : ''}${facts.some(filed) ? sources.length - 1 : sources.length} other public records`.replace(/^(\d+) other/, '$1') : sources.join(' and ')}${newest ? `, the newest from ${monthYear(new Date(newest).toISOString())}` : ''}` };
  // Only a cause the reading above really quotes counts as told. Where it changed is no cause.
  const told = toldWhy(k, reading) || (id === 'thin' && k.costs !== null) || (id === 'recount' && !!k.like && k.like.how !== 'week') || (id === 'new_boss' && CONDUCT.test(facts.find((f) => f.kind === 'ceo' || f.kind === 'cfo')?.quote ?? ''));
  const thin = facts.length < 2 || id === 'record' || (['grow', 'shrink'].includes(id) && !told && k.kept === null && !ordersMatter(k) && !splitFits(k));
  const ours: Grade = told && !old ? { word: 'Solid', why: 'the company says so itself' }
    : { word: thin ? 'Thin' : 'Fair', why: told ? 'the company says so, on older figures' : `we worked it out from ${facts.length === 1 ? 'one fact' : `${facts.length} facts`}. The company does not say it` };
  const unknown = `We do not know ${UNKNOWN[id](k)}`;
  return { numbers, ours, reading, unknown: broken(unknown, k, { ...c, at: 'unknown' }).length ? 'We do not know what it plans next.' : unknown };
}

/** The facts that carry the point, strongest first. Others stay further down. */
const CARRY: Partial<Record<Diagnosis, FactKind[]>> = {
  trouble: ['bankruptcy', 'accounts', 'cyber'], new_owner: ['control'],
  shrink_plan: ['restructuring'], refocus: ['restructuring'], new_boss: ['ceo', 'cfo'], deal: ['deal'], loss: ['loss'], thin: ['profit_thin', 'profit_down'], public_money: ['grants', 'agencies', 'contracts_up', 'contracts_down'],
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
    // What it asks Washington for says little about a company whose figures we have.
    && !(f.kind === 'lobbying' && k.sales)
    // Next to a listed company's sales, a grant of a few million is nothing, and neither is a contract below a hundredth of them.
    && !(f.kind === 'grants' && k.sales && (f.amount ?? 0) < 1e8) && !(f.kind === 'agencies' && yearly !== null && (f.amount ?? 0) < yearly / 100);
  // These are the news whatever sales did.
  const first = ['trouble', 'new_owner', 'deal', 'new_boss'].includes(id);
  // A comparison fills a place that nothing about the company itself needs.
  const weight = (f: Fact) => (carries(f) ? (first ? 300 : 150) : f.id === 'sales' ? 200 : mustShow(f, k) ? 100 : f.kind === 'peers' ? (['lag', 'shrink'].includes(id) && behind(k) ? 90 : id === 'grow' && ahead(k) ? 90 : -50) : 0) + f.points;
  const ranked = facts.filter(fits).sort((a, b) => weight(b) - weight(a));
  // Two filings on the same job say it once, and next to a new chief nobody else's move is needed.
  const job = (f: Fact) => (f.kind === 'ceo' || f.kind === 'cfo' || f.kind === 'executive' ? f.kind : null);
  const told = (f: Fact) => k.boss !== null && job(f) === (k.boss.role === 'chief executive' ? 'ceo' : 'cfo') && k.boss.how === 'forced' && !CONDUCT.test(f.quote ?? '') && ranked.some((x) => x.kind === f.kind && CONDUCT.test(x.quote ?? ''));
  const list = ranked.filter((f, i) => !told(f) && !(job(f) && ranked.some((x, j) => j < i && !told(x) && job(x) && (job(x) === job(f) || job(f) === 'executive'))));
  // A page with room says how profit did, even when it did little.
  const profit = facts.find((f) => f.id === 'profit');
  if (profit && k.profit && !list.includes(profit) && list.length < SHOWN) list.push(profit);
  const stands = chartOf(id, k, [...list, ...facts], '')?.stands;
  // A chart that is the comparison needs no card for it.
  const free = list.filter((f) => f.id !== stands);
  const due = (f: Fact) => Number(mustShow(f, k) || carries(f));
  const cards = [...free].sort((a, b) => due(b) - due(a)).slice(0, SHOWN);
  const chart = list.find((f) => f.id === stands);
  return list.filter((f) => cards.includes(f) || (f === chart && (cards.length < SHOWN || f.id === 'sales' || mustShow(f, k) || carries(f))));
}
export function pointOf(k: Known, all: Fact[], now: number): Point | null {
  const facts = all.map((f): Fact => (topJob(f) ? f : { ...f, kind: 'executive', title: 'Change in senior leadership' }));
  const id = diagnose(k, facts, now);
  const top = choose(id, k, facts);
  if (top.length === 0) return null;
  const c: Ctx = { id, facts: top, at: 'card' };
  const bought = facts.some((x) => x.kind === 'deal' && /acquisition|merger/i.test(`${x.title} ${x.quote}`) && ((x.quote && dealOf(x.quote, x.published ?? '', x.url)?.date) || x.date || '').slice(0, 10) <= (k.sales?.date ?? '9').slice(0, 10));
  const sure = sureOf(id, k, top, now, c);
  const shown = top.map((f) => {
    const so = keep(soOf(f, id, k, bought), k, c);
    // What the line above already says is not said again.
    const card = { ...f, soWhat: so && sure.reading.includes(so) ? null : so };
    if (f.kind === 'deal' && k.deal?.name && f.url === k.deal.url) card.title = k.deal.what === 'left' ? `${k.deal.name} left the company` : `Bought ${k.deal.name}`;
    if (f.id !== 'sales') return card;
    // Growth a year ago was that of a differently built company, and one earlier quarter does not make a trend.
    card.detail = f.detail?.replace(/ A year ago it was growing .*$/, id === 'recount' || k.sales?.yearAgo == null || !k.slowing || k.slowing.when !== 'a year ago' ? '' : '$&') ?? null;
    // A number in the headline has to be on the page, in the company's own words.
    return k.basis && (id === 'recount' || id === 'new_sites') ? { ...card, quote: k.basis.quote, url: k.basis.url, published: k.basis.date, source: 'Results release' } : card;
  });
  // Weak facts are not the point of a page. The caller says what was and was not read instead.
  const carry = CARRY[id];
  // Cents belong to dollars.
  const line = headline(id, k);
  const own = k.sales && k.sales.currency !== 'USD' ? line?.replace('keeps less of each dollar', 'keeps a smaller share of its sales').replace('keeps more of each dollar', 'keeps a larger share of its sales') ?? null : line;
  const lead = (list: Fact[]) => list.find((f) => f.lead && f.points >= 3)?.lead ?? null;
  // A borrowed headline has to be about the same subject as the rest of the page.
  const words = own && broken(own, k, { ...c, at: 'headline' }).length === 0 ? own : lead(carry && !k.sales ? top.filter((f) => carry.includes(f.kind)) : top);
  return words === null ? null : { id, headline: words, facts: shown, sure, signs: signsOf(id, k).flatMap((s) => { const text = keep(s.text, k, { ...c, at: 'sign' }); return text ? [{ ...s, text }] : []; }) };
}

