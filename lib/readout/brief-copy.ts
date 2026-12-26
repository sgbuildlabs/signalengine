import type { TargetType } from '@/lib/types/contracts';

/** Every fixed sentence in a brief. What a fact means is hedged; only the questions depend on what the reader is there to do. */
export type Goal = 'general' | 'sell' | 'buy' | 'compete' | 'join';
export const GOALS: Record<Goal, string> = { general: 'Just looking', sell: 'Selling to them', buy: 'Buying from them', compete: 'Competing with them', join: 'Joining them' };

export type Tone = 'good' | 'hard' | 'ask';
export const TONE_LABEL: Record<Tone, string> = { good: 'Good for them', hard: 'Hard on them', ask: 'Worth asking' };
/** A subject cannot have good news, only more or less of something. */
export const TOPIC_TONE_LABEL: Record<Tone, string> = { good: 'Rising', hard: 'Falling', ask: 'New' };

export type FactKind =
  | 'sales_down' | 'sales_up' | 'sales_flat' | 'results' | 'profit_down' | 'profit_up' | 'profit_thin' | 'profit_back' | 'profit_swing' | 'loss' | 'restructuring' | 'writedown' | 'deal' | 'asset_deal' | 'cyber' | 'bankruptcy'
  | 'accounts' | 'control' | 'auditor' | 'ceo' | 'cfo' | 'board' | 'executive' | 'finance_role' | 'pay' | 'unread' | 'contracts_up' | 'contracts_down' | 'cash_down' | 'debt_up' | 'balance'
  | 'industry' | 'rule' | 'proposal' | 'notice' | 'interest' | 'interest_down';

export const SO_WHAT: Record<FactKind, string> = {
  sales_down: 'Spending usually gets a second look when revenue falls.',
  sales_up: 'Growing companies often add people, sites and suppliers.',
  sales_flat: 'When revenue grows slowly or not at all, cost often gets more attention.',
  results: 'The release has the newest figures and what management says about them.',
  profit_down: 'Falling profit often brings a closer look at costs and new projects.',
  profit_up: 'Rising profit often makes room for investment.',
  profit_thin: 'Profit grew more slowly than revenue, so a bigger share went on costs.',
  profit_back: 'After a loss, the next question is usually whether the profit will last.',
  profit_swing: 'A loss a year ago makes this comparison look strong. Look at the quarters in between.',
  loss: 'Companies that lose money usually weigh every new commitment.',
  restructuring: 'Plans like this often move budgets, teams and decision makers.',
  writedown: 'A write-down usually means a past bet did not pay off.',
  deal: 'Deals usually bring months of merging or separating teams and systems.',
  asset_deal: 'What a company buys and sells shows where it is putting its money.',
  cyber: 'Security usually moves to the top of the list after an incident.',
  bankruptcy: 'Payments, contracts and jobs can all be affected.',
  accounts: 'Restating accounts usually brings close scrutiny of controls.',
  control: 'New owners often bring new priorities and new people.',
  auditor: 'A new auditor usually keeps the finance team busy for a year.',
  ceo: 'A new chief executive often reviews strategy in the first months.',
  cfo: 'A new finance chief often reviews spending and suppliers.',
  board: 'Board changes can hint at where strategy is heading.',
  executive: 'A change in senior leadership can move who decides, and who you should know.',
  finance_role: 'A routine-looking change that can still affect how money is tracked.',
  pay: 'What leaders are paid for is a good clue to what they will push.',
  unread: 'It may be a routine pay decision or a real change at the top.',
  contracts_up: 'It is winning more US government work than a year ago.',
  contracts_down: 'Less public money may mean a search for work elsewhere.',
  cash_down: 'Holding less cash for its size can slow new spending.',
  debt_up: 'More debt for its size usually leaves less room for new spending.',
  balance: 'A quick measure of how much room it has to spend or borrow.',
  industry: 'This is about its industry, not about the company itself.',
  rule: 'This can change plans and deadlines.',
  proposal: 'It can still change, or be dropped, before it takes effect.',
  notice: 'This is a notice, not a rule. It may ask for comments or applications.',
  interest: 'More attention can come before spending, but it is no proof of it.',
  interest_down: 'Less attention often just means a subject is out of the news. It does not show that the subject matters less.',
};

type Ask = Record<Goal, string>;
export const QUESTIONS_FOR: Partial<Record<FactKind, Ask>> = {
  sales_down: { general: 'What is behind the fall in revenue, and when could it turn?', sell: 'Which spending is protected while revenue is down?', buy: 'Will lower revenue change your prices or the service we get?', compete: 'Where are their sales falling, and who is picking them up?', join: 'How has the fall in revenue changed this team’s plans for the year?' },
  sales_up: { general: 'Where is the growth coming from, and will it last?', sell: 'What is growth straining that you would like help with?', buy: 'Can you keep up our service levels as you grow?', compete: 'Which customers or products are driving their growth?', join: 'Which teams are growing fastest, and what does that mean for this role?' },
  sales_flat: { general: 'What would get revenue growing faster?', sell: 'Is growth or cost the priority for the next 12 months?', buy: 'Is there room for better terms, now that sales are growing slowly?', compete: 'Which parts of their business are growing, and which are not?', join: 'What is the plan for faster growth?' },
  results: { general: 'What surprised you most in the latest results?', sell: 'Did the latest results change any budgets?', buy: 'Did the latest results change your plans for our products?', compete: 'What did their latest results say about our shared customers?', join: 'What do the latest results mean for this team?' },
  profit_down: { general: 'What is behind the fall in profit, and what is being done about it?', sell: 'Which costs are you under most pressure to bring down?', buy: 'Will lower profit change your prices?', compete: 'Will lower profit change how hard they compete on price?', join: 'How secure is the budget behind this role?' },
  profit_up: { general: 'What made profit improve, and can it be repeated?', sell: 'Now that profit is up, what moves up your list?', buy: 'With profit up, what room is there on price?', compete: 'What did they do to lift profit that we have not?', join: 'Where is the company choosing to invest now?' },
  profit_thin: { general: 'Which costs are growing faster than revenue?', sell: 'Which costs are growing faster than you would like?', buy: 'Are rising costs likely to reach our prices?', compete: 'Are they giving up margin to win business?', join: 'Where is the company watching costs most closely?' },
  profit_back: { general: 'What changed since the loss, and will it last?', sell: 'What has to go right to keep making a profit?', buy: 'What changed since the loss, and is it lasting?', compete: 'What did they fix, and what did they give up to do it?', join: 'What changed since the loss, and what is still being fixed?' },
  profit_swing: { general: 'What was behind the loss a year ago, and could it come back?', sell: 'What did the loss a year ago change about how you spend?', buy: 'Did the loss a year ago change what you can offer us?', compete: 'What was behind their loss a year ago, and is it fixed?', join: 'What did the loss a year ago change for this team?' },
  loss: { general: 'What has to happen to make money again, and by when?', sell: 'Which spending would help you reach profit sooner?', buy: 'How do you plan to fund the product we rely on?', compete: 'Which customers or prices are costing them money?', join: 'How is this role funded while the company is losing money?' },
  restructuring: { general: 'What changes first under the programme, and who runs it?', sell: 'Who owns the savings target, and what has to be delivered by when?', buy: 'Will our contacts, sites or service levels change?', compete: 'Which products or regions are they pulling back from?', join: 'Is this team part of the restructuring?' },
  writedown: { general: 'What changed to make those assets worth less?', sell: 'What will you do differently after the write-down?', buy: 'Does the write-down affect products we rely on?', compete: 'Are they leaving the business they wrote down?', join: 'How has the write-down changed priorities here?' },
  deal: { general: 'What can they do after the deal that they could not before?', sell: 'What has to be merged or separated in the first year?', buy: 'Who will be our contract partner after the deal?', compete: 'What can they now offer that they could not before?', join: 'How will teams be combined after the deal?' },
  asset_deal: { general: 'What is behind this deal, and what comes next?', sell: 'What does the deal change in your plans?', buy: 'Does the deal change anything we rely on?', compete: 'What does the deal say about where they are heading?', join: 'Does the deal change anything for this team?' },
  cyber: { general: 'What has changed since the security incident?', sell: 'What did the incident show you still need?', buy: 'Was any of our data affected, and what proof can you share?', compete: 'Are customers asking harder questions since the incident?', join: 'How has the incident changed the way teams work?' },
  bankruptcy: { general: 'What happens to customers, staff and suppliers from here?', sell: 'Who approves spending now, and are new invoices protected?', buy: 'How will you guarantee supply during the process?', compete: 'Which of their customers need an alternative now?', join: 'What happens to new hires during the process?' },
  accounts: { general: 'What led to the accounts being corrected?', sell: 'Which controls are you strengthening first?', buy: 'Does the correction affect our agreements?', compete: 'Has the correction shaken their customers?', join: 'What has changed in how the company is run since the correction?' },
  control: { general: 'What do the new owners want to change first?', sell: 'Who makes buying decisions under the new owners?', buy: 'Do our terms carry over to the new owners?', compete: 'What will the new owners do with price and focus?', join: 'What do the new owners plan for this team?' },
  auditor: { general: 'Why did the auditor change?', sell: 'Is the change of auditor creating extra work for finance?', buy: 'Is there anything behind the change that we should know about?', compete: 'Is there more behind the change of auditor?', join: 'What is changing in finance?' },
  ceo: { general: 'What will the change at the top mean in the first 100 days?', sell: 'Which plans are being reviewed under the new chief executive?', buy: 'Do our commitments stand under the new chief executive?', compete: 'What did the new chief executive do in the last job?', join: 'What has the new chief executive said about this part of the business?' },
  cfo: { general: 'What will the new finance chief look at first?', sell: 'Will approvals change with the new finance chief?', buy: 'Will payment or contract terms be reviewed?', compete: 'Is the new finance chief known for growth or for cost?', join: 'How is the budget for this team decided now?' },
  board: { general: 'What does the board want to see more of?', sell: 'What is the board asking about in your area?', buy: 'Is the board changing direction on what you sell us?', compete: 'What experience did they just add to the board?', join: 'What is the board pushing for that affects this team?' },
  executive: { general: 'What will this change in how decisions get made?', sell: 'Does this change who needs to agree to our work?', buy: 'Does this change who looks after us?', compete: 'What does this say about where they are putting their attention?', join: 'Does this change affect the team I would join?' },
  finance_role: { general: 'Is anything changing in how results are tracked?', sell: 'Are finance systems or processes under review?', buy: 'Will invoicing or contract steps change?', compete: 'Is a wider finance reshuffle under way?', join: 'Who does this team report its numbers to?' },
  contracts_up: { general: 'What is behind the rise in US government work?', sell: 'What do the new government contracts require that you lack today?', buy: 'Will government work take priority over ours?', compete: 'Which agencies are they winning, and from whom?', join: 'Does this role support the government work?' },
  contracts_down: { general: 'What replaces the US government work that ended?', sell: 'Where will you look for work to replace government contracts?', buy: 'Do you have spare capacity now?', compete: 'Which agencies did they lose, and to whom?', join: 'Has the drop in government work affected this team?' },
  cash_down: { general: 'How comfortable is the cash position for the year ahead?', sell: 'Would spreading the cost help?', buy: 'Is anything we rely on being cut back to save cash?', compete: 'What would they cut first if cash got tight?', join: 'Are any hiring plans on hold?' },
  debt_up: { general: 'What is the plan for the debt?', sell: 'How much do debt payments limit new spending?', buy: 'Will debt payments affect your prices?', compete: 'Does their debt limit what they can invest?', join: 'How does the debt affect plans for this team?' },
};
/** For when there is little to go on. Each is asked at most once. */
export const OPENERS: Ask[] = [
  { general: 'What has changed most here in the past year?', sell: 'What has to go right for you over the next 12 months?', buy: 'What are you improving for customers over the next 12 months?', compete: 'What do customers praise them for that we do not hear about ourselves?', join: 'What would you want done in the first six months?' },
  { general: 'What do people outside most often get wrong?', sell: 'What have you tried already, and what got in the way?', buy: 'Who else like us do you serve, and can we talk to them?', compete: 'Where do they lose, and why?', join: 'Why is this role open now?' },
  { general: 'What should we watch over the next three months?', sell: 'Who else needs to agree before this can move?', buy: 'What happens to price after the first year?', compete: 'What are they hiring for right now?', join: 'How will you know this hire worked out?' },
];
/** Asked of a subject, tied to its top finding. */
export const TOPIC_FACT_QUESTION: Partial<Record<FactKind, string>> = {
  industry: 'What is behind this, and do you expect it to last?',
  rule: 'Which part of this applies to us, and from when?',
  proposal: 'What would this change for us if it goes ahead?',
  notice: 'Does this notice ask anything of us, and by when?',
  interest: 'What set off the extra interest?',
  interest_down: 'Has anything really changed, or only the attention?',
};
const FIELD = ['What do the strongest firms here do differently?', 'Where is money going now, and where is it being cut?', 'What would change your mind about where this is heading?'];
const OFFERING = ['Who is paying for this today, and out of which budget?', 'What would have to be true for this to matter to us within a year?', 'Who is furthest ahead, and what did it take them?'];
export const TOPIC_QUESTIONS: Partial<Record<TargetType, string[]>> & { offering: string[] } = {
  regulation: ['Which of our activities does this touch?', 'Who is responsible for it here, and what is the next deadline?', 'What are others like us already doing about it?'],
  sector: FIELD, geography: FIELD, offering: OFFERING, capability: OFFERING,
};
