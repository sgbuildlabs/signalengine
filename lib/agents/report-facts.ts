import type { OneOff, Part, Parts } from '@/lib/types/contracts';
import { decode, sentences } from './filing-text';

/**
 * What a quarterly report says beyond its totals: how sales split into parts, and amounts that came only once.
 * The report is a web page with tags in it, so one request gives the figures and the names the company uses for them.
 * A set of parts is only used when it adds up to the total in both years. Anything less certain is left out.
 */
const DAY = 86_400_000;
const REVENUE = new Set(['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'RevenuesNetOfInterestExpense', 'SalesRevenueNet', 'Revenue', 'RevenueFromContractsWithCustomers']);
const PROFIT = new Set(['OperatingIncomeLoss', 'ProfitLossFromOperatingActivities']);
const AXES: Record<string, Parts['by']> = {
  StatementBusinessSegmentsAxis: 'segment', SegmentsAxis: 'segment', StatementGeographicalAxis: 'region', GeographicalAreasAxis: 'region', ProductOrServiceAxis: 'product', ProductsAndServicesAxis: 'product',
};
/** Says how a figure relates to the consolidated total, and is no part by itself. */
const CONSOLIDATION = 'ConsolidationItemsAxis';
const MOST_PARTS = 8;
/** Trying every combination of more than this takes too long. */
const MOST_MEMBERS = 12;
const TOLERANCE = 0.02;
/** "Products" and "Services" are kinds of accounting, not businesses. */
const GENERIC = /^(?:products?|services?|products? and services?(?: other)?|service and other|equipment|services and other|other|goods|sales and services)$/i;

interface Tagged { tag: string; dims: Array<[axis: string, member: string]>; start: number; end: number; value: number; scale: number; label: string | null; currency: string }
const local = (name: string) => name.slice(name.indexOf(':') + 1);
const attribute = (attributes: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
const plain = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/[\s\u00a0\u200b]+/g, ' ').trim();

/** The first words of the table row a figure stands in. */
function rowLabel(html: string, at: number): string | null {
  const from = html.lastIndexOf('<tr', at);
  if (from < 0 || at - from > 60_000 || html.slice(from, at).includes('</tr>')) return null;
  for (const [, cell] of html.slice(from, at).matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)) {
    const text = plain(cell).replace(/\s*\((?:\d{1,2}|[a-z])\)/g, '').replace(/[:*†]+$/, '').trim();
    if (text) return /\p{L}{2}/u.test(text) && text.length <= 60 ? text : null;
  }
  return null;
}

function tagged(html: string, wanted: Set<string>): Tagged[] {
  const periods = new Map<string, { start: number; end: number; dims: Tagged['dims'] }>();
  for (const [, id, body] of html.matchAll(/<(?:xbrli:)?context\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/(?:xbrli:)?context>/g)) {
    const [start, end] = ['startDate', 'endDate'].map((t) => Date.parse(new RegExp(`${t}>\\s*(\\d{4}-\\d\\d-\\d\\d)`).exec(body)?.[1] ?? ''));
    // A typed member is a free text, such as the name of a customer.
    if (!Number.isFinite(start) || !Number.isFinite(end) || /typedMember/.test(body)) continue;
    periods.set(id, { start, end, dims: [...body.matchAll(/explicitMember\s+dimension="([^"]+)"[^>]*>\s*([^<\s]+)/g)].map((m) => [local(m[1]), m[2]]) });
  }
  const units = new Map([...html.matchAll(/<(?:xbrli:)?unit\s+id="([^"]+)"[^>]*>\s*<(?:xbrli:)?measure>\s*iso4217:([A-Z]{3})\s*</g)].map((m) => [m[1], m[2]]));
  const out: Tagged[] = [];
  for (const m of html.matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]{0,400}?)<\/ix:nonFraction>/g)) {
    const tag = local(attribute(m[1], 'name'));
    const period = wanted.has(tag) ? periods.get(attribute(m[1], 'contextRef')) : undefined;
    const currency = units.get(attribute(m[1], 'unitRef'));
    if (!period || !currency) continue;
    const text = plain(m[2]);
    const digits = /comma-decimal/.test(m[1]) ? text.replace(/[.\s]/g, '').replace(',', '.') : text.replace(/[,\s]/g, '');
    const amount = /zero|dash/i.test(attribute(m[1], 'format')) || /^[–—-]$/.test(digits) ? 0 : Number(digits);
    if (!Number.isFinite(amount) || (digits === '' && amount !== 0)) continue;
    const scale = Number(attribute(m[1], 'scale')) || 0;
    out.push({ tag, ...period, value: Number((amount * 10 ** scale * (attribute(m[1], 'sign') === '-' ? -1 : 1)).toPrecision(12)), scale, label: rowLabel(html, m.index), currency });
  }
  return out;
}

const COUNTRY = /^country:([A-Z]{2})$/;
/** "vz:VerizonBusinessGroupSegmentMember" is "Verizon Business Group". */
export function memberName(member: string): string {
  const code = COUNTRY.exec(member)?.[1];
  if (code) return code === 'US' ? 'US' : new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;
  return local(member).replace(/Member$/, '').replace(/(?:Reportable)?Segments?$/, '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/ And /g, ' and ').replace(/ Of /g, ' of ').replace(/\b(\w+) \1\b/g, '$1').trim();
}
/** Words that name the figure and not the part. */
const NO_NAME = /^(?:(?:total|net|operating|consolidated|segment|external|third[- ]party|customers?|from|company|our|other|and) ?)*(?:revenues?|sales)?(?: from (?:external )?customers)?,?(?: net)?$/i;
const tidyName = (s: string) => s.replace(/^Total /, '').replace(/^United States(?: of America)?$/i, 'US').replace(/ (?:segment )?(?:revenues?|net sales|sales)$/i, '').replace(/ segment$/i, '').replace(/^(?:Total|Net) /i, '').trim();
/** "SI" is short for something, and the report says what: 'the Super Intelligence (“SI”) segment'. */
function spelledOut(name: string, text: () => string): string {
  if (!/^[A-Z]{2,5}$/.test(name) || name === 'US') return name;
  const words = [...name].map((c) => `${c}[a-z]+`).join('[ -]');
  return new RegExp(`\\b(${words}) \\([“"]${name}[”"]`).exec(text())?.[1] ?? name;
}

/** A tag drops spaces and signs: "ConsumerCommunityBanking", "AssetandWealthManagement". The report has the name as people write it. */
function asWritten(name: string, text: () => string): string {
  const words = name.split(' ').filter((w) => !/^(?:and|of)$/.test(w));
  if (words.length < 2 || !words.every((w) => /^[\p{L}\d]+$/u.test(w))) return name;
  const loose = words.map((w) => (/.and$/.test(w) ? `${w.slice(0, -3)}(?:and| and| &)` : w)).join('(?:, | and | & |, and | of | )');
  return new RegExp(`\\b${loose}\\b`).exec(text())?.[0] ?? name;
}

const near = (a: number, b: number, share: number) => Math.abs(a - b) <= share * Math.abs(b);
const sum = (list: Part[], key: 'value' | 'prior') => list.reduce((n, p) => n + p[key], 0);
/** Tables repeat subtotals next to what they add up. Picks the fewest parts that give exactly the total in both years. */
function exactSubset(all: Part[], total: number, before: number): Part[] | null {
  if (all.length > MOST_MEMBERS) return null;
  let best: Part[] | null = null;
  for (let mask = 1; mask < 1 << all.length; mask++) {
    const some = all.filter((_, i) => mask & (1 << i));
    if (some.length < 2 || (best && some.length >= best.length)) continue;
    if (near(sum(some, 'value'), total, 0.0005) && near(sum(some, 'prior'), before, 0.0005)) best = some;
  }
  return best;
}

export interface ReportParts { sets: Parts[]; /** Operating profit by the name of the part. */ profits: Record<string, { value: number; prior: number }> }
/** Every way the report splits its sales that adds up. */
export function partsInReport(html: string): ReportParts {
  const facts = tagged(html, new Set([...REVENUE, ...PROFIT]));
  const length = (f: { start: number; end: number }) => Math.round((f.end - f.start) / DAY);
  const isQuarter = (f: Tagged) => length(f) >= 80 && length(f) <= 100;
  const isYear = (f: Tagged) => length(f) >= 350 && length(f) <= 380;
  const totals = facts.filter((f) => f.dims.length === 0 && REVENUE.has(f.tag));
  // A yearly report has no quarters of its own.
  const span = totals.some(isQuarter) ? isQuarter : isYear;
  const spans = totals.filter(span);
  if (spans.length === 0) return { sets: [], profits: {} };
  const end = Math.max(...spans.map((f) => f.end));
  const isNow = (f: Tagged) => span(f) && f.end === end;
  const isBefore = (f: Tagged) => { const gap = Math.round((end - f.end) / DAY); return span(f) && gap >= 350 && gap <= 380; };
  // Sales to customers alone can be less than the total, which also has rent or interest.
  const main = spans.filter(isNow).reduce((a, b) => (b.value > a.value ? b : a));
  const total = main.value;
  const before = spans.filter((f) => isBefore(f) && f.tag === main.tag)[0]?.value;
  if (!(total > 0) || !(before > 0)) return { sets: [], profits: {} };
  const currency = main.currency;

  let words: string | null = null;
  // The hidden list of tags at the top can be longer than the report's first chapters.
  const body = Math.max(0, html.indexOf('</ix:header>'));
  const text = () => (words ??= plain(html.slice(body, body + 1_500_000)));
  /** Now and a year earlier for every member of an axis, by what is tagged alone or as an operating segment. */
  const members = (tags: Set<string>, axis: string) => {
    const by = new Map<string, { now?: Tagged; before?: Tagged; labels: string[] }>();
    for (const f of facts) {
      if (!tags.has(f.tag) || f.currency !== currency || (!isNow(f) && !isBefore(f))) continue;
      const own = f.dims.filter(([a]) => a === axis);
      const others = f.dims.filter(([a]) => a !== axis);
      if (own.length !== 1 || !others.every(([a, m]) => a === CONSOLIDATION && /OperatingSegments/.test(m))) continue;
      const row = by.get(own[0][1]) ?? { labels: [] };
      const key = isNow(f) ? 'now' : 'before';
      // The same figure in a sentence is rounded: "$20.9 billion".
      if (!row[key] || f.scale < row[key]!.scale) row[key] = f;
      if (f.label) row.labels.push(f.label);
      by.set(own[0][1], row);
    }
    return by;
  };
  const named = (rows: Map<string, { labels: string[] }>) => {
    const shared = (label: string) => [...rows.values()].filter((r) => r.labels.includes(label)).length > 1;
    const names = new Map<string, string>();
    for (const [member, { labels }] of rows) {
      const label = COUNTRY.test(member) ? undefined : labels.find((l) => !NO_NAME.test(l) && !shared(l) && tidyName(l).length > 1);
      names.set(member, spelledOut(tidyName(label ?? asWritten(memberName(member), text)).replace(/^\p{Ll}/u, (c) => c.toUpperCase()), text));
    }
    return names;
  };

  const sets: Parts[] = [];
  const profits: ReportParts['profits'] = {};
  for (const axis of new Set(facts.flatMap((f) => f.dims.map(([a]) => a)).filter((a) => AXES[a]))) {
    const rows = members(REVENUE, axis);
    const names = named(rows);
    const all = [...rows].flatMap(([member, r]): Part[] => (r.now && r.before && r.now.value >= 0 ? [{ name: names.get(member)!, value: r.now.value, prior: r.before.value }] : []));
    let list: Part[] | null = null;
    if (all.length >= 2 && near(sum(all, 'value'), total, TOLERANCE) && near(sum(all, 'prior'), before, TOLERANCE)) list = all;
    else {
      // Head office and sales between parts, when they are tagged and close the gap.
      const rest = (when: (f: Tagged) => boolean) => {
        const seen = new Map(facts.filter((f) => REVENUE.has(f.tag) && when(f) && f.dims.length === 1 && f.dims[0][0] === CONSOLIDATION && !/OperatingSegments/.test(f.dims[0][1])).map((f) => [f.dims[0][1], f.value]));
        // Sales between parts are tagged as an amount, as a deduction, or as both.
        const between = [...seen].filter(([m]) => /Elimination/.test(m) && !/Reconciling|Corporate/.test(m)).map(([, v]) => v);
        const others = [...seen].filter(([m]) => !/Elimination/.test(m) || /Reconciling|Corporate/.test(m)).reduce((n, [, v]) => n + v, 0);
        return others + (between.length ? between.find((v) => v < 0) ?? -between[0] : 0);
      };
      const [now, then] = [total - sum(all, 'value'), before - sum(all, 'prior')];
      if (AXES[axis] === 'segment' && all.length >= 2 && Math.abs(now) <= 0.15 * total && near(rest(isNow), now, 0.02) && near(rest(isBefore), then, 0.02)) list = (now >= 0 && then >= 0) || Math.abs(now - then) >= 0.1 * Math.abs(total - before) ? [...all, { name: 'Head office and other', value: now, prior: then }] : all;
      else list = exactSubset(all, total, before);
    }
    if (!list || list.length < 2 || list.length > MOST_PARTS || new Set(list.map((p) => p.name)).size !== list.length) continue;
    const plainKind = new Set([...rows.keys()].filter((m) => GENERIC.test(memberName(m))).map((m) => names.get(m)));
    if (AXES[axis] === 'product' && list.every((p) => plainKind.has(p.name))) continue;
    if (AXES[axis] === 'segment') {
      for (const [member, r] of members(PROFIT, axis)) if (r.now && r.before && names.has(member)) profits[names.get(member)!] = { value: r.now.value, prior: r.before.value };
    }
    sets.push({ by: AXES[axis], period: span === isQuarter ? 'quarter' : 'year', end: new Date(end).toISOString().slice(0, 10), currency, total, before, list: [...list].sort((a, b) => b.value - a.value) });
  }
  return { sets, profits };
}

const moved = (p: Parts) => p.list.reduce((n, x) => n + Math.abs(x.value - x.prior), 0);
/** Segments, unless another split shows at least twice as much movement. */
export function chooseParts(sets: Parts[]): Parts | null {
  const segments = sets.find((p) => p.by === 'segment');
  const other = sets.filter((p) => p.by !== 'segment').sort((a, b) => moved(b) - moved(a))[0];
  return segments && !(other && moved(other) >= 2 * moved(segments)) ? segments : other ?? null;
}
const tokens = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w && !/^(?:the|group|segment|division|inc|corp|company|and)$/.test(w)));
/** The split that has this division in it. Its name has to say the same thing, with or without the parent's name in front. */
export function partNamed(sets: Parts[], name: string, parent: string): Parts | null {
  const own = (s: string) => { const t = tokens(s); const rest = [...t].filter((w) => !tokens(parent).has(w)); return (rest.length ? rest : [...t]).sort().join(' '); };
  // A product line can carry the name of a division and have other sales.
  for (const set of [...sets].sort((a, b) => Number(b.by === 'segment') - Number(a.by === 'segment'))) {
    const part = set.list.find((p) => own(p.name) === own(name));
    if (part) return { ...set, own: part.name };
  }
  return null;
}

// ---------- Amounts that came once ----------
const amountOf = (n: string, unit: string) => Number(n.replace(/,/g, '')) * (/b/i.test(unit) ? 1e9 : 1e6);
const MONEY = String.raw`\$\s?([\d,.]*\d) (million|billion)`;
const NAMED_QUARTER = /\b(?:first|second|third|fourth)[- ]quarter\b/i;
const LONGER = /\b(?:six|nine|twelve) months ended|three and (?:six|nine|twelve) months/i;
const written = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
/** "three months ended September 30, 2026", also as part of "the three and nine months ended". */
const ofQuarter = (end: string) => new RegExp(`three (?:and (?:six|nine|twelve) )?months ended ${written(end)}`, 'i');
/** The amount that belongs to the quarter: the only one, or the first of "$272 million and $766 million, respectively". */
function quarterAmount(sentence: string, money: RegExp): number | null {
  const m = money.exec(sentence);
  if (!m) return null;
  // One amount for two periods means it all fell in the last of them.
  if (LONGER.test(sentence) && /respectively/.test(sentence) && !new RegExp(String.raw`^${MONEY} and \$`).test(sentence.slice(m.index + m[0].indexOf('$')))) return null;
  if (LONGER.test(sentence) && !/respectively/.test(sentence) && !/three and (?:six|nine|twelve) months/i.test(sentence)) return null;
  return amountOf(m[1], m[2]);
}

/** The amount has to belong to the refund: not to costs, not to the total next to it, and not to a fall with several causes. */
const REVENUE_LINE = String.raw`(?:(?!\bcosts?\b)[^.;$]){0,60}\brevenues? for (?:the |these |those )?(?:\w+ ){0,3}refunds?\b`;
const REDUCTION = [
  String.raw`${MONEY}(?: (?:for|in|during) the three (?:and \w+ )?months ended \w+ \d+, \d{4})?,? as a reduction (?:to|of|in) ${REVENUE_LINE}`,
  String.raw`${MONEY} reduction (?:to|of|in) ${REVENUE_LINE}`,
];
const DUTIES = /tariff|IEEPA|customs dut|import dut/i;
/**
 * Refunds of import duties, credits taken back and bought businesses, only where a sentence gives the dollars for the quarter.
 * `end` is the last day of the quarter a report is about. A results release has none, and `published` tells which year it can be about.
 */
export function oneOffsIn(text: string, end: string | null, published: number | null = null): OneOff[] {
  const out: OneOff[] = [];
  const add = (o: OneOff | null) => { if (o && o.amount !== 0 && !out.some((x) => x.what === o.what && x.on === o.on && x.name === o.name && Math.abs(x.amount) === Math.abs(o.amount))) out.push(o); };
  const lines = text.split('\n');
  /** The day each bought business came in. Read once: a report runs to megabytes. */
  let closings: Array<{ line: string; day: string }> | null = null;
  /** A quarter with a year next to it can be last year's. The fourth is reported in the year after. */
  const otherYear = (s: string) => published !== null && [...s.matchAll(/\b(first|second|third|fourth)[- ]quarter (?:of )?(?:fiscal (?:year )?)?(20\d\d)\b/gi)].some((m) => Number(m[2]) < new Date(published).getUTCFullYear() - (/fourth/i.test(m[1]) ? 1 : 0));
  for (const line of lines) {
    if (!/refund|\breversed\b|attributable to/i.test(line)) continue;
    const duties = /refund/i.test(line) && DUTIES.test(line);
    for (const s of sentences(line)) {
      if (s.length > 700) continue;
      const bought = end && /revenues? attributable to ([A-Z][\w&.-]*(?: [A-Z][\w&.-]*)?) from the (?:Closing|Acquisition) Date through/.exec(s);
      if (bought) {
        const m = new RegExp(MONEY).exec(s);
        // The amount runs from the day it closed. Only when that day is in the quarter is it the quarter's.
        closings ??= lines.flatMap((l) => { const day = /\b(?:On|on|of) ([A-Z][a-z]+ \d{1,2}, 20\d\d),? \((?:the )?["“](?:Closing|Acquisition) Date["”]\)/.exec(l)?.[1]; return day ? [{ line: l, day }] : []; }).slice(0, 20);
        const closed = closings.find((c) => c.line.includes(bought[1]))?.day;
        const late = closed ? (Date.parse(end) - Date.parse(`${closed} UTC`)) / 86_400_000 : -1;
        if (m && late >= 0 && late <= 95 && s.includes(`through ${written(end)}`)) add({ what: 'bought', on: 'sales', amount: amountOf(m[1], m[2]), name: bought[1], text: s });
        continue;
      }
      // A report tells what came once a year ago too, so the sentence has to name this quarter.
      if (end ? !ofQuarter(end).test(s) : !NAMED_QUARTER.test(s) && !/three months ended/i.test(s) || otherYear(s)) continue;
      const of = (what: OneOff['what'], on: OneOff['on'], money: string, sign: 1 | -1) => {
        const amount = quarterAmount(s, new RegExp(money, 'i'));
        if (amount !== null) add({ what, on, amount: sign * amount, text: s });
        return amount !== null;
      };
      const profit = /\boperating (?:income|profit)\b[^.]{0,20}\bincluded\b/i.exec(s);
      // What follows "compared with" is about the year before.
      if (profit && !/\b(?:compared|versus|against|prior|previous|last|year[- ]ago)\b/i.test(s.slice(0, profit.index + profit[0].length))) of('refund', 'profit', String.raw`included an? ${MONEY} (?:benefit|gain) (?:from|related to) (?:the )?(?:IEEPA )?(?:tariff|dut(?:y|ies)|customs) refunds?`, 1);
      if (/\brefunds?\b/i.test(s) && duties) REDUCTION.some((money) => of('refund', 'sales', money, -1));
      of('credits', 'sales', String.raw`\breversed ${MONEY} of [^.;]{0,50}credits? revenue`, -1);
    }
  }
  return out;
}

/**
 * Sales a division got from a business its parent bought: "an increase of $272 million and $766 million, respectively, ...
 * related to the inclusion of Frontier results". All of them, or none: a part would turn the answer the wrong way.
 */
export function boughtInDivision(text: string, division: string, end: string): OneOff | null {
  const lines = text.split('\n');
  const heading = lines.findIndex((l, i) => l === division && lines.slice(i, i + 12).includes('Operating Revenues'));
  if (heading < 0) return null;
  const until = lines.findIndex((l, i) => i > heading && /^Operating Expenses$/i.test(l));
  const found: Array<{ amount: number; name: string; mainly: boolean; text: string }> = [];
  /** A list belongs to the period in the sentence above it. */
  let period: 'quarter' | 'longer' | null = null;
  for (const line of lines.slice(heading, until > 0 ? until : heading + 80)) {
    const bullet = /^[•◦▪–-]/.test(line);
    if (!bullet) period = ofQuarter(end).test(line) ? 'quarter' : LONGER.test(line) ? 'longer' : /[:.]$/.test(line) ? null : period;
    for (const s of sentences(line)) {
      const name = /\binclusion of ([A-Z]\w+) results/.exec(s)?.[1];
      if (!name) continue;
      if (bullet && period === 'longer') continue;
      const m = new RegExp(String.raw`\bincrease of ${MONEY}`).exec(s);
      const amount = period === 'quarter' && m ? quarterAmount(s, new RegExp(String.raw`\bincrease of ${MONEY}`)) : null;
      if (amount === null || /decrease|offset/i.test(s)) return null;
      found.push({ amount, name, mainly: !/\brelated to the inclusion/.test(s), text: s });
    }
  }
  if (found.length === 0 || new Set(found.map((f) => f.name)).size > 1) return null;
  return { what: 'bought', on: 'sales', amount: found.reduce((n, f) => n + f.amount, 0), name: found[0].name, ...(found.some((f) => f.mainly) && { mainly: true }), text: found.map((f) => f.text).join(' ') };
}

/** "Adjusted operating income 1,672 6.2 1,109 4.4", only when nothing was adjusted this quarter: then the year before is on the same footing. */
export function adjustedProfit(text: string, reported: number, before: number): { value: number; prior: number } | null {
  for (const m of text.matchAll(/\nAdjusted operating income(?: \([a-z]\))*\s*\$?\s*([\d,]+)\s+[\d.]+\s*%?\s+\$?\s*([\d,]+)/g)) {
    const [value, prior] = [m[1], m[2]].map((n) => Number(n.replace(/,/g, '')));
    const unit = [1e6, 1e3].find((u) => near(value * u, reported, 0.001));
    if (unit && prior * unit >= before && prior * unit < 2 * before) return { value: value * unit, prior: prior * unit };
  }
  return null;
}
/** "Number of transactions (traffic) 5.0 (2.2)" and "Average transaction amount 0.6 (0.5)", quarter first. */
export function trafficIn(text: string): { visits: number; spend: number } | null {
  const row = (label: RegExp) => { const m = new RegExp(`\\n${label.source}\\s+(\\(?)([\\d.]+)\\s*%?\\)?`, 'i').exec(text); return m ? Number(m[2]) * (m[1] ? -1 : 1) : null; };
  const visits = row(/(?:Number of transactions(?: \(traffic\))?|Comparable (?:traffic|transactions)|Traffic)/);
  const spend = row(/(?:Average transaction amount|Average ticket|Average transaction)/);
  return visits !== null && spend !== null && Math.abs(visits) < 40 && Math.abs(spend) < 40 ? { visits, spend } : null;
}
