import type { RunRecord } from '@/lib/types/contracts';
import { memoryEntityKey } from '@/lib/types/keys';
import { toJsonb } from './json';
import { isoOrNull, memoryDelta } from './memory-reducer';

/** The rows save_run_record() writes. Field names are column names. */
export function buildSavePayload(record: RunRecord) {
  if (record.status !== 'completed') throw new TypeError('Only a completed run can be saved');
  const created = isoOrNull(record.created_at) ?? new Date().toISOString();
  const { output } = record.model;
  return toJsonb({
    run: {
      run_id: record.run_id,
      parent_run_id: record.parent_run_id,
      modification: record.modification,
      entity: memoryEntityKey(record.mission.target, record.evidence_mode),
      mission: record.mission,
      mission_type: record.mission.business_question,
      horizon_days: record.mission.horizon_days,
      evidence_mode: record.evidence_mode,
      composite: output.score,
      confidence: output.confidence,
      confidence_label: output.confidence_label,
      score_range_low: output.score_range_low,
      score_range_high: output.score_range_high,
      prior_run_id: record.memory_before.prior_run?.run_id ?? null,
      dimensions: Object.fromEntries(record.model.dimensions.map((d) => [d.id, d.intensity])),
      created_at: created,
      completed_at: isoOrNull(record.completed_at) ?? created,
      record,
    },
    raw_events: record.evidence.map((e) => ({
      source: e.source, title: e.title, source_url: e.url, external_id: e.external_id ?? null,
      published_at: isoOrNull(e.published_at), raw_json: e,
    })),
    signals: record.model.signals.filter((s) => Number.isFinite(s.raw_value)).map((s) => ({
      source: s.source, signal_type: s.signal_type, raw_value: s.raw_value, unit: s.unit, window_days: Math.round(s.window_days),
      z_score: s.z_score, ewma: s.ewma, momentum: s.momentum, cusum_state: s.cusum_state, decay_weight: s.decay_weight,
      reliability_weight: s.reliability_weight, final_weight: s.final_weight, contribution: s.contribution, confidence: s.confidence,
      source_url: s.source_url, raw_ref: s.raw_ref, trace: s.trace, ts: isoOrNull(s.timestamp) ?? created,
    })),
    source_attempts: record.sources.map((s) => ({
      source: s.source, status: s.status, error_message: s.message, records_returned: s.records_returned,
      started_at: isoOrNull(s.started_at), completed_at: isoOrNull(s.completed_at),
    })),
    explanation: output.explanation,
    allowed_numbers: output.allowed_numbers,
    memory: memoryDelta(record),
  });
}
