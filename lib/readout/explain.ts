import type { Figure, OneOff, Part, Parts } from '@/lib/types/contracts';
import { coreName, escaped } from '@/lib/agents/text';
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
  const left = (key: 'value' | 'prior', total: number) => total - parts.list.reduce((n, p) => n + p[key], 0);
  const rest = parts.rest ?? { name: 'Other and between the parts', value: left('value', parts.total), prior: left('prior', parts.before) };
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
export const isAll = (parts: Parts, part: Part): boolean => { const share = by(part) / (parts.total - parts.before); const change = parts.total - parts.before; return share >= 0.95 && share <= 1.1 && noneAgainst(parts, part) && allParts(parts).every((p) => p.name === part.name || by(p) * Math.sign(change) <= 0.05 * Math.abs(change)); };

/** Where a change came from: "US down 14%, China down 7.9%, everywhere else up 32%". Null when no part stands out. */
export function partsLine(parts: Parts): string | null {
  if (parts.own) return null;
  const change = parts.total - parts.before;
  const cash = (n: number) => money(Math.abs(n), parts.currency);
  const word = (p: Part) => partWords(parts, p.name);
  const named = parts.list.filter((p) => p.name !== REST);
  const rest = allParts(parts).find((p) => !named.includes(p));
  const share = (p: Part) => start(isAll(parts, p) ? `${by(p) / change >= 1 ? 'all' : 'nearly all'} of the ${change > 0 ? 'growth' : 'fall'} came from ${word(p)}` : `${word(p)} ${change > 0 ? 'brought in' : 'made up'} ${cash(by(p))} of the ${cash(change)} ${change > 0 ? 'growth' : 'fall'}`);
  // Food brings in the growth of a restaurant. A part that is nearly the whole company explains nothing.
  const whole = (p: Part) => p.prior >= 0.9 * parts.before || /^(?:products?|services?|sales\b.*|(?:net )?revenues?)$|\breimburse/i.test(p.name);
  const counts = (p: Part) => isAll(parts, p) || (isShare(parts, p) && Math.abs(by(p)) >= 0.4 * Math.abs(change));
  // A part with no sales a year earlier has no percentage, but it can be most of the story.
  const added = named.filter((p) => p.prior <= 0 && p.value >= 0.1 * Math.abs(change)).sort((a, b) => b.value - a.value)[0];
  if (added) return change > 0 && (counts(added) || (isShare(parts, added) && by(added) >= 0.25 * change)) ? share(added) : null;
  const list = named.filter((p) => p.prior > 0 && p.value >= 0);
  if (list.length < 2) return null;
  const moved = (p: Part) => (p.value / p.prior - 1) * 100;
  const [top, low] = [list.reduce((a, b) => (by(b) > by(a) ? b : a)), list.reduce((a, b) => (by(b) < by(a) ? b : a))];
  if (Math.abs(change) < 0.01 * parts.before) {
    if (Math.max(...list.map((p) => Math.abs(moved(p)))) < 3) return null;
    // "Everywhere else" is what the names before it leave over.
    return start((list.length <= 3 ? [...list].sort((a, b) => Number(word(a) === 'everywhere else') - Number(word(b) === 'everywhere else')) : [low, top]).map((p) => `${word(p)} ${Math.abs(moved(p)) < 0.5 ? 'flat' : `${moved(p) < 0 ? 'down' : 'up'} ${pct(moved(p))}`}`).join(', '));
  }
  const [lead, against] = change > 0 ? [top, low] : [low, top];
  if (by(lead) * change <= 0) return null;
  // What is left over can take away most of what the parts brought, and then no part explains the total without it.
  if (rest && by(rest) * change < 0 && Math.abs(by(rest)) >= Math.max(0.5 * Math.abs(change), by(against) * change < 0 ? Math.abs(by(against)) : 0)) {
    const together = list.length === named.length ? by({ ...rest, value: parts.total - rest.value, prior: parts.before - rest.prior }) : 0;
    if (restName(parts, rest) !== rest.name && together * change > 0) return `Its divisions together ${change > 0 ? 'added' : 'lost'} ${cash(together)}, but sales outside them ${change > 0 ? 'fell' : 'grew'} ${cash(by(rest))}`;
    return `${list.every((p) => by(p) * change > 0) ? `${NUMBER[list.length]} parts` : start(word(lead))} ${change > 0 ? 'grew' : 'fell'}, but ${rest.name[0].toLowerCase()}${rest.name.slice(1)} ${change > 0 ? 'took' : 'put'} ${cash(by(rest))} ${change > 0 ? 'off' : 'back on'} the total`;
  }
  // What no name covers brought more than any part, so no part comes first.
  if (rest && by(rest) * change > 0 && Math.abs(by(rest)) > Math.abs(by(lead))) return isShare(parts, rest) ? share({ ...rest, name: restName(parts, rest) }) : null;
  // Something large went the other way, so the total hides two stories.
  if (by(against) * change < 0 && Math.abs(by(against)) >= 0.25 * Math.abs(change) && Math.abs(moved(against)) >= 1) return start(change > 0 ? `${word(lead)} grew ${pct(moved(lead))} while ${word(against)} fell ${pct(moved(against))}` : `${word(lead)} fell ${pct(moved(lead))} while ${word(against)} grew ${pct(moved(against))}`);
  // A small part can bring a good piece of the change next to one that is nearly the whole company.
  const small = whole(lead) && list.filter((p) => p !== lead && isShare(parts, p) && Math.abs(by(p)) >= 0.25 * Math.abs(change) && Math.abs(moved(p)) >= 2 * Math.abs(moved(lead))).sort((a, b) => Math.abs(by(b)) - Math.abs(by(a)))[0];
  if (small) return `${share(lead)}, and ${word(small)} ${cash(by(small))}`;
  if (whole(lead) && by(against) * change >= 0) return null;
  if (counts(lead)) return whole(lead) ? null : share(lead);
  if (list.length === named.length && list.every((p) => by(p) * change > 0) && noneAgainst(parts, lead)) return `${NUMBER[list.length]} parts ${change > 0 ? 'grew' : 'fell'}, ${word(lead)} by the most: ${cash(by(lead))}`;
  if (list.length === named.length && list.every((p) => p === lead || by(p) * change <= 0)) return `Only ${word(lead)} ${change > 0 ? 'grew' : 'fell'}, by ${cash(by(lead))}`;
  return start(`${word(lead)} ${change > 0 ? 'grew' : 'fell'} the most, by ${cash(by(lead))}`);
}
/** "with product revenue up 32% and services revenue up 1%": two halves of its sales, as the company gives them. */
export function partsSaid(text: string | null): string | null {
  const half = String.raw`(product|services?|merchandise|equipment|subscription|hardware|software) (revenues?|sales) (up|down) (\d+(?:\.\d+)?)(?:%| percent)`;
  const m = new RegExp(`\\b${half} and ${half}`, 'i').exec(text ?? '');
  const say = (at: number) => `${m![at].toLowerCase()} ${m![at + 1].toLowerCase()} ${m![at + 2].toLowerCase() === 'up' ? 'grew' : 'fell'} ${pct(Number(m![at + 3]))}`;
  // "Mobility and broadband service revenue growth of 2.9 percent was offset by a 9.0 percent decline in equipment revenue."
  const against = /(?:^|[.;] )([A-Z][\w ]{2,50} revenues?) growth of (\d+(?:\.\d+)?)(?:%| percent) was (?:\w+ )?offset by an? (\d+(?:\.\d+)?)(?:%| percent) (?:year-over-year )?decline in (\w+ revenues?)/.exec(text ?? '');
  return m ? `${start(say(1))} and ${say(5)}.` : against && `${against[1]} grew ${pct(Number(against[2]))} and ${against[4]} fell ${pct(Number(against[3]))}.`;
}
/** "Revenue By Client Type" is the heading of a table, no part of a business. A name that says nothing outside the filing is none either. */
const growing = (parts: Parts | null): Part[] => (!parts || parts.own || parts.total - parts.before < 0.01 * parts.before || parts.list.some((p) => /\b(?:by|total) /i.test(p.name)) ? [] : parts.list.filter((p) => p.name !== REST && partWords(parts, p.name) === p.name).sort((a, b) => by(b) - by(a)));
/** The part that added the most sales to a total that grew. */
export const topPart = (parts: Parts | null): { name: string; added: string } | null => { const p = growing(parts).find((p) => by(p) > 0 && allParts(parts!).every((x) => by(x) <= by(p))); return p ? { name: p.name, added: money(by(p), parts!.currency) } : null; };
/** The part that lost the most sales, or stood still, while the total grew. A part too small to matter to the total is none. */
export const lowPart = (parts: Parts | null): { name: string; change: number } | null => { const p = growing(parts).at(-1); const change = p && p.prior > 0 && (p.prior >= 0.05 * parts!.before || -by(p) >= 0.1 * (parts!.total - parts!.before)) ? (p.value / p.prior - 1) * 100 : null; return change !== null && change < 0.5 ? { name: p!.name, change } : null; };
/** The part that brought most of the growth, by a name that says something, when the sentence above points at it. */
export function leadPart(parts: Parts | null): string | null {
  const top = parts?.list.find((p) => p.name === topPart(parts)?.name);
  return parts && top && (isAll(parts, top) || (isShare(parts, top) && by(top) >= 0.6 * (parts.total - parts.before))) && partsLine(parts)?.includes(top.name) ? top.name : null;
}
/** The part that fell most, when the total fell. A part that is nearly the whole company is no place to point at. */
export function weakestPart(parts: Parts | null): string | null {
  if (!parts || parts.own || parts.total >= parts.before) return null;
  const low = parts.list.filter((p) => p.name !== REST).reduce((a, b) => (by(b) < by(a) ? b : a));
  return low.value < low.prior && low.prior < 0.9 * parts.before && partWords(parts, low.name) === low.name ? low.name : null;
}

// ---------- What the company itself gives as a reason ----------
const CAUSE = /(?:due to|(?:primarily|mainly|largely) from|driven (?:primarily |mainly |largely )?by|fuell?ed by|supported by|helped by|thanks to|reflect(?:s|ed|ing)|as a result of|because of|attributable to|led by|including (?=[^,;.]*\b(?:head|tail)winds?\b)|\bon (?=(?:an? )?(?:[\w-]+ )?(?:volume|price|pricing)\b))\s*(.*)/i;
/** Where the reasons end and what worked against them begins: "partially offset by", "which more than offset". */
const OFFSET = /;|,? (?:(?:which|that|and) )?(?:(?:more than|partially|partly|largely|mostly|fully|only) )*offset\b|,? (?:partially|partly) /i;
/** Only the first reason. What comes after "partially offset by" points the other way. */
const causes = (text: string | null) => { const m = CAUSE.exec(text ?? ''); return m && !/\boffset\b/i.test(m.input.slice(0, m.index)) ? m[1] : ''; };
export const firstCause = (text: string | null) => causes(text).split(/,|;| partially | partly | offset | and /i)[0];
/** All the reasons up to what points the other way. */
export const allCauses = (text: string | null) => causes(text).split(OFFSET)[0].trim().replace(/[.,]$/, '');
/** What a sentence says before it gives the reason: which figure moved, and which way. */
export const beforeCause = (text: string) => text.slice(0, CAUSE.exec(text)?.index ?? text.length);
/** Praise, or a sum of what the total is made of. Neither is a reason. */
const PRAISE = /\b(?:execution|momentum|performance|records?|consecutive (?:quarter|year)|broad-based (?:strength|growth|demand))\b|^(?:continued )?(?:strong|solid) (?:growth|results|quarter)$/i;
const SUM = /\borganic\b|percentage[- ]point|\bunderlying (?:sales|revenue|growth)|\boperational(?:ly)? (?:increase|decrease|growth|decline)|\badjusted (?:operating|gross|net)\b/i;
/** Growth because sales grew somewhere says where, not why. Names are told by their capitals, so that part must not ignore case. */
const WHERE = /segments?\b|division|across|region|sectors\b|internationally|\b(?:our|its|both|all|the) (?:[\w&-]+ ){1,5}(?:business|programs?|segments?|services|solutions|network)\b|(?:growth|increases?|decreases?|declines?) in (?:both|all|our|its)\b|(?:higher|lower|increased|decreased|growth in|increase in|decrease in|decline in) (?:(?!and )[\w-]+ ){0,4}(?:sales|revenues?)\b(?! leverage)/i;
const IN_PLACE = /(?:[Gg]rowth|[Ii]ncreases?|[Dd]ecreases?|[Dd]eclines?) in \p{Lu}/u;
/** "double-digit growth in cloud applications", said about sales. */
const GREW_IN = /^(?:[\w%.-]+ ){0,4}(?:growth|increases?|decreases?|declines?|strength) in /i;
/** A comparison with the quarter before says nothing about a year. */
const SEQUENTIAL = /sequential|quarter[- ]over[- ]quarter|(?:from|than|compared (?:to|with)) the (?:prior|previous|preceding) quarter/i;
const YEARLY = /year[- ]over[- ]year|year[- ]ago|prior[- ]year|(?:same|comparable) (?:quarter|period)|quarter of (?:fiscal )?20\d\d/i;

const MORE = 'higher|increas\\w+|growth (?:in|of)|more|greater|additional|rising';
const LESS = 'lower|less|decreas\\w+|declin\\w+|reduc\\w+|fewer|falling|weaker|softer';
const GOOD = 'favorable|improved|stronger';
const BAD = 'less favorable|unfavorable|adverse|weaker|softer';
/** The next item of a list. A bare "and" often joins two words of one name, so it needs a word that opens a new item. */
const NEXT_ITEM = new RegExp(`,? and,? to a lesser (?:extent|degree),? |, (?:and |as well as )?| (?:and|as well as) (?=(?:(?:an?|the|its|our|continued) |[$€£\\d]|(?:${MORE}|${LESS}|${GOOD}|${BAD})\\b))`, 'gi');
/** These go on with the item before them. */
const GOES_ON = /^(?:with|including|reflecting|which|that|supported|helped|such|net of|led|driven|primarily|mainly|particularly|especially|where|despite|compared|excluding|related|in|on|for|by|from|of|to)\b/i;
const COST = /\b(?:costs?|expenses?|charges?|tariffs?|tax(?:es)?|freight|wages?|compensation|inflation\w*|provisions?|amortization|depreciation|impairments?|discounts?|loss(?:es)?|advertising)\b/i;
const NO_COST = /\b(?:savings|refunds?|income|profit|gains?)\b/i;
/** Which way a reason pushes the figure. Null when its own words do not say. */
function pushes(item: string, on: Figured): 1 | -1 | null {
  const judged = new RegExp(`\\b(?:(${BAD})|(${GOOD}))\\b`, 'i').exec(item);
  if (judged && on !== 'costs') return judged[1] ? -1 : 1;
  const moved = new RegExp(`\\b(?:(${MORE})|(${LESS}))\\b`, 'i').exec(item);
  if (!moved || (on === 'sales' && COST.test(item))) return null;
  return (moved[1] ? 1 : -1) * (on === 'profit' && COST.test(item) && !NO_COST.test(item) ? -1 : 1) as 1 | -1;
}
type Figured = 'sales' | 'profit' | 'costs';
/** The end of a clause that goes on, so no end of a quotation. */
export const OPEN_END = /\b(?:and|or|which|that|than|by|of|in|the|an?|to|with|for|from|as|more|partially)$/i;
/** `text` is word for word. `whole`: nothing the company listed was left out. */
export interface Reason { text: string; where: boolean; whole: boolean; /** The sentence goes on with what worked the other way. */ against?: boolean }
/** The items of a list that are reasons for a move this way, as one piece of the sentence. `up`: whether the figure rose. */
export function reasonIn(sentence: string | null, about: { on?: Figured; up?: boolean | null; names?: string[] } = {}, most = 24): Reason | null {
  if (!sentence || (SEQUENTIAL.test(sentence) && !YEARLY.test(sentence))) return null;
  const { on = 'sales', up = null, names = [] } = about;
  const all = allCauses(sentence);
  const cuts = [...all.matchAll(NEXT_ITEM)].filter((m) => !GOES_ON.test(all.slice(m.index + m[0].length)));
  const items = [0, ...cuts.map((m) => m.index + m[0].length)].map((from, i) => ({ from, to: cuts[i]?.index ?? all.length }));
  const head = (x: { from: number; to: number }) => all.slice(x.from, x.to).split(',')[0];
  const fits = (x: { from: number; to: number }) => !PRAISE.test(head(x)) && !SUM.test(head(x)) && (up === null || pushes(head(x), on) !== (up ? -1 : 1));
  const start = items.findIndex(fits);
  // A total that is only split up has no reason further down the list either.
  // Praise that names a place was the first thing it said, so what comes after it is not the main one.
  if (start < 0 || items.slice(0, start).some((x) => SUM.test(head(x)) || (PRAISE.test(head(x)) && / in /.test(head(x))))) return null;
  let end = start;
  const upTo = (i: number) => all.slice(items[start].from, items[i].to);
  while (end + 1 < items.length && fits(items[end + 1]) && wordCount(upTo(end + 1)) <= most) end++;
  const [text, first] = [upTo(end), head(items[start])];
  if (text.length < 4 || wordCount(text) > most || OPEN_END.test(text)) return null;
  // "Mounjaro and Zepbound" are products, and a phrase with the name of a part in it is about that part.
  const places = /^(?:\p{Lu}[\w®™’-]*(?: |$)|(?:and|the|of) )+$/u.test(first) || names.some((n) => first.toLowerCase().includes(n.toLowerCase().split(/ and | & /)[0]));
  return { text, where: places || ((WHERE.test(first) || IN_PLACE.test(first) || (on === 'sales' && GREW_IN.test(first))) && !PRICE.test(first) && !VOLUME.test(first)), whole: text === all, ...(/\boffset\b/i.test(sentence.slice(sentence.indexOf(all) + all.length)) && { against: true }) };
}
export const PRICE = /\bpric(?:e|es|ing)\b|\byields?\b|surcharge|average (?:ticket|transaction|check)|rate increases/i;
export const VOLUME = /\bvolumes?\b|\b(?:more|new|additional|number of|growth in|increase in) (?:[\w-]+ )?customers?\b|\bcustomer (?:growth|additions|gains)\b|\btraffic\b|\btransactions\b|memberships?\b|\bsubscribers?\b|concentrate sales|\bunits\b/i;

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

/** "All Acme plc shares were acquired by Acme Corporation": nothing was bought or sold. */
export const withinItself = (quote: string, name: string) => new RegExp(`\\b${escaped(coreName(name))}\\b[^.;]{0,100}\\b(?:was|were) acquired by (?:the )?${escaped(coreName(name))}\\b`, 'i').test(quote);

/** The other company in a merger agreement, before or after the word itself: "Acme, Cedar Corp, a wholly owned subsidiary of Acme, and Birch Corp entered into an Agreement and Plan of Merger". A subsidiary or somebody's representative is only there to sign. */
export function mergerWith(quote: string, own: string[]): string | null {
  const text = quote.replace(/\s*\([^()]*\)/g, '').split(/,? pursuant to\b|\. (?=\p{Lu}\p{Ll}+ )/u).find((s) => /\bAgreement and Plan of Merger\b/.test(s)) ?? '';
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\d ]/gu, '').split(' ').filter((w) => w && !/^(?:the|inc|corp|corporation|company|co)$/.test(w)).join(' ');
  const mine = own.map(words).filter(Boolean);
  const same = (a: string, b: string) => `${a} `.startsWith(`${b} `) || `${b} `.startsWith(`${a} `);
  const list = text.split(/,\s+|\s+and\s+(?=\p{Lu}|the )|\s+(?:entered|by and among|by and between|among|between|with)\s+/u).map((p) => p.trim().replace(/^and /, '').replace(/ (?:Inc|Corp|Corporation|Incorporated|LLC|Ltd|plc|L\.P|N\.V|S\.A)\.?$/i, ''));
  const party = (p: string) => new RegExp(`^${PROPER}$`).test(p) && !/^(?:Inc|Corp|LLC|Ltd|L\.P|N\.V|S\.A)\b/.test(p) && !new RegExp(`^(?:${MONTH}) `).test(p);
  const described = (i: number) => { const rest = list.slice(i + 1); const next = rest.findIndex(party); return rest.slice(0, next < 0 ? undefined : next).join(', '); };
  return list.find((p, i) => party(p) && !/\b(?:Sub|Merger|Parent|Holdco|Company)\b/.test(p) && words(p) !== '' && !mine.some((m) => same(m, words(p))) && !/\bsubsidiary\b|\brepresentative\b/i.test(described(i))) ?? null;
}

export interface Cost { name: 'The cost of what it sells' | 'Research' | 'Overhead'; now: number; before: number }
/** With falling sales every cost takes a larger share. Then it counts only when it moved in money too, by half of what profit did. */
export const costInMoney = (sales: { value: number; prior: number }, profit: [now: number, before: number], cost: [now: number, before: number]) => sales.value >= sales.prior || (cost[0] - cost[1]) * (cost[0] / sales.value > cost[1] / sales.prior ? 1 : -1) >= Math.abs(profit[0] - profit[1]) / 2;
/** The cost that moved profit most, as a share of the same quarter's sales. It counts only when it covers half of what the share kept as profit moved by. */
export function movedCost(sales: Figure, kept: [now: number, before: number], costs: Array<{ name: Cost['name']; figure: Figure }>): Cost | null {
  if (!sales.value || !sales.prior) return null;
  const by = kept[0] - kept[1];
  const against = (c: Cost) => (c.now - c.before) * -Math.sign(by);
  const top = costs.flatMap(({ name, figure: f }): Cost[] => (f.value !== null && f.prior !== null && f.end === sales.end && f.period === sales.period && f.currency === sales.currency ? [{ name, now: (f.value / sales.value!) * 100, before: (f.prior / sales.prior!) * 100 }] : [])).sort((a, b) => against(b) - against(a))[0];
  const paid = (c: [number, number]): [number, number] => [c[0] * sales.value! / 100, c[1] * sales.prior! / 100];
  // All the costs on record together have to lead to this move. When they point the other way, one that is not listed made it. In money that shows once both large ones are known.
  const all = costs.filter((c) => c.figure.value !== null && c.figure.prior !== null);
  const sum = all.reduce((n, { figure: f }) => n + f.value! / sales.value! - f.prior! / sales.prior!, 0) * -100;
  const left = sales.value - sales.prior - all.reduce((n, { figure: f }) => n + f.value! - f.prior!, 0);
  const profit = (kept[0] * sales.value - kept[1] * sales.prior) / 100;
  const covers = (known: number, move: number) => known * move > 0 && Math.abs(known) >= Math.abs(move) / 2;
  if (!covers(sum, by) || (['The cost of what it sells', 'Overhead'].every((name) => all.some((c) => c.name === name)) && profit * by > 0 && !covers(left, profit))) return null;
  return top && Math.abs(by) >= 0.2 && against(top) >= 0.5 && against(top) >= Math.abs(by) / 2 && costInMoney({ value: sales.value, prior: sales.prior }, paid(kept), paid([top.now, top.before])) ? top : null;
}

/** As many sentences as fit in a line or two, best first. */
export const brief = (sentences: Array<string | null | false | undefined>, most = 38): string => {
  const kept: string[] = [];
  for (const s of sentences) if (s && !kept.includes(s) && kept.length < 2 && wordCount([...kept, s].join(' ')) <= most) kept.push(s);
  return kept.join(' ');
};
export const plus = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%`;
