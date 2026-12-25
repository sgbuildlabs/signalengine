export interface UpdatedBelief {
  key: string;
  prior_mean: number;
  prior_var: number;
  obs_mean: number;
  obs_var: number;
  posterior_mean: number;
  posterior_var: number;
}

export const DEFAULT_PRIOR = { mean: 0, var: 1 };

/** Normal-Normal update. A belief without a prior starts from "at its usual level". */
export function l4BayesUpdate(
  observationsByBeliefKey: Record<string, { obs_mean: number; obs_var: number }>,
  priorsByBeliefKey: Record<string, { prior_mean: number; prior_var: number }>,
): UpdatedBelief[] {
  return Object.keys(observationsByBeliefKey).sort().map((key) => {
    const { obs_mean, obs_var } = observationsByBeliefKey[key];
    const { prior_mean, prior_var } = priorsByBeliefKey[key] ?? { prior_mean: DEFAULT_PRIOR.mean, prior_var: DEFAULT_PRIOR.var };
    const posterior_var = 1 / (1 / prior_var + 1 / obs_var);
    const posterior_mean = posterior_var * (prior_mean / prior_var + obs_mean / obs_var);
    return { key, prior_mean, prior_var, obs_mean, obs_var, posterior_mean, posterior_var };
  });
}
