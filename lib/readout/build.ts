import { DIMENSIONS } from '@/lib/catalog/missions';
import { SIGNALS } from '@/lib/catalog/signals';
import { SOURCES } from '@/lib/catalog/sources';
import { scoreBand } from '@/lib/model-stack';
import type {
  DimensionScore, EvidenceItem, Mission, ModelRunResult, PriorRunSummary, Readout, ReadoutDimension, ReadoutDriver,
  Signal, SignalSeries, SourceId, SourceOutcome,
} from '@/lib/types/contracts';
import {
  BAND_HEADLINE, BAND_LABEL, bandDirection, CHECKS, COMPETITOR_IMPLICATION, CONFIDENCE_TEXT, ROLE_IMPLICATION, STATE,
} from './copy';

const EDGE = 0.35;
const STRONG = 1;
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const listOf = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

function dimensionView(d: DimensionScore, signals: Map<string, Signal>, used: Set<string>): ReadoutDimension {
  const meta = DIMENSIONS[d.id];
  const i = d.intensity;
  if (i === null) {
    return { id: d.id, label: meta.label, state: STATE.none, rationale: 'None of the sources that reported speak to this.', watch: 'unknown', intensity: null, tone: 'neutral', change: null };
  }
  const size = Math.abs(i);
  const state = size < EDGE ? STATE.steady : i > 0 ? (size >= STRONG ? STATE.rise : STATE.edgeUp) : size >= STRONG ? STATE.fall : STATE.edgeDown;
  const favourable = (i > 0) === (meta.rising === 'favourable');
  const tone = size < EDGE ? 'neutral' : favourable ? 'favourable' : 'pressure';
  // The rationale quotes the driver that points the same way as the dimension.
  // Prefer one no other dimension has quoted, unless it is a minor voice here.
  const aligned = d.drivers.filter((x) => Math.sign(x.share) === Math.sign(i));
  const driver = aligned.find((x) => !used.has(x.signal_type) && Math.abs(x.share) >= Math.abs(aligned[0].share) / 2) ?? aligned[0] ?? d.drivers[0];
  if (driver && size >= EDGE) used.add(driver.signal_type);
  const signal = driver && signals.get(driver.signal_type);
  const def = driver && SIGNALS[driver.signal_type];
  const rationale = size < EDGE || !signal || !def
    ? 'The evidence is close to its usual level or points both ways.'
    : (signal.z_score ?? 0) >= 0 ? def.above : def.below;
  const delta = d.previous === null ? null : i - d.previous;
  return {
    id: d.id, label: meta.label, state, rationale, intensity: i, tone,
    watch: size >= STRONG ? 'act' : size >= EDGE ? 'watch' : 'steady',
    change: delta === null ? null : Math.abs(delta) < 0.2 ? 'same' : delta > 0 ? 'up' : 'down',
  };
}

export function formatValue(value: number, unit: string): string {
  const abs = Math.abs(value);
  const n = value.toLocaleString('en-US', { maximumFractionDigits: abs >= 100 ? 0 : abs >= 10 ? 1 : 2 });
  return unit.startsWith('%') ? `${n}${unit}` : `${n} ${unit}`;
}

function driverView(s: Signal, series: SignalSeries[], evidence: EvidenceItem[]): ReadoutDriver {
  const def = SIGNALS[s.signal_type];
  const source = s.source as SourceId;
  const z = s.z_score ?? 0;
  const contribution = s.contribution ?? 0;
  const size = Math.abs(z);
  const flat = size < 0.5;
  const points = series.find((x) => x.source === s.source && x.signal_type === s.signal_type)?.points ?? [];
  return {
    source, group: SOURCES[source].group, signal_type: s.signal_type, title: def.label,
    observed: flat ? 'Close to its usual level' : `${size >= 2 ? 'Well' : size >= 1 ? 'Clearly' : 'Slightly'} ${z > 0 ? 'above' : 'below'} its usual level`,
    meaning: flat ? 'No unusual movement here.' : z > 0 ? def.above : def.below,
    effect: Math.abs(contribution) < 0.5 ? 'neutral' : contribution > 0 ? 'supports_momentum' : 'adds_pressure',
    strength: size >= 2 ? 'strong' : size >= 1 ? 'moderate' : 'slight',
    series: points.map((p) => p.value), current: s.raw_value,
    evidence_ids: evidence.filter((e) => e.source === s.source).slice(0, 4).map((e) => e.id),
  };
}

function whatChanged(prior: PriorRunSummary | null, model: ModelRunResult, dims: ReadoutDimension[]): string[] {
  if (!prior) return [];
  const out: string[] = [];
  const before = scoreBand(prior.score);
  const now = model.output.band;
  out.push(before === now ? `The overall picture is unchanged: still ${BAND_LABEL[now]}.` : `The overall picture moved from ${BAND_LABEL[before]} to ${BAND_LABEL[now]}.`);
  const dc = model.output.confidence - prior.confidence;
  if (Math.abs(dc) >= 0.03) out.push(dc > 0 ? 'Confidence improved.' : 'Confidence weakened.');
  for (const d of dims) if (d.change === 'up' || d.change === 'down') out.push(`${d.label} moved ${d.change} since last time.`);
  return out.slice(0, 5);
}

export function buildReadout(input: {
  mission: Mission; model: ModelRunResult; sources: SourceOutcome[]; series: SignalSeries[];
  evidence: EvidenceItem[]; prior: PriorRunSummary | null; excluded?: SourceId[];
}): Readout {
  const { mission, model, sources, prior } = input;
  const { band, confidence_label } = model.output;
  const excluded = new Set(input.excluded ?? []);
  const byType = new Map(model.signals.map((s) => [s.signal_type, s]));

  const size = (d: DimensionScore) => (d.intensity === null ? -1 : Math.abs(d.intensity));
  const used = new Set<string>();
  const dimensions = [...model.dimensions].sort((a, b) => size(b) - size(a) || a.id.localeCompare(b.id)).map((d) => dimensionView(d, byType, used));

  const drivers = [...model.signals]
    .sort((a, b) => Math.abs(b.contribution ?? 0) - Math.abs(a.contribution ?? 0) || a.signal_type.localeCompare(b.signal_type))
    .map((s) => driverView(s, input.series, input.evidence));

  const missing = sources
    .filter((s) => !excluded.has(s.source) && s.status !== 'success' && s.status !== 'partial' && !(SOURCES[s.source].optional && s.status === 'skipped'))
    .map((s) => ({ source: s.source, group: s.group, label: SOURCES[s.source].label, reason: s.message ?? 'Did not report this time.' }));

  const dir = bandDirection(band);
  const lead = drivers.find((d) => d.effect === (dir === 'down' ? 'adds_pressure' : 'supports_momentum'));
  const counter = drivers.find((d) => d.effect === (dir === 'down' ? 'supports_momentum' : 'adds_pressure'));
  const reported = drivers.length > 0;
  let bottom: string;
  if (!reported) bottom = 'No source reported usable evidence, so there is nothing to conclude yet. Try a more specific or better-known name.';
  else if (dir === 'flat') {
    bottom = lead && counter
      ? `The evidence points both ways. ${lead.meaning} Against that, ${lowerFirst(counter.meaning)}`
      : `Most evidence sits close to its usual level.${lead ? ` The one thing to note: ${lowerFirst(lead.meaning)}` : counter ? ` The one thing to note: ${lowerFirst(counter.meaning)}` : ''}`;
  } else {
    bottom = `${lead ? lead.meaning : ''}${counter ? ` Pulling the other way, ${lowerFirst(counter.meaning)}` : ' Nothing material points the other way.'}`.trim();
  }

  const present = sources.filter((s) => !excluded.has(s.source) && (s.status === 'success' || s.status === 'partial'));
  const reasons: string[] = [];
  if (present.length) reasons.push(`Reported: ${listOf(present.map((s) => lowerFirst(SOURCES[s.source].label)))}.`);
  if (missing.length) reasons.push(`Missing: ${listOf(missing.map((m) => lowerFirst(m.label)))}. That lowers confidence.`);
  if (excluded.size) reasons.push(`Left out at your request: ${listOf([...excluded].map((s) => lowerFirst(SOURCES[s].label)))}. That lowers confidence too.`);
  if (model.output.explanation.concentration_penalty > 0) reasons.push('Much of the view rests on a single source.');
  const partial = sources.filter((s) => s.status === 'partial' && !excluded.has(s.source));
  if (partial.length) reasons.push(`Only part of the data arrived from ${listOf(partial.map((s) => lowerFirst(SOURCES[s.source].label)))}.`);

  const checks = dimensions.filter((d) => d.intensity !== null && d.watch !== 'steady').slice(0, 4)
    .map((d) => CHECKS[d.id][(d.intensity as number) > 0 ? 0 : 1]);
  for (const d of dimensions) if (checks.length < 3 && !checks.some((c) => CHECKS[d.id].includes(c))) checks.push(CHECKS[d.id][0]);

  const wouldChange = model.sensitivity.filter((s) => s.changes_band).slice(0, 2)
    .map((s) => `If ${lowerFirst(SIGNALS[s.signal_type].label)} went back to its usual level, this would read as ${BAND_LABEL[scoreBand(s.score_without)]}.`);
  for (const m of missing.slice(0, 1)) wouldChange.push(`${m.label} did not report. Its evidence could move this view.`);
  for (const h of model.hypotheses) {
    if (wouldChange.length >= 4) break;
    const c = h.status !== 'invalidated' && h.invalidation_conditions[0];
    const line = c && `The view weakens if ${lowerFirst(c).replace(/\.$/, '')}.`;
    if (line && !wouldChange.includes(line)) wouldChange.push(line);
  }
  if (!wouldChange.length) wouldChange.push(reported ? 'No single signal would overturn this view. It would take several moving together.' : 'Any source reporting would be the first real evidence.');

  return {
    headline: reported ? BAND_HEADLINE[band](mission.target) : `Not enough evidence on ${mission.target}`,
    bottom_line: bottom,
    role_implication: !reported ? 'Do not brief from this. Check the name or widen the time window and run it again.'
      : mission.target_type === 'competitor' ? COMPETITOR_IMPLICATION[dir] : ROLE_IMPLICATION[mission.role][dir],
    narration_source: 'template',
    confidence_text: CONFIDENCE_TEXT[confidence_label],
    confidence_reasons: reasons, dimensions, drivers, missing,
    next_checks: checks, would_change: wouldChange, what_changed: whatChanged(prior, model, dimensions),
  };
}
