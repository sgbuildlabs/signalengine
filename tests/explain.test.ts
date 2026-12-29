import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strangeFigures } from '@/lib/agents/research';
import { buildBrief, shownFacts } from '@/lib/readout/brief';
import { partsLine } from '@/lib/readout/explain';
import { briefToMarkdown } from '@/lib/readout/markdown';
import { rise } from '@/lib/readout/words';
import type { EvidenceItem, Figure, Parts, RunRecord } from '@/lib/types/contracts';
import saved from './fixtures/briefs.json';

const parts = (list: Array<[string, number, number]>, over: Partial<Parts> = {}): Parts => ({
  by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total: list.reduce((n, x) => n + x[1], 0) * 1e6, before: list.reduce((n, x) => n + x[2], 0) * 1e6,
  list: list.map(([name, value, prior]) => ({ name, value: value * 1e6, prior: prior * 1e6 })), ...over,
});

test('parts: one sentence says where the change came from', () => {
  assert.equal(partsLine(parts([['US', 12495, 14598], ['Other international', 10342, 7844], ['China', 5209, 5653]], { by: 'region' })), 'US down 14%, China down 7.9%, everywhere else up 32%', 'everywhere else comes after every place that is named');
  assert.equal(partsLine(parts([['Commercial Airplanes', 10720, 11094], ['Defense', 7935, 6902], ['Global Services', 5574, 5370]])), 'Defense grew 15% while Commercial Airplanes fell 3.4%');
  assert.equal(partsLine(parts([['Super Intelligence', 7560, 813], ['Connectivity', 5248, 3097], ['Space', 1767, 1666]])), 'Super Intelligence brought in $6.75B of the $9B growth');
  assert.equal(partsLine(parts([['A', 100, 100], ['B', 101, 100]])), null, 'nothing moved');
  assert.equal(partsLine(parts([['Airplanes', 11430, 11100], ['Defense', 2300, 2000], ['Services', 5250, 5000]])), 'All three parts grew, Airplanes by the most: $330M', 'dollars decide, so dollars are shown');
  assert.equal(partsLine(parts([['Super Intelligence', 6000, 0], ['Connectivity', 3200, 3100], ['Space', 1700, 1660]])), 'Nearly all of the growth came from Super Intelligence', 'a new part is not left out, and a part that is the whole is not called a share of it');
});

test('study steps: a figure that no finding has takes the step off the page', () => {
  const known = 'Sales rose 2.6% to $7.0 billion. A hearing is set for January 8, 2027.';
  assert.deepEqual(strangeFigures('Ask what drove the 2.6% before January 8, 2027', known), []);
  assert.deepEqual(strangeFigures('Check the 2.9% card rate', known), ['2.9%']);
  assert.deepEqual(strangeFigures('Ask who decides', known), []);
  const more = 'It paid $32,338,000, or $35.550 million with the option. Three lawsuits are open. Third quarter sales were $21.308 billion. It paid $5 billion on March 5, 2026. 59698';
  for (const ok of ['Beat the $35.55 million ceiling', 'Beat the $32.3M award', 'Ask about the 3 lawsuits', 'Read the Q3 report', 'Compare with $21.3B', 'Read the 10-K', 'Ask what changes in the next 12 months', 'Check docket 59698']) assert.deepEqual(strangeFigures(ok, more), [], ok);
  for (const [bad, figure] of [['Ask about the 5% growth', '5%'], ['Ask about the $35 billion option', '$35 billion'], ['Reply before March 6', 'March 6'], ['Reply within 30 days', '30'], ['Read the Q4 report', 'Q4']]) assert.deepEqual(strangeFigures(bad, more), [figure]);
});

const base = (saved as unknown as Record<string, RunRecord>).stripe;
const figure = (kind: Figure['kind'], value: number, prior: number, more: Partial<EvidenceItem> = {}): EvidenceItem => ({
  id: kind, source: 'EDGAR', title: 'x', url: 'https://www.sec.gov/q', published_at: '2026-10-25', highlight: null, signal_types: [],
  figure: { kind, value: value * 1e6, prior: prior * 1e6, change: (value / prior - 1) * 100, end: '2026-09-30', period: 'quarter', currency: 'USD' }, ...more,
} as unknown as EvidenceItem);
const growth = (values: number[]) => ({
  raw_signals: [{ ...base.raw_signals[0], source: 'EDGAR', signal_type: 'revenue_growth', raw_value: values.at(-1)!, timestamp: '2026-09-30T00:00:00Z' }],
  series: [{ signal_type: 'revenue_growth', points: ['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((ts, i) => ({ ts: `${ts}T00:00:00Z`, value: values[i] })) }],
});
/** The quarterly report itself, which follows the results release. */
const filed = { id: 'q', source: 'EDGAR', title: 'Acme: Quarterly report (10-Q)', url: 'https://www.sec.gov/q', published_at: '2026-10-25', highlight: null, signal_types: [] } as unknown as EvidenceItem;
const page = (evidence: EvidenceItem[], more: object = {}) => buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', legal_name: undefined, cik: '0000000001' }, evidence: [filed, ...evidence],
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
  assert.equal(b.exhibit!.title, 'Growth went from 4% a year ago to 10%');
  assert.deepEqual(b.exhibit!.bars.map((x) => x.text), ['+30%', '+4%', null, null, null, '+10%']);
  assert.deepEqual(b.exhibit!.bars.map((x) => x.tone), ['past', 'past', 'past', 'past', 'past', 'good']);
});

test('reading: orders explain growth, and the numbers and our reading are judged apart', () => {
  const b = page([figure('sales', 110, 100), figure('backlog', 163, 100)]);
  assert.match(b.summary, /Revenue under contract but not yet earned grew 63% to \$163M/);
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

const release = (more: Partial<EvidenceItem>, published = '2026-10-20') => ({ id: 'rel', source: 'EDGAR', title: 'Acme: Quarterly results (8-K item 2.02)', event: '2.02', url: 'https://www.sec.gov/r', published_at: published, highlight: null, signal_types: [], ...more }) as unknown as EvidenceItem;
const announced = (event: string, quote: string, published: string) => release({ id: event + published, event, quote, title: 'Acme: Completed a big purchase or sale (8-K item 2.01)', url: `https://www.sec.gov/${published}` }, published);

test('what would change our view is never already true', () => {
  const view = (evidence: EvidenceItem[], more = {}) => page(evidence, more).steps.at(-1)?.text ?? '';
  assert.match(view([figure('sales', 94, 100)]), /Sales for a quarter pass \$100M/);
  assert.match(view([figure('sales', 100.5, 100)]), /Sales for a quarter drop below \$100M/);
  assert.doesNotMatch(view([figure('sales', 111, 100)], growth([15, 14, 14, 13, 12, 11])), /gets back above/);
});

test('deals: one that closed later explains nothing, and two are not mixed up', () => {
  const sold = page([figure('sales', 94, 100), announced('2.01', 'On December 1, 2026, the Company completed the sale of its Sikorsky business.', '2026-12-02')]);
  assert.doesNotMatch(sold.summary, /Sikorsky/);
  const later = page([figure('sales', 161, 100), announced('2.01', 'On November 14, 2026, the Company completed its acquisition of Orbit Labs, Inc.', '2026-11-16')]);
  assert.doesNotMatch(JSON.stringify([later.changes, later.exhibit]), /may come from the business it bought/);
  const two = page([figure('sales', 130, 100), announced('2.01', 'On November 19, 2026, the Company completed its acquisition of Orbit Labs, Inc.', '2026-11-20'), announced('2.01', 'On August 14, 2026, Merger Sub merged with and into Cursor, which completed the merger.', '2026-08-14')]);
  assert.match(two.summary, /^It completed several deals, the last by November 20, 2026\./);
});

test('chart: what the replaced card warned about moves into the note', () => {
  const split = parts([['Air', 70, 50], ['Land', 40, 45]]);
  const b = page([figure('sales', 110, 95, { parts: split })], growth([45, 44, 42, 40, 30, 15.8]));
  assert.equal(b.exhibit!.stands, 'sales');
  assert.match(b.exhibit!.note, b.changes.length > 1 ? /A year ago Acme was growing 44%/ : /by division\.$/);
  assert.equal(shownFacts(b).some((f) => f.id === 'sales'), b.changes.length < 2);
  assert.equal(page([figure('sales', 110, 100)], growth([1850, 4, 7, 6, 5, 10])).exhibit!.bars[0].text, '>10×');
});

test('chart: rivals, and none where a chart would mislead', () => {
  const field = { id: 'peers', source: 'PEERS', title: 'Sales grew 10%, the middle one of 24 other drug makers grew 8%', url: 'https://www.sec.gov/p', published_at: '2026-09-30', highlight: null, signal_types: [],
    record: { kind: 'peers', value: 10, prior: 8, weighted: 8, of: 24, until: '2026-09-30', names: [['Lilly', 39], ['Merck', 4], ['AbbVie', 9], ['Amgen', 11], ['Gilead', 2]].map(([name, value]) => ({ name, value, url: null, note: '' })) } } as unknown as EvidenceItem;
  const rivals = page([figure('sales', 110, 100), field]);
  assert.equal(rivals.exhibit?.form, 'rows');
  assert.equal(rivals.exhibit!.bars.filter((x) => x.tone !== 'past').map((x) => x.label).join(), 'Acme');
  assert.equal(page([figure('sales', 110, 100), announced('1.03', 'Acme filed for bankruptcy.', '2026-12-10')], growth([9, 8, 7, 6, 5, 10])).exhibit, null);
});

test('three facts at most, and every filing on a top office or a completed deal', () => {
  const plan = announced('2.05', 'On October 22, 2026, the Company committed to a restructuring plan and expects charges of $300 million.', '2026-10-22');
  const boss = announced('5.02', 'On December 1, 2026, the Chief Executive Officer resigned, effective December 31, 2026.', '2026-12-01');
  const b = page([figure('sales', 80, 100), figure('operating_profit', 5, 15), figure('net_result', -40, 12), plan, boss, announced('2.01', 'On December 2, 2026, the Company completed its acquisition of Orbit Labs, Inc.', '2026-12-03')]);
  assert.deepEqual([b.changes.length, b.changes.filter((f) => f.kind === 'ceo').length], [5, 1], 'a filing on the chief executive and the sentence on a deal come on top');
  assert.ok(b.more.length >= 1, 'the rest stays on the page, further down');
});

test('parts: what is left over is drawn, and a name that says nothing explains nothing', () => {
  const b = page([figure('sales', 120, 100, { parts: parts([['Air', 70, 50], ['Land', 45, 45]], { total: 120e6, before: 100e6 }) })]);
  assert.equal(b.exhibit!.bars.reduce((n, x) => n + x.value, 0), 20e6, 'the bars end at the total');
  assert.equal(b.exhibit!.table.rows.at(-2)![0], 'Other and between the parts');
  assert.equal(partsLine(parts([['Product', 95, 70], ['Services', 6, 6]])), null);
  assert.match(partsLine(parts([['Primary', 40, 30], ['All Other', 45, 42]]))!, /^Its main business brought in/);
  assert.equal(partsLine(parts([['A', 40, 32], ['B', 45, 42], ['Head office and other', -20, -11]])), 'Both parts grew, but head office and other took $9M off the total', 'the largest mover is named');
});

test('the headline tells what profit did when sales stood still, and what came once is no strength', () => {
  assert.match(page([figure('sales', 100.2, 100), figure('operating_profit', 30, 20)]).headline, /revenue was flat last quarter, and operating profit rose 50%/);
  const gain = figure('operating_profit', 30, 20); gain.figure!.gain = { label: 'Gain on sale of Lakes', value: 15e6 };
  assert.match(page([figure('sales', 104, 100), gain]).headline, /without a gain of \$15M, operating profit fell 25%/);
  const net = page([figure('sales', 110, 100), figure('operating_profit', 30, 20), figure('net_result', 8, 16)]);
  assert.doesNotMatch(net.headline, /keeps more/);
  assert.match(net.summary, /Net profit fell 50% from \$16M to \$8M\./);
  assert.doesNotMatch(net.summary, /Operating profit/, 'the headline said it');
});

test('quarters of 13 and 14 weeks are compared by the day', () => {
  const long = figure('sales', 116, 100); long.figure!.days = [98, 91];
  const b = page([long]);
  assert.match(b.summary, /This quarter had 98 days, against 91 a year earlier\. Per day, revenue grew 7\.7%\./);
});

test('a very large rise says how large', () => {
  assert.equal(rise(817), 'rose to about 9 times as much');
  assert.equal(rise(983), 'rose to more than 10 times as much');
  assert.equal(rise(220), 'more than tripled');
});
