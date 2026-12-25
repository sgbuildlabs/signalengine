import type { DimensionId, SourceId } from '@/lib/types/contracts';

export interface SignalDef {
  signal_type: string;
  source: SourceId;
  label: string;
  unit: string;
  /** Sign of "more of this" for the overall picture at the target: +1 momentum, -1 pressure. */
  polarity: 1 | -1;
  /** EWMA smoothing factor. */
  alpha: number;
  /** A number of occurrences, so one more or fewer is ordinary. */
  count?: true;
  /** How each business dimension responds when this signal rises (-1..1). */
  loadings: Partial<Record<DimensionId, number>>;
  /** Plain-language meaning when above / below its usual level. */
  above: string;
  below: string;
}

const defs: SignalDef[] = [
  { signal_type: 'revenue_growth', source: 'EDGAR', label: 'Reported revenue growth', unit: '% year on year', polarity: 1, alpha: 0.5,
    loadings: { account_growth: 1, budget_pressure: -1, renewal_timing: 0.4, relationship_risk: -0.4, sector_headwinds: -0.6 },
    above: 'Revenue is growing faster than usual, which tends to loosen budgets.', below: 'Revenue growth has slowed, which tends to tighten budgets.' },
  { signal_type: 'operating_margin', source: 'EDGAR', label: 'Operating margin', unit: '% of revenue', polarity: 1, alpha: 0.5,
    loadings: { budget_pressure: -1, account_growth: 0.5, delivery_risk: -0.4, transformation_urgency: -0.5 },
    above: 'Margins are healthier than usual, so there is room to invest.', below: 'Margins are thinner than usual, so cost programmes become more likely.' },
  { signal_type: 'material_events', source: 'EDGAR', label: 'Material announcements', unit: '8-K filings', polarity: -1, alpha: 0.4, count: true,
    loadings: { executive_narrative: 1, relationship_risk: 0.5, delivery_risk: 0.4, transformation_urgency: 0.6, renewal_timing: 0.4 },
    above: 'The company is disclosing more material events than usual, a sign of change at the top.', below: 'Fewer material disclosures than usual suggest a settled period.' },
  { signal_type: 'news_velocity', source: 'GDELT', label: 'News volume', unit: 'share of global coverage', polarity: 1, alpha: 0.3,
    loadings: { executive_narrative: 0.8, offering_demand: 0.4, competitive_threat: 0.4, account_growth: 0.2 },
    above: 'Coverage is running above its normal level.', below: 'Coverage has gone quieter than normal.' },
  { signal_type: 'news_tone', source: 'GDELT', label: 'News tone', unit: 'average tone', polarity: 1, alpha: 0.3,
    loadings: { relationship_risk: -0.8, delivery_risk: -0.6, executive_narrative: 0.4, account_growth: 0.5, renewal_timing: 0.3 },
    above: 'Coverage is more positive than usual.', below: 'Coverage is more negative than usual.' },
  { signal_type: 'industrial_output', source: 'FRED', label: 'Industrial output', unit: 'index', polarity: 1, alpha: 0.4,
    loadings: { sector_headwinds: -1, budget_pressure: -0.4, account_growth: 0.3 },
    above: 'Industrial output is above its recent norm.', below: 'Industrial output is below its recent norm.' },
  { signal_type: 'credit_spread', source: 'FRED', label: 'Corporate credit spread', unit: 'percentage points', polarity: -1, alpha: 0.4,
    loadings: { sector_headwinds: 0.9, budget_pressure: 0.8 },
    above: 'Borrowing has become more expensive for companies, which delays discretionary spend.', below: 'Borrowing conditions are easier than usual.' },
  { signal_type: 'services_job_openings', source: 'FRED', label: 'Professional services openings', unit: 'thousands of openings', polarity: 1, alpha: 0.4,
    loadings: { talent_readiness: -1, offering_demand: 0.5, sector_headwinds: -0.4 },
    above: 'Firms are competing harder for professional services talent.', below: 'The professional services job market has loosened.' },
  { signal_type: 'public_attention', source: 'WIKIMEDIA', label: 'Public attention', unit: 'page views per day', polarity: 1, alpha: 0.3,
    loadings: { offering_demand: 0.8, executive_narrative: 0.5, competitive_threat: 0.4 },
    above: 'More people than usual are looking this up.', below: 'Fewer people than usual are looking this up.' },
  { signal_type: 'community_discussion', source: 'HACKERNEWS', label: 'Tech community discussion', unit: 'stories', polarity: 1, alpha: 0.3, count: true,
    loadings: { offering_demand: 0.6, competitive_threat: 0.6, transformation_urgency: 0.4 },
    above: 'Practitioners are discussing this more than usual.', below: 'Practitioners are discussing this less than usual.' },
  { signal_type: 'hiring_mentions', source: 'HACKERNEWS', label: 'Hiring mentions', unit: 'hiring comments', polarity: 1, alpha: 0.3, count: true,
    loadings: { talent_readiness: -0.8, account_growth: 0.4, transformation_urgency: 0.4 },
    above: 'Hiring talk is up, pointing to investment and tighter talent.', below: 'Hiring talk is down.' },
  { signal_type: 'regulatory_activity', source: 'FEDREG', label: 'Regulatory activity', unit: 'documents', polarity: -1, alpha: 0.3, count: true,
    loadings: { regulatory_pressure: 1, delivery_risk: 0.4, transformation_urgency: 0.4, budget_pressure: 0.2 },
    above: 'Regulators are publishing more on this than usual.', below: 'Regulatory activity is lighter than usual.' },
  { signal_type: 'open_source_activity', source: 'GITHUB', label: 'Open-source activity', unit: 'new projects', polarity: 1, alpha: 0.3, count: true,
    loadings: { offering_demand: 0.7, transformation_urgency: 0.5, competitive_threat: 0.5, talent_readiness: 0.4 },
    above: 'More new open-source projects than usual have appeared here.', below: 'Fewer new open-source projects than usual have appeared here.' },
  { signal_type: 'forum_discussion', source: 'REDDIT', label: 'Forum discussion', unit: 'posts', polarity: 1, alpha: 0.3, count: true,
    loadings: { offering_demand: 0.4, relationship_risk: 0.2 },
    above: 'Forum discussion is running above normal.', below: 'Forum discussion is running below normal.' },
];
export const SIGNALS: Record<string, SignalDef> = Object.fromEntries(defs.map((d) => [d.signal_type, d]));
export const SIGNAL_DEFS = defs;
