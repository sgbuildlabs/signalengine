import type { EvidenceItem, Figure, HistoryPoint, Parts, PublicRecord, RecordKind, RunRecord } from '@/lib/types/contracts';
import { NO_PART } from '@/lib/agents/report-facts';
import type { Fact } from './brief';
import { withinItself } from './explain';
import { isRecent } from './leadership';
import { adds, quotesOf, salesForecast, type Told } from './quotes';
import { DAY, pct, shortDay } from './words';

/** What the records say, reduced to figures, dates and which filings exist. No sentence of a company is read for its meaning here. */

/** A profit figure of the same period as the sales. `change` is null when it crossed zero or stayed below it. */
export interface Result { kind: 'operating_profit' | 'pretax_profit' | 'net_result'; value: number; prior: number; change: number | null; currency: string; /** The gain listed in the accounts, taken out of `value`. */ without?: number; /** Larger than sales, so something other than sales is in it. */ over?: boolean }
export interface Known {
  name: string;
  /** What it belongs to, for a division. */
  parent: string | null;
  sales: { change: number; when: string; date: string | null; end: string | null; value: number | null; peak: number | null; prior: number | null; currency: string; /** Growth a year ago, unless the company was built differently then. */ yearAgo: number | null; /** Growth in the quarter before. */ before: number | null; period: 'quarter' | 'year' } | null;
  /** By quarter, the newest last. */
  history: { growth: HistoryPoint[]; margin: HistoryPoint[] };
  /** Growth is below the quarters before it and well below this earlier one. */
  slowing: { from: number; when: 'a year ago' | 'the quarter before' | 'two quarters before' } | null;
  profit: Result | null; net: Result | null;
  /** The total of the newest report when it has no growth to tell, and the kind of period it and the profit are for. */
  total: { value: number; currency: string; end: string } | null; period: 'quarter' | 'year';
  /** More than half of the profit is gone while sales held up. */
  collapsed: boolean;
  /** A year ago sales had dropped and it made a loss, so that quarter is no yardstick. */
  oddYearAgo: boolean;
  /** Share of sales kept as operating profit, now and a year ago. */
  margins: [now: number, before: number] | null;
  /** That share moved by a point or more. */
  kept: 'less' | 'more' | null;
  parts: Parts | null;
  /** The split of the last full report, when the newest results give only a total. */
  partsBefore: Parts | null;
  backlog: { value: number; prior: number; change: number } | null;
  /** Days in the quarter, now and a year ago, when they differ by a week. */
  days: [now: number, prior: number] | null;
  /** The figures of a year ago were changed since, or growth stepped up for a year and back. */
  restated: boolean;
  /** Purchases and sales completed in the last five quarters, by the day of the newest filing. */
  deal: Deal | null;
  /** Growth went up by 20 points or more in one of the last five quarters and stayed there. */
  jump: Jump | null;
  /** The rate its own release gives for the same quarter, when it is not ours. */
  stated: number | null;
  quotes: { sales: Told | null; profit: Told | null };
  peers: { own: number; median: number; weighted: number | null; of: number; group: string } | null;
  /** Companies in the same field by name, the largest first, and its own growth in that quarter. */
  rivals: { own: number; list: Array<{ name: string; value: number }> } | null;
  /** The last quarter the comparison covers. */
  compared: { own: number; until: string | null } | null;
  /** A new or leaving chief executive, only where one simple clause of the filing says so. */
  boss: { name: string; does: 'comes' | 'goes'; date: string | null } | null;
  /** Filings about the two top offices, whatever they say happened. */
  people: Array<{ role: Role; dates: string[] }>;
  merger: { date: string; amended: boolean } | null;
  plan: string | null;
  /** The next results: a day from a year ago, or about a quarter after the last. */
  due: { at: number; about: string; exact: boolean } | null;
  /** The outlook on the page is about all sales. */
  forecast: boolean;
  /** How its public money moved on the year before, in percent. */
  publicMove: number | null;
}
export type Role = 'chief executive' | 'finance chief';
export interface Deal { date: string; many: boolean; /** All of them after the quarter we show. */ later: boolean; /** The newest was a part of the business leaving, not a purchase. */ split: boolean; /** Growth went another 8 points or more from the last quarter before one of them to a quarter after it. */ moved: boolean }
export interface Jump { end: string; from: number; to: number }

const recordsOf = (r: RunRecord, kind: RecordKind): Array<EvidenceItem & { record: PublicRecord }> => r.evidence.filter((e): e is EvidenceItem & { record: PublicRecord } => e.record?.kind === kind);
const daysBetween = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / DAY;
export const newestResults = (r: RunRecord) => r.evidence.filter((e) => e.event === '2.02').sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0] as EvidenceItem | undefined;
const pointsOf = (r: RunRecord, type: string): HistoryPoint[] => {
  const now = r.raw_signals.find((s) => s.signal_type === type);
  return [...(r.series.find((s) => s.signal_type === type)?.points ?? []), ...(now ? [{ ts: now.timestamp, value: now.raw_value }] : [])];
};
const about = (points: HistoryPoint[], end: string, days: number, slack: number) => points.find((p) => Math.abs(daysBetween(end, p.ts) - days) <= slack);

/** A plan older than this is often done, so it is a dated card and not the news. */
export const PLAN_DAYS = 120;
/** The filing says a separation is done. */
export const SPLIT_DONE = /\bcompleted\b[^.]{0,80}\b(?:separation|spin-?off)\b/i;
/** Five quarters: a purchase stays in the comparison with a year ago for four, and the results come out later. */
const DEAL_DAYS = 460;
export const isDeal = (e: EvidenceItem, name: string, now: number) => e.event === '2.01' && !!e.published_at && !withinItself(e.quote ?? '', name) && (now - Date.parse(e.published_at)) / DAY <= DEAL_DAYS;
export function dealIn(r: RunRecord, name: string, now: number, end?: string | null): Deal | null {
  const all = r.evidence.filter((e) => isDeal(e, name, now)).sort((a, b) => b.published_at!.localeCompare(a.published_at!));
  const points = pointsOf(r, 'revenue_growth');
  const newest = r.evidence.flatMap((e) => (e.figure?.kind === 'sales' && e.figure.period === 'quarter' && e.figure.change !== null ? [{ ts: e.figure.end ?? new Date(Date.parse(e.published_at!) - 40 * DAY).toISOString(), value: e.figure.change }] : [])).filter((n) => !points.some((p) => Math.abs(daysBetween(p.ts, n.ts)) < 45));
  const growth = even([...points, ...newest].sort((a, b) => a.ts.localeCompare(b.ts)));
  const moves = (day: string) => { const before = growth.filter((p) => p.ts < day).at(-1); return !!before && growth.some((p) => p.ts >= day && Math.abs(p.value - before.value) >= 8); };
  return all.length ? { date: all[0].published_at!, many: all.length > 1, later: !!end && all.every((e) => e.published_at! > end), split: SPLIT_DONE.test(all[0].quote ?? ''), moved: all.some((e) => moves(e.published_at!)) } : null;
}
/** Growth and history that belong to a total which does not hold go with it. */
const without = (r: RunRecord, sales: EvidenceItem, figure: Partial<Figure>): RunRecord => {
  const own = new Set(['revenue_growth', 'operating_margin']);
  return { ...r, raw_signals: r.raw_signals.filter((s) => !own.has(s.signal_type)), series: r.series.filter((s) => !own.has(s.signal_type)),
    evidence: r.evidence.filter((e) => e.record?.kind !== 'peers').map((e) => (e === sales ? { ...e, parts: undefined, figure: { ...e.figure!, ...figure } } : e)) };
};
/** Totals that do not fit the other figures of the same quarter are not told. Older runs hold some. */
export function coherent(r: RunRecord): RunRecord {
  const item = r.evidence.filter((e) => e.figure?.kind === 'sales' && e.figure.end && e.event !== '2.02').sort((a, b) => b.figure!.end!.localeCompare(a.figure!.end!))[0] as EvidenceItem | undefined;
  const s = item?.figure;
  if (!item || !s?.value || !s.end) return r;
  const same = (kind: Figure['kind']) => r.evidence.find((e) => e.figure?.kind === kind && e.figure.end && e.figure.period === s.period && e.figure.currency === s.currency && Math.abs(daysBetween(e.figure.end, s.end!)) <= 5)?.figure;
  // A bank can tag its fees alone as revenue. Its profit then comes out larger than what it took in.
  const field = r.evidence.filter((e) => e.source === 'SECTOR').map((e) => e.title);
  const profit = same('pretax_profit') ?? same('operating_profit');
  if (profit?.value && profit.value > s.value && (field.length ? field.some((t) => /\bfinance and insurance\b/.test(t)) : profit.kind === 'pretax_profit')) return without(r, item, { value: null, prior: null, change: null });
  // The total of a year ago can be that of one segment. The share left after the cost of the goods then jumps, and nothing else bears the growth out.
  const gross = same('gross_profit');
  if (!s.prior || !gross?.value || !gross.prior || gross.prior < 0 || Math.abs(gross.value / s.value - gross.prior / s.prior) <= 0.06) return r;
  const release = newestResults(r);
  const late = release?.published_at ? daysBetween(release.published_at, s.end) : -1;
  const told = late >= 0 && late <= 80 ? quotesOf(release, [r.entity.name, r.entity.legal_name ?? '']).stated : null;
  const total = !!told?.amount && Math.abs(told.amount[0] - s.value) <= told.amount[1];
  const apart = told && (total || told.dated) && s.change !== null ? Math.abs(told.change - s.change) > 2 : !r.series.some((x) => x.signal_type === 'revenue_growth' && x.points.length >= 4);
  return apart ? without(r, item, { prior: null, change: total ? told!.change : null }) : r;
}
/** Growth by quarter with none missing, the newest last. */
function unbroken(points: HistoryPoint[]): HistoryPoint[] {
  const gap = points.reduce((at, p, i) => (i > 0 && daysBetween(p.ts, points[i - 1].ts) > 130 ? i : at), 0);
  return points.slice(gap);
}
export function jumpIn(growth: HistoryPoint[]): Jump | null {
  const all = unbroken(growth);
  for (let i = all.length - 1; i > 0 && i >= all.length - 5; i--) {
    const [from, to] = [all[i - 1].value, all[i].value];
    // A recovery from a slump is no purchase, and neither is a fast climb that got faster.
    if (to - from >= 20 && from <= 40 && from >= -10 && to >= 10 && all.slice(i).every((p) => p.value >= from + 15)) return { end: all[i].ts, from, to };
  }
  return null;
}

/** Quarters of 13 and 14 weeks do not compare. Older runs do not say how long theirs are, but the ends of the quarters around them do. */
function lengths(f: Figure | undefined, growth: HistoryPoint[]): [number, number] | null {
  const week = (d: [number, number]) => (Math.abs(d[0] - d[1]) >= 5 && Math.abs(d[0] - d[1]) <= 9 ? d : null);
  if (f?.days) return week(f.days);
  if (!f?.end || f.period !== 'quarter') return null;
  const [last, yearAgo] = [about(growth, f.end, 91, 12), about(growth, f.end, 365, 12)];
  const before = yearAgo && about(growth, yearAgo.ts, 91, 12);
  return last && yearAgo && before ? week([Math.round(daysBetween(f.end, last.ts)), Math.round(daysBetween(yearAgo.ts, before.ts))]) : null;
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
const resultOf = (f: Figure | null | undefined, sales: Figure | undefined): Result | null => {
  if (!f || f.value === null || f.prior === null || !['operating_profit', 'pretax_profit', 'net_result'].includes(f.kind)) return null;
  const without = f.gain && f.value > f.gain.value ? f.gain.value : undefined;
  const value = f.value - (without ?? 0);
  return { kind: f.kind as Result['kind'], value, prior: f.prior, change: value > 0 && f.prior > 0 ? (value / f.prior - 1) * 100 : null, currency: f.currency, ...(without !== undefined && { without }), ...(sales?.value && f.currency === sales.currency && value > sales.value && { over: true }) };
};
/** The next results come a year after the oldest whose day has not come round again. When that is too far off, it reports on another calendar now, and a quarter after the last is the best guess. */
function dueOf(r: RunRecord, now: number): Known['due'] {
  const dates = r.evidence.find((e) => e.results_dates)?.results_dates ?? [];
  if (!dates[3] || (now - Date.parse(dates[0])) / DAY >= 120) return null;
  const last = Date.parse(dates[0]);
  const byYear = dates.map((d) => Date.parse(d) + 364 * DAY).filter((d) => d > now && d - last <= 140 * DAY).at(-1);
  if (byYear) return { at: byYear, about: shortDay(byYear), exact: true };
  const at = last + 91 * DAY;
  const d = new Date(at);
  const third = d.getUTCDate() <= 10 ? 'early ' : d.getUTCDate() <= 20 ? 'mid-' : 'late ';
  return at > now ? { at, about: `${third}${d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })}`, exact: false } : null;
}
export function learn(record: RunRecord, name: string, facts: Fact[], now: number): Known {
  const r = coherent(record);
  const sales = facts.find((f) => f.id === 'sales');
  const change = sales?.change ?? null;
  const release = newestResults(r);
  const fresh = sales?.source === 'Results release';
  // The report on the same quarter follows weeks later. What the company said about that quarter still holds.
  const published = Date.parse(release?.published_at ?? '');
  const covered = fresh || (!!sales?.date && sales.period !== 'year' && published >= Date.parse(sales.date) && (published - Date.parse(sales.date)) / DAY <= 80);
  const own = [name, r.entity.legal_name ?? ''];
  const quotes = quotesOf(covered ? release : undefined, own);
  const item = !fresh ? r.evidence.find((e) => e.figure?.kind === 'sales' && e.figure.end !== null) : undefined;
  const f = item?.figure;
  const same = (kind: string) => { const x = r.evidence.find((e) => e.figure?.kind === kind && e.figure.end)?.figure; return f?.end && x?.end && Math.abs(daysBetween(x.end, f.end)) <= 5 ? x : null; };
  const [above, net, backlog] = [resultOf(same('operating_profit'), f) ?? resultOf(same('pretax_profit'), f), resultOf(same('net_result'), f), same('backlog')];
  // A split with a name nobody can read says nothing about the change.
  const readable = (p?: Parts) => (p && !p.list.some((x) => NO_PART.test(x.name)) ? p : null);

  const [growth, margin] = [pointsOf(r, 'revenue_growth'), pointsOf(r, 'operating_margin')];
  const end = f?.end ?? null;
  const days = lengths(f, growth);
  const restated = !!f?.restated || stepped(growth.map((p) => p.value));
  const yearAgo = end && !restated ? about(growth, end, 365, 25)?.value ?? null : null;
  const before = fresh ? r.raw_signals.find((s) => s.signal_type === 'revenue_growth')?.raw_value ?? null : end ? about(growth, end, 91, 21)?.value ?? null : null;
  const lossThen = end ? [about(margin, end, 456, 25), about(margin, end, 365, 25), about(margin, end, 274, 25)] : [];
  const profit = facts.find((x) => x.id === 'profit');
  const margins = !fresh && above?.kind === 'operating_profit' && !above.over && profit?.margins && profit.margins[1] > 0 && !profit.unusual ? profit.margins : null;
  const points = margins ? margins[0] - margins[1] : 0;
  const collapsed = !!above && change !== null && change > -5 && above.prior > 0 && above.value < above.prior / 2;

  const peers = recordsOf(r, 'peers')[0];
  const field = peers?.record;
  const signed = facts.find((x) => x.kind === 'signed' && (now - Date.parse(x.date!)) / DAY <= 183);
  const top = facts.filter((x) => (x.kind === 'ceo' || x.kind === 'cfo') && x.points > 0);
  const people = (['ceo', 'cfo'] as const).flatMap((kind) => { const dates = top.filter((x) => x.kind === kind).map((x) => x.date!).sort(); return dates.length ? [{ role: kind === 'ceo' ? 'chief executive' as const : 'finance chief' as const, dates }] : []; });
  const certain = top.filter((x) => x.kind === 'ceo' && x.post?.sure && isRecent(x.date!, x.post.sure.date, now)).sort((a, b) => Number(b.post!.sure!.does === 'comes') - Number(a.post!.sure!.does === 'comes') || b.date!.localeCompare(a.date!))[0]?.post?.sure ?? null;
  const publicMoney = facts.filter((x) => x.rung === 3 && ['grants', 'contracts_up', 'contracts_down', 'agencies'].includes(x.kind)).sort((a, b) => b.points - a.points)[0];
  // Net sales next to a larger total revenue are another figure, and so is its rate.
  const told = quotes.stated?.amount && f?.value && Math.abs(quotes.stated.amount[0] - f.value) > quotes.stated.amount[1] ? null : quotes.stated;
  // A rate far from ours that names no year compares with something else. Nobody can tell what, so neither it nor its sentence is shown.
  const loose = !!told && !told.dated && change !== null && Math.abs(told.change - change) > 2;
  // A rate rounded to whole points is not another rate.
  const stated = !fresh && !loose && told && change !== null && Math.abs(told.change - change) > 0.3 && change.toFixed(told.decimals) !== told.change.toFixed(told.decimals) ? told.change : null;
  return {
    name, parent: r.entity.parent ?? null,
    sales: change === null ? null : { change, when: sales!.when ?? 'last quarter', date: sales!.date, end, value: f?.value ?? null, peak: f?.peak ?? null, prior: f?.prior ?? null, currency: f?.currency ?? 'USD', yearAgo, before: restated ? null : before, period: f?.period ?? 'quarter' },
    history: { growth, margin }, slowing: sales?.slowing ?? null, profit: above, net, collapsed, total: change === null && f?.value && f.end ? { value: f.value, currency: f.currency, end: f.end } : null, period: f?.period ?? 'quarter',
    oddYearAgo: !!sales?.unusual || ((yearAgo ?? 0) <= -10 && !!lossThen[1] && lossThen[1].value < 0 && lossThen.every((p) => !p || p === lossThen[1] || p.value > 0)),
    margins, kept: collapsed ? null : points <= -1 ? 'less' : points >= 1 ? 'more' : null,
    parts: readable(item?.parts), partsBefore: fresh ? readable(r.evidence.find((e) => e.figure?.kind === 'sales' && e.figure.end)?.parts) : null,
    backlog: backlog?.value != null && backlog.change !== null ? { value: backlog.value, prior: backlog.prior!, change: backlog.change } : null,
    days, restated, deal: dealIn(r, name, now, end ?? sales?.date), jump: change === null || days ? null : jumpIn(fresh ? [...growth, { ts: sales!.date!, value: change }] : growth),
    stated, quotes: { sales: quotes.sales && !loose && (fresh || stated !== null || adds(quotes.sales.text, own)) ? quotes.sales : null, profit: quotes.profit },
    peers: field?.value != null && field.prior !== null ? { own: field.value, median: field.prior, weighted: field.weighted ?? null, of: field.of ?? 0, group: /\bof \d+ other (.+?) (?:grew|fell|barely)\b/.exec(peers.title)?.[1] ?? 'similar companies' } : null,
    rivals: field?.value != null && change !== null && Math.abs(field.value - change) < 1.5 ? { own: Math.abs(field.value - change) <= 0.1 ? change : field.value, list: (field.names ?? []).flatMap((n) => (typeof n.value === 'number' ? [{ name: n.name, value: n.value }] : [])) } : null,
    compared: field?.value != null ? { own: field.value, until: field.until ?? null } : null,
    boss: certain, people, merger: signed ? { date: signed.date!, amended: /\bamended and restated\b/i.test(signed.quote ?? '') } : null,
    plan: facts.find((x) => x.kind === 'restructuring' && (now - Date.parse(x.date!)) / DAY <= PLAN_DAYS)?.date ?? null, due: dueOf(r, now),
    forecast: covered && !!release?.said?.some((s) => s.about === 'outlook' && salesForecast(s.text, own)), publicMove: publicMoney?.move ?? null,
  };
}

// ---------- What the figures support ----------
/** A split of another total would explain something that is not on the page. */
export const splitFits = (k: Known): boolean => {
  const p = k.parts;
  const shown = p?.own ? p.list.find((x) => x.name === p.own)?.value : p?.total;
  return !!shown && !!k.sales?.value && Math.abs(shown / k.sales.value - 1) <= 0.01;
};
/** Growth that moved with a deal, or jumped, does not compare with others or with its own past. */
export const unlike = (k: Known): boolean => !!k.deal?.moved || !!k.jump;
export const samePeriod = (k: Known) => !!k.sales && !!k.compared && Math.abs(k.compared.own - k.sales.change) < (k.sales.prior === null ? 0.6 : 0.25) && !(k.compared.until && k.sales.end && Math.abs(daysBetween(k.compared.until, k.sales.end)) > 100);
/** How it stands against its field: the middle company, and where most of the money went. */
const apart = (k: Known, side: 1 | -1) => !!k.peers && !unlike(k) && !k.days && samePeriod(k) && (k.peers.own - k.peers.median) * side > 5 && k.peers.weighted !== null && (k.peers.own - k.peers.weighted) * side > 5;
export const behind = (k: Known) => apart(k, -1);
export const ahead = (k: Known) => apart(k, 1);
/** Growth quarter after quarter with none missing, the newest last. */
export const pace = (k: Known): number[] => {
  const s = k.sales;
  if (!s || s.period === 'year' || k.days) return [];
  const at = Date.parse(s.end ?? '') || Date.parse(s.date ?? '') - 40 * DAY;
  return unbroken([...even(k.history.growth).filter((p) => at - Date.parse(p.ts) > 45 * DAY), { ts: new Date(at).toISOString(), value: s.change }]).map((p) => p.value);
};
/** In how many of the last quarters sales fell, and for how many in a row up to now. */
export const falls = (k: Known): { row: number; times: number; of: number } => {
  const all = pace(k).slice(-8);
  return { row: all.length - 1 - all.reduce((at, v, i) => (v >= 0 ? i : at), -1), times: all.filter((v) => v < 0).length, of: all.length };
};
/** How many quarters the newest growth is the lowest of, nine or more. */
export const lowest = (k: Known): number | null => { const all = pace(k); const now = all.at(-1); const low = Math.min(...all.slice(0, -1)); return now !== undefined && all.length >= 9 && !unlike(k) && !k.restated && now > 0 && now < low && pct(now) !== pct(low) ? all.length : null; };
/** Revenue under contract, when it is worth a quarter of the sales and moved by a tenth. Orders of a company put together differently a year ago are no comparison. */
export const ordersMoved = (k: Known) => !!k.backlog && !k.restated && !unlike(k) && !!k.sales?.value && k.backlog.value >= k.sales.value / (k.sales.period === 'year' ? 4 : 1) && Math.abs(k.backlog.change) >= 10;
/** It lost at least a quarter of what it sold. */
/** It loses money now, as a year ago, in a quarter with less than half the sales of its biggest. That is a season, not yet trouble. */
export const quietSeason = (k: Known) => !!k.profit && k.profit.value < 0 && k.profit.prior < 0 && !!k.sales?.value && !!k.sales.peak && k.sales.value < k.sales.peak / 2;
export const heavyLoss = (k: Known) => !quietSeason(k) && !!k.profit && !!k.sales?.value && k.profit.value <= -0.25 * k.sales.value;
/** How the result after everything stands to the profit above it: a loss under a profit, a move the other way, or a profit that moved by a quarter more money. Percentages of a small profit prove nothing. */
export function beside(above: { value: number; prior: number } | null, net: { value: number; prior: number } | null): 'loss' | 'against' | 'further' | null {
  if (!above || !net) return null;
  if (net.value < 0 && above.value > 0) return 'loss';
  const [a, n] = [above, net].map((x) => (x.prior ? ((x.value - x.prior) / Math.abs(x.prior)) * 100 : 0));
  if (a * n < 0) return Math.abs(n) >= 1 ? 'against' : null;
  return above.value > 0 && net.value > 0 && Math.abs(n) >= 10 + Math.abs(a) && Math.abs(net.value - net.prior) >= 1.25 * Math.abs(above.value - above.prior) ? 'further' : null;
}
/** The profit that moved most among those that can be compared. */
export const mover = (k: Known): Result | null => [k.profit, k.net].find((p) => p && (p.change === null || Math.abs(p.change) >= 10)) ?? null;
