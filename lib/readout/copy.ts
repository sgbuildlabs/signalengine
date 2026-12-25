import type { ConfidenceLabel, DimensionId, Role, ScoreBand } from '@/lib/types/contracts';

export const BAND_HEADLINE: Record<ScoreBand, (t: string) => string> = {
  strong_momentum: (t) => `Momentum is building around ${t}`,
  early_momentum: (t) => `Early signs of momentum around ${t}`,
  steady: (t) => `No clear shift around ${t} yet`,
  early_pressure: (t) => `Early signs of pressure around ${t}`,
  strong_pressure: (t) => `Pressure is building around ${t}`,
};
export const BAND_LABEL: Record<ScoreBand, string> = {
  strong_momentum: 'clear momentum', early_momentum: 'early momentum', steady: 'steady',
  early_pressure: 'early pressure', strong_pressure: 'clear pressure',
};
export type Direction = 'up' | 'flat' | 'down';
export const bandDirection = (b: ScoreBand): Direction =>
  b === 'steady' ? 'flat' : b.endsWith('momentum') ? 'up' : 'down';

export const CONFIDENCE_TEXT: Record<ConfidenceLabel, string> = {
  high: 'High confidence. Solid enough to brief from.',
  medium: 'Moderate confidence. Good for shaping questions, not for conclusions.',
  low: 'Low confidence. Treat it as an early prompt and verify first.',
};

export const ROLE_IMPLICATION: Record<Role, Record<Direction, string>> = {
  client_partner: {
    up: 'This is a good moment to open an expansion conversation. Lead with what they are investing in, then ask where they are short of capacity.',
    flat: 'Nothing here calls for a change of plan. Use the meeting to test your own read of their priorities.',
    down: 'Protect the relationship before you pitch growth. Ask what has moved up their list and where they need cost or risk taken out.',
  },
  delivery_leader: {
    up: 'Outside conditions look supportive. Watch for scope growing faster than your team can staff it.',
    flat: 'Outside pressure is not adding to delivery risk at the moment. Keep your governance rhythm as it is.',
    down: 'Outside pressure could reach your programme as scope cuts, slower decisions or tighter scrutiny. Check your open change requests and approvals now.',
  },
  practice_lead: {
    up: 'Interest looks to be forming. Check whether your offering, references and people are ready to meet it.',
    flat: 'Demand is not clearly moving. Hold investment steady and look for a second confirming signal.',
    down: 'Conditions are cooling. Focus on offerings that take out cost or risk, and slow speculative investment.',
  },
  sales_leader: {
    up: 'Worth seller time this week. Pick one trigger from the evidence below and build the first conversation around it.',
    flat: 'No fresh trigger to pursue. Keep it warm and spend time on accounts that are moving.',
    down: 'Expect longer cycles and harder approvals. Reposition around savings, consolidation or compliance.',
  },
  industry_lead: {
    up: 'The story for leadership is one of tailwinds. Say which clients are placed to benefit and which are not.',
    flat: 'The honest message for leadership is that little has shifted. Name the one signal that would change that.',
    down: 'The story for leadership is one of headwinds. Bring a view on which client priorities will survive a squeeze.',
  },
  talent_leader: {
    up: 'Capability demand may rise. Check bench depth and hiring lead times before the requests arrive.',
    flat: 'Demand looks stable. A good window for reskilling rather than hiring.',
    down: 'Demand may soften. Look for adjacent skills your people can move into.',
  },
  pmo_ops: {
    up: 'Log this as a positive shift and share it with the account team. Re-run before the next review to see if it holds.',
    flat: 'Record this as a baseline. The next run will show what moved.',
    down: 'Flag this in the account log and agree an owner for each check below. Re-run before the next review.',
  },
};
export const COMPETITOR_IMPLICATION: Record<Direction, string> = {
  up: 'Their momentum is your exposure. Check which shared accounts and live bids they could reach first.',
  flat: 'They are not visibly moving. A good time to strengthen your position in shared accounts.',
  down: 'They look stretched. Identify shared accounts where their clients may be open to a conversation.',
};

/** [when rising, when easing] */
export const CHECKS: Record<DimensionId, [string, string]> = {
  account_growth: ['Which business unit has new budget this year, and who owns it?', 'Which planned programmes have been paused or shrunk?'],
  budget_pressure: ['Where has finance asked teams to cut or defer spend?', 'Has any previously frozen budget been released?'],
  delivery_risk: ['Which milestones depend on client decisions that could now slip?', 'Is this the time to bring forward a difficult milestone?'],
  relationship_risk: ['When did our sponsor last speak to us without a problem on the agenda?', 'Who else in leadership should we meet while things are going well?'],
  regulatory_pressure: ['Which obligations land in the next two quarters, and who is accountable?', 'Is compliance capacity being freed up for other work?'],
  transformation_urgency: ['What deadline or event is driving the urgency?', 'What would have to happen for transformation to move back up the list?'],
  competitive_threat: ['Which competitors have been in the building recently?', 'Where could we displace an incumbent who has gone quiet?'],
  talent_readiness: ['Can we use today\'s depth of skills to start something sooner?', 'Which roles would we struggle to fill if work started next month?'],
  offering_demand: ['Who has asked about this unprompted in the last month?', 'Is interest fading, or simply moving to a different name?'],
  renewal_timing: ['Can we open the renewal conversation earlier than planned?', 'What would make them hold off on renewing?'],
  executive_narrative: ['What is leadership saying publicly now that they were not saying last quarter?', 'What has leadership stopped talking about?'],
  sector_headwinds: ['Which sector pressures come up in their own planning?', 'Which peers are already using the better conditions?'],
};

export const STATE = { rise: 'Rising', edgeUp: 'Edging up', steady: 'Steady', edgeDown: 'Edging down', fall: 'Falling', none: 'No evidence' };

/** Dimensions that describe the target's own health. A rival's good health is not good news for the reader. */
export const RIVAL_FLIPS = new Set<DimensionId>([
  'account_growth', 'budget_pressure', 'delivery_risk', 'relationship_risk', 'renewal_timing', 'executive_narrative', 'talent_readiness',
]);
export const COMPETITOR_CHECKS: Partial<Record<DimensionId, [string, string]>> = {
  account_growth: ['Which of our accounts are they growing in?', 'Which of their accounts look open to a change?'],
  budget_pressure: ['Where might they cut prices or people to protect margin?', 'Where could they now afford to invest against us?'],
  delivery_risk: ['Which of their clients might be hearing about delivery trouble?', 'Where are their references getting stronger?'],
  relationship_risk: ['Which of their client relationships could we get into now?', 'Which shared clients have warmed to them?'],
  transformation_urgency: ['What are they reorganising around, and how fast?', 'Which of their big bets has gone quiet?'],
  talent_readiness: ['Which skills are they strong in that we are short of?', 'Which of their people might be open to a move?'],
  renewal_timing: ['Which of their contracts are they likely to lock in early?', 'Which of their contracts could come to market soon?'],
  executive_narrative: ['What is their leadership promising the market now?', 'What have they stopped talking about?'],
};
