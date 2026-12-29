import type { Fact } from './edgar';
import { decode } from './filing-text';

/**
 * The company's own totals out of the newest report. The SEC's data service can trail that report by months, and the report
 * is opened anyway. Everything here has the shape of the service's answers, so one set of rules reads both.
 */
export interface ReportTotals {
  /** Last day of the newest period in the report. */
  end: string;
  facts(tag: string): Fact[];
  /**
   * Whether the figure tagged as operating profit is a line of the income statement. Some companies put the tag on the sum of
   * their divisions, before head office costs. null: the report has no such figure.
   */
  operatingLine: boolean | null;
}

const OPERATING = 'OperatingIncomeLoss';
/** Only an income statement ends in these. A table of divisions can carry even the tax line. */
const PER_SHARE = /^(?:EarningsPerShare|IncomeLoss\w*Per\w*(?:Share|Unit)|NetIncomeLossPer)/;
const TAX = 'IncomeTaxExpenseBenefit';
const LONG_ENOUGH = 80;

const local = (name: string) => name.slice(name.indexOf(':') + 1);
const attribute = (attributes: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';

function numberIn(attributes: string, inner: string): number | null {
  const text = decode(inner.replace(/<[^>]*>/g, '')).replace(/[\s\u00a0\u200b]/g, '');
  if (/zero|dash/i.test(attribute(attributes, 'format')) || /^[–—-]$/.test(text)) return 0;
  const digits = /comma-?decimal/.test(attributes) ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  if (!/^\d+(?:\.\d+)?$|^\.\d+$/.test(digits)) return null;
  return Number((Number(digits) * 10 ** (Number(attribute(attributes, 'scale')) || 0) * (attribute(attributes, 'sign') === '-' ? -1 : 1)).toPrecision(12));
}

/** null when the page carries no tagged totals. */
export function reportTotals(html: string, filed: string, accn: string): ReportTotals | null {
  const periods = new Map<string, { start?: string; end: string }>();
  for (const [, id, body] of html.matchAll(/<(?:\w+:)?context\s[^>]*?\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:\w+:)?context>/g)) {
    // A segment is one division, region or subsidiary, not the company.
    if (/explicitMember|typedMember/.test(body)) continue;
    const [start, end, instant] = ['startDate', 'endDate', 'instant'].map((t) => new RegExp(`${t}>\\s*(\\d{4}-\\d\\d-\\d\\d)`).exec(body)?.[1]);
    if (end ? start : instant) periods.set(id, end ? { start, end } : { end: instant! });
  }
  const dollars = new Set([...html.matchAll(/<(?:\w+:)?unit\s[^>]*?\bid="([^"]+)"[^>]*>\s*<(?:\w+:)?measure>\s*iso4217:USD\s*</g)].map((m) => m[1]));

  const byTag = new Map<string, Map<string, { fact: Fact; scale: number }>>();
  const operating: Array<{ at: number; end: string }> = [];
  const perShare: number[] = [];
  const taxes: number[] = [];
  for (const m of html.matchAll(/<ix:nonFraction\b([^>]*)>/g)) {
    const tag = local(attribute(m[1], 'name'));
    const period = periods.get(attribute(m[1], 'contextRef'));
    if (!period) continue;
    if (PER_SHARE.test(tag)) perShare.push(m.index);
    if (tag === TAX) taxes.push(m.index);
    if (!dollars.has(attribute(m[1], 'unitRef'))) continue;
    // One figure can carry two tags, one inside the other. Both hold the same number.
    const from = m.index + m[0].length;
    const value = numberIn(m[1], html.slice(from, Math.min(html.indexOf('</ix:nonFraction>', from), from + 600)));
    if (value === null) continue;
    if (tag === OPERATING && period.start) operating.push({ at: m.index, end: period.end });
    const known = byTag.get(tag) ?? new Map<string, { fact: Fact; scale: number }>();
    const [key, scale] = [`${period.start}|${period.end}`, Number(attribute(m[1], 'scale')) || 0];
    // The same figure in a sentence is rounded: "$20.9 billion".
    if (!known.has(key) || scale < known.get(key)!.scale) known.set(key, { fact: { ...period, val: value, filed, accn }, scale });
    byTag.set(tag, known);
  }

  const long = [...byTag.values()].flatMap((known) => [...known.values()].map(({ fact }) => fact)).filter((f) => f.start && (Date.parse(f.end) - Date.parse(f.start)) / 86_400_000 >= LONG_ENOUGH);
  if (long.length === 0) return null;
  const end = long.reduce((max, f) => (f.end > max ? f.end : max), '');
  const marks = perShare.length > 0 ? perShare : taxes;
  const inStatement = (at: number) => {
    const [from, to] = [html.lastIndexOf('<table', at), html.indexOf('</table>', at)];
    return from >= 0 && to >= 0 && marks.some((x) => x > from && x < to);
  };
  const newest = operating.filter((o) => o.end === end);
  return {
    end, facts: (tag) => [...(byTag.get(tag)?.values() ?? [])].map(({ fact }) => fact),
    operatingLine: newest.length === 0 ? null : newest.some(({ at }) => inStatement(at)),
  };
}
