import type { OneOff, Parts, RunRecord } from '@/lib/types/contracts';
import { midSentence, money, pct, wordCount } from './words';

/** Sentences that explain a figure with other figures. All of it is arithmetic on what was filed, or a quotation. */
const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
const REST = 'Head office and other';
/** The rest of the world has many names in filings. In a sentence it is "everywhere else"; the chart keeps the name. */
const ELSEWHERE = /^(?:(?:all )?other (?:international|countries|foreign countries|regions?|areas?)|rest of (?:the )?world)$/i;
const said = (parts: Parts, name: string) => (parts.by === 'region' && ELSEWHERE.test(name) ? 'everywhere else' : name);
const start = (s: string) => s[0].toUpperCase() + s.slice(1);
const NUMBER = ['', '', 'Both', 'All three', 'All four', 'All five', 'All six', 'All seven', 'All eight'];

/** Where a change came from: "US down 14%, China down 7.9%, everywhere else up 32%". Null when no part stands out. */
export function partsLine(parts: Parts): string | null {
  if (parts.own) return null;
  const change = parts.total - parts.before;
  const cash = (n: number) => money(Math.abs(n), parts.currency);
  // A part with no sales a year earlier has no percentage, but it can be most of the story.
  const added = parts.list.filter((p) => p.name !== REST && p.prior <= 0 && p.value >= 0.1 * Math.abs(change)).sort((a, b) => b.value - a.value)[0];
  if (added) return change > 0 && added.value >= 0.4 * change && added.value <= 1.05 * change ? `${start(said(parts, added.name))} brought in ${cash(added.value)} of the ${cash(change)} growth` : null;
  const list = parts.list.filter((p) => p.name !== REST && p.prior > 0).map((p) => ({ name: said(parts, p.name), by: p.value - p.prior, change: (p.value / p.prior - 1) * 100 }));
  if (list.length < 2) return null;
  const [top, low] = [list.reduce((a, b) => (b.by > a.by ? b : a)), list.reduce((a, b) => (b.by < a.by ? b : a))];
  const moved = (p: typeof top) => (Math.abs(p.change) < 0.5 ? 'flat' : `${p.change < 0 ? 'down' : 'up'} ${pct(p.change)}`);
  if (Math.abs(change) < 0.01 * parts.before) {
    if (Math.max(...list.map((p) => Math.abs(p.change))) < 3) return null;
    const shown = list.length <= 3 ? list : [low, top];
    return start(shown.map((p) => `${p.name} ${moved(p)}`).join(', '));
  }
  const [lead, against] = change > 0 ? [top, low] : [low, top];
  // Something large went the other way, so the total hides two stories.
  if (against.by * change < 0 && Math.abs(against.by) >= 0.25 * Math.abs(change) && Math.abs(against.change) >= 1) return start(change > 0 ? `${lead.name} grew ${pct(lead.change)} while ${against.name} fell ${pct(against.change)}` : `${lead.name} fell ${pct(lead.change)} while ${against.name} grew ${pct(against.change)}`);
  // When something else shrank, the gains add up to more than the total, and "of the growth" would mislead.
  const sameWay = parts.list.map((p) => p.value - p.prior).filter((by) => by * change > 0).reduce((a, b) => a + b, 0);
  const overshoots = Math.abs(sameWay) > 1.1 * Math.abs(change);
  if (!overshoots && Math.abs(lead.by) >= 0.4 * Math.abs(change) && Math.abs(lead.by) <= 1.05 * Math.abs(change)) return start(change > 0 ? `${lead.name} brought in ${cash(lead.by)} of the ${cash(change)} growth` : `${lead.name} lost ${cash(lead.by)} of the ${cash(change)} that went missing`);
  if (!overshoots && list.every((p) => p.by * change > 0)) return `${NUMBER[list.length]} parts ${change > 0 ? 'grew' : 'fell'}, ${lead.name} by the most: ${cash(lead.by)}`;
  return start(`${lead.name} ${change > 0 ? 'grew' : 'fell'} the most, by ${cash(lead.by)}`);
}
/** The part that fell most, when the total fell. */
export function weakestPart(parts: Parts | null): string | null {
  if (!parts || parts.own || parts.total >= parts.before) return null;
  const low = parts.list.filter((p) => p.name !== REST).reduce((a, b) => (b.value - b.prior < a.value - a.prior ? b : a));
  return low.value < low.prior && !(parts.by === 'region' && ELSEWHERE.test(low.name)) ? low.name : null;
}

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

export interface Deal { what: 'bought' | 'left'; name: string | null; /** The day it closed, as the filing gives it. */ date: string | null; url: string }
const PROPER = String.raw`[A-Z][\w&’'-]*(?:\.(?=[A-Z]))?(?:,? (?:(?:and|&|of) )?[A-Z][\w&’'-]*){0,4}`;
const NO_NAME = /^(?:The |Company|Merger|Separation|Spin-?Off|Distribution|Transaction|Agreement|Registrant|Closing|Parent|Business|Purchase|Securities|Common|Shares?)\b/i;
/** Which business came or went, from the sentence that says the deal closed. */
export function dealOf(quote: string, published: string, url: string): Deal | null {
  // '(the “Spin-Off”)' stands between a word and what it belongs to.
  const text = quote.replace(/\s*\([^()]*\)/g, '');
  if (/\bmerger sub\b|surviving corporation|(?:acquisition|purchase) of (?:the Company|the Registrant)/i.test(text)) return null;
  const of = (nouns: string) => new RegExp(`\\b(?:${nouns}) (?:of|from the Company of) (?:(?:all|100%|substantially all) of )?(?:the (?:outstanding|issued)[^.;]{0,60}? of )?(?:(?:its|the|our|the Company[’']s)(?: \\w+ing)? )?(${PROPER}| ?[a-z]+ (?=business))?`).exec(text);
  const left = of('[Ss]pin-?[Oo]ff|[Ss]eparation|[Dd]ivestiture|[Dd]isposition|[Ss]ale');
  const bought = of('[Aa]cquisition|[Pp]urchase') ?? new RegExp(`\\bacquired (?:all of )?(?:the (?:outstanding|issued)[^.;]{0,60}? of )?(${PROPER})`).exec(text);
  if (!/complet|closed|consummat|effective|acquired/i.test(text) || !!left === !!bought) return null;
  const name = (left ?? bought)![1]?.trim().replace(/,? (?:Inc|LLC|Ltd|Corp|Corporation|L\.P|plc|Co)\.?$/i, '').replace(/[’']s$/, '') ?? null;
  const day = [...quote.matchAll(new RegExp(`(?:${MONTH}) \\d{1,2}, 20\\d\\d`, 'g'))].map((m) => Date.parse(`${m[0]} UTC`)).filter((d) => d <= Date.parse(published)).at(0);
  return { what: left ? 'left' : 'bought', name: name && !NO_NAME.test(name) && /[A-Z]/.test(name) ? name : null, date: day ? new Date(day).toISOString().slice(0, 10) : published, url };
}

/** The costs we have over time, as shares of a year's sales. The one that rose most in a year, when it rose at all. */
export function risingCost(r: RunRecord): { name: string; now: number; before: number } | null {
  const rows = ([['rd_intensity', 'Research'], ['overhead_ratio', 'Overhead']] as const).flatMap(([type, name]) => {
    const s = r.raw_signals.find((x) => x.signal_type === type);
    const points = r.series.find((x) => x.signal_type === type)?.points ?? [];
    const before = s && points.find((p) => Math.abs((Date.parse(s.timestamp) - Date.parse(p.ts)) / 86_400_000 - 365) <= 25);
    return s && before ? [{ name, now: s.raw_value, before: before.value }] : [];
  });
  const top = rows.sort((a, b) => b.now - b.before - (a.now - a.before))[0];
  return top && top.now - top.before >= 0.5 ? top : null;
}

/** As many sentences as fit in a line or two, best first. */
export const brief = (sentences: Array<string | null | false | undefined>, most = 38): string => {
  const kept: string[] = [];
  for (const s of sentences) if (s && kept.length < 2 && wordCount([...kept, s].join(' ')) <= most) kept.push(s);
  return kept.join(' ');
};
export const plus = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%`;
export const inside = midSentence;
