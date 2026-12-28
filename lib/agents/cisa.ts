import { z } from 'zod';
import { isCompany } from '@/lib/catalog/sources';
import type { PublicRecord, ResolvedEntity } from '@/lib/types/contracts';
import { fetchJson } from './http';
import { fullDay } from './sec-search';
import { type Agent, AgentIssue, DAY, evidence, isoDate, nameTokens, output, startOfDay } from './shared';

const catalogSchema = z.object({
  vulnerabilities: z.array(z.object({ vendorProject: z.string(), product: z.string(), dateAdded: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).min(1),
});
type Flaw = z.infer<typeof catalogSchema>['vulnerabilities'][number];

const PAGE = 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog';
const SECURITY = /\bcyber|\b(?:information|network|software|cloud|application|computer|it|endpoint|internet) security\b|\bransomware|\bmalware|\bzero[ -]trust|\bvulnerability management|\bpenetration testing/i;
/** A flaw list also names charities, universities and projects. Only for who makes such products does an entry say anything. */
const MAKER = /software|hardware|technolog|comput|semiconductor|network|cyber|cloud|electronic|internet|telecom|chip|database/i;
/** For when the encyclopedia does not answer. */
const KNOWN = new Set(['microsoft', 'cisco', 'cisco systems', 'oracle', 'apple', 'adobe', 'google', 'alphabet', 'fortinet', 'palo alto networks', 'ibm', 'international business machines', 'broadcom', 'sap', 'qualcomm', 'intel', 'dell', 'dell technologies', 'hewlett packard enterprise', 'ivanti', 'citrix', 'servicenow', 'solarwinds', 'atlassian', 'f5']);
const isMaker = (e: ResolvedEntity) => MAKER.test(e.description ?? '') || [e.name, e.legal_name ?? ''].some((n) => KNOWN.has(nameTokens(n).join(' ')));
/** The list's own spellings, by the words of the company's name. */
const VENDORS: Record<string, string[]> = {
  alphabet: ['Google', 'Android'], google: ['Google', 'Android'], 'meta platforms': ['Meta', 'Meta Platforms'], meta: ['Meta', 'Meta Platforms'],
  'international business machines': ['IBM'], ibm: ['IBM'], hp: ['Hewlett Packard (HP)'], 'hewlett packard enterprise': ['Hewlett Packard Enterprise (HPE)'],
  'rockwell automation': ['Rockwell'], 'progress software': ['Progress'], 'ubiquiti networks': ['Ubiquiti'], 'grafana labs': ['Grafana', 'Grafana Labs'],
};
/** The oil company APA traded as Apache; these entries belong to projects and foundations. */
const PROJECTS = new Set(['apache', 'linux', 'gnu', 'git', 'php', 'perl', 'sudo', 'samba', 'exim', 'rails', 'ray project']);

export function vendorsOf(e: ResolvedEntity, listed: Iterable<string>): string[] {
  if (!isMaker(e)) return [];
  const names = new Set([e.name, e.legal_name ?? ''].map((n) => nameTokens(n).join(' ')).filter((n) => n && !PROJECTS.has(n)));
  const mapped = [...names].flatMap((n) => VENDORS[n] ?? []);
  return [...new Set(listed)].filter((v) => mapped.includes(v) || names.has(nameTokens(v).join(' ')));
}

export const cisa: Agent = async (ctx) => {
  const { entity } = ctx;
  const company = isCompany(ctx.mission.target_type);
  if (entity.is_shared || entity.is_person) throw new AgentIssue('not_applicable', 'the name does not say who is meant');
  if (company ? !isMaker(entity) : !SECURITY.test(entity.name)) throw new AgentIssue('not_applicable', 'not about software or hardware security');
  const { vulnerabilities } = await fetchJson(ctx.http, 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', catalogSchema,
    { source: 'CISA', ttlSeconds: 86_400, limit: { max: 10, windowSeconds: 60 }, signal: ctx.signal, timeoutMs: 7_000, retries: 1 });
  const vendors = company ? new Set(vendorsOf(entity, vulnerabilities.map((v) => v.vendorProject))) : null;
  if (vendors?.size === 0) throw new AgentIssue('no_results', 'no product of this company is on the list');

  const today = startOfDay(ctx.now);
  const newest = Math.max(...vulnerabilities.map((v) => Date.parse(v.dateAdded)));
  // Something is added almost every week. A silent list is a broken copy, not a quiet quarter.
  if (today - newest > 45 * DAY) throw new AgentIssue('incomplete', 'the list has not been updated');
  const days = company ? 365 : 90;
  const within = (from: number, to: number) => vulnerabilities.filter((v) => (!vendors || vendors.has(v.vendorProject)) && Date.parse(v.dateAdded) >= from && Date.parse(v.dateAdded) < to);
  const now = within(today - days * DAY, today);
  const before = within(today - 2 * days * DAY, today - days * DAY);
  if (now.length === 0 && before.length === 0) throw new AgentIssue('no_results', 'nothing added in two periods');

  const until = isoDate(today - DAY);
  const n = now.length;
  const count = n === 0 ? 'No' : n.toLocaleString('en-US');
  const period = company ? '12 months' : `${days} days`;
  const title = `${count} ${company ? '' : 'software '}${n === 1 ? 'flaw' : 'flaws'}${company ? ` in ${entity.name} products` : ''} joined the US list of flaws under attack in the ${period} to ${fullDay(until)}, against ${before.length || 'none'} in the ${period} before`;
  const record: PublicRecord = { kind: 'flaws', value: n, prior: before.length, unit: 'count', since: isoDate(today - days * DAY), until, names: company ? newestProducts(now) : busiest(now) };
  return output(ctx, [], [{ ...evidence('CISA', `flaws-${until}`, title, PAGE, new Date(newest).toISOString()), record }], [], vulnerabilities.length);
};

function busiest(list: Flaw[]) {
  const counts = new Map<string, number>();
  for (const v of list) counts.set(v.vendorProject, (counts.get(v.vendorProject) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([name, value]) => ({ name, value }));
}
function newestProducts(list: Flaw[]) {
  const products = new Map<string, string>();
  for (const v of [...list].sort((a, b) => b.dateAdded.localeCompare(a.dateAdded))) if (!products.has(v.product.trim())) products.set(v.product.trim(), v.dateAdded);
  return [...products].slice(0, 5).map(([product, added]) => ({ name: `${product} (added ${fullDay(added)})` }));
}
