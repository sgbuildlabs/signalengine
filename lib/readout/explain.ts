import type { Part, Parts } from '@/lib/types/contracts';
import { coreName, escaped } from '@/lib/agents/text';
import { money, pct } from './words';

/** Where a total moved, part by part. All of it is arithmetic on what was filed. */
const REST = 'Head office and other';
/** The rest of the world has many names in filings. In a sentence it is "everywhere else"; the chart keeps the name. */
const ELSEWHERE = /^(?:(?:all )?other (?:international|countries|foreign countries|regions?|areas?)|rest of (?:the )?world|non[- ]us)$/i;
/** Names that say nothing outside the filing. */
const MAIN = /^(?:primary|core|reportable)$/i;
const OTHERS = /^(?:all |corporate and |head office and )?(?:other|others)(?: operating)?(?: (?:segments?|businesses|products|operations))?$|^corporate$/i;
const partWords = (parts: Parts, name: string) => (parts.by === 'region' && ELSEWHERE.test(name) ? 'everywhere else' : MAIN.test(name) ? 'its main business' : OTHERS.test(name) ? 'its other businesses' : name);
/** "Group1" is a code of the filing's own. */
const CODE = /\p{L}\d$/u;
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
function isShare(parts: Parts, part: Part): boolean {
  const change = parts.total - parts.before;
  return change !== 0 && by(part) * change > 0 && Math.abs(by(part)) < 0.95 * Math.abs(change) && noneAgainst(parts, part);
}
const noneAgainst = (parts: Parts, part: Part) => { const change = parts.total - parts.before; return allParts(parts).every((p) => p.name === part.name || by(p) * change >= 0 || Math.abs(by(p)) <= 0.1 * Math.abs(change)); };
/** One part is the whole story: the others together hardly moved. */
const isAll = (parts: Parts, part: Part): boolean => { const share = by(part) / (parts.total - parts.before); const change = parts.total - parts.before; return share >= 0.95 && share <= 1.1 && noneAgainst(parts, part) && allParts(parts).every((p) => p.name === part.name || by(p) * Math.sign(change) <= 0.05 * Math.abs(change)); };

/** Where a change came from: "US down 14%, China down 7.9%, everywhere else up 32%". Null when no part stands out. */
export function partsLine(parts: Parts): string | null {
  if (parts.own || parts.list.some((p) => CODE.test(p.name))) return null;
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

/** "All Acme plc shares were acquired by Acme Corporation": nothing was bought or sold. */
export const withinItself = (quote: string, name: string) => new RegExp(`\\b${escaped(coreName(name))}\\b[^.;]{0,100}\\b(?:was|were) acquired by (?:the )?${escaped(coreName(name))}\\b`, 'i').test(quote);
