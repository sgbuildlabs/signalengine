import { midSentence, wordingOf } from '@/lib/catalog/signals';
import { DIMENSIONS } from '@/lib/catalog/missions';
import type {
  BeliefUpdate, DimensionId, DimensionScore, Hypothesis, HypothesisEvidence, HypothesisStatus, Mission, Signal, TargetType,
} from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { loadingOf } from './dimensions';
import { byKey, clamp, MOVING, normalCdf, stableId, sum } from './util';

const MEANINGFUL_CHANGE = 0.05;

const CLAIMS: Record<DimensionId, { rising: string; easing: string }> = {
  account_growth: { rising: 'Room to grow is opening up', easing: 'Room to grow is narrowing' },
  budget_pressure: { rising: 'Budget pressure is building', easing: 'Budget pressure is easing' },
  delivery_risk: { rising: 'Outside pressure on delivery is building', easing: 'Outside pressure on delivery is easing' },
  relationship_risk: { rising: 'Relationship risk is building', easing: 'Relationship risk is easing' },
  regulatory_pressure: { rising: 'Regulatory pressure is building', easing: 'Regulatory pressure is easing' },
  transformation_urgency: { rising: 'Urgency to transform is building', easing: 'Urgency to transform is fading' },
  competitive_threat: { rising: 'Competitive pressure is building', easing: 'Competitive pressure is easing' },
  talent_readiness: { rising: 'Access to the right skills is improving', easing: 'Access to the right skills is getting harder' },
  offering_demand: { rising: 'Demand is forming', easing: 'Demand is cooling' },
  renewal_timing: { rising: 'Conditions for a renewal conversation are improving', easing: 'Conditions for a renewal conversation are weakening' },
  executive_narrative: { rising: 'The leadership story is gaining momentum', easing: 'The leadership story is going quiet' },
  sector_headwinds: { rising: 'Sector headwinds are building', easing: 'Sector headwinds are easing' },
};
const ORGANISATIONS: TargetType[] = ['client', 'prospect', 'competitor'];

function claimFor(id: DimensionId, direction: 1 | -1, mission: Mission): string {
  const verb = CLAIMS[id][direction === 1 ? 'rising' : 'easing'];
  const target = mission.target.trim();
  // A competitor is where the pressure comes from, not where it lands.
  if (id === 'competitive_threat' && mission.target_type === 'competitor') return verb.replace('pressure', () => `pressure from ${target}`);
  const at = id !== 'sector_headwinds' && ORGANISATIONS.includes(mission.target_type) ? 'at' : 'around';
  return `${verb} ${at} ${target}`;
}

/** Says only what updateHypotheses really checks: the drivers taken together, twice in a row, or a clear reversal. */
function invalidationFor(id: DimensionId, evidenceFor: HypothesisEvidence[], target: TargetType): string[] {
  const led = evidenceFor.slice(0, 2).map((e) => midSentence(wordingOf(e.signal_type, target).label)).join(' and ');
  return [
    `The signals behind this, led by ${led}, together return to their usual level and stay there on the next fresh reading.`,
    `New evidence on ${DIMENSIONS[id].label.toLowerCase()} points clearly the other way.`,
  ];
}

export function updateHypotheses(input: {
  runId: string; entityKey: string; mission: Mission; nowIso: string;
  /** Signals with a usable baseline, already weighed. */
  signals: Signal[]; dimensions: DimensionScore[]; beliefs: BeliefUpdate[];
  runConfidence: number; prior: Hypothesis[];
}): Hypothesis[] {
  const { runId, entityKey, mission, nowIso, signals, dimensions, beliefs, runConfidence } = input;
  const beliefBySignal = new Map(beliefs.map((b) => [signalKey(b), b]));
  const live = input.prior
    .filter((h) => h.status !== 'invalidated' && h.entity === entityKey
      && h.mission_type === mission.business_question && h.horizon_days === mission.horizon_days)
    .sort((a, b) => byKey(b.updated_at, a.updated_at) || byKey(a.hypothesis_id, b.hypothesis_id));

  /**
   * How far the accumulated beliefs behind this dimension support the direction: the weighted
   * probability that each driver's next reading lands on the supporting side of normal, halved at worst
   * when run confidence is low. Including obs_var keeps repeated readings from hardening into certainty.
   */
  const confidenceIn = (id: DimensionId, direction: 1 | -1): number => {
    const parts = signals.flatMap((s) => {
      const loading = loadingOf(s, id);
      const b = beliefBySignal.get(signalKey(s));
      const weight = Math.abs(loading) * (s.final_weight ?? 0);
      return b && weight > 0
        ? [{ weight, p: normalCdf((direction * Math.sign(loading) * b.posterior_mean) / Math.sqrt(b.posterior_var + b.obs_var)) }] : [];
    });
    const total = sum(parts.map((p) => p.weight));
    const support = total > 0 ? sum(parts.map((p) => p.weight * p.p)) / total : 0.5;
    return clamp(support * (0.5 + 0.5 * runConfidence), 0.05, 0.95);
  };

  /** Re-runs on evidence already absorbed must not count as a second reading. */
  const hasFreshEvidence = (id: DimensionId) => signals.some((s) =>
    loadingOf(s, id) !== 0 && (s.final_weight ?? 0) > 0 && beliefBySignal.get(signalKey(s))?.updated);

  return dimensions.flatMap((dim): Hypothesis[] => {
    const prior = live.find((h) => h.dimension === dim.id);
    // Without fresh evidence a doubt already raised stands: it is neither confirmed nor cleared.
    const carried: HypothesisStatus = prior?.status === 'weakening' ? 'weakening' : 'stable';
    // Nothing to judge it with this time: keep it in the ledger exactly where it stood.
    if (dim.intensity === null) return prior ? [{ ...prior, status: carried, previous_confidence: prior.current_confidence }] : [];

    const intensity = dim.intensity;
    const strong = Math.abs(intensity) >= MOVING;
    const evidence = (direction: 1 | -1) => {
      const all = dim.drivers.filter((d) => d.share !== 0)
        .map((d) => ({ source: d.source, signal_type: d.signal_type, contribution: d.share }));
      return {
        evidence_for: all.filter((e) => Math.sign(e.contribution) === direction),
        evidence_against: all.filter((e) => Math.sign(e.contribution) !== direction),
      };
    };
    const create = (): Hypothesis => {
      const direction = intensity > 0 ? 1 : -1;
      const ev = evidence(direction);
      return {
        hypothesis_id: stableId('hypothesis', entityKey, mission.business_question, mission.horizon_days, dim.id, direction, runId),
        entity: entityKey, mission_type: mission.business_question, horizon_days: mission.horizon_days,
        dimension: dim.id, direction, claim: claimFor(dim.id, direction, mission), status: 'new',
        previous_confidence: null, current_confidence: confidenceIn(dim.id, direction), ...ev,
        invalidation_conditions: invalidationFor(dim.id, ev.evidence_for, mission.target_type), created_at: nowIso, updated_at: nowIso,
      };
    };
    if (!prior) return strong ? [create()] : [];

    const flipped = strong && Math.sign(intensity) !== prior.direction;
    const current_confidence = confidenceIn(dim.id, prior.direction);
    const change = current_confidence - prior.current_confidence;
    const fresh = hasFreshEvidence(dim.id);
    // Back near normal once is a doubt, twice in a row ends the claim.
    // The tolerance keeps a change of exactly 0.05 from being lost to rounding error.
    const status: HypothesisStatus = flipped ? 'invalidated'
      : fresh && !strong ? (prior.status === 'weakening' ? 'invalidated' : 'weakening')
      : !fresh ? carried
      : Math.abs(change) < MEANINGFUL_CHANGE - 1e-9 ? 'stable' : change > 0 ? 'strengthening' : 'weakening';
    const ev = evidence(prior.direction);
    const updated: Hypothesis = {
      ...prior, status, previous_confidence: prior.current_confidence, current_confidence, ...ev,
      invalidation_conditions: ev.evidence_for.length ? invalidationFor(dim.id, ev.evidence_for, mission.target_type) : prior.invalidation_conditions,
      updated_at: nowIso,
    };
    return flipped ? [updated, create()] : [updated];
  });
}
