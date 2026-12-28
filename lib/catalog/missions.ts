import { z } from 'zod';
import type { BusinessQuestion, DimensionId, Mission, Role, Situation, TargetType } from '@/lib/types/contracts';

type Opt = { label: string; hint: string };

export const ROLES: Record<Role, Opt> = {
  client_partner: { label: 'Client Partner', hint: 'Protect and grow strategic accounts' },
  delivery_leader: { label: 'Delivery Leader', hint: 'Keep delivery healthy, see escalations early' },
  practice_lead: { label: 'Practice Lead', hint: 'Invest in the right offerings' },
  sales_leader: { label: 'Sales Leader', hint: 'Focus sellers on accounts that are moving' },
  industry_lead: { label: 'Industry Lead', hint: 'Brief leadership on sector shifts' },
  talent_leader: { label: 'Talent Leader', hint: 'Match skills and staffing to demand' },
  pmo_ops: { label: 'PMO / Account Ops', hint: 'Keep account intelligence consistent' },
};
export const SITUATIONS: Record<Situation, Opt> = {
  account_review: { label: 'Account review', hint: 'What changed before I meet leadership' },
  qbr: { label: 'QBR', hint: 'Quarterly business review' },
  pursuit_planning: { label: 'Pursuit planning', hint: 'Where and when to pursue' },
  delivery_governance: { label: 'Delivery governance', hint: 'External pressure on delivery' },
  renewal_watch: { label: 'Renewal watch', hint: 'Signals ahead of a renewal' },
  practice_planning: { label: 'Practice planning', hint: 'Where demand is forming' },
  workforce_planning: { label: 'Workforce planning', hint: 'Capability demand and timing' },
  leadership_update: { label: 'Leadership update', hint: 'A short brief for leaders' },
};
export const TARGET_TYPES: Record<TargetType, Opt> = {
  client: { label: 'Client', hint: 'An account you serve' },
  prospect: { label: 'Prospect', hint: 'An account you want' },
  competitor: { label: 'Competitor', hint: 'A firm you compete with' },
  sector: { label: 'Sector', hint: 'An industry' },
  offering: { label: 'Offering', hint: 'Something you sell' },
  capability: { label: 'Capability', hint: 'A skill or technology' },
  regulation: { label: 'Regulation', hint: 'A rule or regulator' },
  geography: { label: 'Geography', hint: 'A country or region' },
};
export const QUESTIONS: Record<BusinessQuestion, Opt> = {
  growth: { label: 'Is there room to grow?', hint: 'Growth' },
  risk: { label: 'Is risk building?', hint: 'Risk' },
  demand: { label: 'Is demand forming?', hint: 'Demand' },
  delivery_health: { label: 'Could delivery come under pressure?', hint: 'Delivery health' },
  competitive_pressure: { label: 'Are competitors moving?', hint: 'Competitive pressure' },
  renewal_expansion: { label: 'Is the renewal safe, or expandable?', hint: 'Renewal and expansion' },
  talent_readiness: { label: 'Do we have the right skills?', hint: 'Talent readiness' },
  regulatory_pressure: { label: 'Is regulation tightening?', hint: 'Regulatory pressure' },
};
/** rising: what it means for the reader when the dimension goes up. */
export const DIMENSIONS: Record<DimensionId, { label: string; rising: 'favourable' | 'pressure' }> = {
  account_growth: { label: 'Account growth', rising: 'favourable' },
  budget_pressure: { label: 'Budget pressure', rising: 'pressure' },
  delivery_risk: { label: 'Delivery risk', rising: 'pressure' },
  relationship_risk: { label: 'Relationship risk', rising: 'pressure' },
  regulatory_pressure: { label: 'Regulatory pressure', rising: 'pressure' },
  transformation_urgency: { label: 'Transformation urgency', rising: 'favourable' },
  competitive_threat: { label: 'Competitive threat', rising: 'pressure' },
  talent_readiness: { label: 'Talent readiness', rising: 'favourable' },
  offering_demand: { label: 'Offering demand', rising: 'favourable' },
  renewal_timing: { label: 'Renewal timing', rising: 'favourable' },
  executive_narrative: { label: 'Executive narrative', rising: 'favourable' },
  sector_headwinds: { label: 'Sector headwinds', rising: 'pressure' },
};
export const HORIZONS = {
  30: { label: '30 days', hint: 'Near term' },
  90: { label: '90 days', hint: 'Planning view' },
  180: { label: '180 days', hint: 'Strategic view' },
} as const;

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]];

export const missionSchema = z.object({
  role: z.enum(keys(ROLES)),
  business_situation: z.enum(keys(SITUATIONS)),
  target_type: z.enum(keys(TARGET_TYPES)),
  target: z.string().trim().min(2, 'Name an account, sector or theme to watch.').max(120)
    .regex(/[\p{L}\p{N}]/u, 'Name an account, sector or theme to watch.'),
  business_question: z.enum(keys(QUESTIONS)),
  horizon_days: z.union([z.literal(30), z.literal(90), z.literal(180)]),
  selected_dimensions: z.array(z.enum(keys(DIMENSIONS))).min(1).max(12)
    .transform((d) => [...new Set(d)]),
  question: z.string().trim().min(2).max(600).optional(),
}) satisfies z.ZodType<Mission, unknown>;

const roleDims: Record<Role, DimensionId[]> = {
  client_partner: ['account_growth', 'relationship_risk', 'budget_pressure', 'executive_narrative', 'renewal_timing'],
  delivery_leader: ['delivery_risk', 'budget_pressure', 'regulatory_pressure', 'relationship_risk', 'talent_readiness'],
  practice_lead: ['offering_demand', 'competitive_threat', 'transformation_urgency', 'talent_readiness', 'sector_headwinds'],
  sales_leader: ['account_growth', 'offering_demand', 'budget_pressure', 'competitive_threat', 'transformation_urgency'],
  industry_lead: ['sector_headwinds', 'regulatory_pressure', 'budget_pressure', 'transformation_urgency', 'executive_narrative'],
  talent_leader: ['talent_readiness', 'offering_demand', 'transformation_urgency', 'sector_headwinds', 'competitive_threat'],
  pmo_ops: ['account_growth', 'delivery_risk', 'relationship_risk', 'budget_pressure', 'executive_narrative'],
};
const situationDims: Record<Situation, DimensionId[]> = {
  account_review: ['account_growth', 'relationship_risk'], qbr: ['account_growth', 'executive_narrative'],
  pursuit_planning: ['offering_demand', 'transformation_urgency'], delivery_governance: ['delivery_risk', 'regulatory_pressure'],
  renewal_watch: ['renewal_timing', 'budget_pressure'], practice_planning: ['offering_demand', 'competitive_threat'],
  workforce_planning: ['talent_readiness', 'offering_demand'], leadership_update: ['executive_narrative', 'sector_headwinds'],
};
export const QUESTION_DIMENSION: Record<BusinessQuestion, DimensionId> = {
  growth: 'account_growth', risk: 'relationship_risk', demand: 'offering_demand', delivery_health: 'delivery_risk',
  competitive_pressure: 'competitive_threat', renewal_expansion: 'renewal_timing', talent_readiness: 'talent_readiness',
  regulatory_pressure: 'regulatory_pressure',
};
/** Question first, then situation, then role; at most seven so the readout stays scannable. */
export function defaultDimensions(role: Role, situation: Situation, question: BusinessQuestion): DimensionId[] {
  return [...new Set([QUESTION_DIMENSION[question], ...situationDims[situation], ...roleDims[role]])].slice(0, 7);
}

export interface MissionTemplate { id: string; title: string; blurb: string; sample: string; mission: Omit<Mission, 'target' | 'selected_dimensions'> }
/** Samples are fictional so demo evidence never makes claims about a real company. */
export const TEMPLATES: MissionTemplate[] = [
  { id: 'qbr', title: 'Prepare a QBR', blurb: 'What changed around the client this quarter', sample: 'Northwind Retail',
    mission: { role: 'client_partner', business_situation: 'qbr', target_type: 'client', business_question: 'growth', horizon_days: 90 } },
  { id: 'growth', title: 'Watch a strategic client', blurb: 'Expansion and relationship signals, early', sample: 'Meridian Bank',
    mission: { role: 'client_partner', business_situation: 'account_review', target_type: 'client', business_question: 'renewal_expansion', horizon_days: 180 } },
  { id: 'delivery', title: 'Spot delivery risk', blurb: 'Outside pressure that could reach your programme', sample: 'Halden Energy',
    mission: { role: 'delivery_leader', business_situation: 'delivery_governance', target_type: 'client', business_question: 'delivery_health', horizon_days: 30 } },
  { id: 'competitor', title: 'Track a competitor', blurb: 'Where they are gaining ground', sample: 'Corvus Digital',
    mission: { role: 'sales_leader', business_situation: 'pursuit_planning', target_type: 'competitor', business_question: 'competitive_pressure', horizon_days: 90 } },
  { id: 'demand', title: 'Read practice demand', blurb: 'Whether interest in an offering is forming', sample: 'Cloud migration',
    mission: { role: 'practice_lead', business_situation: 'practice_planning', target_type: 'offering', business_question: 'demand', horizon_days: 90 } },
  { id: 'workforce', title: 'Plan the workforce', blurb: 'Skills that are heating up or cooling', sample: 'Data engineering',
    mission: { role: 'talent_leader', business_situation: 'workforce_planning', target_type: 'capability', business_question: 'talent_readiness', horizon_days: 180 } },
  { id: 'regulation', title: 'Follow regulation', blurb: 'Rules that could reshape client priorities', sample: 'Payments regulation',
    mission: { role: 'industry_lead', business_situation: 'leadership_update', target_type: 'regulation', business_question: 'regulatory_pressure', horizon_days: 180 } },
];
