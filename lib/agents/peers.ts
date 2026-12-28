import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import { type Agent, AgentIssue, coreName, DAY, evidence, isoDate, output } from './shared';

/** Built once a quarter by scripts/import-peers.py from the figures companies file with the SEC. Nothing is fetched during a brief. */
const growth = z.number().nullable();
const dataSchema = z.object({
  /** Calendar quarters such as "2026Q3", newest first. */
  quarters: z.array(z.string().regex(/^\d{4}Q[1-4]$/)).min(1),
  /** SEC number -> sales growth on a year earlier in percent, one per quarter, then the newest quarterly sales in millions. */
  groups: z.record(z.string(), z.object({ name: z.string(), members: z.record(z.string(), z.array(growth).min(2)) })),
  names: z.record(z.string(), z.string()),
});
export type PeerData = z.infer<typeof dataSchema>;
export const parsePeers = (text: string): PeerData => dataSchema.parse(JSON.parse(text));

let loaded: Promise<PeerData> | undefined;
export const loadPeers = () => (loaded ??= readFile(join(process.cwd(), 'data', 'peers.json'), 'utf8').then(parsePeers)
  .catch((e: unknown) => { loaded = undefined; throw e; }));

const MIN_OTHERS = 8;
/** Fewer than that have no middle worth quoting, but they can still be named. */
const MIN_NAMED = 5;
/** Older figures say little about now. */
const MAX_AGE_DAYS = 300;
/** A company a twentieth of the size is in another business, whatever its industry code says. */
const SIZE = 20;
/** With the large ones still missing, the middle is that of the small ones. */
const MIN_SHARE = 0.6;
const LARGEST = 3;
const FASTEST = 2;
/** Sales that more than double nearly always come from a takeover, which is not doing better than the others. */
const TAKEOVER = 100;

const span = (quarter: string) => {
  const [year, q] = [Number(quarter.slice(0, 4)), Number(quarter.slice(5))];
  return { start: Date.UTC(year, (q - 1) * 3, 1), end: Date.UTC(year, q * 3, 0) };
};
const sum = (list: Array<{ sales: number }>) => list.reduce((n, r) => n + r.sales, 0);
const tenth = (n: number) => Math.round(n * 10) / 10;
export function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
/** "grew 3%", "fell 7%". Less than half a percent either way is no change worth a word like that. */
const moved = (percent: number) => {
  const n = Math.round(Math.abs(percent));
  return n === 0 ? 'barely changed' : `${percent > 0 ? 'grew' : 'fell'} ${n}%`;
};
/** "Nike's", "Starbucks'", "UPS's" and plain "McDonald's". */
const owner = (name: string) => (/['’]s$/i.test(name) ? name : `${name}${/s$/.test(name) ? "'" : "'s"}`);
const page = (cik: string) => `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik.padStart(10, '0')}&type=10-Q`;

/** Is it them or the market? The company's growth beside the middle one of its field, in the same quarter. */
export const peerGrowth = (load: () => Promise<PeerData>): Agent => async (ctx) => {
  const { entity } = ctx;
  if (!isCompany(ctx.mission.target_type) || entity.is_shared || entity.is_person) throw new AgentIssue('not_applicable', 'only companies have a field to compare with');
  const cik = entity.cik?.replace(/^0+/, '');
  if (!cik) throw new AgentIssue('not_applicable', 'only companies that file with the SEC can be compared');
  const data = await load();
  const group = Object.values(data.groups).find((g) => Object.hasOwn(g.members, cik));
  if (!group) throw new AgentIssue('no_results', 'no group of comparable companies');

  const rows = Object.entries(group.members).map(([id, row]) => ({ id, growth: row.slice(0, -1), sales: row.at(-1) ?? 0 }));
  const own = rows.find((r) => r.id === cik)!;
  const comparable = rows.filter((r) => r !== own && r.sales >= own.sales / SIZE);
  const all = sum(comparable);
  const quarterWith = (least: number) => data.quarters.findIndex((q, i) => {
    const { end } = span(q);
    return end <= Number(ctx.now) && Number(ctx.now) - end <= MAX_AGE_DAYS * DAY && typeof own.growth[i] === 'number'
      && comparable.filter((r) => typeof r.growth[i] === 'number').length >= least
      && sum(comparable.filter((r) => typeof r.growth[i] === 'number')) >= MIN_SHARE * all;
  });
  const enough = quarterWith(MIN_OTHERS);
  const at = enough >= 0 ? enough : quarterWith(MIN_NAMED);
  if (at < 0) throw new AgentIssue('no_results', 'no recent quarter with enough comparable companies');
  if (own.growth[at]! > TAKEOVER) throw new AgentIssue('no_results', 'growth this fast mostly comes from a purchase');
  const others = comparable.flatMap((r) => { const value = r.growth[at]; return typeof value === 'number' ? [{ id: r.id, sales: r.sales, value }] : []; })
    .sort((a, b) => b.sales - a.sales);
  const value = own.growth[at]!;
  const prior = enough >= 0 ? tenth(median(others.map((o) => o.value))) : null;

  const steady = others.filter((o) => o.value <= TAKEOVER && o.value > -100);
  const weighted = tenth((sum(steady) / steady.reduce((n, o) => n + o.sales / (1 + o.value / 100), 0) - 1) * 100);
  const largest = others.filter((o) => o.value <= TAKEOVER).slice(0, LARGEST);
  const fastest = others.slice(0, Math.ceil(others.length / 2)).filter((o) => o.value <= TAKEOVER).sort((a, b) => b.value - a.value).slice(0, FASTEST);
  // Enough of them for a comparison by name, the next largest filling up.
  const named = [...new Set([...largest, ...fastest])].filter((o) => data.names[o.id]);
  for (const o of others) if (named.length < MIN_NAMED && o.value <= TAKEOVER && data.names[o.id] && !named.includes(o)) named.push(o);
  if (prior === null && named.length < MIN_NAMED) throw new AgentIssue('no_results', 'too few comparable companies we can name');
  const { start, end } = span(data.quarters[at]);
  const month = new Date(end).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const mine = `${owner(coreName(entity.name))} sales ${moved(value)} in the quarter around ${month}`;
  return output(ctx, [], [{
    ...evidence('PEERS', `${cik}-${data.quarters[at]}`, prior === null ? `${mine}, next to ${others.length} other ${group.name}` : `${mine}, while the middle company of ${others.length} other ${group.name} ${moved(prior)}`, page(cik), new Date(end).toISOString()),
    record: {
      kind: 'peers', value, prior, ...(prior !== null && Number.isFinite(weighted) && { weighted }), unit: 'percent', of: others.length, since: isoDate(start), until: isoDate(end),
      names: named.map((o) => ({ name: data.names[o.id], value: o.value, url: page(o.id) })),
    },
  }], [], others.length + 1);
};
export const peers = peerGrowth(loadPeers);
