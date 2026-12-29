import type { Fact } from './brief';
import type { FactKind } from './brief-copy';
import { chartOf } from './exhibit';
import { partsLine } from './explain';
import { REASON } from '@/lib/agents/release-text';
import { ahead, behind, beside, falls, heavyLoss, type Known, lowest, mover, ordersMoved, quietSeason, type Result, samePeriod, splitFits, unlike } from './known';
import { DAY, grew, list, money, moneyPair, monthYear, pct, possessive, rise, share, wordCount } from './words';

/**
 * The point of a page: one headline from figures and at most one certain event, the few lines under it, and the cards that
 * carry them. No cause is given in our words. What the company says stands on the cards, whole and in quotation marks.
 */
export type Diagnosis =
  /** Bankruptcy, unreliable accounts, a serious security incident. */
  | 'trouble' | 'new_owner' | 'merger' | 'new_boss'
  /** A restructuring plan by its own filing. */
  | 'plan'
  | 'loss' | 'shrink'
  /** Sells more, keeps less. */
  | 'thin'
  /** Sales moved little, and profit moved a lot. */
  | 'profit'
  /** Still growing, at less than half the pace. */
  | 'slow'
  | 'lag' | 'grow' | 'steady'
  /** No figures of its own to read, but public records about it. */
  | 'public_money' | 'record';

export interface Sign { text: string; date: string | null; /** The page that states the day. */ url?: string }
export interface Grade { word: 'Solid' | 'Fair' | 'Thin'; why: string }
/** Two questions, because right figures can carry a wrong reading. */
export interface Sure { numbers: Grade; ours: Grade; /** The line under the headline. */ reading: string; /** A full sentence. */ unknown: string }
export interface Point { id: Diagnosis; headline: string; facts: Fact[]; sure: Sure; signs: Sign[] }

const TROUBLE = new Set<FactKind>(['bankruptcy', 'accounts', 'cyber']);
/** An incident is the news for two months. After that the filing is a dated card. */
const lasting = (f: Fact, now: number) => TROUBLE.has(f.kind) && (f.kind !== 'cyber' || (now - Date.parse(f.date ?? '')) / DAY <= 60);
/** Sells more and earns less, or hardly more, by whichever profit it reports. */
const squeezed = (k: Known) => { const [s, p] = [k.sales!, k.profit?.change ?? null]; return k.kept === 'less' || k.collapsed || (p !== null && s.change > -1 && (p <= -3 || (s.change >= 3 && p < s.change / 2))); };

export function diagnose(k: Known, facts: Fact[], now: number): Diagnosis {
  const has = (...kinds: FactKind[]) => facts.some((f) => kinds.includes(f.kind) && f.points >= 4);
  if (facts.some((f) => lasting(f, now))) return 'trouble';
  if (has('control')) return 'new_owner';
  if (k.merger) return 'merger';
  if (k.boss) return 'new_boss';
  if (k.plan && !heavyLoss(k)) return 'plan';
  const s = k.sales;
  if (has('loss')) return 'loss';
  if (!s) {
    // A total that does not hold is not told. The profit is.
    if (second(k) && !has('results')) return 'profit';
    if (k.peers) return 'steady';
    // The subject of the page is the one that can lead it.
    const top = facts.filter((f) => f.rung && f.lead).sort((x, y) => y.points - x.points)[0];
    return top ? (CARRY.public_money!.includes(top.kind) ? 'public_money' : 'record') : 'steady';
  }
  if (s.change <= -1) return 'shrink';
  if (squeezed(k)) return 'thin';
  if (behind(k) && k.kept !== 'more' && (s.change < 5 || k.peers!.median >= 2 * s.change)) return 'lag';
  if (k.slowing && s.change < k.slowing.from / 2) return 'slow';
  if (s.change >= 5) return 'grow';
  return k.kept === 'more' || mover(k) ? 'profit' : 'steady';
}

// ---------- Figures in words ----------
export const LABEL: Record<Result['kind'], string> = { operating_profit: 'operating profit', pretax_profit: 'profit before tax', net_result: 'net profit' };
const LOSS: Record<Result['kind'], string> = { operating_profit: 'operating loss', pretax_profit: 'loss before tax', net_result: 'net loss' };
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const an = (p: Result, word: string) => `${p.kind === 'operating_profit' ? 'an' : 'a'} ${word}`;
const cash = (p: Result, v: number) => money(Math.abs(v), p.currency);
/** "an operating loss of $144M" */
const lossOf = (p: Result) => `${an(p, LOSS[p.kind])} of ${cash(p, p.value)}`;
/** "operating profit fell 21%", or both amounts when it crossed zero. */
function resultWords(p: Result): string {
  const [then, now] = moneyPair(Math.abs(p.prior), Math.abs(p.value), p.currency);
  if (p.value < 0) return p.prior < 0 ? `its ${LOSS[p.kind]} was ${now}, against ${then} a year earlier` : `it made ${an(p, LOSS[p.kind])} of ${now}, against a profit of ${then} a year earlier`;
  if (p.change === null) return `it made ${an(p, LABEL[p.kind])} of ${now}, against a loss of ${then} a year earlier`;
  return `${p.without ? `without a gain of ${money(p.without, p.currency)}, ` : ''}${LABEL[p.kind]} ${Math.abs(p.change) < 0.5 ? 'was flat' : p.change < 0 ? `fell ${share(p.change)}` : rise(p.change)}`;
}
const fullResult = (p: Result) => {
  const [then, now] = moneyPair(p.prior, p.value, p.currency);
  return `${cap(resultWords(p))}${p.change === null || Math.abs(p.change) < 0.5 || p.without ? '' : `${p.change >= 300 ? ',' : ''} from ${then} to ${now}`}.`;
};
/** Two rates side by side, to the tenth: close to zero they would both be flat. */
const both = (k: Known, first: string, then: string) => { const [a, b] = [k.sales!.change, k.stated!]; const verb = (v: number) => (v < 0 ? 'fell' : 'grew'); return `${verb(a)} ${pct(a)}${first} ${verb(a) === verb(b) ? '' : `${verb(b)} `}${pct(b)}${then}`; };
/** Every page tells the same rate, and both where the release gives another. */
const salesWords = (k: Known, own = 'its') => { const s = k.sales!; return `${own} revenue ${k.stated === null ? grew(s.change) : both(k, ' in its report and', ' in its results release')}${s.when === 'last quarter' && k.stated !== null ? '' : ` ${s.when}`}`; };
/** The profit that says most next to the sales figure. */
const second = (k: Known): Result | null => { const all = [k.profit, k.net].filter((p): p is Result => !!p && !p.over); return all.find((p) => p.value < 0 !== p.prior < 0) ?? (k.profit && !k.profit.over ? k.profit : null) ?? all[0] ?? null; };

function headline(id: Diagnosis, k: Known): string | null {
  const s = k.sales;
  const p = second(k);
  const figure = s ? `, and ${salesWords(k)}` : '';
  switch (id) {
    case 'merger': return `${k.name} signed ${k.merger!.amended ? 'an amended' : 'a'} merger agreement${figure}`;
    case 'new_boss': return `${k.boss!.does === 'comes' ? `${k.name} has named ${k.boss!.name} as chief executive` : `${k.boss!.name} leaves as chief executive of ${k.name}`}${figure}`;
    case 'plan': return `${k.name} filed a restructuring plan${figure}`;
    case 'trouble': case 'new_owner': case 'public_money': case 'record': return null;
  }
  if (!s) return k.peers ? `${possessive(k.name)} revenue ${grew(k.peers.own)}, and the middle company in its field ${grew(k.peers.median)}` : null;
  const own = possessive(k.name);
  if (id === 'loss' && p && p.value < 0) return `${k.name} made ${lossOf(p)}${k.stated === null ? ` ${s.when}` : ''}, and its revenue ${k.stated === null ? grew(s.change) : both(k, ' (report) or', ' (results release)')}`;
  if (id === 'lag' && k.stated === null) return `${salesWords(k, own)}, and the middle company in its field ${grew(k.peers!.median)}`;
  if (id === 'slow' && k.stated === null) return `${own} growth slowed to ${pct(s.change)}, from ${pct(k.slowing!.from)} ${k.slowing!.when}`;
  // Two rates or a result that crossed zero are enough for one line.
  if (k.stated !== null || !p || (p.change !== null && Math.abs(p.change) < 0.5 && Math.abs(s.change) < 0.5)) return salesWords(k, own);
  return `${p.change === null ? salesWords(k, own).replace(/ last quarter$/, '') : salesWords(k, own)}${id === 'thin' && (p.change ?? 0) < 0 && (k.sales?.change ?? 0) >= 0 ? ', but' : ', and'} ${shortResult(p)}`;
}
/** Where nothing else can be told, the amounts behind the headline are. */
const amounts = (p: Result) => { const [then, now] = moneyPair(p.prior, p.value, p.currency); return `${cap(LABEL[p.kind])} was ${now}, against ${then} a year earlier.`; };
/** Without the amount of a year ago, which stands on the card. */
const shortResult = (p: Result) => (p.change === null ? resultWords(p).replace(/, against (?:a (?:loss|profit) of )?\S+ a year earlier$/, p.value < 0 && p.prior < 0 ? '' : p.value < 0 ? ', after a profit a year earlier' : ', after a loss a year earlier') : resultWords(p));

// ---------- The lines under the headline ----------
const dates = (all: string[]) => list(all.map((d, i) => (i < all.length - 1 && d.slice(0, 4) === all.at(-1)!.slice(0, 4) ? new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : longDay(d))));
export const longDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const dealLine = (k: Known): string | null => (k.deal ? `${k.deal.split ? 'It split off part of its business' : `It completed ${k.deal.many ? 'several deals, the last' : 'a deal'}`} by ${longDay(k.deal.date)}.${k.deal.later ? ' The figures here end before that day.' : ''}${k.deal.moved ? ' Growth before and after that day does not compare.' : ''}` : null);
const jumpLine = (k: Known): string | null => (k.jump && !k.deal?.moved ? `Growth jumped in the quarter to ${monthYear(k.jump.end)}, from ${k.jump.from < 0 ? '−' : ''}${pct(k.jump.from)} to ${pct(k.jump.to)}.${k.peers && k.compared?.until && samePeriod(k) ? ` In the quarter around ${monthYear(k.compared.until)} the middle company in its field ${grew(k.peers.median)}.` : ''}` : null);
const peopleLines = (k: Known) => k.people.map((p) => `${p.dates.length > 1 ? 'Filings' : 'A filing'} of ${dates(p.dates)} ${p.dates.length > 1 ? 'are' : 'is'} about its ${p.role}.`);
const ratesLine = (k: Known) => (k.stated === null ? null : `Its report gives ${k.sales!.change < 0 ? 'a fall' : 'growth'} of ${pct(k.sales!.change)}. Its results release says ${pct(k.stated)}.`);
const weekLine = (k: Known): string | null => {
  const s = k.sales;
  if (!k.days || !s) return null;
  const per = s.value && s.prior ? (s.value / k.days[0] / (s.prior / k.days[1]) - 1) * 100 : null;
  return `This quarter had ${k.days[0]} days, against ${k.days[1]} a year earlier.${per === null ? '' : ` Per day, revenue ${grew(per)}.`}`;
};
export const slowLine = (k: Known): string | null => (k.slowing && !unlike(k) ? `Growth slowed to ${pct(k.sales!.change)}, from ${pct(k.slowing.from)} ${k.slowing.when}.` : null);
const seasonLine = (k: Known): string | null => (quietSeason(k) ? `This is a quiet quarter for it: revenue was ${money(k.sales!.value!, k.sales!.currency)}, against ${money(k.sales!.peak!, k.sales!.currency)} in its biggest of the last four. It lost money a year earlier too.` : null);
export const oddLine = (k: Known): string | null => (k.oddYearAgo ? 'A year ago it made an unusual loss, so take this comparison with care.' : null);
const lowLine = (k: Known) => { const n = lowest(k); return n === null ? null : `Growth of ${pct(k.sales!.change)} is the lowest of the last ${n} quarters.`; };
/** The run of falls up to now, as a count. */
const fallsLine = (k: Known): string | null => { const f = falls(k); return f.row === 0 || k.sales!.change > -0.5 ? null : f.row >= 3 ? `Revenue has been below a year earlier for ${f.row === f.of ? 'at least ' : ''}${f.row} quarters in a row.` : f.times >= 2 ? `Revenue was below a year earlier in ${f.times} of the last ${f.of} quarters.` : null; };
const ordersLine = (k: Known) => (ordersMoved(k) ? `Revenue under contract but not yet earned ${grew(k.backlog!.change)} to ${money(k.backlog!.value, k.sales!.currency)}.` : null);
const splitLine = (k: Known): string | null => { const t = k.parts && splitFits(k) ? partsLine(k.parts) : null; return t && `${t}.`; };
const beforeLine = (k: Known) => { const v = k.sales?.before; return v == null || k.days || slowLine(k) || grew(v) === grew(k.sales!.change) ? null : `The quarter before, revenue ${grew(v)}.`; };
const fieldLine = (k: Known) => (k.peers && (behind(k) || ahead(k)) ? `The middle company in its field ${grew(k.peers.median)}.` : null);

/** What has to be known before the figures are used comes first, then as many figures as fit. */
function readingOf(id: Diagnosis, k: Known, title: string, facts: Fact[]): string {
  const [s, p, n] = [k.sales, k.profit, k.net];
  const first = [...peopleLines(k), k.merger && `It reported the merger agreement on ${longDay(k.merger.date)}.`, k.plan && `It reported ${id === 'plan' ? 'the' : 'a restructuring'} plan on ${longDay(k.plan)}.`, (s || p) && dealLine(k), s && jumpLine(k), seasonLine(k), oddLine(k), s && title.includes('results release') ? null : ratesLine(k), weekLine(k)].filter((t): t is string => !!t);
  const apart = beside(p, n);
  const told = (r: Result) => title.includes(shortResult(r)) || title.includes(lossOf(r));
  const amount = s?.value && s.prior ? `Revenue was ${moneyPair(s.value, s.prior, s.currency)[0]}, against ${moneyPair(s.value, s.prior, s.currency)[1]} a year earlier.` : null;
  const results = [n && (apart || !p) && !n.over ? n : null, p && !p.over ? p : null].filter((r): r is Result => !!r && (r.change === null || Math.abs(r.change) >= 0.5));
  const shown = facts.some((f) => f.id === 'sales') && (facts.length === 1 || chartOf(k, facts, '')?.stands !== 'sales');
  // A loss at the bottom under a profit above it changes how everything else reads.
  const lines = [!s && k.total ? `Revenue was ${money(k.total.value, k.total.currency)} in the ${k.period} to ${longDay(k.total.end)}.` : null, ...results.filter((r) => !s || !told(r)).map((r) => (s || !told(r) ? fullResult(r) : amounts(r))), id === 'slow' ? null : slowLine(k), splitLine(k), fallsLine(k), lowLine(k), facts.some((f) => f.kind === 'peers') ? null : fieldLine(k), ordersLine(k),
    // Without its own card the amount is told here, before anything on another quarter.
    shown ? null : amount, beforeLine(k)].filter((t): t is string => !!t);
  const kept: string[] = [];
  const room = Math.max(24, 48 - wordCount(first.join(' ')));
  for (const t of lines) if (kept.length < 3 && wordCount([...kept, t].join(' ')) <= room) kept.push(t);
  if (first.length + kept.length === 0 && amount) kept.push(amount);
  if (!s && k.compared?.until) kept.push(`The comparison is for the quarter around ${monthYear(k.compared.until)}.`);
  return [...first, ...kept].join(' ') || 'The figures and filings behind this are below.';
}

const FIGURES = 'These figures show what moved, not why.';
const REASONS = 'We quote the reasons the company gives and do not check them.';
const UNKNOWN: Partial<Record<Diagnosis, string>> = {
  trouble: 'A filing shows what was reported, not what follows from it.', new_owner: 'A filing shows what was reported, not what follows from it.', merger: 'A signed agreement is not a completed one.', new_boss: 'A filing shows what was decided, not what will change.',
  plan: 'A filing shows what was decided, not what follows from it.', public_money: 'These records show public money only, not its other income.', record: 'These records show activity, not its income.',
};
/** Counts who says it and how old it is, then says whose reading it is. It never says how likely something is. */
function sureOf(id: Diagnosis, k: Known, facts: Fact[], now: number, title: string): Sure {
  const filed = (f: Fact) => /^(?:SEC filing|Results release)$/.test(f.source);
  // The figures are its own. A public record from today does not make them newer.
  const [own, others] = [facts.filter(filed), [...new Set(facts.filter((f) => !filed(f)).map((f) => f.source))]];
  const newest = Math.max(0, ...(own.length ? own : facts).map((f) => Date.parse(f.published ?? f.date ?? '')).filter(Number.isFinite));
  const records = others.length > (own.length ? 1 : 2) ? `${others.length}${own.length ? ' other' : ''} public records` : others.join(' and ');
  const old = !newest || (now - newest) / DAY > 200 || facts.some((f) => f.id === 'sales' && f.date !== null && (now - Date.parse(f.date)) / DAY > 200);
  return {
    numbers: { word: old ? 'Fair' : 'Solid', why: `from ${own.length ? 'its own filings' : records}${newest ? `, the newest from ${monthYear(new Date(newest).toISOString())}` : ''}${own.length && others.length ? `${newest ? ', and from' : ' and'} ${records}` : ''}` },
    ours: { word: facts.length < 2 || id === 'record' ? 'Thin' : 'Fair', why: `we worked it out from ${facts.length === 1 ? 'one fact' : `${facts.length} facts`}` },
    reading: id === 'record' && facts[0]?.kind === 'staffing' ? 'These are plans in visa filings, not contracts.' : ['record', 'public_money'].includes(id) && !k.sales ? publicReading(id, k) : readingOf(id, k, title, facts), unknown: UNKNOWN[id] ?? (facts.some((f) => ['sales', 'profit', 'told'].includes(f.id) && REASON.test(f.quote ?? '')) ? REASONS : FIGURES),
  };
}
const publicReading = (id: Diagnosis, k: Known) => (id === 'record' ? 'This comes from public records, not from its own accounts.' : k.publicMove === null ? 'This is public money on record. Its other income is not in it.' : `That is ${k.publicMove < 0 ? 'less' : 'more'} public money than the year before. Its other income is not in it.`);

/** What would turn the reading. It tests the figure in the headline. */
export function triggerOf(id: Diagnosis, k: Known): string | null {
  const s = k.sales;
  const p = second(k);
  if (!s && !p) return null;
  if (s && unlike(k)) return 'Growth a year after the deal, when both quarters have it in them.'.replace('the deal', k.deal?.moved ? 'the deal' : 'the jump');
  if (id === 'loss' && p && p.value < 0) return `It makes ${an(p, LABEL[p.kind])} (now a loss of ${cash(p, p.value)}).`;
  if ((id === 'thin' || id === 'profit') && p && p.value > 0 && p.prior > 0) {
    const [now, then] = moneyPair(p.value, p.prior, p.currency);
    const how = p.without ? ` without a gain of ${money(p.without, p.currency)}` : '';
    return p.value < p.prior ? `${cap(LABEL[p.kind])} is higher than a year earlier (now ${now}${how}, against ${then}).` : id === 'profit' ? `${cap(LABEL[p.kind])} for a ${k.period} drops below ${then}, as a year ago (now ${now}${how}).` : `${cap(LABEL[p.kind])} grows as fast as sales.`;
  }
  if (!s) return p!.value < 0 ? `It makes ${an(p!, LABEL[p!.kind])} (now a loss of ${cash(p!, p!.value)}).` : null;
  if (id === 'lag') return `Growth passes the ${pct(k.peers!.median)} of the middle company in its field (now ${s.change < 0 ? '−' : ''}${pct(s.change)}).`;
  if (id === 'slow') return `Growth is back above ${pct(k.slowing!.from)} (now ${pct(s.change)}).`;
  if (id === 'grow' && !unlike(k) && !k.days) return `Growth falls below ${pct(s.change / 2)}, half of what it is now (${pct(s.change)}).`;
  if (!s.value || !s.prior || k.oddYearAgo) return null;
  const [now, then] = moneyPair(s.value, s.prior, s.currency);
  return now === then ? null : `Sales for a ${s.period} ${s.change < 0 ? 'pass' : 'drop below'} ${then}, the level of a year ago (now ${now}).`;
}
function signsOf(id: Diagnosis, k: Known): Sign[] {
  const results: Sign | null = k.due && (k.sales || k.profit) ? { text: `New results come around ${k.due.about}. Compare them with the figures here.`, date: k.due.exact ? new Date(k.due.at).toISOString().slice(0, 10) : null } : null;
  const starts: Sign | null = k.boss?.date && k.boss.does === 'comes' ? { text: `${longDay(k.boss.date)}: the day its filing gives for the new chief executive.`, date: k.boss.date } : null;
  const own = (text: string): Sign => ({ text, date: null });
  const next = id === 'public_money' ? own('The next yearly total. It shows whether this was one award or a trend.') : id === 'record' ? own('A government contract or a grant. That would show money, not only activity.')
    : id === 'merger' ? own('A filing that the merger is completed, changed or called off.') : id === 'plan' ? own('A filing that changes the cost or the timing of the plan.')
      : ['trouble', 'new_owner'].includes(id) ? own('A new filing with the SEC on the same subject.') : k.people.length ? own('A new filing about its senior leadership.') : own('A new filing with the SEC between results.');
  return [starts, results, next].filter((x): x is Sign => !!x).slice(0, 3);
}

/** The facts that carry the point, strongest first. Others stay further down. */
const CARRY: Partial<Record<Diagnosis, FactKind[]>> = {
  trouble: ['bankruptcy', 'accounts', 'cyber'], new_owner: ['control'], plan: ['restructuring'], merger: ['signed'], new_boss: ['ceo'], public_money: ['grants', 'agencies', 'contracts_up', 'contracts_down'],
};
const SHOWN = 3;
/** Filings on the two top offices, a plan and a completed deal always have their card, however many other facts there are. The lines under the headline speak of them. */
const always = (f: Fact) => (['ceo', 'cfo', 'restructuring'].includes(f.kind) && f.points > 0) || (f.kind === 'deal' && !!f.quote);
/** Three facts a reader sees, and every filing on a top office. The chart stands in for one of them, so that one comes on top. */
function choose(id: Diagnosis, k: Known, facts: Fact[]): Fact[] {
  const carries = (f: Fact) => (CARRY[id] ?? []).includes(f.kind) || (f.id === 'profit' && ['thin', 'profit', 'loss'].includes(id)) || (f.id === 'net' && second(k) === k.net);
  const yearly = k.sales?.value ? k.sales.value * (k.sales.period === 'quarter' ? 4 : 1) : null;
  const fits = (f: Fact) => f.kind !== 'board' && (f.points >= 3 || carries(f) || always(f))
    // One trial says nothing about a company that does not live from them, and neither does what it asks Washington for.
    && !(f.kind === 'trials' && k.sales && !/drug|medical device/.test(k.peers?.group ?? '') && /\b1 clinical trial\b/.test(f.title)) && !(f.kind === 'lobbying' && k.sales)
    // Next to a listed company's sales, a grant of a few million is nothing, and neither is a contract below a hundredth of them.
    && !(f.kind === 'grants' && k.sales && (f.amount ?? 0) < 1e8) && !(f.kind === 'agencies' && yearly !== null && (f.amount ?? 0) < yearly / 100);
  const weight = (f: Fact) => (carries(f) ? (CARRY[id] ? 300 : 150) : f.id === 'sales' ? 200 : f.id === 'profit' ? 100 : f.kind === 'deal' || f.id === 'net' ? 60 : always(f) ? 90 : f.kind === 'peers' ? (id === 'lag' ? 180 : k.jump && samePeriod(k) ? 120 : behind(k) || ahead(k) ? 50 : -50) : 0) + f.points;
  const list = facts.filter(fits).sort((a, b) => weight(b) - weight(a));
  const profit = facts.find((f) => f.id === 'profit');
  if (profit && !list.includes(profit) && list.length < SHOWN) list.push(profit);
  const stands = chartOf(k, [...list, ...facts], '')?.stands;
  const cards = list.filter((f) => f.id !== stands && !(always(f) && !carries(f))).slice(0, SHOWN);
  return list.filter((f) => cards.includes(f) || always(f) || f.id === stands);
}
export function pointOf(k: Known, facts: Fact[], now: number): Point | null {
  const id = diagnose(k, facts, now);
  const top = choose(id, k, facts);
  if (top.length === 0) return null;
  const carry = CARRY[id];
  const lead = (all: Fact[]) => all.find((f) => f.lead && f.points >= 3)?.lead ?? null;
  // A borrowed headline has to be about the same subject as the rest of the page.
  const words = headline(id, k) ?? (['profit', 'loss'].includes(id) ? top.find((f) => f.id === 'profit')?.lead : null) ?? lead(carry ? top.filter((f) => carry.includes(f.kind)) : top);
  if (words === null) return null;
  const signs = signsOf(id, k);
  return { id, headline: words, facts: top, sure: sureOf(id, k, top, now, words), signs };
}
