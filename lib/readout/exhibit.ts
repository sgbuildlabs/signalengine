import type { HistoryPoint, RunRecord } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { Tone } from './brief-copy';
import { ahead, behind, keep, lowOfYear, splitFits } from './claims';
import { allParts, onceLine, partsLine, restName, restOf } from './explain';
import { aLoss, cutLine, dealLine, type Diagnosis, elsewhere, even, type Known, mover, oddLine, paceLine, slowLine } from './point';
import { DAY, grew, midSentence, money, moneyPair, monthYear, pct, signed } from './words';

/** The one chart of a page: the numbers behind the headline, picked by what explains most. */
export interface Exhibit {
  /** `rows`: one bar per name, side by side with zero. `time`: one bar per quarter. */
  form: 'rows' | 'time';
  /** A full sentence that says what the chart shows. */
  title: string;
  /** What is measured, and anything a reader has to know before comparing. */
  note: string;
  bars: Bar[];
  /** The same figures as a table. */
  table: { head: string[]; rows: string[][] };
  source: { label: string; url: string; date: string | null };
  /** The fact it shows, which then needs no card of its own. */
  stands: string | null;
}
export interface Bar { label: string; value: number; /** What is written next to it. Null: only on hover and in the table. */ text: string | null; tone: Tone | 'past'; full: string }

const QUARTERS = 6;
/** Changes smaller than this are no move in either direction. */
const STILL = 0.5;
const toneOf = (v: number): Tone => (Math.abs(v) < STILL ? 'ask' : v > 0 ? 'good' : 'hard');
const change = (now: number, before: number) => (before > 0 && now >= 0 ? (now / before - 1) * 100 : null);
/** Room for a few letters only. The table has it in full. */
const short = (v: number) => (v >= 1000 ? '>10×' : signed(v));
const cash = (n: number, currency: string) => `${n < 0 ? '−' : '+'}${money(Math.abs(n), currency)}`;

function byParts(k: Known, id: Diagnosis | null, sales: Fact, summary: string): Exhibit | null {
  const p = k.parts;
  if (!p || !splitFits(k)) return null;
  const own = p.own ? p.list.find((x) => x.name === p.own) : null;
  const line = partsLine(p);
  if (!own && !line) return null;
  // The largest move first. What is left over goes last, because nobody buys from it.
  const rest = restOf(p)?.name;
  const last = (x: { name: string }) => Number(x.name === rest || /^(?:Head office|Outside the)/.test(x.name));
  const list = allParts(p).map((x) => (x.name === rest ? { ...x, name: restName(p, x) } : x)).sort((a, b) => last(a) - last(b) || Math.abs(b.value - b.prior) - Math.abs(a.value - a.prior));
  const moved = (x: { value: number; prior: number }) => { const c = change(x.value, x.prior); return c === null ? 'no comparison' : signed(c); };
  const once = k.sales?.value && k.sales.prior ? onceLine(k.once, k.sales.value, k.sales.prior, p.currency, !!own) : null;
  const what = { segment: 'division', region: 'region', product: 'product' }[p.by];
  return {
    form: 'rows', title: own ? `${own.name} ${grew(change(own.value, own.prior) ?? 0)}. All of ${k.parent ?? 'the company'} ${grew(change(p.total, p.before) ?? 0)}` : summary.includes(line!) ? `Where the change came from, by ${what}` : line!,
    note: [`Change in ${p.period === 'year' ? 'yearly' : 'quarterly'} sales on a year earlier, by ${what}.`, k.days && `This one had ${k.days[0]} days, against ${k.days[1]}.`, k.partLike && `On a comparable basis, ${k.partLike.name} ${grew(k.partLike.change)}.`, id === 'recount' && k.like?.how === 'underlying' && `These are reported figures, not those ${k.like.words}.`, once && !summary.includes(once) && once].filter(Boolean).join(' '),
    bars: list.map((x) => ({ label: x.name, value: x.value - x.prior, text: `${cash(x.value - x.prior, p.currency)} (${moved(x)})`, tone: own && x !== own ? 'past' : toneOf(change(x.value, x.prior) ?? x.value - x.prior), full: `${x.name}: ${money(x.value, p.currency)}, against ${money(x.prior, p.currency)} a year earlier` })),
    table: { head: [what[0].toUpperCase() + what.slice(1), 'Sales', 'A year earlier', 'Change'], rows: [...list.map((x) => [x.name, money(x.value, p.currency), money(x.prior, p.currency), moved(x)]), ['Total', money(p.total, p.currency), money(p.before, p.currency), moved({ value: p.total, prior: p.before })]] },
    source: { label: sales.source, url: sales.url, date: sales.published },
    // The card also says how the figure without deals was found.
    stands: id === 'recount' || id === 'new_sites' ? null : 'sales',
  };
}

function byQuarter(points: HistoryPoint[], opts: { title: string; note: string; unit: string; say: (v: number) => string; tone: (v: number, yearAgo: number) => Tone; source: Fact; stands: string | null }): Exhibit | null {
  const last = points.at(-1);
  const yearAgo = last && points.find((p) => Math.abs((Date.parse(last.ts) - Date.parse(p.ts)) / DAY - 365) <= 25);
  if (!last || !yearAgo || points.length < 5) return null;
  const far = points.reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a));
  const when = (p: HistoryPoint) => new Date(p.ts).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return {
    form: 'time', title: opts.title, note: opts.note,
    bars: points.map((p) => ({ label: when(p), value: p.value, text: [last, yearAgo, far].includes(p) ? (p.value >= 1000 ? short(p.value) : opts.say(p.value)) : null, tone: p === last ? opts.tone(p.value, yearAgo.value) : 'past', full: `Quarter to ${monthYear(p.ts)}: ${opts.say(p.value)}` })),
    table: { head: ['Quarter to', opts.unit], rows: points.map((p) => [monthYear(p.ts), opts.say(p.value)]) },
    source: { label: opts.source.source, url: opts.source.url, date: opts.source.published }, stands: opts.stands,
  };
}

/** A point is worked out, so only its own page can have a chart. `summary` is the line above it, which it must not repeat. */
export function exhibitOf(_r: RunRecord, id: Diagnosis | null, k: Known, facts: Fact[], summary: string, /** The page has one card, so the chart replaces nothing. */ alone = false): Exhibit | null {
  const x = chartOf(id, k, facts, summary);
  const hidden = x && facts.find((f) => f.id === x.stands);
  if (!x) return null;
  // The card it replaces may hold a warning. It moves under the title.
  const middle = hidden?.kind === 'peers' && k.peers && !summary.includes('The middle company in its field') ? `The middle one of ${k.peers.of} other ${k.peers.group} ${grew(k.peers.median)}.` : null;
  // The card on net profit already names what left.
  const named = facts.some((f) => f.id === 'net' && f.soWhat?.includes(dealLine(k) ?? '–'));
  const extra = hidden && !alone ? [middle, !named && k.deal?.what === 'left' && dealLine(k), x.form === 'rows' && id !== 'slow' && (slowLine(k) ?? paceLine(k)), oddLine(k), hidden.soWhat].filter((t): t is string => !!t && !x.note.includes(t) && !summary.includes(t)) : [];
  // The steps speak of these cuts, so they stand somewhere on the page.
  const cuts = cutLine(k);
  if (cuts && !summary.includes(cuts)) extra.push(cuts);
  const c = { id: id ?? 'steady', facts, at: 'chart' };
  return { ...x, title: keep(x.title, k, c) ?? 'The figures behind the headline', note: keep([x.note, ...new Set(extra)].join(' '), k, c) ?? '' };
}
/** What growth did over the quarters shown, not only between the two ends. */
function growthTitle(k: Known, now: number, yearAgo: number, before: number): string {
  const level = (v: number) => `${v < 0 ? '−' : ''}${pct(v)}`;
  if (slowLine(k)) return `Growth slowed to ${level(now)}, from ${level(k.slowing!.from)} ${k.slowing!.when}`;
  if (Math.abs(now - yearAgo) < 1 && Math.abs(now - before) < 3) return `Growth is about where it was a year ago, at ${level(now)}`;
  // Up on a year ago and down on last time, or the other way round: both are said, and no direction.
  return now >= before - 0.5 === now > yearAgo ? `Growth went from ${level(yearAgo)} a year ago to ${level(now)}` : `Growth was ${level(now)}, against ${level(yearAgo)} a year ago and ${level(before)} the quarter before`;
}
export function chartOf(id: Diagnosis | null, k: Known, facts: Fact[], summary: string): Exhibit | null {
  const sales = facts.find((f) => f.id === 'sales');
  if (!sales || !k.sales || id === 'trouble' || id === 'new_owner') return null;
  const split = byParts(k, id, sales, summary);
  if (split) return split;
  const at = (all: HistoryPoint[]) => { const points = all.slice(-QUARTERS); return k.sales!.date && points.length > 0 && Math.abs(Date.parse(points.at(-1)!.ts) - Date.parse(k.sales!.date)) <= 5 * DAY ? points : []; };
  const profit = facts.find((f) => f.id === 'profit');
  const share = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;
  const settled = k.once.length === 0 && (id !== 'recount' || elsewhere(k) || k.like?.words === 'on a comparable basis') && !k.counted && k.deal?.what !== 'left';
  if (profit?.margins && k.margins && !k.cleanProfit && settled && k.kept && (id === 'thin' || id === 'profit')) {
    const [now, before] = k.margins;
    const chart = byQuarter(at(k.history.margin), { title: k.sales.currency === 'USD' ? `${k.name} keeps ${now.toFixed(1)} cents of each dollar it sells, against ${before.toFixed(1)} a year ago` : `${k.name} keeps ${now.toFixed(1)}% of its sales, against ${before.toFixed(1)}% a year ago`, note: 'Operating profit as a share of sales, by quarter.', unit: 'Share of sales kept', say: share, tone: (v, y) => toneOf(v - y), source: profit, stands: 'profit' });
    if (chart) return chart;
  }
  // Growth of a company that was put together differently a year ago is no comparison.
  if (settled && k.sales.yearAgo !== null) {
    const [points, paced] = [at(k.history.growth), even(k.history.growth)];
    const yearAgo = points.find((p) => Math.abs((Date.parse(points.at(-1)!.ts) - Date.parse(p.ts)) / DAY - 365) <= 25);
    const title = growthTitle(k, k.sales.change, k.sales.yearAgo, points.at(-2)?.value ?? k.sales.yearAgo);
    const chart = byQuarter(points, { title: summary.includes(title) || (!k.slowing && [yearAgo, points.at(-2)].some((p) => p && !paced.includes(p))) ? `Sales growth over the last ${points.length} quarters` : title,
      note: `Sales growth on a year earlier, by quarter.${points.some((p) => !paced.includes(p)) ? ' Not all of them had as many weeks as a year earlier.' : ''}`, unit: 'Sales growth', say: signed, tone: toneOf, source: sales, stands: id === 'recount' ? null : 'sales' });
    if (chart) return chart;
  }
  const field = facts.find((f) => f.kind === 'peers');
  if (k.rivals && field && k.rivals.list.length >= 4) {
    const { own, list } = k.rivals;
    const all = [{ name: k.name, value: own }, ...list.slice(0, 5)].sort((a, b) => b.value - a.value);
    return {
      form: 'rows', title: `${k.name} ${grew(own)}${Math.abs(own - k.sales.change) >= 0.5 && k.compared?.until ? ` in the quarter around ${monthYear(k.compared.until)}` : ''}. ${rivalLine(k)!}`, note: 'Sales growth on a year earlier, in the last quarter we can compare them in. The largest in its field, then the fastest.',
      bars: all.map((x) => ({ label: x.name, value: x.value, text: short(x.value), tone: x.name === k.name ? toneOf(own) : 'past', full: `${x.name}: ${signed(x.value)}` })),
      table: { head: ['Company', 'Sales growth'], rows: all.map((x) => [x.name, signed(x.value)]) }, source: { label: field.source, url: field.url, date: field.published }, stands: field.id,
    };
  }
  return null;
}
/** "GM grew 2.9%, Ford fell 2%": the two largest. */
export const rivalLine = (k: Known): string | null => (k.rivals && k.rivals.list.length >= 2 ? k.rivals.list.slice(0, 2).map((x) => `${x.name} ${grew(x.value)}`).join(', ') : null);

/** What would turn the reading. It tests the claim in the headline, so a page about something else than figures has its own sign. */
export function triggerOf(id: Diagnosis, k: Known): string | null {
  const s = k.sales;
  if (id === 'loss') return k.profit && k.profit.value < 0 ? `It makes ${k.profit.kind === 'operating_profit' ? 'an operating profit' : 'a profit before tax'} (now a loss of ${money(-k.profit.value, k.profit.currency)}).` : null;
  if (!s) return null;
  const p = k.profit;
  if (['thin', 'profit'].includes(id) || (id === 'grow' && k.kept === 'more' && !ahead(k) && !k.slowing)) {
    if (k.margins && k.margins[1] > 0 && k.kept) {
      // Next to nothing a year ago is no mark: profit could all but vanish before it is reached.
      const low = k.kept === 'more' && (k.margins[1] < 1 || k.margins[1] < k.margins[0] / 4);
      const [than, now] = [(low ? k.margins[0] / 2 : k.margins[1]).toFixed(1), k.margins[0].toFixed(1)];
      const [unit, sign] = s.currency === 'USD' ? [' cents of each dollar', ''] : ['% of its sales', '%'];
      if (than !== now) return `${k.name} keeps ${k.kept === 'less' ? 'more' : 'less'} than ${than}${unit}${low ? `, half of what it keeps now (${now}${sign})` : ` again (now ${now}${sign})`}.`;
    }
    if (id === 'thin' && k.costs !== null) return `Sales grow faster than costs again (now ${pct(s.change)} against ${pct(k.costs)}).`;
    const r = id !== 'grow' && ((id === 'profit' && mover(k)) || p || k.net);
    if (r && r.value > 0 && r.prior > 0 && r.change !== null) {
      const label = { operating_profit: 'Operating profit', pretax_profit: 'Profit before tax', net_result: 'Net profit' }[r.kind];
      const [now, then] = moneyPair(r.value, r.prior, r.currency);
      const how = r.clean ? ' without what came once' : '';
      // A quarter is held against the same one a year earlier, because some are low every year.
      if (r.change <= -2) return `${label} is higher than a year earlier again (now ${now}${how}, against ${then}).`;
      if (id === 'profit' && r.change >= 2) return `${label} for a ${s.period} drops below ${then}, the level of a year ago (now ${now}${how}).`;
      return s.change >= 1 ? `${label} grows as fast as sales again (now ${signed(r.change)}, against ${signed(s.change)}).` : null;
    }
  }
  if ((id === 'lag' || (id === 'grow' && ahead(k) && !k.slowing)) && k.peers) return `Growth ${behind(k) ? 'passes' : 'falls below'} the ${pct(k.peers.median)} of the middle company in its field (now ${signed(s.change)}).`;
  if (id === 'recount' && k.like?.how === 'week') return k.like.change >= 1 ? `Growth in the next quarter falls below ${pct(k.like.change / 2)}, half of this quarter’s rate per day (now ${signed(k.like.change)}).` : null;
  if (id === 'recount' && k.like) return `Growth ${midSentence(k.like.words)} ${k.like.change < 0 ? 'rises above' : 'falls below'} zero (now ${signed(k.like.change)}).`;
  if (id === 'slow' || (id === 'grow' && k.slowing)) return `Growth is back above ${pct(s.before ?? k.slowing!.from)}, its rate the quarter before (now ${signed(s.change)}).`;
  if (id === 'grow') {
    // The lowest of the last four quarters is a mark it has not passed. Without one, half of today's rate is.
    const low = lowOfYear(k) ?? 0;
    return low > 0 && low <= 0.85 * s.change && pct(low) !== pct(s.change) && s.before !== null ? `Growth falls below ${pct(low)}, its lowest in the last year (now ${signed(s.change)}).` : `Growth falls below ${pct(s.change / 2)}, half of what it is now (${signed(s.change)}).`;
  }
  if (id === 'profit' && p && p.value > 0 && p.prior < 0) return `It makes ${aLoss(p)} again (now a profit of ${money(p.value, p.currency)}).`;
  if (!['shrink', 'steady', 'profit'].includes(id) || !s.value || !s.prior || k.oddYearAgo) return null;
  const span = s.period === 'year' ? 'a year' : 'a quarter';
  return `Sales for ${span} ${s.change < 0 ? 'pass' : 'drop below'} ${money(s.prior, s.currency)}, the level of a year ago (now ${money(s.value, s.currency)}).`;
}
