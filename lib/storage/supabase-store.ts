import type { SupabaseClient } from '@supabase/supabase-js';
import type { BeliefState, EntityMemory, Forecast, Hypothesis, PriorRunSummary, RunEvent, WeightState } from '@/lib/types/contracts';
import { memoryEntityKey } from '@/lib/types/keys';
import { unwrap } from './errors';
import { toJsonb } from './json';
import { isoOrNull, MAX_HYPOTHESES, MAX_OPEN_FORECASTS, MAX_RESOLVED_FORECASTS } from './memory-reducer';
import type { RunStore, StoredRun } from './run-store';
import { buildSavePayload } from './save-payload';

const PAGE = 500;
const isUuid = (v: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
/** PostgREST returns "+00:00" offsets; the rest of the code compares ISO strings ending in Z. */
const iso = (v: string) => isoOrNull(v) ?? v;

export interface MemoryRows {
  beliefs: Array<{ belief_key: string; posterior_mean: number; posterior_var: number; last_obs_ts: string | null }>;
  weights: Array<{ source: string } & WeightState>;
  hypotheses: Array<Hypothesis & { run_id: string | null; mission_id: string | null }>;
  open_forecasts: Forecast[];
  resolved_forecasts: Forecast[];
  prior_run: PriorRunSummary | null;
  run_count: number;
}

export function memoryFromRows(rows: MemoryRows): EntityMemory {
  return {
    beliefs: Object.fromEntries(rows.beliefs.map((b): [string, BeliefState] =>
      [b.belief_key, { mean: b.posterior_mean, var: b.posterior_var, last_obs_ts: isoOrNull(b.last_obs_ts) }])),
    weights: Object.fromEntries(rows.weights.map((w): [string, WeightState] =>
      [w.source, { hit_rate: w.hit_rate, sample_n: w.sample_n, observed_weight: w.observed_weight }])),
    hypotheses: rows.hypotheses.map(({ run_id: _run, mission_id: _mission, ...h }) => ({ ...h, created_at: iso(h.created_at), updated_at: iso(h.updated_at) })),
    forecasts: [...rows.open_forecasts, ...rows.resolved_forecasts].map((f) => ({
      ...f, made_at: iso(f.made_at), horizon_end: iso(f.horizon_end), resolved_at: isoOrNull(f.resolved_at),
    })),
    prior_run: rows.prior_run && { ...rows.prior_run, created_at: iso(rows.prior_run.created_at), dimensions: rows.prior_run.dimensions ?? {} },
    run_count: rows.run_count,
  };
}

/** Expects a service-role client, which bypasses RLS: every query below filters by user_id itself. */
export function createSupabaseStore(client: SupabaseClient): RunStore {
  return {
    async createRun({ runId, userId, mission, evidenceMode, parentRunId }) {
      unwrap(await client.from('runs').insert({
        run_id: runId, user_id: userId, parent_run_id: parentRunId ?? null, mission, evidence_mode: evidenceMode,
        entity: memoryEntityKey(mission.target, evidenceMode), mission_type: mission.business_question,
        horizon_days: mission.horizon_days, status: 'queued',
      }), 'create run');
    },

    async loadMemory({ userId, entityKey, mission }) {
      return memoryFromRows(unwrap(await client.rpc('load_entity_memory', {
        p_user_id: userId, p_entity: entityKey, p_mission_type: mission.business_question, p_horizon_days: mission.horizon_days,
        p_max_open: MAX_OPEN_FORECASTS, p_max_resolved: MAX_RESOLVED_FORECASTS, p_max_hypotheses: MAX_HYPOTHESES,
      }), 'load memory') as MemoryRows);
    },

    async appendEvents(userId, events) {
      if (!events.length) return;
      const rows = events.map(({ partial_result, ...e }) => toJsonb({ ...e, user_id: userId, partial_result: partial_result ?? null }));
      unwrap(await client.from('run_events').upsert(rows, { onConflict: 'run_id,seq', ignoreDuplicates: true }), 'append events');
    },

    async listEvents(userId, runId, afterSeq) {
      if (!isUuid(runId)) return [];
      const events: RunEvent[] = [];
      for (let after = afterSeq; ;) {
        const page = unwrap(await client.from('run_events')
          .select('run_id,seq,kind,agent,phase,detail,progress,partial_result,ts')
          .eq('user_id', userId).eq('run_id', runId).gt('seq', after).order('seq').limit(PAGE), 'list events') as RunEvent[];
        events.push(...page.map((e) => ({ ...e, ts: iso(e.ts) })));
        if (page.length < PAGE) return events;
        after = page[page.length - 1].seq;
      }
    },

    async saveRecord(userId, record) {
      unwrap(await client.rpc('save_run_record', { p_user_id: userId, p_payload: buildSavePayload(record) }), 'save run');
    },

    async failRun(userId, runId, message) {
      if (!isUuid(runId)) return;
      unwrap(await client.from('runs').update({ status: 'failed', error: message, completed_at: new Date().toISOString() })
        .eq('user_id', userId).eq('run_id', runId).in('status', ['queued', 'running']), 'mark run failed');
    },

    async getRun(userId, runId) {
      if (!isUuid(runId)) return null;
      return unwrap(await client.from('runs').select('status,mission,record,error')
        .eq('user_id', userId).eq('run_id', runId).not('mission', 'is', null).maybeSingle(), 'read run') as StoredRun | null;
    },

    async listRuns(userId, limit) {
      const rows = unwrap(await client.from('runs').select('record')
        .eq('user_id', userId).eq('status', 'completed').eq('is_challenge', false).not('record', 'is', null)
        .order('completed_at', { ascending: false }).limit(limit), 'list runs') as Array<Pick<StoredRun, 'record'>>;
      return rows.flatMap((r) => r.record ?? []);
    },

    async deleteRun(userId, runId) {
      if (!isUuid(runId)) return;
      unwrap(await client.rpc('delete_run', { p_user_id: userId, p_run_id: runId }), 'delete run');
    },

    async deleteSubject({ userId, entityKey, missionType }) {
      unwrap(await client.rpc('delete_subject', { p_user_id: userId, p_entity: entityKey, p_mission_type: missionType }), 'delete subject');
    },
  };
}
