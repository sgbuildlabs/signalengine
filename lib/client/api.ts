import type { AppConfig } from '@/lib/client/config';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';
import type { EvidenceMode, Mission, Modification, Role, RunEvent, RunRecord, RunStatus } from '@/lib/types/contracts';
import type { IntentResult } from '@/lib/llm/intent-rules';
import { applyChallenge } from '@/lib/pipeline/challenge';
import { deleteLocalRun, localMemory, localRuns, saveLocalRun } from './history';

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

export const parseIntentRemote = async (text: string, role: Role): Promise<IntentResult> => (await post('/api/intent', { text, role })).json();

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
  if (!record) throw new ApiError('The connection dropped before the readout was ready. Please try again.');
  saveLocalRun(record);
  return record;
}

const pause = (ms: number, signal: AbortSignal, wake: { now?: () => void }) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  wake.now = () => { clearTimeout(t); resolve(); };
  signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
});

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
      try {
        const r = (await (await call(`/api/runs/${runId}?after=${after}`, { signal: i.signal })).json()) as { status: RunStatus; record: RunRecord | null; error: string | null; events: RunEvent[] };
        failures = 0;
        for (const e of r.events) { after = Math.max(after, e.seq); i.onEvent(e); }
        if (r.status === 'completed' && r.record) return r.record;
        if (r.status === 'failed') throw new ApiError(r.error ?? 'The run could not finish. Please try again.', 422);
      } catch (e) {
        if (!(e instanceof ApiError) || e.status >= 400 && e.status < 500 || ++failures > 5) throw e;
      }
      if (Date.now() - started > 15 * 60_000) throw new ApiError('This run is taking unusually long. It will appear under recent readouts when it finishes.');
      await pause(1000, i.signal, wake);
    }
  } finally { if (channel) void supabase?.removeChannel(channel); }
}

export const startRun = (config: AppConfig, input: RunInput) => (config.storage === 'supabase' ? queueRun(input) : streamRun(input));

export async function challengeRun(config: AppConfig, base: RunRecord, modification: Modification): Promise<RunRecord> {
  if (config.storage === 'supabase') return (await (await post('/api/runs/challenge', { run_id: base.run_id, ...modification })).json()).record;
  return applyChallenge(base, modification, crypto.randomUUID(), new Date().toISOString());
}
export async function listRuns(config: AppConfig): Promise<RunRecord[]> {
  const runs: RunRecord[] = config.storage === 'supabase' ? (await (await call('/api/runs')).json()).runs : localRuns();
  return runs.filter((r) => !r.modification);
}
export async function removeRun(config: AppConfig, runId: string): Promise<void> {
  if (config.storage === 'supabase') await call(`/api/runs/${runId}`, { method: 'DELETE' }); else deleteLocalRun(runId);
}
