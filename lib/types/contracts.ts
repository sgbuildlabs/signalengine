/** Shared contracts. Every number a user sees originates in lib/model-stack. */

export type CusumState = 'none' | 'early_change' | 'confirmed_shift';

export type SourceId =
  | 'EDGAR' | 'GDELT' | 'FRED' | 'WIKIMEDIA' | 'HACKERNEWS' | 'FEDREG' | 'GITHUB' | 'REDDIT'
  | 'USASPENDING' | 'SECTOR' | 'LCA'
  | 'PEERS' | 'SECSEARCH' | 'LOBBYING' | 'TRIALS' | 'FDA' | 'CPSC' | 'NHTSA' | 'GRANTS' | 'CISA';

export type SourceGroup =
  | 'filings' | 'news' | 'macro' | 'demand' | 'community' | 'regulation' | 'innovation'
  | 'contracts' | 'sector' | 'vendors';

export interface Signal {
  source: string;
  entity: string;
  signal_type: string;
  raw_value: number;
  unit: string;
  /** Time of the newest data point behind the value (ISO). Drives decay and "is this new evidence?". */
  timestamp: string;
  window_days: number;
  source_url?: string | null;
  raw_ref?: string | null;
  z_score?: number | null;
  ewma?: number | null;
  momentum?: number | null;
  cusum_state?: CusumState | null;
  decay_weight?: number | null;
  reliability_weight?: number | null;
  final_weight?: number | null;
  contribution?: number | null;
  confidence?: number | null;
  /** Set by the model stack: false when history was too short or too flat to say what is usual. */
  judged?: boolean;
  trace: string[];
}

export interface HistoryPoint { ts: string; value: number }

/** Trailing history for one signal, oldest first, EXCLUDING the current observation. */
export interface SignalSeries {
  source: string;
  signal_type: string;
  points: HistoryPoint[];
}

/** A concrete public item (filing, article, document) a reader can open. */
export interface EvidenceItem {
  id: string;
  source: SourceId;
  title: string;
  url: string;
  published_at: string | null;
  external_id?: string | null;
  /** Which signals this item supports. Absent: every signal from its source. */
  signal_types?: string[];
  /** Set for events worth knowing before a meeting: what it can mean, in one plain sentence. */
  highlight?: string;
  /** What happened, as a code the brief understands: an 8-K item number such as "5.02". */
  event?: string;
  /** The company's own words. Always shown as a quotation, never as our finding. */
  quote?: string;
  /** An amount with the same period a year earlier. */
  figure?: Figure;
  /** Sentences from the document, word for word, by what they tell the reader. */
  said?: Said[];
  /** For an announcement of results: whether its text was read. False: it is listed, but we could not read it. Missing on older runs. */
  opened?: boolean;
  /** Days on which the last five results came out, newest first. They tell when the next are due. */
  results_dates?: string[];
  /** On the newest report: the quarter of the company's own year it is about. */
  fiscal?: { year: number; quarter: number; end: string };
  /** What a public record counts, lists or puts a date on. */
  record?: PublicRecord;
  /** How the total splits up, now and a year earlier, as the report tags it. */
  parts?: Parts;
  /** Amounts that came once, each with the sentence that gives it. */
  one_offs?: OneOff[];
  /** Operating profit as the company adjusts it, kept only when it adjusted nothing this time. */
  adjusted?: { value: number; prior: number };
  /** Visits and spend per visit on a year earlier, in percent. */
  traffic?: { visits: number; spend: number };
}
export interface Part { name: string; value: number; prior: number }
export interface Parts {
  by: 'segment' | 'region' | 'product';
  period: 'quarter' | 'year';
  /** Last day of the period. */
  end: string;
  currency: string;
  total: number;
  before: number;
  /** With `rest`, these add up to `total` and `before`. No part is the sum of others. */
  list: Part[];
  /** What the named parts leave over: head office, sales between parts, or parts too small to name. */
  rest?: Part;
  /** The part this page is about, when it is a division. */
  own?: string;
}
export interface OneOff {
  /** A refund of import duties, credits taken back, or a business it bought. */
  what: 'refund' | 'credits' | 'bought';
  on: 'sales' | 'profit';
  /** What it added to the figure in the quarter. Below zero when it lowered it. */
  amount: number;
  /** The business that was bought. */
  name?: string;
  /** The company calls it the main reason for this amount, not all of it. */
  mainly?: boolean;
  /** The sentence that says so. */
  text: string;
}
export interface Said {
  /** `sales_reason` is about the whole company; the plan ones come from a restructuring filing. */
  about: 'sales_reason' | 'regions' | 'margin_reason' | 'profit_reason' | 'overheads' | 'comparable' | 'leaving' | 'outlook' | 'plan_what' | 'plan_cost' | 'plan_when' | 'plan_savings';
  text: string;
}
export type RecordKind =
  | 'peers' | 'mentions' | 'lobbying' | 'trials' | 'recalls' | 'flaws'
  | 'grants_open' | 'grants_won' | 'contract_agencies' | 'contract_winners' | 'contract_ending' | 'rule_date';
export interface PublicRecord {
  kind: RecordKind;
  /** The newest period. */
  value: number | null;
  /** The same measure for the period before it, or the same period a year earlier. */
  prior: number | null;
  unit: 'count' | 'usd' | 'percent';
  /** The same as `prior`, with large companies counting for more. */
  weighted?: number;
  /** How many the figure is based on, such as the companies in a peer group. */
  of?: number;
  /** What the figure covers, as days. */
  since?: string;
  until?: string;
  /** Who is in it, most important first. */
  names?: Array<{ name: string; value?: number | null; url?: string; /** "for the Navy: help desk". */ note?: string; /** The day this one ends, when it cannot be extended as far as the record shows. */ ends?: string }>;
  /** The record's own words. Always shown as a quotation. */
  words?: string[];
  /** A day ahead on which something closes, starts or ends. */
  due?: { what: 'comments_close' | 'takes_effect' | 'applications_close' | 'contract_ends'; date: string };
}
export interface Figure {
  kind: 'sales' | 'operating_profit' | 'pretax_profit' | 'contracts' | 'backlog' | 'gross_profit' | 'net_result' | 'research_cost' | 'overhead_cost';
  /** Missing when the source gave only the change. */
  value: number | null;
  prior: number | null;
  /** Percent change on a year earlier. */
  change: number | null;
  currency: string;
  period: 'quarter' | 'year';
  /** Last day of the period, or null when the source did not say. */
  end: string | null;
  /** A one-time gain inside a profit, as the income statement names it. */
  gain?: { label: string; value: number };
  /** How many days each period has, when they differ by five or more: a 14-week quarter against one of 13. */
  days?: [now: number, prior: number];
  /** The figure of a year ago was changed since, so older growth rates belong to a differently built company. */
  restated?: boolean;
}

export interface Outcome {
  entity: string;
  mission_type: string;
  horizon_days: number;
  outcome_type: string;
  actual_value: number;
  observed_at: string;
  source: string;
}

export type AgentStatus = 'success' | 'partial' | 'failed' | 'skipped' | 'rate_limited' | 'no_data';

export interface AgentResult {
  agent: string;
  status: AgentStatus;
  signals: Signal[];
  errors: string[];
  records_examined: number;
  records_returned: number;
  series: SignalSeries[];
  evidence: EvidenceItem[];
  started_at?: string;
  completed_at?: string;
}

export interface ResolvedEntity {
  /** Stable lower-case key used for memory. */
  key: string;
  /** The name shown and searched for everywhere: "Microsoft", also when "microsft" was typed. */
  name: string;
  /** What was typed, when that is a different name and not just another spelling of capitals or the legal form. */
  typed?: string;
  ticker?: string | null;
  /** null: we read the list of listed companies and this is none of them. Missing: the list did not come. */
  cik?: string | null;
  /** null: there is no matching page. Missing: Wikipedia did not answer. */
  wikipedia_title?: string | null;
  /** A well-known company spelled almost like this. Only offered, because we could not check whether the name as typed exists. */
  maybe?: string;
  /** The name as registered, "NIKE, Inc.". */
  legal_name?: string | null;
  /** One or two sentences on who or what this is, from the page above. */
  description?: string | null;
  /** Taken for a company at first, but its page describes a subject such as a technology or an industry. */
  is_topic?: boolean;
  /** Several organisations go by this name, and nothing says which one was meant. */
  is_shared?: boolean;
  /** The company this is a division or a brand of. */
  parent?: string;
  /** Its page is about somebody, and people are not looked up here. */
  is_person?: boolean;
}

// ---------- Mission ----------
export type Role =
  | 'client_partner' | 'delivery_leader' | 'practice_lead' | 'sales_leader'
  | 'industry_lead' | 'talent_leader' | 'pmo_ops';
export type Situation =
  | 'account_review' | 'qbr' | 'pursuit_planning' | 'delivery_governance'
  | 'renewal_watch' | 'practice_planning' | 'workforce_planning' | 'leadership_update';
export type TargetType =
  | 'client' | 'prospect' | 'competitor' | 'sector' | 'offering' | 'capability' | 'regulation' | 'geography';
export type BusinessQuestion =
  | 'growth' | 'risk' | 'demand' | 'delivery_health' | 'competitive_pressure'
  | 'renewal_expansion' | 'talent_readiness' | 'regulatory_pressure';
export type DimensionId =
  | 'account_growth' | 'budget_pressure' | 'delivery_risk' | 'relationship_risk'
  | 'regulatory_pressure' | 'transformation_urgency' | 'competitive_threat' | 'talent_readiness'
  | 'offering_demand' | 'renewal_timing' | 'executive_narrative' | 'sector_headwinds';
export type HorizonDays = 30 | 90 | 180;

export interface Mission {
  role: Role;
  business_situation: Situation;
  target_type: TargetType;
  target: string;
  business_question: BusinessQuestion;
  horizon_days: HorizonDays;
  selected_dimensions: DimensionId[];
  /** What the reader typed, when it says more than the target does. */
  question?: string;
}
/** Internal mission_type == business_question. Never shown to users. */

// ---------- Memory carried between runs ----------
export interface BeliefState {
  mean: number;
  var: number;
  /** Timestamp of the newest evidence already absorbed, so re-running never double counts. */
  last_obs_ts: string | null;
}
export interface WeightState {
  hit_rate: number | null;
  sample_n: number;
  observed_weight: number | null;
}
export type HypothesisStatus = 'new' | 'strengthening' | 'weakening' | 'stable' | 'invalidated';
export interface HypothesisEvidence { source: string; signal_type: string; contribution: number }
export interface Hypothesis {
  hypothesis_id: string;
  entity: string;
  mission_type: string;
  horizon_days: number;
  dimension: DimensionId;
  /** +1: the dimension is rising, -1: easing. */
  direction: 1 | -1;
  claim: string;
  status: HypothesisStatus;
  previous_confidence: number | null;
  current_confidence: number;
  evidence_for: HypothesisEvidence[];
  evidence_against: HypothesisEvidence[];
  invalidation_conditions: string[];
  created_at: string;
  updated_at: string;
}
export interface Forecast {
  forecast_id: string;
  run_id: string;
  entity: string;
  mission_type: string;
  horizon_days: number;
  source: string;
  /** Equals the signal_type it predicts, so predicted and actual types always match. */
  outcome_type: string;
  predicted: number;
  /** Raw value when the forecast was made; direction = sign(predicted - baseline). */
  baseline: number;
  made_at: string;
  horizon_end: string;
  actual: number | null;
  error: number | null;
  resolved_at: string | null;
}
export interface PriorRunSummary {
  run_id: string;
  created_at: string;
  score: number;
  confidence: number;
  dimensions: Partial<Record<DimensionId, number | null>>;
}
export interface EntityMemory {
  /** key: beliefKey() */
  beliefs: Record<string, BeliefState>;
  /** key: source */
  weights: Record<string, WeightState>;
  hypotheses: Hypothesis[];
  forecasts: Forecast[];
  prior_run: PriorRunSummary | null;
  run_count: number;
}

// ---------- Model output ----------
export interface CompositeResult {
  score: number;
  confidence: number;
  missing_data_penalty: number;
  concentration_penalty: number;
  contributions: Array<{ signal_key: string; contribution: number }>;
  traces: string[];
}
export interface DimensionScore {
  id: DimensionId;
  /** Loading-aligned weighted mean z. Positive = rising. null = nothing informs it. */
  intensity: number | null;
  /** Prior run's intensity, when known. */
  previous: number | null;
  drivers: Array<{ source: string; signal_type: string; share: number }>;
}
export interface BeliefUpdate {
  key: string;
  source: string;
  signal_type: string;
  prior_mean: number;
  prior_var: number;
  obs_mean: number;
  obs_var: number;
  posterior_mean: number;
  posterior_var: number;
  /** false when the evidence was already absorbed by an earlier run. */
  updated: boolean;
}
export interface SensitivityItem {
  source: string;
  signal_type: string;
  /** Composite score if this signal sat at its usual level (z = 0). */
  score_without: number;
  changes_band: boolean;
  /** z at which the overall band would change, other things equal; null if out of [-4, 4]. */
  flip_z: number | null;
}
export type ScoreBand = 'strong_pressure' | 'early_pressure' | 'steady' | 'early_momentum' | 'strong_momentum';
export type ConfidenceLabel = 'low' | 'medium' | 'high';
export interface ModelOutput {
  score: number;
  band: ScoreBand;
  confidence: number;
  confidence_label: ConfidenceLabel;
  score_range_low: number;
  score_range_high: number;
  allowed_numbers: number[];
  explanation: {
    weighted_reliability: number;
    missing_data_penalty: number;
    concentration_penalty: number;
    dispersion: number;
    cross_signal_adjustment: number;
    expected_sources: string[];
    missing_sources: string[];
  };
}
export interface ModelRunResult {
  signals: Signal[];
  dimensions: DimensionScore[];
  output: ModelOutput;
  beliefs: BeliefUpdate[];
  hypotheses: Hypothesis[];
  forecasts: Forecast[];
  weights: Record<string, WeightState & { default_weight: number; effective_weight: number }>;
  sensitivity: SensitivityItem[];
  /** Run-level trace lines (composite, packaging, interrogation...). */
  trace: string[];
  /** One entry per layer, in order, for the progress view. */
  layers: Array<{ phase: string; detail: string }>;
}

// ---------- Run ----------
export type EvidenceMode = 'live' | 'demo';
export type StorageMode = 'supabase' | 'ephemeral';
export type RunStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface SourceOutcome {
  source: SourceId;
  group: SourceGroup;
  status: AgentStatus;
  records_returned: number;
  /** Plain-language reason when not successful. */
  message: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export type RunEventKind =
  | 'milestone' | 'agent_update' | 'agent_error' | 'model_update' | 'trace_update' | 'narration' | 'done';
export interface RunEvent {
  run_id: string;
  /** Monotonic within a run. */
  seq: number;
  kind: RunEventKind;
  agent: string | null;
  phase: string;
  detail: string;
  progress: number;
  partial_result?: unknown;
  ts: string;
}

/** A challenge applied to an existing run's evidence. */
export interface Modification {
  exclude_sources: SourceId[];
  label: string;
}

export interface RunRecord {
  run_id: string;
  parent_run_id: string | null;
  modification: Modification | null;
  mission: Mission;
  entity: ResolvedEntity;
  evidence_mode: EvidenceMode;
  storage_mode: StorageMode;
  status: RunStatus;
  created_at: string;
  completed_at: string | null;
  sources: SourceOutcome[];
  /** Signals exactly as agents returned them (pre-model), so challenges can re-score them. */
  raw_signals: Signal[];
  series: SignalSeries[];
  evidence: EvidenceItem[];
  /** Memory as it stood before this run; challenges re-score against the same priors. */
  memory_before: EntityMemory;
  model: ModelRunResult;
  readout: Readout;
  /** Which reading rules it was collected under. Missing on briefs from before they were counted. */
  rules?: number;
  /** A cited web study, written by an AI. Added by the reader's browser once it arrives. */
  research?: Research;
}
export interface ResearchSource { url: string; title: string }
export interface ResearchFinding { title: string; detail: string; date: string | null; tone: 'good' | 'hard' | 'ask'; /** Never empty. The page that supports most of it comes first. */ sources: ResearchSource[] }
export interface Research {
  headline: string;
  why: string;
  findings: ResearchFinding[];
  actions: Array<{ reader: 'anyone' | 'sell' | 'buy' | 'compete' | 'join'; label: string; text: string }>;
  /** Only days ahead that a page states. */
  watch: Array<{ text: string; date: string; url: string }>;
  unknown: string;
  made_at: string;
}

// ---------- Readout (plain language) ----------
export type WatchLevel = 'act' | 'watch' | 'steady' | 'unknown';
export interface ReadoutDimension {
  id: DimensionId;
  label: string;
  state: string;
  rationale: string;
  watch: WatchLevel;
  /** Labels of the signals that move this dimension most. */
  driven_by: string[];
  intensity: number | null;
  /** 'better' | 'worse' from the reader's viewpoint, for colour. */
  tone: 'favourable' | 'pressure' | 'neutral';
  change: 'up' | 'down' | 'same' | 'new' | null;
}
export interface ReadoutDriver {
  source: SourceId;
  group: SourceGroup;
  signal_type: string;
  title: string;
  observed: string;
  meaning: string;
  effect: 'supports_momentum' | 'adds_pressure' | 'neutral';
  strength: 'strong' | 'moderate' | 'slight';
  series: number[];
  current: number;
  evidence_ids: string[];
  /** Public page or data behind the number, when there is one. */
  source_url: string | null;
}
export interface Readout {
  headline: string;
  bottom_line: string;
  role_implication: string;
  narration_source: 'template' | 'llm';
  confidence_text: string;
  confidence_reasons: string[];
  dimensions: ReadoutDimension[];
  drivers: ReadoutDriver[];
  missing: Array<{ source: SourceId; group: SourceGroup; label: string; reason: string }>;
  next_checks: string[];
  would_change: string[];
  what_changed: string[];
}
