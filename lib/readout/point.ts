import type { EvidenceItem, OneOff, Parts, PublicRecord, RecordKind, RunRecord, Said } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { FactKind } from './brief-copy';
import { brief, type Deal, dealOf, onceLine, partsLine, plus, risingCost, weakestPart, withoutOnce } from './explain';
import { DAY, grew, monthYear, pct, money, possessive, shortDay, wordCount } from './words';

/**
 * Works out the point of a page: what the facts say together. The rules are borrowed from people who judge evidence for a
 * living. Rival explanations are tried first (is it the market, or a change in what is counted?), then one diagnosis is
 * picked from a fixed order, and what was stated is kept apart from what we make of it.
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
  | 'new_boss' | 'grow' | 'lag' | 'loss' | 'steady'
  /** No figures of its own to read, but public records about it. */
  | 'public_money' | 'record';

export interface Sign { text: string; date: string | null; /** The page that states the day. */ url?: string }
export interface Grade { word: 'Solid' | 'Fair' | 'Thin'; why: string }
/** Two questions, because right figures can carry a wrong reading. A reading that is only ours is never better than Fair. */
export interface Sure { numbers: Grade; ours: Grade; /** The line under the headline. */ reading: string; /** A full sentence. */ unknown: string }
export interface Point { id: Diagnosis; headline: string; facts: Fact[]; sure: Sure; signs: Sign[] }

/** What the records say, reduced to what the rules and the advice need. */
export interface Known {
  name: string;
  sales: { change: number; when: string; date: string | null; value: number | null; prior: number | null; currency: string; /** Growth a year ago, unless the company was built differently then. */ yearAgo: number | null; period: 'quarter' | 'year' } | null;
  /** Share of sales kept as operating profit, now and a year ago, without amounts that came once. */
  margins: [now: number, before: number] | null;
  /** How the same total splits up. */
  parts: Parts | null;
  /** Amounts in the sales of this quarter that will not come again. */
  once: OneOff[];
  /** What profit did without refunds and last year's one-time costs. Our arithmetic. */
  cleanProfit: { change: number; how: string } | null;
  backlog: { value: number; change: number } | null;
  /** The cost that rose most as a share of sales. */
  cost: { name: string; now: number; before: number } | null;
  /** How fast it says its costs grew, when that is at least 3 points faster than sales. */
  costs: number | null;
  costWhy: string | null;
  traffic: { visits: number; spend: number } | null;
  /** Its explanation when that is no plain reason, word for word. `where`: it says where sales grew, not why. */
  stated: { text: string; where: boolean } | null;
  /** Whether there was a results release to read. */
  looked: boolean;
  /** The run opened the report behind the figures. */
  readsReports: boolean;
  /** A business that came or went in the past 12 months. */
  deal: Deal | null;
  /** Companies in the same field by name, the largest first, and its own growth in that quarter. */
  rivals: { own: number; list: Array<{ name: string; value: number }> } | null;
  /** The same change without deals and currency, or at locations open a year or more. */
  like: { change: number; how: 'underlying' | 'existing' | 'without'; /** "at existing locations" */ words: string } | null;
  /** The company's own sentence behind `like`, and where it stands. */
  basis: { quote: string; url: string; date: string | null } | null;
  /** What it credits for the change, in its own words. Praise and "growth in all segments" are no reason. */
  cause: string | null;
  /** The first reason given is a change in what is counted. */
  counted: 'left' | 'joined' | 'week' | null;
  /** Places the company itself names for a fall. */
  where: string | null;
  /** The company named the place. Otherwise it is the part that fell most. */
  whereSaid: boolean;
  plan: { cost: string | null; savings: string | null; until: string | null; /** "Cologne Niehl plant", when the plan is about that one place. */ site: string | null } | null;
  /** Whether it keeps a smaller or larger share of what it sells, unless a one-off explains it. */
  kept: 'less' | 'more' | null;
  peers: { own: number; median: number; weighted: number | null; of: number; group: string; date: string } | null;
  boss: { role: 'chief executive' | 'finance chief'; /** Still to come: "July 1" or "its first-quarter 2027 results". */ from: string | null; date: string | null; /** The filing says it will happen, and we could not read when. */ pending: boolean; /** Within 60 days of now, before or after. */ near: boolean } | null;
  /** The next results, from the day they came out a year ago. */
  next: string | null;
  /** It says refunds of import duties helped its margin. */
  refund: boolean;
  /** One-off items moved its profit, by its own account. */
  oneOff: boolean;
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
  if (comparable) {
    if (/organic|constant.currenc/i.test(comparable)) {
      const at = /(?:organic|constant.currenc)[^.;]{0,40}?\d+(?:\.\d+)?\s?(?:%|percent)/i.exec(comparable)?.[0];
      return of(changeIn(at ?? '') ?? changeIn(comparable), 'underlying', 'without deals and currency');
    }
    if (!/^excluding/i.test(comparable) && /\bcomparable|\bcomp (?:sales|store)|same[- ](?:store|restaurant|property)|identical|like-for-like|existing/i.test(comparable)) return of(changeIn(comparable), 'existing', 'at existing locations');
    const left = /^excluding (?:contributions? from |sales of |the impact of )?((?:[A-Z][\w®™-]*|and|,|the)(?:\s(?:[A-Z][\w®™-]*|and))*)(?=,)/i.exec(comparable)?.[1];
    return left && left.split(' ').length <= 5 && /[A-Z]/.test(left) ? of(changeIn(comparable.slice(comparable.indexOf(left) + left.length)), 'without', `without ${left}`) : null;
  }
  const organic = /((?:up|down|grew|rose|fell|increased|decreased|declined)\b[^.;]{0,60}?)(\d+(?:\.\d+)?)\s?(?:%|percent)\s+(?:on an )?organic/i.exec(reason ?? '');
  const within = /(?:due to|driven by|reflect(?:s|ing)|includ(?:es|ing))[^.;]{0,40}?(\d+(?:\.\d+)?)\s?(?:%|percent)\s+(?:in |of )?organic/i.exec(reason ?? '');
  if (!organic && within) return of(Number(within[1]) * (/(?:declin|decreas)/i.test(within[0]) ? -1 : 1), 'underlying', 'without deals and currency');
  return organic ? of(changeIn(`${/(?:down|fell|decreased|declined)[^\d]*$/i.test(organic[1]) ? 'down' : 'up'} ${organic[2]}%`), 'underlying', 'without deals and currency') : null;
}
const CAUSE = /(?:due to|driven by|fuell?ed by|supported by|helped by|thanks to|reflect(?:s|ed|ing)|as a result of|because of|attributable to|led by)\s+(.*)/i;
/** Only the first reason counts. What comes after "partially offset by" points the other way. */
export const firstCause = (text: string | null) => CAUSE.exec(text ?? '')?.[1]?.split(/,|;| partially | partly | offset | and /i)[0] ?? '';
/** All the reasons up to what points the other way. */
const allCauses = (text: string | null) => (CAUSE.exec(text ?? '')?.[1]?.split(/;| partially | partly | offset/i)[0] ?? '').trim().replace(/[.,]$/, '');
/** A list of places or divisions says where sales grew, not why. */
const WHERE = /segment|division|across|region|\b(?:our|its) (?:[\w&-]+ ){1,4}business|(?:increase|decrease|decline|growth) in (?:[\w-]+ ){0,3}(?:sales|revenues?)\b/i;
/** The start of a long list of reasons, cut where one of them ends. Empty when even the first is too long. */
function shorten(text: string, words: number): string {
  let t = text;
  while (wordCount(t) > words) { const at = Math.max(t.lastIndexOf(','), t.lastIndexOf(' and ')); if (at <= 0) return ''; t = t.slice(0, at); }
  return t.replace(/,$/, '');
}
const ONE_OFF = /impairment|goodwill|restructuring|mark-to-market|litigation|settlement|divest|gain (?:on|from)|loss on|(?:prior|last|previous)[- ]year[^.]{0,60}includ[^.]{0,80}(?:expense|charge)|charge|write-?down/i;

/** Part of it left or came, said about a business. "Homes sold" and "new customer acquisition" are ordinary trade. */
const LEFT = /joint venture|licens(?:ed|ing) (?:model|business)|\bdivest(?:iture|ed|ment)|\b(?:sale|separation|disposition) of (?:(?:the|its|our) )?(?:[\w&’'-]+ ){0,4}(?:business|division|operations|brand|stake|subsidiary)\b|deconsolidat|spin-?off|refranchis/i;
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
  const started = new RegExp(`(?:effective|begin\\w*|start\\w*|assum\\w*)[^.;]{0,60}${DATE}`, 'i').test(quote);
  const latest = Math.max(days.at(-1) ?? 0, started ? 0 : Date.parse(published ?? '') || 0);
  return { from: null, date: null, near: (now - latest) / DAY <= NEAR, pending: !started && /\bwill (?:\w+ )?(?:succeed|step down|retire|become|depart|leave|transition|serve|assume|join)|\bbegins employment|\bto succeed\b/i.test(quote) };
}

export function learn(r: RunRecord, name: string, facts: Fact[], now: number): Known {
  const sales = facts.find((f) => f.id === 'sales');
  const change = sales?.change ?? null;
  const reason = said(r, 'sales_reason');
  const release = newestOf(r, '2.02');
  const plan = facts.some((f) => f.kind === 'restructuring');
  const profit = facts.find((f) => f.id === 'profit');
  const profitWords = said(r, 'profit_reason');
  // Results that are newer than the report say how profit moved; the report's own margins would be a quarter old.
  const fresh = sales?.source === 'Results release';
  // The report on the same quarter follows weeks later with the exact amounts. What the company said about that quarter still holds.
  const released = Date.parse(release?.said || release?.traffic || release?.one_offs ? release.published_at ?? '' : '');
  const covered = fresh || (!!sales?.date && released >= Date.parse(sales.date) && (released - Date.parse(sales.date)) / DAY <= 80);
  const oneOff = covered && ONE_OFF.test(profitWords ?? '');
  const profitChange = profitWords && !oneOff && !/\bloss(?:es)?\b/i.test(profitWords) ? changeIn(profitWords) : null;
  // After a loss or an unusually weak quarter, any profit looks like progress.
  const refund = covered && /refund/i.test(said(r, 'margin_reason') ?? '');
  const fairBase = !refund && !oneOff && profit?.margins && profit.margins[1] > 0 && !profit.unusual;
  const peers = recordsOf(r, 'peers')[0];
  const boss = facts.find((f) => f.kind === 'ceo' || f.kind === 'cfo');
  const dates = r.evidence.find((e) => e.results_dates)?.results_dates ?? [];
  // The fourth newest came out a year before the next one will.
  const next = dates[3] && (now - Date.parse(dates[0])) / DAY < 120 ? new Date(Date.parse(dates[3]) + 364 * DAY).toISOString().slice(0, 10) : null;
  const like = !covered || change === null ? null : likeOf(said(r, 'comparable'), reason);
  const basis = like && (said(r, 'comparable') ?? reason);
  const cause = covered ? firstCause(reason) : '';
  const reasons = covered ? allCauses(reason) : '';
  const usable = (c: string) => c.length >= 8 && c.length <= 90 && !/[$\d“”"]|continu|strong|solid|momentum|execution|compan|segment|\bour\b|^(?:the )?growth (?:in|across|of)\b/i.test(c);
  const plainly = usable(reasons) ? reasons : !/ and /i.test(allCauses(reason).slice(cause.length, cause.length + 5)) && usable(cause) ? cause : null;
  const named = covered ? placesOf(said(r, 'regions')) ?? placesOf(reason) : null;
  const fitting = shorten(reasons, 24);
  const item = !fresh ? r.evidence.find((e) => e.figure?.kind === 'sales' && e.figure.end !== null) : undefined;
  const f = item?.figure;
  const same = (kind: string) => { const x = r.evidence.find((e) => e.figure?.kind === kind && e.figure.end)?.figure; return f?.end && x?.end && Math.abs(Date.parse(x.end) - Date.parse(f.end)) <= 5 * DAY ? x : null; };
  const [profitNow, backlog] = [same('operating_profit'), same('backlog')];
  const once = item?.one_offs ?? [];
  const refunds = !fresh && covered && profitNow?.value ? (release?.one_offs ?? []).filter((o) => o.on === 'profit').reduce((n, o) => n + o.amount, 0) : 0;
  const base = refunds && profitNow?.prior && profitNow.prior > 0 ? release?.adjusted?.prior ?? profitNow.prior : null;
  const cleanProfit = refunds && base && profitNow!.value! > refunds ? { change: ((profitNow!.value! - refunds) / base - 1) * 100, how: `Without ${money(refunds, profitNow!.currency)} of duty refunds${release?.adjusted ? ' and last year’s one-time costs' : ''}` } : null;
  const cleanMargins: [number, number] | null = cleanProfit && f?.value && f.prior ? [((profitNow!.value! - refunds) / f.value) * 100, (base! / f.prior) * 100] : null;
  const gap = cleanMargins ? cleanMargins[0] - cleanMargins[1] : (fresh ? (profitChange !== null && change !== null && Math.abs(profitChange) < 200 ? (profitChange - change) / 4 : 0) : fairBase ? profit!.margins![0] - profit!.margins![1] : 0);
  const opposite = !fresh && change !== null && change >= 1 && profit?.kind === 'profit_down' && profit.points >= 4;
  const costWords = covered ? said(r, 'overheads') : null;
  const costs = costWords && /^(?:total |our )?(?:non-?interest expenses?|(?:total |operating |total operating )expenses)/i.test(costWords) ? changeIn(costWords) : null;
  const closed = r.evidence.filter((e) => e.event === '2.01' && e.quote && e.published_at && (now - Date.parse(e.published_at)) / DAY <= 370).sort((a, b) => b.published_at!.localeCompare(a.published_at!));
  const deals = closed.flatMap((e) => dealOf(e.quote!, e.published_at!, e.url) ?? []);
  const joined = once.find((o) => o.what === 'bought' && o.name);
  /** The announcement about this business and no other. */
  const closedFor = (who: string) => { const e = closed.find((x) => x.quote!.includes(who)); return e && { date: dealOf(e.quote!, e.published_at!, e.url)?.date ?? e.published_at!, url: e.url }; };
  const history = r.series.find((s) => s.signal_type === 'revenue_growth')?.points ?? [];
  const yearAgo = f?.end && !f.restated ? history.find((p) => Math.abs((Date.parse(f.end!) - Date.parse(p.ts)) / DAY - 365) <= 25)?.value ?? null : null;
  const what = [said(r, 'plan_what'), facts.find((f) => f.kind === 'restructuring')?.quote].filter(Boolean).join(' ');
  const site = /\bclos|\bcease|\bend\w* (?:\w+ ){0,2}production|shut/i.test(what) && !/company-wide|across the (?:company|organi[sz]ation)|workforce|headcount|positions/i.test(what)
    ? /\b(?:its|the|our) ((?:[A-Z][\w-]*,? ){1,4}(?:plant|facility|factory|site|distribution center))\b/.exec(what)?.[1] ?? null : null;
  const publicMoney = facts.filter((f) => f.rung === 3 && ['grants', 'contracts_up', 'contracts_down', 'agencies'].includes(f.kind)).sort((a, b) => b.points - a.points)[0];
  return {
    name,
    sales: change === null ? null : { change, when: sales!.when ?? 'last quarter', date: sales!.date, value: f?.value ?? null, prior: f?.prior ?? null, currency: f?.currency ?? 'USD', yearAgo, period: f?.period ?? 'quarter' },
    margins: cleanMargins ?? (fairBase && !fresh ? profit!.margins! : null), parts: item?.parts ?? null, once, cleanProfit,
    backlog: backlog?.value != null && backlog.change !== null ? { value: backlog.value, change: backlog.change } : null,
    cost: fresh ? null : risingCost(r), costs: costs !== null && change !== null && costs - change >= 3 ? costs : null, costWhy: firstCause(costWords).replace(/^higher .*including higher.*$/, '') || null,
    traffic: covered ? release?.traffic ?? null : null, looked: !!release?.said?.length && covered,
    stated: fitting && !plainly ? { text: fitting, where: WHERE.test(fitting) } : null, readsReports: (r.rules ?? 1) >= 2,
    // The newest that took part of the company away says most about its totals. Of the bought ones, the amount names the one that counts.
    deal: deals.find((d) => d.what === 'left') ?? (joined ? { what: 'bought', name: joined.name!, date: null, url: '', ...closedFor(joined.name!) } : deals[0] ?? null),
    rivals: peers?.record.value != null && change !== null && Math.abs(peers.record.value - change) < 1.5 ? { own: peers.record.value, list: (peers.record.names ?? []).flatMap((n) => (typeof n.value === 'number' ? [{ name: n.name, value: n.value }] : [])) } : null,
    like, basis: basis && release ? { quote: basis, url: release.url, date: release.published_at } : null,
    cause: plainly,
    // Losing a part cannot explain growth, and buying one cannot explain a fall.
    counted: change === null ? null : WEEK.test(cause) ? 'week' : change < 0 && LEFT.test(cause) ? 'left' : change > 0 && !LEFT.test(cause) && JOINED.test(cause) ? 'joined' : null,
    where: named ?? weakestPart(item?.parts ?? null), whereSaid: named !== null,
    plan: plan ? { cost: amountIn(said(r, 'plan_cost')), savings: amountIn(said(r, 'plan_savings')), until: stillAhead(lastYear(said(r, 'plan_when')), now), site } : null,
    // Sales up and profit down says it too, however small the share is.
    kept: gap <= -1 || (opposite && gap < 0) ? 'less' : gap >= 1 ? 'more' : null,
    peers: peers?.record.value != null && peers.record.prior !== null ? { own: peers.record.value, median: peers.record.prior, weighted: peers.record.weighted ?? null, of: peers.record.of ?? 0, group: /\bof \d+ other (.+?) (?:grew|fell|barely)\b/.exec(peers.title)?.[1] ?? 'similar companies', date: peers.record.until ?? '' } : null,
    boss: boss ? { role: boss.kind === 'ceo' ? 'chief executive' : 'finance chief', ...handover(boss.quote ?? '', now, boss.published) } : null,
    next: next && Date.parse(next) > now ? next : null,
    refund, oneOff, forecast: (release?.said ?? []).some((x) => x.about === 'outlook' && /revenue|sales/i.test(x.text)), publicMove: publicMoney?.move ?? null,
  };
}

/** Whether its field explains the move. Two points of difference between companies mean little, and two different quarters say nothing about each other. */
export const against = (k: Known): 'field' | 'own' | null => {
  if (!k.peers || k.counted || (k.sales && Math.abs(k.peers.own - k.sales.change) >= 1.5)) return null;
  const gap = Math.abs(k.peers.own - k.peers.median);
  // A middle company that differs from where most of the money went is not the field. Without that second figure we cannot say.
  const own = gap > 5 && k.peers.weighted !== null && (Math.abs(k.peers.own - k.peers.weighted) > 5 && Math.sign(k.peers.own - k.peers.weighted) === Math.sign(k.peers.own - k.peers.median));
  return gap <= 3 && Math.sign(k.peers.own) === Math.sign(k.peers.median) ? 'field' : own ? 'own' : null;
};
export const behind = (k: Known) => against(k) === 'own' && k.peers!.own < k.peers!.median;
export const ahead = (k: Known) => against(k) === 'own' && k.peers!.own > k.peers!.median;
const TROUBLE = new Set<FactKind>(['bankruptcy', 'accounts', 'cyber']);

export function diagnose(k: Known, facts: Fact[], now: number): Diagnosis {
  const has = (...kinds: FactKind[]) => facts.some((f) => kinds.includes(f.kind) && f.points >= 4);
  if (facts.some((f) => TROUBLE.has(f.kind))) return 'trouble';
  if (has('control')) return 'new_owner';
  const s = k.sales;
  if (s) {
    const apart = k.like && Math.abs(k.like.change - s.change) >= Math.max(3, Math.abs(s.change) / 2);
    const worse = apart && k.like!.how === 'existing' && s.change > k.like!.change && !k.counted;
    if (worse && s.change >= 1) return 'new_sites';
    if (k.counted || (apart && !worse)) return 'recount';
    if (s.change <= -1) return k.plan ? 'shrink_plan' : 'shrink';
    if (k.plan) return 'refocus';
  } else if (k.plan) return 'shrink_plan';
  if (has('loss')) return 'loss';
  // A change that is far off, or long done, is a line on the page.
  if (k.boss?.near) return 'new_boss';
  // A purchase nobody could read about, or one from months ago, is a line on the page and not its point.
  if (facts.some((f) => f.kind === 'deal' && f.points >= 4 && f.quote && (now - Date.parse(f.date ?? '')) / DAY <= 90)) return 'deal';
  if (s && (k.kept === 'less' || (k.costs !== null && k.kept !== 'more'))) return 'thin';
  // Growing slower than others is no weakness while sales and profit do well.
  if (s && s.change < 5 && behind(k) && k.kept !== 'more' && !has('profit_up')) return 'lag';
  if (s && s.change >= 1) return s.change >= 5 || k.kept === 'more' ? 'grow' : 'steady';
  if (s) return 'steady';
  if (facts.some((f) => f.rung === 3)) return 'public_money';
  if (facts.some((f) => f.rung)) return 'record';
  return 'steady';
}

/** One sentence that joins two facts. Null when the page has nothing to join, and the strongest fact speaks for itself. */
function headline(id: Diagnosis, k: Known): string | null {
  const n = k.name;
  const its = possessive(n);
  const s = k.sales;
  const cost = k.plan?.cost ?? null;
  const moved = s && `${s.change < 0 ? 'fall' : 'grow'} ${pct(s.change)}`;
  /** Said only when the figure is not from the last quarter. */
  const whenOld = s && s.when !== 'last quarter' ? ` ${s.when}` : '';
  const like = k.like && `${grew(k.like.change)} ${k.like.words}`;
  switch (id) {
    case 'recount':
      if (like) return `${its} revenue ${grew(s!.change)}, but ${k.like!.change >= 0.5 && s!.change >= 0.5 ? `${pct(k.like!.change)} ${k.like!.words}` : `it ${like}`}`;
      return k.counted === 'joined' ? `${n} ${grew(s!.change)}, mostly by buying another business` : k.counted === 'week' ? (s!.change < 0 ? `${its} revenue ${grew(s!.change)}, because the year before had an extra week` : `${its} ${pct(s!.change)} growth comes mostly from an extra week`) : `${its} revenue ${grew(s!.change)} because part of the business is no longer counted`;
    case 'new_sites': return `${n} ${grew(s!.change)}, but ${k.like!.change < 0.5 ? 'not' : `only ${pct(k.like!.change)}`} at the locations it already had`;
    case 'shrink_plan': return k.plan!.site ? `${n} is closing its ${k.plan!.site}${cost ? `, at a cost of ${cost}` : ''}` : !s ? (cost ? `${n} is spending ${cost} on a plan to restructure` : null) : cost ? `${n} is spending ${cost} to restructure while its sales ${moved}` : `${n} is restructuring while its sales ${moved}`;
    case 'refocus': return `${n} is cutting ${cost ? `at a cost of ${cost} ` : ''}while its sales ${Math.abs(s!.change) < 1 ? 'stand still' : moved}`;
    case 'shrink': return behind(k) && k.peers!.median > 0 ? `${its} sales fell ${pct(s!.change)}${whenOld} while its field grew ${pct(k.peers!.median)}` : against(k) === 'field' && k.peers!.median < 0 ? `${its} sales fell ${pct(s!.change)}${whenOld}, and so did most of its field` : k.kept === 'less' ? `${its} sales fell ${pct(s!.change)}${whenOld}, and profit fell faster` : k.kept === 'more' ? `${its} sales fell ${pct(s!.change)}${whenOld}, yet it keeps more of what it sells` : null;
    case 'thin': if (k.kept !== 'less') return `${its} costs grew ${pct(k.costs!)} while its revenue ${grew(s!.change)}`;
      return `${its} sales ${Math.abs(s!.change) < 1 ? 'stood still' : grew(s!.change)}${whenOld}, ${Math.abs(s!.change) < 1 ? 'and' : 'but'} it keeps less of each dollar`;
    case 'loss': return s ? `${n} is losing money while its sales ${Math.abs(s.change) < 1 ? 'stand still' : moved}` : null;
    case 'new_boss': return `${n} is changing its ${k.boss!.role}${s ? ` while its sales ${Math.abs(s.change) < 1 ? 'stand still' : moved}` : ''}`;
    case 'lag': return `${its} sales ${Math.abs(s!.change) < 1 ? 'stood still' : grew(s!.change)}${whenOld} while its field grew ${pct(k.peers!.median)}`;
    case 'grow': return ahead(k) ? `${n} is growing faster than its field: ${pct(s!.change)} against ${k.peers!.median < 0 ? '−' : ''}${pct(k.peers!.median)}` : k.kept === 'more' ? `${n} grew ${pct(s!.change)}${whenOld} and keeps more of each dollar` : null;
    default: return null;
  }
}

/** What a fact means for this company in particular. Nothing is said when the same line would fit any other. */
function soOf(f: Fact, id: Diagnosis, k: Known, bought: boolean): string | null {
  if (f.id === 'sales') {
    if (id === 'recount') return k.counted === 'left' ? 'Do not read the fall as customers leaving.' : k.counted === 'joined' ? 'Do not read the rise as customers buying more.' : k.counted === 'week' ? 'Take the extra week out before you compare.' : k.like!.how === 'without' ? `The products left out are ones it still sells.` : `Quote the ${grew(k.like!.change).replace(/^\w+ /, '')} figure, not the reported one, when you talk about demand.`;
    const once = k.sales?.value && k.sales.prior ? onceLine(k.once, k.sales.value, k.sales.prior, k.sales.currency, !!k.parts?.own) : null;
    if (once) return once;
    if (id === 'new_sites') return 'The growth is in new openings, so that is where the spending is.';
    if (k.like?.how === 'existing' && f.change! <= -1 && k.like.change < f.change! - 1) return `At existing locations the fall was bigger: ${pct(k.like.change)}.`;
    // A place we picked from the split is on the chart already.
    if (k.where && k.whereSaid && f.change! < 0) return `The company itself points at ${k.where}.`;
    if (bought && f.change! >= 30) return 'Part of this may come from the business it bought.';
  }
  if (f.kind === 'restructuring' && k.plan) {
    const { savings, until } = k.plan;
    if (savings && until) return `Anything that helps reach ${savings.replace(/^about /, '')} of savings fits the plan. It runs to ${until}.`;
    if (until) return `Someone has to deliver this by ${until}.`;
  }
  if (f.id === 'profit' && k.cleanProfit) return `${k.cleanProfit.how}, profit ${Math.abs(k.cleanProfit.change) < 0.5 ? 'was flat' : `${k.cleanProfit.change < 0 ? 'fell' : 'rose'} about ${pct(k.cleanProfit.change)}`} (our arithmetic).`;
  if (f.id === 'profit' && k.refund) return f.tone === 'hard' ? 'Without refunds of import duties the fall would be larger.' : 'Part of this comes from refunds of import duties, by its own account.';
  if (f.id === 'profit' && k.oneOff) return 'One-off items played a part, by its own account.';
  if (f.kind === 'peers') {
    const older = k.sales && k.peers && Math.abs(k.peers.own - k.sales.change) >= 1.5 ? 'This compares a different quarter, the last one most of them have reported. ' : '';
    return `${older}${behind(k) ? 'Most of its field grew faster, so the market does not explain the gap.' : against(k) === 'field' ? 'Most of this is the market, not the company.' : ''}`.trim() || null;
  }
  if ((f.kind === 'ceo' || f.kind === 'cfo') && k.boss) return k.boss.from ? `The current ${k.boss.role} still decides until ${k.boss.from}.` : k.boss.pending ? 'We could not read when this happens.' : null;
  return f.soWhat;
}

/** What the filings themselves say about the change in sales, best first. The split has a chart of its own. */
export function reasonsFor(k: Known): Array<string | null> {
  const { traffic: t, backlog: b } = k;
  const visits = t && Math.abs(t.visits) >= 0.5 ? `${t.visits > 0 ? 'More' : 'Fewer'} people came to ${k.name}: visits ${plus(t.visits)}, spend per visit ${plus(t.spend)}.` : t && Math.abs(t.spend) >= 0.5 ? `People spent ${t.spend > 0 ? 'more' : 'less'} per visit at ${k.name}: ${plus(t.spend)}, with visits ${plus(t.visits)}.` : null;
  const orders = b && Math.abs(b.change) >= 5 ? `Signed work still to be delivered is ${money(b.value)}, ${b.change > 0 ? 'up' : 'down'} ${pct(b.change)} in a year.` : null;
  const split = k.parts && !splitFits(k) ? null : k.parts ? partsLine(k.parts) : null;
  const words = k.cause ? `It puts this down to “${k.cause}”.` : null;
  const stated = k.stated ? `It says ${k.stated.where ? 'where it changed' : 'why'}: “${k.stated.text}”.` : null;
  return [visits, words, orders, visits ? null : stated, !visits && !words && !orders && !stated && split ? `${split}.` : null];
}
/** A split of another total would explain something that is not on the page. */
export const splitFits = (k: Known): boolean => {
  const p = k.parts;
  const shown = p?.own ? p.list.find((x) => x.name === p.own)?.value : p?.total;
  return !!shown && !!k.sales?.value && Math.abs(shown / k.sales.value - 1) <= 0.01;
};
const noReason = (k: Known) => (k.looked ? 'Its results release gives no reason that we could read.' : 'We found no results release to read a reason from.');
const dealLine = (k: Known) => {
  const d = k.deal;
  // What came or went after the quarter does not explain it.
  if (!d || (d.date && k.sales?.date && d.date.slice(0, 10) > k.sales.date.slice(0, 10))) return null;
  const on = d.date ? `on ${shortDay(d.date)}, ${d.date.slice(0, 4)}` : 'in the quarter';
  return d.what === 'left' ? `${d.name ?? 'Part of the business'} left the company ${on}.` : `It bought ${d.name ?? 'another business'} ${on}.`;
};
const costLine = (k: Known) => (k.kept !== 'less' ? (k.costWhy ? `It puts the higher costs down to “${k.costWhy}”.` : 'Its results release does not give a reason we could read.')
  : k.cost ? `${k.cost.name} rose from ${k.cost.before.toFixed(1)}% to ${k.cost.now.toFixed(1)}% of sales in a year, the biggest rise among the costs we can read.` : 'Its costs grew faster than its sales.');

const READING: Record<Diagnosis, (k: Known) => string> = {
  trouble: () => 'Normal plans are on hold until this is dealt with.',
  new_owner: () => 'Decisions that were settled can be opened again by the new owner.',
  recount: (k) => {
    const gap = k.like && k.sales ? k.like.change - k.sales.change : 0;
    const out = k.like?.how === 'without' ? `${k.like.words.replace(/^without /, '')} pull the total ${gap > 0 ? 'down' : 'up'}. The rest ${grew(k.like.change)}.`
      : k.like?.how === 'underlying' ? `Deals and currency ${gap > 0 ? 'took about' : 'added about'} ${pct(gap).replace('%', '')} points ${gap > 0 ? 'off its growth' : 'to its growth'}.` : null;
    return brief([dealLine(k), out ?? (k.sales!.change < 0 ? 'The fall is a change in what is counted, not in what customers bought.' : 'The rise is a change in what is counted, not in what customers bought.')]);
  },
  new_sites: () => 'It is paying for openings, and the locations it has are not growing much.',
  shrink_plan: (k) => (k.plan?.site ? 'This is about one site. Other parts of the company may not notice.' : 'New spending is easier to defend when it helps the plan or cuts cost. Other things may wait.'),
  shrink: (k) => brief([k.deal?.what === 'left' && dealLine(k), behind(k) && k.peers!.median > 0 ? `Its field grew ${pct(k.peers!.median)}, so the market does not explain the fall.` : against(k) === 'field' ? 'Its whole field is down, so the fall says more about the market than about it.' : null, ...reasonsFor(k)]) || noReason(k),
  refocus: () => 'It is moving money from one place to another, not running out of it.',
  deal: () => 'Joining or separating the two businesses takes up its people this year.',
  thin: (k) => costLine(k),
  new_boss: (k) => (k.boss?.from || k.boss?.pending ? 'Big decisions can wait for the new person, small ones cannot.' : 'Plans agreed before the change may be looked at again.'),
  loss: () => 'Spending has to show how it brings profit closer.',
  lag: (k) => brief([dealLine(k), k.backlog && k.backlog.change < -1 && !k.deal ? `Orders are part of it: signed work still to be delivered fell ${pct(k.backlog.change)} in a year.` : null, ...reasonsFor(k)]) || 'The figures show the gap, not the reason for it.',
  grow: (k) => brief([k.kept === 'more' ? (k.sales!.change < 5 ? 'Most of the gain is in profit, not in new sales.' : 'It sells more and earns more on each sale.') : null, ...reasonsFor(k)]) || noReason(k),
  steady: (k) => brief([k.deal?.what === 'left' && dealLine(k), ...reasonsFor(k)]) || 'Nothing here forces a decision this quarter.',
  public_money: (k) => ((k.publicMove ?? 0) < 0 ? 'It has less government work to pay for than a year ago.' : 'The funded work has a budget, an owner and an end date.'),
  record: () => 'This shows what it is working on, not what it will spend.',
};
const split = (k: Known) => (splitFits(k) ? 'why each part moved the way it did.' : null);
/** Briefs from before the report was read never tried. */
const unread = (k: Known) => (k.readsReports ? ' We could not take that from its report.' : '');
const UNKNOWN: Record<Diagnosis, (k: Known) => string> = {
  trouble: () => 'how long it will take, and what it will cost.',
  new_owner: () => 'what the new owner wants to change.',
  recount: (k) => split(k) ?? `how each part of the business did.${unread(k)}`,
  new_sites: () => 'whether the older locations are losing customers to the new ones.',
  shrink_plan: () => 'which teams and suppliers are affected.',
  shrink: (k) => (k.where ? 'what will be done about it, and by when.' : `where the sales were lost.${unread(k)}`),
  refocus: () => 'which teams lose money and which ones gain it.',
  deal: () => 'which systems, sites and suppliers will be kept.',
  thin: () => 'whether management sees it as a problem or as the price of growth.',
  new_boss: () => 'what the new person wants to change.',
  loss: () => 'how long it can go on like this.',
  lag: () => 'why others in its field grew faster.',
  grow: (k) => (k.traffic ? (k.traffic.visits >= 0.5 ? 'whether the new visitors stay when offers end.' : 'whether people buy more or only pay more.') : k.cause || k.stated || k.backlog ? 'how much of the growth comes from higher prices.' : split(k) ?? 'whether the growth comes from more customers or higher prices.'),
  steady: () => 'anything it has not had to publish.',
  public_money: () => 'how much this matters next to its total income.',
  record: () => 'its sales, profit and plans. We found no company filings under this name.',
};

const near = (iso: string | null) => (iso ? ` around ${shortDay(iso)}` : '');
/** One thing that would back the reading and one that would turn it, each with a date when there is one. */
function signsOf(id: Diagnosis, k: Known): Sign[] {
  const results = `Next results${near(k.next)}`;
  const two = (yes: string, no: string): Sign[] => [{ text: `${results}. ${yes}`, date: k.next }, { text: no, date: null }];
  /** What the company itself expects is a better yardstick than what happened last time. */
  const forecast = k.forecast ? 'Compare them with its own forecast, quoted on this page.' : null;
  switch (id) {
    case 'shrink_plan': case 'shrink': return two(forecast ?? (k.sales ? 'See whether the fall gets smaller or bigger.' : 'Look for the cost of the plan, and whether it has grown.'), id === 'shrink' ? 'A filing about closures or job cuts. That would show its answer is to cut cost.' : 'A second filing that adds to the plan’s cost. Then the first plan was not enough.');
    case 'refocus': return two('Look for what the savings are being spent on.', 'Sales start to fall. Then this is saving money, not moving it.');
    case 'thin': return two(k.kept === 'less' ? 'If profit grows slower than sales again, the squeeze is not over.' : 'See whether costs still grow faster than sales.', 'A one-off cost behind the drop. Then the problem goes away by itself.');
    case 'lag': return two('If it grows as fast as its field, the gap is closing.', 'Its field slows down too. Then the gap closes without a change on its side.');
    case 'grow': return two(forecast ?? 'If growth slows a lot, this reading no longer holds.', 'A plan to cut costs in spite of growth. Then the money is going somewhere else.');
    case 'recount': case 'new_sites': return two(`Compare the figure ${id === 'new_sites' ? 'for existing locations' : k.like?.words.replace(/^at /, 'for ') ?? 'without the change'} again, not the total.`, (k.like?.change ?? 1) < 0 ? 'That figure falls faster. Then the business itself is getting weaker.' : 'That figure falls too. Then the change in what is counted is not the whole story.');
    case 'new_boss': return k.boss?.pending ? [{ text: 'A filing with the start date. Until then the old plans stand.', date: null }, { text: 'Somebody else is named. Then the handover is not going to plan.', date: null }] : k.boss?.from ? [{ text: `The new ${k.boss.role} starts, planned for ${k.boss.from}.`, date: k.boss.date }, { text: 'The start date moves or somebody else is named. Then the handover is not going to plan.', date: null }] : two(`Listen for what the new ${k.boss?.role ?? 'person'} puts first.`, 'More departures in the same team. Then the change is bigger than one job.');
    case 'loss': return two('See whether the loss got smaller or bigger.', 'New borrowing or a sale of part of the business.');
    case 'trouble': case 'new_owner': case 'deal': return two('Look for the cost and the timetable.', 'A new filing with the SEC. Check this page again when there is one.');
    case 'steady': return two('Until then there is no reason to change your plans.', 'An announcement between results. Those come without warning.');
    case 'public_money': return k.publicMove !== null && k.publicMove < 0
      ? [{ text: 'A new contract or grant from the same agency. Then the fall was a matter of timing.', date: null }, { text: 'The next yearly total falls again. Then it is a trend.', date: null }]
      : [k.publicMove === null || k.publicMove >= 50 ? { text: 'One large award explains it all. Then it is a single project, not a trend.', date: null } : { text: 'The next yearly total rises again. Then it is a trend.', date: null }, { text: 'The agency’s budget is cut. Then this money is at risk.', date: null }];
    case 'record': return [{ text: 'A government contract, a grant or a funding round. That would show money, not only activity.', date: null }];
  }
}

/** Counts who says it and how old it is, then says whose reading it is. It never says how likely something is. */
function sureOf(id: Diagnosis, k: Known, facts: Fact[], now: number): Sure {
  const reading = id === 'record' && facts[0]?.kind === 'staffing' ? 'Outside firms planned to put IT people there, so it may buy this kind of help.' : READING[id](k);
  const filed = (f: Fact) => /^(?:SEC filing|Results release)$/.test(f.source);
  const sources = [...new Set(facts.map((f) => (filed(f) ? 'its own filings' : f.source)))];
  const newest = Math.max(0, ...facts.map((f) => Date.parse(f.published ?? f.date ?? '')).filter(Number.isFinite));
  const old = !newest || (now - newest) / DAY > 200 || facts.some((f) => f.id === 'sales' && f.date !== null && (now - Date.parse(f.date)) / DAY > 200);
  const numbers: Grade = { word: old ? 'Fair' : 'Solid', why: `from ${sources.length > 2 ? `${facts.some(filed) ? 'its own filings and ' : ''}${facts.some(filed) ? sources.length - 1 : sources.length} other public records`.replace(/^(\d+) other/, '$1') : sources.join(' and ')}${newest ? `, the newest from ${monthYear(new Date(newest).toISOString())}` : ''}` };
  // Only what the reading above really quotes counts as told.
  const told = (['grow', 'steady', 'shrink'].includes(id) && [k.cause, k.stated?.text, k.traffic && 'visits '].some((x) => !!x && reading.includes(x))) || (id === 'recount' && !!k.like);
  const thin = facts.length < 2 || id === 'record' || (['grow', 'shrink'].includes(id) && !told && k.kept === null && !k.backlog && !splitFits(k));
  const ours: Grade = told && !old ? { word: 'Solid', why: 'the company says so itself' }
    : { word: thin ? 'Thin' : 'Fair', why: `we worked it out from ${facts.length === 1 ? 'one fact' : `${facts.length} facts`}. The company does not say it` };
  const unknown = UNKNOWN[id](k);
  return { numbers, ours, reading, unknown: `We do not know ${unknown}` };
}

/** The facts that carry the point, strongest first. Others stay further down. */
const CARRY: Partial<Record<Diagnosis, FactKind[]>> = {
  trouble: ['bankruptcy', 'accounts', 'cyber'], new_owner: ['control'],
  shrink_plan: ['restructuring'], refocus: ['restructuring'], new_boss: ['ceo', 'cfo'], deal: ['deal'], loss: ['loss'], thin: ['profit_thin', 'profit_down'], public_money: ['grants', 'agencies', 'contracts_up', 'contracts_down'],
};
export function pointOf(k: Known, facts: Fact[], now: number): Point | null {
  const id = diagnose(k, facts, now);
  const carry = CARRY[id] ?? [];
  // These are the news whatever sales did.
  const first = ['trouble', 'new_owner', 'deal'].includes(id);
  const weight = (f: Fact) => (first && carry.includes(f.kind) ? 200 : f.id === 'sales' ? 100 : carry.includes(f.kind) ? 90 : f.kind === 'peers' && !k.counted ? 60 : 0) + f.points;
  // A second row about people adds nothing. A seat on the board decides nothing a reader could act on.
  const people = new Set<FactKind>(['ceo', 'cfo', 'executive']);
  const ranked = facts.filter((f) => (f.points >= 3 || (f.kind === 'finance_role' && f.points >= 2 && k.plan)) && f.kind !== 'board' && !(f.kind === 'peers' && id === 'recount' && k.like?.how !== 'without')
    // What it asks Washington for says little about a company whose figures we have.
    && !(f.kind === 'lobbying' && k.sales)
    // Next to a listed company's sales, a grant of a few million is nothing.
    && !(f.kind === 'grants' && k.sales && (f.amount ?? 0) < 1e8)).sort((a, b) => weight(b) - weight(a));
  const top = ranked.filter((f, i) => !(people.has(f.kind) && ranked.slice(0, i).some((x) => people.has(x.kind)))).slice(0, 3).map((f) => {
    const shown = { ...f, soWhat: soOf(f, id, k, facts.some((x) => x.kind === 'deal' && /acquisition|merger/i.test(`${x.title} ${x.quote}`) && ((x.quote && dealOf(x.quote, x.published ?? '', x.url)?.date) || x.date || '').slice(0, 10) <= (k.sales?.date ?? '9').slice(0, 10))) };
    if (f.kind === 'deal' && k.deal?.name && f.url === k.deal.url) shown.title = k.deal.what === 'left' ? `${k.deal.name} left the company` : `Bought ${k.deal.name}`;
    if (f.id !== 'sales') return shown;
    // Growth a year ago was that of a differently built company.
    if (id === 'recount') shown.detail = f.detail?.replace(/ A year ago it was growing .*$/, '') ?? null;
    // A number in the headline has to be on the page, in the company's own words.
    return k.basis && (id === 'recount' || id === 'new_sites') ? { ...shown, quote: k.basis.quote, url: k.basis.url, published: k.basis.date, source: 'Results release' } : shown;
  });
  if (top.length === 0) return null;
  // Weak facts are not the point of a page. The caller says what was and was not read instead.
  const words = headline(id, k) ?? (top.find((f) => f.lead && f.points >= 3)?.lead ?? null);
  return words === null ? null : { id, headline: words, facts: top, sure: sureOf(id, k, top, now), signs: signsOf(id, k) };
}
