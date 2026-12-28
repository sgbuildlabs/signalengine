import type { HistoryPoint, RunRecord } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { Tone } from './brief-copy';
import { onceLine, partsLine } from './explain';
import { type Diagnosis, type Known, splitFits } from './point';
import { DAY, grew, midSentence, money, monthYear, pct, signed } from './words';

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

function byParts(k: Known, parent: string, id: Diagnosis | null, sales: Fact, summary: string): Exhibit | null {
  const p = k.parts;
  if (!p || !splitFits(k)) return null;
  const own = p.own ? p.list.find((x) => x.name === p.own) : null;
  const line = partsLine(p);
  if (!own && !line) return null;
  // The largest move first. Head office goes last, because nobody buys from it.
  const list = [...p.list].sort((a, b) => Number(/^Head office/.test(a.name)) - Number(/^Head office/.test(b.name)) || Math.abs(b.value - b.prior) - Math.abs(a.value - a.prior));
  const moved = (x: { value: number; prior: number }) => { const c = change(x.value, x.prior); return c === null ? 'no comparison' : signed(c); };
  const once = k.sales?.value && k.sales.prior ? onceLine(k.once, k.sales.value, k.sales.prior, p.currency, !!own) : null;
  const what = { segment: 'division', region: 'region', product: 'product' }[p.by];
  return {
    form: 'rows', title: own ? `${own.name} ${grew(change(own.value, own.prior) ?? 0)}. All of ${parent} ${grew(change(p.total, p.before) ?? 0)}` : summary.includes(line!) ? `Where the change came from, by ${what}` : line!,
    note: [`Change in ${p.period === 'year' ? 'yearly' : 'quarterly'} sales on a year earlier, by ${what}.`, once].filter(Boolean).join(' '),
    bars: list.map((x) => ({ label: x.name, value: x.value - x.prior, text: `${cash(x.value - x.prior, p.currency)} (${moved(x)})`, tone: own && x !== own ? 'past' : toneOf(change(x.value, x.prior) ?? x.value - x.prior), full: `${x.name}: ${money(x.value, p.currency)}, against ${money(x.prior, p.currency)} a year earlier` })),
    table: { head: [what[0].toUpperCase() + what.slice(1), 'Sales', 'A year earlier', 'Change'], rows: [...list.map((x) => [x.name, money(x.value, p.currency), money(x.prior, p.currency), moved(x)]), ['Total', money(p.total, p.currency), money(p.before, p.currency), moved({ value: p.total, prior: p.before })]] },
    source: { label: sales.source, url: sales.url, date: sales.published },
    // The card also says how the figure without deals was found.
    stands: id === 'recount' || id === 'new_sites' ? null : 'sales',
  };
}

const series = (r: RunRecord, type: string): HistoryPoint[] => {
  const now = r.raw_signals.find((s) => s.signal_type === type);
  return [...(r.series.find((s) => s.signal_type === type)?.points ?? []), ...(now ? [{ ts: now.timestamp, value: now.raw_value }] : [])].slice(-QUARTERS);
};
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
export function exhibitOf(r: RunRecord, id: Diagnosis | null, k: Known, facts: Fact[], summary: string, /** The page has one card, so the chart replaces nothing. */ alone = false): Exhibit | null {
  const x = chartOf(r, id, k, facts, summary);
  const hidden = x && facts.find((f) => f.id === x.stands);
  if (!x || !hidden || alone) return x;
  // The card it replaces may hold a warning. It moves under the title.
  const middle = hidden.kind === 'peers' && k.peers ? `The middle one of ${k.peers.of} other ${k.peers.group} ${grew(k.peers.median)}.` : null;
  const slowing = / ((?:A year ago it was growing|The quarter before, it grew) .*)$/.exec(hidden.detail ?? '')?.[1];
  const market = hidden.kind === 'peers' && /market does not explain/.test(summary);
  // The bars of the last quarters show the slowdown themselves.
  const extra = [middle, x.form === 'rows' && slowing?.replace(/\bit (was growing|grew)\b/, `${k.name} $1`), !market && hidden.soWhat].filter((t): t is string => !!t && !x.note.includes(t) && !summary.includes(t));
  return { ...x, note: [x.note, ...extra].join(' ') };
}
function chartOf(r: RunRecord, id: Diagnosis | null, k: Known, facts: Fact[], summary: string): Exhibit | null {
  const sales = facts.find((f) => f.id === 'sales');
  if (!sales || !k.sales || id === 'trouble' || id === 'new_owner') return null;
  const split = byParts(k, r.entity.parent ?? 'the company', id, sales, summary);
  if (split) return split;
  const at = (type: string) => { const points = series(r, type); return k.sales!.date && points.length > 0 && Math.abs(Date.parse(points.at(-1)!.ts) - Date.parse(k.sales!.date)) <= 5 * DAY ? points : []; };
  const profit = facts.find((f) => f.id === 'profit');
  const share = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;
  const level = (v: number) => `${v < 0 ? '−' : ''}${pct(v)}`;
  const settled = k.once.length === 0 && id !== 'recount' && !k.counted && k.deal?.what !== 'left';
  const plainProfit = !k.refund && !k.oneOff && !k.cleanProfit && !r.evidence.some((e) => e.figure?.kind === 'sales' && e.figure.restated);
  if (profit?.margins && !profit.unusual && settled && plainProfit && (id === 'thin' || (k.kept === 'more' && k.sales.change < 5)) && k.kept) {
    const [now, before] = profit.margins;
    const chart = byQuarter(at('operating_margin'), { title: `${k.name} keeps ${now.toFixed(1)} cents of each dollar it sells, against ${before.toFixed(1)} a year ago`, note: 'Operating profit as a share of sales, by quarter.', unit: 'Share of sales kept', say: share, tone: (v, y) => toneOf(v - y), source: profit, stands: 'profit' });
    if (chart) return chart;
  }
  // Growth of a company that was put together differently a year ago is no comparison.
  if (settled && k.sales.yearAgo !== null) {
    const [now, before] = [k.sales.change, k.sales.yearAgo];
    const chart = byQuarter(at('revenue_growth'), { title: Math.abs(now - before) < 1 ? `Growth is about where it was a year ago, at ${level(now)}` : now > before ? `Growth picked up from ${level(before)} a year ago to ${level(now)}` : `Growth went from ${level(before)} a year ago to ${level(now)}`,
      note: 'Sales growth on a year earlier, by quarter.', unit: 'Sales growth', say: signed, tone: toneOf, source: sales, stands: 'sales' });
    if (chart) return chart;
  }
  const field = facts.find((f) => f.kind === 'peers');
  if (k.rivals && field && k.rivals.list.length >= 4) {
    const { own, list } = k.rivals;
    const all = [{ name: k.name, value: own }, ...list.slice(0, 5)].sort((a, b) => b.value - a.value);
    return {
      form: 'rows', title: `${k.name} ${grew(own)}. ${rivalLine(k)!}`, note: 'Sales growth on a year earlier, in the last quarter most of them have reported. The largest in its field, then the fastest.',
      bars: all.map((x) => ({ label: x.name, value: x.value, text: short(x.value), tone: x.name === k.name ? toneOf(own) : 'past', full: `${x.name}: ${signed(x.value)}` })),
      table: { head: ['Company', 'Sales growth'], rows: all.map((x) => [x.name, signed(x.value)]) }, source: { label: field.source, url: field.url, date: field.published }, stands: field.id,
    };
  }
  return null;
}
/** "GM grew 2.9%, Ford fell 2%": the two largest. */
export const rivalLine = (k: Known): string | null => (k.rivals && k.rivals.list.length >= 2 ? k.rivals.list.slice(0, 2).map((x) => `${x.name} ${grew(x.value)}`).join(', ') : null);

/** What would turn the reading, as a figure from a year ago to hold the next one against. */
export function triggerOf(id: Diagnosis, k: Known): string | null {
  const s = k.sales;
  if (!s) return null;
  if (k.margins && k.margins[1] > 0 && (id === 'thin' || (id === 'grow' && k.kept === 'more' && s.change < 5)) && k.kept) return `${k.name} keeps ${id === 'thin' ? 'more' : 'less'} than ${k.margins[1].toFixed(1)} cents of each dollar again (now ${k.margins[0].toFixed(1)}).`;
  if (id === 'thin' && k.costs !== null) return `Sales grow faster than costs again (now ${pct(s.change)} against ${pct(k.costs)}).`;
  if (id === 'lag' && k.peers) return `Growth passes the ${pct(k.peers.median)} of the middle company in its field (now ${signed(k.peers.own)}).`;
  const span = s.period === 'year' ? 'a year' : 'a quarter';
  if (['shrink', 'shrink_plan', 'steady', 'loss'].includes(id) && s.value && s.prior && s.change < 0) return `Sales for ${span} pass ${money(s.prior, s.currency)}, the level of a year ago (now ${money(s.value, s.currency)}).`;
  if (id === 'recount' && k.like) return `Growth ${midSentence(k.like.words)} ${k.like.change < 0 ? 'rises above' : 'falls below'} zero (now ${signed(k.like.change)}).`;
  // Growth that got better would only make the reading stronger.
  if (s.yearAgo !== null && s.change - s.yearAgo >= 0.5 && s.yearAgo > 0) return `Growth drops back below the ${pct(s.yearAgo)} of a year ago (now ${signed(s.change)}).`;
  if (s.change >= 0 && s.value && s.prior && s.value > s.prior) return `Sales for ${span} drop below ${money(s.prior, s.currency)}, the level of a year ago (now ${money(s.value, s.currency)}).`;
  return null;
}
