import { RULES } from '@/lib/catalog/rules';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { defaultDimensions, TEMPLATES } from '../lib/catalog/missions';
import { applyChallenge, modificationFor } from '../lib/pipeline/challenge';
import { executeRun, RunPausedError } from '../lib/pipeline/execute';
import { buildBrief } from '../lib/readout/brief';
import { briefToMarkdown } from '../lib/readout/markdown';
import { applyRunToMemory } from '../lib/storage/memory-reducer';
import type { AgentResult, EntityMemory, Mission, RunEvent, RunRecord } from '../lib/types/contracts';
import { emptyMemory } from '../lib/types/keys';

before(() => { process.env.SIGNAL_DEMO_DELAY = '0'; delete process.env.LLM_PROVIDER; });
const now = new Date('2026-12-01T09:00:00Z');
const missionOf = (i: number): Mission => {
  const t = TEMPLATES[i];
  return { ...t.mission, target: t.sample, selected_dimensions: defaultDimensions(t.mission.role, t.mission.business_situation, t.mission.business_question) };
};
async function run(mission: Mission, memory: EntityMemory = emptyMemory(), id = 'run-1', extra: Partial<Parameters<typeof executeRun>[0]> = {}) {
  const events: RunEvent[] = [];
  const record = await executeRun({ runId: id, mission, evidenceMode: 'demo', storageMode: 'ephemeral', memory, now, emit: (e) => { events.push(e); }, ...extra });
  return { record, events };
}
const JARGON = /z-score|sigma|EWMA|CUSUM|posterior|mission_type|undefined|NaN|\bnull\b|[a-z]+_[a-z]+/;
const prose = (r: RunRecord) => {
  const o = r.readout;
  return [o.headline, o.bottom_line, o.role_implication, o.confidence_text, ...o.confidence_reasons, ...o.next_checks, ...o.would_change, ...o.what_changed,
    ...o.dimensions.flatMap((d) => [d.label, d.state, d.rationale]), ...o.drivers.flatMap((d) => [d.title, d.observed, d.meaning]), ...o.missing.map((m) => m.reason), ...r.model.hypotheses.map((h) => h.claim)];
};

test('every template yields a complete, jargon-free readout', async () => {
  for (let i = 0; i < TEMPLATES.length; i++) {
    const { record } = await run(missionOf(i));
    const lines = prose(record);
    for (const l of lines) { assert.ok(l.trim().length > 0); assert.doesNotMatch(l, JARGON, l); }
    assert.equal(record.rules, RULES, 'or every new brief would say it is out of date');
    assert.ok(record.readout.next_checks.length >= 3);
    assert.ok(record.readout.would_change.length >= 1);
    assert.ok(record.readout.headline.includes(TEMPLATES[i].sample));
    const text = briefToMarkdown(buildBrief(record), record);
    assert.doesNotMatch(text, JARGON);
    assert.match(text, /Not real evidence/);
  }
});
test('a brief saved with a signal that has since been removed still opens and re-scores', async () => {
  const { record } = await run(missionOf(0));
  const [signal, series] = [record.raw_signals.find((s) => s.source === 'FRED')!, record.series.find((s) => s.source === 'FRED')!];
  const old: RunRecord = { ...record, raw_signals: [...record.raw_signals, { ...signal, signal_type: 'retired' }], series: [...record.series, { ...series, signal_type: 'retired' }],
    model: { ...record.model, signals: [...record.model.signals, { ...record.model.signals[0], source: 'FRED', signal_type: 'retired' }] } };
  assert.equal(briefToMarkdown(buildBrief(old), old), briefToMarkdown(buildBrief(record), record));
  const again = applyChallenge(old, modificationFor('exclude', ['news']), 'c', now.toISOString());
  assert.ok(!again.model.signals.some((s) => s.signal_type === 'retired'));
  assert.equal(applyRunToMemory(emptyMemory(), old).run_count, 1);
});
test('events are ordered, numbered and end at a readable progress', async () => {
  const { events } = await run(missionOf(0), emptyMemory(), 'r', { startSeq: 7 });
  assert.deepEqual(events.map((e) => e.seq), events.map((_, i) => i + 7));
  assert.ok(events.every((e) => e.progress >= 0 && e.progress <= 1));
  assert.ok(events.some((e) => e.kind === 'model_update'));
});
test('same inputs give the same numbers', async () => {
  const [a, b] = [await run(missionOf(1)), await run(missionOf(1))];
  assert.deepEqual(a.record.model, b.record.model);
  assert.deepEqual(a.record.readout, b.record.readout);
});
test('a second run starts from what the first one learned', async () => {
  const mission = missionOf(0);
  const first = (await run(mission)).record;
  const memory = applyRunToMemory(emptyMemory(), first);
  const second = (await run(mission, memory, 'run-2')).record;
  assert.equal(second.memory_before.prior_run?.run_id, 'run-1');
  assert.ok(second.readout.what_changed.length >= 1);
  for (const b of second.model.beliefs) {
    const was = first.model.beliefs.find((x) => x.signal_type === b.signal_type);
    if (was) assert.ok(Math.abs(b.prior_mean - was.posterior_mean) < 1e-9);
  }
  assert.ok(second.model.hypotheses.some((h) => h.previous_confidence !== null));
});
test('a challenge changes only the evidence, lowers confidence and leaves memory alone', async () => {
  const { record } = await run(missionOf(0));
  const frozen = JSON.stringify(record);
  const c = applyChallenge(record, modificationFor('exclude', ['news']), 'c1', now.toISOString());
  assert.equal(JSON.stringify(record), frozen);
  assert.ok(c.model.signals.every((s) => s.source !== 'GDELT'));
  assert.ok(c.model.output.confidence < record.model.output.confidence);
  assert.equal(c.modification?.label, 'without news coverage');
  assert.equal(c.parent_run_id, record.run_id);
  const memory = applyRunToMemory(emptyMemory(), record);
  assert.deepEqual(applyRunToMemory(memory, c), memory);
  // A run scored before the catalog changed keeps its own weights.
  const old = structuredClone(record);
  old.model.weights.EDGAR = { ...old.model.weights.EDGAR, default_weight: 0.1, effective_weight: 0.1 };
  assert.equal(applyChallenge(old, modificationFor('exclude', ['news']), 'c0', now.toISOString()).model.weights.EDGAR.effective_weight, 0.1);
  const none = applyChallenge(record, modificationFor('exclude', ['filings', 'news', 'macro', 'demand', 'community', 'regulation', 'innovation', 'contracts', 'sector', 'vendors']), 'c2', now.toISOString());
  assert.match(none.readout.headline, /^Not enough evidence/);
  assert.equal(modificationFor('exclude', ['contracts', 'vendors']).label, 'without government contracts and vendor staffing');
  assert.equal(modificationFor('only', ['filings', 'macro']).label, 'company filings and economic backdrop only');
});
test('a run that is out of time pauses and resumes without asking sources twice', async () => {
  const done: AgentResult[] = [];
  await assert.rejects(run(missionOf(0), emptyMemory(), 'p', { deadlineMs: 1, onAgentResult: (r) => { done.push(r); } }), RunPausedError);
  const full = await run(missionOf(0));
  const collected: AgentResult[] = [];
  await run(missionOf(0), emptyMemory(), 'p', { onAgentResult: (r) => { collected.push(r); } });
  let asked = 0;
  const resumed = await run(missionOf(0), emptyMemory(), 'run-1', { done: collected, onAgentResult: () => { asked++; } });
  assert.equal(asked, 0);
  assert.equal(resumed.record.model.output.score, full.record.model.output.score);
});
test('live mode with every source down still finishes and says so', async () => {
  const down = async () => { throw new Error('offline'); };
  const { record, events } = await run(missionOf(0), emptyMemory(), 'l', { evidenceMode: 'live', http: { json: down, text: down } });
  assert.match(record.readout.headline, /^Not enough evidence/);
  assert.equal(record.model.output.confidence_label, 'low');
  assert.ok(events.some((e) => e.kind === 'agent_error'));
  for (const l of prose(record)) assert.doesNotMatch(l, /offline|https?:/);
});
