import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBrief } from '@/lib/readout/brief';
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

test('a profit that collapsed stands next to the costs on record, and no charge is guessed', () => {
  const b = page([figure('sales', 1000, 990), figure('operating_profit', 25, 58), figure('gross_profit', 180, 180), figure('research_cost', 98, 57)], margins(2.5, [5.9, 5.7, 4.2, 4.1]));
  assert.match(b.changes.find((f) => f.id === 'profit')!.detail!, /Gross profit was flat and research cost rose 72%\./);
  assert.doesNotMatch(whole(b), /one-time|charge|because|so the cost/);
});

test('net profit is compared with the profit above it only on the same basis', () => {
  const gain = figure('operating_profit', 33, 17, { gain: { label: 'Gain on sale of Lakes', value: 20e6 } });
  assert.doesNotMatch(whole(page([figure('sales', 104.5, 100), gain, figure('net_result', 28, 13)])), /although operating profit fell/);
  assert.match(page([figure('sales', 104.5, 100), figure('operating_profit', 15, 17), figure('net_result', 28, 13)]).summary, /Net profit more than doubled from \$13M to \$28M\./);
});

test('a net loss, and a net profit that moved far more, are on the page', () => {
  const lost = page([figure('sales', 103, 100), figure('operating_profit', 5, -20), figure('net_result', -2, -22)]);
  assert.ok(lost.changes.some((f) => f.title === 'Made a net loss, although it made an operating profit'));
  const more = page([figure('sales', 101, 100), figure('operating_profit', 21.5, 20), figure('net_result', 19.8, 12)]);
  assert.match(whole(more), /Net profit rose 65%, far more than operating profit/);
  assert.doesNotMatch(whole(more), /raise prices|cut cost/, 'nothing about running the business moved it');
  assert.doesNotMatch(whole(page([figure('sales', 101, 100), figure('operating_profit', 21.5, 20), figure('net_result', 12.8, 12)])), /far more than/);
});

test('a profit above sales is never told as an ordinary rise', () => {
  const b = page([figure('sales', 100, 97), figure('operating_profit', 113, 33)]);
  assert.match(whole(b), /That is 113\.0% of revenue/);
  assert.doesNotMatch(b.summary, /more than tripled/);
});

test('the mark that changes the view means something and differs from today once printed', () => {
  const mark = (b: ReturnType<typeof buildBrief>) => b.steps.find((s) => s.label === 'What would change our view')?.text ?? '';
  assert.match(mark(page([figure('sales', 107, 100), figure('operating_profit', 4.8, 0.5)])), /Growth falls below 3\.5%, half of what it is now \(7%\)/);
  const flat = page([figure('sales', 107.9, 100), figure('pretax_profit', 1063.5, 1060.5)]);
  assert.doesNotMatch(mark(flat), /\$1\.06B.*\$1\.06B/);
});

test('newer results without a profit do not hide that profit fell in the last full report', () => {
  const b = page([figure('sales', 105.1, 100, { end: '2026-08-30' }), figure('operating_profit', 31.9, 33.9, { end: '2026-08-30' }),
    item('rel', { title: 'Acme: Quarterly results (8-K item 2.02)', event: '2.02', url: 'https://www.sec.gov/r', published_at: '2026-12-17', opened: true, quote: 'Total sales increased 6.0% to $106 million.', figure: { kind: 'sales', value: 106e6, prior: null, change: 6, currency: 'USD', period: 'quarter', end: null } })]);
  assert.match(whole(b), /Operating profit fell 5\.9% in the quarter to Aug 2026/);
  assert.match(b.headline, /grew 6%/);
});

test('something below operating profit moved the rest only when it moved as much money', () => {
  const told = (op: [number, number], net: [number, number]) => /far more than operating profit|Something below operating profit moved/.test(whole(page([figure('sales', 1100, 1000), figure('operating_profit', ...op), figure('net_result', ...net)])));
  assert.equal(told([714, 552], [289, 151]), false, 'a small base makes a large percentage');
  assert.equal(told([116.4, 41.3], [96.2, 13.9]), false);
  assert.equal(told([104, 100], [90, 50]), true);
});

test('a profit that moved is named, and is not said to have been squeezed or held back without a cost', () => {
  for (const goal of ['general', 'compete', 'join'] as const) {
    const b = whole(page([figure('sales', 1100, 1000), figure('operating_profit', 80, 100), figure('net_result', 90, 30)], undefined, goal));
    assert.doesNotMatch(b, /squeeze|held .{0,4}profit back|in the past year|whether profit falls|did profit fall|why profit fell/);
    assert.match(b, /operating profit fell 20%/i);
  }
});

test('a small fall in net profit is told before it is said to come again', () => {
  const b = whole(page([figure('sales', 1100, 1000), figure('operating_profit', 121, 100), figure('net_result', 97.5, 100)]));
  assert.ok(!/Net profit falls again/.test(b) || /Net profit fell 2\.5%, although operating profit rose/.test(b));
});

test('revenue under contract that halved is told in amounts while sales grow', () => {
  const b = page([figure('sales', 1100, 1000), figure('operating_profit', 90, 110), figure('backlog', 1880, 3910)]);
  assert.match(whole(b), /Revenue under contract but not yet earned fell 52% to \$1\.88B\./);
});

const trade = (title: string) => item('field', { source: 'SECTOR', title, url: 'https://www.census.gov/x' });
test('a loss names its measure and both amounts, and a small one after a profit raises no alarm', () => {
  const turned = page([figure('sales', 111, 100), figure('operating_profit', -0.5, 20)], {}, 'buy');
  assert.doesNotMatch(whole(turned), /still lost|\bit lost\b|how long it can go on|keep supplying/i);
  assert.match(whole(turned), /operating loss/);
  assert.match(whole(page([figure('sales', 110, 100), figure('operating_profit', -40, -30), figure('net_result', -60, -45)])), /A loss of \$40M in the quarter to Sep 30, 2026, against a loss of \$30M a year earlier/);
  const crossed = page([figure('sales', 1000, 990), figure('operating_profit', 20, 60), figure('net_result', -74, 47)]);
  assert.equal(crossed.headline, 'Acme’s revenue grew 1%, and it made a net loss of $74M, after a profit a year earlier');
  assert.match(crossed.changes.find((f) => f.id === 'net')!.detail!, /A loss of \$74M in the quarter to Sep 30, 2026, against a profit of \$47M a year earlier/);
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
  assert.doesNotMatch(whole(page([...behind, figure('backlog', 420, 300)], {}, 'buy')), /offer more to keep you/);
  assert.doesNotMatch(whole(page([figure('sales', 104, 100, { restated: true }), figure('backlog', 420, 300)])), /up 40%|against \$300M/);
});

test('all of the growth came from one part only when no other part grew', () => {
  const of = (...list: Array<[string, number, number]>) => { const [total, before] = [1, 2].map((i) => list.reduce((n, p) => n + (p[i] as number), 0)); return whole(page([item('sales', { figure: { kind: 'sales', value: total * 1e6, prior: before * 1e6, change: (total / before - 1) * 100, end: '2026-09-30', period: 'quarter', currency: 'USD' }, parts: { by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total: total * 1e6, before: before * 1e6, list: list.map(([name, v, p]) => ({ name, value: v * 1e6, prior: p * 1e6 })) } })])); };
  assert.doesNotMatch(of(['Servers', 700, 300], ['Games', 200, 235], ['Embedded', 110, 85]), /All of the growth/);
  assert.match(of(['Servers', 700, 300], ['Games', 200, 235], ['Embedded', 85, 85]), /All of the growth/);
});

test('on a page about cuts or a merger, a fall in operating profit keeps its size when net profit went the other way', () => {
  const [merger, plan] = [['1.01', 'Acme, Inc. entered into an Agreement and Plan of Merger with Birch Energy, Inc.'], ['2.05', 'The plan will reduce our workforce by approximately 9%.']].map(([event, quote]) => item('event', { event, quote, published_at: '2026-11-20' }));
  for (const lead of [merger, plan]) assert.match(page([figure('sales', 405, 400), figure('operating_profit', 51.6, 62.1), figure('net_result', 179, 44.6), lead]).summary, /Net profit rose to about 4 times as much.*Operating profit fell 17% from \$62\.1M to \$51\.6M\./);
});

test('two operating losses are told as a loss that grew or shrank, next to a net loss that went the other way', () => {
  const text = whole(page([figure('sales', 125, 100), figure('operating_profit', -81, -65), figure('net_result', -57, -117)]));
  assert.match(text, /Net loss narrowed, while the operating loss widened|although the operating loss got bigger/);
  assert.doesNotMatch(text, /operating profit (?:fell|rose|was a)/);
});
