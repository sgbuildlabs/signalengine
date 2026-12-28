import type { Fact } from './brief';
import { TOPIC_QUESTIONS } from './brief-copy';
import type { Point, Sign } from './point';
import type { Step } from './steps';
import { DAY, midSentence, monthYear, shortDay } from './words';

/** The point of a page about a subject: is there money, a rule, or only talk, and where to start. */
export function topicPoint(name: string, facts: Fact[], now: number): (Omit<Point, 'id'> & { steps: Step[] }) | null {
  const ranked = facts.filter((f) => f.points >= 2).sort((a, b) => (b.rung ?? 0) * 10 + b.points - ((a.rung ?? 0) * 10 + a.points));
  if (ranked.length === 0) return null;
  const one = new Set<string>();
  // Two rules can matter at once. Two facts of any other kind say the same thing twice.
  const top = ranked.filter((f) => ['rule', 'proposal'].includes(f.kind) ? ranked.filter((x) => ['rule', 'proposal'].includes(x.kind)).indexOf(f) < 2 : !one.has(f.kind) && one.add(f.kind)).slice(0, 4);
  const money = top.find((f) => f.kind === 'agencies');
  const winners = ranked.find((f) => f.kind === 'winners');
  const ending = top.find((f) => f.kind === 'ending');
  const grants = top.find((f) => f.kind === 'grants');
  const dated = top.filter((f) => f.due && (f.kind === 'rule' || f.kind === 'proposal')).sort((a, b) => a.due!.date.localeCompare(b.due!.date))[0];
  const best = top.find((f) => f.lead && f.points >= 3);
  if (!best) return null;
  const spending = !!(money || top.includes(winners!) || ending || grants);
  const talk = !spending && top.every((f) => (f.rung ?? 1) === 1 && !['rule', 'proposal'].includes(f.kind));
  const ruled = top.some((f) => ['rule', 'proposal'].includes(f.kind));

  const it = midSentence(name);
  const falling = /, down (\d+)%$/.exec(money?.lead ?? '');
  const shrinking = !!falling && Number(falling[1]) >= 20;
  /** The one the date belongs to. The list runs by size, not by date. */
  const ends = ending?.due && ending.names?.find((n) => n.name.includes(shortDay(ending.due!.date)));
  const endsFirst = ends?.name.replace(/ \(ends .*$/, '');
  /** "$3M, for the Navy: help desk" */
  const [, payer, work] = /for (?:the )?([^:]+)(?:: (.+))?$/.exec(ends?.note ?? '') ?? [];
  const steps: Step[] = [];
  const agency = money?.names?.[0];
  if (agency) steps.push({ label: 'Start with', text: `${agency.name}. It put ${agency.note ?? 'the most money'} into contracts that mention ${it}, more than any other agency.` });
  if (winners?.names?.length) steps.push({ label: 'Who wins it now', text: `${winners.names.slice(0, 3).map((n) => n.name).join(', ')}. Work with one of them, or find out why they won.` });
  if (ending?.due) steps.push({ label: 'A date to use', text: `${endsFirst ? `${endsFirst}’s contract` : 'A contract'}${payer ? ` with the ${payer}` : ''} ends ${shortDay(ending.due.date)}.${work ? ` It is for “${work}”.` : ''} ${payer ? 'Ask that agency what comes after it.' : 'Open the contract to see which agency runs it.'}` });
  else if (dated) steps.push({ label: 'A date to use', text: `${shortDay(dated.due!.date)}, when ${dated.due!.text}. Find out before then if it touches you.` });
  if (talk) steps.push({ label: 'Before you act', text: 'Pick one kind of buyer and look for a budget. These records do not show who is paying.' });
  if (steps.length < 3) steps.push({ label: 'Ask', text: `“${TOPIC_QUESTIONS.offering![0]}”` });

  // Talk and project counts do not make a finding firmer.
  const sources = [...new Set(top.filter((f) => (f.rung ?? 1) > 1 || ['rule', 'proposal', 'industry'].includes(f.kind)).map((f) => f.source))];
  const origins = [...new Set(top.map((f) => f.source))];
  const newest = Math.max(0, ...top.map((f) => Date.parse(f.published ?? f.date ?? '')).filter((t) => Number.isFinite(t) && t <= now));
  const word = sources.length >= 2 && !talk && (now - newest) / DAY <= 200 ? 'Solid' : sources.length >= 2 || spending ? 'Fair' : 'Thin';
  const signs: Sign[] = top.filter((f) => f.due).map((f) => ({ text: f.kind === 'ending' ? `${shortDay(f.due!.date)}: ${endsFirst ? `${endsFirst}’s` : 'a'} contract ends. See if it is renewed or put out to bid.` : `${shortDay(f.due!.date)}: ${f.kind === 'grants' ? `${f.names?.[0]?.name.replace(/ \((?!.*\().*$/, '') ?? 'an open grant'} stops taking applications.` : `${f.due!.text}. ${f.title.replace(/^[^:]{0,60}: /, '')}`}`, date: f.due!.date })).sort((a, b) => a.date!.localeCompare(b.date!)).slice(0, 2);
  if (signs.length < 2) signs.push({ text: spending ? 'Contract money falls next year. Then the interest is fading, whatever is being said.' : 'A contract, a grant or a rule with a date. Any of these would show commitment, not only talk.', date: null });
  return {
    headline: best.lead!, facts: top, steps, signs,
    sure: { numbers: { word, why: `${top.length === 1 ? 'one fact' : `${top.length} facts`} from ${origins.length === 1 ? 'one source' : `${origins.length} separate sources`}${newest ? `, ${top.length === 1 ? '' : 'the newest '}from ${monthYear(new Date(newest).toISOString())}` : ''}` }, ours: { word: talk || top.length < 2 ? 'Thin' : 'Fair', why: 'we worked it out from these records. None of them says it' },
      reading: shrinking ? 'Public money for this is shrinking. Check what is left before you build on it.' : spending ? 'Somebody is paying for this now, so there are buyers to talk to.' : talk ? 'People talk about it. We have no record of who pays for it, which says nothing about private buyers.' : ruled ? 'A rule makes people act, with or without a budget.' : 'Work is under way. These records do not show who pays for it.',
      unknown: spending ? 'We do not know what private companies spend on it. These records only show public money.' : 'We do not know what private companies spend on it.' },
  };
}
