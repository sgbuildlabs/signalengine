import { coreName, escaped } from '@/lib/agents/text';
import { sentences } from '@/lib/agents/filing-text';
import type { EvidenceItem, Said } from '@/lib/types/contracts';

/** What a company says is shown whole and in quotation marks, or not at all. Nothing here says it in other words. */

const CHANGED = /\d\s?(?:%|percent)|[$€£]\s?\d|\b(?:increas|decreas|declin|grew|growth|rose|fell|higher|lower)\w*/i;
/** A sentence, or a point of a list that is complete without a full stop. What was cut on the way here may have lost a "partially offset by". */
export const isWhole = (t: string) => /^["“(]?[\p{Lu}\d$€£]/u.test(t) && !/…/.test(t) && (/[.!?]["”’)]*$/.test(t) || (CHANGED.test(t) && !/(?:[,:;(–—-]|\b(?:and|or|by|of|in|the|an?|to|with|for|from|as|partially|primarily|including|excluding|due))$/i.test(t)));

/** A heading or a bullet that ran into the sentence is none of it. */
const JOINT = /\s{2,}|\s*[\x95•▪■]\s*/;
export const pieces = (t: string) => t.split(JOINT).filter(Boolean);
export const plain = (t: string | undefined) => pieces(t ?? '').at(-1) ?? '';
/** In a notice the sentence behind its title opens with a capital "On" and the day. */
export const untitled = (t: string) => { const at = t.search(/(?<=[\p{L}\d”’)] )On (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d\b/u); return at > 0 ? t.slice(at) : t; };
/** It leans on a sentence before it that nobody sees. */
export const leans = (t: string) => /^(?:Until then|In addition|In connection with (?:this|these|his|her|the foregoing)|These|This|Such|As part of (?:this|that|these|the foregoing)|Also|However|Further(?:more)?|Accordingly|As a result|Thereafter)\b/.test(t);

const PERIOD = 'Q[1-4]|FY\\d*|first|second|third|fourth|[a-z]+ember|january|february|march|april|may|june|july|august|quarter(?:ly)?|three|months?|period|weeks|ended|fiscal|year|20\\d\\d|\\d{1,2}';
const LEAD = new RegExp(`^(?:${PERIOD}|the|our|its|company|total|consolidated|net|reported|as|operating|GAAP|record|delivered|posted|generated|achieved|with|we|s|in|for|of|and|sales|a|an)$`, 'i');
const LONG = /\bfiscal year\b|\b(?:full|entire).year\b|\bannual\b|\b(?:six|nine|twelve) months\b|\b(?:first|second) half\b|year.to.date/i;
const OTHER = /sequential|(?:prior|previous|preceding) quarter|organic|constant|currency|comparable|same.store|segment|pro forma|underlying|excluding|adjusted|expect|guidance|outlook/i;
/** The words before "revenue", when they mean all of it. */
function afterTotal(sentence: string, own: string[]): string | null {
  const m = /\b(?:net )?(?:revenues?|sales)\b(?! (?:from|for|in|of|by|and|mix|volumes?|comps?)\b(?! (?:the |our |its )?(?:[$€£\d]|\w+ (?:quarter|fiscal)|quarter|fiscal|Q\d)))/i.exec(sentence);
  if (!m) return null;
  const lead = own.map((n) => coreName(n)).filter(Boolean).reduce((s, n) => s.replace(new RegExp(`${escaped(n)}(?:,? Inc\\.?)?(?:[’']s?)?`, 'i'), ' '), sentence.slice(0, m.index));
  return lead.split(/[\s,:’'–—-]+/).every((w) => !w || LEAD.test(w)) ? sentence.slice(m.index + m[0].length) : null;
}
/** The words that only say "revenue rose this much to this amount", which stands above the quotation already. */
const SAME = new RegExp(`^(?:${LEAD.source.slice(4, -2)}|revenues?|increas(?:e|ed|es|ing)|decreas(?:e|ed|es|ing)|declin(?:e|ed|ing)|grew|grow(?:ing|th)|rose|fell|up|down|higher|lower|flat|by|to|from|at|was|were|is|compared|comparison|versus|vs|or|over|same|last|prior|earlier|y|yoy|percent|billion|million|b|m|approximately|about|roughly|today|announced|results|representing|which|it|on|basis)$`, 'i');
export function adds(sentence: string, own: string[]): boolean {
  if ((sentence.match(/\d\s?(?:%|percent)/g) ?? []).length > 1 || (sentence.match(/[$€£]\s?\d/g) ?? []).length > 2) return true;
  const rest = own.map((n) => coreName(n)).filter(Boolean).reduce((s, n) => s.replace(new RegExp(escaped(n), 'gi'), ' '), sentence);
  return rest.split(/[\s,:;.()/’'–—-]+/).some((w) => /\p{L}/u.test(w) && !/\d/.test(w) && !SAME.test(w));
}
// "Revenues increased, to cover expected increases in cost" looks back.
export const looksBack = (t: string) => /\b(?:above|below|exceed\w*|beat|surpass\w*)\b[^.]{0,60}\b(?:guidance|outlook|forecast)\b/i.test(t) && !/\b(?:expects?|anticipates?|will)\b/i.test(t) || /\b(?:increased|decreased|grew|declined|rose|fell)\b/i.test(t) && !/\b(?:expects?|anticipates?|will|forecasts?|guidance|outlook|projects?|raises?|raising|reaffirm\w*|estimates?|targets?|(?:is|are|be|now) expect\w+)\b/i.test(t);
/** A forecast for all sales: nothing stands before them but the period and the word for expecting, and a figure follows. */
const AHEAD = /\b(?:expect\w*|now|to|be|forecast\w*|anticipat\w*|continu\w*|project\w*|guid\w*|outlook|rais\w*|(?:re)?affirm\w*|maintain\w*|updat\w*|estimat\w*|currently|management|that|is|are|range|full|FXN)\b/gi;
export function salesForecast(sentence: string, own: string[]): boolean {
  if (looksBack(sentence)) return false;
  const after = afterTotal(sentence.replace(AHEAD, ' ').trim(), own);
  return after !== null && /\$\s?\d|\d\s?(?:%|percent)/.test(after) && !/^[^$%]{0,120}\b(?:margin|income|expenses?|costs?|EBITDA|earnings|EPS|cash flow|segment|organic|comparable|percent(?:age)? of)\b/i.test(sentence);
}
export const isTotal = (sentence: string, own: string[]) => afterTotal(sentence, own) !== null && !LONG.test(sentence);
export interface Stated { change: number; decimals: number; /** The total it goes with, and how finely it is rounded. */ amount: [value: number, step: number] | null; /** It says what it compares with. */ dated: boolean }
/** The rate a sentence gives for all sales of the quarter on a year earlier, or null when that is not plain. */
export function statedGrowth(sentence: string, own: string[]): Stated | null {
  const after = LONG.test(sentence) ? null : afterTotal(sentence, own);
  const m = after === null ? null : /^([^;%]{0,110}?)\b(?:(growth of|increas(?:ed|e|ing)|grew|rose|up|growing|higher)|(decreas(?:ed|e|ing)|declin(?:ed|e|ing)|fell|down|lower|decline of))((?: (?:by|of|approximately|about))* (?:[$€£][\d.,]+ (?:billion|million),? (?:or|and) )?)(\d{1,3}(?:\.\d+)?)\s?(?:%|percent)([^,;.]{0,60})/i.exec(after);
  if (!m || OTHER.test(m[1] + m[6]) || /\b(?:while|segment|income|earnings|margin|[Ii]n (?!the|fiscal)\p{Lu}\p{Ll}+ )/u.test(m[1])) return null;
  const sum = /\b(?:to|of|was|were|totaled) (?:approximately |about )?\$([\d,]+(?:\.(\d+))?) (billion|million)/i.exec(sentence);
  const unit = sum?.[3].toLowerCase() === 'billion' ? 1e9 : 1e6;
  return { change: (m[3] ? -1 : 1) * Number(m[5]), decimals: m[5].split('.')[1]?.length ?? 0, amount: sum && [Number(sum[1].replace(/,/g, '')) * unit, unit / 10 ** (sum[2]?.length ?? 0)], dated: /\byear\b|20\d\d|\bLY\b/i.test(sentence) };
}

export interface Told { text: string; url: string; date: string | null }
/** The sentence on total sales first, with what it leaves out or gives as its reason where it has one, and the one on profit. */
export function quotesOf(release: EvidenceItem | undefined, own: string[]): { sales: Told | null; profit: Told | null; stated: Stated | null } {
  if (!release) return { sales: null, profit: null, stated: null };
  const said = (about: Said['about']) => plain(release.said?.find((s) => s.about === about)?.text);
  const told = (text: string | undefined): Told | null => (text ? { text, url: release.url, date: release.published_at } : null);
  const all = [...new Set([plain(release.quote), said('sales_reason'), said('comparable')])].filter((t) => t && isWhole(t));
  const weight = (t: string) => (isTotal(t, own) ? 4 : 0) + (/\bexclud\w+|\bwithout\b/i.test(t) ? 2 : 0) + (t === said('sales_reason') ? 1.5 : 0) - (/sequential/i.test(t) || LONG.test(t) ? 3 : 0);
  const profit = [said('profit_reason'), said('margin_reason')].find((t) => t && isWhole(t));
  const stated = all.flatMap((t) => sentences(t)).flatMap((s) => statedGrowth(s, own) ?? [])[0] ?? null;
  return { sales: told([...all].sort((a, b) => weight(b) - weight(a))[0]), profit: told(profit), stated };
}
