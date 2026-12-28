import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readResearch, research, researchRequest } from '@/lib/agents/research';
import { wholeTopic } from '@/lib/llm/target';
import { parseIntentRules } from '@/lib/llm/intent-rules';
import type { HttpClient } from '@/lib/agents/http';

const NOW = new Date('2026-12-28T12:00:00Z');
const answer = {
  subject_kind: 'organization', headline: 'Verizon Business grew while a copper shutdown waits', why: 'Revenue rose 2.6%.', unknown: 'Full-year results are not out.',
  findings: [
    { title: 'Q3 revenue $7.023B, up 2.6%', detail: 'Revenue rose 2.6% to $7.023B in the third quarter.', date: '2026-10-26', direction: 'good', source_url: 'https://www.example0.com/page/' },
    { title: 'FCC delays the “copper” shutdown', detail: 'The FCC said on December 18 that it needs more time.', date: '2026-12-18', direction: 'hard', source_url: '' },
    { title: 'A claim without any page behind it', detail: 'Nobody can check this one, so it must go.', date: '2026-12-01', direction: 'ask', source_url: 'https://made-up.example/x' },
  ],
  actions: [{ reader: 'anyone', label: 'Ask', text: 'Ask which lines use copper.' }, { reader: 'sell', label: 'Pitch', text: 'Offer a move off copper.' }, { reader: 'nobody', label: 'x', text: 'y' }],
  watch: [
    { text: 'Fourth quarter results come out', date: '2027-01-24', source_url: 'https://ir.example.com/dates' }, { text: 'Fourth quarter earnings call', date: '2027-01-29', source_url: 'https://ir.example.com/dates' },
    { text: 'Something that is over', date: '2026-12-08', source_url: 'https://ir.example.com/dates' }, { text: 'An undated ruling', date: '', source_url: 'https://ir.example.com/dates' },
  ],
};
/** A citation over each finding named, and over the whole list of things to watch. */
function reply(a: typeof answer, cited: number[], url = (i: number) => `https://www.example${i}.com/page`) {
  const text = JSON.stringify(a);
  const annotations = cited.map((i) => ({ type: 'url_citation', url: url(i), title: `Page ${i}`, start_index: text.indexOf(JSON.stringify(a.findings[i].title)), end_index: text.indexOf(a.findings[i].detail) + a.findings[i].detail.length }));
  annotations.push({ type: 'url_citation', url: 'https://ir.example.com/dates', title: 'Dates', start_index: text.indexOf('"watch"'), end_index: text.length });
  return { status: 'completed', output: [{ type: 'web_search_call' }, { type: 'message', content: [{ type: 'output_text', text, annotations }] }] };
}

test('a finding is kept only with the page that stands behind it', () => {
  const r = readResearch(reply(answer, [0, 1]), NOW)!;
  assert.deepEqual(r.findings.map((f) => [f.title, f.sources[0].url]), [['Q3 revenue $7.023B, up 2.6%', 'https://www.example0.com/page'], ['FCC delays the “copper” shutdown', 'https://www.example1.com/page']]);
  assert.deepEqual(r.actions.map((x) => x.reader), ['anyone', 'sell']);
});
test('a step with a figure that no finding has is dropped, also when the headline or the reason gives it', () => {
  const step = (text: string) => ({ reader: 'anyone', label: 'Ask', text });
  const texts = ['Ask what drove the 2.6%.', 'Ask about the 2.9% card rate.', 'Ask about the 41 sites.', 'Ask again after January 29, 2027.'];
  const r = readResearch(reply({ ...answer, why: 'It has 41 sites.', headline: 'It has 41 sites', actions: texts.map(step) }, [0, 1]), NOW)!;
  assert.deepEqual(r.actions.map((x) => x.text), [texts[0], texts[3]]);
});
test('a citation that spans the whole reply does not put its page under every finding', () => {
  const r = reply(answer, [0, 1]);
  const { text, annotations } = r.output[1].content![0];
  annotations.unshift({ type: 'url_citation', url: 'https://wide.example/', title: 'Wide', start_index: 0, end_index: text.length });
  assert.deepEqual(readResearch(r, NOW)!.findings.map((f) => f.sources.map((x) => x.url)), [['https://www.example0.com/page'], ['https://www.example1.com/page']]);
});
test('days that have passed, are missing or were guessed are not announced', () => {
  assert.deepEqual(readResearch(reply(answer, [0, 1]), NOW)!.watch.map((w) => w.date), ['2027-01-29']);
});
test('too few sourced findings, a private person or a broken reply give nothing', () => {
  assert.equal(readResearch(reply(answer, [0]), NOW), null);
  assert.equal(readResearch(reply({ ...answer, subject_kind: 'private_person' }, [0, 1]), NOW), null);
  assert.equal(readResearch({ output: [{ type: 'message', content: [{ text: 'not json' }] }] }, NOW), null);
  assert.equal(readResearch({ error: 'x' }, NOW), null);
});
test('links that are not web addresses are never kept', () => {
  assert.equal(readResearch(reply(answer, [0, 1], () => 'javascript:alert(1)'), NOW), null);
});

const http = (answers: Array<unknown | Error>) => {
  const asked: string[] = [];
  const client = { json: async (_u: string, o: { body?: string }) => { asked.push(o.body!); const a = answers.shift(); if (a instanceof Error) throw a; return a; }, text: async () => '' } as unknown as HttpClient;
  return { client, asked };
};
test('one brief never costs more than two requests, and a slow failure is not repeated', async () => {
  const bad = http([{ output: [] }, { output: [] }, reply(answer, [0, 1])]);
  assert.equal(await research({ name: 'X Corp', topic: false }, 'k', bad.client), null);
  assert.equal(bad.asked.length, 2);
  let t = Number(NOW);
  const slow = http([{ output: [] }, reply(answer, [0, 1])]);
  assert.equal(await research({ name: 'X Corp', topic: false }, 'k', slow.client, undefined, () => (t += 40_000)), null);
  assert.equal(slow.asked.length, 1);
  const good = http([reply(answer, [0, 1])]);
  assert.equal((await research({ name: 'X Corp', topic: false }, 'k', good.client, undefined, () => Number(NOW)))!.findings.length, 2);
  assert.equal(good.asked.length, 1);
});
test('the request carries the whole question at the five-cent level and nothing it was not given', () => {
  const r = researchRequest({ name: 'Safety of AI agents', topic: true, question: 'Is it safe to let AI agents shop?' }, NOW);
  assert.equal(r.reasoning.effort, 'medium');
  assert.deepEqual(JSON.parse(r.input), { subject: 'Safety of AI agents', question: 'Is it safe to let AI agents shop?' });
  assert.match(r.instructions, /Today is 2026-12-28/);
});

test('a topic keeps all of its words', () => {
  const whole = (text: string) => wholeTopic(text, parseIntentRules(text, 'client_partner').mission.target);
  const all = 'Safety and risk of personal AI agents for shopping';
  assert.equal(whole(all), all);
  assert.equal(whole('cloud migration in banks'), 'cloud migration in banks');
  assert.equal(whole('What should hospitals know before buying AI scribes?'), 'What should hospitals know before buying AI scribes');
  for (const [text, target] of [['cybersecurity', 'cybersecurity'], ['Cybersecurity trends 2026', 'Cybersecurity'], ['What is happening with cybersecurity in hospitals?', 'cybersecurity in hospitals'], ['Is demand for cybersecurity growing?', 'cybersecurity']]) assert.equal(whole(text).toLowerCase(), target.toLowerCase());
  assert.equal(wholeTopic('hello, what changed?', ''), '');
  assert.equal(wholeTopic('right to repair laws for farm equipment', ''), 'right to repair laws for farm equipment');
});
