import type { Figure, OneOff, Part, Parts } from '@/lib/types/contracts';
import { money, pct, wordCount } from './words';

/** Sentences that explain a figure with other figures. All of it is arithmetic on what was filed, or a quotation. */
const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
const REST = 'Head office and other';
/** The rest of the world has many names in filings. In a sentence it is "everywhere else"; the chart keeps the name. */
const ELSEWHERE = /^(?:(?:all )?other (?:international|countries|foreign countries|regions?|areas?)|rest of (?:the )?world|non[- ]us)$/i;
/** Names that say nothing outside the filing. */
const MAIN = /^(?:primary|core|reportable)$/i;
const OTHERS = /^(?:all |corporate and |head office and )?(?:other|others)(?: operating)?(?: (?:segments?|businesses|products|operations))?$|^corporate$/i;
export const partWords = (parts: Parts, name: string) => (parts.by === 'region' && ELSEWHERE.test(name) ? 'everywhere else' : MAIN.test(name) ? 'its main business' : OTHERS.test(name) ? 'its other businesses' : name);
const start = (s: string) => s[0].toUpperCase() + s.slice(1);
const NUMBER = ['', '', 'Both', 'All three', 'All four', 'All five', 'All six', 'All seven', 'All eight'];
const by = (p: Part) => p.value - p.prior;

/** What the named parts leave over. Rounding is no part, unless it is a real piece of the change. */
export function restOf(parts: Parts): Part | null {
  if (parts.rest) return parts.rest;
  const left = (key: 'value' | 'prior', total: number) => total - parts.list.reduce((n, p) => n + p[key], 0);
  const rest = { name: 'Other and between the parts', value: left('value', parts.total), prior: left('prior', parts.before) };
  const change = Math.abs(parts.total - parts.before);
  return Math.abs(by(rest)) > 0.01 * change || Math.max(Math.abs(rest.value), Math.abs(rest.prior)) > 0.003 * Math.abs(parts.total) ? rest : null;
}
/** A head office has costs. Where sales stand outside the divisions, they are called that. */
export const restName = (parts: Parts, rest: Part) => (parts.by === 'segment' && rest.name === REST && rest.value > 0 && rest.prior > 0 ? 'Outside the divisions' : rest.name);
/** Every part, so that the bars and the table always end at the total. */
export const allParts = (parts: Parts): Part[] => [...parts.list, ...[restOf(parts)].filter((p): p is Part => p !== null)];

/** A part is a share of the change only when it moved the same way, is smaller than it, and nothing large moved against it. */
export function isShare(parts: Parts, part: Part): boolean {
  const change = parts.total - parts.before;
  return change !== 0 && by(part) * change > 0 && Math.abs(by(part)) < 0.95 * Math.abs(change) && noneAgainst(parts, part);
}
const noneAgainst = (parts: Parts, part: Part) => { const change = parts.total - parts.before; return allParts(parts).every((p) => p.name === part.name || by(p) * change >= 0 || Math.abs(by(p)) <= 0.1 * Math.abs(change)); };
/** One part is the whole story: the others together hardly moved. */
export const isAll = (parts: Parts, part: Part): boolean => { const share = by(part) / (parts.total - parts.before); return share >= 0.95 && share <= 1.1 && noneAgainst(parts, part); };

/** Where a change came from: "US down 14%, China down 7.9%, everywhere else up 32%". Null when no part stands out. */
export function partsLine(parts: Parts): string | null {
  if (parts.own) return null;
  const change = parts.total - parts.before;
  const cash = (n: number) => money(Math.abs(n), parts.currency);
  const word = (p: Part) => partWords(parts, p.name);
  const named = parts.list.filter((p) => p.name !== REST);
  const rest = allParts(parts).find((p) => !named.includes(p));
  const share = (p: Part) => start(isAll(parts, p) ? `${by(p) / change >= 1 ? 'all' : 'nearly all'} of the ${change > 0 ? 'growth' : 'fall'} came from ${word(p)}` : `${word(p)} ${change > 0 ? 'brought in' : 'lost'} ${cash(by(p))} of the ${cash(change)} ${change > 0 ? 'growth' : 'that went missing'}`);
  // Food brings in the growth of a restaurant. A part that is nearly the whole company explains nothing.
  const whole = (p: Part) => p.prior >= 0.9 * parts.before || /^(?:products?|services?|sales\b.*|(?:net )?revenues?)$|\breimburse/i.test(p.name);
  const counts = (p: Part) => isAll(parts, p) || (isShare(parts, p) && Math.abs(by(p)) >= 0.4 * Math.abs(change));
  // A part with no sales a year earlier has no percentage, but it can be most of the story.
  const added = named.filter((p) => p.prior <= 0 && p.value >= 0.1 * Math.abs(change)).sort((a, b) => b.value - a.value)[0];
  if (added) return change > 0 && counts(added) ? share(added) : null;
  const list = named.filter((p) => p.prior > 0 && p.value >= 0);
  if (list.length < 2) return null;
  const moved = (p: Part) => (p.value / p.prior - 1) * 100;
  const [top, low] = [list.reduce((a, b) => (by(b) > by(a) ? b : a)), list.reduce((a, b) => (by(b) < by(a) ? b : a))];
  if (Math.abs(change) < 0.01 * parts.before) {
    if (Math.max(...list.map((p) => Math.abs(moved(p)))) < 3) return null;
    return start((list.length <= 3 ? list : [low, top]).map((p) => `${word(p)} ${Math.abs(moved(p)) < 0.5 ? 'flat' : `${moved(p) < 0 ? 'down' : 'up'} ${pct(moved(p))}`}`).join(', '));
  }
  const [lead, against] = change > 0 ? [top, low] : [low, top];
  if (by(lead) * change <= 0) return null;
  // What is left over can take away most of what the parts brought, and then no part explains the total without it.
  if (rest && by(rest) * change < 0 && Math.abs(by(rest)) >= Math.max(0.5 * Math.abs(change), by(against) * change < 0 ? Math.abs(by(against)) : 0)) {
    const together = list.length === named.length ? by({ ...rest, value: parts.total - rest.value, prior: parts.before - rest.prior }) : 0;
    if (restName(parts, rest) !== rest.name && together * change > 0) return `Its divisions together ${change > 0 ? 'added' : 'lost'} ${cash(together)}, but sales outside them ${change > 0 ? 'fell' : 'grew'} ${cash(by(rest))}`;
    return `${list.every((p) => by(p) * change > 0) ? `${NUMBER[list.length]} parts` : start(word(lead))} ${change > 0 ? 'grew' : 'fell'}, but ${rest.name[0].toLowerCase()}${rest.name.slice(1)} ${change > 0 ? 'took' : 'put'} ${cash(by(rest))} ${change > 0 ? 'off' : 'back on'} the total`;
  }
  // Something large went the other way, so the total hides two stories.
  if (by(against) * change < 0 && Math.abs(by(against)) >= 0.25 * Math.abs(change) && Math.abs(moved(against)) >= 1) return start(change > 0 ? `${word(lead)} grew ${pct(moved(lead))} while ${word(against)} fell ${pct(moved(against))}` : `${word(lead)} fell ${pct(moved(lead))} while ${word(against)} grew ${pct(moved(against))}`);
  // A small part can bring a good piece of the change next to one that is nearly the whole company.
  const small = whole(lead) && list.filter((p) => p !== lead && isShare(parts, p) && Math.abs(by(p)) >= 0.25 * Math.abs(change) && Math.abs(moved(p)) >= 2 * Math.abs(moved(lead))).sort((a, b) => Math.abs(by(b)) - Math.abs(by(a)))[0];
  if (small) return `${share(small)}, while ${word(lead)} ${change > 0 ? 'grew' : 'fell'} ${pct(moved(lead))}`;
  if (whole(lead) && by(against) * change >= 0) return null;
  if (counts(lead)) return whole(lead) ? null : share(lead);
  if (list.length === named.length && list.every((p) => by(p) * change > 0) && noneAgainst(parts, lead)) return `${NUMBER[list.length]} parts ${change > 0 ? 'grew' : 'fell'}, ${word(lead)} by the most: ${cash(by(lead))}`;
  // The largest part going the other way is worth a word, however little it moved.
  const main = list.reduce((a, b) => (b.value > a.value ? b : a));
  return start(`${word(lead)} ${change > 0 ? 'grew' : 'fell'} the most, by ${cash(by(lead))}${by(main) * change < 0 && Math.abs(moved(main)) >= 1 ? `, while ${word(main)} ${change > 0 ? 'fell' : 'grew'} ${pct(moved(main))}` : ''}`);
}
/** "with product revenue up 32% and services revenue up 1%": two halves of its sales, as the company gives them. */
export function partsSaid(text: string | null): string | null {
  const half = String.raw`(product|services?|merchandise|equipment|subscription|hardware|software) (revenues?|sales) (up|down) (\d+(?:\.\d+)?)(?:%| percent)`;
  const m = new RegExp(`\\b${half} and ${half}`, 'i').exec(text ?? '');
  const say = (at: number) => `${m![at].toLowerCase()} ${m![at + 1].toLowerCase()} ${m![at + 2].toLowerCase() === 'up' ? 'grew' : 'fell'} ${pct(Number(m![at + 3]))}`;
  return m && `${start(say(1))} and ${say(5)}.`;
}
/** The part that fell most, when the total fell. A part that is nearly the whole company is no place to point at. */
export function weakestPart(parts: Parts | null): string | null {
  if (!parts || parts.own || parts.total >= parts.before) return null;
  const low = parts.list.filter((p) => p.name !== REST).reduce((a, b) => (by(b) < by(a) ? b : a));
  return low.value < low.prior && low.prior < 0.9 * parts.before && partWords(parts, low.name) === low.name ? low.name : null;
}

// ---------- What the company itself gives as a reason ----------
const CAUSE = /(?:due to|driven (?:primarily |mainly |largely )?by|fuell?ed by|supported by|helped by|thanks to|reflect(?:s|ed|ing)|as a result of|because of|attributable to|led by)\s+(.*)/i;
const OFFSET = /;|,? (?:partially|partly) |,? offset /i;
/** Only the first reason. What comes after "partially offset by" points the other way. */
export const firstCause = (text: string | null) => CAUSE.exec(text ?? '')?.[1]?.split(/,|;| partially | partly | offset | and /i)[0] ?? '';
/** All the reasons up to what points the other way. */
export const allCauses = (text: string | null) => (CAUSE.exec(text ?? '')?.[1]?.split(OFFSET)[0] ?? '').trim().replace(/[.,]$/, '');
/** What a sentence says before it gives the reason: which figure moved, and which way. */
export const beforeCause = (text: string) => text.slice(0, CAUSE.exec(text)?.index ?? text.length);
/** Praise, or a sum of what the total is made of. Neither is a reason. */
const PRAISE = /\b(?:execution|momentum|performance|broad-based (?:strength|growth|demand))\b|^(?:continued )?(?:strong|solid) (?:growth|results|quarter)$/i;
const SUM = /\borganic\b|percentage[- ]point|\bunderlying (?:sales|revenue|growth)/i;
/** Growth because sales grew somewhere says where, not why. */
const WHERE = /segments?\b|division|across|region|sectors\b|internationally|\b(?:our|its|both|all|the) (?:[\w&-]+ ){1,5}(?:business|programs?|segments?|services|solutions|network)\b|(?:growth|increases?|decreases?|declines?) in (?:both|all|our|its|\p{Lu})|(?:higher|lower|increased|decreased|growth in|increase in|decrease in|decline in) (?:[\w-]+ ){0,4}(?:sales|revenues?)\b/iu;
/** A comparison with the quarter before says nothing about a year. */
const SEQUENTIAL = /sequential|quarter[- ]over[- ]quarter|(?:from|than|compared (?:to|with)) the (?:prior|previous|preceding) quarter/i;
const YEARLY = /year[- ]over[- ]year|year[- ]ago|prior[- ]year|(?:same|comparable) (?:quarter|period)|quarter of (?:fiscal )?20\d\d/i;
/** The start of a long list of reasons, cut where one of them ends. Empty when even the first is too long. */
function shorten(text: string, words: number): string {
  let t = text;
  while (wordCount(t) > words) { const at = Math.max(t.lastIndexOf(','), t.lastIndexOf(' and ')); if (at <= 0) return ''; t = t.slice(0, at); }
  return t.replace(/,$/, '');
}
/** `text` is word for word. `whole`: nothing the company listed was left out. */
export interface Reason { text: string; where: boolean; whole: boolean }
export function reasonIn(sentence: string | null, names: string[] = [], most = 24): Reason | null {
  if (!sentence || (SEQUENTIAL.test(sentence) && !YEARLY.test(sentence))) return null;
  const [all, first] = [allCauses(sentence), firstCause(sentence).trim().replace(/[.,]$/, '')];
  if (first.length < 4 || PRAISE.test(first) || SUM.test(first)) return null;
  const text = shorten(all, most);
  if (!text) return null;
  // "Mounjaro and Zepbound" are products, and a phrase with the name of a part in it is about that part.
  const places = /^(?:\p{Lu}[\w®™’-]*(?: |$)|(?:and|the|of) )+$/u.test(first) || names.some((n) => first.toLowerCase().includes(n.toLowerCase().split(/ and | & /)[0]));
  return { text, where: places || (WHERE.test(first) && !PRICE.test(first) && !VOLUME.test(first)), whole: text === all };
}
export const PRICE = /\bpric(?:e|es|ing)\b|\byields?\b|surcharge|average (?:ticket|transaction|check)|rate increases/i;
export const VOLUME = /\bvolumes?\b|\bcustomers?\b(?! (?:traffic )?(?:refund|credit))|\btraffic\b|\btransactions\b|memberships?\b|\bsubscribers?\b|concentrate sales|\bunits\b/i;

/** Growth without the amounts that came once. A bought business counts only once it is known what it brought. */
export const withoutOnce = (value: number, prior: number, once: OneOff[]) => ((value - once.reduce((n, o) => n + o.amount, 0)) / prior - 1) * 100;
const grewText = (v: number, noun: string) => (Math.abs(v) < 0.5 ? `${noun} would be flat` : `${noun} would be ${v < 0 ? 'down' : 'up'} about ${pct(v)}`);
/** "Credits taken back and duty refunds owed to customers cut sales by $814M. Without them ..." */
export function onceLine(once: OneOff[], value: number, prior: number, currency: string, division: boolean): string | null {
  if (once.length === 0) return null;
  const bought = once.filter((o) => o.what === 'bought');
  const others = once.filter((o) => o.what !== 'bought');
  const clean = grewText(withoutOnce(value, prior, once), 'sales');
  const lines: string[] = [];
  if (bought.length) {
    const [who, amount] = [`${bought.map((o) => o.name).join(' and ')}, which ${division ? 'its parent' : 'it'} bought,`, money(bought.reduce((n, o) => n + o.amount, 0), currency)];
    lines.push(bought.some((o) => o.mainly) ? `${who} is the main reason for ${amount} of added sales.` : `${who} added ${amount}.`);
  }
  if (others.length) {
    const amount = others.reduce((n, o) => n + o.amount, 0);
    const what = [others.some((o) => o.what === 'credits') && 'credits it took back', others.some((o) => o.what === 'refund') && (amount < 0 ? 'duty refunds owed to customers' : 'duty refunds')].filter(Boolean).join(' and ');
    lines.push(`${start(what)} ${amount < 0 ? 'cut' : 'added'} ${amount < 0 ? `sales by ${money(-amount, currency)}` : `${money(amount, currency)} to sales`}.`);
  }
  return `${lines.join(' ')} Without ${once.length > 1 || others.length ? 'them' : bought[0].mainly ? 'that amount' : 'it'}, ${clean} (our arithmetic).`;
}

export interface Deal { /** `closed`: a purchase or a sale was completed, and the filing we read does not say which. */ what: 'bought' | 'left' | 'closed'; /** It left by a sale, not by a split-off. */ sold?: boolean; name: string | null; /** The day it closed, as the filing gives it. */ date: string | null; url: string }
const PROPER = String.raw`[A-Z][\w&’'-]*(?:\.(?=[A-Z]))?(?:,? (?:(?:and|&|of) )?[A-Z][\w&’'-]*){0,4}`;
const NO_NAME = /^(?:The |Company|Merger|Separation|Spin-?Off|Distribution|Transaction|Agreement|Registrant|Closing|Parent|Business|Purchase|Securities|Common|Shares?)\b/i;
/** Which business came or went, from the sentence that says the deal closed. */
export function dealOf(quote: string, published: string, url: string): Deal | null {
  // '(the “Spin-Off”)' stands between a word and what it belongs to.
  const text = quote.replace(/\s*\([^()]*\)/g, '');
  if (/\bParent\b|\bmerger sub\b|surviving corporation|(?:acquisition|purchase) of (?:the Company|the Registrant)/i.test(text)) return null;
  // The sentence that names it can be the one about who owned it until then.
  const owned = new RegExp(`(${PROPER}) (?:was|had been) a wholly[- ]owned subsidiary`).exec(text)?.[1].split(', ').at(-1);
  if (owned && /spin-?off|separation/i.test(text) && !NO_NAME.test(owned)) return { what: 'left', name: owned, date: published, url };
  const of = (nouns: string) => new RegExp(`\\b(?:${nouns})(?: to ${PROPER}(?:,? Inc\\.?)?,?)? (?:of|from the Company of) (?:(?:all|100%|substantially all) of )?(?:the (?:outstanding|issued)[^.;]{0,60}? of )?(?:(?:its|the|our|the Company[’']s)(?: \\w+ing)? )?(rights to (?:the |its )?${PROPER}(?: (?:business|brand))?(?: in (?:the )?${PROPER})?|${PROPER}| ?[a-z]+ (?=business))?`).exec(text);
  const sold = of('[Dd]ivestiture|[Dd]isposition|[Ss]ale') ?? new RegExp(`\\bsold (?:all of )?(?:(?:its|the|our) )?(${PROPER})(?: \\w+){0,2} to\\b`).exec(text);
  const left = sold ?? of('[Ss]pin-?[Oo]ff|[Ss]eparation')
    ?? (/spin-?off|separation/i.test(text) ? new RegExp(`\\b[Dd]istribution (?:by [\\w ]{1,40}? )?of (?:\\d[\\d.]*% of |all of )?(?:the )?(?:issued and )?outstanding (?:shares|common stock) of (${PROPER})`).exec(text) : null);
  const bought = of('[Aa]cquisition|[Pp]urchase') ?? new RegExp(`\\bacquired (?:all of )?(?:the (?:outstanding|issued)[^.;]{0,60}? of )?(${PROPER})`).exec(text);
  if (!/complet|closed|consummat|effective|acquired/i.test(text) || !!left === !!bought) return null;
  const name = (left ?? bought)![1]?.trim().replace(/^rights/, 'the rights').replace(/\bPRC$/, 'China').replace(/\bthe China$/, 'China').replace(/,? (?:Inc|LLC|Ltd|Corp|Corporation|L\.P|plc|Co)\.?$/i, '').replace(/[’']s$/, '') ?? null;
  const day = [...quote.matchAll(new RegExp(`(?:${MONTH}) \\d{1,2}, 20\\d\\d`, 'g'))].map((m) => Date.parse(`${m[0]} UTC`)).filter((d) => d <= Date.parse(published)).at(0);
  return { what: left ? 'left' : 'bought', ...(sold && { sold: true }), name: name && (/^the rights to /.test(name) || !NO_NAME.test(name)) && /[A-Z]/.test(name) ? name : null, date: day ? new Date(day).toISOString().slice(0, 10) : published, url };
}

/** The other company in a merger agreement: "by and among the Company, Birch Corp, a Delaware corporation, and Birch Merger Sub, Inc." */
export function mergerWith(quote: string, own: string[]): string | null {
  const parties = /\bAgreement and Plan of Merger\b.*?\b(?:by and (?:among|between)|among|between|with)\b(.*)/.exec(quote.replace(/\s*\([^()]*\)/g, ''))?.[1] ?? '';
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\d ]/gu, '').split(' ').filter((w) => w && !/^(?:the|inc|corp|corporation|company|co)$/.test(w)).join(' ');
  const mine = own.map(words).filter(Boolean);
  const same = (a: string, b: string) => `${a} `.startsWith(`${b} `) || `${b} `.startsWith(`${a} `);
  return parties.split(/,\s+|\s+and\s+(?=\p{Lu}|the )/u).map((p) => p.trim().replace(/^and /, '').replace(/ (?:Inc|Corp|Corporation|LLC|Ltd|plc|L\.P|N\.V|S\.A)\.?$/i, ''))
    .find((p) => new RegExp(`^${PROPER}$`).test(p) && !/\b(?:Sub|Merger|Parent|Holdco|Company)\b|^(?:Inc|Corp|LLC|Ltd|L\.P|N\.V|S\.A)\b/.test(p) && !new RegExp(`^(?:${MONTH}) `).test(p) && words(p) !== '' && !mine.some((m) => same(m, words(p)))) ?? null;
}

export interface Cost { name: 'The cost of what it sells' | 'Research' | 'Overhead'; now: number; before: number }
/** The cost that moved profit most, as a share of the same quarter's sales. It counts only when it covers half of what the share kept as profit moved by. */
export function movedCost(sales: Figure, kept: [now: number, before: number], costs: Array<{ name: Cost['name']; figure: Figure }>): Cost | null {
  if (!sales.value || !sales.prior) return null;
  const by = kept[0] - kept[1];
  const against = (c: Cost) => (c.now - c.before) * -Math.sign(by);
  const top = costs.flatMap(({ name, figure: f }): Cost[] => (f.value !== null && f.prior !== null && f.end === sales.end && f.period === sales.period && f.currency === sales.currency ? [{ name, now: (f.value / sales.value!) * 100, before: (f.prior / sales.prior!) * 100 }] : [])).sort((a, b) => against(b) - against(a))[0];
  return top && Math.abs(by) >= 0.2 && against(top) >= 0.5 && against(top) >= Math.abs(by) / 2 ? top : null;
}

/** As many sentences as fit in a line or two, best first. */
export const brief = (sentences: Array<string | null | false | undefined>, most = 38): string => {
  const kept: string[] = [];
  for (const s of sentences) if (s && !kept.includes(s) && kept.length < 2 && wordCount([...kept, s].join(' ')) <= most) kept.push(s);
  return kept.join(' ');
};
export const plus = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%`;
