import { isHypothetical } from '@/lib/agents/text';
import type { Fact } from './brief';
import type { Step } from './steps';
import type { Exhibit } from './exhibit';
import { allParts, costInMoney, isAll, isShare, lowPart, OPEN_END, partWords, topPart } from './explain';
import { CONDUCT, surname } from './leadership';
import { type Diagnosis, even, type Known, type Result, type Sign, type Sure } from './point';
import { DAY, money, moneyPair, pct, wordCount } from './words';

/**
 * No sentence without its support. Each rule names a kind of claim and what has to be on record before it may stand.
 * The page is written with the same conditions, and every sentence passes through the rules once more before it is shown.
 */

// ---------- What the records support ----------
/** A split of another total would explain something that is not on the page. */
export const splitFits = (k: Known): boolean => {
  const p = k.parts;
  const shown = p?.own ? p.list.find((x) => x.name === p.own)?.value : p?.total;
  return !!shown && !!k.sales?.value && Math.abs(shown / k.sales.value - 1) <= 0.01;
};
/** The same company grew by the same rate in the same quarter. Only a rate the release rounded leaves room. */
const samePeriod = (k: Known) => !!k.sales && !!k.compared && Math.abs(k.compared.own - k.sales.change) < (k.sales.prior === null ? 0.6 : 0.25) && !(k.compared.until && k.sales.end && Math.abs(Date.parse(k.compared.until) - Date.parse(k.sales.end)) / DAY > 100);
/** The comparison with its field is about another quarter than the headline. */
export const otherQuarter = (k: Known) => !!k.compared && !!k.sales && !samePeriod(k);
/** How it stands against its field. A middle company that differs from where most of the money went is not the field. */
const gap = (k: Known) => (k.peers && !k.counted && samePeriod(k) ? k.peers.own - k.peers.median : null);
const apart = (k: Known, side: 1 | -1) => { const g = gap(k); return g !== null && g * side > 5 && k.peers!.weighted !== null && (k.peers!.own - k.peers!.weighted) * side > 5; };
export const behind = (k: Known) => apart(k, -1);
/** A business it bought is in these figures and was not in those of a year ago. */
export const boughtSince = (k: Known): boolean => { const d = k.deal; const end = Date.parse(k.sales?.end ?? k.sales?.date ?? ''); return !!k.joined || (!!d && d.what !== 'left' && (!d.date || (Date.parse(d.date) <= end && end - Date.parse(d.date) < 365 * DAY))); };
/** Growth that was bought wins no race. */
export const ahead = (k: Known) => apart(k, 1) && !boughtSince(k);
/** Behind, where sales say something about the company. Where they follow a market price, they mostly say what it sells. */
export const lags = (k: Known) => behind(k) && !k.commodity;
/** It fell while its field grew, in the last quarter both have. So wide a gap is worth showing a quarter later. */
export const farBehind = (k: Known) => otherQuarter(k) && !k.counted && !!k.peers && k.sales!.change < 0 && k.peers.own < 0 && k.peers.median > 0 && k.peers.median - Math.max(k.peers.own, k.sales!.change) > 15;
/** Its field explains most of a move only when nearly all those we can name moved with it. A middle company that happens to be near is no market. */
export const market = (k: Known): boolean => {
  const own = k.sales?.change ?? 0;
  if (k.counted || !samePeriod(k) || Math.abs(own) < 1 || !k.rivals || k.rivals.list.length < 4) return false;
  // What deals, currency or new places brought is not the market.
  if (k.like && Math.abs(k.like.change - own) >= Math.max(1, Math.abs(own) / 4)) return false;
  const covers = (v: number) => v * own > 0 && Math.abs(v) >= 0.67 * Math.abs(own);
  const sorted = k.rivals.list.map((x) => x.value).sort((a, b) => a - b);
  const middle = k.peers?.median ?? sorted[sorted.length >> 1];
  if (!covers(middle) || (own > 0 && slower(k))) return false;
  // One price moves a whole trade, by more here and less there. Everywhere else they have to stay together.
  return sorted.filter((v) => covers(v) && (k.commodity || Math.abs(v - middle) <= Math.max(3, Math.abs(middle) / 2))).length >= (k.commodity ? 0.6 : 0.75) * sorted.length;
};
/** It grew, but clearly less than the middle company did. */
const slower = (k: Known) => { const g = gap(k); return g !== null && k.peers!.median > 0 && k.peers!.own < 0.85 * k.peers!.median && -g >= 1; };
/** What it calls its own growth did not slow between its last two results. A reported pace that did comes from currency or deals. */
export const heldUp = (likes: Known['likes']) => !!likes && likes[0] >= likes[1] - 0.5;
const lastAt = <T>(list: T[], hit: (x: T, i: number) => boolean) => list.reduce((at, x, i) => (hit(x, i) ? i : at), -1);
/** Growth quarter after quarter with none missing, the newest last. */
const pace = (k: Known): number[] => {
  const s = k.sales;
  if (!s || s.period === 'year' || k.counted) return [];
  const at = Date.parse(s.end ?? '') || Date.parse(s.date ?? '') - 40 * DAY;
  const points = even(k.history.growth).map((p) => ({ at: Date.parse(p.ts), value: p.value })).filter((p) => at - p.at > 45 * DAY);
  const all = [...points, { at, value: s.change }];
  return all.slice(Math.max(0, lastAt(all, (p, i) => i > 0 && p.at - all[i - 1].at > 130 * DAY))).map((p) => p.value);
};
const FELL = -0.5;
/** Sales have fallen for three quarters in a row or more, or in three of four over two years. */
export const falling = (k: Known): { row: number; times: number; of: number } | null => {
  const all = pace(k);
  const row = all.length - 1 - lastAt(all, (v) => v > FELL);
  const times = all.filter((v) => v <= FELL).length;
  return row >= 3 || (row > 0 && all.length >= 8 && times >= 0.75 * all.length) ? { row, times, of: all.length } : null;
};
/** Growth of the quarter before, when it was half as fast again. */
export const fasterBefore = (k: Known): number | null => { const all = pace(k); const v = all.at(-2); return v !== undefined && v > 0 && v - all.at(-1)! >= 5 && v >= 1.5 * all.at(-1)! ? v : null; };
/** How many quarters the newest growth is the lowest of, nine or more. A part that left would explain it. */
export const lowest = (k: Known): number | null => { const all = pace(k); const now = all.at(-1); const low = Math.min(...all.slice(0, -1)); return now !== undefined && all.length >= 9 && k.sales!.before !== null && k.deal?.what !== 'left' && now > 0 && now < low && pct(now) !== pct(low) ? all.length : null; };
/** The lowest growth of the last four quarters, this one included. */
export const lowOfYear = (k: Known): number | null => { const all = pace(k).slice(-4); return all.length === 4 ? Math.min(...all) : null; };
/** Orders of a company that was put together differently a year ago are no comparison. */
const ordersCompare = (k: Known) => !k.restated && !(k.backlog!.change < 0 && k.deal && k.deal.what !== 'bought');
/** More work waits than a year ago, so it need not give way to keep a buyer. */
export const moreOrders = (k: Known) => (k.backlog?.change ?? 0) > 0;
/** Revenue under contract explains sales only when it is worth a quarter of them and moved the same way. */
const largeOrders = (k: Known) => !!k.backlog && ordersCompare(k) && !!k.sales?.value && k.backlog.value >= k.sales.value / (k.sales.period === 'year' ? 4 : 1);
export const ordersMatter = (k: Known) => largeOrders(k) && Math.abs(k.backlog!.change) >= 5 && k.backlog!.change * k.sales!.change > 0;
/** A move this large is told as a figure, whichever way sales went. */
export const ordersMoved = (k: Known) => largeOrders(k) && Math.abs(k.backlog!.change) >= 20;
/** A purchase or sale was completed in the very quarter that the figures cover. */
export const closedWithin = (k: Known) => { const [d, end] = [k.deal?.date, k.sales?.end]; const days = d && end && k.sales!.period === 'quarter' ? (Date.parse(end) - Date.parse(d)) / DAY : -1; return days >= 0 && days <= 92; };
/** It lost at least a quarter of what it sold. */
export const heavyLoss = (k: Known) => !!k.profit && !!k.sales?.value && k.profit.value <= -0.25 * k.sales.value;
/** No figure moved by a tenth or crossed zero, and there was a profit figure to look at. */
export const quiet = (k: Known) => !!k.sales && Math.abs(k.sales.change) < 5 && !!(k.profit ?? k.net) && [k.profit, k.net].every((p) => !p || (p.change !== null && Math.abs(p.change) < 10)) && !k.cutting && lowest(k) === null;
/** How the result after everything stands to the profit above it: a loss under a profit, a move the other way, or a profit that moved by a quarter more money. Percentages of a small profit prove nothing. */
export function beside(above: { value: number; prior: number } | null, net: { value: number; prior: number } | null): 'loss' | 'against' | 'further' | null {
  if (!above || !net) return null;
  if (net.value < 0 && above.value > 0) return 'loss';
  const [a, n] = [above, net].map((x) => (x.prior ? ((x.value - x.prior) / Math.abs(x.prior)) * 100 : 0));
  if (a * n < 0) return Math.abs(n) >= 1 ? 'against' : null;
  return above.value > 0 && net.value > 0 && Math.abs(n) >= 10 + Math.abs(a) && Math.abs(net.value - net.prior) >= 1.25 * Math.abs(above.value - above.prior) ? 'further' : null;
}
/** Only on the same basis: net profit still holds a gain that was taken out above. */
export const netApart = (k: Known) => { const x = beside(k.profit, k.net); return x === 'loss' || !k.profit?.clean ? x : null; };
export const netAgainst = (k: Known) => netApart(k) === 'against';
const kept = (k: Known) => (k.profit && k.sales?.value && k.sales.prior ? [k.profit.value / k.sales.value * 100, k.profit.prior / k.sales.prior * 100] : null);
/** The loss is ten cents of each dollar larger than a year ago and than the quarter before. One such quarter is no slow decline. */
const leapt = (k: Known): boolean => {
  const now = kept(k)?.[0];
  const back = (days: number) => k.history.margin.find((p) => Math.abs((Date.parse(k.sales!.end!) - Date.parse(p.ts)) / DAY - days) <= 25)?.value;
  return now !== undefined && now < 0 && k.profit!.kind === 'operating_profit' && !!k.sales!.end && [365, 91].every((d) => { const then = back(d); return then !== undefined && now < then - 10; });
};
/** A loss that is no sign of running out of money: the first after a profit, one odd quarter, or next to nothing beside sales. */
export const lossKind = (k: Known): 'turned' | 'leapt' | 'small' | null => { const p = k.profit; return !p || p.value >= 0 ? null : p.prior > 0 ? 'turned' : leapt(k) ? 'leapt' : k.sales?.value && -p.value < 0.02 * k.sales.value ? 'small' : null; };
/** A profit that crossed zero, fell by a tenth or rose by a quarter is told on every page, whatever its point is. */
export const sharp = (k: Known): Result | null => (k.sales ? [k.profit, k.net].find((p) => p && (p.change === null ? p.value < 0 !== p.prior < 0 : p.change <= -10 || p.change >= 25)) ?? null : null);
export const namesProfit = (text: string, p: Result) => new RegExp({ operating_profit: 'operating (?:profit|loss)', pretax_profit: '(?:profit|loss) before tax', net_result: 'net (?:profit|loss)|losing money' }[p.kind], 'i').test(text.replace(/(?:despite an?|is not why) [\w ]+/g, ''));
/** Advice about customers needs customers in the evidence. */
export const moreVisits = (k: Known) => (k.traffic?.visits ?? 0) >= 0.5;
export const priceOrVolumeKnown = (k: Known) => k.drivers.price || k.drivers.volume || !!k.traffic;
/** At least a quarter of the growth came with a business it bought, and how much is on record. */
export const mostlyBought = (k: Known) => !!k.sales?.value && !!k.sales.prior && k.sales.change >= 1 && !k.counted && k.once.filter((o) => o.what === 'bought').reduce((n, o) => n + o.amount, 0) >= 0.25 * (k.sales.value - k.sales.prior);
/** The company names the cause of the move itself, and the page quotes it. */
export const toldWhy = (k: Known, text: string) => [k.reason, k.profitWhy].some((x) => !!x && !x.where && text.includes(x.text));

const UNIT = String.raw`(?! officer)(?!\s*(?:[—–-]|of (?:the |its |our )?[\w& ]+(?:division|segment|unit|business|region)\b))`;
const ROLE = { ceo: new RegExp(`(?:chief executive(?: officer)?|\\bCEO\\b)${UNIT}`, 'i'), cfo: new RegExp(`(?:chief financial officer|\\bCFO\\b)${UNIT}`, 'i') };
/** The filing is about the top job itself. An adviser to the chief executive is not the chief executive, nor is the head of a region. */
const UNIT_FIRST = /\bas (?:the |its )?(?!(?:Interim|Acting|Group|Company|Corporation|Firm|Chief|President|Chair\w*|Vice|Senior|Executive)\b)\p{Lu}\p{L}+(?: \p{Lu}\p{L}+){0,3} (?:CEO|CFO|Chief (?:Executive|Financial)(?: Officer)?)/gu;
/** What a filing says as a fact. What would happen "if", or under a pay plan, proves nothing. */
const proven = (f: Fact) => sentencesOf(f.quote ?? '').filter((s) => !isHypothetical(s)).join(' ');
const says = (c: Ctx, title: string, what: RegExp) => c.facts.some((f) => f.title.includes(title) && what.test(proven(f)));
export const topJob = (f: Fact): boolean => (f.kind !== 'ceo' && f.kind !== 'cfo') || !f.quote || ROLE[f.kind].test(proven(f).replace(UNIT_FIRST, '').replace(/\b(?:advis[eo]rs?|assistant|deputy|reports?|reporting|counsel(?:or)?|office) (?:to|of) (?:the |its |our )?(?:[\w’']+ ){0,3}?(?:chief (?:executive|financial) officer|CEO|CFO)/gi, ''));

/** Sentences that say so themselves, or that set it against its field. Whether a company gives any other figure itself we cannot know. */
export const OUR_ARITHMETIC = /\bour arithmetic\b|\bin its field\b/;
// ---------- The rules ----------
const ABOUT_PROFIT = new Set<Diagnosis>(['thin', 'profit']);
export interface Ctx { id: Diagnosis; facts: Fact[]; /** Which part of the page the sentence stands in. */ at: string; /** The day a message would go out. */ day?: number }
export interface Claim { id: string; says: RegExp; holds: (k: Known, c: Ctx, said: RegExpExecArray, sentence: string) => boolean }
const has = (c: Ctx, ...kinds: Fact['kind'][]) => c.facts.some((f) => kinds.includes(f.kind));
const never = () => false;
/** No reason was given for what the headline says. Where sales grew is not why, and why sales grew is not why profit fell. */
const unexplained = (k: Known, c: Ctx) => ABOUT_PROFIT.has(c.id) ? !(k.profitWhy && (c.id === 'profit' || k.profitWhy.down)) && !k.costWhy : (!k.reason || k.reason.where) && !k.profitWhy;
/** The quotation gives this rate, and not as the end of a range. */
const stated = (quote: string, rate: number) => new RegExp(`(?<![\\d.]|\\d\\s?(?:%|percent)?\\s?(?:-|–|—|to)\\s?)${String(Math.abs(rate)).replace('.', '\\.')}(?:\\.0+)?\\s?(?:%|percent\\b)(?!\\s?(?:-|–|—|to)\\s?\\d+(?:\\.\\d+)?\\s?(?:%|percent))`).test(quote);
const PROFITS = { 'operating profit': 'operating_profit', 'profit before tax': 'pretax_profit', 'net profit': 'net_result' } as const;
/** The profit a sentence names. */
const named = (k: Known, label: string) => { const kind = PROFITS[label.toLowerCase() as keyof typeof PROFITS]; return [k.profit, k.net].find((p) => p?.kind === kind) ?? null; };
const cents = (n: number, text: string) => Number(text) === Number(n.toFixed(1));

export const CLAIMS: Claim[] = [
  { id: 'part of the change', says: /^(.+?) (?:brought in|made up) (\S+) of the (\S+) (?:growth|fall)/i, holds: (k, c, m) => {
    // After newer results the split of the quarter before stands on its own dated card.
    const p = c.at === 'card' && k.partsBefore || k.parts;
    const part = p && (p === k.partsBefore || splitFits(k)) && allParts(p).find((x) => partWords(p, x.name).toLowerCase() === m[1].toLowerCase());
    return !!part && isShare(p, part) && m[2] !== m[3] && m[3] === money(Math.abs(p.total - p.before), p.currency);
  } },
  { id: 'all of the change', says: /^(?:nearly )?all of the (?:growth|fall) came from (.+?)[.]?$/i, holds: (k, _c, m) => { const p = k.parts; return !!p && splitFits(k) && p.list.some((x) => partWords(p, x.name) === m[1] && isAll(p, x)); } },
  { id: 'keeps more of each dollar', says: /\bkeeps? (?:more of|a larger share)|\bearns more on each|\bbecame more profitable/i, holds: (k) => k.kept === 'more' },
  { id: 'keeps less of each dollar', says: /\bkeeps? (?:less of|a smaller share)/i, holds: (k) => k.kept === 'less' },
  { id: 'cents of each dollar', says: /\bkeeps (−?[\d.]+) cents of each dollar.*against (−?[\d.]+)/i, holds: (k, _c, m) => !!k.margins && k.profit?.kind !== 'pretax_profit' && cents(k.margins[0], m[1].replace('−', '-')) && cents(k.margins[1], m[2].replace('−', '-')) },
  { id: 'costs grew faster', says: /\bcosts (?:grew|are up|still grow|grow)\b/i, holds: (k) => k.costs !== null },
  { id: 'a cost behind the move', says: /^(Research|Overhead|The cost of what it sells) (rose|fell) from/, holds: (k, _c, m) => {
    const [c, share] = [k.cost, kept(k)];
    return !!c && !!share && c.name === m[1] && c.now > c.before === (m[2] === 'rose') && (c.now - c.before) * (share[1] - share[0]) > 0 && Math.abs(c.now - c.before) >= Math.abs(share[1] - share[0]) / 2
      && costInMoney({ value: k.sales!.value!, prior: k.sales!.prior! }, [k.profit!.value, k.profit!.prior], [c.now * k.sales!.value! / 100, c.before * k.sales!.prior! / 100]);
  } },
  { id: 'not the reason', says: /\b(?:is not|neither is) (?:why|the reason)\b/i, holds: (k) => k.cleared.length > 0 && !k.cost },
  { id: 'a one-time charge', says: /one-time (?:charge|cost|matter)|\bcame once\b|same item comes again/i, holds: (k) => !!k.profitWhy?.once || !!k.cleanProfit },
  { id: 'net against the profit above', says: /\bnet (?:profit|loss)\b.*, although (?:(operating profit|profit before tax) (?:rose|fell)|the (?:operating loss|loss before tax) got)/i, holds: (k, _c, m) => netAgainst(k) && !m[1] === (k.profit!.value < 0 && k.profit!.prior < 0) },
  { id: 'net apart from the profit above', says: /difference comes from (?:interest, )?tax|far more than (?:operating profit|profit before tax)|something outside operations|something below (?:operating profit|profit before tax) moved/i, holds: (k, c) => netApart(k) !== null || (c.at === 'card' && (!k.profit || !!k.profit.clean) && c.facts.some((f) => f.id === 'net')) },
  { id: 'lost, by which measure', says: /\b(?:it|you) (?:still )?lost \S*\d/i, holds: never },
  { id: 'both signs', says: /\b(operating loss|loss before tax|net loss|loss) (?:was|of) .*?against (a profit of )?\S*\d/i, holds: (k, _c, m, s) => ![k.profit, k.net, k.lastProfit].some((p) => p && p.value < 0 && p.prior > 0 && !m[2] && s.includes(moneyPair(p.prior, -p.value, p.currency)[0])) },
  { id: 'the loss of one quarter', says: /loss so much larger in one quarter/i, holds: (k) => lossKind(k) === 'leapt' },
  { id: 'a profit that turned', says: /turned its profit into a loss/i, holds: (k) => lossKind(k) === 'turned' },
  { id: 'how long it can last', says: /how long it can go on|supplying you|if it stops|next 12 months[?]”$/i, holds: (k, c) => c.id !== 'loss' || lossKind(k) === null },
  { id: 'a net loss under a profit', says: /\bnet loss\b.*, despite an? (?:operating profit|profit before tax)/i, holds: (k) => (k.net?.value ?? 0) < 0 && (k.profit?.value ?? 0) > 0 },
  { id: 'a profit above sales', says: /(operating profit|profit before tax|net profit) (?:rose \d|more than (?:doubled|tripled))/i, holds: (k, c, m) => c.at === 'card' || !named(k, m[1])?.over },
  { id: 'more than sales', says: /(operating profit|profit before tax|net profit) was more than sales/i, holds: (k, _c, m) => !!named(k, m[1])?.over },
  { id: 'refunds in the profit', says: /^Operating profit (?:rose|more than|fell)/, holds: (k, c) => c.at !== 'summary' || !k.cleanProfit },
  { id: 'profit falls: still to come', says: /(operating profit|profit before tax|net profit|\bprofit) falls while sales grow/i, holds: (k, c, m) => c.at !== 'sign' || ![k.profit, k.net, k.lastProfit].some((p) => p && (p.kind === PROFITS[m[1].toLowerCase() as keyof typeof PROFITS] || m[1].toLowerCase() === 'profit') && p.value < p.prior) },
  { id: 'a mark that differs from today', says: /(?:than|below|above|passes)(?: the)? ([−$€\d][^\s,]*).*\((?:last quarter|now) \+?(?:a loss of )?([−$€\d][^\s),]*)/i, holds: (_k, _c, m) => m[1] !== m[2] },
  { id: 'less each year', says: /\beach year since \d{4}, it has kept less/i, holds: (k) => k.fallingSince !== null },
  { id: 'growth is slowing', says: /\bgrowth (?:is slowing|has slowed|(?:at .+? )?slowed|slows)\b|\bstill slowing\b|^“Your growth went from/i, holds: (k) => !!k.slowing && !heldUp(k.likes) },
  { id: 'a run of falls', says: /below a year earlier (?:for (?:at least )?(\d+) quarters in a row|in (\d+) of the last (\d+) quarters)/i, holds: (k, _c, m) => { const all = pace(k).slice(-Number(m[1] ?? m[3])); return all.length === Number(m[1] ?? m[3]) && all.filter((v) => v <= FELL).length === Number(m[1] ?? m[2]); } },
  { id: 'one bad quarter', says: /\b(?:a|one) bad quarter\b/i, holds: (k) => falling(k) === null },
  { id: 'the pace before', says: /^The quarter before, its revenue grew (\S+)[.]$/, holds: (k, _c, m) => { const [v, now] = pace(k).slice(-2); return now !== undefined && v > Math.max(0, now) && pct(v) === m[1]; } },
  { id: 'the lowest growth', says: /lowest of the last (\d+) quarters|below (\S+), its lowest in the last year/i, holds: (k, _c, m) => { const low = lowOfYear(k); return m[1] ? lowest(k) === Number(m[1]) : low !== null && pct(low) === m[2]; } },
  { id: 'the same measure before', says: /^The quarter before, the same measure/, holds: (k) => !!k.likes && k.likes[0] === k.like?.change },
  { id: 'it says why', says: /\bIt (?:puts [^“]*down[^“]*|says (?:why|where|what|the)[^“]*|says costs [^“]*)“([^”]+)”/i, holds: (k, _c, m) => [k.reason?.text, k.profitWhy?.text, k.costWhy?.text].includes(m[1]) },
  { id: 'where, not why', says: /\bIt puts [^“]*down[^“]*“([^”]+)”|you credit/i, holds: (k, _c, m) => !(m[1] ? [k.reason, k.profitWhy].some((x) => x?.where && x.text === m[1]) : k.credit === null) },
  { id: 'a whole phrase', says: /“([^”]+)”/, holds: (_k, c, m) => c.at.startsWith('step') || !OPEN_END.test(m[1]) || !/\s/.test(m[1]) },
  { id: 'the company says so', says: /\bcompany says so itself/i, holds: (k, c) => c.id !== 'lag' && (!!k.like || c.facts.some((f) => CONDUCT.test(f.quote ?? '')) || !!(k.reason && !k.reason.where) || !!(k.profitWhy && !k.profitWhy.where) || k.costs !== null || k.costWhy !== null) },
  { id: 'nobody is named', says: /\bnames no successor\b|\bno name for\b|\bnames who takes over\b|\bknow who takes over\b/i, holds: (k, c) => (!!k.boss?.open || c.facts.some((f) => f.open)) && !c.facts.some((f) => f.successor && c.facts.some((x) => x.open && x.date! <= f.date!)) },
  { id: 'side of a merger', says: /\bvote of its shareholders\b|\b(?:buying|taking over|bought by|taken over by|to buy)\b(?=.*\bmerg)|\bwait for the merger\b/i, holds: never },
  { id: 'a rank among the parts', says: /^(?:.+ parts (?:grew|fell), )?(.+?) (?:by the most|(?:grew|fell) the most)/i, holds: (k, c, m) => {
    const p = c.at === 'card' && k.partsBefore || k.parts;
    const moved = p ? allParts(p).map((x) => ({ name: partWords(p, x.name), by: (x.value - x.prior) * Math.sign(p.total - p.before) })) : [];
    const top = moved.find((x) => x.name.toLowerCase() === m[1].toLowerCase());
    return !!top && moved.every((x) => x.by <= top.by);
  } },
  { id: 'sales of a bank', says: /\bwhat people buy\b|\bwon those sales\b|\bsales were lost\b|\b(?:its|your) sales (?:fell|grew|were|stood)/i, holds: (k) => k.trade !== 'money' },
  { id: 'a contract to renew', says: /\brenewal\b|\bcurrent term\b/i, holds: never },
  { id: 'a buyer who can bargain', says: /\bbetter price\b|\bbetter terms\b|\bmore to keep you\b/i, holds: (k) => k.trade !== 'shop' && !moreOrders(k) },
  { id: 'the rest of the field', says: /\brest of your field\b/i, holds: never },
  { id: 'we do not know prices', says: /customers or higher prices|comes from higher prices|only pay more|More customers, or/i, holds: (k) => ['goods', 'shop', 'other'].includes(k.trade ?? '') && (!priceOrVolumeKnown(k) || (!!k.traffic && k.traffic.visits < 0.5 && !k.drivers.price)) },
  { id: 'higher volume', says: /\bhigher volume will\b|\bprice and volume will\b/i, holds: (k) => k.drivers.volume },
  { id: 'higher visits', says: /\bhigher number of visits\b/i, holds: moreVisits },
  { id: 'delivers something', says: /\bdelivery (?:times?|dates?)\b|^Price, delivery/i, holds: (k) => k.trade === 'goods' },
  { id: 'reasons it gives', says: /\breasons? it gives\b|\bgrowth it names\b/i, holds: (k) => !!(k.reason || k.profitWhy || k.costWhy) },
  { id: 'growth everywhere', says: /\bgrowth everywhere(?:: (.+?) (?:fell|was flat))?/, holds: (k, _c, m) => splitFits(k) && !!m[1] && lowPart(k.parts)?.name === m[1] },
  { id: 'the part that grew', says: /\bthe growth in (.+?)(?:, the part that added the most sales: (\S+)[.]$| last\?)/i, holds: (k, _c, m) => { const top = splitFits(k) ? topPart(k.parts) : null; return top?.name === m[1] && (!m[2] || top.added === m[2]); } },
  { id: 'a business it bought', says: /^It bought (.+), and that is part of these figures/, holds: (k, _c, m) => k.joined === m[1] },
  { id: 'a team being cut', says: /\bjob cuts (?:touch|change)\b/i, holds: (k) => !!k.cutting || !!k.plan },
  { id: 'what cuts are for', says: /\blos(?:e|ing) people\b|money goes? to instead/i, holds: never },
  { id: 'charges are not spending', says: /\bspend(?:s|ing)? (?:up to |about )?\$/i, holds: never },
  { id: 'a squeeze needs a cost', says: /\bsqueeze\b|\bheld (?:its )?profit back\b/i, holds: (k) => !!k.cost },
  { id: 'a profit without its name', says: /(?:\bprofit falls again|\bdid profit fall|\bprofit fell)\b(?<!(?:operating|net|before tax) .{0,20})/i, holds: (k) => !k.profit && !k.net },
  { id: 'why it fell', says: /\bwhy (operating profit|profit before tax|net profit) fell\b(?! without)/i, holds: (k, _c, m) => { const p = named(k, m[1]); return !!p && !p.clean && p.value < p.prior && !k.costWhy; } },
  { id: 'too early to say', says: /\bhas the new .+ (?:changed|asked)\b|\bPlans agreed before the change\b/i, holds: never },
  { id: 'the last one left', says: /\bthe last one left\b/i, holds: (k) => !!k.boss?.left },
  { id: 'a share of its workforce', says: /\bis cutting (.+?) of its workforce\b/, holds: (k, c, m) => k.plan?.staff === m[1] && c.facts.every((f) => f.kind !== 'restructuring' || !f.quote || !!k.plan!.over || new RegExp(`(?<![\\d.])${/[\d.]+/.exec(m[1])![0].replace('.', '\\.')}\\s?(?:%|percent)`).test(f.quote)) },
  { id: 'a deal nobody read', says: /\breported a completed purchase or sale\b/, holds: (k, c) => k.deal?.what === 'closed' && (c.at === 'card' || (c.id === 'thin' && closedWithin(k))) },
  { id: 'how many filings', says: /\bsuch filings\b/, holds: never },
  { id: 'old figures as if new', says: /\b(?:[Ss]ales are|[Rr]evenue is) (?:up|down|flat)\b/, holds: (k) => k.sales?.when === 'last quarter' },
  { id: 'no release found', says: /found no results release/i, holds: never },
  { id: 'release gives no reason', says: /results release gives no reason/i, holds: (k, c) => k.release.state === 'read' && unexplained(k, c) },
  { id: 'release not read', says: /results came out on .* could not read/i, holds: (k) => k.release.state === 'unread' },
  { id: 'no reason read', says: /could not read a reason/i, holds: unexplained },
  // How others did shows how they did. It proves no cause, and neither does a gap to them.
  { id: 'the market', says: /(?<!how )\b(?:most|much) of (?:this|the (?:sales )?(?:growth|fall)) is the market|\bis the market\b(?! price)|market does not explain|\bwhole trade\b/i, holds: never },
  { id: 'the gap to its field', says: /closing that gap|the gap is closing/i, holds: (k) => lags(k) },
  { id: 'whose quarter is missing', says: /most of them have (?:not )?reported/i, holds: never },
  { id: 'faster than its field', says: /faster than its field|ahead of your field/i, holds: (k) => ahead(k) },
  { id: 'most of its field', says: /so did most of its field/i, holds: (k) => !!k.peers && k.peers.median < 0 },
  { id: 'whole field', says: /\bwhole field\b/i, holds: never },
  { id: 'you have said', says: /\byou (?:have said|said|told)\b/i, holds: never },
  { id: 'back to profit', says: /\b(?:back|return) to (?:a )?profit/i, holds: (k) => k.everProfit },
  { id: 'nothing here', says: /\bnothing (?:here|new)\b|no reason to change|\bcalm\b|\bmoved little\b/i, holds: (k, c) => c.id === 'steady' && quiet(k) && !c.facts.some((f) => f.tone === 'hard' || f.kind === 'flaws') },
  { id: 'more customers', says: /\b(?:takes on|won|wins?|gained) (?:more |new )?customers|\bnew visitors\b/i, holds: moreVisits },
  { id: 'revenue under contract', says: /under contract/i, holds: (k) => ordersMatter(k) || ordersMoved(k) },
  { id: 'a chief who leaves', says: /(?:chief executive|finance chief) (?:resign|retire|is re|is stepping|stepped|was |has died)/i, holds: (k) => !!k.boss?.left },
  { id: 'the new chief', says: /\b(?:the|a) new (?:chief executive|finance chief|person)\b/i, holds: (k) => !!k.boss?.arrives && !k.boss.interim },
  { id: 'somebody had to go', says: /^(?:The|A) .+ (?:was dismissed|was removed|was made to leave|was asked to leave|left over questions about conduct)$/, holds: (_k, c, m) => says(c, m[0], /conduct$/.test(m[0]) ? CONDUCT : /\b(?:terminated|dismissed|removed|ousted)\b|\b(?:asked|required|request)\b/) },
  { id: 'a change at the top', says: /^Change (?:involving the (?:chief executive|finance chief)|in senior leadership|at the top of .+)$/, holds: (_k, c, m) => c.facts.some((f) => f.title === m[0] && topJob(f) && /appoint|elect|nam(?:ed|ing)|succe|promot|join|becom|assum|begins|serve|resign|retir|step|depart|leav|left|ceas|transition|separat|terminat|remov|dismiss|died|passed|no longer/i.test(proven(f))) },
  { id: 'who takes over', says: /^(.+?) (?:takes|took|is to take) over( for now)?/, holds: (k, c, m) => {
    if (k.boss?.name === m[1] && k.boss.interim !== !!m[2]) return false;
    const has = new RegExp(`${surname(m[1])}[^.;]{0,20}\\b(?:currently|presently|already)\\b[^.;]{0,60}chief (executive|financial) officer[^.;]{0,20}\\bas\\b[^.;]{0,120}chief \\1 officer`, 'i');
    return !c.facts.some((f) => has.test(f.quote ?? ''));
  } },
  { id: 'the start date', says: /\bgets an? (?:new|interim) .+ on (\w+ \d{1,2})\b|\bplanned for (\w+ \d{1,2})\b|\buntil (\w+ \d{1,2})\b|\b(?:takes|took) over(?: for now)? on (\w+ \d{1,2})\b/, holds: (k, c, m) => {
    // The last day of the old one, or of another job, is not the first day of the new one.
    const on = c.facts.flatMap((f) => (f.kind === 'ceo' || f.kind === 'cfo' ? sentencesOf(f.quote ?? '') : [])).flatMap((s) => { const i = s.indexOf(m[1] ?? m[2] ?? m[3] ?? m[4]); return i < 0 ? [] : [[s.slice(0, i), s.slice(i)]]; });
    return !k.boss?.arrives || on.length === 0 || on.some(([before, after]) => !/^\w+ \d+, \d+ until\b/.test(after) && !/\buntil $|\b(?:ceas\w+|resign\w*|retir\w*|step\w* down)\b[^;]*$/.test(before.slice(-120)));
  } },
  { id: 'still in the job', says: /\bcurrent (?:chief executive|finance chief) until\b|\bplanned for\b/i, holds: (k, c) => !k.boss?.date || !c.day || !c.at.startsWith('step') || Date.parse(k.boss.date) > c.day },
  { id: 'conduct', says: /over conduct violations/i, holds: (_k, c) => c.facts.some((f) => (f.kind === 'ceo' || f.kind === 'cfo') && CONDUCT.test(f.quote ?? '')) },
  { id: 'on hold now', says: /\bon hold until this\b|\bhard moment\b/i, holds: never },
  { id: 'report splits it', says: /report splits it/i, holds: never },
  { id: 'its own forecast', says: /with its own forecast/i, holds: (k) => k.forecast },
  { id: 'the first plan', says: /\bfirst plan was not enough/i, holds: (k) => !k.earlierPlan },
  { id: 'cuts still to come', says: /plan to cut costs in spite of growth/i, holds: (k) => !k.cutting && !k.plan },
  { id: 'cutting', says: /\bis cutting\b|\bare cutting\b|\bto restructure\b(?! or)|\bis restructuring\b/i, holds: (k, c) => c.at === 'card' || (!!k.plan && !k.plan.over) },
  { id: 'a plan still ahead', says: /\bplan ends in\b|\bIt runs to\b|\bto deliver this by\b/, holds: (k) => !!k.plan?.until },
  { id: 'moving money', says: /\bis moving money\b|\bmore of the money\b|\bwhich ones gain\b|savings are being spent/i, holds: (k) => !!k.plan?.moves },
  { id: 'sales are not falling', says: /\bsales are (?:not|n’t) falling|not assume that sales are falling/i, holds: (k) => !!k.sales && k.sales.change >= 1 && (k.like?.change ?? 1) > 0 },
  { id: 'a merger', says: /\bmerger agreement\b|\b(?:combin|join)\w* (?:with\b|the two companies)/i, holds: (k, c) => !!k.merger || c.at === 'card' },
  { id: 'a loss against sales', says: /\bloss (?:before tax )?of \S+ on \S+ of sales/i, holds: heavyLoss },
  { id: 'part of it was sold', says: /^It sold |\bleft the company (?:on|in)\b/, holds: (k) => k.deal?.what === 'left' },
  { id: 'one site only', says: /may not notice/i, holds: never },
  { id: 'change in what is counted', says: /change in what is counted|no longer counted/i, holds: (k) => !!k.counted || !!k.like },
  { id: 'existing locations', says: /existing locations|locations it (?:already )?had/i, holds: (k) => k.like?.how === 'existing' },
  { id: 'its own like-for-like figure', says: /without (deals and )?currency\b|on a comparable basis|own organic measure|existing locations|locations it (?:already )?had/i, holds: (k, _c, m, s) => (!!k.partLike && s.includes(k.partLike.name)) || !!k.like && !(m[1] && k.basis && !/acqui|divest|disposi|M&A/i.test(k.basis.quote)) && (!k.basis || k.like.change === 0 || stated(k.basis.quote, k.like.change)) },
  { id: 'openings', says: /\bopenings?\b|\bnew locations\b|places to open|\bopens in next\b/i, holds: (k, _c, _m, s) => k.opened || /^We do not know/.test(s) },
  { id: 'the extra week again', says: /^Compare the figure with(?:out)? (?:the extra week|weeks)/i, holds: never },
  { id: 'the forecast moved', says: /\bit has (?:raised|lowered)\b|\bIt has (?:raised|lowered) its own/i, holds: (k) => !!k.forecastMoved },
  { id: 'extra week', says: /\bextra week\b/i, holds: (k) => k.counted === 'week' },
  { id: 'losing money', says: /\blosing money\b/i, holds: (k, c) => (has(c, 'loss') || (k.profit?.value ?? 0) < 0) && (k.net?.value ?? -1) < 0 },
  { id: 'one-time charge', says: /without a one-time gain/i, holds: (k, c) => !!k.profit?.clean || c.facts.some((f) => f.clean) },
  { id: 'government work', says: /government (?:work|money|contracts)|awarded/i, holds: (_k, c) => has(c, 'grants', 'agencies', 'contracts_up', 'contracts_down', 'winners', 'ending') || c.at === 'sign' },
  { id: 'a sales level tests it', says: /^Sales for a (?:quarter|year) (?:pass|drop below)/, holds: (k, c) => ['shrink', 'steady', 'profit', 'lag'].includes(c.id) && !!k.sales && Math.abs(k.sales.change) < (k.sales.change < 0 ? 100 : 5) && !k.oddYearAgo },
  { id: 'guesses at what is usual', says: /\b(?:usually|often|typically|normally)\b/i, holds: never },
];
export { CONDUCT };

export interface Violation { rule: string; at: string; text: string }
/** The stop in "U.S.", "John J." and "Bros." ends no sentence. */
export const sentencesOf = (text: string) => text.split(/(?<=[.?!][”"]?)(?<!(?<![\p{L}\d])(?:(?:\p{Lu}\.)*\p{Lu}|Bros|St|Dr|Mr|Ms|Mrs|Jr|Sr|vs|No)\.)\s+(?=[\p{Lu}“])/u);
/** What the company said is its own, except in the steps, where the quotation is what we tell the reader to say. */
const ours = (text: string, at: string) => (at.startsWith('step') ? text : text.replace(/“[^”]*”/g, '“…”'));
const QUOTES = new Set(['it says why', 'where, not why', 'a whole phrase']);
export function broken(sentence: string, k: Known, c: Ctx): string[] {
  return CLAIMS.flatMap((r) => { const text = QUOTES.has(r.id) ? sentence : ours(sentence, c.at); const m = r.says.exec(text); return m && !r.holds(k, c, m, text) ? [r.id] : []; });
}
/** The last guard: a sentence without support is left out. Null when nothing is left. */
export const keep = (text: string | null, k: Known, c: Ctx): string | null => (text === null ? null : sentencesOf(text).filter((s) => broken(s, k, c).length === 0).join(' ') || null);

// ---------- The whole page ----------
export interface Page { headline: string; summary: string; changes: Fact[]; exhibit: Exhibit | null; steps: Step[]; signs: Sign[]; sure: Sure | null }
/** What a reader has to see without looking for it. */
export const mustShow = (f: Fact, k: Known) => f.points > 0 && topJob(f) && (['ceo', 'cfo', 'loss', 'late', 'bankruptcy', 'accounts', 'cyber'].includes(f.kind) || (f.id === 'profit' && (k.profit?.change ?? 0) <= -20) || (f.id === 'net' && netApart(k) !== null));

export function checkClaims(page: Page, k: Known, facts: Fact[], id: Diagnosis, day?: number): Violation[] {
  const out: Violation[] = [];
  const add = (rule: string, at: string, text: string) => out.push({ rule, at, text });
  const x = page.exhibit;
  const shown = page.changes.length < 2 ? page.changes : page.changes.filter((f) => f.id !== x?.stands);
  const texts: Array<[at: string, text: string | null | undefined]> = [['headline', page.headline], ['summary', page.summary], ['chart', x?.title], ['chart', x?.note], ...shown.flatMap((f): Array<[string, string | null]> => [['card', f.title], ['card', f.detail], ['card', f.soWhat]]),
    ...page.steps.map((s): [string, string] => [`step ${s.label}`, s.text]), ...page.signs.map((s): [string, string] => ['sign', s.text]), ['sure', page.sure?.ours.why], ['unknown', page.sure?.unknown]];
  for (const [at, text] of texts) if (text) for (const s of sentencesOf(text)) {
    for (const rule of broken(s, k, { id, facts: page.changes, at, day })) add(rule, at, s);
    if (!['card', 'unknown'].includes(at) && wordCount(s) < 3) add('a piece of a sentence', at, s);
    if (at !== 'card' && wordCount(s.replace(/“[^”]*”/g, '')) > 20) add('at most 20 words', at, s);
  }
  // Pairs that cannot both be true, and things that must not be missing.
  const all = texts.map(([, t]) => t ?? '').join('\n');
  const both = (rule: string, a: RegExp, b: RegExp) => { if (a.test(all) && b.test(all)) add(rule, 'page', `${a.exec(all)![0]} / ${b.exec(all)![0]}`); };
  if (!ABOUT_PROFIT.has(id)) both('no reason, and a reason', /gives no reason|could not read a reason|do not know why sales/i, /It puts [^“]*down/);
  // The steps lean only on reasons a reader can see.
  if (/\breasons? it gives\b|\bgrowth it names\b/.test(all) && ![k.reason?.text, k.profitWhy?.text, k.costWhy?.text].some((t) => t && all.includes(`“${t}”`))) add('a reason nobody sees', 'page', /[^\n]*(?:reasons? it gives|growth it names)[^\n]*/.exec(all)![0]);
  if (k.cutting && /\bjob cuts (?:touch|change)\b/.test(all) && !all.includes(`“${k.cutting}”`)) add('cuts nobody sees', 'page', k.cutting);
  // "Again" needs a first time that the reader has seen.
  if (/\bNet profit falls again\b/.test(all) && !/\bnet profit[^.]* fell\b|\bIt fell [\d.]+%/i.test(all)) add('again, but never told', 'sign', 'Net profit falls again');
  const moved = sharp(k);
  if (moved && page.sure && !['trouble', 'new_owner'].includes(id) && !namesProfit(`${page.headline} ${page.summary}`, moved)) add('a sharp move in profit', 'summary', page.summary);
  both('keeps more, and keeps less', /keeps more of/i, /keeps less of/i);
  both('nothing new, and a big move', /nothing (?:here|new)|moved little/i, /more than (?:doubled|tripled)|times as much|losing money|turned into a loss/i);
  if (/“/.test(page.sure?.reading ?? '') && /The company does not say it/.test(page.sure!.ours.why)) add('quoted, and not said', 'sure', page.sure!.reading);
  if (/The company does not say it/.test(page.sure?.ours.why ?? '') && !OUR_ARITHMETIC.test(page.sure!.reading)) add('not our arithmetic', 'sure', page.sure!.reading);
  both('growth across a sale', /Growth before and after that day cannot be compared/, /Growth slowed to|The quarter before, its revenue grew/);
  both('a name, and no name', /Did you mean|(?!Who )\b\p{Lu}[\p{L}.’]* (?:is to take|takes|took) over/u, /found none under this name|may be private/);
  if (x?.form === 'rows' && k.parts && /^Change in/.test(x.note)) {
    const [sum, change] = [x.bars.reduce((n, b) => n + b.value, 0), k.parts.total - k.parts.before];
    if (!k.parts.own && Math.abs(sum - change) > 0.011 * Math.abs(change)) add('bars add up to the total', 'chart', `${sum} against ${change}`);
  }
  for (const f of facts) if (mustShow(f, k) && !(f.id === 'net' && /\bnet (?:profit|loss)\b/i.test([page.summary, ...shown.map((s) => s.soWhat)].join('\n'))) && !shown.some((s) => s.id === f.id || (s.kind === f.kind && f.id !== 'profit')) && x?.stands !== f.id && (shown.length < 3 || shown.some((s) => !mustShow(s, k) && s.tone !== 'hard' && !(s.kind === 'signed' && k.merger)))) add('always visible', 'card', f.title);
  for (const f of shown) for (const s of sentencesOf(f.soWhat ?? '')) if (f.detail && sentencesOf(f.detail).includes(s)) add('twice on a card', 'card', s);
  if (shown.some((f) => f.kind === 'peers' && !/different quarter/.test(f.soWhat ?? '')) && otherQuarter(k)) add('another quarter', 'card', 'peers');
  const [who, when] = ['Talk to', 'When'].map((l) => page.steps.find((s) => s.label === l)?.text ?? '');
  if (/^Nobody/.test(who) && when) add('nobody, and when', 'step', `${who} / ${when}`);
  return out;
}
