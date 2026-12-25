'use client';

import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultDimensions, missionSchema, type MissionTemplate } from '@/lib/catalog/missions';
import { ApiError, challengeRun, listRuns, parseIntentRemote, removeRun, startRun } from '@/lib/client/api';
import type { AppConfig } from '@/lib/client/config';
import { clearLocal } from '@/lib/client/history';
import { modificationFor } from '@/lib/pipeline/challenge';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';
import type { FollowUp } from '@/lib/llm/follow-up';
import type { EvidenceMode, Mission, RunEvent, RunRecord } from '@/lib/types/contracts';
import { AskBar } from './ask-bar';
import { Compare } from './compare';
import { Flag } from './flag';
import { MissionPanel } from './mission-panel';
import { Progress } from './progress';
import { Readout } from './readout';
import { SignIn } from './sign-in';
import { sameSubject, Welcome } from './welcome';

type View =
  | { kind: 'welcome' }
  | { kind: 'running'; mission: Mission; events: RunEvent[]; compareWith: RunRecord | null }
  | { kind: 'readout'; base: RunRecord; challenge: RunRecord | null }
  | { kind: 'compare'; a: RunRecord; b: RunRecord }
  | { kind: 'error'; message: string; retry: () => void };

const ROLE_KEY = 'signal-engine:role';
const firstMission: Mission = {
  role: 'client_partner', business_situation: 'account_review', target_type: 'client', target: '', business_question: 'growth',
  horizon_days: 90, selected_dimensions: defaultDimensions('client_partner', 'account_review', 'growth'),
};
const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

export function Cockpit({ config }: { config: AppConfig }) {
  const [session, setSession] = useState<Session | null | undefined>(config.needsSignIn ? undefined : null);
  const [mission, setMission] = useState(firstMission);
  const [evidenceMode, setEvidenceMode] = useState<EvidenceMode>(config.defaultEvidence);
  const [view, setView] = useState<View>({ kind: 'welcome' });
  const [recent, setRecent] = useState<RunRecord[]>([]);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'problem' } | null>(null);
  const [focus, setFocus] = useState<{ section: string; at: number } | null>(null);
  const [setupOpen, setSetupOpen] = useState(true);
  const running = useRef<AbortController | null>(null);
  const stage = useRef<HTMLElement>(null);
  const signedOut = config.needsSignIn && !session;

  useEffect(() => {
    const role = localStorage.getItem(ROLE_KEY);
    if (role) setMission((m) => {
      const next = missionSchema.shape.role.safeParse(role);
      return next.success ? { ...m, role: next.data, selected_dimensions: defaultDimensions(next.data, m.business_situation, m.business_question) } : m;
    });
    if (!config.needsSignIn) return;
    const client = getSupabaseBrowserClient();
    if (!client) { setSession(null); return; }
    void client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = client.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [config.needsSignIn]);

  const refresh = useCallback(async () => {
    try { const runs = await listRuns(config); setRecent(runs); return runs; } catch (e) { setNotice({ text: messageOf(e), tone: 'problem' }); return []; }
  }, [config]);

  const userId = session?.user.id;
  useEffect(() => {
    if (config.needsSignIn && !userId) return;
    void refresh().then((runs) => {
      const wanted = new URLSearchParams(location.search).get('run');
      const found = runs.find((r) => r.run_id === wanted);
      if (found) open(found);
    });
    return () => running.current?.abort();
    // `open` only sets state, so it is safe to leave out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, config.needsSignIn, userId]);

  function remember(runId: string | null) {
    const url = new URL(location.href);
    if (runId) url.searchParams.set('run', runId); else url.searchParams.delete('run');
    history.replaceState(null, '', url);
  }
  function toTop() { requestAnimationFrame(() => stage.current?.scrollIntoView({ block: 'start' })); }
  function open(run: RunRecord) {
    running.current?.abort();
    setMission(run.mission); setEvidenceMode(run.evidence_mode);
    setView({ kind: 'readout', base: run, challenge: null });
    setNotice(null); setSetupOpen(false); remember(run.run_id); toTop();
  }
  function goHome() {
    running.current?.abort();
    setView({ kind: 'welcome' }); setNotice(null); setSetupOpen(true); remember(null);
  }

  async function run(next: Mission, options: { compareWith?: RunRecord; mode?: EvidenceMode } = {}) {
    const parsed = missionSchema.safeParse(next);
    if (!parsed.success) {
      setSetupOpen(true);
      setNotice({ text: parsed.error.issues[0].message, tone: 'problem' });
      requestAnimationFrame(() => document.getElementById('target')?.focus());
      return;
    }
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const compareWith = options.compareWith ?? null;
    const mode = options.mode ?? evidenceMode;
    if (!compareWith) setMission(parsed.data);
    setNotice(null); setSetupOpen(false);
    setView({ kind: 'running', mission: parsed.data, events: [], compareWith });
    toTop();
    try {
      const record = await startRun(config, {
        mission: parsed.data, evidenceMode: mode, signal: controller.signal,
        onEvent: (e) => setView((v) => (v.kind === 'running' && running.current === controller ? { ...v, events: [...v.events, e] } : v)),
      });
      if (running.current !== controller) return;
      setView(compareWith ? { kind: 'compare', a: compareWith, b: record } : { kind: 'readout', base: record, challenge: null });
      if (!compareWith) remember(record.run_id);
      toTop();
      void refresh();
    } catch (e) {
      if (isAbort(e) || running.current !== controller) return;
      setView({ kind: 'error', message: messageOf(e), retry: () => void run(next, options) });
    }
  }

  async function describe(text: string) {
    try {
      const intent = await parseIntentRemote(text, mission.role);
      setMission(intent.mission);
      if (!intent.mission.target) {
        setNotice({ text: 'Got the situation. Who or what should we look at?', tone: 'info' });
        requestAnimationFrame(() => document.getElementById('target')?.focus());
        return;
      }
      await run(intent.mission);
    } catch (e) { setNotice({ text: messageOf(e), tone: 'problem' }); }
  }

  function useTemplate(t: MissionTemplate) {
    const { role, business_situation, business_question } = t.mission;
    // Sample accounts are fictional, so with live sources the reader supplies the name.
    const next: Mission = { ...t.mission, target: evidenceMode === 'demo' ? t.sample : '', selected_dimensions: defaultDimensions(role, business_situation, business_question) };
    setMission(next);
    if (next.target) void run(next);
    else {
      setSetupOpen(true);
      setNotice({ text: 'Good choice. Name the account or theme, then build the readout.', tone: 'info' });
      requestAnimationFrame(() => document.getElementById('target')?.focus());
    }
  }

  const look = (section: string) => setFocus({ section, at: Date.now() });

  async function followUp(f: FollowUp) {
    if (view.kind !== 'readout') return;
    const { base } = view;
    setNotice(null);
    switch (f.kind) {
      case 'exclude': case 'only':
        try {
          const challenge = await challengeRun(config, base, modificationFor(f.kind, f.groups));
          setView({ kind: 'readout', base, challenge }); toTop();
        } catch (e) { setNotice({ text: messageOf(e), tone: 'problem' }); }
        return;
      case 'horizon': return run({ ...base.mission, horizon_days: f.horizon_days }, { mode: base.evidence_mode });
      case 'compare': return run({ ...base.mission, target: f.target }, { compareWith: base, mode: base.evidence_mode });
      case 'compare_question':
        return run({ ...base.mission, business_question: f.question, selected_dimensions: defaultDimensions(base.mission.role, base.mission.business_situation, f.question) }, { compareWith: base, mode: base.evidence_mode });
      case 'why': return look('evidence');
      case 'would_change': return look('would-change');
      case 'what_changed': return look('ledger');
      case 'reset': return setView({ kind: 'readout', base, challenge: null });
      case 'unknown':
        setNotice({ text: 'I can leave out or isolate a source, change the time window, compare with another name, or explain the view. Try "without news" or "compare with Meridian Bank".', tone: 'info' });
    }
  }

  async function remove(run: RunRecord) {
    if (!confirm(`Remove ${run.mission.target} and its history?`)) return;
    try { for (const r of recent.filter((x) => sameSubject(x, run))) await removeRun(config, r.run_id); await refresh(); } catch (e) { setNotice({ text: messageOf(e), tone: 'problem' }); }
  }

  if (session === undefined) return <main className="splash" aria-busy="true"><Flag group="logo" size={48} /></main>;
  if (signedOut) return <SignIn />;

  const busy = view.kind === 'running';
  return (
    <div className="cockpit">
      <a className="skip" href="#stage">Skip to the readout</a>
      <MissionPanel
        mission={mission} evidenceMode={evidenceMode} busy={busy} open={setupOpen} onToggle={setSetupOpen}
        onHome={goHome} onDescribe={describe} onRun={() => void run(mission)} onEvidenceMode={setEvidenceMode}
        onChange={(m) => { setMission(m); localStorage.setItem(ROLE_KEY, m.role); }}
        account={session ? { email: session.user.email ?? 'Signed in', signOut: () => void getSupabaseBrowserClient()?.auth.signOut().then(goHome) } : null}
      />
      <main className="stage" id="stage" ref={stage} tabIndex={-1}>
        <div className="notice-slot" role="status">
          {notice && <p className={`notice ${notice.tone}`}>{notice.text}<button type="button" className="quiet" onClick={() => setNotice(null)}>Dismiss</button></p>}
        </div>
        {view.kind === 'welcome' && (
          <Welcome recent={recent} evidenceMode={evidenceMode} savedOn={config.storage === 'browser' ? 'this browser' : 'your account'}
            onTemplate={useTemplate} onOpen={open} onRemove={remove}
            onClear={config.storage === 'browser' ? () => { clearLocal(); void refresh(); } : null} />
        )}
        {view.kind === 'running' && <Progress mission={view.mission} events={view.events} compareWith={view.compareWith} onCancel={() => { running.current?.abort(); if (view.compareWith) open(view.compareWith); else goHome(); }} />}
        {view.kind === 'readout' && (
          <Readout key={(view.challenge ?? view.base).run_id} record={view.challenge ?? view.base} base={view.challenge ? view.base : null} focus={focus}
            onReset={() => followUp({ kind: 'reset' })} onRerun={() => void run(view.base.mission, { mode: view.base.evidence_mode })} />
        )}
        {view.kind === 'compare' && <Compare a={view.a} b={view.b} onOpen={open} />}
        {view.kind === 'error' && (
          <section className="problem"><h1>That run did not finish</h1><p>{view.message}</p>
            <div className="row"><button type="button" className="primary" onClick={view.retry}>Try again</button><button type="button" className="plain" onClick={goHome}>Back to start</button></div>
          </section>
        )}
        {view.kind === 'readout' && <AskBar record={view.base} challenged={Boolean(view.challenge)} onFollowUp={followUp} />}
      </main>
    </div>
  );
}
