import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strangeFigures } from '@/lib/agents/research';
import { buildBrief } from '@/lib/readout/brief';
import { dealOf, onceLine, partsLine } from '@/lib/readout/explain';
import { briefToMarkdown } from '@/lib/readout/markdown';
import type { EvidenceItem, Figure, OneOff, Parts, RunRecord } from '@/lib/types/contracts';
import saved from './fixtures/briefs.json';

const parts = (list: Array<[string, number, number]>, over: Partial<Parts> = {}): Parts => ({
  by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total: list.reduce((n, x) => n + x[1], 0) * 1e6, before: list.reduce((n, x) => n + x[2], 0) * 1e6,
  list: list.map(([name, value, prior]) => ({ name, value: value * 1e6, prior: prior * 1e6 })), ...over,
});

test('parts: one sentence says where the change came from', () => {
  assert.equal(partsLine(parts([['US', 12495, 14598], ['Other international', 10342, 7844], ['China', 5209, 5653]], { by: 'region' })), 'US down 14%, everywhere else up 32%, China down 7.9%');
  assert.equal(partsLine(parts([['Commercial Airplanes', 10720, 11094], ['Defense', 7935, 6902], ['Global Services', 5574, 5370]])), 'Defense grew 15% while Commercial Airplanes fell 3.4%');
  assert.equal(partsLine(parts([['Super Intelligence', 7560, 813], ['Connectivity', 5248, 3097], ['Space', 1767, 1666]])), 'Super Intelligence brought in $6.75B of the $9B growth');
  assert.equal(partsLine(parts([['A', 100, 100], ['B', 101, 100]])), null, 'nothing moved');
});

test('one-time amounts: the growth without them is worked out and marked as ours', () => {
  const once = (what: OneOff['what'], amount: number, name?: string): OneOff => ({ what, on: 'sales', amount, name, text: '' });
  assert.equal(onceLine([once('credits', -475e6), once('refund', -339e6)], 28046e6, 28095e6, 'USD', false), 'Credits it took back and duty refunds owed to customers cut sales by $814M. Without them, sales would be up about 2.7% (our arithmetic).');
  assert.equal(onceLine([once('bought', 272e6, 'Frontier')], 7023e6, 6843e6, 'USD', true), 'Frontier, which its parent bought, added $272M. Without it, sales would be down about 1.3% (our arithmetic).');
  assert.equal(onceLine([], 1, 1, 'USD', false), null);
});

test('deals: what came or went is named only when the filing names it', () => {
  const of = (q: string) => { const d = dealOf(q, '2026-07-02', 'u'); return d && [d.what, d.name, d.date]; };
  assert.deepEqual(of('On June 29, 2026, Acme International Inc. completed the previously announced spin-off (the “Spin-Off”) of Acme Aerospace Inc.'), ['left', 'Acme Aerospace', '2026-06-29']);
  assert.deepEqual(of('On May 5, 2026, the Company completed its acquisition of Brightline Software, Inc. for cash.'), ['bought', 'Brightline Software', '2026-05-05']);
  assert.equal(of('Merger Sub merged with and into the Company, with the Company continuing as the surviving corporation.'), null);
  assert.equal(of('The Company entered into a credit agreement.'), null);
});

test('study steps: a figure that no finding has takes the step off the page', () => {
  const known = 'Sales rose 2.6% to $7.0 billion. A hearing is set for January 8, 2027.';
  assert.deepEqual(strangeFigures('Ask what drove the 2.6% before January 8, 2027', known), []);
  assert.deepEqual(strangeFigures('Check the 2.9% card rate', known), ['2.9%']);
  assert.deepEqual(strangeFigures('Ask who decides', known), []);
});

const base = (saved as unknown as Record<string, RunRecord>).stripe;
const figure = (kind: Figure['kind'], value: number, prior: number, more: Partial<EvidenceItem> = {}): EvidenceItem => ({
  id: kind, source: 'EDGAR', title: 'x', url: 'https://www.sec.gov/q', published_at: '2026-09-30', highlight: null, signal_types: [],
  figure: { kind, value: value * 1e6, prior: prior * 1e6, change: (value / prior - 1) * 100, end: '2026-09-30', period: 'quarter', currency: 'USD' }, ...more,
} as unknown as EvidenceItem);
const growth = (values: number[]) => ({
  raw_signals: [{ ...base.raw_signals[0], source: 'EDGAR', signal_type: 'revenue_growth', raw_value: values.at(-1)!, timestamp: '2026-09-30T00:00:00Z' }],
  series: [{ signal_type: 'revenue_growth', points: ['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((ts, i) => ({ ts: `${ts}T00:00:00Z`, value: values[i] })) }],
});
const page = (evidence: EvidenceItem[], more: object = {}) => buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', legal_name: undefined, cik: '0000000001' }, evidence,
  sources: base.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)), raw_signals: [], series: [], ...more } as unknown as RunRecord);

test('chart: the split comes first, and only when it adds up to the sales on the page', () => {
  const split = parts([['Air', 70, 50], ['Land', 40, 45]]);
  const b = page([figure('sales', 110, 95, { parts: split })], growth([9, 8, 7, 6, 5, 15.8]));
  assert.deepEqual([b.exhibit!.form, b.exhibit!.title, b.exhibit!.stands], ['rows', 'Where the change came from, by division', 'sales']);
  assert.match(b.summary, /Air grew 40% while Land fell 11%/, 'the line above already says what the chart shows');
  assert.deepEqual(b.exhibit!.bars.map((x) => [x.label, x.value, x.tone]), [['Air', 20e6, 'good'], ['Land', -5e6, 'hard']]);
  assert.match(briefToMarkdown(b, base), /\| Division \| Sales \| A year earlier \| Change \|/);
  assert.equal(page([figure('sales', 220, 190, { parts: split })], growth([9, 8, 7, 6, 5, 15.8])).exhibit!.form, 'time', 'a split of another total is not shown');
});

test('chart: growth by quarter labels the newest, the year before and the extreme', () => {
  const b = page([figure('sales', 110, 100)], growth([30, 4, 7, 6, 5, 10]));
  assert.equal(b.exhibit!.title, 'Growth picked up from 4% a year ago to 10%');
  assert.deepEqual(b.exhibit!.bars.map((x) => x.text), ['+30%', '+4%', null, null, null, '+10%']);
  assert.deepEqual(b.exhibit!.bars.map((x) => x.tone), ['past', 'past', 'past', 'past', 'past', 'good']);
  const once: OneOff[] = [{ what: 'bought', on: 'sales', amount: 5e6, name: 'Brightline', text: '' }];
  assert.equal(page([figure('sales', 110, 100, { one_offs: once })], growth([30, 4, 7, 6, 5, 10])).exhibit, null, 'one quarter that is not like the others is not drawn next to them');
});

test('reading: orders explain growth, and the numbers and our reading are judged apart', () => {
  const b = page([figure('sales', 110, 100), figure('backlog', 163, 100)]);
  assert.match(b.summary, /Signed work still to be delivered is \$163M, up 63% in a year/);
  assert.equal(b.sure!.numbers.word, 'Solid');
  assert.notEqual(b.sure!.ours.word, 'Solid', 'nobody but us says it');
  assert.equal(b.stepsTitle, 'Our read');
  assert.match(b.steps[1].text, /now/);
  assert.equal(b.steps.some((s) => /do not know/i.test(s.text)), false, 'said once, further down');
});

test('older briefs say so', () => {
  assert.equal(page([figure('sales', 110, 100)]).older, true);
  assert.equal(page([figure('sales', 110, 100)], { rules: 2 }).older, false);
});
