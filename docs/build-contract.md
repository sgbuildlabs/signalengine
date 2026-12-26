# Module contract

> History: this is the first build. The narrator, numeric validator, follow-up parser and cockpit it describes were removed in the redesign (see `PROGRESS.md`, M10).

Types: `lib/types/contracts.ts`, keys/memory: `lib/types/keys.ts`, catalogs: `lib/catalog/*`.
All modules use the `@/` alias, are strict TypeScript, and keep pure logic free of I/O, `Date.now()` and randomness
(time and ids are passed in). Tests use `node:test` via tsx in `tests/*.test.ts`.

## lib/model-stack (pure)
One file per layer, named as in `docs/architecture.md`, plus `index.ts` exporting:
- `runModelStack(input: ModelStackInput): ModelRunResult`
  `ModelStackInput = { runId; mission: Mission; entityKey: string; signals: Signal[]; series: SignalSeries[]; sources: Array<{source: SourceId; status: AgentStatus}>; memory: EntityMemory; nowIso: string; excludeSources?: SourceId[] }`
- `scoreBand(score)`; bands: |s|<10 steady, <25 early_*, else strong_*
- `backtest(series: SignalSeries[], opts?): BacktestReport`
  `BacktestReport = { samples: number; directional_accuracy: number|null; mean_abs_error: number|null; naive_mean_abs_error: number|null; by_signal: Array<{source; signal_type; samples; hits; directional_accuracy: number|null; mean_abs_error: number|null}> }`
- `resolveForecasts(...)`, `effectiveWeight(...)`, and the individual layer functions with the signatures and test vectors in `docs/model-stack.md`.

## lib/agents
- `index.ts` exports `runAgents(input: { entity: ResolvedEntity; mission: Mission; now: Date; mode: EvidenceMode; snapshot: number; http?: HttpClient; done?: AgentResult[]; onStart?(source: SourceId): void | Promise<void>; onResult?(r: AgentResult): void | Promise<void>; signal?: AbortSignal }): Promise<AgentResult[]>`
  Runs every agent with `Promise.all`, never rejects because one source failed, skips sources already in `done`,
  returns results in `SOURCE_IDS` order.
- `resolveEntity(input: { target: string; targetType: TargetType; mode: EvidenceMode; http?: HttpClient }): Promise<ResolvedEntity>` (never throws; falls back to name only)
- `outcomeOf(r: AgentResult): SourceOutcome` with plain-language `message`.
- `HttpClient` = `{ json<T>(url, opts): Promise<T>; text(url, opts): Promise<string> }`, with timeout, cache, rate limit, retry/backoff.
  `createHttpClient(deps: { cache: CacheStore; limiter: RateLimiter; fetch?: typeof fetch; now?: () => number })`.
  `CacheStore = { get(key): Promise<unknown|null>; set(key, value, ttlSeconds, source): Promise<void> }`
  `RateLimiter = { acquire(source, limit: {max: number; windowSeconds: number}): Promise<{ok: boolean; retryAfterMs: number}>; backoff(source, untilMs): Promise<void> }`
  In-memory implementations live in `lib/agents/http-memory.ts`; these interfaces live in `lib/agents/http.ts`.

## lib/storage, lib/jobs
- `lib/storage/run-store.ts`: `interface RunStore { createRun(i: {runId; userId; mission; evidenceMode; parentRunId?}): Promise<void>; loadMemory(i: {userId; entityKey; mission}): Promise<EntityMemory>; appendEvents(userId, events: RunEvent[]): Promise<void>; listEvents(userId, runId, afterSeq): Promise<RunEvent[]>; saveRecord(userId, record: RunRecord): Promise<void>; failRun(userId, runId, message): Promise<void>; getRun(userId, runId): Promise<{status: RunStatus; mission: Mission; record: RunRecord|null; error: string|null}|null>; listRuns(userId, limit): Promise<RunRecord[]>; deleteRun(userId, runId): Promise<void>; deleteSubject(i: {userId; entityKey; missionType}): Promise<void> }`. `listRuns` leaves out saved what-ifs.
- `lib/storage/supabase-store.ts`: `createSupabaseStore(client): RunStore`; `lib/storage/supabase-http.ts`: durable `CacheStore` and `RateLimiter`.
- `lib/storage/config.ts`: `isSupabaseConfigured(): boolean`.
- `lib/storage/memory-reducer.ts` (pure): `applyRunToMemory(memory: EntityMemory, record: RunRecord): EntityMemory`, used by the browser and by tests.
- `lib/jobs/queue.ts`: enqueue / claim / checkpoint / succeed / fail with lock tokens and backoff; `lib/jobs/drain.ts`: `drainJobs(deps, opts)`.
- Worker calls `executeRun` from `lib/pipeline/execute.ts`:
  `executeRun(input: { runId: string; parentRunId?: string|null; mission: Mission; evidenceMode: EvidenceMode; storageMode: StorageMode; memory: EntityMemory; now: Date; http?: HttpClient; done?: AgentResult[]; onAgentResult?(r: AgentResult): void|Promise<void>; emit(e: RunEvent): void|Promise<void>; startSeq?: number; deadlineMs?: number }): Promise<RunRecord>`; throws `RunPausedError` (exported there) when `deadlineMs` (epoch) passes before modelling starts.

## lib/llm
- `llm-client.ts` (interface as in `docs/llm-interface.md`), `gemini-client.ts`, `openai-client.ts`, `index.ts`: `getLlmClient(kind: 'agent'|'orchestrator'): LLMClient | null` (null when no key/model configured).
- `numeric-validator.ts`: `extractNumbers`, `normalizeNumberString`, `validateLlmNumbers(text, allowed: Set<string>)`, `allowedNumberSet(numbers: number[]): Set<string>`.
- `intent.ts`: `parseIntentRules(text: string, fallback: Role): IntentResult` (pure, also runs in the browser); `parseIntent(text, fallback, llm|null): Promise<IntentResult>`.
  `IntentResult = { mission: Mission; understood: string[]; method: 'rules'|'llm' }`; `mission.target` is '' when none was found.
- `narrate.ts`: `narrate(input: { mission; readout: Readout; output: ModelOutput; llm }): Promise<Readout>`: rewrites `bottom_line` and `role_implication` only; validator gate, one retry, then returns the template readout unchanged.
- `follow-up.ts`: `parseFollowUp(text: string, current: Mission): FollowUp` (pure, rules) where
  `FollowUp = { kind: 'exclude'|'only'; groups: SourceGroup[] } | { kind: 'horizon'; horizon_days: HorizonDays } | { kind: 'compare'; target: string; target_type?: TargetType } | { kind: 'compare_question'; question: BusinessQuestion } | { kind: 'why' } | { kind: 'would_change' } | { kind: 'what_changed' } | { kind: 'reset' } | { kind: 'unknown' }`

## Shared rules added after review
- `expectedSources(target_type)` (`lib/catalog/sources.ts`) defines coverage; EDGAR only applies to companies. Selection is rule-based.
- `Signal.judged` is set by `runModelStack`; unjudged signals never support a claim.
- `hasEvidence(output)` (`lib/types/keys.ts`): runs without evidence never update memory, `prior_run` or `run_count`.
- `MOVING = 0.35` is exported by `lib/model-stack`: the one threshold for "this dimension is moving".
- `EvidenceItem.signal_types` says which signals an item supports.
- `BacktestReport.baseline_accuracy: number | null`: hit rate of always predicting a return to the trailing mean, on the same points.
- `executeRun` accepts `signal?: AbortSignal`.
