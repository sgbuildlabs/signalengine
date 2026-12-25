import { DIMENSIONS, QUESTION_DIMENSION } from '@/lib/catalog/missions';
import { midSentence, SIGNALS, wordingOf } from '@/lib/catalog/signals';
import { expectedSources, SOURCES } from '@/lib/catalog/sources';
import { MOVING, scoreBand } from '@/lib/model-stack';
import type {
  DimensionScore, EvidenceItem, Mission, ModelRunResult, PriorRunSummary, Readout, ReadoutDimension, ReadoutDriver,
  Signal, SignalSeries, SourceId, SourceOutcome, TargetType,
} from '@/lib/types/contracts';
import { hasEvidence } from '@/lib/types/keys';
import {
  BAND_HEADLINE, BAND_LABEL, bandDirection, CHECKS, COMPETITOR_CHECKS, COMPETITOR_IMPLICATION, CONFIDENCE_TEXT, RIVAL_FLIPS, ROLE_IMPLICATION, STATE,
} from './copy';

const STRONG = 1;
/** Below this distance from usual, a signal is called unremarkable everywhere. */
const FLAT_Z = 0.5;
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const sourceName = (id: SourceId) => midSentence(SOURCES[id].label);
const isNotable = (s: Signal) => s.judged !== false && Math.abs(s.z_score ?? 0) >= FLAT_Z;
const moving = (d: ReadoutDimension) => (d.intensity ?? 0) > 0 ? 'rising' : 'falling';

function dimensionView(d: DimensionScore, signals: Map<string, Signal>, used: Set<string>, target: TargetType): ReadoutDimension {
  const meta = DIMENSIONS[d.id];
  const i = d.intensity;
  if (i === null) {
    const unjudged = [...signals.values()].some((s) => s.judged === false && SIGNALS[s.signal_type].loadings[d.id]);
    return { id: d.id, label: meta.label, state: STATE.none, rationale: unjudged ? 'Something was reported, but there is no usual level to judge it against yet.' : 'None of the sources that reported speak to this.', watch: 'unknown', driven_by: [], intensity: null, tone: 'neutral', change: null };
  }
  const size = Math.abs(i);
  const still = size < MOVING;
  const state = still ? STATE.steady : i > 0 ? (size >= STRONG ? STATE.rise : STATE.edgeUp) : size >= STRONG ? STATE.fall : STATE.edgeDown;
  const rival = target === 'competitor';
  const good = (i > 0) === (meta.rising === 'favourable') !== (rival && RIVAL_FLIPS.has(d.id));
  const tone = still || (rival && d.id === 'transformation_urgency') ? 'neutral' : good ? 'favourable' : 'pressure';

  // Quote a notable signal that points the same way, preferring one no other dimension has used unless it is a minor voice here.
  const aligned = d.drivers.filter((x) => Math.sign(x.share) === Math.sign(i));
  const quotable = aligned.filter((x) => { const s = signals.get(x.signal_type); return s && isNotable(s); });
  const driver = quotable.find((x) => !used.has(x.signal_type) && Math.abs(x.share) >= Math.abs(quotable[0].share) / 2) ?? quotable[0];
  let rationale = 'The evidence is close to its usual level or points both ways.';
  if (!still) {
    rationale = 'Several small moves point the same way.';
    if (driver) {
      used.add(driver.signal_type);
      const def = wordingOf(driver.signal_type, target);
      rationale = (signals.get(driver.signal_type)!.z_score ?? 0) > 0 ? def.above : def.below;
    }
  }
  const delta = d.previous === null ? null : i - d.previous;
  return {
    id: d.id, label: meta.label, state, rationale, intensity: i, tone,
    driven_by: still ? [] : aligned.slice(0, 2).map((x) => wordingOf(x.signal_type, target).label),
    watch: size >= STRONG ? 'act' : still ? 'steady' : 'watch',
    change: delta === null ? null : Math.abs(delta) < 0.2 ? 'same' : delta > 0 ? 'up' : 'down',
  };
}

export function formatValue(value: number, unit: string): string {
  const abs = Math.abs(value);
  const n = value.toLocaleString('en-US', { maximumFractionDigits: abs >= 100 ? 0 : abs >= 10 ? 1 : 2 });
  return unit.startsWith('%') ? `${n}${unit}` : `${n} ${unit}`;
}

function driverView(s: Signal, series: SignalSeries[], evidence: EvidenceItem[], target: TargetType): ReadoutDriver {
  const def = { ...SIGNALS[s.signal_type], ...wordingOf(s.signal_type, target) };
  const source = s.source as SourceId;
  const z = s.z_score ?? 0;
  const contribution = s.contribution ?? 0;
  const size = Math.abs(z);
  const points = series.find((x) => x.source === s.source && x.signal_type === s.signal_type)?.points ?? [];
  let observed = `${size >= 2 ? 'Well' : size >= 1 ? 'Clearly' : 'Slightly'} ${z > 0 ? 'above' : 'below'} its usual level`;
  let meaning = z > 0 ? def.above : def.below;
  if (s.judged === false) {
    const flatThenMoved = points.length >= 4 && points.at(-1)!.value !== s.raw_value;
    observed = flatThenMoved ? 'Moved after a long flat stretch' : 'Not enough history';
    meaning = flatThenMoved ? 'Too new to say how unusual this is, so it does not count towards the view.' : 'We cannot say what is usual yet, so it does not count towards the view.';
  } else if (size < FLAT_Z) {
    observed = 'Close to its usual level';
    meaning = 'No unusual movement here.';
  }
  return {
    source, group: SOURCES[source].group, signal_type: s.signal_type, title: def.label, observed, meaning,
    effect: !isNotable(s) || Math.abs(contribution) < 0.5 ? 'neutral' : contribution > 0 ? 'supports_momentum' : 'adds_pressure',
    strength: size >= 2 ? 'strong' : size >= 1 ? 'moderate' : 'slight',
    series: points.map((p) => p.value), current: s.raw_value, source_url: s.source_url ?? null,
    evidence_ids: evidence.filter((e) => e.source === s.source && (!e.signal_types || e.signal_types.includes(s.signal_type))).slice(0, 4).map((e) => e.id),
  };
}

function whatChanged(prior: PriorRunSummary | null, model: ModelRunResult, dims: ReadoutDimension[]): string[] {
  if (!prior) return [];
  if (!hasEvidence(model.output)) return ['Not enough evidence came back this time, so there is nothing to compare with the last look.'];
  const out: string[] = [];
  const before = scoreBand(prior.score);
  const now = model.output.band;
  out.push(before === now ? `The overall picture is unchanged: still ${BAND_LABEL[now]}.` : `The overall picture moved from ${BAND_LABEL[before]} to ${BAND_LABEL[now]}.`);
  const dc = model.output.confidence - prior.confidence;
  if (Math.abs(dc) >= 0.03) out.push(dc > 0 ? 'Confidence improved.' : 'Confidence weakened.');
  for (const d of dims) if (d.change === 'up' || d.change === 'down') out.push(`${d.label} moved ${d.change} since last time.`);
  return out.slice(0, 5);
}

/** Why there is nothing to say, and what to do about it. */
function emptyReadout(mission: Mission, sources: SourceOutcome[], excluded: Set<SourceId>, hasSignals: boolean): [string, string] {
  const relevant = sources.filter((s) => expectedSources(mission.target_type).includes(s.source));
  const asked = relevant.filter((s) => !excluded.has(s.source));
  const answered = (s: SourceOutcome) => s.status === 'success' || s.status === 'partial' || s.status === 'no_data';
  if (excluded.size && relevant.some((s) => excluded.has(s.source) && (s.status === 'success' || s.status === 'partial'))) {
    return ['With those sources left out, there is no evidence left to judge.', 'Go back to the full view, or leave out fewer sources.'];
  }
  if (hasSignals) return ['Some evidence came in, but without enough history to say what is unusual.', 'Do not brief from this yet. It becomes useful once there is a track record to compare with.'];
  if (!asked.some(answered)) return [`None of the sources could be reached, so this says nothing about ${mission.target}.`, 'Do not brief from this. Try again in a few minutes.'];
  return [
    `The sources answered but had nothing usable on ${mission.target}.`,
    `Do not brief from this. Check the spelling, try a better-known name${mission.horizon_days < 180 ? ', or look over a longer window' : ''}.`,
  ];
}

export function buildReadout(input: {
  mission: Mission; model: ModelRunResult; sources: SourceOutcome[]; series: SignalSeries[];
  evidence: EvidenceItem[]; prior: PriorRunSummary | null; excluded?: SourceId[];
}): Readout {
  const { mission, model, sources, prior } = input;
  const { output } = model;
  const excluded = new Set(input.excluded ?? []);
  const reported = hasEvidence(output);
  const rival = mission.target_type === 'competitor';
  const byType = new Map(model.signals.map((s) => [s.signal_type, s]));

  const size = (d: DimensionScore) => (d.intensity === null ? -1 : Math.abs(d.intensity));
  const used = new Set<string>();
  const dimensions = [...model.dimensions].sort((a, b) => size(b) - size(a) || a.id.localeCompare(b.id))
    .map((d) => dimensionView(d, byType, used, mission.target_type));
  const drivers = [...model.signals]
    .sort((a, b) => Math.abs(b.contribution ?? 0) - Math.abs(a.contribution ?? 0) || a.signal_type.localeCompare(b.signal_type))
    .map((s) => driverView(s, input.series, input.evidence, mission.target_type));

  const expected = new Set(expectedSources(mission.target_type));
  const ok = (s: SourceOutcome) => s.status === 'success' || s.status === 'partial';
  const missing = sources.filter((s) => expected.has(s.source) && !excluded.has(s.source) && !ok(s))
    .map((s) => ({ source: s.source, group: s.group, label: SOURCES[s.source].label, reason: s.message ?? 'Did not report this time.' }));

  const dir = bandDirection(output.band);
  // A slight move is not a counterweight: both sides must be clear before the evidence is called split.
  const clear = (d?: ReadoutDriver) => d !== undefined && d.strength !== 'slight';
  const first = (effect: ReadoutDriver['effect']) => {
    const matching = drivers.filter((d) => d.effect === effect);
    return matching.find(clear) ?? matching[0];
  };
  const lead = first(dir === 'down' ? 'adds_pressure' : 'supports_momentum');
  const counter = first(dir === 'down' ? 'supports_momentum' : 'adds_pressure');
  const split = clear(lead) && clear(counter);
  const asked = dimensions.find((d) => d.id === QUESTION_DIMENSION[mission.business_question]);
  const askedMoves = asked && Math.abs(asked.intensity ?? 0) >= MOVING ? asked : undefined;
  // For a rival, their momentum is the reader's pressure.
  const bandTone = (dir === 'up') !== rival ? 'favourable' : 'pressure';
  const against = (d: ReadoutDimension) => dir !== 'flat' && d.tone !== 'neutral' && d.tone !== bandTone;

  let headline = BAND_HEADLINE[output.band](mission.target);
  let bottom: string;
  let role: string;
  if (!reported) {
    headline = `Not enough evidence on ${mission.target}`;
    [bottom, role] = emptyReadout(mission, sources, excluded, model.signals.length > 0);
  } else if (dir === 'flat') {
    const judged = model.signals.filter((s) => s.judged !== false);
    const quiet = judged.filter((s) => Math.abs(s.z_score ?? 0) < 1).length > judged.length / 2;
    const only = !clear(lead) && clear(counter) ? counter : lead ?? counter;
    bottom = split && lead && counter ? `The evidence points both ways. ${lead.meaning} Against that, ${midSentence(counter.meaning)}`
      : `${quiet ? 'Most evidence sits close to its usual level.' : 'The evidence leans one way, but not enough to call.'}${only ? ` The clearest move: ${midSentence(only.meaning)}` : ''}`;
    const start = askedMoves ?? dimensions.find((d) => d.watch === 'act');
    role = start ? `The overall picture is mixed, but ${start.label.toLowerCase()} is ${moving(start)}. Start there.`
      : rival ? COMPETITOR_IMPLICATION.flat : ROLE_IMPLICATION[mission.role].flat;
  } else {
    const outlier = dimensions.find((d) => d.watch === 'act' && against(d));
    bottom = `${lead ? lead.meaning : 'Many small moves add up in the same direction. No single one stands out.'}${
      counter ? ` Pulling the other way, ${midSentence(counter.meaning)}`
        : outlier ? ` The one to watch is ${outlier.label.toLowerCase()}, which is ${moving(outlier)}.` : ' Nothing material points the other way.'}`;
    role = (rival ? COMPETITOR_IMPLICATION : ROLE_IMPLICATION[mission.role])[dir];
    if (askedMoves && against(askedMoves)) role += ` One exception matters for your question: ${askedMoves.label.toLowerCase()} is ${moving(askedMoves)}.`;
  }

  const reasons: string[] = [];
  const present = sources.filter((s) => !excluded.has(s.source) && ok(s));
  if (present.length) reasons.push(`Reported: ${listOf(present.map((s) => sourceName(s.source)))}.`);
  if (missing.length) reasons.push(`Missing: ${listOf(missing.map((m) => sourceName(m.source)))}. That lowers confidence.`);
  const left = [...excluded].filter((s) => expected.has(s));
  if (left.length) reasons.push(`Left out at your request: ${listOf(left.map(sourceName))}. That lowers confidence too.`);
  if (output.explanation.concentration_penalty > 0) reasons.push('Much of the view rests on a single source.');
  if (split && output.score_range_low <= -10 && output.score_range_high >= 10) reasons.push('Clear signals disagree with each other.');
  const unjudged = model.signals.filter((s) => s.judged === false);
  if (unjudged.length) reasons.push(`Too little history to judge: ${listOf(unjudged.map((s) => midSentence(wordingOf(s.signal_type, mission.target_type).label)))}.`);
  const partial = present.filter((s) => s.status === 'partial');
  if (partial.length) reasons.push(`Only part of the data arrived from ${listOf(partial.map((s) => sourceName(s.source)))}.`);

  const questionsFor = (d: ReadoutDimension) => (rival && COMPETITOR_CHECKS[d.id]) || CHECKS[d.id];
  const checks = dimensions.filter((d) => d.watch === 'act' || d.watch === 'watch').slice(0, 4).map((d) => questionsFor(d)[(d.intensity as number) > 0 ? 0 : 1]);
  for (const d of dimensions) if (checks.length < 3 && !checks.some((c) => questionsFor(d).includes(c))) checks.push(questionsFor(d)[0]);

  const labelOf = (s: { signal_type: string }) => midSentence(wordingOf(s.signal_type, mission.target_type).label);
  const wouldChange = model.sensitivity.filter((s) => s.changes_band).slice(0, 2)
    .map((s) => `If ${labelOf(s)} went back to its usual level, this would read as ${BAND_LABEL[scoreBand(s.score_without)]}.`);
  if (dir !== 'flat') {
    const drop = (s: { score_without: number }) => Math.abs(output.score) - Math.abs(s.score_without);
    wouldChange.push(...model.sensitivity.filter((s) => !s.changes_band && Math.sign(s.score_without) === Math.sign(output.score) && drop(s) >= 1)
      .sort((a, b) => drop(b) - drop(a)).slice(0, 3 - wouldChange.length)
      .map((s) => `If ${labelOf(s)} went back to its usual level, this view would weaken.`));
  }
  if (missing.length) wouldChange.push(`${missing[0].label} did not report. Its evidence could move this view.`);
  if (!wouldChange.length) wouldChange.push(reported ? 'No single signal would change this view. It would take several moving together.' : 'Any source with enough history would be the first real evidence.');

  return {
    headline, bottom_line: bottom, role_implication: role, narration_source: 'template',
    confidence_text: CONFIDENCE_TEXT[output.confidence_label], confidence_reasons: reasons, dimensions, drivers, missing,
    next_checks: checks, would_change: wouldChange, what_changed: whatChanged(prior, model, dimensions),
  };
}
