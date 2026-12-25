import type { AgentResult, Forecast, Hypothesis, Mission, RunRecord } from '@/lib/types/contracts';
import { beliefKey, emptyMemory, entityKey } from '@/lib/types/keys';

export const USER_A = '00000000-0000-4000-8000-00000000000a';
export const USER_B = '00000000-0000-4000-8000-00000000000b';
export const runId = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const mission: Mission = {
  role: 'client_partner', business_situation: 'account_review', target_type: 'client', target: 'Northwind  Example',
  business_question: 'growth', horizon_days: 90, selected_dimensions: ['account_growth', 'budget_pressure'],
};

export const agentResult = (agent: string): AgentResult => ({
  agent, status: 'success', signals: [], errors: [], records_examined: 1, records_returned: 1, series: [], evidence: [],
});

export const forecast = (id: string, run: string, over: Partial<Forecast> = {}): Forecast => ({
  forecast_id: id, run_id: run, entity: entityKey(mission.target), mission_type: 'growth', horizon_days: 90, source: 'EDGAR',
  outcome_type: 'revenue_growth', predicted: 6.25, baseline: 5.5, made_at: '2026-01-01T09:00:00.000Z', horizon_end: '2026-04-01T09:00:00.000Z',
  actual: null, error: null, resolved_at: null, ...over,
});

export const hypothesis = (id: string, updated_at: string, over: Partial<Hypothesis> = {}): Hypothesis => ({
  hypothesis_id: id, entity: entityKey(mission.target), mission_type: 'growth', horizon_days: 90, dimension: 'account_growth', direction: 1,
  claim: 'Account growth is building', status: 'new', previous_confidence: null, current_confidence: 0.62,
  evidence_for: [{ source: 'EDGAR', signal_type: 'revenue_growth', contribution: 4.125 }], evidence_against: [],
  invalidation_conditions: ['Revenue growth falls back to its usual level'], created_at: updated_at, updated_at, ...over,
});

/** A complete, hand-written run: independent of the agents and the model stack. day shifts every date. */
export function makeRecord(n: number, day = 0, over: Partial<RunRecord> = {}): RunRecord {
  const at = (hour: number, plusDays = 0) => new Date(Date.UTC(2026, 0, 1 + day + plusDays, hour)).toISOString();
  const run_id = runId(n);
  const signal = {
    source: 'EDGAR', entity: entityKey(mission.target), signal_type: 'revenue_growth', raw_value: 5.123456789012345, unit: '% year on year',
    timestamp: at(0), window_days: 90, source_url: 'https://example.com/filing', raw_ref: 'edgar-1', trace: ['Collected from filings'],
  };
  return {
    run_id, parent_run_id: null, modification: null, mission, entity: { key: entityKey(mission.target), name: 'Northwind Example' },
    evidence_mode: 'live', storage_mode: 'supabase', status: 'completed', created_at: at(9), completed_at: at(10),
    sources: [
      { source: 'EDGAR', group: 'filings', status: 'success', records_returned: 3, message: null, started_at: at(9), completed_at: at(9) },
      { source: 'GDELT', group: 'news', status: 'failed', records_returned: 0, message: 'News coverage did not respond', started_at: null, completed_at: null },
    ],
    raw_signals: [signal], series: [{ source: 'EDGAR', signal_type: 'revenue_growth', points: [{ ts: at(0, -90), value: 4 }] }],
    evidence: [{ id: 'edgar-1', source: 'EDGAR', title: 'Annual report', url: 'https://example.com/filing', published_at: '2025-12-01', external_id: 'x-1' }],
    memory_before: emptyMemory(),
    model: {
      signals: [{ ...signal, z_score: 1.25, ewma: 5, momentum: 0.1, cusum_state: 'none', decay_weight: 0.9, reliability_weight: 0.95, final_weight: 0.25, contribution: 3.1, confidence: 0.8, trace: ['a', 'b'] }],
      dimensions: [{ id: 'account_growth', intensity: 0.123456789012345, previous: null, drivers: [] }, { id: 'budget_pressure', intensity: null, previous: null, drivers: [] }],
      output: {
        score: 12.3456789012345 + n, band: 'early_momentum', confidence: 0.61, confidence_label: 'medium', score_range_low: 5, score_range_high: 20, allowed_numbers: [12.3, 61],
        explanation: { weighted_reliability: 0.9, missing_data_penalty: 0.1, concentration_penalty: 0, dispersion: 0.2, cross_signal_adjustment: 0, expected_sources: ['EDGAR'], missing_sources: ['GDELT'] },
      },
      beliefs: [{
        key: beliefKey(entityKey(mission.target), 'growth', 'revenue_growth', 90), source: 'EDGAR', signal_type: 'revenue_growth',
        prior_mean: 0, prior_var: 1, obs_mean: 1.25, obs_var: 0.5, posterior_mean: 0.8333333333333333 + n, posterior_var: 0.3333333333333333, updated: true,
      }],
      hypotheses: [hypothesis('account_growth:up', at(9), { status: n === 1 ? 'new' : 'strengthening' })],
      forecasts: [forecast(`${run_id}:EDGAR:revenue_growth`, run_id, { made_at: at(9), horizon_end: at(9, 90) })],
      weights: { EDGAR: { hit_rate: 0.75, sample_n: 4 * n, observed_weight: 0.31, default_weight: 0.3, effective_weight: 0.302 } },
      sensitivity: [], trace: ['composite'], layers: [{ phase: 'l1', detail: 'Normalised 1 signal' }],
    },
    readout: {
      headline: 'Early momentum', bottom_line: 'b', role_implication: 'r', narration_source: 'template', confidence_text: 'Medium', confidence_reasons: [],
      dimensions: [], drivers: [], missing: [], next_checks: [], would_change: [], what_changed: [],
    },
    ...over,
  };
}
/** A run whose sources all failed: complete, but with nothing to judge. */
export function makeOutage(n: number, day = 0): RunRecord {
  const r = makeRecord(n, day);
  r.model.output = { ...r.model.output, score: 0, band: 'steady', explanation: { ...r.model.output.explanation, weighted_reliability: 0 } };
  r.model.dimensions = r.model.dimensions.map((d) => ({ ...d, intensity: null }));
  return r;
}
export const makeChallenge = (n: number, parent: number, day = 0) =>
  makeRecord(n, day, { parent_run_id: runId(parent), modification: { exclude_sources: ['EDGAR'], label: 'without company filings' } });
