import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBrief } from '@/lib/readout/brief';
import { movedCost } from '@/lib/readout/explain';
import type { EvidenceItem, Figure, RunRecord } from '@/lib/types/contracts';
import saved from './fixtures/briefs.json';

const base = (saved as unknown as Record<string, RunRecord>).stripe;
const item = (id: string, more: object) => ({ id, source: 'EDGAR', title: 'x', url: 'https://www.sec.gov/q', published_at: '2026-10-25', highlight: null, signal_types: [], ...more }) as unknown as EvidenceItem;
const figure = (kind: Figure['kind'], value: number, prior: number, more: Partial<Figure> = {}) => item(kind, { figure: { kind, value: value * 1e6, prior: prior * 1e6, change: prior > 0 ? (value / prior - 1) * 100 : null, end: '2026-09-30', period: 'quarter', currency: 'USD', ...more } });
const release = (said: Array<[string, string]>, published = '2026-10-20') => item('rel', { title: 'Acme: Quarterly results (8-K item 2.02)', event: '2.02', url: 'https://www.sec.gov/r', published_at: published, opened: true, said: said.map(([about, text]) => ({ about, text })) });
/** Operating margins of the four quarters before, oldest first, and any older ones by date. */
const margins = (now: number, before: number[], older: Array<[string, number]> = []) => ({
  raw_signals: [{ ...base.raw_signals[0], source: 'EDGAR', signal_type: 'operating_margin', raw_value: now, timestamp: '2026-09-30T00:00:00Z' }],
  series: [{ signal_type: 'operating_margin', points: [...older, ...['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((ts, i): [string, number] => [ts, before[i]])].map(([ts, value]) => ({ ts: `${ts}T00:00:00Z`, value })) }],
});
const page = (evidence: EvidenceItem[], more: object = {}, goal: 'sell' | 'buy' | 'join' | 'general' | 'compete' = 'general') => buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', legal_name: undefined, cik: '0000000001' }, evidence,
  sources: base.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)), raw_signals: [], series: [], rules: 2, ...more } as unknown as RunRecord, goal);
const whole = (b: ReturnType<typeof buildBrief>) => [b.headline, b.summary, ...b.changes.flatMap((f) => [f.title, f.detail, f.soWhat]), ...b.steps.map((s) => s.text), ...b.signs.map((s) => s.text), b.sure?.unknown].join('\n');

test('a profit that collapsed is measured against the costs on record, and no charge is guessed', () => {
  const b = page([figure('sales', 1000, 990), figure('operating_profit', 25, 58), figure('gross_profit', 180, 180), figure('research_cost', 98, 57)], margins(2.5, [5.9, 5.7, 4.2, 4.1]));
  assert.match(b.summary, /Research rose from 5\.8% to 9\.8% of sales/);
  assert.doesNotMatch(whole(b), /one-time|charge/);
  assert.doesNotMatch(whole(page([figure('sales', 1000, 990), figure('operating_profit', 25, 58), figure('gross_profit', 220, 180), figure('research_cost', 98, 57)])), /Research rose from/, 'the costs on record do not add up to this fall');
  const none = page([figure('sales', 1060, 1000), figure('operating_profit', 3, 75), figure('gross_profit', 700, 675)]);
  assert.match(none.summary, /Gross profit rose 3\.7%, so the cost of what it sells is not why operating profit fell/);
  assert.doesNotMatch(whole(none), /one-time|charge/);
});

test('a margin that has shrunk year after year is told as that', () => {
  const b = page([figure('sales', 1260, 1000), figure('operating_profit', 3, 12)], margins(0.2, [1.2, -2.5, 3, 2], [['2023-09-30', 4.6], ['2024-09-30', 2.5]]));
  assert.match(b.summary, /Each year since 2023, it has kept less of each dollar/);
});

test('a cost counts in both directions, on thin margins too, and only when it covers half of the move', () => {
  const of = (now: number, before: number) => figure('overhead_cost', now, before).figure!;
  const sales = figure('sales', 100, 100).figure!;
  assert.deepEqual(movedCost(sales, [0.6, 0.9], [{ name: 'Overhead', figure: of(42.5, 41.2) }])?.name, 'Overhead', 'a thin margin');
  assert.ok((movedCost(sales, [22, 20.8], [{ name: 'Overhead', figure: of(21.8, 22.9) }])?.now ?? 99) < 22, 'a cost that fell');
  assert.equal(movedCost(sales, [22, 20.8], [{ name: 'Overhead', figure: of(23, 22) }]), null, 'a cost that rose does not explain a better margin');
  assert.equal(movedCost(sales, [10, 20], [{ name: 'Overhead', figure: of(23, 20) }]), null, 'less than half of the move');
  const b = page([figure('sales', 121, 100), figure('operating_profit', 13, 18), figure('gross_profit', 85.3, 77.3)], {}, 'compete');
  assert.match(b.summary, /The cost of what it sells rose from 22\.7% to 29\.5% of sales/);
  assert.match(whole(b), /Why the cost of what it sells takes a larger share of sales/);
  assert.doesNotMatch(whole(b), /Which cost or charge/);
});

test('net profit is compared with the profit above it only on the same basis', () => {
  const gain = figure('operating_profit', 33, 17, { gain: { label: 'Gain on sale of Lakes', value: 20e6 } });
  assert.doesNotMatch(whole(page([figure('sales', 104.5, 100), gain, figure('net_result', 28, 13)])), /although operating profit fell/);
  assert.match(page([figure('sales', 104.5, 100), figure('operating_profit', 15, 17), figure('net_result', 28, 13)]).summary, /Net profit more than doubled, although operating profit fell/);
});

test('a net loss, and a net profit that moved far more, are on the page', () => {
  const lost = page([figure('sales', 103, 100), figure('operating_profit', 5, -20), figure('net_result', -2, -22)]);
  assert.ok(lost.changes.some((f) => f.title === 'Made a net loss, although it made an operating profit'));
  const more = page([figure('sales', 101, 100), figure('operating_profit', 21.5, 20), figure('net_result', 19.8, 12)]);
  assert.match(whole(more), /Net profit rose 65%, far more than operating profit/);
  assert.doesNotMatch(whole(more), /raise prices|cut cost/, 'nothing about running the business moved it');
  assert.doesNotMatch(whole(page([figure('sales', 101, 100), figure('operating_profit', 21.5, 20), figure('net_result', 12.8, 12)])), /far more than/);
});

test('a margin of another unit is no reason for the margin of the company', () => {
  const of = (now: string) => whole(page([figure('sales', 105, 100), figure('operating_profit', 11.3, 3), release([['margin_reason', `Operating margin of ${now} expanded from 3.0% in the prior year, primarily due to the sale of the Lakes stores.`]])], margins(10.8, [3, 5, 6, 7])));
  assert.match(of('10.8%'), /sale of the Lakes stores/);
  assert.doesNotMatch(of('19.7%'), /sale of the Lakes stores/);
});

test('a profit above sales is never told as an ordinary rise', () => {
  const b = page([figure('sales', 100, 97), figure('operating_profit', 113, 33)]);
  assert.match(whole(b), /more than sales, so something other than sales is in it/);
  assert.doesNotMatch(b.summary, /more than tripled/);
});

test('a sign does not foretell what already happened', () => {
  const signs = (evidence: EvidenceItem[], more: object = {}) => page(evidence, more).signs.map((s) => s.text).join('\n');
  const grow = [figure('sales', 110, 100), figure('operating_profit', 21, 20)];
  assert.match(signs(grow), /Operating profit falls while sales grow/);
  assert.match(signs([...grow, figure('net_result', 10, 13)]), /Net profit falls again/);
});

test('the mark that changes the view means something and differs from today once printed', () => {
  const mark = (b: ReturnType<typeof buildBrief>) => b.steps.find((s) => s.label === 'What would change our view')?.text ?? '';
  assert.match(mark(page([figure('sales', 107, 100), figure('operating_profit', 4.8, 0.5)], margins(4.5, [0.5, 3, 2, 3]))), /half of what it keeps now/);
  const flat = page([figure('sales', 107.9, 100), figure('pretax_profit', 1063.5, 1060.5)]);
  assert.doesNotMatch(mark(flat), /\$1\.06B.*\$1\.06B/);
});

test('one leap in a loss is not told as running out of money', () => {
  const evidence = [figure('sales', 72, 67), figure('operating_profit', -16, -0.3), figure('gross_profit', 51, 49)];
  const leap = whole(page(evidence, margins(-22.2, [-0.4, -1.7, 5.1, -1.3]), 'join'));
  assert.doesNotMatch(leap, /next 12 months|how long it can go on/);
  assert.match(whole(page(evidence, margins(-22.2, [-20, -21, -22, -21]), 'join')), /how long it can go on/);
});

test('refunds stay out of the summary, and a cut quote says that there is more', () => {
  const sum = page([figure('sales', 1070, 1000), figure('operating_profit', 167, 95), item('rel', { title: 'Acme: Quarterly results (8-K item 2.02)', event: '2.02', published_at: '2026-10-20', opened: true, one_offs: [{ what: 'refund', on: 'profit', amount: 30e6, text: '' }], adjusted: { value: 170e6, prior: 111e6 } })]).summary;
  assert.doesNotMatch(sum, /rose 76%/);
  const cost = page([figure('sales', 104, 100), figure('pretax_profit', 20, 21), release([['overheads', 'Noninterest expense was $27.0 billion, up 12%, driven by higher compensation, including growth in the number of front office employees, as well as higher brokerage expense and distribution fees, higher marketing expense and higher technology expense across all lines of business.']])]);
  assert.match(whole(cost), /among other things because of “higher compensation/);
  assert.doesNotMatch(whole(cost), /one-time/);
});

test('newer results without a profit do not hide that profit fell in the last full report', () => {
  const b = page([figure('sales', 105.1, 100, { end: '2026-08-30' }), figure('operating_profit', 31.9, 33.9, { end: '2026-08-30' }),
    item('rel', { title: 'Acme: Quarterly results (8-K item 2.02)', event: '2.02', url: 'https://www.sec.gov/r', published_at: '2026-12-17', opened: true, quote: 'Total sales increased 6.0% to $106 million.', figure: { kind: 'sales', value: 106e6, prior: null, change: 6, currency: 'USD', period: 'quarter', end: null } })]);
  assert.match(whole(b), /Operating profit fell 5\.9% in the quarter to Aug 2026/);
  assert.match(b.headline, /grew 6%/);
  assert.match(whole(b), /Operating profit falls again\. In its last full report it fell 5\.9%/);
});

test('something below operating profit moved the rest only when it moved as much money', () => {
  const told = (op: [number, number], net: [number, number]) => /far more than operating profit|Something below operating profit moved/.test(whole(page([figure('sales', 1100, 1000), figure('operating_profit', ...op), figure('net_result', ...net)])));
  assert.equal(told([714, 552], [289, 151]), false, 'a small base makes a large percentage');
  assert.equal(told([116.4, 41.3], [96.2, 13.9]), false);
  assert.equal(told([104, 100], [90, 50]), true);
});

test('a cost that stood still while sales collapsed is not behind the fall', () => {
  const b = (research: number) => whole(page([figure('sales', 1216, 1869), figure('operating_profit', 61.7, 480.5), figure('research_cost', research, 430.6)]));
  assert.doesNotMatch(b(447.4), /Research rose/);
  assert.match(b(700), /Research rose from 23\.0% to 57\.6% of sales/);
});

test('a profit that moved is named, and is not said to have been squeezed or held back without a cost', () => {
  for (const goal of ['general', 'compete', 'join'] as const) {
    const b = whole(page([figure('sales', 1100, 1000), figure('operating_profit', 80, 100), figure('net_result', 90, 30)], undefined, goal));
    assert.doesNotMatch(b, /squeeze|held .{0,4}profit back|in the past year|whether profit falls|did profit fall|why profit fell/);
    assert.match(b, /why operating profit fell/i);
  }
});

test('a small fall in net profit is told before it is said to come again', () => {
  const b = whole(page([figure('sales', 1100, 1000), figure('operating_profit', 121, 100), figure('net_result', 97.5, 100)]));
  assert.ok(!/Net profit falls again/.test(b) || /Net profit fell 2\.5%, although operating profit rose/.test(b));
});

test('a paper gain is named where the profit it made is told', () => {
  const b = page([figure('sales', 1023, 1000), figure('operating_profit', 176, 76), figure('gross_profit', 394, 268), release([['margin_reason', 'Gross profit margin increased, primarily driven by a favorable change in mark-to-market impacts from commodity derivatives.']])]);
  assert.doesNotMatch(whole(b), /can spend/);
  assert.notEqual(b.changes.find((f) => f.id === 'profit')?.tone, 'good');
});

test('pension accounting is said to be that, and gives no advice on budgets', () => {
  const evidence = [figure('sales', 1080, 1000), figure('operating_profit', 102, 112), release([['margin_reason', 'Operating margin decreased, due to the decrease in the FAS/CAS operating adjustment.']])];
  for (const goal of ['sell', 'buy', 'compete', 'join', 'general'] as const) assert.doesNotMatch(whole(page(evidence, undefined, goal)), /one-time|[Cc]ap on increases|can spend|more from less/);
  assert.match(page(evidence).summary, /That is pension accounting\./);
});

test('revenue under contract that halved is told in amounts while sales grow', () => {
  const b = page([figure('sales', 1100, 1000), figure('operating_profit', 90, 110), figure('backlog', 1880, 3910)]);
  assert.match(whole(b), /Revenue under contract but not yet earned is \$1\.88B, against \$3\.91B a year earlier\./);
});

const trade = (title: string) => item('field', { source: 'SECTOR', title, url: 'https://www.census.gov/x' });
test('a loss names its measure and both amounts, and a small one after a profit raises no alarm', () => {
  const turned = page([figure('sales', 111, 100), figure('operating_profit', -0.5, 20)], {}, 'buy');
  assert.doesNotMatch(whole(turned), /still lost|\bit lost\b|how long it can go on|keep supplying|if it stops/i);
  assert.match(whole(turned), /operating loss/);
  assert.match(whole(page([figure('sales', 110, 100), figure('operating_profit', -40, -30), figure('net_result', -60, -45)])), /Its operating loss was \$40M, against \$30M a year earlier/);
  const crossed = page([figure('sales', 1000, 990), figure('operating_profit', 20, 60), figure('net_result', -74, 47)]);
  assert.match(crossed.summary, /Its net loss was \$74M, against a profit of \$47M a year earlier/);
});

test('a sharp move in profit is above the cards, whatever leads the page', () => {
  for (const said of [[['comparable', 'Comparable store sales increased 0.4%.'], ['sales_reason', 'Sales increased 5%, driven by new store openings.']], [['comparable', 'Organic sales grew 9%.']], []] as Array<Array<[string, string]>>)
    assert.match((({ headline, summary }) => `${headline} ${summary}`)(page([figure('sales', 105, 100), figure('operating_profit', 16, 20), release(said)])), /operating profit fell 20%/i);
});

test('a bank or an insurer lost no sales, and a shop has no terms to sign', () => {
  const fell = [figure('sales', 70, 100), figure('pretax_profit', 5, 20)];
  assert.doesNotMatch(whole(page([...fell, trade('US firms in finance and insurance rate their outlook 60 of 100')], {}, 'compete')), /what people buy|won those sales|sales were lost/);
  for (const change of [70, 101, 130]) assert.doesNotMatch(whole(page([figure('sales', change, 100), figure('operating_profit', 12, 8), trade('20% of US firms in retail trade use AI')], {}, 'buy')), /better price|response times|renewal|named contact|as long as you can get it/i);
});

test('growing orders give a buyer no better terms, and a restated or shrunk base gives no comparison', () => {
  const behind = [figure('sales', 104, 100), item('peers', { source: 'PEERS', title: 'Acme 4%, the middle one of 24 other makers of tools grew 14%', url: 'https://www.sec.gov/f', published_at: '2026-09-30', record: { kind: 'peers', unit: 'percent', value: 4, prior: 14, weighted: 12, of: 24, until: '2026-09-30' } })];
  assert.match(whole(page([...behind, figure('backlog', 300, 300)], {}, 'buy')), /offer more to keep you/);
  assert.doesNotMatch(whole(page([...behind, figure('backlog', 420, 300)], {}, 'buy')), /offer more to keep you/);
  assert.doesNotMatch(whole(page([figure('sales', 104, 100, { restated: true }), figure('backlog', 420, 300)])), /up 40%|against \$300M/);
});

test('a reason on volume or fuel is read, and what worked against it is not cut without a word', () => {
  assert.match(whole(page([figure('sales', 114, 100), figure('operating_profit', 20, 19.8), release([['sales_reason', 'Revenue increased 14% on a volume increase of 3% year-over-year, and higher fuel surcharges.']])])), /volume increase of 3%/);
  assert.match(whole(page([figure('sales', 106, 100), release([['sales_reason', 'Sales up 6%, driven by growth in the Americas and EMEA, partially offset by a decline in China.']])])), /with other things working against it/);
  assert.doesNotMatch(whole(page([figure('sales', 114, 100), release([['sales_reason', 'Sales increased, driven by our 13th consecutive quarter of growth.']])])), /13th consecutive/);
});

test('all of the growth came from one part only when no other part grew', () => {
  const of = (...list: Array<[string, number, number]>) => { const [total, before] = [1, 2].map((i) => list.reduce((n, p) => n + (p[i] as number), 0)); return whole(page([item('sales', { figure: { kind: 'sales', value: total * 1e6, prior: before * 1e6, change: (total / before - 1) * 100, end: '2026-09-30', period: 'quarter', currency: 'USD' }, parts: { by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total: total * 1e6, before: before * 1e6, list: list.map(([name, v, p]) => ({ name, value: v * 1e6, prior: p * 1e6 })) } })])); };
  assert.doesNotMatch(of(['Servers', 700, 300], ['Games', 200, 235], ['Embedded', 110, 85]), /All of the growth/);
  assert.match(of(['Servers', 700, 300], ['Games', 200, 235], ['Embedded', 85, 85]), /All of the growth/);
});

test('on a page about cuts or a merger, a fall in operating profit keeps its size when net profit went the other way', () => {
  const [merger, plan] = [['1.01', 'Acme, Inc. entered into an Agreement and Plan of Merger with Birch Energy, Inc.'], ['2.05', 'The plan will reduce our workforce by approximately 9%.']].map(([event, quote]) => item('event', { event, quote, published_at: '2026-11-20' }));
  for (const lead of [merger, plan]) assert.match(page([figure('sales', 405, 400), figure('operating_profit', 51.6, 62.1), figure('net_result', 179, 44.6), lead]).summary, /Operating profit fell 17% from \$62\.1M to \$51\.6M\..*Net profit rose to about 4 times as much, although operating profit fell/);
});

test('two operating losses are told as a loss that grew or shrank, next to a net loss that went the other way', () => {
  const text = whole(page([figure('sales', 125, 100), figure('operating_profit', -81, -65), figure('net_result', -57, -117)]));
  assert.match(text, /Net loss narrowed, while the operating loss widened|although the operating loss got bigger/);
  assert.doesNotMatch(text, /operating profit (?:fell|rose|was a)/);
});
