import type { EntityMemory, ModelOutput } from './contracts';

export const signalKey = (s: { source: string; signal_type: string }) => `${s.source}:${s.signal_type}`;
export const entityKey = (name: string) => name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
export const beliefKey = (entity: string, missionType: string, signalType: string, horizonDays: number) =>
  JSON.stringify([entity, missionType, signalType, horizonDays]);
export const emptyMemory = (): EntityMemory => ({
  beliefs: {}, weights: {}, hypotheses: [], forecasts: [], prior_run: null, run_count: 0,
});
/** Sample and live evidence never share memory: a sample run must not shape a real belief. */
export const memoryEntityKey = (target: string, mode: 'live' | 'demo') => (mode === 'demo' ? `sample:${entityKey(target)}` : entityKey(target));
/** True when at least one signal could be judged. Runs without evidence are kept but never become a baseline. */
export const hasEvidence = (output: Pick<ModelOutput, 'explanation'>) => output.explanation.weighted_reliability > 0;
