import { z } from 'zod';
import { missionSchema } from '@/lib/catalog/missions';
import { SOURCE_IDS } from '@/lib/catalog/sources';
import type { DimensionId, EntityMemory, SourceId } from '@/lib/types/contracts';
import { emptyMemory } from '@/lib/types/keys';
import { DIMENSIONS } from '@/lib/catalog/missions';

const num = z.number().finite();
const iso = z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)));
const evidence = z.array(z.object({ source: z.string().max(40), signal_type: z.string().max(60), contribution: num })).max(40);
const dimension = z.enum(Object.keys(DIMENSIONS) as [DimensionId, ...DimensionId[]]);

/** Memory the browser carries when there is no database. It only ever affects that browser's own runs. */
const memorySchema = z.object({
  beliefs: z.record(z.string().max(400), z.object({ mean: num, var: num.positive(), last_obs_ts: iso.nullable() })),
  weights: z.record(z.string().max(40), z.object({ hit_rate: num.min(0).max(1).nullable(), sample_n: num.int().min(0), observed_weight: num.min(0).nullable() })),
  hypotheses: z.array(z.object({
    hypothesis_id: z.string().max(100), entity: z.string().max(200), mission_type: z.string().max(60), horizon_days: num, dimension,
    direction: z.union([z.literal(1), z.literal(-1)]), claim: z.string().max(400),
    status: z.enum(['new', 'strengthening', 'weakening', 'stable', 'invalidated']),
    previous_confidence: num.nullable(), current_confidence: num, evidence_for: evidence, evidence_against: evidence,
    invalidation_conditions: z.array(z.string().max(300)).max(10), created_at: iso, updated_at: iso,
  })).max(100),
  forecasts: z.array(z.object({
    forecast_id: z.string().max(100), run_id: z.string().max(100), entity: z.string().max(200), mission_type: z.string().max(60),
    horizon_days: num, source: z.string().max(40), outcome_type: z.string().max(60), predicted: num, baseline: num,
    made_at: iso, horizon_end: iso, actual: num.nullable(), error: num.nullable(), resolved_at: iso.nullable(),
  })).max(500),
  prior_run: z.object({ run_id: z.string().max(100), created_at: iso, score: num.min(-100).max(100), confidence: num.min(0).max(1), dimensions: z.partialRecord(dimension, num.nullable()) }).nullable(),
  run_count: num.int().min(0).max(1_000_000),
});
export function parseMemory(value: unknown): EntityMemory {
  const r = memorySchema.safeParse(value);
  return r.success ? r.data : emptyMemory();
}

const evidenceMode = z.enum(['live', 'demo']).default('demo');
export const runRequestSchema = z.object({ mission: missionSchema, evidence_mode: evidenceMode, memory: z.unknown().optional() });
export const challengeSchema = z.object({
  run_id: z.uuid(), label: z.string().trim().min(1).max(120),
  exclude_sources: z.array(z.enum(SOURCE_IDS as [SourceId, ...SourceId[]])).min(1).max(SOURCE_IDS.length),
});
