import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import { type Agent, AgentIssue, coreName, evidence, output } from './shared';

/**
 * Built by scripts/import-lca.py from the Department of Labor's quarterly files, which are far too large to read during a run.
 * Lists follow `quarters`, federal fiscal years ("2026Q1" is October to December 2025).
 */
const dataSchema = z.object({
  quarters: z.array(z.string().regex(/^\d{4}Q[1-4]$/)),
  /** Positions at any client, all vendors together. */
  totals: z.array(z.number()),
  /** key -> name, positions per quarter, vendors, largest first, as [vendor key, [quarter index, positions][]] */
  clients: z.record(z.string(), z.tuple([z.string(), z.array(z.number()), z.array(z.tuple([z.string(), z.array(z.tuple([z.number(), z.number()]))]))])),
  /** key -> name, positions per quarter at all clients */
  vendors: z.record(z.string(), z.tuple([z.string(), z.array(z.number())])),
});
export type StaffingData = z.infer<typeof dataSchema>;

let loaded: Promise<StaffingData> | undefined;
export const loadStaffing = () => (loaded ??= readFile(join(process.cwd(), 'data', 'vendor-staffing.json'), 'utf8').then((s) => dataSchema.parse(JSON.parse(s)))
  .catch((e: unknown) => { loaded = undefined; throw e; }));

const SUFFIXES = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'companies', 'ltd', 'limited', 'plc', 'llc', 'llp', 'lp', 'pvt', 'private',
  'na', 'usa', 'us', 'america', 'americas', 'group', 'holdings', 'holding', 'com', 'and']);
/** The same rule as key() in scripts/import-lca.py. */
export function staffingKey(name: string): string {
  const text = name.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/\.com\b/g, ' ').split(/\b(?:d\/?b\/?a|through|via|c\/o|end client)\b/)[0]
    .replace(/[.']/g, '').replace(/&/g, ' and ');
  let words = text.replace(/[^a-z0-9]+/g, ' ').trim().replace(/\b(?:remote(?:ly)?|telework\w*|telecommut\w*|wfh)\b.*$/, '').trim().replace(/\bnational association$/, '').trim().split(' ');
  // "Bank of America" ends in its name, not in a suffix.
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1]) && words[words.length - 2] !== 'of') words.pop();
  if (words.length > 1 && words[0] === 'the') words = words.slice(1);
  return words.join(' ');
}

/** What may follow a company's name and still be that company: vendors write "Nike Retail Services" or "JPMorgan Chase Bank". */
const PARTS = new Set(['bank', 'technology', 'technologies', 'tech', 'services', 'service', 'solutions', 'it', 'usa', 'us', 'north', 'america', 'global', 'international',
  'enterprises', 'stores', 'retail', 'operations', 'management', 'digital', 'and', 'inc', 'corp', 'corporation', 'co', 'company', 'llc', 'na', 'of', 'the', 'chase', 'platforms', 'trust', 'corporate']);
export function keysOf(name: string, keys: Iterable<string>): string[] {
  // Spaces are ignored: "JP Morgan", "J P Morgan" and "JPMorgan" are one company.
  const wanted = staffingKey(name).replaceAll(' ', '');
  if (wanted.length < 2) return [];
  return [...keys].filter((k) => {
    const words = k.split(' ');
    let n = 0;
    for (let start = ''; start.length < wanted.length && n < words.length; n++) start += words[n];
    const rest = words.slice(n);
    // "Accenture Bank of America" is Accenture at the bank.
    return words.slice(0, n).join('') === wanted && rest.every((w) => PARTS.has(w)) && !/\bbank of\b/.test(rest.join(' '));
  });
}

/** "INFOSYS LIMITED" -> "Infosys": without the legal form, and without shouting. */
export const tidy = (name: string) => name.replace(/,?\s+national association$/i, '').replace(/(?:,?\s+(?:inc|incorporated|llc|l\.l\.c|llp|lp|ltd|limited|corp|corporation|co|company|n\.?a|pvt)\.?)+,?$/i, '')
  .split(/\s+/).map((w) => (/^[A-Z]{5,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(' ');

/**
 * Staffing firms are nearly all called "X Technologies" or "X Global", so a rival is taken by its exact name, or by the
 * only firm whose name extends it. With several to choose from, saying nothing beats adding strangers together.
 */
export function vendorKeyOf(name: string, keys: string[]): string | null {
  const all = keysOf(name, keys);
  const plain = staffingKey(name).replaceAll(' ', '');
  const exact = all.filter((k) => k.replaceAll(' ', '') === plain);
  return exact.length === 1 ? exact[0] : exact.length === 0 && all.length === 1 ? all[0] : null;
}
const firstWord = (key: string) => key.split(' ')[0];

const HISTORY = 12;
const PAGE = 'https://www.dol.gov/agencies/eta/foreign-labor/performance';
/** Less than this in total says nothing about a pattern. */
const MIN_TOTAL = 20;
const MAX_NAMED = 5;
const MAX_POINTED_OUT = 3;
const MIN_POINTED_OUT = 5;

const span = (quarter: string) => {
  const [year, q] = [Number(quarter.slice(0, 4)), Number(quarter.slice(5))];
  return { start: Date.UTC(year - 1, 9 + (q - 1) * 3, 1), end: Date.UTC(year - 1, 9 + q * 3, 0) };
};
const month = (ms: number, year = true) => new Date(ms).toLocaleDateString('en-US', { month: 'short', ...(year && { year: 'numeric' }), timeZone: 'UTC' });
const add = (a: number[], b: number[]) => a.map((x, i) => x + (b[i] ?? 0));

export const vendorStaffing = (load: () => Promise<StaffingData>): Agent => async (ctx) => {
  if (!isCompany(ctx.mission.target_type)) throw new AgentIssue('not_applicable', 'staffing filings name companies only');
  const data = await load();
  const n = data.quarters.length;
  const empty = () => data.quarters.map(() => 0);
  const spread = (list: Array<[number, number]>) => { const out = empty(); for (const [q, v] of list) out[q] += v; return out; };
  const name = coreName(ctx.entity.name);
  // Vendors write "GE" and "General Electric", "Ford" and "Ford Motor".
  const names = [name, ...(ctx.entity.legal_name ? [coreName(ctx.entity.legal_name)] : [])];
  const rival = ctx.mission.target_type === 'competitor';

  // A rival is looked at as a vendor: at which clients does it place people? Anyone else as a client: who places people there?
  let total = empty();
  let company = name;
  const others = new Map<string, { name: string; series: number[] }>();
  const note = (key: string, label: string, series: number[]) => {
    const known = others.get(key);
    others.set(key, { name: known?.name ?? label, series: known ? add(known.series, series) : series });
  };
  if (rival) {
    const own = names.map((x) => vendorKeyOf(x, Object.keys(data.vendors))).find((k) => k !== null);
    if (own) [company, total] = [tidy(data.vendors[own][0]), data.vendors[own][1]];
    for (const [key, [label, , vendors]] of Object.entries(data.clients)) {
      for (const [v, list] of vendors) if (v === own) note(key, label, spread(list));
    }
  } else {
    for (const k of new Set(names.flatMap((x) => keysOf(x, Object.keys(data.clients))))) {
      const [, series, vendors] = data.clients[k];
      total = add(total, series);
      for (const [v, list] of vendors) note(v, data.vendors[v]?.[0] ?? v, spread(list));
    }
  }
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  if (sum(total) < MIN_TOTAL) throw new AgentIssue('no_results', 'too few staffing filings');

  // As a share of everyone's filings: visa rules and the spring rush move them all together.
  const points = total.map((v, q) => ({ ts: new Date(span(data.quarters[q]).end).toISOString(), value: data.totals[q] > 0 ? (v / data.totals[q]) * 10_000 : NaN }))
    .filter((p) => Number.isFinite(p.value) && Date.parse(p.ts) <= Number(ctx.now)).slice(-1 - HISTORY);
  const last = points.at(-1)!;
  const year = { start: span(data.quarters[Math.max(0, n - 4)]).start, end: span(data.quarters[n - 1]).end };
  // Before calling a vendor new, look under every spelling that starts alike, on both sides.
  const places = names.map((x) => staffingKey(x).replaceAll(' ', ''));
  const seenBefore = (other: string) => Object.entries(data.clients).some(([c, [, , vendors]]) =>
    (rival ? firstWord(c) === firstWord(other) : places.some((p) => c.replaceAll(' ', '').startsWith(p)))
    && vendors.some(([v, list]) => firstWord(v) === firstWord(rival ? staffingKey(company) : other) && list.some(([q]) => q < n - 4)));
  const items = [...others].map(([key, o]) => ({ key, name: o.name, recent: sum(o.series.slice(-4)), before: sum(o.series.slice(0, -4)) }))
    .filter((o) => o.recent > 0).sort((a, b) => b.recent - a.recent || a.name.localeCompare(b.name)).slice(0, MAX_NAMED)
    .map((o, i) => {
      const fresh = o.before === 0 && n > 4 && !seenBefore(o.key);
      return evidence('LCA', `${staffingKey(name)}-${o.key}-${data.quarters[n - 1]}`.replace(/\s+/g, '-'),
        `${rival ? company : tidy(o.name)}: visa filings for ${o.recent} IT ${o.recent === 1 ? 'role' : 'roles'} at ${rival ? tidy(o.name) : name}, ${month(year.start)} to ${month(year.end)}${
          fresh ? `; no earlier ones under this name since ${month(span(data.quarters[0]).start)}` : ''}`, PAGE, new Date(year.end).toISOString(), undefined,
        i >= MAX_POINTED_OUT || o.recent < MIN_POINTED_OUT ? undefined
          : rival ? 'One of its larger client sites. Filings show plans, not contracts.'
            : fresh ? 'It looks new here. Find out what it was brought in for.' : 'Probably working here already. Find out what it runs. Filings show plans, not contracts.');
    });
  return output(ctx, [{ type: 'vendor_staffing', value: last.value, timestamp: last.ts, windowDays: 91, history: points.slice(0, -1), url: PAGE }], items, [], sum(total));
};
export const lca = vendorStaffing(loadStaffing);
