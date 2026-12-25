import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { defaultDimensions, QUESTIONS, TARGET_TYPES } from '../lib/catalog/missions';
import { applyChallenge, modificationFor } from '../lib/pipeline/challenge';
import { executeRun } from '../lib/pipeline/execute';
import { readoutToMarkdown } from '../lib/readout/markdown';
import { applyRunToMemory } from '../lib/storage/memory-reducer';
import type { BusinessQuestion, Mission, RunRecord, TargetType } from '../lib/types/contracts';
import { emptyMemory, hasEvidence } from '../lib/types/keys';

before(() => { process.env.SIGNAL_DEMO_DELAY = '0'; delete process.env.LLM_PROVIDER; });
const now = new Date('2026-12-01T09:00:00Z');
const mission = (target: string, target_type: TargetType = 'client', q: BusinessQuestion = 'growth'): Mission => ({
  role: 'practice_lead', business_situation: 'account_review', target_type, target, business_question: q, horizon_days: 90,
  selected_dimensions: defaultDimensions('practice_lead', 'account_review', q),
});
const run = (m: Mission, memory = emptyMemory(), live = false, id = 'r'): Promise<RunRecord> => {
  const down = async () => { throw new Error('offline'); };
  return executeRun({ runId: id, mission: m, evidenceMode: live ? 'live' : 'demo', storageMode: 'ephemeral', memory, now, emit: () => undefined, http: live ? { json: down, text: down } : undefined });
};

test('across many names the words never contradict the evidence', async () => {
  const types = Object.keys(TARGET_TYPES) as TargetType[];
  const questions = Object.keys(QUESTIONS) as BusinessQuestion[];
  for (let i = 0; i < 160; i++) {
    const m = mission(`Account ${i}`, types[i % types.length], questions[(i * 3) % questions.length]);
    const { readout: o, model } = await run(m);
    const rival = m.target_type === 'competitor';
    assert.doesNotMatch(o.bottom_line, /No unusual movement/);
    for (const d of o.drivers) if (/^(Close to|Not enough|Moved after)/.test(d.observed)) assert.equal(d.effect, 'neutral');
    const up = model.output.band.endsWith('momentum'), down = model.output.band.endsWith('pressure');
    const good = rival ? down : up;
    if (/Nothing material points the other way/.test(o.bottom_line)) {
      assert.ok(!o.drivers.some((d) => d.effect === (up ? 'adds_pressure' : 'supports_momentum')));
      assert.ok(!o.dimensions.some((d) => d.watch === 'act' && d.tone !== 'neutral' && (d.tone === 'favourable') !== good));
    }
    if (!up && !down && o.dimensions.some((d) => d.watch === 'act')) assert.match(o.role_implication, /Start there/);
    if (o.missing.some((x) => x.source === 'EDGAR')) assert.ok(['client', 'prospect', 'competitor'].includes(m.target_type));
    if (/points both ways|Clear signals disagree/.test([o.bottom_line, ...o.confidence_reasons].join(' '))) {
      for (const effect of ['adds_pressure', 'supports_momentum']) assert.ok(o.drivers.some((d) => d.effect === effect && d.strength !== 'slight'), m.target);
    }
    if (model.output.confidence_label === 'high') assert.ok(!(model.output.score_range_low <= -10 && model.output.score_range_high >= 10));
    for (const d of o.drivers) for (const id of d.evidence_ids) assert.ok(id);
  }
});
test('a rival growing is shown as pressure on the reader, with rival questions', async () => {
  for (let i = 0; i < 40; i++) {
    const { readout } = await run(mission(`Rival ${i}`, 'competitor'));
    const growth = readout.dimensions.find((d) => d.id === 'account_growth')!;
    if ((growth.intensity ?? 0) >= 0.35) { assert.equal(growth.tone, 'pressure'); assert.ok(!readout.next_checks.some((q) => /new budget this year/.test(q))); return; }
  }
  assert.fail('no growing rival in the sample');
});
test('an outage is not news: it is not compared, and it does not become the baseline', async () => {
  const m = mission('Northwind Retail');
  const good = await run(m);
  // Same memory on purpose: the outage follows a good reading of the same account.
  const memory = applyRunToMemory(emptyMemory(), good);
  const outage = await run(m, memory, true, 'r2');
  assert.equal(hasEvidence(outage.model.output), false);
  assert.match(outage.readout.bottom_line, /could be reached, so this says nothing about Northwind Retail/);
  assert.equal(outage.readout.what_changed.length, 1);
  assert.match(outage.readout.what_changed[0], /nothing to compare/);
  assert.deepEqual(applyRunToMemory(memory, outage), memory);
});
test('a what-if does not rewrite what changed since last time', async () => {
  const m = mission('Northwind Retail');
  const second = await run(m, applyRunToMemory(emptyMemory(), await run(m)), false, 'r2');
  const c = applyChallenge(second, modificationFor('only', ['news']), 'c', now.toISOString());
  assert.deepEqual(c.readout.what_changed, second.readout.what_changed);
});
test('links cannot break out of the exported brief', async () => {
  const r = structuredClone(await run(mission('Northwind Retail')));
  r.evidence = [{ id: 'x', source: 'GDELT', title: 'Hi](https://evil.example) <img>', url: 'https://a.example/x)![p](https://evil.example/p.png', published_at: null }];
  const line = readoutToMarkdown(r).split('\n').find((l) => l.includes('a.example'))!;
  assert.equal((line.match(/[()]/g) ?? []).length, 4, line);
  assert.match(line, /x%29!\[p\]%28https/);
});

test('the brief points out telling events once and shares its links between sources', async () => {
  const record = await run(mission('Northwind Retail'));
  const item = (source: 'EDGAR' | 'USASPENDING', n: number, highlight?: string) =>
    ({ id: `${source}:${n}`, source, title: `${source} item ${n}`, url: `https://example.com/${source}/${n}`, published_at: '2026-06-01', ...(highlight && { highlight }) });
  const brief = readoutToMarkdown({ ...record, evidence: [item('EDGAR', 0, 'Expect a savings target.'), ...Array.from({ length: 9 }, (_, i) => item('EDGAR', i + 1)), item('USASPENDING', 1)] });
  assert.match(brief, /## Know before you walk in\n- 2026-06-01: \[EDGAR item 0\]\(https:\/\/example\.com\/EDGAR\/0\)\. Expect a savings target\./);
  const sources = brief.split('## Sources')[1];
  assert.ok(sources.includes('USASPENDING item 1') && !sources.includes('EDGAR item 0)') && (sources.match(/^- /gm) ?? []).length === 8);
});
