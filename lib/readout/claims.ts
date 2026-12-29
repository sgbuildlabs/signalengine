import { sentences, TURNS } from '@/lib/agents/filing-text';
import { escaped } from '@/lib/agents/text';
import type { RunRecord } from '@/lib/types/contracts';
import type { Brief } from './brief';
import { shownFacts } from './brief';
import { coherent, dealIn, falls, type Known, newestResults } from './known';
import { readLeadership } from './leadership';
import { pieces, salesForecast, untitled } from './quotes';
import { longDay } from './point';
import { DAY, money, pct, wordCount } from './words';

/**
 * What a page may contain, checked on the finished page: the company's sentences whole and in quotation marks, our own
 * sentences with figures that are on record or worked out from them, and nothing that says why or that something is missing.
 */
export interface Violation { rule: string; at: string; text: string }
/** "the U.S. Navy" and "J. Smith" go on. */
export const sentencesOf = (text: string) => text.split(/(?<=[.?!][”"]?)(?<!(?<![\p{L}\d])(?:(?:\p{Lu}\.)*\p{Lu}|Bros|St|Dr|Mr|Ms|Mrs|Jr|Sr|vs|No|Inc|Corp|Ltd|Co)\.)\s+(?=[\p{Lu}“])/u);

/** Wording that stands for a claim no figure and no filing can carry. */
export const FORBIDDEN: Array<[rule: string, says: RegExp]> = [
  ['says that something is missing', /\b(?:gives? no|names? no|says? no|does not (?:say|name|give|explain)|no successor|no reason|not named|under this name|no filing|found no|without (?:giving|naming|saying))\b/i],
  ['gives a cause', /\b(?:puts? (?:the|this|it) [\w ]{0,40}down to|because of|due to|driven by|thanks to|caused by|explains? (?:the|most|why)|the difference comes from|not a matter of|is behind the (?:rise|fall)|held back)\b/i],
  ['lifts a rate out of a sentence', /\b(?:organic(?:ally)?|own (?:organic )?measure|without currency|constant currency|(?:at|in) (?:existing|comparable) (?:locations|stores)|comparable basis|same-store|without deals|working against it|other things)\b/i],
  ['says how somebody came or went', /\b(?:takes? over|took over|steps? down|stepped down|was dismissed|was removed|left at once|was asked to leave|is retiring|has resigned|successor)\b/i],
  ['races a price or a customer', /\b(?:more|fewer) (?:customers|visits)\b|\bhigher prices\b|\bone-time\b/i],
];
/** Every number that is on record, and what follows from two of them. */
function numbersOf(k: Known, r: RunRecord): number[] {
  const out: number[] = [];
  const pair = (now: number | null | undefined, then: number | null | undefined, days?: [number, number] | null) => {
    if (now == null) return;
    out.push(now);
    if (then == null) return;
    out.push(then, now - then);
    if (then) { out.push((now / then - 1) * 100, (now - then) / Math.abs(then) * 100, now / then); if (days) out.push((now / days[0] / (then / days[1]) - 1) * 100); }
  };
  const sales = k.sales;
  for (const e of r.evidence) {
    const f = e.figure;
    if (f) {
      pair(f.value, f.prior, f.days ?? k.days);
      if (f.change !== null) out.push(f.change);
      if (f.peak !== undefined) out.push(f.peak);
      if (f.gain) { out.push(f.gain.value); pair((f.value ?? 0) - f.gain.value, f.prior, f.days); }
      const s = r.evidence.find((x) => x.figure?.kind === 'sales' && x.figure.end === f.end)?.figure;
      if (s?.value && f.value !== null) out.push(f.value / s.value * 100, (f.value - (f.gain?.value ?? 0)) / s.value * 100);
      if (s?.prior && f.prior !== null) out.push(f.prior / s.prior * 100);
    }
    const p = e.parts;
    if (p) { for (const x of [...p.list, ...(p.rest ? [p.rest] : [])]) pair(x.value, x.prior); pair(p.total, p.before); pair(p.total - p.list.reduce((n, x) => n + x.value, 0), p.before - p.list.reduce((n, x) => n + x.prior, 0)); pair(p.list.reduce((n, x) => n + x.value, 0), p.list.reduce((n, x) => n + x.prior, 0)); }
    if (e.record) out.push(...[e.record.value, e.record.prior, e.record.weighted, ...(e.record.names ?? []).map((n) => n.value)].filter((v): v is number => typeof v === 'number')), pair(e.record.value, e.record.prior);
  }
  out.push(...k.history.growth.map((p) => p.value), ...k.history.margin.map((p) => p.value), ...(sales ? [sales.change, sales.change / 2] : []), ...(k.stated === null ? [] : [k.stated]), ...(k.rivals ? [k.rivals.own] : []));
  return out;
}
/** "$1.2B" and "3.4%" match a number that is written that way. */
const shows = (word: string, all: number[]): boolean => {
  const text = word.replace(/[−-]/g, '');
  const unit = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[/[KMBT]$/.exec(text)?.[0] ?? ''] ?? 1;
  const n = Number(text.replace(/[^\d.]/g, '')) * unit;
  const step = unit * 10 ** -(/\.(\d+)/.exec(text)?.[1].length ?? 0);
  return all.some((v) => Math.abs(Math.abs(v) - n) <= step * 0.5001 || (text.endsWith('%') ? pct(v) === text : money(Math.abs(v)) === text));
};
const NUMBERS = /[−-]?(?:[A-Z]{0,3}[$€£¥])\d[\d.,]*\d?[KMBT]?|[−-]?\d+(?:\.\d+)?%/g;
const squash = (t: string) => t.replace(/\s+/g, ' ').trim();

export type Page = Pick<Brief, 'headline' | 'summary' | 'changes' | 'exhibit' | 'steps' | 'signs' | 'sure' | 'outlook' | 'name' | 'gap' | 'more'>;
/** The rules in order: quotations, numbers, forbidden wording, length, deals, people, two rates, runs of falls, certain names, restructuring, forecasts, chart. */
export function checkClaims(page: Page, record: RunRecord, k: Known): Violation[] {
  const r = coherent(record);
  const out: Violation[] = [];
  const add = (rule: string, at: string, text: string) => { out.push({ rule, at, text }); };
  const now = Date.parse(r.created_at);
  const cards = shownFacts(page);
  const evidence = r.evidence.flatMap((e) => [e.quote, e.title, e.figure?.gain?.label, ...(e.said ?? []).map((s) => s.text), ...(e.record?.words ?? []), ...(e.record?.names ?? []).flatMap((n) => [n.name, n.note])]).filter((t): t is string => !!t).flatMap((t) => [t, ...pieces(t), untitled(t)]).map(squash);
  const fromFilings = (f: Brief['changes'][number]) => f.by === 'EDGAR';

  // 1. The company's words: word for word, whole, or cut at the end where everybody sees it.
  const quoted = [...cards.filter(fromFilings), ...page.more.filter((f) => f.points > 0 && fromFilings(f))].flatMap((f) => (f.quote ? [f.quote] : [])).concat(page.outlook?.lines ?? []);
  for (const q of quoted) {
    const from = evidence.find((t) => t === squash(q)) ?? evidence.find((t) => t.includes(squash(q)) || (q.endsWith('…') && t.startsWith(squash(q).slice(0, -1))));
    if (!from) add('quotation is not in the evidence', 'quote', q);
    else if (squash(q) !== from && !q.endsWith('…') && !sentences(from).includes(squash(q))) add('quotation is a piece of a sentence', 'quote', q);
    else if (q.endsWith('…') && TURNS.test(from.slice(q.length - 1))) add('quotation is cut before it turns', 'quote', q);
  }
  for (const f of cards) if (f.id === 'sales' && f.quote && !/In its results release:$/.test(f.detail ?? '')) add('quotation without its source', 'quote', f.quote);

  const ours: Array<[at: string, text: string | null | undefined, numbers: boolean]> = [
    ['headline', page.headline, !!k.sales], ['summary', page.summary, true], ['gap', page.gap, false], ['chart', page.exhibit && `${page.exhibit.title}. ${page.exhibit.note}`, true],
    ...cards.filter(fromFilings).flatMap((f): typeof ours => [['card', f.title, true], ['card', f.detail, true], ['card', f.soWhat, true]]),
    ...page.steps.map((s): typeof ours[number] => [`step ${s.label}`, s.text, true]), ...page.signs.map((s): typeof ours[number] => ['sign', s.text, true]), ['sure', page.sure?.unknown, true], ['sure', page.sure && `It is ${page.sure.numbers.why}. ${page.sure.ours.why}.`, false],
  ];
  const all = numbersOf(k, r);
  // A name in the evidence can hold any word.
  const names = [k.name, k.parent, ...(k.parts?.list ?? []).map((p) => p.name), ...(k.partsBefore?.list ?? []).map((p) => p.name), ...(k.rivals?.list ?? []).map((x) => x.name)].filter((n): n is string => !!n).sort((a, b) => b.length - a.length);
  for (const [at, text, numbers] of ours) for (const s of sentencesOf(text ?? '')) {
    // 2. A quotation inside our sentence has to be there too, and is nobody's claim but the company's.
    const said = at.startsWith('step') ? [] : [...s.matchAll(/“([^”]+)”/g)].map((m) => m[1]);
    for (const q of said) if (q !== 'Also on record' && !evidence.some((t) => t.includes(squash(q)))) add('quotation is not in the evidence', at, q);
    const own = names.reduce((t, n) => t.replace(new RegExp(`(?<![\\p{L}\\d.])${escaped(n)}(?![\\p{L}\\d])`, 'gu'), 'X'), said.reduce((t, q) => t.replace(q, ''), s));
    if (numbers) for (const n of own.match(NUMBERS) ?? []) if (!shows(n, all) && !own.includes(`more than ${n}`)) add('number is not on record', at, `${n} in: ${s}`);
    // 3. and 4.
    for (const [rule, says] of FORBIDDEN) if (says.test(own)) add(rule, at, s);
    if (/restructur/i.test(own) && !r.evidence.some((e) => e.event === '2.05')) add('restructuring without its filing', at, s);
    if (wordCount(own) > 20 && !['chart', 'sure'].includes(at)) add('longer than 20 words', at, s);
  }
  // 5. A purchase or a jump is known before growth is read, and then nothing is a race.
  const deal = dealIn(r, k.name, now);
  if (k.sales && deal && !(/It (?:completed (?:a deal|several deals, the last)|split off part of its business) by /.test(page.summary) && page.summary.includes(longDay(deal.date)))) add('deal is not in the summary', 'summary', page.summary);
  if (k.sales && !!deal?.moved !== page.summary.includes('Growth before and after that day does not compare.')) add('says of a deal what growth does not show', 'summary', page.summary);
  if (k.sales && !deal?.moved && k.jump && !/Growth jumped in the quarter to /.test(page.summary)) add('jump is not in the summary', 'summary', page.summary);
  // Beside a jump the middle company stands as a figure of its own quarter, in the summary and on its card.
  if (deal?.moved || k.jump) for (const [at, text] of ours) if (/\bin its field\b/.test(deal?.moved || at !== 'card' ? (text ?? '').replace(deal?.moved ? '' : /In the quarter around \w+ \d{4} the middle company in its field [^.]+(?:\.\d+%)?\./, '') : '')) add('races its field across a deal', at, text!);
  // A total that does not hold is told nowhere.
  if (!k.sales && !k.total && !k.compared) for (const [at, text] of ours) if (/\brevenue (?:grew|fell|was|of)\b|% of revenue/i.test(text ?? '')) add('revenue without a total', at, text!);
  // 6. Every filing on the two top offices has its card and its day.
  for (const e of r.evidence.filter((e) => e.event === '5.02' && e.quote && e.published_at && (now - Date.parse(e.published_at)) / DAY <= 183)) {
    if (!['ceo', 'cfo'].includes(readLeadership(e.quote, [k.name, r.entity.legal_name ?? '']).kind) || !page.sure) continue;
    if (!cards.some((f) => f.id === e.id)) add('filing on a top office has no card', 'card', e.quote!);
    if (!page.summary.includes(new Date(e.published_at!).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }))) add('filing on a top office is not in the summary', 'summary', e.quote!);
  }
  // 7. Two rates for one quarter are both told.
  if (k.stated !== null && /revenue|growth/i.test(page.headline) && !page.headline.includes(pct(k.stated))) add('release gives another rate', 'headline', page.headline);
  // 8. One bad quarter is one.
  if (page.steps.some((s) => /one bad quarter/.test(s.text)) && falls(k).times > 1) add('more than one bad quarter', 'step', page.summary);
  if (page.steps.some((s) => /its own forecast for sales/.test(s.text)) && !newestResults(r)?.said?.some((s) => s.about === 'outlook' && salesForecast(s.text, [k.name, r.entity.legal_name ?? '']) && page.outlook?.lines.includes(s.text))) add('no forecast for sales on the page', 'step', '');
  // 9. A name in a title stands in its own filing next to the office.
  for (const f of cards) { const m = /^(.+?) (?:is named|leaves as) (chief executive|finance chief)$/.exec(f.title); if (m && !(f.quote?.includes(m[1]) && f.post?.sure)) add('name without a certain change', 'card', f.title); }
  // 10. The bars of a split add up to the total.
  const x = page.exhibit;
  if (x?.form === 'rows' && k.parts && x.table.rows.at(-1)?.[0] === 'Total' && Math.abs(x.bars.reduce((n, b) => n + b.value, 0) - (k.parts.total - k.parts.before)) > 0.012 * Math.max(Math.abs(k.parts.total - k.parts.before), 0.003 * k.parts.total)) add('bars do not add up', 'chart', x.title);
  return out;
}
