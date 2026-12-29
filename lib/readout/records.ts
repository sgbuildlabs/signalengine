import { SOURCES } from '@/lib/catalog/sources';
import type { EvidenceItem, PublicRecord, RunRecord } from '@/lib/types/contracts';
import type { Fact } from './brief';
import type { FactKind } from './brief-copy';
import { shorten } from '@/lib/agents/filing-text';
import { nameTokens } from '@/lib/agents/text';
import { DAY, day, grew, list, money, monthYear, pct, possessive, shortDay, signed } from './words';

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
const fullDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Only what most people would call large. */
const large = (rec: PublicRecord) => ((rec.names ?? []).some((n) => (n.value ?? 0) >= 1e7) ? 'large ' : '');
const DUE: Record<NonNullable<PublicRecord['due']>['what'], string> = { comments_close: 'comments close', takes_effect: 'it takes effect', applications_close: 'applications close', contract_ends: 'the contract ends' };

function shapeOf(e: Recorded, name: string, topic: boolean, now: number): Shape | null {
  const rec = e.record;
  const change = move(rec);
  const first = rec.names?.[0]?.name;
  // By calendar day: what closes today is still open.
  const soon = rec.due ? (Date.parse(rec.due.date) - Math.floor(now / DAY) * DAY) / DAY : null;
  const its = possessive(name);
  const lead = (s: string) => (topic ? `${name}: ${s}` : s);
  switch (rec.kind) {
    case 'peers': return { kind: 'peers', rung: 1, points: 4, tone: 'ask', so: null, lead: null };
    case 'grants_won': return rec.value === null || rec.value < 1e5 ? null : { kind: 'grants', rung: 3, points: rec.value >= 1e6 ? 7 : 4, tone: 'good', so: first ? `${first} pays the most.` : null, lead: `${name} won ${money(rec.value)} in US government grants${first ? `, ${(rec.names![0].value ?? 0) >= rec.value / 2 ? 'mostly' : 'the largest part'} from ${first}` : ''}` };
    case 'contract_agencies': return rec.value === null || rec.value < 1e5 ? null : { kind: 'agencies', rung: 3, points: topic ? 7 : 3, tone: 'ask', so: null,
      lead: topic ? lead(`US agencies put ${money(rec.value)} into contracts that mention it${change !== null && Math.abs(change) >= 5 ? `, ${change > 0 ? 'up' : 'down'} ${pct(change)}` : ''}`) : null };
    case 'contract_winners': return { kind: 'winners', rung: 3, points: 5, tone: 'ask', so: 'These firms already do this work. Join one, or learn why they won.', lead: topic && first ? lead(`${first} wins the most US contract money for it`) : null };
    case 'contract_ending': return soon !== null && soon < 0 ? null : { kind: 'ending', rung: 3, points: 6, tone: 'ask', so: 'Work like this can be put out to bid again. Ask the agency before the end date.', lead: topic ? lead(`${rec.names?.length === 1 ? `a ${large(rec)}US contract that mentions it ends` : `${large(rec)}US contracts that mention it end`} within a year`) : null };
    case 'grants_open': return !rec.value ? null : { kind: 'grants', rung: 3, points: 5, tone: 'ask', so: 'Read who may apply first. Many are open only to public bodies and universities.', lead: lead(`${rec.value} open US grants to apply for`) };
    case 'rule_date': return soon === null || soon < 0 ? null : { kind: rec.due!.what === 'comments_close' ? 'proposal' : 'rule', rung: 3, points: 6, tone: 'ask', so: rec.due!.what === 'comments_close' ? 'It is a proposal, so it can still change or be dropped.' : null, lead: lead(`${rec.due!.what === 'comments_close' ? 'comments on a US rule close' : 'a US rule takes effect'} on ${shortDay(rec.due!.date)}`) };
    case 'trials': return { kind: 'trials', rung: 2, points: rec.words?.length ? 4 : 5, tone: 'ask', so: null, lead: rec.value && !rec.words?.length ? (topic ? lead(`${rec.value.toLocaleString('en-US')} clinical trials are recruiting now`) : `${name} is recruiting for ${rec.value.toLocaleString('en-US')} clinical trials`) : null };
    case 'recalls': return !rec.value ? null : { kind: 'recalls', rung: 2, points: /:sold$/.test(e.id) || Math.max(rec.value, rec.prior ?? 0) < 5 ? 2 : change !== null && Math.abs(change) >= 25 ? 5 : 3, tone: 'hard', so: null, lead: `${name} had ${rec.value} product recall${rec.value === 1 ? '' : 's'} in a year` };
    case 'lobbying': return { kind: 'lobbying', rung: 2, points: e.highlight ? 5 : 3, tone: 'ask', so: e.highlight ? 'We did not find this subject in the earlier reports we read.' : null, 
      // A few thousand dollars a year is a membership, not a priority.
      lead: rec.words?.[0] && (rec.value === null ? !!e.highlight : rec.value >= 2.5e5) && nameTokens(rec.words[0]).length >= 2 ? `${name} is lobbying Washington on ${rec.words[0].length > 70 ? rec.names?.[0]?.name.toLowerCase() ?? 'new subjects' : `“${rec.words[0]}”`}` : null };
    case 'flaws': return !rec.value ? null : { kind: 'flaws', rung: 2, points: topic ? 4 : 3, tone: 'hard', so: topic ? null : 'Attackers have used these. Ask which versions are safe.', lead: topic ? lead(`${rec.value} software flaws were added to the US list of those under attack`) : `Attackers used ${rec.value} flaw${rec.value === 1 ? '' : 's'} in ${its} products in a year` };
    case 'mentions': return rec.value === null || Math.max(rec.value, rec.prior ?? 0) < 5 ? null : { kind: 'mentions', rung: 1, points: change !== null && Math.abs(change) >= 25 && Math.max(rec.value, rec.prior ?? 0) >= 20 ? 4 : 2, tone: 'ask', so: 'This is talk, not spending.', lead: topic && change !== null && Math.abs(change) >= 25 && Math.max(rec.value, rec.prior ?? 0) >= 20 ? lead(`${change > 0 ? 'more' : 'fewer'} companies are writing about it, but talk is not spending`) : null };
  }
}

/** A short title, and a line that says what was counted. The source's own long title stays for anything not listed here. */
function wording(e: Recorded, name: string, topic: boolean): { title: string; detail: string } | null {
  const { kind, value, prior, of, names, due, until } = e.record;
  const year = until ? `Year to ${monthYear(until)}` : 'Latest year';
  const before = prior === null ? '' : `, against ${kind === 'mentions' ? prior.toLocaleString('en-US') : money(prior)} the year before`;
  const it = `“${name}”`;
  switch (kind) {
    case 'peers': {
      const group = /\b(?:of|to) \d+ other (.+?)(?: (?:grew|fell|barely)\b|$)/.exec(e.title)?.[1];
      if (!group || value === null) return null;
      if (prior === null) return { title: `${name} ${grew(value)}. ${(e.record!.names ?? []).filter((n) => n.value != null).slice(0, 2).map((n) => `${n.name} ${grew(n.value!)}`).join(', ')}`, detail: `Growth in the quarter around ${monthYear(until!)}, among ${of} other ${group}.` };
      const said = (v: number) => (Math.abs(v) < 0.5 ? 'stood still' : grew(v));
      return { title: `The middle company in its field ${said(prior)}, ${name} ${said(value)}`, detail: `Revenue on a year earlier, among ${of} other ${group}, in the quarter around ${monthYear(until!)}.` };
    }
    case 'grants_won': return value === null ? null : { title: `${money(value)} in US government grants`, detail: `${year}${before}.` };
    case 'contract_agencies': return value === null ? null : { title: `${money(value)} in US government contracts`, detail: `${year}${before}.${topic ? ` Counts contracts whose description mentions ${it}.` : ''}` };
    case 'contract_winners': return topic ? { title: 'Who wins the contracts', detail: `${year}, by contract money.` } : null;
    case 'contract_ending': return topic && !due ? { title: `${names?.length ?? 'Several'} ${large(e.record)}contract${names?.length === 1 ? '' : 's'} up for a yearly decision`, detail: 'Each can be extended without new bids.' } : topic && due ? { title: names?.length === 1 ? `A ${large(e.record)}contract ends within a year` : `${names?.length ?? 'Several'} ${large(e.record)}contracts end within a year`, detail: names?.some((n) => n.note && n.name.includes(fullDay(due.date))) ? `The first known to have no extension left ends on ${day(due.date)}.` : `The first on ${day(due.date)}, unless it is extended.` } : null;
    case 'grants_open': return value === null ? null : { title: `${value} open US ${value === 1 ? 'grant' : 'grants'}`, detail: `With ${it} in the title.${due ? ` ${value === 1 ? 'It' : 'The next'} closes on ${day(due.date)}.` : ''}` };
    case 'flaws': return !value ? null : { title: `Attackers used ${value} flaw${value === 1 ? '' : 's'} in ${topic ? 'such' : 'its'} products`, detail: `Added to the US list of flaws under attack in the past year.${prior === null ? '' : ` The year before it was ${prior}.`}` };
    case 'mentions': return value === null ? null : { title: `${value.toLocaleString('en-US')} company filings mention it`, detail: `In the 90 days to ${day(until!)}${before.replace('the year before', 'a year earlier')}.` };
    default: return null;
  }
}

export function recordFacts(r: RunRecord, name: string, topic: boolean, now: number): Fact[] {
  return r.evidence.flatMap((e): Fact[] => {
    if (!e.record) return [];
    const shape = shapeOf(e as Recorded, name, topic, now);
    if (!shape) return [];
    const { so, ...rest } = shape;
    const { names, due, since, until } = e.record;
    const told = wording(e as Recorded, name, topic);
    // The first reason belongs to the worst recall, which need not be the first in the list.
    const words = e.record.kind === 'recalls' || e.record.kind === 'contract_ending' ? undefined : e.record.words?.map((w) => shorten(w, 200));
    // Each reason is that of one trial, and none is that of all.
    const stopped = e.record.kind === 'trials' && words?.length ? true : null;
    return [{
      id: e.id, ...rest, title: told?.title ?? e.title.replace(/\.$/, '').replace(/,? as of [A-Z][a-z]+ \d+, \d{4}$/, ''), detail: told?.detail ?? (stopped && `Reasons given include ${list(words!.filter((w, i) => words!.findIndex((x) => x.toLowerCase() === w.toLowerCase()) === i).map((w) => `“${w.replace(/\.$/, '')}”`))}.`), quote: stopped ? null : words?.[0] ?? null, soWhat: so, follow: null,
      source: e.source === 'USASPENDING' ? 'USAspending.gov' : e.source === 'PEERS' ? 'SEC company figures' : SOURCES[e.source].provider, by: e.source, url: e.url, date: until ?? e.published_at ?? since ?? null, published: e.published_at,
      ...(names?.length && { names: names.map((n) => ({ name: n.name, note: [n.value == null ? null : e.record!.kind === 'peers' ? signed(n.value) : total(e.record!, n.value), n.note].filter(Boolean).join(', ') || null, url: n.url ?? null })) }),
      ...(e.record.unit === 'usd' && e.record.value !== null && { amount: e.record.value }), ...(e.record.kind === 'grants_won' || e.record.kind === 'contract_agencies' ? { move: move(e.record) } : {}), ...(words?.length && { words }), ...(due && { due: { text: DUE[due.what], date: due.date } }),
    }];
  });
}
