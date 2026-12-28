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
  const winners = top.find((f) => f.kind === 'winners');
  const ending = top.find((f) => f.kind === 'ending');
  const grants = top.find((f) => f.kind === 'grants');
  const dated = top.filter((f) => f.due && (f.kind === 'rule' || f.kind === 'proposal')).sort((a, b) => a.due!.date.localeCompare(b.due!.date))[0];
  const best = top.find((f) => f.lead && f.points >= 3);
  if (!best) return null;
  const spending = !!(money || winners || ending || grants);
  const talk = !spending && !top.some((f) => f.rung === 3);

  const it = midSentence(name);
  const falling = /, down (\d+)%$/.exec(money?.lead ?? '');
  const shrinking = !!falling && Number(falling[1]) >= 20;
  /** The one the date belongs to. The list runs by size, not by date. */
  const endsFirst = ending?.due && ending.names?.find((n) => n.name.includes(shortDay(ending.due!.date)))?.name.replace(/ \(ends .*$/, '');
  const steps: Step[] = [];
  const agency = money?.names?.[0];
  if (agency) steps.push({ label: 'Start with', text: `${agency.name}. It put ${agency.note ?? 'the most money'} into contracts that mention ${it}, more than any other agency.` });
  if (winners?.names?.length) steps.push({ label: 'Who wins it now', text: `${winners.names.slice(0, 3).map((n) => n.name).join(', ')}. Work with one of them, or find out why they won.` });
  if (ending?.due) steps.push({ label: 'A date to use', text: `${endsFirst ? `${endsFirst}’s contract` : 'A large contract'} ends ${shortDay(ending.due.date)}. Ask the agency what comes after it.` });
  else if (dated) steps.push({ label: 'A date to use', text: `${shortDay(dated.due!.date)}, when ${dated.due!.text}. Find out before then if it touches you.` });
  if (talk) steps.push({ label: 'Before you act', text: 'Pick one kind of buyer and look for a budget. Nothing here shows that anybody is paying.' });
  if (steps.length < 3) steps.push({ label: 'Ask', text: `“${TOPIC_QUESTIONS.offering![0]}”` });

  const sources = [...new Set(top.map((f) => f.source))];
  const newest = Math.max(0, ...top.map((f) => Date.parse(f.published ?? f.date ?? '')).filter((t) => Number.isFinite(t) && t <= now));
  const word = sources.length >= 2 && !talk && (now - newest) / DAY <= 200 ? 'Solid' : sources.length >= 2 || spending ? 'Fair' : 'Thin';
  const signs: Sign[] = top.filter((f) => f.due).map((f) => ({ text: f.kind === 'ending' ? `${shortDay(f.due!.date)}: ${endsFirst ? `${endsFirst}’s` : 'a large'} contract ends. See if it is renewed or put out to bid.` : `${shortDay(f.due!.date)}: ${f.due!.text}. ${f.title.replace(/^[^:]{0,60}: /, '')}`, date: f.due!.date })).sort((a, b) => a.date!.localeCompare(b.date!)).slice(0, 2);
  if (signs.length < 2) signs.push({ text: spending ? 'Contract money falls next year. Then the interest is fading, whatever is being said.' : 'A contract, a grant or a rule with a date. Any of these would show commitment, not only talk.', date: null });
  return {
    headline: best.lead!, facts: top, steps, signs,
    sure: { word, why: `${top.length === 1 ? 'one fact' : `${top.length} facts`} from ${sources.length === 1 ? 'one source' : `${sources.length} separate sources`}${newest ? `, the newest from ${monthYear(new Date(newest).toISOString())}` : ''}`,
      reading: shrinking ? 'public money for this is shrinking. Check what is left before you build on it.' : spending ? 'somebody is paying for this now, so there are buyers to talk to.' : talk ? 'people talk about it, and we found nobody paying for it.' : 'a rule makes people act, with or without a budget.',
      unknown: spending ? 'what private companies spend on it. These records only show public money.' : 'what private companies spend on it.' },
  };
}
