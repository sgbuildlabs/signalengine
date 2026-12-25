import { SIGNALS } from '@/lib/catalog/signals';
import type { Forecast, HistoryPoint, Mission, Signal } from '@/lib/types/contracts';
import { signalKey } from '@/lib/types/keys';
import { DAY_MS, DEFAULT_ALPHA, MIN_HISTORY, predictNext, stableId } from './util';

const isOpen = (f: Forecast) => f.resolved_at === null;
const matches = (f: Forecast, s: Signal) => f.source === s.source && f.outcome_type === s.signal_type;

/**
 * Closes open forecasts whose horizon has passed, using the earliest same-type observation at or after
 * horizon_end (nothing earlier is ever looked at). Returns only the newly resolved ones, as copies.
 */
export function resolveForecasts(
  forecasts: Forecast[],
  signals: Signal[],
  historyByKey: Record<string, HistoryPoint[]>,
  nowIso: string,
): Forecast[] {
  return forecasts.filter(isOpen).flatMap((f) => {
    const signal = signals.find((s) => matches(f, s));
    if (!signal) return [];
    const end = Date.parse(f.horizon_end);
    const actual = [...(historyByKey[signalKey(signal)] ?? []), { ts: signal.timestamp, value: signal.raw_value }]
      .find((p) => Date.parse(p.ts) >= end)?.value;
    return actual === undefined ? [] : [{ ...f, actual, error: actual - f.predicted, resolved_at: nowIso }];
  });
}

/** One forecast per signal with enough history, unless one is still waiting for its outcome. */
export function makeForecasts(input: {
  runId: string; entityKey: string; mission: Mission; signals: Signal[];
  historyByKey: Record<string, HistoryPoint[]>; stillOpen: Forecast[]; nowIso: string;
}): Forecast[] {
  const { runId, entityKey, mission, signals, historyByKey, stillOpen, nowIso } = input;
  const horizon_end = new Date(Date.parse(nowIso) + mission.horizon_days * DAY_MS).toISOString();
  return signals.flatMap((s) => {
    const history = historyByKey[signalKey(s)] ?? [];
    if (history.length < MIN_HISTORY) return [];
    if (stillOpen.some((f) => isOpen(f) && matches(f, s) && f.horizon_days === mission.horizon_days)) return [];
    const predicted = predictNext([...history.map((p) => p.value), s.raw_value], SIGNALS[s.signal_type]?.alpha ?? DEFAULT_ALPHA)!;
    return [{
      forecast_id: stableId('forecast', runId, entityKey, s.source, s.signal_type, mission.horizon_days),
      run_id: runId, entity: entityKey, mission_type: mission.business_question, horizon_days: mission.horizon_days,
      source: s.source, outcome_type: s.signal_type, predicted, baseline: s.raw_value,
      made_at: nowIso, horizon_end, actual: null, error: null, resolved_at: null,
    }];
  });
}
