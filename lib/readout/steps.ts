import type { Fact } from './brief';
import type { Goal } from './brief-copy';
import { behind, falls, heavyLoss, quietSeason, type Known, splitFits, unlike } from './known';
import { partsLine } from './explain';
import { type Diagnosis, type Point, triggerOf } from './point';
import { DAY, list, shortDay } from './words';

/** What to do with the page. The facts are the same for every reader; only this part changes with why they are looking. Every line holds whatever the company's reasons are. */
export interface Step { label: string; text: string }

interface Play {
  /** Whose problem this is. A role, because a name needs a filing that says so. */
  who: string;
  /** One question, never a pitch, and no figure that new results could overtake. */
  say: string;
  stop: string;
  /** For a customer. */
  buy: string; write: string;
  /** For a rival: what to find out before acting, and what not to assume. */
  find: string; careful: string;
  /** For somebody who wants to work there. */
  ask: string; avoid: string;
  /** For somebody who only wants to understand. */
  wonder: string;
}
const AREA = '[your area]';
/** Two terms of a contract nobody regrets asking for. True for every company. */
const ANY: Play = {
  who: 'The person whose budget pays for what you offer.', say: `“What would have to change for ${AREA} to move up your list this year?”`, stop: 'nobody can say who decides, or by when.',
  buy: 'Ask if anything you buy will change this year.', write: 'What you pay, what you get for it, and who to call.',
  find: 'What its customers praise it for. The figures will not tell you.', careful: 'Do not read a plan into these figures. They say what happened, not what comes next.',
  ask: '“What is the most important thing for this team to get done this year?”', avoid: 'Do not offer a theory about the figures. Ask how the team sees them.', wonder: 'What would make this company change?',
};
/** Whether a fall is new is a count, not a guess. */
function fallen(k: Known): string {
  const f = falls(k);
  return !unlike(k) && k.sales!.period !== 'year' && f.of >= 5 && f.times === 1 ? 'Is this one bad quarter, or the start of a longer fall?' : 'What would have to change for sales to grow again?';
}
const PLAYS: Partial<Record<Diagnosis, (k: Known, facts: Fact[]) => Partial<Play>>> = {
  trouble: () => ({ who: 'Your usual contact. Offer help, not a product.', say: `“I read your filing. Does it change anything for ${AREA}?”`, stop: 'they are busy with the incident. Come back later.', buy: 'Ask what it means for your data, your orders and your money.', write: 'What they will tell you, and when.', find: 'What its customers were told.', careful: 'Do not use it in your marketing. It can happen to you.', ask: '“What does this change for the team I would join?”', avoid: 'Do not sign before you have read the filing.', wonder: 'What will this cost, and who pays?' }),
  new_owner: () => ({ who: 'Whoever approves new suppliers under the new owner.', say: `“Control of the company has changed. Who decides about ${AREA} now?”`, stop: 'nobody knows yet who decides.', buy: 'Ask if your contract stays as it is under the new owner.', write: 'That your terms hold after the change.', find: 'What else the new owner has.', careful: 'Do not assume that anything changes at once.', ask: '“Who does this team report to now?”', avoid: 'Do not rely on a promise from the time before.', wonder: 'What does the new owner want with it?' }),
  merger: () => ({ say: `“You have signed a merger agreement. Does it change anything for ${AREA}?”`, stop: 'they want to wait until the merger is settled.', buy: 'Ask if the merger changes your contact or your terms.', write: 'That your terms hold once the merger is completed.', find: 'What each of the parties sells to your customers.', careful: 'Do not treat it as done. The filing speaks of an agreement.', ask: '“What would the merger change for this team?”', avoid: 'Do not leave without knowing which of the companies you would work for.', wonder: 'What would each side get from it?' }),
  new_boss: (k) => ({ who: `${ANY.who} The chief executive is rarely the right first call.`, say: `“${k.boss!.does === 'comes' ? 'A new chief executive has been named' : 'Your chief executive is leaving'}. Does that change what ${AREA} has to deliver this year?”`, buy: 'Ask if your contact and your terms stay the same.', find: 'What the new chief executive did before.', careful: 'Do not expect a change of course before anybody has announced one.', ask: '“What does the change at the top mean for this team?”', avoid: 'Do not ask for opinions on the people involved.', wonder: 'What will the new chief executive keep, and what will change?' }),
  plan: () => ({ who: 'The head of the area you serve. Ask first if the plan touches it.', say: `“You have filed a restructuring plan. Is ${AREA} part of it?”`, stop: 'nobody can name an owner or a budget.', buy: 'Ask if the plan touches what you buy, or the people who support it.', write: 'How long what you rely on will be supported.', find: 'What the plan covers. Start with the filing.', careful: 'Do not guess at the reason for the plan. Read what the filing says.', ask: '“Does the plan change anything for this team?”', avoid: 'Do not accept before you know if the job is part of the plan.', wonder: 'What will this company stop doing, and who decides?' }),
  loss: (k) => ({ who: `${ANY.who} Finance may have to agree.`, say: `“What does ${AREA} have to prove this year to keep its budget?”`, buy: 'Ask if what you buy is still being developed.', ...(heavyLoss(k) ? { write: 'What happens to your money and your data if it stops the product.', find: 'How much cash it has, and how long that lasts.', avoid: 'Do not skip the question of how long the money lasts.' } : { find: 'What it spends most on, and if that is growing.' }), careful: 'One loss is no proof of trouble.', ask: '“How is this team’s budget decided?”', wonder: quietSeason(k) ? 'Is it a loss all year, or only in its quiet season?' : 'What would it take to make a profit?' }),
  shrink: (k) => ({ say: `“Is money for ${AREA} protected this year, or under review?”`, stop: 'the answer is “under review” and nobody can give you a date.', write: 'Notice before anything you rely on is dropped.', find: k.parts && splitFits(k) && partsLine(k.parts) ? 'Why the parts in the chart moved as they did.' : 'Which product or region the fall comes from.', careful: 'Do not assume that the difference went to you.', wonder: fallen(k) }),
  lag: (k) => ({ ...(k.peers && behind(k) && { find: 'Which of the others in its field grew most, and where.', careful: 'Do not assume it lost customers. Growing less is not the same.', wonder: 'What do the faster ones in its field do differently?' }) }),
  // Only where both grew can one of them keep up with the other.
  thin: (k) => (k.sales!.change >= 0.5 && (k.profit?.change ?? -1) > 0 ? { find: 'What kept its profit from growing as fast as its sales.', wonder: 'What would let profit grow as fast as sales?' } : { find: 'What held its profit back.', wonder: 'What held its profit back?' }),
  slow: () => ({ find: 'Where growth slowed: by product, by region or by customer.', wonder: 'Is this a pause, or its new pace?' }),
  grow: (k) => (k.deal?.moved ? { find: 'What the deal was, and what growth would be without it.', wonder: 'How much of the growth comes from the deal?' } : k.jump ? { find: 'What was different in the quarter when growth jumped.', wonder: 'What made growth jump, and will it last?' } : { find: 'What the growth comes from, and whether you see the same.', wonder: 'What is behind the growth, and will it last?' }),
  public_money: (k, facts) => {
    const top = facts.find((f) => f.rung === 3);
    const from = top?.names?.[0]?.name;
    return {
      who: `The person who manages ${top?.kind === 'grants' ? 'grants' : 'government contracts'} there, then the leader of the funded work.`, say: `“${from ? `${from} is paying for work here` : 'You have government money'}. Does that work need anything from ${AREA}, or is it covered?”`, stop: 'the funded work has nothing to do with what you offer.',
      buy: 'Ask if the government work affects the people or service you use.', find: (k.publicMove ?? 0) < 0 ? 'Which award ended, and who has that work now.' : 'The largest new award, and when it ends.', careful: 'Do not read this as its total business. It is only the public part.',
      ask: '“Is this job paid for by a grant or contract, and until when?”', avoid: 'Do not skip that question. The answer decides how long the job lasts.', wonder: 'What is the public paying for here?',
    };
  },
  record: (_k, facts) => {
    const top = facts.find((f) => f.rung);
    const there = top?.kind === 'staffing' ? (top.names ?? []).slice(0, 3).map((n) => n.name) : [];
    if (there.length) return { who: 'Whoever runs IT there. That is where these people were meant to work.', say: `“${list(there)} filed to place people with you. Is ${AREA} covered by them, or open?”`, stop: 'they buy this only through firms already on their list. Then ask one of those to bring you in.', find: `What ${there[0]} does there, and until when.`, careful: 'Filings show plans, not contracts.', ask: '“How much of this team works for outside firms?”', avoid: 'Do not assume all IT work goes to outside firms.', wonder: 'What does it keep in its own hands?' };
    const about = top?.kind === 'lobbying' ? 'what it asks the government for' : top?.kind === 'trials' ? 'its trials' : top?.kind === 'recalls' ? 'its recalls' : 'this';
    return { who: top?.kind === 'recalls' ? 'Whoever is responsible for quality.' : top?.kind === 'trials' ? 'Whoever runs clinical operations.' : 'The person whose work this touches.', say: `“I read about ${about}. Does that change anything in ${AREA}?”`, stop: 'it does not. Then leave it there.', buy: `Ask if ${about} affects what you buy.`, write: 'Only what the answer changes for you.', find: 'Whether money follows. Look for job adverts and announcements on the same subject.', careful: 'Do not treat this as a plan. It is a clue.', ask: `“How does ${about} touch this team?”`, avoid: 'Do not guess at its results. We have no figures for them here.', wonder: `Why does ${about} matter to it now?` };
  },
};

/** The day a message would go out, and why then. Results that come first are read first. */
export function contact(k: Known, now: number): { day: number; text: string } {
  const d = new Date(now);
  const year = d.getUTCMonth() === 11 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
  const holidays = (d.getUTCMonth() === 11 && d.getUTCDate() >= 20) || (d.getUTCMonth() === 0 && d.getUTCDate() <= 2);
  const from = holidays ? Date.UTC(year, 0, 4) : now;
  if (k.due && (k.due.at - from) / DAY <= 21) return { day: Math.max(from, k.due.at + DAY), text: `After the next results, around ${k.due.about}. Read them first, because they replace the figures here.` };
  // The week in which the job changes hands is no week to write to whoever has it.
  const starts = k.boss?.date ? Date.parse(k.boss.date) : 0;
  if (starts >= from && (starts - from) / DAY <= 7) return { day: starts + DAY, text: `After ${shortDay(starts)}, when the job of chief executive changes hands.` };
  const results = k.due ? ` The next results are due around ${k.due.about}.` : '';
  return holidays ? { day: from, text: `The first full week of January. Many offices are closed until then.${results}` } : k.due ? { day: now, text: `Now.${results}` } : { day: now, text: 'When you have a reason of your own. We found no date that forces one.' };
}

export function stepsFor(point: Point, k: Known, goal: Goal, now: number): Step[] {
  const play: Play = { ...ANY, ...PLAYS[point.id]?.(k, point.facts), ...(point.facts.some((f) => f.kind === 'flaws') && { buy: 'If you use a product listed here, check that you have its newest version.' }) };
  const row = (label: string, text: string): Step => ({ label, text });
  const due = k.due ? `Around ${k.due.about}, when new results come out.` : 'When new results come out.';
  const figures = k.sales || k.profit;
  switch (goal) {
    case 'sell': return [row('Talk to', play.who), row('When', contact(k, now).text), row('Say', play.say), row('Stop if', play.stop)];
    case 'buy': return [row('Check first', play.buy), row('Get in writing', play.write), row('Look again', figures ? due : 'In a month.')];
    case 'compete': return [row('Find out', play.find), row('Be careful', play.careful), row('Look again', figures ? `${due}${k.forecast ? ' Compare them with its own forecast for sales, further down.' : ''}` : 'In a month.')];
    case 'join': return [row('Ask', play.ask), row('Avoid', play.avoid), row('Read', 'The first link below, before you talk to them.')];
    default: return [row('The open question', play.wonder), row('What would change our view', triggerOf(point.id, k) ?? point.signs.at(-1)?.text ?? 'New figures, or a new filing.')];
  }
}
