import type { EvidenceItem, PublicRecord, RecordKind, RunRecord, Said } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { FactKind } from './brief-copy';
import { DAY, grew, monthYear, pct, possessive, shortDay } from './words';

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

export interface Sign { text: string; date: string | null }
export interface Sure { word: 'Solid' | 'Fair' | 'Thin'; why: string; reading: string; unknown: string }
export interface Point { id: Diagnosis; headline: string; facts: Fact[]; sure: Sure; signs: Sign[] }

/** What the records say, reduced to what the rules and the advice need. */
export interface Known {
  name: string;
  sales: { change: number; when: string; date: string | null } | null;
  /** The same change without deals and currency, or at locations open a year or more. */
  like: { change: number; how: 'underlying' | 'existing' | 'without'; /** "at existing locations" */ words: string } | null;
  /** The first reason given is a change in what is counted. */
  counted: 'left' | 'joined' | 'week' | null;
  /** Places the company itself names for a fall. */
  where: string | null;
  plan: { cost: string | null; savings: string | null; until: string | null } | null;
  /** Whether it keeps a smaller or larger share of what it sells, unless a one-off explains it. */
  kept: 'less' | 'more' | null;
  peers: { own: number; median: number; of: number; group: string; date: string } | null;
  boss: { role: 'chief executive' | 'finance chief'; /** Still to come: "July 1" or "its first-quarter 2027 results". */ from: string | null; date: string | null } | null;
  /** The next results, from the day they came out a year ago. */
  next: string | null;
  /** It says refunds of import duties helped its margin. */
  refund: boolean;
  /** Its government contracts fell. */
  lessPublic: boolean;
}

/** Sentences may only come from the newest results or plan, never from an older one. */
export const said = (r: RunRecord, about: Said['about']): string | null => r.evidence.flatMap((e) => e.said ?? []).find((s) => s.about === about)?.text ?? null;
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
    if (/\bcompar|same[- ](?:store|restaurant|property)|identical|like-for-like|existing/i.test(comparable)) return of(changeIn(comparable), 'existing', 'at existing locations');
    const left = /^excluding (?:contributions? from |sales of |the impact of )?((?:[A-Z][\w®™-]*|and|,|the)(?:\s(?:[A-Z][\w®™-]*|and))*)(?=,)/i.exec(comparable)?.[1];
    return left && left.split(' ').length <= 5 && /[A-Z]/.test(left) ? of(changeIn(comparable.slice(comparable.indexOf(left) + left.length)), 'without', `without ${left}`) : null;
  }
  const organic = /((?:up|down|grew|rose|fell|increased|decreased|declined)\b[^.;]{0,60}?)(\d+(?:\.\d+)?)\s?(?:%|percent)\s+(?:on an )?organic/i.exec(reason ?? '');
  return organic ? of(changeIn(`${/(?:down|fell|decreased|declined)[^\d]*$/i.test(organic[1]) ? 'down' : 'up'} ${organic[2]}%`), 'underlying', 'without deals and currency') : null;
}
const CAUSE = /(?:due to|driven by|reflect(?:s|ed|ing)|as a result of|because of|attributable to|led by)\s+(.*)/i;
/** Only the first reason counts. What comes after "partially offset by" points the other way. */
export const firstCause = (text: string | null) => CAUSE.exec(text ?? '')?.[1]?.split(/,|;| partially | partly | offset | and /i)[0] ?? '';
const ONE_OFF = /impairment|goodwill|restructuring|mark-to-market|litigation|settlement|divest|gain (?:on|from)|loss on|charge|write-?down/i;

export function learn(r: RunRecord, name: string, facts: Fact[], now: number): Known {
  const sales = facts.find((f) => f.id === 'sales');
  const change = sales?.change ?? null;
  const reason = said(r, 'sales_reason');
  const like = likeOf(said(r, 'comparable'), reason);
  const cause = firstCause(reason);
  const plan = facts.some((f) => f.kind === 'restructuring');
  const profit = facts.find((f) => f.id === 'profit');
  const profitWords = said(r, 'profit_reason');
  const profitChange = profitWords && !ONE_OFF.test(firstCause(profitWords)) ? changeIn(profitWords) : null;
  // Results that are newer than the report say how profit moved; the report's own margins would be a quarter old.
  const fresh = sales?.source === 'Results release';
  // The report on the same quarter follows weeks later with the exact amounts. What the company said about that quarter still holds.
  const released = Date.parse(r.evidence.filter((e) => e.event === '2.02' && e.said).map((e) => e.published_at ?? '').sort().at(-1) ?? '');
  const covered = fresh || (!!sales?.date && released >= Date.parse(sales.date) && (released - Date.parse(sales.date)) / DAY <= 80);
  // After a loss or an unusually weak quarter, any profit looks like progress.
  const refund = /refund/i.test(said(r, 'margin_reason') ?? '');
  const fairBase = !refund && profit?.margins && profit.margins[1] > 0 && !profit.soWhat;
  const gap = fresh ? (profitChange !== null && change !== null && Math.abs(profitChange) < 200 ? (profitChange - change) / 4 : 0) : fairBase ? profit!.margins![0] - profit!.margins![1] : 0;
  const peers = recordsOf(r, 'peers')[0];
  const boss = facts.find((f) => f.kind === 'ceo' || f.kind === 'cfo');
  const dates = r.evidence.find((e) => e.results_dates)?.results_dates ?? [];
  // The fourth newest came out a year before the next one will.
  const next = dates[3] && (now - Date.parse(dates[0])) / DAY < 120 ? new Date(Date.parse(dates[3]) + 364 * DAY).toISOString().slice(0, 10) : null;
  const named = boss?.quote ? /effective (?:as of |on |upon )?((?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d)/i.exec(boss.quote)?.[1] : null;
  const start = named && Date.parse(named) > now ? new Date(`${named} UTC`).toISOString().slice(0, 10) : null;
  const after = boss?.quote ? /following (?:(?:the|its|our|announcement|release|publication|of|Company’s|Firm’s) )*((?:first|second|third|fourth)[- ]quarter (?:of )?(20\d\d)) (?:earnings|results)/i.exec(boss.quote) : null;
  const later = after && Number(after[2]) >= new Date(now).getUTCFullYear() ? `its ${after[1].toLowerCase()} results` : null;
  return {
    name,
    sales: change === null ? null : { change, when: sales!.when ?? 'last quarter', date: sales!.date },
    like: like === null || change === null || !covered ? null : like,
    counted: !covered ? null : /joint venture|licens(?:ed|ing) (?:model|business)|divest|\bsale of|sold|deconsolidat|spin-?off|separation|refranchis/i.test(cause) ? 'left' : /acqui(?:red|sition)|merger/i.test(cause) ? 'joined' : /53rd|extra week|additional week|fourteenth week|14th week/i.test(cause) ? 'week' : null,
    where: /declines? (?:in|across) ((?:[A-Z][\w&.’' ]*|, |and )+)/.exec(said(r, 'regions') ?? reason ?? '')?.[1]?.replace(/[\s.,]+$/, '') ?? null,
    plan: plan ? { cost: amountIn(said(r, 'plan_cost')), savings: amountIn(said(r, 'plan_savings')), until: stillAhead(lastYear(said(r, 'plan_when')), now) } : null,
    kept: gap <= -1 ? 'less' : gap >= 1 ? 'more' : null,
    peers: peers?.record.value != null && peers.record.prior !== null ? { own: peers.record.value, median: peers.record.prior, of: peers.record.of ?? 0, group: /\bof \d+ other (.+?) (?:grew|fell|barely)\b/.exec(peers.title)?.[1] ?? 'similar companies', date: peers.record.until ?? '' } : null,
    boss: boss ? { role: boss.kind === 'ceo' ? 'chief executive' : 'finance chief', from: start ? shortDay(start) : later, date: start } : null,
    next: next && Date.parse(next) > now ? next : null,
    refund, lessPublic: facts.some((f) => f.kind === 'contracts_down') && !facts.some((f) => f.kind === 'grants'),
  };
}

/** Whether its field explains the move. Two points of difference between companies mean little. */
export const against = (k: Known): 'field' | 'own' | null => {
  if (!k.peers || k.counted) return null;
  const gap = Math.abs(k.peers.own - k.peers.median);
  return gap <= 3 ? 'field' : gap > 5 ? 'own' : null;
};
const TROUBLE = new Set<FactKind>(['bankruptcy', 'accounts', 'cyber']);

export function diagnose(k: Known, facts: Fact[], now: number): Diagnosis {
  const has = (...kinds: FactKind[]) => facts.some((f) => kinds.includes(f.kind) && f.points >= 4);
  if (facts.some((f) => TROUBLE.has(f.kind))) return 'trouble';
  if (has('control')) return 'new_owner';
  const s = k.sales;
  if (s) {
    const apart = k.like && Math.abs(k.like.change - s.change) >= Math.max(3, Math.abs(s.change) / 2);
    if (apart && k.like!.how === 'existing' && s.change > k.like!.change && !k.counted) return 'new_sites';
    if (k.counted || apart) return 'recount';
    if (s.change <= -1) return k.plan ? 'shrink_plan' : 'shrink';
    if (k.plan) return 'refocus';
  } else if (k.plan) return 'shrink_plan';
  if (has('loss')) return 'loss';
  if (k.boss) return 'new_boss';
  // A purchase nobody could read about, or one from months ago, is a line on the page and not its point.
  if (facts.some((f) => f.kind === 'deal' && f.points >= 4 && f.quote && (now - Date.parse(f.date ?? '')) / DAY <= 90)) return 'deal';
  if (s && s.change >= 1 && k.kept === 'less') return 'thin';
  if (s && against(k) === 'own' && k.peers!.own < k.peers!.median) return 'lag';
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
  const samePeriod = k.peers && s && Math.abs(k.peers.own - s.change) < 1.5;
  switch (id) {
    case 'recount':
      if (like) return `${its} revenue ${grew(s!.change)}, but ${k.like!.change >= 0.5 && s!.change >= 0.5 ? `${pct(k.like!.change)} ${k.like!.words}` : `it ${like}`}`;
      return k.counted === 'joined' ? `${n} ${grew(s!.change)}, mostly by buying another business` : k.counted === 'week' ? `${its} ${pct(s!.change)} growth comes mostly from an extra week` : `${its} revenue ${grew(s!.change)} because part of the business is no longer counted`;
    case 'new_sites': return `${n} ${grew(s!.change)}, but ${k.like!.change < 0.5 ? 'not' : `only ${pct(k.like!.change)}`} at the locations it already had`;
    case 'shrink_plan': return !s ? (cost ? `${n} is spending ${cost} on a plan to restructure` : null) : cost ? `${n} is spending ${cost} to restructure while its sales ${moved}` : `${n} is restructuring while its sales ${moved}`;
    case 'refocus': return `${n} is cutting ${cost ? `at a cost of ${cost} ` : ''}while its sales ${Math.abs(s!.change) < 1 ? 'stand still' : moved}`;
    case 'shrink': return against(k) === 'own' && samePeriod && k.peers!.median > 0 ? `${its} sales fell ${pct(s!.change)}${whenOld} while its field grew ${pct(k.peers!.median)}` : against(k) === 'field' && samePeriod && k.peers!.median < 0 ? `${its} sales fell ${pct(s!.change)}${whenOld}, and so did most of its field` : k.kept === 'less' ? `${its} sales fell ${pct(s!.change)}${whenOld}, and profit fell faster` : k.kept === 'more' ? `${its} sales fell ${pct(s!.change)}${whenOld}, yet it keeps more of what it sells` : null;
    case 'thin': return `${its} sales grew ${pct(s!.change)}${whenOld}, but it keeps less of each dollar`;
    case 'loss': return s ? `${n} is losing money while its sales ${Math.abs(s.change) < 1 ? 'stand still' : moved}` : null;
    case 'new_boss': return `${n} is changing its ${k.boss!.role}${s ? ` while its sales ${Math.abs(s.change) < 1 ? 'stand still' : moved}` : ''}`;
    case 'lag': return samePeriod ? `${its} sales ${Math.abs(s!.change) < 1 ? 'stood still' : grew(s!.change)}${whenOld} while its field grew ${pct(k.peers!.median)}` : null;
    case 'grow': return against(k) === 'own' && samePeriod ? `${n} is growing ${k.peers!.own > k.peers!.median ? 'faster' : 'slower'} than its field: ${pct(s!.change)} against ${k.peers!.median < 0 ? '−' : ''}${pct(k.peers!.median)}` : k.kept === 'more' ? `${n} grew ${pct(s!.change)}${whenOld} and keeps more of each dollar` : null;
    default: return null;
  }
}

/** What a fact means for this company in particular. Nothing is said when the same line would fit any other. */
function soOf(f: Fact, id: Diagnosis, k: Known): string | null {
  if (f.id === 'sales') {
    if (id === 'recount') return k.counted === 'left' ? 'Do not read the fall as customers leaving.' : k.counted === 'joined' ? 'Do not read the rise as customers buying more.' : k.counted === 'week' ? 'Take the extra week out before you compare.' : `Quote the ${grew(k.like!.change).replace(/^\w+ /, '')} figure, not the reported one, when you talk about demand.`;
    if (id === 'new_sites') return 'The growth is in new openings, so that is where the spending is.';
    if (k.where) return `The company itself points at ${k.where}.`;
  }
  if (f.kind === 'restructuring' && k.plan) {
    const { savings, until } = k.plan;
    if (savings && until) return `Anything that helps reach ${savings.replace(/^about /, '')} of savings fits the plan. It runs to ${until}.`;
    if (until) return `Someone has to deliver this by ${until}.`;
  }
  if (f.id === 'profit' && k.refund && f.tone === 'good') return 'Part of this comes from refunds of import duties, by its own account.';
  if (f.kind === 'peers') {
    const older = k.sales && k.peers && Math.abs(k.peers.own - k.sales.change) >= 1.5 ? 'This compares an earlier quarter, the last one most of them have reported. ' : '';
    return `${older}${against(k) === 'own' ? 'This is its own story, not the market’s.' : against(k) === 'field' ? 'Most of this is the market, not the company.' : ''}`.trim() || null;
  }
  if ((f.kind === 'ceo' || f.kind === 'cfo') && k.boss) return k.boss.from ? `The current ${k.boss.role} still decides until ${k.boss.from}.` : null;
  return f.soWhat;
}

const READING: Record<Diagnosis, (k: Known) => string> = {
  trouble: () => 'normal plans are on hold until this is dealt with.',
  new_owner: () => 'decisions that were settled can be opened again by the new owner.',
  recount: (k) => ((k.like ? k.like.change > k.sales!.change : k.sales!.change < 0) ? 'demand is healthier than the reported number suggests.' : 'demand is not what the reported number suggests.'),
  new_sites: () => 'it is paying for openings, and the locations it has are not growing much.',
  shrink_plan: () => 'new spending has to help the plan or cut cost this year. Anything else will wait.',
  shrink: (k) => (against(k) === 'own' ? 'it is losing ground to others, so what wins customers back comes first.' : against(k) === 'field' ? 'its market is weak, so it has little control over the fall.' : 'cost comes before new projects until sales turn.'),
  refocus: () => 'it is moving money from one place to another, not running out of it.',
  deal: () => 'joining or separating the two businesses takes up its people this year.',
  thin: (k) => (k.kept === 'less' ? 'cost is the harder question here, not demand.' : 'growth is costing more than it used to.'),
  new_boss: (k) => (k.boss?.from ? 'big decisions can wait for the new person, small ones cannot.' : 'plans agreed before the change may be looked at again.'),
  loss: () => 'spending has to show how it brings profit closer.',
  lag: () => 'others in its field grow faster, so what wins customers comes first.',
  grow: (k) => (k.kept === 'more' ? 'it has money for what keeps growth going.' : 'keeping up with demand matters more than saving.'),
  steady: () => 'nothing here forces a decision this quarter.',
  public_money: (k) => (k.lessPublic ? 'it has less government work to pay for than a year ago.' : 'the funded work has a budget, an owner and an end date.'),
  record: () => 'this shows what it is working on, not what it will spend.',
};
const UNKNOWN: Record<Diagnosis, (k: Known) => string> = {
  trouble: () => 'how long it will take, and what it will cost.',
  new_owner: () => 'what the new owner wants to change.',
  recount: () => 'how each part of the business did on its own.',
  new_sites: () => 'whether the older locations are losing customers to the new ones.',
  shrink_plan: () => 'which teams and suppliers are affected.',
  shrink: (k) => (k.where ? 'what will be done about it, and by when.' : 'where the sales were lost.'),
  refocus: () => 'which teams lose money and which ones gain it.',
  deal: () => 'which systems, sites and suppliers will be kept.',
  thin: () => 'whether management sees it as a problem or as the price of growth.',
  new_boss: () => 'what the new person wants to change.',
  loss: () => 'how long it can go on like this.',
  lag: () => 'which customers or products it is missing out on.',
  grow: () => 'whether the growth comes from more customers or higher prices.',
  steady: () => 'anything it has not had to publish.',
  public_money: () => 'how much this matters next to its total income.',
  record: () => 'its sales, profit and plans, because it does not have to publish them here.',
};

const near = (iso: string | null) => (iso ? ` around ${shortDay(iso)}` : '');
/** One thing that would back the reading and one that would turn it, each with a date when there is one. */
function signsOf(id: Diagnosis, k: Known): Sign[] {
  const results = `Next results${near(k.next)}`;
  const two = (yes: string, no: string): Sign[] => [{ text: `${results}. ${yes}`, date: k.next }, { text: no, date: null }];
  const fall = k.sales ? pct(k.sales.change) : null;
  switch (id) {
    case 'shrink_plan': case 'shrink': return two(fall ? `A fall of more than ${fall} means tighter approvals. Less than that means the worst may be over.` : 'Look for the cost of the plan. If it has grown, expect tighter approvals.', id === 'shrink' ? 'A filing about closures or job cuts. Then the answer is cost, and we would say so here.' : 'A second filing that adds to the plan’s cost. Then the first plan was not enough.');
    case 'refocus': return two('Look for what the savings are being spent on.', 'If sales start to fall, this turns from moving money into saving it.');
    case 'thin': return two(k.kept === 'less' ? 'If profit grows slower than sales again, expect a cost program.' : 'Look at profit before sales.', 'A one-off cost behind the drop. Then the problem goes away by itself.');
    case 'lag': return two('If it grows as fast as its field, the gap is closing.', 'A new product, a price cut or an acquisition. Any of these would be its answer.');
    case 'grow': return two(`Growth above ${fall} backs this up. Less than half of that does not.`, 'A plan to cut costs in spite of growth. Then the money is going somewhere else.');
    case 'recount': case 'new_sites': return two(`Compare the figure ${id === 'new_sites' ? 'for existing locations' : k.like?.words.replace(/^at /, 'for ') ?? 'without the change'} again, not the total.`, 'If that figure falls too, demand is the problem after all.');
    case 'new_boss': return k.boss?.from ? [{ text: `The new ${k.boss.role} starts, planned for ${k.boss.from}.`, date: k.boss.date }, { text: 'The start date moves or somebody else is named. Then the handover is not going to plan.', date: null }] : two(`Listen for what the new ${k.boss?.role ?? 'person'} puts first.`, 'More departures in the same team. Then the change is bigger than one job.');
    case 'loss': return two('A smaller loss backs a slow recovery. A bigger one means cuts.', 'New borrowing or a sale of part of the business.');
    case 'trouble': case 'new_owner': case 'deal': return two('Look for the cost and the timetable.', 'A new filing with the SEC. Check this page again when there is one.');
    case 'steady': return two('Until then there is no reason to change your plans.', 'An announcement between results. Those come without warning.');
    case 'public_money': return [{ text: 'One large award explains it all. Then it is a single project, not a trend.', date: null }, { text: 'The next yearly total is lower. Then this was a one-off.', date: null }];
    case 'record': return [{ text: 'A government contract, a grant or a funding round. That would show money, not only activity.', date: null }];
  }
}

/** Counts who says it and how old it is. It never says how likely something is. */
function sureOf(id: Diagnosis, k: Known, facts: Fact[], now: number): Sure {
  const sources = [...new Set(facts.map((f) => (/^(?:SEC filing|Results release)$/.test(f.source) ? 'its own filings' : f.source)))];
  const newest = Math.max(0, ...facts.map((f) => Date.parse(f.published ?? f.date ?? '')).filter(Number.isFinite));
  const recent = (now - newest) / DAY <= 60;
  const word = sources.length >= 2 && facts.length >= 3 && recent ? 'Solid' : facts.length >= 2 ? 'Fair' : 'Thin';
  const from = sources.length === 1 ? `${facts.length === 1 ? 'one fact' : `${facts.length} facts`}, all from ${sources[0]}`.replace('one fact, all', 'one fact') : `${facts.length} facts from ${sources.length} separate sources`;
  return { word, why: `${from}${newest ? `, the newest from ${monthYear(new Date(newest).toISOString())}` : ''}`, reading: READING[id](k), unknown: UNKNOWN[id](k) };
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
  const ranked = facts.filter((f) => (f.points >= 3 || (f.kind === 'finance_role' && f.points >= 2 && k.plan)) && f.kind !== 'board' && !(f.kind === 'peers' && id === 'recount')
    // What it asks Washington for says little about a company whose figures we have.
    && !(f.kind === 'lobbying' && k.sales)).sort((a, b) => weight(b) - weight(a));
  const top = ranked.filter((f, i) => !(people.has(f.kind) && ranked.slice(0, i).some((x) => people.has(x.kind)))).slice(0, 4).map((f) => ({ ...f, soWhat: soOf(f, id, k) }));
  if (top.length === 0) return null;
  // Weak facts are not the point of a page. The caller says what was and was not read instead.
  const words = headline(id, k) ?? (top.find((f) => f.lead && f.points >= 3)?.lead ?? null);
  return words === null ? null : { id, headline: words, facts: top, sure: sureOf(id, k, top, now), signs: signsOf(id, k) };
}
