import type { DimensionId, SourceId, TargetType } from '@/lib/types/contracts';

export interface SignalDef {
  signal_type: string;
  source: SourceId;
  label: string;
  unit: string;
  /** Sign of "more of this" for the overall picture at the target: +1 momentum, -1 pressure. */
  polarity: 1 | -1;
  /** EWMA smoothing factor. */
  alpha: number;
  /** Say within its source, relative to the source's main signals (1). */
  share?: number;
  /** A number of occurrences, so one more or fewer is ordinary. */
  count?: true;
  /** How each business dimension responds when this signal rises (-1..1). */
  loadings: Partial<Record<DimensionId, number>>;
  /** Plain-language meaning when above / below its usual level. */
  above: string;
  below: string;
  /** Other words for a competitor, where the signal is read from the other side. */
  rival?: { label: string; above: string; below: string };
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
  { signal_type: 'leadership_changes', source: 'EDGAR', label: 'Leadership and board filings', unit: 'filings', polarity: -1, alpha: 0.4, count: true, share: 0.5,
    loadings: { executive_narrative: 1, relationship_risk: 0.8, renewal_timing: 0.4, transformation_urgency: 0.4 },
    above: 'More filings than usual about executives, the board or their pay, so sponsors may be changing.', below: 'Fewer filings than usual about executives, the board or their pay.' },
  { signal_type: 'restructuring_events', source: 'EDGAR', label: 'Restructuring announcements', unit: 'filings', polarity: -1, alpha: 0.4, count: true, share: 0.5,
    loadings: { budget_pressure: 0.8, transformation_urgency: 0.8, delivery_risk: 0.4, relationship_risk: 0.4 },
    above: 'The company has announced more restructuring or write-downs than usual.', below: 'Fewer restructuring announcements than usual.' },
  { signal_type: 'deal_activity', source: 'EDGAR', label: 'Deals and major agreements', unit: 'filings', polarity: 1, alpha: 0.4, count: true, share: 0.35,
    loadings: { transformation_urgency: 0.6, account_growth: 0.5, executive_narrative: 0.4, offering_demand: 0.3 },
    above: 'The company has disclosed more major agreements or acquisitions than usual, which tends to create work.', below: 'Fewer major agreements or acquisitions than usual.' },
  { signal_type: 'rd_intensity', source: 'EDGAR', label: 'Research and development spend', unit: '% of revenue', polarity: 1, alpha: 0.5, share: 0.35,
    loadings: { offering_demand: 0.6, transformation_urgency: 0.5, account_growth: 0.3 },
    above: 'More of its revenue than usual goes into research and development, a sign of appetite to build.', below: 'Less of its revenue than usual goes into research and development.' },
  { signal_type: 'overhead_ratio', source: 'EDGAR', label: 'Overheads', unit: '% of revenue', polarity: -1, alpha: 0.5, share: 0.35,
    loadings: { budget_pressure: 0.6, transformation_urgency: 0.5 },
    above: 'Overheads take a bigger share of revenue than usual, which invites efficiency programmes.', below: 'Overheads take a smaller share of revenue than usual.' },
  { signal_type: 'restructuring_cost', source: 'EDGAR', label: 'Restructuring costs', unit: '% of revenue', polarity: -1, alpha: 0.5, share: 0.35,
    loadings: { budget_pressure: 0.8, transformation_urgency: 0.8, relationship_risk: 0.3 },
    above: 'Restructuring takes a bigger share of revenue than usual, so a cost programme is under way.', below: 'Restructuring takes a smaller share of revenue than usual.' },
  { signal_type: 'debt_level', source: 'EDGAR', label: 'Long-term debt', unit: '% of yearly revenue', polarity: -1, alpha: 0.5, share: 0.35,
    loadings: { budget_pressure: 0.7, renewal_timing: 0.2 },
    above: 'Long-term debt is higher than usual for its revenue, which leaves less room for discretionary spend.', below: 'Long-term debt is lower than usual for its revenue, which leaves more room to spend.' },
  { signal_type: 'cash_level', source: 'EDGAR', label: 'Cash in hand', unit: '% of yearly revenue', polarity: 1, alpha: 0.5, share: 0.35,
    loadings: { budget_pressure: -0.7, account_growth: 0.4 },
    above: 'Cash is higher than usual for its revenue.', below: 'Cash is lower than usual for its revenue, so spending may be watched more closely.' },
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
  { signal_type: 'federal_awards', source: 'USASPENDING', label: 'US government contracts', unit: 'million US dollars', polarity: 1, alpha: 0.4,
    loadings: { account_growth: 0.8, budget_pressure: -0.5, competitive_threat: 0.5, regulatory_pressure: 0.2 },
    above: 'It has won more US government contract money than usual.', below: 'It has won less US government contract money than usual.' },
  { signal_type: 'sector_outlook', source: 'SECTOR', label: 'Business conditions in the sector', unit: 'out of 100', polarity: 1, alpha: 0.4,
    loadings: { sector_headwinds: -1, budget_pressure: -0.5, account_growth: 0.5 },
    above: 'Firms in this sector rate their business better than usual.', below: 'Firms in this sector rate their business worse than usual.' },
  { signal_type: 'sector_ai_use', source: 'SECTOR', label: 'AI use in the sector', unit: '% of firms', polarity: 1, alpha: 0.4,
    loadings: { offering_demand: 0.9, transformation_urgency: 0.8, talent_readiness: -0.3 },
    above: 'More firms in the sector are using AI than before.', below: 'Fewer firms in the sector are using AI than before.' },
  { signal_type: 'sector_job_openings', source: 'SECTOR', label: 'Job openings in the sector', unit: 'thousands of openings', polarity: 1, alpha: 0.4,
    loadings: { sector_headwinds: -0.7, account_growth: 0.4, talent_readiness: -0.5 },
    above: 'Employers in the sector have more jobs open than usual.', below: 'Employers in the sector have fewer jobs open than usual.' },
  { signal_type: 'it_services_jobs', source: 'SECTOR', label: 'IT services employment', unit: 'thousands of jobs', polarity: 1, alpha: 0.4,
    loadings: { offering_demand: 0.7, talent_readiness: -0.6, sector_headwinds: -0.2 },
    above: 'IT services firms employ more people than usual, a sign of demand.', below: 'IT services firms employ fewer people than usual.' },
  { signal_type: 'it_services_revenue', source: 'SECTOR', label: 'IT services revenue', unit: '% year on year', polarity: 1, alpha: 0.5,
    loadings: { offering_demand: 1, competitive_threat: 0.3, sector_headwinds: -0.3 },
    above: 'Spending on IT services is growing faster than usual.', below: 'Spending on IT services is growing more slowly than usual.' },
  { signal_type: 'equipment_orders', source: 'SECTOR', label: 'Business equipment orders', unit: 'million US dollars', polarity: 1, alpha: 0.4,
    loadings: { sector_headwinds: -0.7, budget_pressure: -0.5, account_growth: 0.3 },
    above: 'Businesses are ordering more equipment than usual, a sign that investment is flowing.', below: 'Businesses are ordering less equipment than usual, a sign that investment is on hold.' },
  { signal_type: 'vendor_staffing', source: 'LCA', label: 'Outside IT staffing', unit: 'per 10,000 vendor placements', polarity: 1, alpha: 0.4,
    loadings: { offering_demand: 0.8, competitive_threat: 0.7, account_growth: 0.4, renewal_timing: 0.3 },
    above: 'Outside vendors are filing to place more people here than usual.', below: 'Outside vendors are filing to place fewer people here than usual.',
    rival: { label: 'Its IT placements at clients', above: 'It is filing to place more people at its clients than usual.', below: 'It is filing to place fewer people at its clients than usual.' } },
];
/** How the weight of a source is split between the signals it reported. */
export const shareOf = (signalType: string) => SIGNALS[signalType]?.share ?? 1;
export const SIGNALS: Record<string, SignalDef> = Object.fromEntries(defs.map((d) => [d.signal_type, d]));
export const SIGNAL_DEFS = defs;
/** What to call a signal and what it means, for this kind of target. */
export const wordingOf = (signalType: string, target: TargetType) => (target === 'competitor' ? SIGNALS[signalType].rival : undefined) ?? SIGNALS[signalType];
/** A label or sentence placed inside another one. Names such as "US" and "IT" keep their capitals. */
export const midSentence = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
