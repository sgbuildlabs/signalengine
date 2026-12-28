import type { OneOff, Part, Parts } from '@/lib/types/contracts';
import { DANGLING, decode, htmlToText, sentences } from './filing-text';

/**
 * What a quarterly report says beyond its totals: how sales split into parts, and amounts that came only once.
 * The report is a web page with tags in it, so one request gives the figures and the names the company uses for them.
 * A split is a true partition or it is not used: its parts and what they leave over give the total, in both years.
 */
const DAY = 86_400_000;
const REVENUE = new Set(['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'RevenuesNetOfInterestExpense', 'SalesRevenueNet', 'Revenue', 'RegulatedAndUnregulatedOperatingRevenue', 'RegulatedOperatingRevenue', 'RegulatedOperatingRevenueWater', 'RevenueFromContractsWithCustomers',
  'RegulatedAndUnregulatedOperatingRevenue', 'RegulatedOperatingRevenue', 'RegulatedOperatingRevenueWater']);
const PROFIT = new Set(['OperatingIncomeLoss', 'ProfitLossFromOperatingActivities']);
const AXES: Record<string, Parts['by']> = {
  StatementBusinessSegmentsAxis: 'segment', SegmentsAxis: 'segment', StatementGeographicalAxis: 'region', GeographicalAreasAxis: 'region', ProductOrServiceAxis: 'product', ProductsAndServicesAxis: 'product',
};
/** Says how a figure relates to the consolidated total, and is no part by itself. */
const CONSOLIDATION = 'ConsolidationItemsAxis';
const MOST_PARTS = 8;
/** Trying every combination of more than this takes too long, and finds sums that are chance. */
const MOST_MEMBERS = 12;
/** What may be missing when nothing in the report says why. */
const TOLERANCE = 0.02;
/** One part with more than this is the company over again. */
const NEARLY_ALL = 0.95;
/** Of two parts, one with more than this hides where sales moved. */
const MOSTLY = 0.7;
const HEAD_OFFICE = 'Head office and other';
const ELSE = 'Everything else';
/** Kinds of accounting and words for "most of it". They name no business. */
const GENERIC = /^(?:(?:net )?(?:sales|revenues?) (?:of|from) )?(?:products?|services?|products? and services?(?: other)?|(?:products?|services?|sales)(?: revenues?)? and other(?: operating)?(?: revenues?)?|equipment|goods|sales|sales and services|operating|primary|core|(?:all )?other(?: income)?|(?:equity |net )?(?:income|earnings) (?:from|of|in) (?:equity )?affiliates|(?:net )?interest(?: income)?|(?:grants?|collaborations?|contracts?)(?: revenue)?|contracts? with customers|.* by .*(?:type|category|class|source))$/i;
/** What a company itself calls the remainder. */
const CORPORATE = /^(?:unallocated |general )?corporate(?:[ ,&]+(?:and|all|others?|unallocated|items?|eliminations?|reconciling))*$/i;
const LEFTOVER = /^(?:all )?others?(?: (?:operating|segments?|businesses|activities|products?|services?|and eliminations))*$/i;

interface Tagged { tag: string; dims: Array<[axis: string, member: string]>; start: number; end: number; value: number; /** What it is rounded to: a million. */ unit: number; label: string | null; currency: string }
const local = (name: string) => name.slice(name.indexOf(':') + 1);
const attribute = (attributes: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
const plain = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/[\s\u00a0\u200b]+/g, ' ').trim();

/** The first words of the table row a figure stands in. */
function rowLabel(html: string, at: number): string | null {
  const from = html.lastIndexOf('<tr', at);
  if (from < 0 || at - from > 60_000 || html.slice(from, at).includes('</tr>')) return null;
  for (const [, cell] of html.slice(from, at).matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)) {
    const text = htmlToText(cell).replace(/\s+/g, ' ').replace(/\s*\((?:\d{1,2}|[a-z])\)/g, '').replace(/[:*†]+$/, '').replace(/ [a-z]$/, '').trim();
    if (text) return /\p{L}{2}|^U\.S\.$/u.test(text) && text.length <= 60 ? text : null;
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
    const decimals = Number(attribute(m[1], 'decimals') || NaN);
    out.push({ tag, ...period, value: Number((amount * 10 ** scale * (attribute(m[1], 'sign') === '-' ? -1 : 1)).toPrecision(12)), unit: 10 ** (Number.isFinite(decimals) ? Math.max(0, -decimals) : scale), label: rowLabel(html, m.index), currency });
  }
  return out;
}

const COUNTRY = /^country:([A-Z]{2})$/;
/** Tags every company shares. Their names are the tag maker's words, not the company's. */
const SHARED_TAG = /^us-gaap:/;
const PLAIN: Record<string, string> = { NonUsMember: 'Outside the US', ProductAndServiceOtherMember: 'Other', ServiceOtherMember: 'Other', AllOtherSegmentsMember: 'Other', EMEAMember: 'Europe, Middle East and Africa' };
/** "vz:VerizonBusinessGroupSegmentMember" is "Verizon Business Group". */
export function memberName(member: string): string {
  const code = COUNTRY.exec(member)?.[1];
  if (code) return code === 'US' ? 'US' : new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;
  return PLAIN[local(member)] ?? local(member).replace(/Member$/, '').replace(/(?:Reportable)?Segments?$/, '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/ And /g, ' and ').replace(/ Of /g, ' of ').replace(/\bUs\b/g, 'US').replace(/\b(\w+) \1\b/g, '$1').trim();
}
/** A subtotal, words run together, or the kind of table: "Revenue By Client Type". Printed as a part, it says nothing. */
export const NO_PART = /^total\b|^\p{L}{26,}$|^(?:(?:net )?(?:revenues?|sales)) by\b|\bby (?:\w+ ){0,2}(?:types?|categor(?:y|ies)|class(?:es)?|source|products?|regions?|geography|clients?|customers?|segments?|channels?)$/iu;
/** Words that name the figure and not the part. */
const NO_NAME = /^(?:(?:total|net|operating|consolidated|segment|external|third[- ]party|customers?|from|company|our|other|and) ?)*(?:revenues?|sales)?(?: from (?:external )?customers)?,?(?: net)?$/i;
/** A sum of parts under a tagging word. */
const SUBTOTAL_TAG = /^(?:Reportable|Consolidated|OperatingSegments?Member$|Total(?:Reportable|Operating|Segments?|Revenues?|Net))|SegmentAggregation|Subtotal/;
const SUBTOTAL_NAME = /^(?:total|consolidated|segments?|(?:total )?(?:reportable|operating)(?: and (?:reportable|operating))?(?: segments?)?)$/i;
const FIGURE_WORDS = /(?:[ ,]+(?:total|net|segments?|(?:revenues?|sales)(?: and (?:revenues?|sales))?))+$/i;
function tidyName(label: string, full = false): string {
  // 'Supply Chain Solutions ("SCS")': the short form is for the lawyers.
  const s = label.replace(/ ?\([^()]*["“”][^()]*\)/g, '').replace(/ \([A-Z]{2,6}\)$/, '').replace(/\bU\.S\.(?=\p{L})/gu, 'U.S. ').replace(/^(?:(?:Total|Net) )+/i, '').replace(/^(?:United States(?: of America)?|U\.S\.)$/i, 'US').trim();
  // "Recycling and Sales" is a name. Without its last word it is half of one.
  const bare = s.replace(FIGURE_WORDS, '');
  return (full || DANGLING.test(bare) || /[&,]$/.test(bare) ? s : bare).replace(/^(?:All )?Other operating$/i, 'Other').replace(/(ceutical|chemical)$/, '$1s').replace(/^\p{Ll}/u, (c) => c.toUpperCase());
}
const KNOWN_SHORT: Record<string, string> = { EMEA: 'Europe, Middle East and Africa', APAC: 'Asia Pacific', LATAM: 'Latin America' };
/** "SI" is short for something, and the report says what: 'the Super Intelligence (“SI”) segment'. Some of the words may have no letter in it. */
function spelledOut(name: string, text: () => string): string {
  if (!/^[A-Z]{2,5}$/.test(name) || name === 'US') return name;
  for (const m of text().matchAll(new RegExp(`\\((?:the )?[“"]?${name}[,.]?[”"]?[),]`, 'g'))) {
    const before = text().slice(Math.max(0, m.index - 100), m.index).trim().split(' ');
    const phrase: string[] = [];
    while (before.length > 0) {
      const word = before.pop()!;
      if (!/^(?:\p{Lu}|(?:and|of|the|&)$)/u.test(word) || /[.;:)]$/.test(word)) break;
      phrase.unshift(word);
      const initials = phrase.flatMap((w) => w.split('-')).map((w) => (/^\p{Lu}{2,}$/u.test(w) ? w : w.slice(0, 1).toUpperCase())).join('');
      if (word !== name && word[0] === name[0] && new RegExp([...name].join('.*')).test(initials)) return phrase.join(' ');
    }
  }
  return KNOWN_SHORT[name] ?? name;
}

/** A tag drops spaces and signs: "ConsumerCommunityBanking", "SamsClub", "A.Pacific". The report has the name as people write it. */
function asWritten(name: string, text: () => string): string | null {
  const words = name.replace(/\bU\.S\.?(?=\P{L}|\p{Lu}|$)/gu, 'US ').replace(/\b(\p{Lu}\.)(?=\p{L})/gu, '$1 ').split(' ').filter((w) => w && !/^(?:and|of)$/.test(w));
  if (words.length === 0 || !words.every((w) => /^(?:[\p{L}\d]+|\p{Lu}\.)$/u.test(w))) return null;
  const loose = words.map((w) => (/\.$/.test(w) ? `${w[0]}[a-z]+` : /.and$/.test(w) ? `${w.slice(0, -3)}(?:and| and| &)` : w === 'US' ? 'U\\.?S\\.?' : /[a-z]s$/.test(w) ? `${w.slice(0, -1)}[’']?s` : w)).join('(?:,? (?:and |of |& )?|[-/])?');
  const found = (flags: string) => new RegExp(`(?<![\\p{L}\\d])${loose}(?![\\p{L}\\d])`, flags).exec(text())?.[0];
  return found('u') ?? (found('iu') ? name : null);
}

const near = (a: number, b: number, share: number) => Math.abs(a - b) <= share * Math.abs(b);
const sum = (list: Part[], key: 'value' | 'prior') => list.reduce((n, p) => n + p[key], 0);
/** A split says something when its largest part is a business, not nearly the whole company, and most of the sales have a name. */
function tells({ list, rest, total }: Pick<Parts, 'list' | 'rest' | 'total'>): boolean {
  const top = list.reduce((a, b) => (b.value > a.value ? b : a));
  return top.value <= NEARLY_ALL * total && !GENERIC.test(top.name) && (rest?.value ?? 0) <= 0.5 * total;
}
/** Tables repeat subtotals next to what they add up. These are all the sets of parts that give the total in both years, but for rounding. */
function partitions(all: Part[], total: number, before: number, unit: number): Part[][] {
  const slack = (n: number) => Math.max(1, n / 2) * unit;
  const fits = (some: Part[]) => some.length >= 2 && Math.abs(sum(some, 'value') - total) <= slack(some.length) && Math.abs(sum(some, 'prior') - before) <= slack(some.length);
  if (fits(all)) return [all];
  if (all.length > MOST_MEMBERS) return [];
  const found: Part[][] = [];
  const walk = (i: number, some: Part[], left: number, leftBefore: number) => {
    if (left < -slack(all.length) || leftBefore < -slack(all.length)) return;
    if (i === all.length) { if (fits(some)) found.push(some); return; }
    walk(i + 1, [...some, all[i]], left - all[i].value, leftBefore - all[i].prior);
    walk(i + 1, some, left, leftBefore);
  };
  walk(0, [], total, before);
  return found;
}
/** Below this many units a sum of others is as likely chance as a subtotal. */
const BY_CHANCE = 100;
const withoutSubtotals = (all: Part[], unit: number) => all.filter((p) => p.value < BY_CHANCE * unit || partitions(all.filter((o) => o !== p && o.value <= p.value), p.value, p.prior, unit).length === 0);

export interface ReportParts {
  sets: Parts[];
  /** Operating profit by the name of the part. */
  profits: Record<string, { value: number; prior: number }>;
  /** Total sales as the report has them, and how many days each period has. */
  sales?: { value: number; prior: number; period: Parts['period']; end: string; currency: string; days: [now: number, prior: number] };
}
/** Every way the report splits its sales that adds up. */
export function partsInReport(html: string): ReportParts {
  const facts = tagged(html, new Set([...REVENUE, ...PROFIT]));
  const length = (f: { start: number; end: number }) => Math.round((f.end - f.start) / DAY);
  const isQuarter = (f: Tagged) => length(f) >= 80 && length(f) <= 120;
  const isYear = (f: Tagged) => length(f) >= 350 && length(f) <= 380;
  const totals = facts.filter((f) => f.dims.length === 0 && REVENUE.has(f.tag));
  // A yearly report has no quarters of its own.
  const span = totals.some(isQuarter) ? isQuarter : isYear;
  const spans = totals.filter(span);
  if (spans.length === 0) return { sets: [], profits: {} };
  const end = Math.max(...spans.map((f) => f.end));
  const isNow = (f: Tagged) => span(f) && f.end === end;
  const isBefore = (f: Tagged) => { const gap = Math.round((end - f.end) / DAY); return span(f) && gap >= 350 && gap <= 380; };
  // The same total in a sentence is rounded. Sales to customers alone can be less than the total, which also has rent or interest.
  const exact = (list: Tagged[]) => list.reduce<Tagged | undefined>((a, b) => (a && a.unit <= b.unit ? a : b), undefined);
  const pairs = [...REVENUE].flatMap((tag) => { const [n, b] = [isNow, isBefore].map((when) => exact(spans.filter((f) => f.tag === tag && when(f)))); return n && b && n.value > 0 && b.value > 0 && n.currency === b.currency ? [{ now: n, before: b }] : []; });
  if (pairs.length === 0) return { sets: [], profits: {} };
  const main = pairs.reduce((a, b) => (b.now.value > a.now.value ? b : a));
  const [total, before, currency] = [main.now.value, main.before.value, main.now.currency];
  const unit = Math.max(main.now.unit, main.before.unit);
  const period = span === isQuarter ? 'quarter' : 'year';
  const lastDay = new Date(end).toISOString().slice(0, 10);

  let words: string | null = null;
  // The hidden list of tags at the top can be longer than the report's first chapters.
  const body = Math.max(0, html.indexOf('</ix:header>'));
  const text = () => (words ??= plain(html.slice(body, body + 1_500_000)));
  /** Now and a year earlier for every member of an axis, by what is tagged alone or as an operating segment. */
  const members = (tags: Set<string>, axis: string, only: (f: Tagged) => boolean = () => true, from = facts) => {
    const by = new Map<string, { now?: Tagged; before?: Tagged; labels: string[] }>();
    for (const f of from) {
      if (!tags.has(f.tag) || f.currency !== currency || (!isNow(f) && !isBefore(f)) || !only(f)) continue;
      const own = f.dims.filter(([a]) => a === axis);
      const others = f.dims.filter(([a]) => a !== axis);
      if (own.length !== 1 || !others.every(([a, m]) => a === CONSOLIDATION && /OperatingSegments/.test(m))) continue;
      const row = by.get(own[0][1]) ?? { labels: [] };
      const key = isNow(f) ? 'now' : 'before';
      // The same figure in a sentence is rounded: "$20.9 billion".
      if (!row[key] || f.unit < row[key]!.unit) row[key] = f;
      if (f.label) row.labels.push(f.label);
      by.set(own[0][1], row);
    }
    return by;
  };
  /** Only names that a person wrote: in the row, in the report's text, or in the company's own tag. */
  const named = (rows: Map<string, { labels: string[] }>, by: Parts['by']) => {
    const shared = (label: string) => [...rows.values()].filter((r) => r.labels.includes(label)).length > 1;
    const names = new Map<string, string>();
    const given = new Map<string, string>();
    for (const [member, { labels }] of rows) {
      if (SUBTOTAL_TAG.test(local(member))) continue;
      const label = COUNTRY.test(member) ? undefined : labels.find((l) => !NO_NAME.test(l) && !NO_PART.test(tidyName(l)) && !shared(l) && tidyName(l).length > 1 && !SUBTOTAL_NAME.test(tidyName(l)) && !DANGLING.test(tidyName(l)));
      const tag = memberName(member);
      const known = !SHARED_TAG.test(member) || local(member) in PLAIN || LEFTOVER.test(tag) || CORPORATE.test(tag);
      const name = label ? (label.includes('.') ? asWritten(tidyName(label), text) : null) ?? label : COUNTRY.test(member) ? tag : asWritten(tag, text) ?? (known ? tag : null);
      if (!name || SUBTOTAL_NAME.test(tidyName(name)) || NO_PART.test(label ? tidyName(name) : name)) continue;
      given.set(member, name);
      names.set(member, spelledOut(tidyName(name), text));
    }
    // Next to "Automotive leasing", what is left of "Automotive sales" would mean both.
    if (by === 'product') for (const [member, short] of [...names]) if ([...names.values()].some((n) => n.startsWith(`${short} `))) names.set(member, tidyName(given.get(member)!, true));
    return names;
  };
  /** Head office and sales between parts, when they are tagged. */
  const leftOver = (when: (f: Tagged) => boolean) => {
    const seen = new Map(facts.filter((f) => REVENUE.has(f.tag) && when(f) && f.dims.length === 1 && f.dims[0][0] === CONSOLIDATION && !/OperatingSegments/.test(f.dims[0][1])).map((f) => [f.dims[0][1], f.value]));
    // Sales between parts are tagged as an amount, as a deduction, or as both.
    const between = [...seen].filter(([m]) => /Elimination/.test(m) && !/Reconciling|Corporate/.test(m)).map(([, v]) => v);
    const office = [...seen].filter(([m]) => !/Elimination/.test(m) || /Reconciling|Corporate/.test(m)).reduce((n, [, v]) => n + v, 0);
    return { office, between: between.length ? between.find((v) => v < 0) ?? -between[0] : 0 };
  };

  /** One of two divisions is most of the company. When the report splits that one again and the pieces add up, they say where sales moved. */
  const opened = (p: Parts, axis: string, names: Map<string, string>): Parts => {
    const top = p.list[0];
    const member = [...names].find(([, name]) => name === top.name)?.[0];
    if (p.by !== 'segment' || p.list.length !== 2 || top.value <= MOSTLY * total) return p;
    for (const other of Object.keys(AXES).filter((a) => a !== axis)) {
      const inside = facts.filter((f) => f.dims.some(([a, m]) => a === axis && m === member)).map((f) => ({ ...f, dims: f.dims.filter(([a]) => a !== axis) }));
      const rows = members(REVENUE, other, () => true, inside);
      const called = named(rows, AXES[other]);
      const pieces = [...rows].flatMap(([m, r]) => (called.has(m) && r.now && r.before ? [{ name: called.get(m)!, value: r.now.value, prior: r.before.value }] : []));
      const list = partitions(pieces, top.value, top.prior, unit).sort((a, b) => b.length - a.length)[0];
      const all = list && [...list, ...p.list.slice(1)].sort((a, b) => b.value - a.value);
      if (all && all.length <= MOST_PARTS && new Set(all.map((x) => x.name)).size === all.length) return { ...p, list: all };
    }
    return p;
  };

  const sets: Parts[] = [];
  const profits: ReportParts['profits'] = {};
  for (const axis of new Set(facts.flatMap((f) => f.dims.map(([a]) => a)).filter((a) => AXES[a]))) {
    const by = AXES[axis];
    const every = members(REVENUE, axis);
    const names = named(every, by);
    const plainKind = new Set([...every.keys()].filter((m) => GENERIC.test(memberName(m))).map((m) => names.get(m)));
    const split = (list: Part[], name: string): Parts => {
      const over = { name, value: total - sum(list, 'value'), prior: before - sum(list, 'prior') };
      return { by, period, end: lastDay, currency, total, before, list: [...list].sort((a, b) => b.value - a.value), ...((over.value !== 0 || over.prior !== 0) && { rest: over }) };
    };
    const exactly: Parts[] = [];
    const nearly: Parts[] = [];
    // Sales with and without those to other divisions can both be tagged. Only figures of one kind add up.
    const kinds: Array<(f: Tagged) => boolean> = [() => true, (f) => f.dims.length === 1, (f) => f.dims.length === 2, ...[...new Set(facts.map((f) => f.tag))].filter((t) => REVENUE.has(t)).map((t) => (f: Tagged) => f.tag === t)];
    for (const kind of kinds) {
      const rows = [...members(REVENUE, axis, kind)].flatMap(([member, r]) => (names.has(member) ? [{ member, both: !!r.now && !!r.before, part: { name: names.get(member)!, value: r.now?.value ?? 0, prior: r.before?.value ?? 0 } }] : []));
      const plus = rows.filter(({ part: p }) => p.value >= 0 && p.prior >= 0 && p.value + p.prior > 0);
      const whole = plus.filter((r) => r.both).map((r) => r.part);
      // A part with no figure for one year was not there, when the others prove it.
      exactly.push(...[plus.map((r) => r.part), whole].flatMap((all) => partitions(all, total, before, unit)).map((list) => split(list, ELSE)));
      const list = withoutSubtotals(whole, unit);
      if (exactly.length > 0 || list.length < 2) continue;
      const { rest } = split(list, ELSE);
      if (!rest) continue;
      const minus = rows.filter((r) => r.both && !plus.includes(r));
      const [a, b] = [leftOver(isNow), leftOver(isBefore)];
      const [below, belowThen] = [sum(minus.map((r) => r.part), 'value'), sum(minus.map((r) => r.part), 'prior')];
      const close = (x: number, y: number) => Math.abs(x - y) <= Math.max(0.02 * Math.abs(y), list.length * unit);
      const explained = by === 'segment' && Math.abs(rest.value) <= 0.15 * total && ([[a.office + a.between, b.office + b.between], [below, belowThen], [a.office + a.between + below, b.office + b.between + belowThen]].some(([x, y]) => (x !== 0 || y !== 0) && close(x, rest.value) && close(y, rest.prior)));
      if (explained) {
        const office = Math.abs(a.office) + Math.abs(b.office) + minus.filter((r) => /Corporate|Reconciling|Unallocated/.test(r.member)).reduce((n, r) => n + Math.abs(r.part.value) + Math.abs(r.part.prior), 0);
        nearly.unshift(split(list, office > Math.abs(a.between) + Math.abs(b.between) ? HEAD_OFFICE : ELSE));
      // More than the total means that regions or products overlap. A gap that moves with the parts is part of the story, and nobody knows its name.
      } else if (near(total - rest.value, total, TOLERANCE) && near(before - rest.prior, before, TOLERANCE) && (by === 'segment' || (rest.value >= 0 && rest.prior >= 0)) && Math.abs(rest.value - rest.prior) <= 0.2 * moved(list)) nearly.push(split(list, ELSE));
    }
    const usable = (exactly.length > 0 ? exactly : nearly).filter((p) => new Set(p.list.map((x) => x.name)).size === p.list.length && !(by === 'product' && p.list.every((x) => plainKind.has(x.name))));
    const fine = exactly.length > 0 ? usable : usable.slice(0, 1);
    if (fine.length === 0) continue;
    // The most detail that fits. A division can be a sum of others, so its own page also needs the split with the least.
    const rank = (p: Parts) => (tells(p) ? 100 : 0) + (p.list.length <= MOST_PARTS ? 50 : 0) + p.list.length;
    const best = opened(fine.reduce((a, b) => (rank(b) > rank(a) ? b : a)), axis, names);
    const least = fine.reduce((a, b) => (b.list.length < a.list.length ? b : a));
    sets.push(best, ...(by === 'segment' && least.list.length < best.list.length ? [least] : []));
    if (by === 'segment') {
      for (const [member, r] of members(PROFIT, axis)) if (r.now && r.before && names.has(member)) profits[names.get(member)!] = { value: r.now.value, prior: r.before.value };
    }
  }
  return { sets, profits, sales: { value: total, prior: before, period, end: lastDay, currency, days: [main.now, main.before].map((f) => length(f) + 1) as [number, number] } };
}

/** Puts what names no business into the rest: "Corporate and other", "All other", and the smallest parts when there are too many. */
function folded(p: Parts, keep?: string): Parts {
  const size = (x: Part) => Math.max(Math.abs(x.value), Math.abs(x.prior));
  const out = p.list.filter((x) => x.name !== keep && (CORPORATE.test(x.name) || LEFTOVER.test(x.name)));
  if (p.list.length - out.length < 2 || sum(out, 'value') > 0.15 * p.total) out.length = 0;
  const small = p.list.filter((x) => x.name !== keep && !out.includes(x)).sort((a, b) => size(a) - size(b));
  const rows = () => p.list.length - out.length + (p.rest || out.length ? 1 : 0);
  while (rows() > MOST_PARTS) out.push(small.shift()!);
  if (out.length === 0) return p;
  const all = [...(p.rest ? [p.rest] : []), ...out];
  const most = all.reduce((a, b) => (size(b) > size(a) ? b : a));
  return { ...p, list: p.list.filter((x) => !out.includes(x)), rest: { name: most.name === HEAD_OFFICE || CORPORATE.test(most.name) ? HEAD_OFFICE : ELSE, value: sum(all, 'value'), prior: sum(all, 'prior') } };
}
const moved = (list: Part[]) => list.reduce((n, x) => n + Math.abs(x.value - x.prior), 0);
/** Segments, unless another split shows at least twice as much movement. One that says nothing is passed over. */
export function chooseParts(all: Parts[]): Parts | null {
  const sets = all.map((p) => folded(p)).filter(tells);
  const segments = sets.find((p) => p.by === 'segment');
  const other = sets.filter((p) => p.by !== 'segment').sort((a, b) => moved(b.list) - moved(a.list))[0];
  return segments && !(other && moved(other.list) >= 2 * moved(segments.list)) ? segments : other ?? null;
}
const tokens = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w && !/^(?:the|group|segment|division|inc|corp|company|and)$/.test(w)));
/** The split that has this division in it. Its name has to say the same thing, with or without the parent's name in front. */
export function partNamed(sets: Parts[], name: string, parent: string): Parts | null {
  const own = (s: string) => { const t = tokens(s); const rest = [...t].filter((w) => !tokens(parent).has(w)); return (rest.length ? rest : [...t]).sort().join(' '); };
  // A product line can carry the name of a division and have other sales.
  for (const set of [...sets].sort((a, b) => Number(b.by === 'segment') - Number(a.by === 'segment'))) {
    const part = set.list.find((p) => own(p.name) === own(name));
    if (part) return { ...folded(set, part.name), own: part.name };
  }
  return null;
}

/** Which quarter of which fiscal year a report is about, by its own cover page: a fiscal year can end eleven months before the calendar year. */
export function fiscalOf(html: string): { year: number; quarter: number; end: string } | null {
  const cover = (tag: string) => plain(new RegExp(`<ix:nonNumeric\\b[^>]*name="dei:${tag}"[^>]*>([\\s\\S]{0,300}?)</ix:nonNumeric>`).exec(html)?.[1] ?? '');
  const [year, focus, end] = [Number(cover('DocumentFiscalYearFocus')), cover('DocumentFiscalPeriodFocus'), Date.parse(`${cover('DocumentPeriodEndDate').replace(/\s+,/g, ',')} UTC`)];
  const quarter = focus === 'FY' ? 4 : Number(/^Q([1-3])$/.exec(focus)?.[1]);
  return year > 2000 && quarter && Number.isFinite(end) ? { year, quarter, end: new Date(end).toISOString().slice(0, 10) } : null;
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
  const thisQuarter = end ? ofQuarter(end) : null;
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
      if (thisQuarter ? !thisQuarter.test(s) : !NAMED_QUARTER.test(s) && !/three months ended/i.test(s) || otherYear(s)) continue;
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
