import type { SourceGroup, SourceId, TargetType } from '@/lib/types/contracts';

export interface SourceDef {
  id: SourceId;
  group: SourceGroup;
  /** Business label shown to users. */
  label: string;
  /** Shown while collecting, e.g. "Reading company filings". */
  activity: string;
  provider: string;
  base_reliability: number;
  freshness_half_life_days: number;
  default_weight: number;
  default_weight_cap: number;
  /** Optional sources add evidence when they have some and never count as missing: not every company has contracts or vendors on record. */
  optional: boolean;
}

export const SOURCES: Record<SourceId, SourceDef> = {
  EDGAR: { id: 'EDGAR', group: 'filings', label: 'Company filings', activity: 'Reading company filings', provider: 'SEC EDGAR', base_reliability: 0.95, freshness_half_life_days: 60, default_weight: 0.4, default_weight_cap: 0.5, optional: false },
  GDELT: { id: 'GDELT', group: 'news', label: 'News coverage', activity: 'Scanning global news', provider: 'GDELT', base_reliability: 0.7, freshness_half_life_days: 14, default_weight: 0.22, default_weight_cap: 0.35, optional: false },
  FRED: { id: 'FRED', group: 'macro', label: 'Economic backdrop', activity: 'Checking the economic backdrop', provider: 'FRED, Federal Reserve Bank of St. Louis', base_reliability: 0.9, freshness_half_life_days: 60, default_weight: 0.14, default_weight_cap: 0.3, optional: false },
  WIKIMEDIA: { id: 'WIKIMEDIA', group: 'demand', label: 'Public attention', activity: 'Measuring public attention', provider: 'Wikipedia', base_reliability: 0.75, freshness_half_life_days: 14, default_weight: 0.14, default_weight_cap: 0.3, optional: false },
  HACKERNEWS: { id: 'HACKERNEWS', group: 'community', label: 'Talent and community', activity: 'Listening to the tech community', provider: 'Hacker News (Algolia)', base_reliability: 0.55, freshness_half_life_days: 14, default_weight: 0.1, default_weight_cap: 0.2, optional: false },
  FEDREG: { id: 'FEDREG', group: 'regulation', label: 'Regulation', activity: 'Reviewing regulatory activity', provider: 'US Federal Register', base_reliability: 0.9, freshness_half_life_days: 45, default_weight: 0.16, default_weight_cap: 0.3, optional: false },
  GITHUB: { id: 'GITHUB', group: 'innovation', label: 'Innovation activity', activity: 'Looking at open innovation', provider: 'GitHub search', base_reliability: 0.55, freshness_half_life_days: 30, default_weight: 0.1, default_weight_cap: 0.2, optional: false },
  REDDIT: { id: 'REDDIT', group: 'community', label: 'Forum discussion', activity: 'Reading forum discussion', provider: 'Reddit', base_reliability: 0.4, freshness_half_life_days: 7, default_weight: 0.06, default_weight_cap: 0.12, optional: true },
  USASPENDING: { id: 'USASPENDING', group: 'contracts', label: 'Government contracts', activity: 'Looking up government contracts', provider: 'USAspending.gov (contracts won under this name)', base_reliability: 0.9, freshness_half_life_days: 180, default_weight: 0.08, default_weight_cap: 0.2, optional: true },
  SECTOR: { id: 'SECTOR', group: 'sector', label: 'Sector conditions', activity: 'Checking conditions in the sector', provider: 'US Census Bureau and US Bureau of Labor Statistics', base_reliability: 0.85, freshness_half_life_days: 60, default_weight: 0.12, default_weight_cap: 0.25, optional: true },
  LCA: { id: 'LCA', group: 'vendors', label: 'Vendor staffing', activity: 'Finding out which vendors place people there', provider: 'US Department of Labor visa disclosure data', base_reliability: 0.7, freshness_half_life_days: 180, default_weight: 0.1, default_weight_cap: 0.2, optional: true },
  // The ones below bring facts to the page and no signals to the scores.
  PEERS: { id: 'PEERS', group: 'sector', label: 'Companies in the same field', activity: 'Comparing it with its field', provider: 'SEC EDGAR (figures of companies in the same field)', base_reliability: 0.9, freshness_half_life_days: 90, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
  SECSEARCH: { id: 'SECSEARCH', group: 'filings', label: 'Mentions in company filings', activity: 'Searching what other companies file', provider: 'SEC EDGAR full text search', base_reliability: 0.8, freshness_half_life_days: 60, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
  LOBBYING: { id: 'LOBBYING', group: 'regulation', label: 'Lobbying reports', activity: 'Reading its lobbying reports', provider: 'US lobbying reports (LDA.gov)', base_reliability: 0.85, freshness_half_life_days: 90, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
  TRIALS: { id: 'TRIALS', group: 'innovation', label: 'Clinical trials', activity: 'Looking up clinical trials', provider: 'ClinicalTrials.gov', base_reliability: 0.9, freshness_half_life_days: 90, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
  FDA: { id: 'FDA', group: 'regulation', label: 'Drug, device and food recalls', activity: 'Checking drug, device and food recalls', provider: 'openFDA', base_reliability: 0.9, freshness_half_life_days: 90, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
  CPSC: { id: 'CPSC', group: 'regulation', label: 'Consumer product recalls', activity: 'Checking consumer product recalls', provider: 'US Consumer Product Safety Commission', base_reliability: 0.9, freshness_half_life_days: 90, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
  NHTSA: { id: 'NHTSA', group: 'regulation', label: 'Vehicle recalls', activity: 'Checking vehicle recalls', provider: 'US National Highway Traffic Safety Administration', base_reliability: 0.9, freshness_half_life_days: 90, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
  GRANTS: { id: 'GRANTS', group: 'contracts', label: 'Open federal grants', activity: 'Finding open federal grants', provider: 'Grants.gov', base_reliability: 0.9, freshness_half_life_days: 60, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
  CISA: { id: 'CISA', group: 'regulation', label: 'Software flaws under attack', activity: 'Checking software flaws under attack', provider: 'US Cybersecurity and Infrastructure Security Agency', base_reliability: 0.9, freshness_half_life_days: 60, default_weight: 0.05, default_weight_cap: 0.1, optional: true },
};
export const SOURCE_IDS = Object.keys(SOURCES) as SourceId[];
export const EXPECTED_SOURCES = SOURCE_IDS.filter((id) => !SOURCES[id].optional);
export const isCompany = (type: TargetType) => type === 'client' || type === 'prospect' || type === 'competitor';
/** Sources that can say something about this kind of target. Only these count towards coverage. */
export const expectedSources = (type: TargetType): SourceId[] => EXPECTED_SOURCES.filter((id) => id !== 'EDGAR' || isCompany(type));

export const GROUP_LABELS: Record<SourceGroup, string> = {
  filings: 'Filings', news: 'News', macro: 'Economy', demand: 'Attention',
  community: 'Talent', regulation: 'Regulation', innovation: 'Innovation',
  contracts: 'Contracts', sector: 'Sector', vendors: 'Vendors',
};

/** Said by a record that was never searched, which is not the same as finding nothing. */
export const TOO_SHORT = 'This name is too short to search for reliably.';
