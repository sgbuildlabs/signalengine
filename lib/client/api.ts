import type { AppConfig } from '@/lib/client/config';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';
import type { EvidenceMode, Mission, Research, ResolvedEntity, Role, RunEvent, RunRecord, RunStatus } from '@/lib/types/contracts';
import type { IntentResult } from '@/lib/llm/intent-rules';
import type { Headline } from '@/lib/agents/headlines';
import { attachResearch, deleteLocalSubject, localMemory, localRuns, saveLocalRun } from './history';

export class ApiError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}
const OFFLINE = 'We could not reach the server. Check your connection and try again.';

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  const token = (await getSupabaseBrowserClient()?.auth.getSession())?.data.session?.access_token;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let res: Response;
  try { res = await fetch(path, { ...init, headers }); } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(OFFLINE);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? 'Something went wrong. Please try again.', res.status);
  }
  return res;
}
const post = (path: string, body: unknown, signal?: AbortSignal) => call(path, { method: 'POST', body: JSON.stringify(body), signal });

export const parseIntentRemote = async (text: string, role: Role, signal?: AbortSignal): Promise<IntentResult> => (await post('/api/intent', { text, role }, signal)).json();

/** Headlines from our server's news service. answered is false when it is not set up or did not reply. */
export const getHeadlines = async (name: string, topic: boolean, signal: AbortSignal, ticker?: string | null): Promise<{ headlines: Headline[]; answered: boolean }> => (await post('/api/news', { name, topic, ticker }, signal)).json();

/** What a second reader found wrong with a page. null: it was not checked. */
export const getCheck = async (typed: string, page: string, signal: AbortSignal): Promise<string[] | null> => (await (await post('/api/check', { typed, page }, signal)).json()).problems;

/** `available` is false when the site has no key for it or has used up its day. */
export interface Study { research: Research | null; available: boolean }
/** A cited web study of what the records resolved. Costs money on every call, so it is asked for once per brief. */
export const getResearch = async (entity: ResolvedEntity, topic: boolean, question: string | undefined, signal?: AbortSignal): Promise<Study> => (await post('/api/research', {
  name: entity.name.slice(0, 200), topic, legal_name: entity.legal_name?.slice(0, 200), description: entity.description?.slice(0, 1_500), question,
}, signal)).json();
/** Keeps it with the brief in this browser. With accounts, it lasts as long as the page is open: nothing found on the web is stored on our side. */
export const keepResearch = (config: AppConfig, runId: string, research: Research) => { if (config.storage === 'browser') attachResearch(runId, research); };

export interface RunInput { mission: Mission; evidenceMode: EvidenceMode; onEvent(e: RunEvent): void; signal: AbortSignal }

async function streamRun(i: RunInput): Promise<RunRecord> {
  const res = await post('/api/runs/stream', { mission: i.mission, evidence_mode: i.evidenceMode, memory: localMemory(i.mission, i.evidenceMode) }, i.signal);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let record: RunRecord | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? '';
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line) continue;
      const msg = JSON.parse(line) as { type: 'event'; event: RunEvent } | { type: 'record'; record: RunRecord } | { type: 'error'; message: string };
      if (msg.type === 'event') i.onEvent(msg.event);
      else if (msg.type === 'record') record = msg.record;
      else throw new ApiError(msg.message);
    }
    if (done) break;
  }
  if (!record) throw new ApiError('The connection dropped before the brief was ready. Please try again.');
  saveLocalRun(record);
  return record;
}

const pause = (ms: number, signal: AbortSignal, wake: { now?: () => void }) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  wake.now = () => { clearTimeout(t); resolve(); };
  signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
});

const POLL_TIMEOUT_MS = 15_000;
/** The server understood and said no. Timeouts and "slow down" are worth another try. */
const isRefusal = (e: unknown) => e instanceof ApiError && e.status >= 400 && e.status < 500 && ![408, 425, 429].includes(e.status);
type Poll = { status: RunStatus; record: RunRecord | null; error: string | null; events: RunEvent[] };

async function queueRun(i: RunInput): Promise<RunRecord> {
  const { runId } = (await (await post('/api/runs/enqueue', { mission: i.mission, evidence_mode: i.evidenceMode }, i.signal)).json()) as { runId: string };
  const supabase = getSupabaseBrowserClient();
  const wake: { now?: () => void } = {};
  // Realtime makes progress feel instant; polling guarantees we never miss anything.
  const channel = supabase?.channel(`run-${runId}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'run_events', filter: `run_id=eq.${runId}` }, () => wake.now?.()).subscribe();
  let after = -1;
  let failures = 0;
  const started = Date.now();
  try {
    for (;;) {
      let r: Poll | null = null;
      try {
        // The limit covers the body too: a connection that went quiet must not hold up the next poll.
        const signal = AbortSignal.any([i.signal, AbortSignal.timeout(POLL_TIMEOUT_MS)]);
        r = (await (await call(`/api/runs/${runId}?after=${after}`, { signal })).json()) as Poll;
        failures = 0;
      } catch (e) {
        i.signal.throwIfAborted();
        if (isRefusal(e)) throw e;
        if (++failures > 5) throw e instanceof ApiError ? e : new ApiError(OFFLINE);
      }
      if (r) {
        for (const e of r.events) { after = Math.max(after, e.seq); i.onEvent(e); }
        if (r.status === 'completed' && r.record) return r.record;
        if (r.status === 'failed') throw new ApiError(r.error ?? 'The run could not finish. Please try again.', 422);
      }
      if (Date.now() - started > 15 * 60_000) throw new ApiError('This run is taking unusually long. It will appear under recent briefs when it finishes.');
      await pause(1000, i.signal, wake);
    }
  } finally { if (channel) void supabase?.removeChannel(channel); }
}

export const startRun = (config: AppConfig, input: RunInput) => (config.storage === 'supabase' ? queueRun(input) : streamRun(input));

export async function listRuns(config: AppConfig): Promise<RunRecord[]> {
  const runs: RunRecord[] = config.storage === 'supabase' ? (await (await call('/api/runs')).json()).runs : localRuns();
  return runs.filter((r) => !r.modification);
}
/** One saved run by id, also when it is too old for the list. null when it does not exist or has no readout. */
export async function getRunById(config: AppConfig, runId: string): Promise<RunRecord | null> {
  if (config.storage === 'browser') return localRuns().find((r) => r.run_id === runId) ?? null;
  try { return ((await (await call(`/api/runs/${encodeURIComponent(runId)}`)).json()) as Poll).record; } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  }
}
/** Removes every run on the same target and kind of evidence, and what was learned from them. */
export async function removeSubject(config: AppConfig, run: RunRecord): Promise<void> {
  if (config.storage === 'supabase') await call(`/api/runs/${run.run_id}?scope=subject`, { method: 'DELETE' }); else deleteLocalSubject(run);
}
