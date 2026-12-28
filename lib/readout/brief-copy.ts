import type { TargetType } from '@/lib/types/contracts';

/** Every fixed sentence in a brief. What a fact means is hedged; only the questions depend on what the reader is there to do. */
export type Goal = 'general' | 'sell' | 'buy' | 'compete' | 'join';
export const GOALS: Record<Goal, string> = { general: 'Just looking', sell: 'Selling to them', buy: 'Buying from them', compete: 'Competing with them', join: 'Joining them' };

export type Tone = 'good' | 'hard' | 'ask';
export const TONE_LABEL: Record<Tone, string> = { good: 'Good for them', hard: 'Hard on them', ask: 'Worth asking' };
/** A subject cannot have good news, only more or less of something. */
export const TOPIC_TONE_LABEL: Record<Tone, string> = { good: 'Rising', hard: 'Falling', ask: 'Worth knowing' };

export type FactKind =
  | 'sales_down' | 'sales_up' | 'sales_flat' | 'results' | 'profit_down' | 'profit_up' | 'profit_thin' | 'profit_back' | 'profit_swing' | 'loss' | 'restructuring' | 'writedown' | 'deal' | 'asset_deal' | 'signed' | 'cyber' | 'bankruptcy'
  | 'accounts' | 'control' | 'auditor' | 'ceo' | 'cfo' | 'board' | 'executive' | 'finance_role' | 'pay' | 'unread' | 'contracts_up' | 'contracts_down'
  | 'peers' | 'grants' | 'agencies' | 'winners' | 'ending' | 'trials' | 'recalls' | 'lobbying' | 'flaws' | 'mentions' | 'staffing'
  | 'web' | 'industry' | 'rule' | 'proposal' | 'notice' | 'interest' | 'interest_down'
  /** A report it could not file on time, and the bottom line when it tells another story than the profit above it. */
  | 'late' | 'net_result';

/** Cautions that belong to a kind of fact. What a fact means for one company is worked out in point.ts. */
export const SO_WHAT: Partial<Record<FactKind, string>> = {
  profit_swing: 'A loss a year ago makes this comparison look strong. Look at the quarters in between.',
  unread: 'It may be a routine pay decision or a real change at the top.',
  notice: 'This is a notice, not a rule. It may ask for comments or applications.',
  proposal: 'It can still change, or be dropped, before it takes effect.',
  interest: 'More attention is no proof that anybody is spending.',
  interest_down: 'Less attention often just means a subject is out of the news.',
};

const FIELD = ['What do the strongest firms here do differently?', 'Where is money going now, and where is it being cut?', 'What would change your mind about where this is heading?'];
const OFFERING = ['Who is paying for this today, and out of which budget?', 'What would have to be true for this to matter to us within a year?', 'Who is furthest ahead, and what did it take them?'];
export const TOPIC_QUESTIONS: Partial<Record<TargetType, string[]>> & { offering: string[] } = {
  regulation: ['Which of our activities does this touch?', 'Who is responsible for it here, and what is the next deadline?', 'What are others like us already doing about it?'],
  sector: FIELD, geography: FIELD, offering: OFFERING, capability: OFFERING,
};
