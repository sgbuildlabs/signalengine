import type { Fact } from './brief';
import type { Goal } from './brief-copy';
import { ahead, behind, broken, boughtSince, type Ctx, falling, lossKind, market, moreOrders, mostlyBought, moreVisits, quiet, sharp, splitFits } from './claims';
import { triggerOf } from './exhibit';
import { leadPart, lowPart, topPart } from './explain';
import { aLoss, below, type Boss, type Diagnosis, elsewhere, type Known, lastDay, LOSS_OPEN, mover, partsShown, type Point, type Result, resultWords, subject, type Trade } from './point';
import { DAY, grew, list, midSentence, money, pct, shortDay } from './words';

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
/** "your sales were flat", where a company "was". */
const did = (v: number) => grew(v).replace('was flat', 'were flat');
/** What its customers pay and sign, what growth can come from, and what is open about it. */
interface Terms { change: string; write: string; from: string; open: string }
const PLAIN: Terms = { change: 'prices or terms', write: 'Prices, terms and a named contact.', from: 'What the growth comes from, and whether you see the same.', open: 'What is behind the growth, and will it last?' };
const TERMS: Record<Trade, Terms> = {
  money: { change: 'fees, rates or terms', write: 'Fees, rates, and how long they hold.', from: 'Which services and customers the growth comes from.', open: 'New customers, higher fees and rates, or rising markets?' },
  rent: { change: 'rents or lease terms', write: 'The rent, every planned increase, and how the lease ends.', from: 'Which properties and tenants the growth comes from.', open: 'New properties, or higher rents?' },
  power: { change: 'your rate', write: 'Which rate you are on, and what can change it.', from: 'Which places and customers the growth comes from.', open: 'Is more used, or are rates higher?' },
  ground: { change: 'prices or terms', write: 'Price, quantity and dates, for the whole term.', from: 'Whether it sold more, or only at a higher market price.', open: 'Did it sell more, or did the market price rise?' },
  goods: { change: 'prices or delivery times', write: 'Prices, delivery dates and a named contact.', from: 'Which products and customers the growth comes from.', open: 'More customers, or higher prices?' },
  shop: { change: 'prices or offers', write: 'Its rules on returns, refunds and changes.', from: 'Which products and customers the growth comes from.', open: 'More customers, or higher prices?' },
  other: { change: 'prices or terms', write: 'Prices, response times and a named contact.', from: 'Which products and customers the growth comes from.', open: 'More customers, or higher prices?' },
};
/** A trade nobody has on record gets the words that fit all of them. */
const termsOf = (k: Known): Terms => (k.trade ? TERMS[k.trade] : PLAIN);
/** Most customers of a network can neither leave nor bargain. What they pay is approved, and that is public. */
const POWER: Partial<Play> = { buy: 'Check if a rate change has been filed where you are, and from when it applies.', write: TERMS.power.write };
/** Nobody bargains with a shop, a restaurant or an airline, or signs with it. */
const SHOP: Partial<Play> = { buy: 'Compare its prices and offers with others.', write: TERMS.shop.write };
/** True for every company, so it stands in wherever a line of its own has no support. */
const any = (k: Known): Play => ({
  who: 'The person whose budget pays for what you offer.',
  say: `“What would have to change for ${AREA} to move up your list this year?”`,
  stop: 'nobody can say who decides, or by when.',
  buy: `Ask if ${termsOf(k).change} will change this year.`, write: termsOf(k).write,
  find: 'What its customers praise it for. The figures will not tell you.', careful: 'Do not read a plan into these figures. They say what happened, not what comes next.',
  ask: '“What is the most important thing for this team to get done this year?”', avoid: 'Do not offer a theory about the figures. Ask how the team sees them.',
  wonder: 'What would make this company change?',
});
const PROFIT = { operating_profit: 'Operating profit', pretax_profit: 'Profit before tax', net_result: 'Net profit' } as const;
const upOrDown = (k: Known) => (Math.abs(k.sales!.change) < 1 ? 'flat' : `${k.sales!.change < 0 ? 'down' : 'up'} ${pct(k.sales!.change)}`);
/** "Sales are up 6%", and with the year or quarter when that is not the last one. */
const salesAre = (k: Known) => (k.sales!.when === 'last quarter' ? `Revenue is ${upOrDown(k)}` : `Revenue was ${upOrDown(k)} ${k.sales!.when}`);
/** The same for the profit that moved, "operating profit fell 21%". */
const profitWords = (k: Known, first: Result | null = k.profit) => {
  const p = [first, k.profit, k.net].find((x) => x && (x.change !== null || x.value < 0 !== x.prior < 0));
  return !p || (p.clean && !p.over) ? null : !p.over && p.change !== null && p.change < -95 ? `almost all of the ${PROFIT[p.kind].toLowerCase()} is gone` : resultWords(p).replace(/^it made/, 'you made');
};

const PLAYS: Record<Diagnosis, (k: Known, facts: Fact[]) => Partial<Play>> = {
  shrink_plan: (k) => {
    const cost = k.plan?.cost;
    const site = k.plan?.site;
    if (site) return {
      who: `Whoever is responsible for the ${site}, and only if your work touches it.`,
      say: `“You are ${k.plan!.act} the ${site}. Does any of its work move to ${AREA}?”`,
      stop: 'your contact has nothing to do with that site.',
      buy: `Ask if anything you buy comes from the ${site}.`, write: 'Where it will come from afterwards.',
      find: `Where the work of the ${site} goes.`, careful: 'One site says little about the rest of the company.',
      ask: `“Does the end of work at the ${site} change anything for this team?”`, avoid: 'Do not talk about it as a crisis of the whole company.',
      wonder: `Why the ${site}, and what replaces it?`,
    };
    return {
      who: 'The head of the area you serve, then finance.',
      say: `“You have announced a plan${cost ? ` that costs ${cost}` : ' to restructure'}${k.sales ? `, with revenue ${upOrDown(k)}` : ''}. Is ${AREA} part of the plan, or on hold because of it?”`,
      stop: 'nobody can name an owner or a budget. There is a plan, but not one for you.',
      buy: 'Ask whether your contacts, terms or the service you get change under the plan.', write: `The same contact and service terms${k.plan?.until && (lastDay(k.plan.until)?.to ?? Infinity) - Date.parse(k.sales?.date ?? '') < 550 * DAY ? ` until the plan ends in ${k.plan.until}` : ' for the next 12 months'}.`,
      find: k.where ? `Who gained in ${k.where}, where ${k.whereSaid ? 'it says sales fell' : 'sales fell most'}.` : 'Which products and places it is pulling back from.', careful: 'Do not assume the lost sales went to you or to any one rival.',
      ask: '“How does the plan change what this team has to deliver this year?”', avoid: 'Do not open with the plan. Before you accept, ask if the job is funded beyond it.',
      wonder: 'What will this company stop doing, and who decides?',
    };
  },
  shrink: (k) => ({
    who: k.where ? `Whoever is responsible for ${k.where}. That is where ${k.whereSaid ? 'it says sales fell' : 'sales fell most'}.` : 'The person whose budget pays for what you offer. Finance may join early.',
    say: `“Revenue was down ${pct(k.sales!.change)} ${k.sales!.when}${!behind(k) ? '' : k.peers!.median > 0 ? `, while the middle company in your field grew ${pct(k.peers!.median)}` : ', more than at the middle company in your field'}. Is money for ${AREA} protected this year, or under review?”`,
    stop: 'the answer is “under review” and nobody can give you a date.',
    buy: `Ask if ${termsOf(k).change} will change while revenue is down.`, write: 'A fixed price and notice before anything you rely on is dropped.',
    find: k.smaller ? 'How sales did without the closed or sold parts.' : k.where ? `What changed in ${k.where}, and who grew there.` : 'Which product or region the fall comes from.', careful: k.trade === 'money' ? 'Do not assume its customers went to you. The figure can include gains and losses on investments.' : 'Do not assume you are the one who won those sales.',
    ask: '“What would have to happen this year for this team to call it a good one?”', avoid: 'Do not offer a diagnosis of the fall. Ask how the team sees it.',
    wonder: k.smaller ? 'How much of the fall is left without the closures and sales of businesses?' : market(k) ? 'Will it recover with its field, or later?' : falling(k) ? 'What would have to change for sales to grow again?' : k.trade === 'money' ? 'Was it the business itself, or other items such as investments?' : 'Is this one bad quarter, or the start of a longer fall?',
  }),
  refocus: (k) => {
    const moves = !!k.plan?.moves;
    return {
      who: `The head of the area you serve. Ask first ${moves ? 'which side of the cuts it is on' : 'if the cuts touch it'}.`,
      say: `“You are cutting in some places while revenue is ${upOrDown(k)}. ${moves ? `Is ${AREA} getting more of the money this year, or less?` : `Do the cuts touch ${AREA}?`}”`,
      stop: moves ? 'your area is on the side that gets less.' : 'your area is one of those being cut.',
      buy: 'Ask if the cuts touch the product you use, or the people who support it.', write: 'How long the product you rely on will be supported.',
      find: moves ? 'What it is moving money into.' : 'Whether it saves this money or spends it somewhere else.',
      careful: k.sales!.change >= 1 && (k.like?.change ?? 1) > 0 && !k.slowing ? `Do not assume that sales are falling. They are ${upOrDown(k)}.` : 'Do not guess at the reason for the cuts. Read what the filing says.',
      ask: moves ? '“Is this team one the company is adding to?”' : '“Do the cuts change anything for this team?”', avoid: 'Do not treat the cuts as bad news before you know if they touch this team.',
      wonder: moves ? 'What is worth more to it now than a year ago?' : 'Is it saving this money, or moving it to something else?',
    };
  },
  merger: (k) => {
    const { name, signed } = k.merger!;
    const other = name ?? 'another company';
    return {
      who: signed ? 'Your usual contact. Ask first if the merger touches the area you serve.' : 'Whoever is responsible for joining the two companies.',
      say: signed ? `“You signed a merger agreement${name ? ` with ${other}` : ''}. Does that change anything for ${AREA}?”` : `“You have a plan for combining with ${other}. Is ${AREA} part of that work?”`,
      stop: signed ? 'they say it has nothing to do with their area.' : 'the choice between the two companies’ suppliers is already made.',
      buy: 'Ask if the merger changes who your contract or your contact is with.', write: 'That price and service carry over.',
      find: 'Which products, sites and suppliers the two companies would both have.', careful: signed ? 'Do not treat the merger as done. The filing says it is agreed.' : 'Do not read this as cuts for lack of sales. The filing ties it to a merger.',
      ask: '“What does the merger change for this team, and when?”', avoid: 'Do not guess which teams will change.',
      wonder: 'What will the two companies do together that they could not do apart?',
    };
  },
  recount: (k) => {
    const drop = sharp(k);
    const fell = drop && drop.value < drop.prior && !drop.clean ? `, ${(k.like?.change ?? 1) < 0 ? 'and' : 'but'} ${resultWords(drop).replace(/^it made/, 'you made').replace(/, against .*/, '')}` : '';
    const own = k.like?.words.replace(' its own ', ' your own ');
    const say = `“${own ? `${own[0].toUpperCase()}${own.slice(1)}, your sales ${did(k.like!.change)}` : 'Your reported sales changed because the business did'}${fell}. What does that ${fell || (k.like && k.like.change < 1) ? 'mean for' : 'make possible in'} ${AREA} this year?”`;
    const reported = Math.abs(k.sales!.change) < 1 ? 'flat total' : k.sales!.change < 0 ? 'fall' : 'rise';
    const careful = k.like && k.like.change < 0 && k.sales!.change < 0 ? 'It is shrinking either way. Compare the figure that leaves the change out.' : k.sales!.change < 1 ? 'Do not tell customers it is shrinking on the total alone.' : 'Do not read the growth as customers won from you.';
    const common = { say, careful, ask: '“How is this team’s part of the business doing?”', avoid: `Do not quote the reported ${reported} on its own.` };
    if (k.counted === 'week') {
      const move = k.like && (Math.abs(k.like.change) < 1 ? 'sales that stood still per day' : `the ${pct(k.like.change)} ${k.like.change < 0 ? 'fall' : 'growth'} per day`);
      return { ...common, find: move ? `What is behind ${move}.` : 'How sales did per day.', careful: 'Do not compare the two totals. The quarters had different lengths.', wonder: move ? `What is behind ${move}?` : 'How did sales do per day?' };
    }
    // Nothing was sold or bought. The company only shows a figure that leaves something out.
    if (k.like?.words.startsWith('counting') && !k.counted) return { ...common, find: 'What its other revenue was a year ago, and whether it comes back.', wonder: 'What was its other revenue a year ago, and does it come back?' };
    if (elsewhere(k)) return {
      ...common, careful: `Do not take the total at face value. It ${k.like!.change >= 1 ? `grew only ${pct(k.like!.change)}` : grew(k.like!.change)} ${k.like!.words}.`,
      who: 'The head of the area you serve. The reported number will not tell you how that area does.', stop: 'their own area is not one that grows.',
      buy: 'Ask if service will stay the same where you use it today.',
      find: k.reason ? 'How much of the growth each reason it gives brought.' : 'Where the rest of the growth comes from.', wonder: k.reason ? 'How much of the growth did each reason it gives bring?' : 'Where does the rest of the growth come from?',
    };
    if (!k.counted) {
      const out = k.like!.how === 'without' ? k.like!.words.replace(/^without | and other items$/g, '') : null;
      const better = k.like!.change > k.sales!.change;
      const rest = k.like!.change >= 1 ? 'grows' : null;
      return {
        ...common,
        who: out && better && rest ? `Somebody on the side that grows, not the one that sells ${out}.` : out && !better ? `Somebody who answers for more than ${out}. ${rest ? 'The rest grows more slowly.' : k.like!.change < 0 ? 'The rest is shrinking.' : 'The rest hardly grew.'}` : 'The head of the area you serve. The reported number will not tell you how that area does.',
        stop: out && better && rest ? `your contact works on ${out}.` : out && !better ? `your contact works on ${out}. That part holds the total up.` : 'their own area is not one that grows.',
        buy: !better ? `The reported number looks better than the business did${out ? ` without ${out}` : ''}. Ask about service levels.` : out ? `Ask if you depend on ${out}. That part pulls the total down.` : 'Do not expect a better price because the reported number looks weak.',
        find: `Which parts ${rest ? 'grow' : 'do better'} ${k.like!.words}. The reported number will mislead you.`, careful: better ? careful : `Do not take the total at face value. It ${rest ? `grew only ${pct(k.like!.change)}` : grew(k.like!.change)} ${k.like!.words}.`,
        ask: out ? `“Does this team work on ${out}, or on the rest?”` : common.ask,
        wonder: out ? `How long will ${out} keep ${better ? 'pulling the total down' : 'holding the total up'}?` : 'Which number does the company steer by?',
      };
    }
    const it = k.deal?.name ?? (k.counted === 'left' ? 'the part that left' : 'the business it bought');
    return {
      ...common,
      who: k.counted === 'left' ? 'The person who runs what is left after the change, not the part that moved.' : `Whoever runs ${it}, or the team that has to absorb it.`,
      stop: k.counted === 'left' ? 'your contact’s part of the business is the one that left.' : 'suppliers for both businesses are already chosen.',
      buy: `If you buy from ${it}, ask which company your contract is with now.`, write: 'That your terms carry over, if your part of the business moved.',
      find: `How the business does ${k.like ? k.like.words : 'without the change'}. The reported number will mislead you.`,
      ask: '“Which part of the business does this team belong to after the change?”', avoid: `Do not quote the reported ${reported}. People there know why it happened.`,
      wonder: 'What does the company look like once the change is a year old?',
    };
  },
  new_sites: (k) => ({
    who: 'Whoever is in charge of new openings, then operations.',
    say: `“Most of your growth comes from new locations. At the ones you had, sales ${did(k.like!.change)}. Is ${AREA} about opening more, or getting more from what you have?”`,
    stop: 'openings are slowing and your offer depends on them.',
    buy: 'Ask if support will keep up while it opens new locations.', write: 'Service levels for the locations you use today.',
    find: 'Which places it opens in next, and which of yours are near them.', careful: `Look past the total. At existing locations sales ${did(k.like!.change)}.`,
    ask: '“Does this team work on new locations or on the ones already open?”', avoid: 'Do not praise the headline growth. Ask about existing locations.',
    wonder: 'What happens to growth when it runs out of places to open?',
  }),
  thin: (k) => {
    const p = profitWords(k);
    const known = k.profitWhy?.down || k.costWhy;
    const cost = !known && k.cost ? midSentence(k.cost.name) : null;
    const fact = `${salesAre(k)}${k.costs !== null && k.kept !== 'less' ? ` and costs are up ${pct(k.costs)}` : p ? `, and ${p}` : ', but profit is not keeping up'}`;
    const label = k.profit ? PROFIT[k.profit.kind].toLowerCase() : 'profit';
    const fell = !!k.profit && k.profit.value < k.profit.prior;
    const bare = k.profit?.clean ? ' without the one-time gain' : '';
    const open = fell ? `Why did ${label} fall${bare}?` : `What kept ${label} from growing with sales?`;
    // Nothing on record says that running costs did it, so nothing here speaks of budgets.
    if (!known && !cost && k.costs === null) return {
      who: 'Finance, or whoever runs the area you serve.',
      say: `“${fact}. Does that touch ${AREA}, or not at all?”`, stop: 'they say it has nothing to do with their area.',
      buy: `Ask if ${termsOf(k).change} will change this year.`, write: termsOf(k).write,
      find: `${fell ? `Why ${label} fell${bare}` : `What kept ${label} from growing with sales`}. We could not read it.`,
      ask: `“${open}”`,
      wonder: k.profit?.kind === 'pretax_profit' ? 'Was it the business itself, or other items such as investments?' : open,
    };
    return {
      who: 'Finance, or whoever runs the area you serve.',
      say: `“${fact}. What does that change for ${AREA}?”`,
      stop: 'your offer adds cost before it saves any.',
      buy: `Ask if ${termsOf(k).change} will change this year.`, write: termsOf(k).write,
      find: cost ? `Why ${cost} takes a larger share of sales, and if that stays.` : 'Whether the reason it gives hits you too.', careful: 'Do not take this as a price cut to win customers. The figures do not say so.',
      // A pension item or a charge is not a matter of watching costs.
      ask: k.profitWhy?.down ? `“Does the lower ${k.profitWhy.what} change anything for this team?”` : '“Where is the company watching costs most closely?”', avoid: 'Do not sell yourself only on growth. Bring an example of getting more from less.',
      wonder: cost ? `Why did ${cost} rise faster than sales?` : 'Is the reason it gives here to stay?',
      // An item of its pension accounts says nothing about budgets or prices.
      ...(k.profitWhy?.down && /\bFAS\/CAS\b|\bpension\b/i.test(k.profitWhy.text) && { stop: 'they say it has nothing to do with their area.', find: 'How profit did without the pension item.', avoid: any(k).avoid }),
    };
  },
  profit: (k) => {
    const up = k.kept === 'more' || ((k.profit?.value ?? k.net?.value ?? 0) > (k.profit?.prior ?? k.net?.prior ?? 0));
    const after = below(k) ? PROFIT[k.profit!.kind].toLowerCase() : null;
    const p = profitWords(k, k.kept || after ? k.profit : mover(k));
    const cost = k.cost && midSentence(k.cost.name);
    return {
      who: 'The finance lead, or whoever decides on spending in the area you serve.',
      say: `“Your revenue was ${upOrDown(k)}${k.sales!.when === 'last quarter' ? '' : ` ${k.sales!.when}`}${p ? `, and ${p}` : k.kept === 'more' ? ', and you keep more of each dollar than a year ago' : ''}. What does that change for ${AREA}?”`,
      stop: 'the money is already promised elsewhere.',
      buy: up && k.kept === 'more' ? 'Ask for a better price. It keeps more of each sale than a year ago.' : `Ask if ${termsOf(k).change} will change this year.`, write: termsOf(k).write,
      find: k.profitWhy ? 'Whether the reason it gives will last.' : after ? `What moved net profit, when ${after} moved far less.` : cost ? `Why ${cost} takes a ${k.cost!.now > k.cost!.before ? 'larger' : 'smaller'} share of sales, and if that stays.` : 'What moved its profit: prices, volume or costs.', careful: 'Do not read it as strength or weakness before you know what moved it.',
      ask: `“What changed that moved ${PROFIT[subject(k)?.kind ?? 'operating_profit'].toLowerCase()} this much?”`,
      wonder: k.profitWhy?.once ? 'What does profit look like without the amounts that came once?' : k.profitWhy ? (/,| and /.test(k.profitWhy.text) ? 'Which of the reasons it gives will last?' : 'Will the reason it gives last?') : after ? `What lies between ${after} and net profit this time?` : cost ? `Will ${cost} stay at this share of sales?` : 'What made profit move so much more than sales?',
    };
  },
  slow: (k) => { const low = splitFits(k) ? lowPart(k.parts) : null; return {
    who: 'The head of the team that has to bring in the growth.',
    say: `“Your growth went from ${pct(k.slowing!.from)} to ${pct(k.sales!.change)}. Is ${AREA} part of getting it back, or is it being cut?”`,
    stop: 'new spending is frozen and nobody can give you a date.',
    buy: 'Ask if it offers better terms now that growth has slowed.', write: 'Any offer it makes, with its end date.',
    find: 'Which part of it slowed, and who grew there.', careful: 'Slower growth is still growth. Do not call it a decline.',
    ask: '“How have this team’s targets changed as growth slowed?”', avoid: 'Do not praise the growth. It is less than it was.',
    wonder: low && low.change < 0 ? `Why did ${low.name} ${grew(low.change).replace('fell', 'fall').replace('was flat', 'stand still')}?` : 'Is it running out of room, or is its market slowing?',
  }; },
  grow: (k) => {
    const asks = { price: k.drivers.price && !k.drivers.volume && !moreVisits(k), volume: moreVisits(k) };
    const words = termsOf(k);
    const bought = mostlyBought(k) ? k.once.find((o) => o.what === 'bought' && o.name)?.name ?? 'the business it bought' : k.joined ?? (boughtSince(k) && k.deal!.what === 'bought' ? k.deal!.name ?? 'the business it bought' : null);
    const [part, top, low] = splitFits(k) ? [leadPart(k.parts), topPart(k.parts), lowPart(k.parts)] : [null, null, null];
    const behindIt = top && `What is behind the growth in ${top.name}, the part that added the most sales: ${top.added}.`;
    // The page has the comparison already. What is open is where the difference comes from.
    const inField = market(k) && (k.peers ? k.peers.own > k.peers.median + 1 : k.rivals!.list.every((x) => x.value < k.rivals!.own))
      ? 'Where the extra growth came from. It grew more than most of those it is compared with.' : 'Where the faster ones in its field grew.';
    return {
      who: 'The head of the area you serve.',
      say: `“${salesAre(k)}${ahead(k) ? ', ahead of your field' : ''}${k.credit ? `, and you credit ${k.credit}` : ''}. What does that change for ${AREA}?”`,
      stop: 'the answer is “nothing”. There is no problem to solve yet.',
      buy: asks.price ? 'Ask what it plans to do with prices. It names them as a reason for its growth.' : k.traffic && !asks.volume ? 'Ask what it plans to do with prices. People come no more often than before.' : `Ask if ${words.change} will change while sales grow.`, write: words.write,
      find: k.credit ? `Whether you see the same: it credits ${k.credit}.` : mostlyBought(k) ? `Where it grew without ${bought}.` : bought ? `How much ${bought} brought, and how much the rest grew.` : part ? behindIt! : k.halves || k.reason?.where ? 'Why the parts it names grew, and whether you sell against them.' : k.reason ? 'Whether the reasons it gives hold for you too.' : market(k) ? inField : behindIt ?? words.from,
      careful: bought ? `Do not read all of the growth as customers won. ${bought.replace(/^t/, 'T')} is in these figures too.` : market(k) ? 'Its field is growing as well, so it may not be taking anyone’s customers.' : asks.volume ? 'Do not copy it before you know what brings people in.' : low ? `Do not read it as growth everywhere: ${low.name} ${grew(low.change)}.` : top || k.reason ? undefined : 'Do not copy it before you know what the growth comes from.',
      ask: '“Which part of the growth does this team have to deliver?”', avoid: 'Do not just praise the numbers. Ask what they change for the team.',
      wonder: mostlyBought(k) ? 'Can it keep growing like this without buying another business?' : bought ? 'How much of the growth was bought?' : asks.volume ? 'Will the higher number of visits last?' : k.traffic ? 'Do people buy more, or only pay more?' : k.reason ? `Will the ${k.reason.where ? 'growth it names' : 'reasons it gives'} last another year?` : part ? `Will the growth in ${part} last?` : market(k) ? 'How would it do if its field stopped growing?' : partsShown(k) ? 'Why did each part move the way it did?' : k.drivers.price || k.drivers.volume ? PLAIN.open : words.open,
    };
  },
  lag: (k) => ({
    who: 'Whoever is responsible for sales in the part of the business you serve.',
    say: `“The middle company in your field grew ${pct(k.peers!.median)}, and you ${Math.abs(k.sales!.change) < 1 ? 'stood still' : `${grew(k.sales!.change)}`}. Is ${AREA} part of closing that gap?”`,
    stop: 'they see no gap. Then it is not a problem anyone there is paid to solve.',
    buy: moreOrders(k) ? `Ask how long you would wait. Revenue under contract is up ${pct(k.backlog!.change)}.` : 'Ask if it will offer more to keep you. Its field is growing faster.', write: termsOf(k).write,
    find: 'Where the faster ones grow, and whether it sells there.', careful: 'Do not assume its customers went to you or to anyone else. The figures do not say.',
    ask: '“What does this team expect to change in the next 12 months?”', avoid: 'Do not lead with the comparison. Ask first how they see the market.',
    wonder: 'Are the faster ones in a better part of the market, or doing something it is not?',
  }),
  new_boss: (k) => {
    const b = k.boss!;
    const change = `a change of ${b.role}`;
    if (!b.arrives && (b.from || b.pending)) return {
      who: `${b.holder ? `${b.holder}, the ${b.role}` : `The current ${b.role}`}${b.from ? ` until ${b.from}` : ''}. Ask who decides ${b.from ? 'after that' : 'once the job changes hands'}.`,
      say: `“Is ${AREA} something to settle before the ${b.role} leaves, or a matter for the next one?”`, stop: 'you are told to wait. Ask for a date, and come back then.',
      buy: 'Ask who will stand behind the promises made to you.', write: 'Anything you were only told.',
      find: 'Who is to take over, and when.', careful: 'Do not expect a new direction before the next one has started.',
      ask: `“What should this team finish before the ${b.role} leaves?”`, avoid: 'Do not guess who gets the job.',
      wonder: 'Who takes over, and what will that person change?',
    };
    if (!b.arrives) return {
      who: `Someone in the ${b.role}’s office. Ask who decides for now.`,
      say: `“With ${change}, who decides about ${AREA} for now?”`, stop: 'nobody can decide yet. Ask for a date, and come back then.',
      buy: 'Ask who stands behind the promises made to you.', write: 'Anything you were only told.',
      find: 'Who runs things until the next one starts.', careful: 'Do not expect a new direction before the next one has started.',
      ask: `“Who decides what this team works on until the next ${b.role} starts?”`, avoid: 'Do not open with why the last one left.',
      wonder: 'Who takes over, and what will that person change?',
    };
    const ahead_ = b.from || b.pending;
    if (b.interim) return {
      who: b.from ? `The current ${b.role} until ${b.from}. After that, the interim one’s team.` : `Someone who reports to the interim ${b.role}.`,
      say: `“Can ${AREA} be decided under the interim ${b.role}, or does it wait for a permanent one?”`, stop: 'you are told to wait. Ask for a date, and come back then.',
      buy: 'Ask if promises made to you will still stand under a permanent successor.', write: 'Anything you were only told.',
      find: 'Who gets the job for good, and when.', careful: 'Do not expect a new direction before there is a permanent name.',
      ask: `“Which decisions of this team wait until there is a permanent ${b.role}?”`, avoid: 'Do not guess who gets the job.',
      wonder: 'Who gets the job for good, and what will that person change?',
    };
    return {
      who: b.from ? `The current ${b.role} until ${b.from}. After that, the new one’s team.` : b.pending ? `The team of the current ${b.role}. Ask when the handover is; we could not read the date.` : `Someone who reports to the new ${b.role}.`,
      say: ahead_ ? `“With ${change}${b.from ? ` planned for ${b.from}` : ''}, is ${AREA} something to settle now or to bring to the new person?”` : `“Does the new ${b.role} change what matters in ${AREA}?”`,
      stop: 'you are told to wait. Ask for a date, and come back then.',
      buy: 'Ask if promises made to you still stand under the new person.', write: 'Anything you were only told.',
      find: `What the new ${b.role} did in the last job.`, careful: 'Do not expect a new direction right away.',
      ask: ahead_ ? `“What should this team finish before the new ${b.role} starts?”` : `“What does the new ${b.role} want from this team first?”`, avoid: `Do not open with why the ${b.role} changes.`,
      wonder: 'What will the new person stop?',
    };
  },
  deal: (k) => (k.deal?.what === 'left' ? {
    who: 'Whoever is responsible for what stays after the change.',
    say: `“${k.deal.name ? (k.deal.sold ? `You sold ${k.deal.name}` : `${k.deal.name} has left the company`) : 'Part of your business has left'}. What does that change for ${AREA}?”`,
    stop: 'your contact’s part of the business is the one that left.',
    buy: 'Ask who your contract is with after the deal.', write: 'That price and service carry over.',
    find: 'How it does without the part that left.', careful: 'Do not compare its growth before and after the deal one to one.',
    ask: '“What did the deal change for this team?”', avoid: 'Do not assume the job looks the same in a year.',
    wonder: 'What will it do with the parts it kept?',
  } : {
    who: 'Whoever is responsible for joining or separating the two businesses.',
    say: `“You have just closed a deal. Does ${AREA} have to be joined up or separated this year, and who is doing it?”`,
    stop: 'the choice between the two companies’ suppliers is already made.',
    buy: 'Ask who your contract is with after the deal.', write: 'That price and service carry over.',
    find: 'What it can offer now that it could not before.', careful: 'Do not expect a joint offer soon.',
    ask: '“How will this team be put together after the deal?”', avoid: 'Do not assume the job looks the same in a year.',
    wonder: 'What can it do now that it could not do before?',
  }),
  loss: (k) => {
    const p = k.profit;
    const kind = lossKind(k);
    const calm = kind && { stop: any(k).stop, buy: 'Read what its report says caused the loss.', write: any(k).write, find: `${LOSS_OPEN[kind]}.`, careful: 'Do not take one quarter as a sign that it is running out of money.',
      ask: any(k).ask, avoid: any(k).avoid, wonder: 'Is this one bad quarter, or the start of larger losses?' };
    return {
      who: 'The head of the area you serve, and finance.',
      say: `“${p && p.value < 0 ? `You reported ${aLoss(p)} of ${money(-p.value, p.currency)} ${k.sales?.when ?? 'last quarter'}${p.prior < 0 ? `, ${p.value > p.prior ? 'less' : 'more'} than a year ago` : ', after a profit a year ago'}` : 'Your last report shows a loss'}. Does ${AREA} have to pay for itself this year?”`,
      stop: 'your offer takes longer to pay back than they can wait.',
      buy: 'Check that it can keep supplying you. Read what its report says about cash.', write: 'What happens to your data, stock or deposit if it stops.',
      find: 'Which of its costs turn its sales into a loss.', careful: 'Do not take low prices for the reason. The figures do not say so.',
      ask: '“How is this team funded for the next 12 months?”', avoid: 'Do not leave the money question for later. It is fair to ask.',
      wonder: 'What has to go right for it to make money, and by when?',
      ...calm,
    };
  },
  trouble: () => ({
    who: 'Your usual contact. Offer help only if you work on exactly this problem.',
    say: `“I read what you reported. Does it change anything in ${AREA}?”`,
    stop: 'you would be asking them to look away from the problem.',
    buy: 'Ask if your orders, data or payments are affected.', write: 'What they will do, by when, and who tells you.',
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
  steady: (k) => ({
    ...(quiet(k) && { careful: 'Do not read small changes as a lack of plans.' }),
    stop: k.cutting ? 'the area you serve is one the job cuts touch.' : 'you have no reason of your own to call. These figures do not give you one.',
    ...(k.cutting && { wonder: 'Which teams do the job cuts touch?' }),
  }),
  public_money: (k, facts) => {
    const top = facts.find((f) => f.rung === 3);
    const from = top?.names?.[0]?.name;
    return {
      who: `The person who manages ${top?.kind === 'grants' ? 'grants' : 'government contracts'} there, then the leader of the funded work.`,
      say: `“${from ? `${from} is paying for work here` : 'You have government money'}${(k.publicMove ?? 0) <= -5 ? ', but less than a year ago' : ''}. Does that work need anything from ${AREA}, or is it covered?”`,
      stop: 'the funded work has nothing to do with what you offer.',
      buy: 'Ask if the government work affects the people or service you use.',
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

/** The day a message would go out, and why then. Every other line is written for that day. */
export function contact(k: Known, now: number): { day: number; text: string } {
  const d = new Date(now);
  const year = d.getUTCMonth() === 11 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
  const holidays = (d.getUTCMonth() === 11 && d.getUTCDate() >= 20) || (d.getUTCMonth() === 0 && d.getUTCDate() <= 2);
  // Judged from the day the message would go out, so the advice does not turn around within a week.
  const from = holidays ? Date.UTC(year, 0, 4) : now;
  if (k.next && (Date.parse(k.next) - from) / DAY <= 21) return { day: Date.parse(k.next) + DAY, text: `After the next results, around ${shortDay(k.next)}. What you say before could be out of date by then.` };
  // The week in which the job changes hands is no week to write to whoever has it.
  const starts = k.boss?.arrives && k.boss.date ? Date.parse(k.boss.date) : 0;
  if (starts >= from && (starts - from) / DAY <= 7) return { day: starts + DAY, text: `After ${k.boss!.from}, when the job of ${k.boss!.role} changes hands.` };
  const results = k.nextAbout ? ` The next results are due around ${k.nextAbout}.` : '';
  if (holidays) return { day: from, text: `The first full week of January. Many offices are closed until then.${results}` };
  if (k.nextAbout) return { day: now, text: `Now. New results come around ${k.nextAbout}, and they can change the answer.` };
  return { day: now, text: 'When you have a reason of your own. We found no date that forces one.' };
}
/** By then the handover may have happened. */
const inPlace = (b: Boss | null, day: number): Boss | null => (b?.date && Date.parse(b.date) <= day ? { ...b, from: null, date: null, pending: false } : b);

/** Readings of its figures, where a few lines depend on more than the reading. */
const ON_FIGURES = new Set<Diagnosis>(['thin', 'profit', 'slow', 'grow', 'lag', 'steady', 'shrink', 'recount', 'new_sites']);
/** Lines that hold whatever the reading of the figures is. */
const over = (id: Diagnosis, k: Known, facts: Fact[]): Partial<Play> => ({
  ...(ON_FIGURES.has(id) && k.trade === 'power' && POWER), ...(ON_FIGURES.has(id) && k.trade === 'shop' && SHOP),
  // A card that asks a customer to act comes first.
  ...(ON_FIGURES.has(id) && facts.some((f) => f.kind === 'flaws') && { buy: 'If you use a product listed here, check that you have its newest version.' }),
  ...(ON_FIGURES.has(id) && k.cutting && { who: 'The head of the area you serve. Ask first if the job cuts touch it.', ask: '“Do the job cuts change anything for this team?”' }),
});
const SOON = 14;

export function stepsFor(point: Point, k: Known, goal: Goal, now: number): Step[] {
  const { day, text: when } = contact(k, now);
  // Somebody who starts within days is in the job by the time of any interview.
  const seen = { ...k, reason: k.reason && [point.sure.reading, ...point.facts.map((f) => f.soWhat)].some((t) => t?.includes(k.reason!.text)) ? k.reason : null };
  const then = goal === 'sell' ? { ...seen, boss: inPlace(k.boss, day) } : { ...seen, boss: inPlace(k.boss, now + SOON * DAY) };
  const c: Ctx = { id: point.id, facts: point.facts, at: '', day };
  const play = { ...PLAYS[point.id](then, point.facts), ...over(point.id, k, point.facts) };
  const ANY = any(k);
  const row = (label: string, text: string): Step => ({ label, text });
  /** A line without support gives way to one that is true for everybody. */
  const p = (key: keyof Play, label: string) => { const text = play[key]; return row(label, text && broken(text, then, { ...c, at: `step ${label}` }).length === 0 ? text : ANY[key]); };
  const sign = (text: string | null | undefined) => (text && broken(text, k, { ...c, at: 'step' }).length === 0 ? text : null);
  switch (goal) {
    case 'sell': return [p('who', 'Talk to'), row('When', when), p('say', 'Say'), p('stop', 'Stop if')];
    case 'buy': return [p('buy', 'Check first'), p('write', play.write === SHOP.write ? 'Look up' : 'Get in writing'), row('Look again', k.nextAbout ? `Around ${k.nextAbout}, when new results come out.` : 'When new results come out.')];
    case 'compete': return [p('find', 'Find out'), p('careful', 'Be careful'), row('Look again', point.signs[0]?.text ?? 'In a month.')];
    case 'join': return [p('ask', 'Ask'), p('avoid', 'Avoid'), row('Read', 'The first link below, before you talk to them.')];
    default: return [p('wonder', 'The open question'), row('What would change our view', sign(triggerOf(point.id, k)) ?? point.signs.at(-1)?.text ?? 'New figures, or a new filing.')];
  }
}
