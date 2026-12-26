/** Rule-based intent parsing. Browser-safe: no SDK, no I/O. */
import { defaultDimensions, QUESTIONS, ROLES, SITUATIONS, TARGET_TYPES } from '@/lib/catalog/missions';
import type { Goal } from '@/lib/readout/brief-copy';
import type { BusinessQuestion, HorizonDays, Mission, Role, Situation, TargetType } from '@/lib/types/contracts';
import { parseHorizon, stripTime } from './horizon';
import { extractTarget, splitPair, stripPossessive } from './target';

export interface IntentResult {
  mission: Mission;
  /** Short phrases for what was actually picked up; defaults are not listed. */
  understood: string[];
  method: 'rules' | 'llm';
  /** Why they are looking, when they said so. It only changes which questions are suggested. */
  goal: Goal | null;
  /** The second name in "A vs B", to be put next to the first. */
  versus: string | null;
}

/** What the text itself says. null means it was silent and a default applies. */
export interface IntentFacts {
  target: string;
  targetType: TargetType | null;
  role: Role | null;
  situation: Situation | null;
  question: BusinessQuestion | null;
  horizon: HorizonDays | null;
}

const has = (re: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}])`, 'iu');

const HEAD = '(?:leader|lead|head|manager|director|partner|exec(?:utive)?|vp|owner|chief)';
const ROLE_NAMES: Array<[Role, string]> = [
  ['pmo_ops', `pmo(?:\\s+(?:${HEAD}|analyst))?|account\\s+op(?:s|erations)(?:\\s+${HEAD})?|project management office`],
  ['client_partner', `client\\s+(?:partner|director|executive|lead(?:er)?)|account\\s+${HEAD}|engagement\\s+${HEAD}|relationship\\s+manager`],
  ['delivery_leader', `delivery\\s+${HEAD}|(?:head|vp|director) of delivery|programme?\\s+(?:manager|director)`],
  ['practice_lead', `(?:[a-z]+\\s+)?(?:practice|offering)\\s+${HEAD}|(?:head|vp|director) of (?:the |our )?(?:[a-z]+\\s+)?practice`],
  ['sales_leader', `(?:sales|business development|bd)\\s+${HEAD}|(?:head|vp|director) (?:of )?(?:sales|business development)`],
  ['industry_lead', `(?:industry|vertical|sector)\\s+${HEAD}`],
  ['talent_leader', `(?:talent|workforce|hr|resourcing|staffing|people)\\s+${HEAD}|(?:head|vp|director) of (?:talent|hr|people|resourcing|recruiting)`],
];
const RUNS: Array<[Role, string]> = [
  ['pmo_ops', 'pmo|account operations'], ['delivery_leader', 'delivery'], ['practice_lead', '(?:[a-z]+\\s+)?practice'],
  ['sales_leader', 'sales|business development'], ['talent_leader', 'talent|workforce|staffing|resourcing|recruiting|hr'],
];
const ROLE_RULES: Array<[Role, RegExp]> = [
  ...ROLE_NAMES.map(([role, re]): [Role, RegExp] =>
    [role, has(`(?:as|i'?m|i am|speaking as|acting as)\\s+(?:(?:a|an|the|our)\\s+)?(?:${re})`)]),
  ...ROLE_NAMES.map(([role, re]): [Role, RegExp] => [role, new RegExp(`^\\s*(?:${re})(?=\\s+here(?![a-z])|\\s*[:,-])`, 'iu')]),
  ...RUNS.map(([role, re]): [Role, RegExp] => [role, has(`i (?:run|lead|head|head up|manage|look after|own)\\s+(?:(?:the|our|a)\\s+)?(?:${re})`)]),
];

// First match wins, so explicit meeting types come before topics that are merely mentioned.
const SITUATION_RULES: Array<[Situation, RegExp]> = [
  ['qbr', has('qbrs?|quarterly (?:business )?reviews?|business review')],
  ['renewal_watch', has('renew(?:s|al|als|ing|ed)?|re-?competes?|rebids?|contract (?:ends?|end date|expir(?:y|es|ing)|extension|is up)|extension')],
  ['pursuit_planning', has('pursuits?|pursu(?:e|ing)|pitch(?:es|ing)?|rfps?|rfis?|proposals?|bid(?:s|ding)?|tenders?|prospects?|prospecting|new logo|win(?:ning)? (?:at|with|the|over)|break into|sell(?:ing)? (?:in)?to')],
  ['workforce_planning', has('workforce|talent|hiring|recruit(?:s|ing|ment)?|staffing|headcount|bench|upskill(?:ing)?|reskill(?:ing)?|skills?|attrition')],
  ['delivery_governance', has('delivery|deliver|escalations?|go-?live|slippage|programmes?|milestones?|governance')],
  ['practice_planning', has('practice|offerings?|(?:demand|appetite|market|interest) (?:for|in)|adoption|service line')],
  ['leadership_update', has('leadership (?:update|brief(?:ing)?|meeting)|board|exec(?:utive)? (?:update|brief(?:ing)?|summary)|brief (?:the |my |our )?(?:leadership|leaders?|ceo|cio|cfo|execs?|boss)|for (?:my |our |the )?(?:leadership|ceo|execs?)')],
  ['account_review', has('account (?:review|plan(?:ning)?)|(?:client|review|catch-?up|intro|steerco) (?:meeting|call)|meet(?:ing)?|review')],
];

const REGULATION = "regulat(?:ion|ions|ory|or|ors|ed)|compliance|legislation|directives?|dora|gdpr|hipaa|sox|basel(?: iii| iv)?|psd[23]|csrd|nis ?2|mifid(?: ii)?|(?:ai|data) act|ccpa|fedramp|cbam|solvency ii";
const LOSING_TO = '(?:lose|loses|lost|losing) (?:(?:the |our )?(?:deals?|work|business|account) )?to';
const QUESTION_RULES: Array<[BusinessQuestion, RegExp]> = [
  ['renewal_expansion', has('renew(?:s|al|als|ing|ed)?|expan(?:d|ds|ding|sion|sions)|extend|extension|upsell(?:ing)?|cross-?sell(?:ing)?|white ?space|re-?competes?|rebids?')],
  ['talent_readiness', has('talent|hiring|recruit(?:s|ing|ment)?|staffing|workforce|headcount|bench|skills?|upskill(?:ing)?|reskill(?:ing)?|attrition')],
  ['regulatory_pressure', has(REGULATION)],
  ['delivery_health', has('delivery|deliver|escalations?|go-?live|slippage|milestones?')],
  ['competitive_pressure', has(`${LOSING_TO}|competit(?:or|ors|ion|ive)|compet(?:e|es|ing)|rivals?|up to|gaining ground|market share|taking share|displac(?:e|ed|ing)|incumbents?|threats?`)],
  ['demand', has('demand|appetite|interest|adoption|traction|take-?up|heating up|hot|trend(?:s|ing)?')],
  ['risk', has("risks?|risky|threaten(?:s|ing|ed)?|trouble|worr(?:y|ied|ying)|concern(?:s|ed|ing)?|lay-?offs?|cut(?:s|ting)?|churn|at stake|safe|unstable|struggling|distress(?:ed)?|leav(?:e|ing)|lose|loses|lost|losing|pressure|headwinds?|red flags?|warning signs?|slow(?:ing|down)?")],
  ['growth', has('grow(?:s|th|ing)?|opportunit(?:y|ies)|spend(?:ing)?|invest(?:ing|ment|ments)?|budgets?|room to|tailwinds?|upside|momentum|buying|sell')],
];

const GOAL_RULES: Array<[Goal, RegExp]> = [
  ['join', has("interview(?:s|ing)?|job|joining|join|apply(?:ing)? (?:to|at|for)|(?:job|my) application|offer from|work(?:ing)? (?:at|for)|career")],
  ['buy', has("(?:i'?m|i am|we'?re|we are|as) (?:a |an )?(?:customers?|clients?) of|negotiat(?:e|ing|ion)|suppliers?|vendors?|procure(?:ment)?|sourcing|(?:buy|buying|purchase|purchasing) (?:[a-z]+ ){0,3}from")],
  ['compete', has('compet(?:e|es|ing|itors?|ition|itive)|rivals?|los(?:e|ing|t) (?:[a-z]+ )?to|(?:versus|vs)(?! (?:last|this|the (?:last|previous)|prior) )|up against|market share')],
  ['sell', has('sell(?:ing)?|pitch(?:es|ing)?|rfps?|rfis?|tenders?|bid(?:s|ding)?|pursuits?|prospects?|clients?|customers?(?! (?:service|support|success|experience))|accounts?|qbrs?|renew(?:s|al|als|ing)?|upsell(?:ing)?')],
];
/** Who the reader says they are, for when nothing says why they are looking. */
const stated = (who: string) => has(`(?:as|i'?m|i am|we'?re|we are|i work(?: as| in)?)\\s+(?:(?:a|an|the|in)\\s+)?(?:[a-z]+\\s+)?(?:${who})`);
const GOAL_FOR_ROLE: Array<[Goal, RegExp]> = [
  ['buy', stated('buyer|buying team|purchasing|procurement|category manager')],
  ['join', stated('candidate|applicant|job ?seeker')],
  ['sell', stated('sales(?:person|man|woman|people)?|account (?:managers?|executives?|directors?|leads?)|business development|client partner')],
];
/** Read from the words around the name, so that "Best Buy" is not buying. */
export function readGoal(rawText: string, target: string, role: Role | null): Goal | null {
  const text = withoutOwnJob(cleanIntentText(rawText));
  const around = target ? text.replace(target, ' , ') : text;
  return find(GOAL_RULES, around) ?? find(GOAL_FOR_ROLE, around) ?? (role === 'sales_leader' || role === 'client_partner' ? 'sell' : null);
}

const DEFAULT_FOR_ROLE: Record<Role, [Situation, BusinessQuestion]> = {
  client_partner: ['account_review', 'growth'], delivery_leader: ['delivery_governance', 'delivery_health'],
  practice_lead: ['practice_planning', 'demand'], sales_leader: ['pursuit_planning', 'growth'],
  industry_lead: ['leadership_update', 'risk'], talent_leader: ['workforce_planning', 'talent_readiness'],
  pmo_ops: ['account_review', 'risk'],
};
const QUESTION_FOR_SITUATION: Partial<Record<Situation, BusinessQuestion>> = {
  qbr: 'growth', renewal_watch: 'renewal_expansion', pursuit_planning: 'growth', delivery_governance: 'delivery_health',
  practice_planning: 'demand', workforce_planning: 'talent_readiness',
  leadership_update: 'risk',
};
const FOR_TARGET: Partial<Record<TargetType, [Situation, BusinessQuestion]>> = {
  competitor: ['pursuit_planning', 'competitive_pressure'], regulation: ['leadership_update', 'regulatory_pressure'],
  offering: ['practice_planning', 'demand'], capability: ['workforce_planning', 'talent_readiness'],
  sector: ['leadership_update', 'risk'], geography: ['leadership_update', 'risk'], prospect: ['pursuit_planning', 'growth'],
};
const SITUATION_FOR_QUESTION: Partial<Record<BusinessQuestion, Situation>> = {
  delivery_health: 'delivery_governance', talent_readiness: 'workforce_planning', demand: 'practice_planning',
};
const HORIZON_FOR_SITUATION: Record<Situation, HorizonDays> = {
  account_review: 90, qbr: 90, pursuit_planning: 90, delivery_governance: 30, renewal_watch: 90,
  practice_planning: 90, workforce_planning: 180, leadership_update: 90,
};

const find = <T>(rules: Array<[T, RegExp]>, text: string): T | null => rules.find(([, re]) => re.test(text))?.[0] ?? null;

/** Long pastes are cut: a mission is a sentence or two, and regex work stays bounded. */
export const MAX_INTENT_CHARS = 600;
export const cleanIntentText = (text: string) => text.normalize('NFKC').slice(0, MAX_INTENT_CHARS)
  .replace(/[‘’‛`]/g, "'").replace(/[“”„«»]/g, '"').replace(/[‐‑‒–]/g, '-').replace(/\bw\/\s?(?=\p{L})/giu, 'with ').replace(/\s+/g, ' ').trim();
/** "I work at Deloitte and I'm pitching to Humana" is about Humana: where the reader works is not the subject. */
const OWN_JOB = [
  /(?<!\p{L})(?:I|we)(?:'m| am| are|'re)? (?:(?:currently|used to|previously|now|still) )*work(?:ed|ing)? (?:at|for) [^,.;]{2,40}?(?:\s+(?:and|but)\s+|[,.;]\s+)(?=\S)/giu,
  /(?<!\p{L})I(?:'m| am|'ve| have)? (?:just )?(?:leaving|left|quit|quitting) [^,.;]{2,40}?(?:\s+(?:and|but|to|for)\s+|[,.;]\s+)(?=\S)/giu,
  // "My boss at Deloitte asked me to look at Humana"
  /(?<!\p{L})(?:[Mm]y|[Oo]ur) (?:[\p{L}-]+ )?(?:boss|manager|director|colleagues?|team) (?:at|in) (?:\p{Lu}[\p{L}\p{N}&.'-]*(?: (?:&|of|\p{Lu}[\p{L}\p{N}&.'-]*))*)(?=\s\p{Ll})/gu,
];
const withoutOwnJob = (text: string) => OWN_JOB.reduce((t, re) => t.replace(re, ', '), text);

export function readFacts(rawText: string): IntentFacts {
  const text = cleanIntentText(rawText);
  const horizon = parseHorizon(text);

  // The employer is the subject after all when no other name is left: "I work at Oracle, is it in trouble?"
  const others = withoutOwnJob(text);
  const other = others === text ? null : extractTarget(stripTime(others));
  let rest = other && (other.type === null || !/\bteam (?:at|in)\b/i.test(text)) ? others : text;
  let role: Role | null = null;
  for (const [r, re] of ROLE_RULES) {
    if (!re.test(rest)) continue;
    role = r;
    rest = rest.replace(re, ' , ');
    break;
  }
  const timeless = stripTime(rest);
  // "meeting ford tomorrow" is an appointment, "meeting rooms" is not.
  const found = extractTarget(timeless === rest ? rest : timeless.replace(/^\s*(meeting|meet|calling|visiting|visit) (?!with\b|the\b|an?\b|at\b|about\b|for\b|to\b|on\b|prep)(?=\p{L})/iu, '$1 with '));
  // Words inside the name say nothing about the question ("Best Buy" is not buying).
  const context = found ? rest.replace(found.text, ' , ') : rest;

  let situation = find(SITUATION_RULES, context);
  let question = find(QUESTION_RULES, context);
  // "Expand" in a skills question means the team, not the contract.
  if (question === 'renewal_expansion' && situation === 'workforce_planning') question = 'talent_readiness';
  const type = found ? found.type ?? typeFromContext(context) : null;
  if (type === 'regulation') {
    question = 'regulatory_pressure';
    if (situation === 'account_review') situation = null;
  }
  if (question === 'talent_readiness' && situation === null) situation = 'workforce_planning';
  return { target: found?.text ?? '', targetType: refineType(type, question), role, situation, question, horizon };
}

function typeFromContext(context: string): TargetType | null {
  if (has(`${LOSING_TO}|competitors?|rivals?|(?:compet(?:e|ing)|up) against|taking share`).test(context)) return 'competitor';
  if (has('prospects?|prospecting|pursuits?|pursu(?:e|ing)|pitch(?:es|ing)?|rfps?|rfis?|tenders?|new logo|break into|sell(?:ing)? (?:in)?to|bid(?:ding)?').test(context)) return 'prospect';
  if (has('clients?|customers?|accounts?|qbrs?|renew(?:s|al|als|ing)?').test(context)) return 'client';
  return null;
}

/** The same technology is a skill when the question is about people and an offering otherwise. */
function refineType(type: TargetType | null, question: BusinessQuestion | null): TargetType | null {
  if (type === 'offering' && question === 'talent_readiness') return 'capability';
  if (type === 'capability' && question !== null && question !== 'talent_readiness') return 'offering';
  return type;
}

/** Turns facts into a complete mission; anything the text left open comes from the target, then the role. */
export function completeMission(facts: IntentFacts, fallback: Role): Mission {
  const role = facts.role ?? fallback;
  const [roleSituation, roleQuestion] = DEFAULT_FOR_ROLE[role];
  const forTarget = facts.targetType ? FOR_TARGET[facts.targetType] : undefined;
  const business_situation = facts.situation
    ?? forTarget?.[0]
    ?? (facts.question && SITUATION_FOR_QUESTION[facts.question])
    ?? roleSituation;
  const business_question = facts.question
    ?? forTarget?.[1]
    ?? (facts.situation && QUESTION_FOR_SITUATION[facts.situation])
    ?? roleQuestion;
  return {
    role,
    business_situation,
    target_type: facts.targetType ?? 'client',
    target: facts.target,
    business_question,
    // A bare name gets the planning view; the near-term default belongs to an explicit delivery check.
    horizon_days: facts.horizon ?? (facts.situation ? HORIZON_FOR_SITUATION[facts.situation] : 90),
    selected_dimensions: defaultDimensions(role, business_situation, business_question),
  };
}

export function describeFacts(f: IntentFacts): string[] {
  return [
    f.target,
    f.target && f.targetType ? TARGET_TYPES[f.targetType].label : '',
    f.situation ? SITUATIONS[f.situation].label : '',
    f.question ? QUESTIONS[f.question].hint : '',
    f.horizon ? `Next ${f.horizon} days` : '',
    f.role ? `As a ${ROLES[f.role].label}` : '',
  ].filter(Boolean);
}

/** Two names to compare, once the time words are gone ("versus last year" is not a second name). */
export const readPair = (text: string) => splitPair(stripTime(cleanIntentText(text)));

export function parseIntentRules(text: string, fallback: Role): IntentResult {
  const pair = readPair(text);
  const first = pair?.[0] ?? text;
  const read = readFacts(first);
  const facts = pair && !read.target ? { ...read, target: first } : read;
  return { mission: completeMission(facts, fallback), understood: describeFacts(facts), method: 'rules', goal: readGoal(first, facts.target, facts.role), versus: pair?.[1] ?? null };
}

/** Whole-phrase question names, used by the follow-up parser ("compare with risk"). */
export function questionFromPhrase(phrase: string): BusinessQuestion | null {
  const p = stripPossessive(phrase.toLowerCase()).replace(/\b(?:the|question|view|lens|angle|side|mission|pressure|health|readiness)\b/g, '').trim();
  return find(QUESTION_PHRASES, p);
}
const QUESTION_PHRASES: Array<[BusinessQuestion, RegExp]> = [
  ['growth', /^(?:growth|growing|opportunity|opportunities)$/], ['risk', /^(?:risks?|account risk)$/], ['demand', /^demand$/],
  ['delivery_health', /^delivery(?: risk)?$/], ['competitive_pressure', /^(?:competit(?:ion|ors?|ive)|competitive threat)$/],
  ['renewal_expansion', /^(?:renewals?|expansion|(?:the )?renewal (?:and|or) expansion)$/], ['talent_readiness', /^(?:talent|skills|staffing|hiring)$/],
  ['regulatory_pressure', /^(?:regulat(?:ion|ions|ory)|compliance)$/],
];
