import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strangeFigures } from '@/lib/agents/research';
import { buildBrief, shownFacts } from '@/lib/readout/brief';
import { dealOf, mergerWith, onceLine, partsLine, reasonIn } from '@/lib/readout/explain';
import { briefToMarkdown } from '@/lib/readout/markdown';
import { rise } from '@/lib/readout/words';
import type { EvidenceItem, Figure, OneOff, Parts, RunRecord } from '@/lib/types/contracts';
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
  assert.deepEqual(of('Immediately prior to the consummation of the Spin-Off, Lakes Freight was a wholly owned subsidiary of the Company.'), ['left', 'Lakes Freight', '2026-07-02']);
  assert.equal(of('Merger Sub merged with and into the Company, with the Company continuing as the surviving corporation.'), null);
  assert.equal(of('The Company entered into a credit agreement.'), null);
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
  const once: OneOff[] = [{ what: 'bought', on: 'sales', amount: 5e6, name: 'Brightline', text: '' }];
  assert.equal(page([figure('sales', 110, 100, { one_offs: once })], growth([30, 4, 7, 6, 5, 10])).exhibit, null, 'one quarter that is not like the others is not drawn next to them');
});

test('reading: orders explain growth, and the numbers and our reading are judged apart', () => {
  const b = page([figure('sales', 110, 100), figure('backlog', 163, 100)]);
  assert.match(b.summary, /Revenue under contract but not yet earned is \$163M, up 63% in a year/);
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
const says = (about: string, text: string) => ({ about, text }) as never;
const announced = (event: string, quote: string, published: string) => release({ id: event + published, event, quote, title: 'Acme: Completed a big purchase or sale (8-K item 2.01)', url: `https://www.sec.gov/${published}` }, published);

test('visits: more or fewer people, and the open question follows', () => {
  const b = page([figure('sales', 110, 100), release({ traffic: { visits: 5, spend: 0.6 } })]);
  assert.match(b.summary, /More people came to Acme: visits \+5\.0%, spend per visit \+0\.6%/);
  assert.match(b.steps[0].text, /higher number of visits last/, 'nobody said there were offers');
  const fewer = page([figure('sales', 110, 100), release({ traffic: { visits: -2.2, spend: 12 } })]);
  assert.match(fewer.summary, /Fewer people came to Acme: visits −2\.2%/);
  assert.doesNotMatch(`${fewer.sure!.unknown} ${fewer.steps[0].text}`, /higher number of visits/);
});

test('costs that grow faster than sales are the headline, without a fall in profit nobody reported', () => {
  const said = [says('overheads', 'Noninterest expense was up 12%, driven by higher compensation')];
  assert.match(page([figure('sales', 108, 100), release({ said })]).headline, /costs grew 12% while its revenue grew 8%/);
  const flat = buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', cik: '0000000001' }, evidence: [filed, figure('sales', 1006, 1000), release({ said })], raw_signals: [], series: [], rules: 2 } as unknown as RunRecord, 'sell');
  assert.equal(flat.stepsTitle, 'Do this');
  assert.ok(flat.steps.some((s) => /Sales are flat and costs are up 12%/.test(s.text)));
});

test('refunds in profit are taken out, on the same footing a year ago', () => {
  const b = page([figure('sales', 1000, 960), figure('operating_profit', 170, 95), release({ one_offs: [{ what: 'refund', on: 'profit', amount: 30e6, text: '' }], adjusted: { value: 170e6, prior: 111e6 } as never })]);
  assert.match(b.changes.find((f) => f.id === 'profit')!.soWhat!, /Without \$30M of duty refunds and last year’s one-time costs, profit rose about 26%/);
});

test('our reading is solid only when the page quotes the company, on fresh figures', () => {
  const list = 'driven by continued growth in our munitions programs at Missiles and Fire Control, higher volume on classified contracts at our Aeronautics segment, additional deliveries of training systems to several customers, and more work for the fleet in our Rotary segment';
  const long = page([figure('sales', 110, 100), release({ said: [says('sales_reason', `Sales increased 10%, ${list}.`)] })]);
  assert.match(long.summary, /It says the growth came, among other things, from “continued growth in our munitions programs/);
  assert.doesNotMatch(long.summary, /no reason/);
  assert.notEqual(long.sure!.ours.word, 'Solid', 'where sales grew is not why');
  assert.equal(page([figure('sales', 110, 100), release({ said: [says('sales_reason', 'Sales increased 10%, driven by higher volume.')] })]).sure!.ours.word, 'Solid');
  const old = page([figure('sales', 110, 100), release({ said: [says('sales_reason', 'Sales increased 10%, driven by higher volume.')] })], { created_at: '2027-06-20T00:00:00Z' });
  assert.notEqual(old.sure?.ours.word, 'Solid');
});

test('what would change our view is never already true', () => {
  const view = (evidence: EvidenceItem[], more = {}) => page(evidence, more).steps.at(-1)?.text ?? '';
  assert.match(view([figure('sales', 94, 100)]), /Sales for a quarter pass \$100M/);
  assert.match(view([figure('sales', 100.5, 100)]), /Sales for a quarter drop below \$100M/);
  assert.doesNotMatch(view([figure('sales', 111, 100)], growth([15, 14, 14, 13, 12, 11])), /gets back above/);
  const excluding = (n: number, total: number) => page([figure('sales', total, 100), release({ said: [says('comparable', `Excluding contributions from Comirnaty and Paxlovid, revenues for the third quarter ${n < 0 ? 'declined' : 'grew'} ${Math.abs(n)}% operationally.`)] })]);
  assert.match(excluding(-6, 101).steps.at(-1)!.text, /rises above zero/);
  assert.match(excluding(7, 97).steps.at(-1)!.text, /falls below zero/);
});

test('steps follow which side is weaker', () => {
  const r = (goal: 'sell' | 'buy') => buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', cik: '0000000001' }, raw_signals: [], series: [], rules: 2,
    evidence: [filed, figure('sales', 101, 100), release({ said: [says('comparable', 'Excluding contributions from Comirnaty and Paxlovid, revenues for the third quarter declined 6% operationally.')] })] } as unknown as RunRecord, goal);
  const text = [...r('sell').steps, ...r('buy').steps].map((s) => s.text).join(' ');
  assert.match(text, /looks better than the business did/);
  assert.doesNotMatch(text, /side that grows|The rest is growing|Money is tighter/);
});

test('steps and signs do not deny a fall, and do not call growth trouble', () => {
  const all = (total: number, rest: string) => ['sell', 'buy', 'compete', 'general'].map((goal) => { const b = buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', cik: '0000000001' }, raw_signals: [], series: [], rules: 2,
    evidence: [filed, figure('sales', total, 100), release({ said: [says('comparable', `Excluding contributions from Comirnaty and Paxlovid, revenues for the third quarter ${rest} operationally.`)] })] } as unknown as RunRecord, goal as 'sell'); return [...b.steps, ...b.signs].map((x) => x.text).join(' '); }).join(' ');
  const down = all(92, 'declined 3%');
  assert.match(down, /shrinking either way/);
  assert.doesNotMatch(down, /easy to prove wrong|That figure falls too/);
  const up = all(115, 'grew 7%');
  assert.match(up, /It grew only 7% without Comirnaty and Paxlovid/);
  assert.doesNotMatch(up, /trouble|not growing\./);
});

test('a place we worked out is not put in the company’s mouth', () => {
  const b = buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', cik: '0000000001' }, raw_signals: [], series: [], rules: 2,
    evidence: [filed, figure('sales', 94, 100, { parts: parts([['US', 50, 60], ['Europe', 44, 40]], { by: 'region' }) })] } as unknown as RunRecord, 'sell');
  const text = [b.exhibit?.note, ...b.changes.map((f) => f.soWhat), ...b.steps.map((x) => x.text)].join(' ');
  assert.match(text, /responsible for US\. That is where sales fell most/);
  assert.doesNotMatch(text, /company itself points|it says sales fell/);
});

test('deals: one that closed later explains nothing, and two are not mixed up', () => {
  const sold = page([figure('sales', 94, 100), announced('2.01', 'On December 1, 2026, the Company completed the sale of its Sikorsky business.', '2026-12-02')]);
  assert.doesNotMatch(sold.summary, /Sikorsky/);
  const later = page([figure('sales', 161, 100), announced('2.01', 'On November 14, 2026, the Company completed its acquisition of Orbit Labs, Inc.', '2026-11-16')]);
  assert.doesNotMatch(JSON.stringify([later.changes, later.exhibit]), /may come from the business it bought/);
  const once: OneOff[] = [{ what: 'bought', on: 'sales', amount: 5e6, name: 'Cursor', text: '' }];
  const two = page([figure('sales', 130, 100, { one_offs: once }), announced('2.01', 'On November 19, 2026, the Company completed its acquisition of Orbit Labs, Inc.', '2026-11-20'), announced('2.01', 'On August 14, 2026, Merger Sub merged with and into Cursor, which completed the merger.', '2026-08-14')]);
  const titles = [...two.changes, ...two.more].filter((f) => f.kind === 'deal').map((f) => [f.url.slice(-10), f.title]);
  assert.equal(titles.find((t) => t[1] === 'Bought Cursor')?.[0] ?? '2026-08-14', '2026-08-14');
});

test('chart: what the replaced card warned about moves into the note', () => {
  const split = parts([['Air', 70, 50], ['Land', 40, 45]]);
  const b = page([figure('sales', 110, 95, { parts: split })], growth([45, 44, 42, 40, 30, 15.8]));
  assert.equal(b.exhibit!.stands, 'sales');
  assert.match(b.exhibit!.note, b.changes.length > 1 ? /A year ago Acme was growing 44%/ : /by division\.$/);
  assert.equal(shownFacts(b).some((f) => f.id === 'sales'), b.changes.length < 2);
  assert.equal(page([figure('sales', 110, 100)], growth([1850, 4, 7, 6, 5, 10])).exhibit!.bars[0].text, '>10×');
});

test('chart: margins, rivals, and none where a chart would mislead', () => {
  const thin = page([figure('sales', 102, 100), figure('operating_profit', 8, 12)], { ...growth([3, 3, 3, 3, 3, 2]), raw_signals: [{ ...base.raw_signals[0], source: 'EDGAR', signal_type: 'operating_margin', raw_value: 7.8, timestamp: '2026-09-30T00:00:00Z' }],
    series: [{ signal_type: 'operating_margin', points: ['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((ts, i) => ({ ts: `${ts}T00:00:00Z`, value: [12, 12, 11, 10, 9][i] })) }] });
  assert.match(thin.exhibit!.title, /keeps 7\.8 cents of each dollar it sells, against 12\.0 a year ago/);
  assert.equal(thin.exhibit!.stands, 'profit');
  const field = { id: 'peers', source: 'PEERS', title: 'Sales grew 10%, the middle one of 24 other drug makers grew 8%', url: 'https://www.sec.gov/p', published_at: '2026-09-30', highlight: null, signal_types: [],
    record: { kind: 'peers', value: 10, prior: 8, weighted: 8, of: 24, until: '2026-09-30', names: [['Lilly', 39], ['Merck', 4], ['AbbVie', 9], ['Amgen', 11], ['Gilead', 2]].map(([name, value]) => ({ name, value, url: null, note: '' })) } } as unknown as EvidenceItem;
  const rivals = page([figure('sales', 110, 100), field]);
  assert.equal(rivals.exhibit?.form, 'rows');
  assert.equal(rivals.exhibit!.bars.filter((x) => x.tone !== 'past').map((x) => x.label).join(), 'Acme');
  assert.match(rivals.exhibit!.note, /The middle one of 24 other .* grew 8%/);
  assert.equal(page([figure('sales', 110, 100), announced('1.03', 'Acme filed for bankruptcy.', '2026-12-10')], growth([9, 8, 7, 6, 5, 10])).exhibit, null);
});

test('three facts at most, however many there are', () => {
  const plan = announced('2.05', 'On October 22, 2026, the Company committed to a restructuring plan and expects charges of $300 million.', '2026-10-22');
  const boss = announced('5.02', 'On December 1, 2026, the Chief Executive Officer resigned, effective December 31, 2026.', '2026-12-01');
  const b = page([figure('sales', 80, 100), figure('operating_profit', 5, 15), plan, boss, announced('2.01', 'On December 2, 2026, the Company completed its acquisition of Orbit Labs, Inc.', '2026-12-03')]);
  assert.equal(b.changes.length, 3);
  assert.ok(b.more.length >= 1, 'the rest stays on the page, further down');
});

const sell = (evidence: EvidenceItem[], more: object = {}, goal: 'sell' | 'buy' | 'general' = 'sell') => buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', legal_name: undefined, cik: '0000000001' }, evidence: [filed, ...evidence],
  sources: base.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)), raw_signals: [], series: [], rules: 2, ...more } as unknown as RunRecord, goal);

test('parts: what is left over is drawn, and a name that says nothing explains nothing', () => {
  const b = page([figure('sales', 120, 100, { parts: parts([['Air', 70, 50], ['Land', 45, 45]], { total: 120e6, before: 100e6 }) })]);
  assert.equal(b.exhibit!.bars.reduce((n, x) => n + x.value, 0), 20e6, 'the bars end at the total');
  assert.equal(b.exhibit!.table.rows.at(-2)![0], 'Other and between the parts');
  assert.equal(partsLine(parts([['Product', 95, 70], ['Services', 6, 6]])), null);
  assert.match(partsLine(parts([['Primary', 40, 30], ['All Other', 45, 42]]))!, /^Its main business brought in/);
  assert.equal(partsLine(parts([['A', 40, 32], ['B', 45, 42], ['Head office and other', -20, -11]])), 'Both parts grew, but head office and other took $9M off the total', 'the largest mover is named');
});

test('reasons: a place, a sum, praise or another quarter is no reason, and one of several is not the only one', () => {
  const says_ = (text: string) => page([figure('sales', 110, 100), release({ opened: true, said: [says('sales_reason', text)] })]);
  assert.match(says_('Sales increased 10%, driven by higher sales volume of $20 million and favorable prices.').summary, /It puts the growth down to “higher sales volume of \$20 million and favorable prices”/);
  assert.match(says_('Sales increased 10%, driven by growth in our Air division.').summary, /says the growth came from/);
  for (const none of ['Sales increased 10%, driven by strong execution.', 'Sales increased 10%, driven by 3% organic growth and a 7-percentage-point benefit from acquisitions.', 'Sales increased 4% from the prior quarter, driven by higher prices.']) assert.doesNotMatch(says_(none).summary, /It puts|says why/, none);
  assert.doesNotMatch(says_('Sales increased 10%, driven by higher prices.').sure!.unknown, /higher prices/, 'what was just quoted is not unknown');
});

test('a release that was read, one that was not, and one we know nothing about are three things', () => {
  const summary = (more: Partial<EvidenceItem>) => page([figure('sales', 110, 100), release(more)]).summary;
  assert.match(summary({ opened: true }), /gives no reason that we could read/);
  assert.match(summary({ opened: false }), /came out on October 20, but we could not read them/);
  assert.match(summary({}), /^We could not read a reason for this from its filings\.$/);
});

test('the headline tells what profit did when sales stood still, and what came once is no strength', () => {
  assert.match(page([figure('sales', 100.2, 100), figure('operating_profit', 30, 20)]).headline, /revenue was flat, but operating profit rose 50%/);
  const gain = figure('operating_profit', 30, 20); gain.figure!.gain = { label: 'Gain on sale of Lakes', value: 15e6 };
  assert.match(page([figure('sales', 104, 100), gain]).headline, /without a one-time gain, operating profit fell 25%/);
  const once = page([figure('sales', 104, 100), figure('operating_profit', 30, 20), release({ said: [says('margin_reason', 'Operating margin increased, driven by favorable mark-to-market effects.')] })]);
  assert.doesNotMatch(`${once.headline} ${once.summary}`, /keeps more/);
  const net = page([figure('sales', 110, 100), figure('operating_profit', 30, 20), figure('net_result', 8, 16)]);
  assert.doesNotMatch(net.headline, /keeps more/);
  assert.match(net.summary, /Net profit fell 50%, although operating profit rose/);
});

test('a cost is a reason only when it covers half of what the margin lost', () => {
  const margins = { raw_signals: [{ ...base.raw_signals[0], source: 'EDGAR', signal_type: 'operating_margin', raw_value: 10, timestamp: '2026-09-30T00:00:00Z' }], series: [{ signal_type: 'operating_margin', points: ['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((ts, i) => ({ ts: `${ts}T00:00:00Z`, value: [20, 20, 19, 18, 17][i] })) }] };
  const of = (research: number) => sell([figure('sales', 110, 100), figure('operating_profit', 13, 20), figure('research_cost', research, 10)], margins).summary;
  assert.match(of(17), /Research rose from 10\.0% to 15\.5% of sales/);
  assert.doesNotMatch(of(13), /Research/);
});

test('a chief who left in disgrace leads the page, and every step is written for the day it is taken', () => {
  const fired = sell([figure('sales', 150, 100), announced('5.02', 'John Doe, the Chief Executive Officer, resigned on December 1, 2026 due to his violations of the Code of Conduct.', '2026-12-02')]);
  assert.equal(fired.headline, 'Acme’s chief executive resigned over conduct violations');
  assert.doesNotMatch(JSON.stringify(fired.steps), /new chief executive|new person/, 'nobody was named');
  const next = sell([figure('sales', 103, 100), announced('5.02', 'On December 1, 2026, the Board elected Jane Roe as Chief Executive Officer, effective January 1, 2027.', '2026-12-02')]);
  const step = (label: string) => next.steps.find((s) => s.label === label)!.text;
  assert.match(step('When'), /first full week of January/);
  assert.match(step('Talk to'), /reports to the new chief executive/);
  assert.doesNotMatch(step('Say'), /planned for/);
});

test('a figure without the part that left is used, and the part is named', () => {
  const b = page([figure('sales', 94, 100), release({ said: [says('comparable', 'On a pro forma basis to reflect the Lakes separation, revenue was consistent with the prior year.')] })]);
  assert.match(b.headline, /fell 6%, but it was flat without the parts that left/);
  assert.match(b.summary, /Lakes left the company in the past year/);
});

test('quarters of 13 and 14 weeks are compared by the day', () => {
  const long = figure('sales', 116, 100); long.figure!.days = [98, 91];
  const b = page([long]);
  assert.match(b.headline, /grew 16%, but 7\.7% without the extra week/);
  assert.match(b.summary, /98 days, against 91/);
});

test('a deal is read the way filings word it', () => {
  const of = (q: string) => { const d = dealOf(q, '2026-08-07', ''); return d && [d.what, d.name]; };
  assert.deepEqual(of('On August 7, 2026, the Company completed the sale to Birch China of the rights to the Lakes business in the PRC for $1 billion.'), ['left', 'the rights to the Lakes business in China']);
  assert.deepEqual(of('On June 1, 2026, the Company completed the Spin-Off through the distribution by Acme of 80.1% of the outstanding shares of Acme Freight common stock.'), ['left', 'Acme Freight']);
  assert.equal(of('Acme became a wholly owned subsidiary of Parent when the merger closed.'), null);
  assert.equal(mergerWith('entered into an Agreement and Plan of Merger by and among the Company, Birch Energy, Inc., a Delaware corporation, and Cedar Merger Sub, LLC', ['Acme']), 'Birch Energy');
  assert.equal(mergerWith('entered into an Agreement and Plan of Merger with Parent and Merger Sub', ['Acme']), null);
});

test('a quoted reason is made of whole items that push the way the figure went', () => {
  const said = (text: string, on: 'sales' | 'profit' | 'costs', up: boolean) => reasonIn(text, { on, up });
  assert.equal(said('Gross margin rose, driven by net price realization, tariff refunds and lower commodity costs, which more than offset higher wages.', 'profit', true)?.text, 'net price realization, tariff refunds and lower commodity costs');
  const mix = said('Revenue increased to $19 billion, primarily reflecting higher defense volume and less favorable delivery mix.', 'sales', true);
  assert.equal(mix?.text, 'higher defense volume');
  assert.equal(mix?.whole, false, 'what is left out is owned up to');
  assert.equal(said('Revenues decreased 2%, reflecting an operational decrease of $57 million and an unfavorable impact of foreign exchange of $15 million.', 'sales', false), null, 'a sum is no reason');
  const pension = said('Operating margin fell to 10.2%, due to the decrease in the pension adjustment.', 'profit', false);
  assert.equal(pension?.where, false, 'a small letter after "in" names no place');
  const long = said(`Costs increased 16%, driven by higher provisions for credit losses as the loan book grows, expenses related to Northern Accounts and Rothley, and marketing and growth investments in several of the markets it entered.`, 'costs', true);
  assert.doesNotMatch(long!.text, /and marketing$/, 'an item is quoted whole or not at all');
});

test('a business named as bought in any sentence of the release is on the page', () => {
  const b = page([figure('sales', 110, 100), release({ said: [says('overheads', 'Operating expense increased 7.1 percent primarily due to the impact of the BRX acquisition, as well as higher compensation.')] })]);
  assert.match(b.summary, /It bought BRX, and that is part of these figures\. We do not know how much of the growth it brought\./);
  assert.match(b.sure!.unknown, /how much of the growth BRX brought/);
  const fell = page([figure('sales', 110, 100), release({ said: [says('overheads', 'Operating expense decreased 2 percent due to the BRX acquisition last year.')] })]);
  assert.doesNotMatch(fell.summary, /BRX/);
});

test('job cuts are told, and the steps follow', () => {
  const b = page([figure('sales', 101, 100), release({ said: [says('overheads', 'Noninterest expense was down 1%, reflecting an 8% reduction in headcount.')] })]);
  assert.match(b.summary, /Its results speak of “an 8% reduction in headcount”/);
  assert.ok(b.steps.some((s) => /which teams lose people/i.test(s.text)));
});

test('two lines above the cards: its own reason, then a deal, and nothing twice', () => {
  const why = says('sales_reason', 'Sales increased 10%, driven by higher prices.');
  const bought = says('overheads', 'Operating expense increased 7.1 percent primarily due to the impact of the BRX acquisition, as well as higher compensation.');
  assert.match(page([figure('sales', 110, 100), release({ said: [why, bought] })]).summary, /^It puts the growth down to “higher prices”\. It bought BRX/);
  const cuts = page([figure('sales', 110, 100), figure('operating_profit', 13, 10), figure('net_result', 5, 9), release({ said: [why, says('overheads', 'Noninterest expense was down 1%, reflecting an 8% reduction in headcount.')] })]);
  const seen = [cuts.summary, cuts.exhibit?.note, ...cuts.changes.map((f) => f.soWhat)].join(' ');
  assert.match(seen, /Its results speak of “an 8% reduction in headcount”/, 'the steps speak of these cuts, so the page shows them');
  // The card on net profit says it, so the card on operating profit does not.
  assert.equal(cuts.changes.filter((f) => /Net profit fell 44%/.test(`${f.title} ${f.soWhat}`)).length, 1);
  const thin = page([figure('sales', 110, 100), figure('operating_profit', 8, 10), release({ opened: true, said: [why] })]);
  assert.match(thin.summary, /gives no reason for its profit that we could read/, 'its reason for sales stands on the same page');
});

test('the words of a step fit the trade, and are neutral when the trade is not on record', () => {
  const steps = (title: string | null, goal: 'buy' | 'general') => buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', cik: '0000000001' }, evidence: [filed, figure('sales', 110, 100), ...(title ? [{ ...filed, id: 'field', source: 'SECTOR', title, url: 'https://www.census.gov/x' }] : [])], raw_signals: [], series: [], rules: 2 } as unknown as RunRecord, goal).steps.map((s) => s.text).join('\n');
  assert.match(steps('20% of US firms in finance and insurance use AI', 'buy'), /fees, rates or terms/);
  assert.match(steps('20% of US firms in utilities use AI', 'buy'), /rate change has been filed/);
  assert.match(steps('20% of US firms in manufacturing use AI', 'buy'), /prices or delivery times/);
  assert.match(steps(null, 'buy'), /prices or terms/);
  assert.doesNotMatch(steps(null, 'general'), /More customers/);
});

test('a very large rise says how large', () => {
  assert.equal(rise(817), 'rose to about 9 times as much');
  assert.equal(rise(983), 'rose to more than 10 times as much');
  assert.equal(rise(220), 'more than tripled');
});
