import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultDimensions } from '@/lib/catalog/missions';
import type { Mission, ModelOutput, Readout } from '@/lib/types/contracts';
import type { LLMClient } from '@/lib/llm/llm-client';
import { narrate, NUMERIC_GUARDRAIL } from '@/lib/llm/narrate';

const mission: Mission = {
  role: 'client_partner', business_situation: 'qbr', target_type: 'client', target: 'Contoso', business_question: 'growth', horizon_days: 90,
  selected_dimensions: defaultDimensions('client_partner', 'qbr', 'growth'),
};
const readout: Readout = {
  headline: 'Early momentum', bottom_line: 'Template bottom line.', role_implication: 'Template implication.', narration_source: 'template',
  confidence_text: 'Medium', confidence_reasons: [], dimensions: [],
  drivers: [{ source: 'GDELT', group: 'news', signal_type: 'news_tone', title: 'News tone', observed: '777', meaning: 'Warmer.', effect: 'supports_momentum',
    strength: 'slight', series: [888], current: 999, evidence_ids: [], source_url: null }],
  missing: [], next_checks: [], would_change: [], what_changed: [],
};
const output: ModelOutput = {
  score: 34, band: 'strong_momentum', confidence: 0.6, confidence_label: 'medium', score_range_low: -5, score_range_high: 48, allowed_numbers: [34, 0.6, -5, 48, NaN],
  explanation: { weighted_reliability: 1, missing_data_penalty: 0, concentration_penalty: 0, dispersion: 0, cross_signal_adjustment: 0, expected_sources: [], missing_sources: [] },
};
const good = { bottom_line: 'Contoso shows early momentum, scoring 34 over 90 days.', role_implication: 'It may be a good moment to ask about new work.' };

function fake(...replies: unknown[]) {
  const calls: Array<Parameters<LLMClient['complete']>[0]> = [];
  const llm: LLMClient = {
    complete: async (i) => {
      const json = replies[Math.min(calls.length, replies.length - 1)];
      calls.push(i);
      if (json instanceof Error) throw json;
      return { text: '', json, model: 'fake' };
    },
  };
  return { llm, calls };
}
const run = (llm: LLMClient | null, target = 'Contoso') => narrate({ mission: { ...mission, target }, readout, output, llm });

test('accepts clean prose and changes only the two passages', async () => {
  const { llm, calls } = fake(good);
  assert.deepEqual(await run(llm), { ...readout, ...good, narration_source: 'llm' });
  assert.equal(calls.length, 1);
});

test('the prompt carries the guardrail, the finite allowed numbers and no raw data', async () => {
  const { llm, calls } = fake(good);
  await run(llm);
  assert.ok(calls[0].system.includes(NUMERIC_GUARDRAIL));
  const sent = calls[0].messages[0].content;
  assert.deepEqual(JSON.parse(sent).model_output_json.allowed_numbers, [34, 0.6, -5, 48, 90]);
  for (const raw of ['777', '888', '999']) assert.ok(!sent.includes(raw));
});

test('one stricter retry, then success', async () => {
  const { llm, calls } = fake({ ...good, bottom_line: 'Up 35 points.' }, good);
  assert.equal((await run(llm)).narration_source, 'llm');
  assert.equal(calls.length, 2);
  assert.ok(calls[1].system.length > calls[0].system.length && calls[1].system.includes('allowed_numbers'));
});

test('every kind of unsafe passage ends in the untouched template', async () => {
  const bad = [
    '', '   ', 'Growth doubled.', 'Up 34 million.', 'A gain of seven points.', 'Now at 34.5.', 'See https://example.org for more.', 'Read more at example.com today.',
    '**Strong** momentum.', '- momentum is building', 'Line one\nline two', 'You should call them.', 'We recommend a meeting.', 'A good time to buy the stock.',
    'Analysts are bullish.', 'word '.repeat(61),
  ];
  for (const text of bad) {
    for (const field of ['bottom_line', 'role_implication']) {
      const { llm, calls } = fake({ ...good, [field]: text });
      assert.equal(await run(llm), readout, text);
      assert.equal(calls.length, 2, text);
    }
  }
});

test('malformed replies are retried once and outages are not', async () => {
  for (const json of [undefined, null, {}, { ...good, extra: 'x' }, { ...good, bottom_line: 5 }]) {
    const { llm, calls } = fake(json);
    assert.equal(await run(llm), readout);
    assert.equal(calls.length, 2);
  }
  const { llm, calls } = fake(new Error('timeout'));
  assert.equal(await run(llm), readout);
  assert.equal(calls.length, 1);
  assert.equal(await run(null), readout);
});

test('a name with digits, a dot or a loaded word is allowed, but only as the name', async () => {
  const say = (target: string, bottom_line: string) => run(fake({ ...good, bottom_line }).llm, target).then((r) => r.narration_source);
  assert.equal(await say('3M', '3M looks steady.'), 'llm');
  assert.equal(await say('3M', 'The value rose by $3M.'), 'template');
  assert.equal(await say('3M', 'The value rose by 3 million.'), 'template');
  assert.equal(await say('Forever 21', 'Forever 21 looks steady.'), 'llm');
  assert.equal(await say('Forever 21', 'There were 21 filings.'), 'template');
  assert.equal(await say('Booking.com', 'Booking.com looks steady.'), 'llm');
  assert.equal(await say('30', 'Up 30 points.'), 'template');
});
