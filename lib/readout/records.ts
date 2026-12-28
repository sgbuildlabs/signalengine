import { SOURCES } from '@/lib/catalog/sources';
import type { EvidenceItem, PublicRecord, RunRecord } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { FactKind } from './brief-copy';
import { DAY, grew, money, monthYear, pct, possessive, shortDay } from './words';

/**
 * Turns what public records count or list into facts. Records are ranked by commitment: money and rules in force (3),
 * work under way (2), talk (1). Talk alone never becomes "there is demand".
 */
type Recorded = EvidenceItem & { record: PublicRecord };
interface Shape { kind: FactKind; rung: 1 | 2 | 3; points: number; tone: Fact['tone']; so: string | null; lead: string | null }

const total = (rec: PublicRecord, v: number) => (rec.unit === 'usd' ? money(v) : rec.unit === 'percent' ? `${v}%` : v.toLocaleString('en-US'));
/** The change is only worth words when both periods are there and it is not a handful. */
function move(rec: PublicRecord): number | null {
  if (rec.value === null || rec.prior === null || rec.prior <= 0 || (rec.unit === 'count' && Math.max(rec.value, rec.prior) < 8)) return null;
  return (rec.value / rec.prior - 1) * 100;
}
const DUE: Record<NonNullable<PublicRecord['due']>['what'], string> = { comments_close: 'comments close', takes_effect: 'it takes effect', applications_close: 'applications close', contract_ends: 'the contract ends' };

function shapeOf(e: Recorded, name: string, topic: boolean, now: number): Shape | null {
  const rec = e.record;
  const change = move(rec);
  const first = rec.names?.[0]?.name;
  const soon = rec.due ? (Date.parse(rec.due.date) - now) / DAY : null;
  const its = possessive(name);
  const lead = (s: string) => (topic ? `${name}: ${s}` : s);
  switch (rec.kind) {
    case 'peers': return { kind: 'peers', rung: 1, points: 4, tone: 'ask', so: null, lead: null };
    case 'grants_won': return rec.value === null || rec.value < 1e5 ? null : { kind: 'grants', rung: 3, points: rec.value >= 1e6 ? 7 : 4, tone: 'good', so: first ? `${first} pays the most.` : null, lead: `${name} won ${money(rec.value)} in US government grants${first ? `, mostly from ${first}` : ''}` };
    case 'contract_agencies': return rec.value === null || rec.value < 1e5 ? null : { kind: 'agencies', rung: 3, points: topic ? 7 : 3, tone: 'ask', so: null,
      lead: topic ? lead(`US agencies put ${money(rec.value)} into contracts that mention it${change !== null && Math.abs(change) >= 5 ? `, ${change > 0 ? 'up' : 'down'} ${pct(change)}` : ''}`) : null };
    case 'contract_winners': return { kind: 'winners', rung: 3, points: 5, tone: 'ask', so: 'These firms already do this work. Join one, or learn why they won.', lead: topic && first ? lead(`${first} wins the most US contract money for it`) : null };
    case 'contract_ending': return soon !== null && soon < 0 ? null : { kind: 'ending', rung: 3, points: 6, tone: 'ask', so: 'Work like this can be put out to bid again. Ask the agency before the end date.', lead: topic ? lead(`${rec.names?.length === 1 ? 'a large US contract that mentions it ends' : 'large US contracts that mention it end'} within a year`) : null };
    case 'grants_open': return !rec.value ? null : { kind: 'grants', rung: 3, points: 5, tone: 'good', so: 'Read who may apply first. Many are open only to public bodies and universities.', lead: lead(`${rec.value} open US grants to apply for`) };
    case 'rule_date': return soon === null || soon < 0 ? null : { kind: rec.due!.what === 'comments_close' ? 'proposal' : 'rule', rung: 3, points: 6, tone: 'ask', so: rec.due!.what === 'comments_close' ? 'It is a proposal, so it can still change or be dropped.' : null, lead: lead(`${rec.due!.what === 'comments_close' ? 'comments on a US rule close' : 'a US rule takes effect'} on ${shortDay(rec.due!.date)}`) };
    case 'trials': return { kind: 'trials', rung: 2, points: rec.words?.length ? 4 : 5, tone: 'ask', so: null, lead: rec.value && !rec.words?.length ? `${name} is recruiting for ${rec.value.toLocaleString('en-US')} clinical trials` : null };
    case 'recalls': return !rec.value ? null : { kind: 'recalls', rung: 2, points: /:sold$/.test(e.id) || Math.max(rec.value, rec.prior ?? 0) < 5 ? 2 : change !== null && Math.abs(change) >= 25 ? 5 : 3, tone: 'hard', so: null, lead: `${name} had ${rec.value} product recall${rec.value === 1 ? '' : 's'} in a year` };
    case 'lobbying': return { kind: 'lobbying', rung: 2, points: e.highlight ? 5 : 3, tone: 'ask', so: e.highlight ? 'This is a new subject for it. It was not in its earlier reports.' : null, lead: rec.words?.[0] ? `${name} is lobbying Washington on ${rec.words[0].length > 70 ? rec.names?.[0]?.name.toLowerCase() ?? 'new subjects' : `“${rec.words[0]}”`}` : null };
    case 'flaws': return !rec.value ? null : { kind: 'flaws', rung: 2, points: topic ? 4 : 3, tone: 'hard', so: topic ? null : 'Attackers have used these. Ask which versions are safe.', lead: topic ? lead(`${rec.value} software flaws were added to the US list of those under attack`) : `Attackers used ${rec.value} flaw${rec.value === 1 ? '' : 's'} in ${its} products in a year` };
    case 'mentions': return rec.value === null || Math.max(rec.value, rec.prior ?? 0) < 5 ? null : { kind: 'mentions', rung: 1, points: change !== null && Math.abs(change) >= 25 ? 4 : 2, tone: 'ask', so: 'This is talk, not spending.', lead: topic && change !== null && Math.abs(change) >= 25 ? lead(`${change > 0 ? 'more' : 'fewer'} companies are writing about it, but talk is not spending`) : null };
  }
}

export function recordFacts(r: RunRecord, name: string, topic: boolean, now: number): Fact[] {
  return r.evidence.flatMap((e): Fact[] => {
    if (!e.record) return [];
    const shape = shapeOf(e as Recorded, name, topic, now);
    if (!shape) return [];
    const { so, ...rest } = shape;
    const group = e.record.kind === 'peers' && /\bof \d+ other (.+?) (?:grew|fell|barely)\b/.exec(e.title)?.[1];
    const { value, prior, of, names, due, since, until } = e.record;
    const versus = group && value !== null && prior !== null
      ? { title: `Similar companies ${Math.abs(prior) < 0.5 ? 'stood still' : grew(prior)}, ${name} ${Math.abs(value) < 0.5 ? 'stood still' : grew(value)}`, detail: `The middle one of ${of} other ${group}, in the quarter around ${monthYear(until!)}.` } : null;
    // The first reason belongs to the worst recall, which need not be the first in the list.
    const words = e.record.kind === 'recalls' ? undefined : e.record.words;
    return [{
      id: e.id, ...rest, title: versus?.title ?? e.title.replace(/\.$/, ''), detail: versus?.detail ?? null, quote: words?.[0] ?? null, soWhat: so, follow: null,
      source: SOURCES[e.source].provider, url: e.url, date: until ?? e.published_at ?? since ?? null, published: e.published_at,
      ...(names?.length && { names: names.map((n) => ({ name: n.name, note: n.value == null ? null : total(e.record!, n.value), url: n.url ?? null })) }),
      ...(words?.length && { words }), ...(due && { due: { text: DUE[due.what], date: due.date } }),
    }];
  });
}
