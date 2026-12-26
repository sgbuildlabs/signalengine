/** Every fixed sentence in a brief. What a fact means is hedged; only the questions depend on what the reader is there to do. */
export type Goal = 'general' | 'sell' | 'buy' | 'compete' | 'join';
export const GOALS: Record<Goal, string> = { general: 'Just looking', sell: 'Selling to them', buy: 'Buying from them', compete: 'Competing with them', join: 'Joining them' };

export type Tone = 'good' | 'hard' | 'ask';
export const TONE_LABEL: Record<Tone, string> = { good: 'Good for them', hard: 'Hard on them', ask: 'Worth asking' };
/** A subject cannot have good news, only more or less of something. */
export const TOPIC_TONE_LABEL: Record<Tone, string> = { good: 'Rising', hard: 'Falling', ask: 'New' };

export type FactKind =
  | 'sales_down' | 'sales_up' | 'sales_flat' | 'results' | 'profit_down' | 'profit_up' | 'loss' | 'restructuring' | 'writedown' | 'deal' | 'cyber' | 'bankruptcy'
  | 'accounts' | 'control' | 'auditor' | 'ceo' | 'cfo' | 'board' | 'executive' | 'finance_role' | 'pay' | 'contracts_up' | 'contracts_down' | 'cash_down' | 'debt_up'
  | 'industry' | 'rule' | 'interest';

export const SO_WHAT: Record<FactKind, string> = {
  sales_down: 'Spending usually gets a second look when revenue falls.',
  sales_up: 'Growing companies often add people, sites and suppliers.',
  sales_flat: 'When revenue barely moves, profit growth usually has to come from cost.',
  results: 'The release has the newest figures and what management says about them.',
  profit_down: 'Falling profit often leads to a freeze on hiring or new projects.',
  profit_up: 'Rising profit often makes room for investment.',
  loss: 'Companies that lose money usually weigh every new commitment.',
  restructuring: 'Plans like this often move budgets, teams and decision makers.',
  writedown: 'A write-down usually means a past bet did not pay off.',
  deal: 'Deals usually bring months of merging or separating teams and systems.',
  cyber: 'Security usually moves to the top of the list after an incident.',
  bankruptcy: 'Payments, contracts and jobs can all be affected.',
  accounts: 'Restating accounts usually brings close scrutiny of controls.',
  control: 'New owners often bring new priorities and new people.',
  auditor: 'A new auditor usually keeps the finance team busy for a year.',
  ceo: 'A new chief executive often reviews strategy in the first months.',
  cfo: 'A new finance chief often reviews spending and suppliers.',
  board: 'Board changes can hint at where strategy is heading.',
  executive: 'A change here can move who decides, and who you should know.',
  finance_role: 'A routine-looking change that can still affect how money is tracked.',
  pay: 'What leaders are paid for is a good clue to what they will push.',
  contracts_up: 'Public work is a growing part of its business.',
  contracts_down: 'Less public money may mean a search for work elsewhere.',
  cash_down: 'Less cash in hand can slow new spending.',
  debt_up: 'More debt usually means more of its cash is spoken for.',
  industry: 'This is about its industry, not about the company itself.',
  rule: 'Rules like this can change plans and deadlines.',
  interest: 'More attention can come before spending, but it is no proof of it.',
};

type Ask = Record<Goal, string>;
export const QUESTIONS_FOR: Partial<Record<FactKind, Ask>> = {
  sales_down: { general: 'What is behind the fall in revenue, and when do you expect it to turn?', sell: 'Which spending is protected while revenue is down?', buy: 'Will lower revenue change your prices, service levels or minimum orders?', compete: 'Which customers are leaving, and who is winning them?', join: 'How has the fall in revenue changed this team’s plans for the year?' },
  sales_up: { general: 'Where is the growth coming from, and will it last?', sell: 'What is growth straining that you would like help with?', buy: 'Can you keep up supply and service while you grow this fast?', compete: 'Which customers or products are driving their growth?', join: 'Which teams are growing fastest, and what does that mean for this role?' },
  sales_flat: { general: 'What would get revenue growing faster?', sell: 'Is this year’s priority growth or cost?', buy: 'Is there room for better terms if we commit to more?', compete: 'Where has their growth slowed?', join: 'What is the plan for faster growth?' },
  results: { general: 'What surprised you most in the latest results?', sell: 'Did the latest results change any budgets?', buy: 'Did the latest results change your plans for our products?', compete: 'What did their latest results say about our shared customers?', join: 'What do the latest results mean for this team?' },
  profit_down: { general: 'What is squeezing profit, and what is being done about it?', sell: 'Which costs are you under most pressure to bring down?', buy: 'Should we expect price rises while margins are tight?', compete: 'Can they keep matching prices with thinner margins?', join: 'How secure is the budget behind this role?' },
  profit_up: { general: 'What made profit improve, and can it be repeated?', sell: 'Where are you planning to invest the extra profit?', buy: 'Your margins are up. What room is there on price?', compete: 'What did they do to lift margins that we have not?', join: 'Where is the company choosing to invest now?' },
  loss: { general: 'What has to happen to make money again, and by when?', sell: 'Which spending would help you reach profit sooner?', buy: 'How do you plan to fund the product we rely on?', compete: 'Which customers or prices are costing them money?', join: 'How is this role funded while the company is losing money?' },
  restructuring: { general: 'What changes first under the programme, and who runs it?', sell: 'Who owns the savings target, and what has to be delivered by when?', buy: 'Will our contacts, sites or service levels change?', compete: 'Which products or regions are they pulling back from?', join: 'Is this team part of the restructuring?' },
  writedown: { general: 'What went wrong with the assets that were written down?', sell: 'What will you do differently after the write-down?', buy: 'Does the write-down affect products we rely on?', compete: 'Are they leaving the business they wrote down?', join: 'How has the write-down changed priorities here?' },
  deal: { general: 'What does the deal let you do that you could not before?', sell: 'What has to be merged or separated in the first year?', buy: 'Who will be our contract partner after the deal?', compete: 'What can they now offer that they could not before?', join: 'How will teams be combined after the deal?' },
  cyber: { general: 'What has changed since the security incident?', sell: 'What did the incident show you still need?', buy: 'Was any of our data affected, and what proof can you share?', compete: 'Are customers asking harder questions since the incident?', join: 'How has the incident changed the way teams work?' },
  bankruptcy: { general: 'What happens to customers, staff and suppliers from here?', sell: 'Who approves spending now, and are new invoices protected?', buy: 'How will you guarantee supply during the process?', compete: 'Which of their customers need an alternative now?', join: 'What happens to new hires during the process?' },
  accounts: { general: 'What led to the accounts being corrected?', sell: 'Which controls are you strengthening first?', buy: 'Does the correction affect our agreements?', compete: 'Has the correction shaken their customers?', join: 'What has changed in how the company is run since the correction?' },
  control: { general: 'What do the new owners want to change first?', sell: 'Who makes buying decisions under the new owners?', buy: 'Do our terms carry over to the new owners?', compete: 'What will the new owners do with price and focus?', join: 'What do the new owners plan for this team?' },
  auditor: { general: 'Why did you change auditors?', sell: 'Is the audit change creating extra work for finance?', buy: 'Does the change affect your certifications?', compete: 'Is there more behind the change of auditor?', join: 'What is changing in finance this year?' },
  ceo: { general: 'What will the change at the top mean in the first 100 days?', sell: 'Which plans are being reviewed under the new chief executive?', buy: 'Do our commitments stand under the new chief executive?', compete: 'What did the new chief executive do in the last job?', join: 'What has the new chief executive said about this part of the business?' },
  cfo: { general: 'What will the new finance chief look at first?', sell: 'Will approvals change with the new finance chief?', buy: 'Will payment or contract terms be reviewed?', compete: 'Is the new finance chief known for growth or for cost?', join: 'How is the budget for this team decided now?' },
  board: { general: 'What does the board want to see more of this year?', sell: 'What is the board asking about in your area?', buy: 'Is the board changing direction on what you sell us?', compete: 'What experience did they just add to the board?', join: 'What is the board pushing for that affects this team?' },
  executive: { general: 'Who is taking over those responsibilities?', sell: 'Who makes this decision now?', buy: 'Who is our senior contact from now on?', compete: 'Is anyone else leaving that part of the business?', join: 'How has the change affected this team?' },
  finance_role: { general: 'Is anything changing in how results are tracked?', sell: 'Are finance systems or processes under review?', buy: 'Will invoicing or contract steps change?', compete: 'Is a wider finance reshuffle under way?', join: 'Who does this team report its numbers to?' },
  contracts_up: { general: 'What is behind the rise in US government work?', sell: 'What do the new government contracts require that you lack today?', buy: 'Will government work take priority over ours?', compete: 'Which agencies are they winning, and from whom?', join: 'Does this role support the government work?' },
  contracts_down: { general: 'What replaces the US government work that ended?', sell: 'Where will you look for work to replace government contracts?', buy: 'Do you have spare capacity now?', compete: 'Which agencies did they lose, and to whom?', join: 'Has the drop in government work affected this team?' },
  cash_down: { general: 'Where did the cash go over the past year?', sell: 'Would spreading the cost help this year?', buy: 'Are you able to hold the stock we need?', compete: 'Can they still afford a price fight?', join: 'Are any hiring plans on hold?' },
  debt_up: { general: 'What is the new borrowing for?', sell: 'What is the new borrowing meant to pay for?', buy: 'Will repayments affect your prices?', compete: 'What are they building with the new borrowing?', join: 'What is the company investing in with the new borrowing?' },
};
/** For when there is little to go on. Each is asked at most once. */
export const OPENERS: Ask[] = [
  { general: 'What has changed most here in the past year?', sell: 'What has to go right for you this year?', buy: 'What are you improving for customers this year?', compete: 'What do customers praise them for that we do not hear about ourselves?', join: 'What would you want done in the first six months?' },
  { general: 'What are people outside getting wrong about it?', sell: 'What have you tried already, and what got in the way?', buy: 'Who else like us do you serve, and can we talk to them?', compete: 'Where do they lose, and why?', join: 'Why is this role open now?' },
  { general: 'What should we watch over the next three months?', sell: 'Who else needs to agree before this can move?', buy: 'What happens to price after the first year?', compete: 'What are they hiring for right now?', join: 'How will you know this hire worked out?' },
];
export const TOPIC_QUESTIONS: string[] = [
  'Who is paying for this today, and out of which budget?', 'What would have to be true for this to matter to us within a year?', 'Who is furthest ahead, and what did it take them?',
];
