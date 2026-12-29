import type { HistoryPoint } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { Tone } from './brief-copy';
import { allParts, partsLine, restName, restOf } from './explain';
import { even, type Known, splitFits, unlike } from './known';
import { oddLine, slowLine } from './point';
import { DAY, grew, money, monthYear, pct, signed } from './words';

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

function byParts(k: Known, sales: Fact, summary: string): Exhibit | null {
  const p = k.parts;
  if (!p || !splitFits(k)) return null;
  const own = p.own ? p.list.find((x) => x.name === p.own) : null;
  const line = partsLine(p);
  if (!own && !line) return null;
  // The largest move first. What is left over goes last, because nobody buys from it.
  const rest = restOf(p)?.name;
  const last = (x: { name: string }) => Number(x.name === rest || /^(?:Head office|Outside the)/.test(x.name));
  const parts = allParts(p).map((x) => (x.name === rest ? { ...x, name: restName(p, x) } : x)).sort((a, b) => last(a) - last(b) || Math.abs(b.value - b.prior) - Math.abs(a.value - a.prior));
  const moved = (x: { value: number; prior: number }) => { const c = change(x.value, x.prior); return c === null ? 'no comparison' : signed(c); };
  const what = { segment: 'division', region: 'region', product: 'product' }[p.by];
  return {
    form: 'rows', title: own ? `${own.name} ${grew(change(own.value, own.prior) ?? 0)}. All of ${k.parent ?? 'the company'} ${grew(change(p.total, p.before) ?? 0)}` : summary.includes(line!) ? `Where the change came from, by ${what}` : line!,
    note: [`Change in ${p.period === 'year' ? 'yearly' : 'quarterly'} sales on a year earlier, by ${what}.`, k.days && `This one had ${k.days[0]} days, against ${k.days[1]}.`].filter(Boolean).join(' '),
    bars: parts.map((x) => ({ label: x.name, value: x.value - x.prior, text: `${cash(x.value - x.prior, p.currency)} (${moved(x)})`, tone: own && x !== own ? 'past' : toneOf(change(x.value, x.prior) ?? x.value - x.prior), full: `${x.name}: ${money(x.value, p.currency)}, against ${money(x.prior, p.currency)} a year earlier` })),
    table: { head: [what[0].toUpperCase() + what.slice(1), 'Sales', 'A year earlier', 'Change'], rows: [...parts.map((x) => [x.name, money(x.value, p.currency), money(x.prior, p.currency), moved(x)]), ['Total', money(p.total, p.currency), money(p.before, p.currency), moved({ value: p.total, prior: p.before })]] },
    source: { label: sales.source, url: sales.url, date: sales.published }, stands: 'sales',
  };
}

function byQuarter(points: HistoryPoint[], opts: { title: string; note: string; unit: string; say: (v: number) => string; tone: (v: number) => Tone; source: Fact; stands: string | null }): Exhibit | null {
  const last = points.at(-1);
  const yearAgo = last && points.find((p) => Math.abs((Date.parse(last.ts) - Date.parse(p.ts)) / DAY - 365) <= 25);
  if (!last || !yearAgo || points.length < 5) return null;
  const far = points.reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a));
  const when = (p: HistoryPoint) => new Date(p.ts).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return {
    form: 'time', title: opts.title, note: opts.note,
    bars: points.map((p) => ({ label: when(p), value: p.value, text: [last, yearAgo, far].includes(p) ? (p.value >= 1000 ? short(p.value) : opts.say(p.value)) : null, tone: p === last ? opts.tone(p.value) : 'past', full: `Quarter to ${monthYear(p.ts)}: ${opts.say(p.value)}` })),
    table: { head: ['Quarter to', opts.unit], rows: points.map((p) => [monthYear(p.ts), opts.say(p.value)]) },
    source: { label: opts.source.source, url: opts.source.url, date: opts.source.published }, stands: opts.stands,
  };
}

/** The chart of a page. `summary` is the line above it, which it must not repeat. */
export function exhibitOf(k: Known, facts: Fact[], summary: string, /** The page has one card, so the chart replaces nothing. */ alone = false): Exhibit | null {
  const x = chartOf(k, facts, summary);
  const hidden = x && !alone ? facts.find((f) => f.id === x.stands) : undefined;
  // The card it replaces may hold a warning. It moves under the title.
  const extra = hidden ? [slowLine(k), oddLine(k), hidden.soWhat].filter((t, i, all): t is string => !!t && !summary.includes(t) && all.indexOf(t) === i && !(t === slowLine(k) && x!.title.startsWith('Growth slowed'))) : [];
  return x && { ...x, note: [x.note, ...extra].join(' ') };
}
/** What growth did over the quarters shown, not only between the two ends. */
function growthTitle(k: Known, now: number, yearAgo: number, before: number): string {
  const level = (v: number) => `${v < 0 ? '−' : ''}${pct(v)}`;
  if (slowLine(k)) return `Growth slowed to ${level(now)}, from ${level(k.slowing!.from)} ${k.slowing!.when}`;
  if (Math.abs(now - yearAgo) < 1 && Math.abs(now - before) < 3) return `Growth is about where it was a year ago, at ${level(now)}`;
  // Up on a year ago and down on last time, or the other way round: both are said, and no direction.
  return now >= before - 0.5 === now > yearAgo ? `Growth went from ${level(yearAgo)} a year ago to ${level(now)}` : `Growth was ${level(now)}, against ${level(yearAgo)} a year ago and ${level(before)} the quarter before`;
}
export function chartOf(k: Known, facts: Fact[], summary: string): Exhibit | null {
  const sales = facts.find((f) => f.id === 'sales');
  if (!sales || !k.sales) return null;
  // The card with the company's own sentence stays in sight.
  const stands = sales.quote ? null : 'sales';
  const split = byParts(k, sales, summary);
  if (split) return { ...split, stands };
  const points = k.history.growth.slice(-QUARTERS);
  const last = points.at(-1);
  if (k.sales.yearAgo !== null && k.sales.date && last && Math.abs(Date.parse(last.ts) - Date.parse(k.sales.date)) <= 5 * DAY) {
    const paced = even(k.history.growth);
    const yearAgo = points.find((p) => Math.abs((Date.parse(last.ts) - Date.parse(p.ts)) / DAY - 365) <= 25);
    const title = growthTitle(k, k.sales.change, k.sales.yearAgo, points.at(-2)?.value ?? k.sales.yearAgo);
    const plain = unlike(k) || summary.includes(title) || (!k.slowing && [yearAgo, points.at(-2)].some((p) => p && !paced.includes(p)));
    const chart = byQuarter(points, { title: plain ? `Sales growth over the last ${points.length} quarters` : title,
      note: `Sales growth on a year earlier, by quarter.${points.some((p) => !paced.includes(p)) ? ' Not all of them had as many weeks as a year earlier.' : ''}`, unit: 'Sales growth', say: signed, tone: toneOf, source: sales, stands });
    if (chart) return chart;
  }
  const field = facts.find((f) => f.kind === 'peers');
  if (k.rivals && field && k.rivals.list.length >= 4 && !unlike(k)) {
    const { own, list } = k.rivals;
    const all = [{ name: k.name, value: own }, ...list.slice(0, 5)].sort((a, b) => b.value - a.value);
    return {
      form: 'rows', title: `${k.name} ${grew(own)}${Math.abs(own - k.sales.change) >= 0.5 && k.compared?.until ? ` in the quarter around ${monthYear(k.compared.until)}` : ''}. ${list.slice(0, 2).map((x) => `${x.name} ${grew(x.value)}`).join(', ')}`, note: 'Sales growth on a year earlier, in the last quarter we can compare them in. The largest in its field, then the fastest.',
      bars: all.map((x) => ({ label: x.name, value: x.value, text: short(x.value), tone: x.name === k.name ? toneOf(own) : 'past', full: `${x.name}: ${signed(x.value)}` })),
      table: { head: ['Company', 'Sales growth'], rows: all.map((x) => [x.name, signed(x.value)]) }, source: { label: field.source, url: field.url, date: field.published }, stands: field.id,
    };
  }
  return null;
}
