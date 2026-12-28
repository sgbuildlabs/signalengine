'use client';

import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isCompany } from '@/lib/catalog/sources';
import { defaultDimensions, missionSchema } from '@/lib/catalog/missions';
import { ApiError, getResearch, getRunById, keepResearch, listRuns, parseIntentRemote, removeSubject, startRun, type Study } from '@/lib/client/api';
import type { AppConfig } from '@/lib/client/config';
import { clearLocal } from '@/lib/client/history';
import { buildBrief } from '@/lib/readout/brief';
import { type Goal, GOALS } from '@/lib/readout/brief-copy';
import type { IntentResult } from '@/lib/llm/intent-rules';
import { THREE, wholeTopic } from '@/lib/llm/target';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';
import type { EvidenceMode, Mission, ResolvedEntity, RunEvent, RunRecord } from '@/lib/types/contracts';
import { BriefPage } from './brief';
import { Compare } from './compare';
import { EXAMPLE, Home, sameSubject } from './home';
import { Loading } from './loading';
import { SearchBox } from './search-box';
import { SignIn } from './sign-in';

type View =
  | { kind: 'home' }
  | { kind: 'running'; mission: Mission; events: RunEvent[]; studying: boolean; /** Read, and waiting for the web study. */ record: RunRecord | null; compareWith: RunRecord | null; back: Settled | null }
  | Settled
  | { kind: 'error'; message: string; retry: () => void; back: Settled | null };
/** Views worth coming back to. */
type Settled = { kind: 'brief'; record: RunRecord } | { kind: 'compare'; a: RunRecord; b: RunRecord };

/** Longer than a study takes, second try included. After that the records are shown without it. */
const STUDY_WAIT_MS = 110_000;
const GOAL_KEY = 'signal-engine:goal';
/** The scoring behind the page wants a role, a question and a time window. Nobody has to choose them. */
const missionFor = (target: string): Mission => ({
  role: 'client_partner', business_situation: 'account_review', target_type: 'client', target, business_question: 'growth', horizon_days: 90,
  selected_dimensions: defaultDimensions('client_partner', 'account_review', 'growth'),
});
/** Which box a problem belongs to, so it is shown where the reader is. */
type Problem = { text: string; at: 'search' | 'compare' };
const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';
/** Words nothing was read from are taken as they are, but only when they could be a name: "hello, what changed?" is not one. */
const asName = (text: string, i: IntentResult) => (!i.goal && !i.understood.length && !/[?!<>]/.test(text) && /[\p{L}\p{N}]/u.test(text) && text.split(/\s+/).length <= 3 ? text : '');
/** `waiting`: it will still come. `failed`: it can be asked for again. `off`: this site cannot make one now. */
export type StudyState = 'waiting' | 'failed' | 'off';
/** A page whose records make a point of their own is worth reading before the web study arrives. */
const standsAlone = (r: RunRecord) => { const b = buildBrief(r); return b.person || (!b.topic && !!r.entity.cik && b.sure !== null); };
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

export function Cockpit({ config }: { config: AppConfig }) {
  const [session, setSession] = useState<Session | null | undefined>(config.needsSignIn ? undefined : null);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [recent, setRecent] = useState<RunRecord[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [reading, setReading] = useState(false);
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [goal, setGoal] = useState<Goal>('sell');
  const running = useRef<AbortController | null>(null);
  /** Web studies by brief, for as long as the page is open. */
  const [studies, setStudies] = useState<Record<string, StudyState>>({});
  const showNow = useRef<(() => void) | null>(null);
  const stage = useRef<HTMLElement>(null);
  const moveFocus = useRef(false);
  const signedOut = config.needsSignIn && !session;

  useEffect(() => {
    try { const saved = localStorage.getItem(GOAL_KEY); if (saved && saved in GOALS) setGoal(saved as Goal); } catch { /* the choice is only remembered where the browser allows it */ }
    if (!config.needsSignIn) return;
    const client = getSupabaseBrowserClient();
    if (!client) { setSession(null); return; }
    void client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = client.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [config.needsSignIn]);
  const chooseGoal = (g: Goal) => { setGoal(g); try { localStorage.setItem(GOAL_KEY, g); } catch { /* see above */ } };
  const fail = (text: string, at: Problem['at'] = 'search') => setProblem({ text, at });
  /** Ends whatever is under way, so a late answer cannot replace what the reader opened since. */
  const halt = useCallback(() => { running.current?.abort(); running.current = null; setReading(false); }, []);

  const refresh = useCallback(async () => {
    try { setRecent(await listRuns(config)); } catch (e) { fail(messageOf(e)); }
  }, [config]);

  function show(next: View) {
    setProblem(null); setView(next);
    requestAnimationFrame(() => scrollTo({ top: 0, behavior: 'instant' }));
  }

  /** Shows whatever the address bar names. Used on load and for the browser's back and forward buttons. */
  const restore = useCallback(async () => {
    halt();
    const params = new URLSearchParams(location.search);
    const [first, second] = [params.get('run'), params.get('with')];
    try {
      const a = first ? await getRunById(config, first) : null;
      const b = a && second ? await getRunById(config, second) : null;
      show(a ? (b ? { kind: 'compare', a, b } : { kind: 'brief', record: a }) : { kind: 'home' });
      if (first && !a) fail(config.storage === 'browser' ? 'That brief is not saved in this browser. Search the name to make a new one.' : 'That brief no longer exists. Search the name to make a new one.');
    } catch (e) { show({ kind: 'home' }); fail(messageOf(e)); }
  }, [config, halt]);

  const userId = session?.user.id;
  useEffect(() => {
    if (config.needsSignIn && !userId) return;
    void refresh();
    void restore();
    const onPop = () => { moveFocus.current = true; void restore(); };
    addEventListener('popstate', onPop);
    return () => { removeEventListener('popstate', onPop); running.current?.abort(); };
  }, [refresh, restore, config.needsSignIn, userId]);

  // So that tabs, history and saved PDFs can be told apart.
  useEffect(() => {
    const nameIt = (r: RunRecord) => buildBrief(r).name;
    document.title = view.kind === 'brief' ? `${nameIt(view.record)} - Signal Engine` : view.kind === 'compare' ? `${nameIt(view.a)} and ${nameIt(view.b)} - Signal Engine` : 'Signal Engine';
  }, [view]);

  // After a move the reader asked for, put keyboard and screen reader at the new heading.
  const place = view.kind === 'brief' ? view.record.run_id : view.kind === 'compare' ? view.b.run_id : view.kind;
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    const heading = stage.current?.querySelector<HTMLElement>('h1');
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  }, [place]);

  function go(runId: string | null, withId: string | null = null) {
    const url = new URL(location.href);
    url.search = '';
    if (runId) url.searchParams.set('run', runId);
    if (withId) url.searchParams.set('with', withId);
    if (url.href !== location.href) history.pushState(null, '', url);
  }
  function open(run: RunRecord) {
    halt();
    moveFocus.current = true;
    show({ kind: 'brief', record: run });
    go(run.run_id);
  }
  function goHome() {
    halt();
    show({ kind: 'home' }); go(null);
  }
  function goBack(back: Settled | null) {
    halt();
    if (!back) return goHome();
    moveFocus.current = true;
    show(back);
  }

  /** Asks for the web study once and keeps it with the brief. The brief may be on screen by then, or no longer. */
  function study(record: RunRecord, pending?: Promise<Study>): Promise<RunRecord> {
    const id = record.run_id;
    const mark = (state: StudyState) => setStudies((all) => ({ ...all, [id]: state }));
    if (record.evidence_mode !== 'live' || record.entity.is_person) return Promise.resolve(record);
    mark('waiting');
    return (pending ?? getResearch(record.entity, !isCompany(record.mission.target_type), record.mission.question)).then(({ research, available }) => {
      if (!research) { mark(available ? 'failed' : 'off'); return record; }
      const full = { ...record, research };
      keepResearch(config, id, research);
      setStudies(({ [id]: _done, ...rest }) => rest);
      const swap = (r: RunRecord) => (r.run_id === id ? full : r);
      setView((v) => (v.kind === 'brief' ? { ...v, record: swap(v.record) } : v.kind === 'compare' ? { ...v, a: swap(v.a), b: swap(v.b) } : v));
      setRecent((all) => all.map(swap));
      return full;
    }, () => { mark('failed'); return record; });
  }

  /** With `then`, the finished brief is kept but not shown, because the page is about to show it next to that second one. */
  async function run(next: Mission, options: { compareWith?: RunRecord; /** Its web study, still on its way. */ compareStudy?: Promise<RunRecord>; mode?: EvidenceMode; then?: Mission } = {}): Promise<void> {
    const parsed = missionSchema.safeParse(next);
    if (!parsed.success) { fail(parsed.error.issues[0].message); return; }
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const back: Settled | null = options.compareWith ? { kind: 'brief', record: options.compareWith } : view.kind === 'brief' || view.kind === 'compare' ? view : view.kind === 'home' ? null : view.back;
    const compareWith = options.compareWith ?? null;
    moveFocus.current = true;
    show({ kind: 'running', mission: parsed.data, events: [], studying: false, record: null, compareWith, back });
    let pending: Promise<Study> | undefined;
    const onEvent = (e: RunEvent) => {
      const found = (e.phase === 'resolved' ? e.partial_result : null) as { entity: ResolvedEntity; topic: boolean } | null;
      // The study starts as soon as we know who is meant, so that it runs next to the records.
      if (found && !pending && (options.mode ?? config.defaultEvidence) === 'live' && !found.entity.is_person) {
        pending = getResearch(found.entity, found.topic, parsed.data.question, controller.signal);
        pending.catch(() => undefined);
      }
      setView((v) => (v.kind === 'running' && running.current === controller ? { ...v, studying: !!pending, events: [...v.events, e] } : v));
    };
    try {
      const record = await startRun(config, {
        mission: parsed.data, evidenceMode: options.mode ?? config.defaultEvidence, signal: controller.signal,
        onEvent,
      });
      if (running.current !== controller) return;
      if (config.storage === 'browser' && !await getRunById(config, record.run_id)) setUnsaved(record.run_id);
      void refresh();
      const coming = study(record, pending);
      if (options.then) { go(record.run_id); return await run(options.then, { compareWith: record, compareStudy: coming, mode: record.evidence_mode }); }
      if (record.evidence_mode === 'live' && (compareWith || !standsAlone(record))) {
        setView((v) => (v.kind === 'running' && running.current === controller ? { ...v, studying: true, record } : v));
        await Promise.race([Promise.all([coming, options.compareStudy]), new Promise<void>((go) => { showNow.current = go; }), new Promise((go) => setTimeout(go, STUDY_WAIT_MS))]);
        showNow.current = null;
        if (running.current !== controller) return;
      }
      // What came in the meantime is kept by run, so the newest copy is shown.
      const [first, second] = await Promise.all([options.compareStudy, coming].map((p) => (p ? Promise.race([p, Promise.resolve(null)]) : null)));
      moveFocus.current = true;
      show(compareWith ? { kind: 'compare', a: first ?? compareWith, b: second ?? record } : { kind: 'brief', record: second ?? record });
      if (compareWith) go(compareWith.run_id, record.run_id); else go(record.run_id);
    } catch (e) {
      if (isAbort(e) || running.current !== controller) return;
      moveFocus.current = true;
      show({ kind: 'error', message: messageOf(e), retry: () => void run(next, options), back });
    }
  }

  /** A bare name or a sentence around one. */
  async function search(text: string, compareWith?: RunRecord) {
    const at = compareWith ? 'compare' : 'search';
    if (text.length < 2) { fail('Type a company, an industry or a topic.', at); return; }
    if (/\s(?:vs\.?|versus)\s.+\s(?:vs\.?|versus)\s/i.test(text) || THREE.test(text)) { fail('We compare two at a time. Type two names.', at); return; }
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setProblem(null); setReading(true);
    try {
      const intent = await parseIntentRemote(text, 'client_partner', controller.signal);
      if (running.current !== controller) return;
      if (compareWith && intent.versus) { setReading(false); fail('Type one name to put next to this brief.', at); return; }
      // "A vs B": both names are read before anything is looked up.
      const second = intent.versus ? await parseIntentRemote(intent.versus, 'client_partner', controller.signal) : null;
      if (running.current !== controller) return;
      setReading(false);
      const missionOf = (i: IntentResult, target: string): Mission => ({ ...missionFor(target), target_type: i.mission.target_type, horizon_days: intent.mission.horizon_days });
      const read = intent.mission.target;
      // A topic keeps all of its words. A company is its name.
      const topic = !(read ? isCompany(intent.mission.target_type) : asName(text, intent));
      const target = topic && !intent.versus ? wholeTopic(text, read) || asName(text, intent) : read || asName(text, intent);
      if (!target) { fail('Which company, industry or topic is this about? The name alone is enough.', at); return; }
      if (intent.goal && !compareWith) chooseGoal(intent.goal);
      const asked = text.trim().slice(0, 600);
      const mission: Mission = { ...missionOf(intent, target), ...(topic && !read && target ? { target_type: 'offering' as const } : {}), ...(!intent.versus && asked.toLowerCase() !== target.toLowerCase() ? { question: asked } : {}) };
      await run(mission, compareWith ? { compareWith, mode: compareWith.evidence_mode } : second && intent.versus ? { then: missionOf(second, second.mission.target || intent.versus) } : {});
    } catch (e) { if (running.current === controller && !isAbort(e)) { setReading(false); fail(messageOf(e), at); } }
  }

  async function remove(r: RunRecord) {
    if (!confirm(`Remove ${r.mission.target} and its earlier briefs?`)) return;
    try {
      await removeSubject(config, r);
      await refresh();
      requestAnimationFrame(() => (document.getElementById('recent') ?? document.getElementById('ask'))?.focus());
    } catch (e) { fail(messageOf(e)); }
  }

  if (session === undefined) return <main className="splash" aria-busy="true" />;
  if (signedOut) return <SignIn />;

  const shown = view.kind === 'brief' ? view.record : null;
  return (
    <>
      <a className="skip" href="#stage" onClick={(e) => { e.preventDefault(); stage.current?.focus(); }}>Skip to the brief</a>
      <header className="bar no-print">
        <button type="button" className="brand" onClick={goHome}><svg viewBox="0 0 34 20" aria-hidden="true"><rect y="6" width="20" height="8" /><circle cx="27" cy="10" r="6.500" /></svg>Signal Engine</button>
        {view.kind !== 'home' && <SearchBox value={shown?.mission.target ?? ''} busy={reading} problem={problem?.at === 'search' ? problem.text : null} onSubmit={(t) => void search(t)} />}
        {session && <button type="button" className="lnk out" onClick={() => void getSupabaseBrowserClient()?.auth.signOut().then(goHome)}>Sign out</button>}
      </header>
      <main id="stage" ref={stage} tabIndex={-1}>
        <p className="sr" role="status">{view.kind === 'brief' ? 'Brief ready.' : view.kind === 'compare' ? 'Comparison ready.' : ''}</p>
        {view.kind === 'home' && (
          <Home recent={recent} busy={reading} problem={problem?.text ?? null} savedOn={config.storage === 'browser' ? 'this browser' : 'your account'}
            onSearch={(t) => void search(t)} onExample={() => void run(missionFor(EXAMPLE), { mode: 'demo' })} onOpen={open} onRemove={(r) => void remove(r)}
            onClear={config.storage === 'browser' ? () => { clearLocal(); void refresh(); } : null} />
        )}
        {view.kind === 'running' && <Loading mission={view.mission} events={view.events} compareName={view.compareWith?.mission.target ?? null} studying={view.studying} ready={view.record !== null} onShow={() => showNow.current?.()} onCancel={() => goBack(view.back)} />}
        {view.kind === 'brief' && (
          <BriefPage key={view.record.run_id} record={view.record} earlier={recent.filter((r) => r.run_id !== view.record.run_id && sameSubject(r, view.record))} goal={goal} onGoal={chooseGoal} onOpen={open}
            onRefresh={() => void run(view.record.mission, { mode: view.record.evidence_mode })}
            // "prospect" says the reader chose a company, which a plain guess ("client") does not.
            onRetype={() => void run({ ...view.record.mission, target_type: isCompany(view.record.mission.target_type) ? 'offering' : 'prospect' }, { mode: view.record.evidence_mode })}
            comparable={view.record.evidence_mode === 'live' || (config.defaultEvidence === 'demo' && view.record.mission.target !== EXAMPLE)} unsaved={unsaved === view.record.run_id} busy={reading} study={studies[view.record.run_id] ?? null} onStudy={() => void study(view.record)} onSearch={(t) => void search(t)} compareProblem={problem?.at === 'compare' ? problem.text : null}
            onCompare={(t) => void search(t, view.record)} />
        )}
        {view.kind === 'compare' && <Compare a={view.a} b={view.b} onOpen={open} />}
        {view.kind === 'error' && (
          <section className="failed"><h1>That did not finish</h1><p className="lede">{view.message}</p>
            <div className="acts"><button type="button" className="pri" onClick={view.retry}>Try again</button><button type="button" className="sec" onClick={() => goBack(view.back)}>{view.back ? 'Back to the last brief' : 'Back to start'}</button></div>
            <p className="note">Keeps happening? <a className="lnk" href={`mailto:dxlinnovationlab@gmail.com?subject=${encodeURIComponent('Signal Engine: a brief did not finish')}&body=${encodeURIComponent(`Message shown: ${view.message}\n\nWhat did you type?\n`)}`}>Tell us in an email</a></p>
          </section>
        )}
      </main>
    </>
  );
}
