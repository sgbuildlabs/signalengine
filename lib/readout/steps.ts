import type { Fact } from './brief';
import type { Goal } from './brief-copy';
import { triggerOf } from './exhibit';
import { against, ahead, behind, type Diagnosis, type Known, type Point } from './point';
import { DAY, grew, list, pct, shortDay } from './words';

/** What to do with the page. The facts are the same for every reader; only this part changes with why they are looking. */
export interface Step { label: string; text: string }

interface Play {
  /** Whose problem this is. A role, because a name needs a filing that says so. */
  who: string;
  /** One fact and one question, never a pitch. */
  say: string;
  stop: string;
  /** For a customer: what could change for them. */
  buy: string; write: string;
  /** For a rival: what to find out before acting, and what not to assume. */
  find: string; careful: string;
  /** For somebody who wants to work there. */
  ask: string; avoid: string;
  /** For somebody who only wants to understand. */
  wonder: string;
}
const AREA = '[your area]';

const PLAYS: Record<Diagnosis, (k: Known, facts: Fact[]) => Play> = {
  shrink_plan: (k) => {
    const cost = k.plan?.cost;
    const site = k.plan?.site;
    if (site) return {
      who: `Whoever is responsible for the ${site}, and only if your work touches it.`,
      say: `“You are closing the ${site}. Does any of its work move to ${AREA}?”`,
      stop: 'your contact has nothing to do with that site.',
      buy: `Ask if anything you buy comes from the ${site}.`, write: 'Where it will come from after the closure.',
      find: `Where the work of the ${site} goes.`, careful: 'One closure says little about the rest of the company.',
      ask: `“Does the closure of the ${site} change anything for this team?”`, avoid: 'Do not talk about it as a crisis of the whole company.',
      wonder: `Why the ${site}, and what replaces it?`,
    };
    const fall = k.sales ? ` and sales down ${pct(k.sales.change)}` : '';
    return {
      who: 'The head of the area you serve, then finance, which holds the savings target.',
      say: `“You have announced a plan${cost ? ` that costs ${cost}` : ' to restructure'}${fall ? `, with${fall.replace(' and', '')}` : ''}. Is ${AREA} part of the plan, or on hold because of it?”`,
      stop: 'nobody can name an owner or a budget. There is a plan, but not one for you.',
      buy: 'Ask whether your contacts, delivery dates or terms change under the plan.', write: `The same contact and service terms${k.plan?.until ? ` until the plan ends in ${k.plan.until}` : ' for the next 12 months'}.`,
      find: k.where ? `Who gained in ${k.where}, where ${k.whereSaid ? 'it says sales fell' : 'sales fell most'}.` : 'Which products and places it is pulling back from.', careful: 'Do not assume the lost sales went to you or to any one rival.',
      ask: '“How does the plan change what this team has to deliver this year?”', avoid: 'Do not open with the fall in sales. Before you accept, ask if the job is funded beyond the plan.',
      wonder: 'What will this company stop doing, and who decides?',
    };
  },
  shrink: (k) => ({
    who: k.where ? `Whoever is responsible for ${k.where}. That is where ${k.whereSaid ? 'it says sales fell' : 'sales fell most'}.` : 'The person whose budget pays for what you offer. Expect finance to join early.',
    say: `“Sales were down ${pct(k.sales!.change)} ${k.sales!.when}${behind(k) ? ', more than in the rest of your field' : ''}. Is money for ${AREA} protected this year, or under review?”`,
    stop: 'the answer is “under review” and nobody can give you a date.',
    buy: 'Ask if prices, stock or service levels will change while sales are down.', write: 'A fixed price and notice before anything you rely on is dropped.',
    find: k.where ? `What changed in ${k.where}, and who grew there.` : 'Which product or region the fall comes from. The quarterly report splits it.', careful: against(k) === 'field' && k.peers!.median < 0 ? 'Its field is down too, so this is not a sign of weakness against you.' : 'Do not assume you are the one who won those customers.',
    ask: '“What would have to happen this year for this team to call it a good one?”', avoid: 'Do not offer a diagnosis of the fall. Ask how the team sees it.',
    wonder: 'Is this a bad quarter, or a product people want less?',
  }),
  refocus: (k) => ({
    who: 'The head of an area that is getting more money, not one that is being cut.',
    say: `“You are cutting in some places while sales ${k.sales!.change >= 1 ? `grow ${pct(k.sales!.change)}` : 'hold up'}. Is ${AREA} getting more of the money this year, or less?”`,
    stop: 'your area is on the side that gets less.',
    buy: 'Ask if the product you use is one it is moving money into or out of.', write: 'How long the product you rely on will be supported.',
    find: 'What it is moving money into. That is where it plans to meet you next.', careful: k.sales!.change >= 1 ? 'Do not read the cuts as weakness. It is growing.' : 'Do not read the cuts as weakness. Sales are holding up.',
    ask: '“Is this team one the company is adding to?”', avoid: 'Do not treat the cuts as bad news before you know which side this team is on.',
    wonder: 'What is worth more to it now than a year ago?',
  }),
  recount: (k) => {
    const say = `“${k.like ? `${k.like.how === 'existing' ? 'At locations open a year or more' : k.like.words.replace(/^w/, 'W')}, your sales ${grew(k.like.change)}` : 'Your reported sales changed because the business did'}. What does that ${k.like && k.like.change < 1 ? 'mean for' : 'make possible in'} ${AREA} this year?”`;
    const reported = Math.abs(k.sales!.change) < 1 ? 'flat total' : k.sales!.change < 0 ? 'fall' : 'rise';
    const careful = k.like && k.like.change < 0 && k.sales!.change < 0 ? 'It is shrinking either way. Compare the figure that leaves the change out.' : k.sales!.change < 1 ? 'Do not tell customers it is shrinking. That is easy to prove wrong.' : 'Do not read the growth as customers won from you.';
    // Nothing was sold or bought. The company only shows a figure that leaves something out.
    if (!k.counted) {
      const out = k.like!.how === 'without' ? k.like!.words.replace(/^without /, '') : null;
      const better = k.like!.change > k.sales!.change;
      const rest = k.like!.change >= 1 ? 'grows' : null;
      // The total hides a weaker business.
      const beware = better ? careful : `Do not take the total at face value. It ${rest ? `grew only ${pct(k.like!.change)}` : grew(k.like!.change)} ${k.like!.words}.`;
      return {
        who: out && better && rest ? `Somebody on the side that grows, not the one that sells ${out}.` : out && !better ? `Somebody who answers for more than ${out}. ${rest ? 'The rest grows more slowly.' : 'The rest is not growing.'}` : 'The head of the area you serve. The reported number will not tell you how that area does.',
        say, stop: out && better && rest ? `your contact works on ${out}. Money is tighter there.` : out && !better ? `your contact works on ${out}. That part holds the total up.` : 'their own area is not one that grows.',
        buy: !better ? `The reported number looks better than the business did${out ? ` without ${out}` : ''}. Ask about service levels.` : out ? `Ask if you depend on ${out}. ${rest ? 'The rest is growing.' : 'That is where sales fell most.'}` : 'Do not expect a better price because the reported number looks weak.', write: 'Nothing new.',
        find: `Which parts ${rest ? 'grow' : 'do better'} ${k.like!.words}. The reported number will mislead you.`, careful: beware,
        ask: out ? `“Does this team work on ${out}, or on ${rest ? 'the products that grow' : 'the rest'}?”` : '“How is this team’s part of the business doing?”', avoid: `Do not lead with the reported ${reported}.`,
        wonder: out ? `How long will ${out} keep ${better ? 'pulling the total down' : 'holding the total up'}?` : 'Which number does the company steer by?',
      };
    }
    if (k.counted === 'week') return {
      who: 'The person you would have called anyway. An extra week changes nothing for them.', say, stop: 'you have no other reason to call.',
      buy: 'Nothing here gives you a reason to change anything.', write: 'Nothing new.', find: 'The change without the extra week. The results release often gives it.', careful,
      ask: '“How is this team’s part of the business doing?”', avoid: `Do not quote the reported ${reported}.`, wonder: 'How did it do in weeks that can be compared?',
    };
    return {
      who: k.counted === 'left' ? 'The person who runs what is left after the change, not the part that moved.' : 'Whoever runs the business it bought, or the team that has to absorb it.',
      say, stop: k.counted === 'left' ? 'your contact’s part of the business is the one that left.' : 'suppliers for both businesses are already chosen.',
      buy: 'Ask which company you now have a contract with, and who answers when something breaks.', write: 'That your terms carry over to whoever runs the part you buy from.',
      find: `How the business does ${k.like ? k.like.words : 'without the change'}. The reported number will mislead you.`, careful,
      ask: '“Which part of the business does this team belong to after the change?”', avoid: `Do not quote the reported ${reported}. People there know why it happened.`,
      wonder: 'What does the company look like once the change is a year old?',
    };
  },
  new_sites: (k) => ({
    who: 'Whoever is in charge of new openings, then operations.',
    say: `“Your growth comes from new locations, while the ones you have ${grew(k.like!.change)}. Is ${AREA} about opening more, or getting more from what you have?”`,
    stop: 'openings are slowing and your offer depends on them.',
    buy: 'Ask if support will keep up while it opens new locations.', write: 'Service levels for the locations you use today.',
    find: 'Which places it opens in next, and which of yours are near them.', careful: 'Do not fear the total. At existing locations it is hardly growing.',
    ask: '“Does this team work on new locations or on the ones already open?”', avoid: 'Do not praise the headline growth. Ask about existing locations.',
    wonder: 'What happens to growth when it runs out of places to open?',
  }),
  thin: (k) => ({
    who: 'Operations or finance. They see which costs grew.',
    say: `“Sales are ${k.sales!.change < 1 ? 'flat' : `up ${pct(k.sales!.change)}`}${k.kept !== 'less' ? `${k.sales!.change < 1 ? ' and' : ', and'} costs are up ${pct(k.costs!)}` : k.sales!.change < 1 ? ' and profit is down' : ', but profit is not keeping up'}. Which cost in ${AREA} would you most like to stop growing?”`,
    stop: 'your offer adds cost before it saves any.',
    buy: 'Ask now what it plans to charge at your next renewal.', write: 'A cap on increases before the current term ends.',
    find: 'Whether it is giving up margin to win customers, or just paying more for supplies.', careful: 'Do not start a price fight before you know which one it is.',
    ask: '“Where is the company watching costs most closely?”', avoid: 'Do not sell yourself only on growth. Bring an example of getting more from less.',
    wonder: 'Is it buying growth, or has its business become more expensive to run?',
  }),
  grow: (k) => k.kept === 'more' && k.sales!.change < 5 ? ({
    who: 'The finance lead, or whoever decides where the extra profit goes.',
    say: `“You keep more of each dollar than a year ago. Does ${AREA} get any of it this year?”`,
    stop: 'the extra profit is already promised to shareholders.',
    buy: 'Ask for a better price. It earns more on each sale than a year ago.', write: 'Price, for as long as you can get it.',
    find: 'Whether it raised prices or cut cost.', careful: 'Higher profit can fund a price cut if you attack.',
    ask: '“What did the company do to become more profitable?”', avoid: 'Do not assume fast growth. Sales are up only a little.',
    wonder: 'Did it raise prices, or cut cost?',
  }) : ({
    who: 'The head of the team that has to keep up with the growth.',
    say: `“Sales are up ${pct(k.sales!.change)}${ahead(k) ? ', ahead of your field' : ''}${k.cause ? `, and you credit ${k.cause}` : ''}. What is that making harder in ${AREA}?”`,
    stop: 'the answer is “nothing”. There is no problem to solve yet.',
    buy: k.traffic && k.traffic.visits < 0.5 ? 'Ask what it plans to do with prices. People come no more often than before.' : 'Ask if you will still get the same attention as it takes on more customers.', write: 'Response times and a named contact.',
    find: k.cause ? `Whether you see the same: it credits ${k.cause}.` : 'Which customers the growth comes from, and whether any of them were yours.', careful: against(k) === 'field' ? 'Its field is growing as fast, so it may not be taking anyone’s customers.' : k.traffic ? (k.traffic.visits >= 0.5 ? 'Do not copy it before you know what brings people in.' : 'Do not copy it before you know if people buy more or only pay more.') : 'Do not copy it before you know if growth comes from price or from new customers.',
    ask: '“Which part of the growth does this team have to deliver?”', avoid: 'Do not just praise the numbers. Ask what they make harder.',
    wonder: k.cause ? `How long can ${k.cause} carry the growth?` : k.traffic ? (k.traffic.visits >= 0.5 ? 'Will the new visitors stay when offers end?' : 'Do people buy more, or only pay more?') : 'More customers, or higher prices?',
  }),
  lag: (k) => ({
    who: 'Whoever is responsible for sales in the part of the business you serve.',
    say: `“The middle company in your field grew ${pct(k.peers!.median)}, and you ${Math.abs(k.sales!.change) < 1 ? 'stood still' : `${grew(k.sales!.change)}`}. Is ${AREA} part of closing that gap?”`,
    stop: 'they see no gap. Then it is not a problem anyone there is paid to solve.',
    buy: 'Ask whether delivery dates or terms will change. Its field is growing faster.', write: 'Delivery dates and service, for the whole term.',
    find: 'Where the faster ones grow, and whether it sells there.', careful: 'Do not assume its customers went to you or to anyone else. The figures do not say.',
    ask: '“What does this team expect to change in the next 12 months?”', avoid: 'Do not lead with the comparison. Ask first how they see the market.',
    wonder: 'Are the faster ones in a better part of the market, or doing something it is not?',
  }),
  new_boss: (k) => ({
    who: k.boss?.from ? `The current ${k.boss.role} until ${k.boss.from}. After that, the new one’s team.` : k.boss?.pending ? `The team of the current ${k.boss.role}. Ask when the handover is; we could not read the date.` : `Someone who reports to the new ${k.boss?.role}.`,
    say: `“With a change of ${k.boss?.role}${k.boss?.from ? ` planned for ${k.boss.from}` : ''}, is ${AREA} something to settle now or to bring to the new person?”`,
    stop: 'you are told to wait. Ask for a date, and come back then.',
    buy: 'Ask if promises made to you still stand under the new person.', write: 'Anything you were only told. New people keep what is on paper.',
    find: `What the new ${k.boss?.role} did in the last job. It is the best clue to what comes next.`, careful: 'Do not expect a new direction right away.',
    ask: k.boss?.from || k.boss?.pending ? `“What should this team finish before the new ${k.boss.role} starts?”` : `“What has the new ${k.boss?.role} asked this team for so far?”`, avoid: 'Do not ask why the last one left.',
    wonder: 'What will the new person stop?',
  }),
  deal: () => ({
    who: 'Whoever is responsible for joining or separating the two businesses.',
    say: `“You have just closed a deal. Does ${AREA} have to be joined up or separated this year, and who is doing it?”`,
    stop: 'the choice between the two companies’ suppliers is already made.',
    buy: 'Ask who your contract is with after the deal.', write: 'That price and service carry over.',
    find: 'What it can offer now that it could not before.', careful: 'Do not expect a joint offer soon. Look for customers who are unsure in the meantime.',
    ask: '“How will this team be put together after the deal?”', avoid: 'Do not assume the job looks the same in a year. Ask.',
    wonder: 'What can it do now that it could not do before?',
  }),
  loss: () => ({
    who: 'Finance first. When a company loses money, it has the last word.',
    say: `“You have said you want to get back to profit. Does ${AREA} have to pay for itself this year?”`,
    stop: 'your offer takes more than a year to pay back.',
    buy: 'Check that it can keep supplying you. Read what its report says about cash.', write: 'What happens to your data, stock or deposit if it stops.',
    find: 'Which customers or prices are costing it money. It may let them go.', careful: 'Do not match its prices. They may be losing it money.',
    ask: '“How is this team funded for the next 12 months?”', avoid: 'Do not leave the money question for later. It is fair to ask.',
    wonder: 'What has to go right for it to make money, and by when?',
  }),
  trouble: () => ({
    who: 'Nobody yet, unless you help with exactly this problem. Then the person in charge of fixing it.',
    say: `“I know this is a hard moment. Is there anything in ${AREA} that has to keep running while you deal with it?”`,
    stop: 'you would be asking them to look away from the problem. Come back in 90 days.',
    buy: 'Find out today if your orders, data or payments are affected.', write: 'What they will do, by when, and who tells you.',
    find: 'What its customers are being told.', careful: 'Do not use this against it in public.',
    ask: '“What does this change for the team, and for how long?”', avoid: 'Do not accept an offer before you have an answer.',
    wonder: 'What did it know, and when?',
  }),
  new_owner: () => ({
    who: 'Your contact there, then whoever the new owner has put in charge.',
    say: `“With a new owner, who decides about ${AREA} from now on?”`,
    stop: 'the new owner already has its own supplier for this.',
    buy: 'Ask if your terms carry over to the new owner.', write: 'That they do.',
    find: 'What the new owner did with the last company it bought.', careful: 'Do not expect the old habits on price.',
    ask: '“What does the new owner want from this team?”', avoid: 'Do not assume the job survives the first review. Ask.',
    wonder: 'What did the new owner pay for?',
  }),
  steady: () => ({
    who: 'The person you would have called anyway. Nothing here changes that.',
    say: `“What would have to change for ${AREA} to move up your list this year?”`,
    stop: 'you have no reason of your own to call. The page does not give you one.',
    buy: 'Nothing here gives you a reason to change anything.', write: 'Nothing new.',
    find: 'What its customers praise it for. The figures will not tell you.', careful: 'Do not read calm figures as a lack of plans.',
    ask: '“What is the most important thing for this team to get done this year?”', avoid: 'Do not make up a crisis to sound informed.',
    wonder: 'What would make this company change?',
  }),
  public_money: (k, facts) => {
    const top = facts.find((f) => f.rung === 3);
    const from = top?.names?.[0]?.name;
    return {
      who: `The person who manages ${top?.kind === 'grants' ? 'grants' : 'government contracts'} there, then the leader of the funded work.`,
      say: `“${from ? `${from} is paying for work here` : 'You have government money'}${(k.publicMove ?? 0) <= -5 ? ', but less than a year ago' : ''}. Does that work need anything from ${AREA}, or is it covered?”`,
      stop: 'the funded work has nothing to do with what you offer.',
      buy: 'Ask if the government work affects the people or service you use.', write: 'Nothing new.',
      find: (k.publicMove ?? 0) < 0 ? 'Which award ended, and who has that work now.' : 'The largest new award. Check when it ends and whether you could have bid.', careful: 'Do not read this as its total business. It is only the public part.',
      ask: '“Is this job paid for by a grant or contract, and until when?”', avoid: 'Do not skip that question. The answer decides how long the job lasts.',
      wonder: 'What is the public paying for here?',
    };
  },
  record: (_k, facts) => {
    const top = facts.find((f) => f.rung);
    if (top?.kind === 'staffing') {
      const there = (top.names ?? []).slice(0, 3).map((n) => n.name);
      return {
        who: 'Whoever runs IT there. That is where these people were meant to work.',
        say: `“${list(there)} filed to place people with you. Is ${AREA} covered by them, or open?”`,
        stop: 'they buy this only through firms already on their list. Then ask one of those to bring you in.',
        buy: 'Nothing here gives you a reason to change anything.', write: 'Nothing new.',
        find: `What ${there[0]} does there, and until when.`, careful: 'Filings show plans, not contracts.',
        ask: '“How much of this team works for outside firms?”', avoid: 'Do not assume all IT work goes to outside firms.',
        wonder: 'What does it keep in its own hands?',
      };
    }
    const about = top?.kind === 'lobbying' ? 'what it asks the government for' : top?.kind === 'trials' ? 'its trials' : top?.kind === 'recalls' ? 'its recalls' : 'this';
    return {
      who: top?.kind === 'lobbying' ? 'Your usual contact. Ask if the subject touches their work.' : top?.kind === 'recalls' ? 'Whoever is responsible for quality.' : top?.kind === 'trials' ? 'Whoever runs clinical operations.' : 'The person whose work this touches.',
      say: top?.words?.[0] ? `“I saw ‘${top.words[0]}’ in your public filings. Does that change anything in ${AREA}?”` : `“I read about ${about}. Does that change anything in ${AREA}?”`,
      stop: 'it does not. Then this page gives you no reason to call.',
      buy: `Ask if ${about} affects what you buy.`, write: 'Only what the answer changes for you.',
      find: 'Whether money follows. Look for job adverts and announcements on the same subject.', careful: 'Do not treat this as a plan. It is a clue.',
      ask: `“How does ${about} touch this team?”`, avoid: 'Do not guess at its results. We could not find them here, so check its own site first.',
      wonder: `Why does ${about} matter to it now?`,
    };
  },
};

/** Facts are fresh for about a month. After that, the next results are a better reason to write. */
function when(k: Known, now: number): string {
  const d = new Date(now);
  const year = d.getUTCMonth() === 11 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
  const holidays = (d.getUTCMonth() === 11 && d.getUTCDate() >= 20) || (d.getUTCMonth() === 0 && d.getUTCDate() <= 2);
  // Judged from the day the message would go out, so the advice does not turn around within a week.
  const from = holidays ? Date.UTC(year, 0, 4) : now;
  if (k.next && (Date.parse(k.next) - from) / DAY <= 21) return `After the next results, around ${shortDay(k.next)}. What you say before could be out of date by then.`;
  if (holidays) return `The first full week of January. Many offices are closed until then.${k.next ? ` The next results are due around ${shortDay(k.next)}.` : ''}`;
  if (k.next) return `Now. New results come around ${shortDay(k.next)}, and they can change the answer.`;
  return 'When you have a reason of your own. We found no date that forces one.';
}

export function stepsFor(point: Point, k: Known, goal: Goal, now: number): Step[] {
  const p = PLAYS[point.id](k, point.facts);
  const row = (label: string, text: string): Step => ({ label, text });
  switch (goal) {
    case 'sell': return [row('Talk to', p.who), row('When', when(k, now)), row('Say', p.say), row('Stop if', p.stop)];
    case 'buy': return [row('Check first', p.buy), row('Get in writing', p.write), row('Look again', k.next ? `Around ${shortDay(k.next)}, when new results come out.` : 'Before your next renewal.')];
    case 'compete': return [row('Find out', p.find), row('Be careful', p.careful), row('Look again', point.signs[0]?.text ?? 'In a month.')];
    case 'join': return [row('Ask', p.ask), row('Avoid', p.avoid), row('Read', 'The first link below, before you talk to them.')];
    default: return [row('The open question', p.wonder), row('What would change our view', triggerOf(point.id, k) ?? point.signs.at(-1)?.text ?? point.signs[0].text)];
  }
}
