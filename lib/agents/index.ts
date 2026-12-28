import { isCompany, SOURCE_IDS, SOURCES, TOO_SHORT } from '@/lib/catalog/sources';
import type {
  AgentResult, EvidenceMode, Mission, ResolvedEntity, SourceId, SourceOutcome, TargetType,
} from '@/lib/types/contracts';
import { cisa } from './cisa';
import { runDemoAgent } from './demo';
import { edgar } from './edgar';
import { resolveEntity as resolve } from './entity';
import { fedreg } from './fedreg';
import { fred } from './fred';
import { gdelt } from './gdelt';
import { github } from './github';
import { grants } from './grants';
import { hackernews } from './hackernews';
import { createHttpClient, type HttpClient } from './http';
import { createMemoryCache, createMemoryLimiter } from './http-memory';
import { lca } from './lca';
import { lobbying } from './lobbying';
import { peers } from './peers';
import { cpsc, fda, nhtsa } from './recalls';
import { reddit } from './reddit';
import { secSearch } from './sec-search';
import { sector } from './sector';
import { type Agent, AgentIssue, type AgentOutput, describeError, type IssueCode, statusFor } from './shared';
import { trials } from './trials';
import { usaspending } from './usaspending';
import { wikimedia } from './wikimedia';

export { createHttpClient } from './http';
export type { CacheStore, HttpClient, HttpOptions, RateLimiter } from './http';
export { createMemoryCache, createMemoryLimiter } from './http-memory';

const AGENTS: Record<SourceId, Agent> = {
  EDGAR: edgar, GDELT: gdelt, FRED: fred, WIKIMEDIA: wikimedia, HACKERNEWS: hackernews, FEDREG: fedreg, GITHUB: github, REDDIT: reddit,
  USASPENDING: usaspending, SECTOR: sector, LCA: lca,
  PEERS: peers, SECSEARCH: secSearch, LOBBYING: lobbying, TRIALS: trials, FDA: fda, CPSC: cpsc, NHTSA: nhtsa, GRANTS: grants, CISA: cisa,
};
/** One slow source must not hold up the readout. */
const AGENT_DEADLINE_MS = 25_000;
/** For a listed company public contracts are a side fact. For anybody else they can be all there is. */
const LISTED_SPENDING_MS = 12_000;
/** News search often never answers a server. The reader's browser asks again, so the brief does not wait. */
const DEADLINES: Partial<Record<SourceId, number>> = {
  GDELT: 6_000,
  // These add colour. The brief stands without them, so nobody waits half a minute for one.
  HACKERNEWS: 10_000, FEDREG: 10_000, WIKIMEDIA: 10_000, GITHUB: 10_000, USASPENDING: 22_000,
  SECSEARCH: 10_000, LOBBYING: 10_000, TRIALS: 8_000, FDA: 8_000, CPSC: 8_000, NHTSA: 8_000, GRANTS: 8_000, CISA: 8_000,
};

let shared: HttpClient | undefined;
export const defaultHttp = () => (shared ??= createHttpClient({ cache: createMemoryCache(), limiter: createMemoryLimiter() }));

export const resolveEntity = (input: { target: string; targetType: TargetType; mode: EvidenceMode; http?: HttpClient }): Promise<ResolvedEntity> =>
  resolve({ ...input, http: input.http ?? defaultHttp() });

export interface RunAgentsInput {
  entity: ResolvedEntity;
  mission: Mission;
  now: Date;
  mode: EvidenceMode;
  /** How many runs came before this one; only demo evidence uses it. */
  snapshot: number;
  http?: HttpClient;
  /** Results from an earlier, interrupted attempt. */
  done?: AgentResult[];
  onStart?(source: SourceId): void | Promise<void>;
  onResult?(r: AgentResult): void | Promise<void>;
  signal?: AbortSignal;
}

/**
 * Asked of a live server, these mostly fail, and none of them ever changed who to talk to or when. The reader's browser asks
 * GDELT itself when headlines are missing.
 */
const NEVER_ASKED = new Set<SourceId>(['GDELT', 'HACKERNEWS', 'REDDIT']);
/** Code projects and government documents say something about a subject and next to nothing about one company. */
const SUBJECTS_ONLY = new Set<SourceId>(['GITHUB', 'FEDREG']);
const isAsked = (source: SourceId, type: TargetType) => !NEVER_ASKED.has(source) && !(SUBJECTS_ONLY.has(source) && isCompany(type));

/** A failing source becomes a failed result. Only errors thrown by the callbacks reach the caller. */
export async function runAgents(input: RunAgentsInput): Promise<AgentResult[]> {
  const { entity, mission, now, mode, snapshot } = input;
  const done = new Map((input.done ?? []).map((r) => [r.agent, r]));
  return Promise.all(SOURCE_IDS.map(async (source) => {
    const earlier = done.get(source);
    if (earlier) return earlier;
    await input.onStart?.(source);
    const started_at = new Date().toISOString();
    let out: AgentOutput;
    try {
      const deadline = AbortSignal.timeout(source === 'USASPENDING' && entity.cik ? LISTED_SPENDING_MS : DEADLINES[source] ?? AGENT_DEADLINE_MS);
      const signal = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline;
      if (mode === 'live' && !isAsked(source, mission.target_type)) throw new AgentIssue('not_applicable', 'not asked for this kind of target');
      out = mode === 'demo'
        ? await runDemoAgent(source, { entity, mission, now, snapshot, signal })
        : await AGENTS[source]({ entity, mission, now, http: input.http ?? defaultHttp(), signal });
    } catch (e) {
      const { code, text } = describeError(e);
      out = { status: statusFor(code), signals: [], series: [], evidence: [], errors: [text], records_examined: 0 };
      if (code === 'not_connected' && SOURCES[source].optional) out.status = 'skipped';
    }
    const result: AgentResult = {
      agent: source, ...out, records_returned: out.signals.length + out.evidence.length, started_at, completed_at: new Date().toISOString(),
    };
    // Errors name the service and what went wrong, never a key or an address.
    if (mode === 'live' && (out.status === 'failed' || out.status === 'partial' || out.status === 'rate_limited')) console.warn(`[source] ${source} ${out.status}: ${out.errors.join('; ')}`);
    await input.onResult?.(result);
    return result;
  }));
}

const MESSAGES: Record<IssueCode, string> = {
  not_connected: 'Not connected yet. It needs a one-time setup before it can be used.',
  not_applicable: 'Does not apply to this kind of target.',
  not_listed: 'No matching company listed in the United States was found.',
  no_page: 'No reference page clearly matches this name.',
  no_account: 'No official open-source account was found for this company.',
  no_sector: 'We could not tell which industry this belongs to.',
  no_results: 'Nothing was found for this name.',
  too_short: TOO_SHORT,
  rate_limited: 'This source has limited how often it can be asked. Try again later.',
  timeout: 'The source took too long to answer.',
  unavailable: 'The source could not be reached.',
  unexpected: 'The source sent something we could not read.',
  key_refused: 'The key for this source was not accepted. Check that it is activated and pasted in full.',
  incomplete: 'Some of the information was not available.',
};
const FALLBACK: Partial<Record<AgentResult['status'], IssueCode>> = { rate_limited: 'rate_limited', no_data: 'no_results', partial: 'incomplete' };

export function outcomeOf(r: AgentResult): SourceOutcome {
  const source = r.agent as SourceId;
  const code = r.errors[0]?.split(':')[0] as IssueCode | undefined;
  let message: string | null = null;
  if (r.status === 'partial') message = r.errors.some((e) => e.startsWith('key_refused:')) ? 'Part of this source did not accept its key. Check that it is activated and pasted in full.' : MESSAGES.incomplete;
  else if (r.status !== 'success') message = (code && MESSAGES[code]) || MESSAGES[FALLBACK[r.status] ?? 'unavailable'];
  return {
    source, group: SOURCES[source].group, status: r.status, records_returned: r.records_returned, message,
    started_at: r.started_at ?? null, completed_at: r.completed_at ?? null,
  };
}
