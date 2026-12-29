import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { againstStatement, edgar } from '@/lib/agents/edgar';
import { readPlan, readRelease, statementOf } from '@/lib/agents/release-text';
import { entity, fakeHttp, mission, NOW, type Reply, submissions } from './fixtures/builders';
import type { EvidenceItem } from '@/lib/types/contracts';

const about = (text: string, name = '') => Object.fromEntries(readRelease(text, name).said.map((s) => [s.about, s.text]));
/** Rows as filers write them: quarter, quarter a year ago, then the year to date. */
const statement = (rows: string[], unit = 'millions', years = '2026 2025 2026 2025') => ['CONSOLIDATED STATEMENTS OF OPERATIONS', `(in ${unit}, except per share data)`, 'Three Months Ended Nine Months Ended', years, ...rows,
  'Other assets 1,111 1,112 1,113 1,114', 'Other debts 2,111 2,112 2,113 2,114'].join('\n');
const NIKE = statement(['Revenues $ 11,023 $ 12,427 $ 34,000 $ 36,000', 'Cost of sales 6,524 7,383 20,000 21,000', 'Total selling and administrative expense 3,679 4,038 11,000 12,000']);
const release = (body: string[], accounts: string) => ['Example Corp Reports Third Quarter 2026 Results', ...body, accounts].join('\n');

test('the income statement is read whichever way its columns run', () => {
  const sales = (rows: string[], unit?: string, years?: string) => { const s = statementOf(statement(rows, unit, years)); return s && [s.sales.now, s.sales.before, s.unit]; };
  assert.deepEqual(sales(['Total revenues 5,200 5,000 15,000 14,000']), [5200, 5000, 1e6]);
  assert.deepEqual(sales(['Total revenues 5,000 5,200 14,000 15,000'], 'thousands', '2025 2026 2025 2026'), [5200, 5000, 1e3]);
  // Shares of revenue between the amounts, as Lowe's and Starbucks have them.
  assert.deepEqual(sales(['Net sales $ 22,756 100.00 $ 20,813 100.00 $ 70,000 100.00 $ 68,000 100.00']), [22756, 20813, 1e6]);
  // Every cell on a line of its own, as Microsoft and Oracle have them.
  assert.deepEqual(sales(['Total revenue', '92,279', '77,673', '180,000', '150,000', 'Cost of revenue']), [92279, 77673, 1e6]);
  // This quarter, the one before, the same one a year ago.
  assert.deepEqual(sales(['Net sales 11,249 10,397 8,521 31,142 24,807']), [11249, 8521, 1e6]);
  // Two divisions, other, and their sum: no column holds last year.
  assert.equal(sales(['Operating Revenues $ 5,421 $ 2,516 $ 253 $ 8,190']), null);
  // This quarter and this year, each with its growth.
  assert.equal(sales(['Net revenue $ 12,139 13 % $ 45,903 15 %']), null);
  assert.equal(statementOf('Nothing but words.'), null);
});

test('the reason for the change counts only when the figures are those of the whole company', () => {
  const said = about(release([
    'Revenues for the Example Brand in Europe were $3.0 billion, up 11 percent, primarily due to higher prices.',
    'Revenues were $11.0 billion, down 11 percent compared to the prior year, primarily due to lower volume in China.',
  ], NIKE));
  assert.match(said.sales_reason, /^Revenues were \$11\.0 billion.*lower volume in China\.$/);
  // The figures are a division's.
  assert.equal(about(release(['Revenues were $3.0 billion, up 11 percent, primarily due to higher prices.'], NIKE)).sales_reason, undefined);
  // The percentage fits, but the heading names a part.
  assert.equal(about(release(['Direct Segment Results', 'Revenues decreased 11 percent, primarily due to lower traffic.'], NIKE)).sales_reason, undefined);
});
test('a brand that is nearly the whole company says which regions moved it', () => {
  const said = about(release(['Revenues for NIKE, Inc. were $11.0 billion, down 11 percent on a reported and currency-neutral basis.',
    'NIKE Brand revenues were $10.8 billion, down 11 percent, primarily due to declines in Greater China, North America and EMEA.',
    'Converse revenues were $0.2 billion, down 30 percent, primarily due to declines in North America.'], NIKE));
  assert.match(said.regions, /^NIKE Brand revenues were/);
  assert.equal(said.sales_reason, undefined);
  // End markets of one division are not regions of the company, and months are neither.
  assert.equal(about(release(['Net sales increased in all professional customer end markets, led by marine.', 'Net sales grew in all three months of the quarter.'], NIKE)).regions, undefined);
});
test('a reason in the next sentence is taken along, word for word', () => {
  const both = 'Revenues for the third quarter were $11.0 billion, an 11% decrease compared with $12.4 billion in 2025. The decrease was primarily due to lower shipments.';
  assert.equal(about(release([both], NIKE)).sales_reason, both);
});
test('executives, definitions and legal text are never quoted', () => {
  const r = readRelease(release([
    '“Revenues were $11.0 billion, down 11 percent, driven by the wrong assortment, and we are fixing that now,” said Jane Doe, Chief Executive Officer.',
    'Comparable sales exclude the impact of currency translation and of markets with inflation above 100%, which management believes reflects trends.',
    'These forward-looking statements, such as revenues expected to grow 5%, may differ materially.'], NIKE));
  assert.deepEqual(r.said, []);
  assert.deepEqual(about(release(['Comment from Jane Doe, President', 'and Chief Executive Officer:', 'Revenue rose in every business segment, and higher volume lifted earnings.'], NIKE)), {});
});
test('margin and overheads are checked against their own rows', () => {
  const said = about(release([
    'Gross margin expanded 20 basis points to 40.8 percent, primarily due to lower product costs.',
    'Selling and administrative expense decreased 9 percent to $3.7 billion, primarily due to lower wages.'], NIKE));
  assert.match(said.margin_reason, /40\.8 percent/);
  assert.match(said.overheads, /lower wages/);
  assert.deepEqual(about(release(['Gross margin was 61.2 percent, primarily due to lower product costs.', 'Selling and administrative expense increased 25 percent, primarily due to advertising.'], NIKE)), {});
});
test('the margin of a year ago does not make the margin of a unit that of the company', () => {
  const of = (now: string, before: string) => about(release([`Gross margin of ${now} percent expanded from ${before} percent in the prior year, primarily due to lower product costs.`], NIKE)).margin_reason;
  assert.equal(of('49.7', '40.8'), undefined);
  assert.match(of('40.8', '39.9'), /lower product costs/);
});
test('expectations count for the whole company and never for a period we cannot tell', () => {
  const outlook = (body: string[], name?: string) => readRelease(release([`Example Corp today announced its results for the quarter that ended on ${'September 30, 2026, and gave an update on its plans'}.`, ...body], NIKE), name).said.filter((s) => s.about === 'outlook').map((s) => s.text);
  assert.deepEqual(outlook(['For the fourth quarter, the Company expects:', '•Revenues to decline in the high-single digit range.', '•A tax rate of 20%.']), ['Revenues to decline in the high-single digit range.']);
  // The same words for the quarter and for the year.
  assert.deepEqual(outlook(['Fourth Quarter Outlook:', '•Revenue between $1.19 billion and $1.20 billion.', 'Full Year Outlook:', '•Revenue between $4.51 billion and $4.52 billion.']), []);
  assert.deepEqual(outlook(['Cloud now expects revenue growth of 20% in 2027.']), []);
  assert.deepEqual(outlook(['For the full year, UPS expects revenue of approximately $92.6 billion.'], 'UNITED PARCEL SERVICE INC').length, 1);
});
test('the total beats a part, and growth on the quarter before is not growth', () => {
  const st = statement(['Total revenue 14,118 12,181 39,859 33,138']);
  const r = readRelease(release(['Revenue of $10.3 billion was up 21%.', 'Total revenue of $14.1 billion was up 16% year over year.'], st));
  assert.deepEqual([r.sales?.change, r.sales?.value, r.sales?.yearly], [16, 14_100_000_000, true]);
  const bank = statement(['Total revenue 1,973 1,916 1,900 1,905 1,918']);
  assert.equal(readRelease(release(['Total revenue increased 3 percent on a reported basis compared to the second quarter of 2026.'], bank)).sales, null);
  // No percentage in the sentence: the table next to it has both years.
  assert.equal(readRelease(release(['Total company sales were $14.1 billion in the third quarter compared to $12.2 billion last year.'], st)).sales?.change, 15.9);
});
test('odd input neither throws nor takes long', () => {
  for (const s of ['', '\n\n', '“', '1,'.repeat(20_000), 'the total net '.repeat(5_000), `Revenue ${'2026 '.repeat(4_000)}`, '-'.repeat(50_000), `${'1234567890'.repeat(12)} revenue up 5%`]) {
    const from = Date.now();
    readRelease(s); readPlan(`Item 2.05\n${s}`);
    assert.ok(Date.now() - from < 1_500, s.slice(0, 20));
  }
});

const PLAN = `Item 2.05 Costs Associated with Exit or Disposal Activities.
On October 1, 2026, the Company announced a multi-year program.
The program includes initiatives to optimize the global supply chain, including a new campus in India, and to realign the operating model into three geographies.
The Board approved steps which are expected to result in pre-tax charges of approximately $1.0 billion.
The Company expects approximately $0.3 billion to be recognized in fiscal 2027, with the remainder expected to be recognized through fiscal 2031.
The Company expects the program to deliver approximately $2.5 billion in cumulative savings through fiscal 2031.
Item 9.01 Financial Statements and Exhibits`;
test('a restructuring filing gives what, how much, until when and what it saves', () => {
  const plan = Object.fromEntries(readPlan(PLAN).map((s) => [s.about, s.text]));
  assert.match(plan.plan_what, /campus in India/);
  assert.match(plan.plan_cost, /\$1\.0 billion/);
  assert.match(plan.plan_when, /through fiscal 2031/);
  assert.match(plan.plan_savings, /\$2\.5 billion/);
  assert.deepEqual(readPlan('Item 2.05\nAs previously announced, the Company has communicated that it is pursuing $2 billion in cost savings initiatives.\nItem 9.01'), []);
  assert.deepEqual(readPlan('No items here.'), []);
});

// ---------- Through the agent ----------
const saved = process.env.SEC_USER_AGENT;
beforeEach(() => { process.env.SEC_USER_AGENT = 'test-agent contact@example.com'; });
afterEach(() => { if (saved === undefined) delete process.env.SEC_USER_AGENT; else process.env.SEC_USER_AGENT = saved; });
const html = (text: string) => new Response(text.split('\n').map((l) => `<p>${l}</p>`).join(''));
async function runEdgar(forms: Parameters<typeof submissions>[0], pages: (path: string) => Reply | undefined, name = 'Target Corp') {
  const net = fakeHttp((u) => (u.pathname.startsWith('/submissions') ? submissions(forms) : pages(u.pathname) ?? new Response('', { status: 404 })));
  return { ...net, result: await edgar({ entity: entity(name, { cik: '0000000001' }), mission: mission({ target_type: 'client' }), now: NOW, http: net.http }) };
}
const listing = () => ({ directory: { item: [{ name: 'R1.htm' }, { name: 'exhibit99results.htm' }] } });

test('EDGAR reads the release, keeps the days of the last five and mentions late accounts', async () => {
  const days = ['2026-05-20', '2026-05-08', '2026-02-18', '2025-11-19', '2025-08-20', '2025-05-21', '2025-02-19'];
  const { result, calls } = await runEdgar([{ form: 'NT 10-Q', date: '2026-05-11' }, ...days.map((date) => ({ form: '8-K', date, items: '2.02,9.01' })), { form: 'NT 10-K', date: '2024-03-01' }, { form: 'SC 13D', date: '2026-05-30' }],
    (p) => (/index\.json$/.test(p) ? listing() : /exhibit99results/.test(p) ? html(release(['Revenues were $11.0 billion, down 11 percent compared to the prior year, primarily due to lower volume in China.'], NIKE)) : undefined));
  const e = result.evidence.find((x) => x.event === '2.02')!;
  assert.match(e.url, /exhibit99results\.htm$/);
  assert.deepEqual([e.figure?.change, e.figure?.value, e.figure?.prior, e.figure?.currency], [-11, 11_000_000_000, null, 'USD']);
  assert.deepEqual(e.said?.map((s) => s.about), ['sales_reason']);
  // The one of 8 May only announced the results of 20 May.
  assert.deepEqual(e.results_dates, ['2026-05-20', '2026-02-18', '2025-11-19', '2025-08-20', '2025-05-21']);
  const late = result.evidence.filter((x) => x.event === 'NT');
  assert.equal(late.length, 1);
  assert.match(late[0].title, /Quarterly report late \(NT 10-Q\)$/);
  assert.ok(!result.evidence.some((x) => /13D/.test(x.title)));
  assert.ok(calls.every((c) => /(?:^|\.)sec\.gov$/.test(new URL(String((c as { url?: unknown }).url ?? c)).hostname)));
});
test('results and a departure in one filing give two items, and nothing is said about the departure', async () => {
  const { result } = await runEdgar([{ form: '8-K', date: '2026-05-20', items: '2.02,5.02' }],
    (p) => (/index\.json$/.test(p) ? listing() : /exhibit99results/.test(p) ? html(release(['Revenues were $11.0 billion, down 11 percent compared to the prior year.'], NIKE)) : html('Item 5.02 Departure\nOn May 18, 2026, Jane Doe notified the Company of her decision to resign as Chief Financial Officer.\nItem 9.01 Exhibits')));
  const [left, results] = ['5.02', '2.02'].map((c) => result.evidence.find((x) => x.event === c)!);
  assert.match(left.quote!, /Jane Doe/);
  assert.equal(left.said, undefined);
  assert.equal(results.figure?.change, -11);
  assert.notEqual(left.id, results.id);
});
test('a listing that is not what it should be leaves the label and the link', async () => {
  for (const bad of [new Response('<html>busy</html>'), { directory: { item: 'none' } }]) {
    const { result } = await runEdgar([{ form: '8-K', date: '2026-05-20', items: '2.02' }], (p) => (/index\.json$/.test(p) ? bad as Reply : undefined), 'Mercury General');
    const e = result.evidence.find((x) => x.event === '2.02')!;
    assert.deepEqual([e.quote, e.said, e.figure], [undefined, undefined, undefined]);
    assert.match(e.title, /Results announced/);
  }
});

test('the income statement checks what a company files as operating profit', async () => {
  const table = `Condensed Consolidated Statements of Income
(in millions) 2026 2025
Net sales $ 9,365 $ 8,961
Cost of products sold 3,300 3,075
Research and development expense 750 720
Selling, general, and administrative expense 3,000 2,900
Gain on MiniMed separation, net (1,980) —
Operating profit 3,340 1,686
Net income 2,900 1,374`;
  const st = statementOf(table)!;
  assert.deepEqual(st.gain, { label: 'Gain on MiniMed separation, net', value: 1980 });
  const figure = (kind: 'sales' | 'operating_profit', value: number) => ({ id: kind, source: 'EDGAR', title: '', url: '', published_at: null, figure: { kind, value, prior: 1, change: 1, currency: 'USD', period: 'quarter', end: '2026-10-23' } }) as EvidenceItem;
  const of = { stated: null, sales: 9365e6, profit: 3340e6, gain: { label: 'Gain on MiniMed separation, net', value: 1980e6 } };
  const at = { of, published: Date.parse('2026-11-18') };
  const checked = await againstStatement([figure('sales', 9365e6), figure('operating_profit', 3340e6)], at, async () => []);
  assert.equal(checked.amounts[1].figure!.gain!.value, 1980e6);
  // The sum of the divisions, filed under the same name.
  const other = await againstStatement([figure('sales', 9365e6), figure('operating_profit', 3900e6)], at, async () => []);
  assert.deepEqual([other.dropped, other.amounts.length], [true, 1]);
});

test('an operating profit outside the statement counts only with its margin next to it', () => {
  const body = statement(['Net sales 4,994 4,929 15,004 14,703', 'Total Cost of products and services sold 2,976 3,155 9,014 8,928', 'Net income 676 1,859 7,157 4,895']);
  const of = (row: string) => readRelease(`Example Reports\n${body}\n${"Notes to the accounts.\n".repeat(400)}${row}`, 'Example').statement!.stated;
  assert.deepEqual(of('Operating income $ 740 $ 413 $ 1,171\nOperating income margin % 14.8 % 8.4 % 5.9 %'), { now: 740e6, before: 413e6 });
  assert.equal(of('Operating income $ 740 $ 413 $ 1,171\nBacklog 14 8'), null);
});

test('odd text in a release cannot keep the server busy', () => {
  const start = Date.now();
  for (const t of [`Net ${'-'.repeat(4000)} acme revenue increased 3% to $1 billion.`, `Net ${'2026 '.repeat(400)}acme comparable sales increased 3%.`, `Revenue $${'9'.repeat(200_000)} million increased 3%.`, `${'first '.repeat(500)}x revenue rose 3%.`]) readRelease(t, 'Acme');
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
});

test('the region that lost most, and what is given up, are read from single lines', () => {
  const { said } = readRelease(`Third Quarter Results
Net revenue decreased 8% to $2.4 billion compared to the third quarter of 2025.
Americas net revenue decreased 16%.
China Mainland net revenue decreased 2%.
The Company plans to exit the footwear category and expects severance costs.`, 'Acme');
  assert.match(said.find((s) => s.about === 'regions')?.text ?? '', /^Americas/);
  assert.match(said.find((s) => s.about === 'leaving')?.text ?? '', /exit the footwear category/);
});

test('a reason is a cause: not a list of places, not growth itself, not the quarter before', () => {
  const st = statement(['Net sales 11,000 10,000 32,000 30,000']);
  const said = (...body: string[]) => about(release(body, st));
  const lead = 'Net sales increased 10% to $11.0 billion compared to the prior year, ';
  assert.match(said(`${lead}driven by higher volume in China.`).sales_reason, /higher volume/);
  for (const [cause, kind] of [['driven by growth in North America and Europe.', 'regions'], ['reflecting increases in all operating segments.', 'regions'],
    ['driven by a 9% increase in merchandise sales and a 19% increase in other sales.', 'regions'], ['driven by underlying organic net sales growth of 9% and favorable currency.', 'comparable']] as const) {
    const s = said(lead + cause);
    assert.equal(s.sales_reason, undefined, cause);
    assert.ok(s[kind], cause);
  }
  assert.equal(said('Net sales of $11.0 billion increased 5% sequentially, driven by higher prices.').sales_reason, undefined);
});
test('growth on another basis is found inside the sentence on the total', () => {
  const st = statement(['Net sales 11,450 10,000 32,000 30,000']);
  for (const s of ['Third-quarter sales increased 14.5 percent on a reported basis and 7.0 percent on a comparable basis.', 'Net sales of $11.45 billion, an increase of 14.5% as reported and 6.5% on an organic basis.',
    'Net sales increased 14.5% to $11.45 billion, up 12% in constant currency.', 'Example Corp’s net sales increased 14.5% to $11.45 billion, up 12% in local currency.']) {
    const r = readRelease(release([s], st), 'Example Corp');
    assert.equal(r.said.find((x) => x.about === 'comparable')?.text, s);
    assert.equal(r.sales?.change, 14.5);
  }
  assert.match(about(release(['Net sales increased 14.5% to $11.45 billion. On a pro forma basis, net sales were consistent with the prior year period.'], st)).comparable, /^On a pro forma basis/);
  // A brand that carries the company's name is a part of it.
  assert.equal(readRelease(release(['Example Brand net sales increased 14.5%, driven by higher prices.'], st), 'Example Corp').sales, null);
});
test('only what the company itself will close counts as given up', () => {
  const left = (s: string) => about(release([s], NIKE)).leaving;
  assert.ok(left('The Company will close 40 stores by the end of the year.'));
  assert.equal(left('Events that typically lead to such items, such as a decision to exit part of the business, are inherently unpredictable.'), undefined);
  assert.equal(left('The Company may close stores that do not perform.'), undefined);
});
test('a sentence on the quarter that is over is no expectation', () => {
  assert.equal(about(release(['Third quarter 2026 adjusted revenues increased 9% relative to third quarter 2025, reflecting rate increases to cover expected increases in medical costs.'], NIKE), 'Example').outlook, undefined);
});
test('an amount in a plan is a cost or a saving by the noun it belongs to', () => {
  const plan = Object.fromEntries(readPlan('Item 2.05 Costs\nThe reduction in force is estimated to result in approximately $5.0 million to $6.0 million in cash compensation expense savings, and $1 million in non-cash savings related to previously granted awards.\nItem 9.01').map((s) => [s.about, s.text]));
  assert.match(plan.plan_savings, /\$5\.0 million/);
  assert.equal(plan.plan_cost, undefined);
});
test('a gain of another period is not a gain of this quarter', () => {
  const gain = (row: string) => statementOf(statement(['Net sales 9,877 9,551 28,000 27,000', 'Cost of sales 7,000 6,900 20,000 19,000', row, 'Operating income 1,100 1,000 3,300 3,000']))!.gain;
  for (const row of ['Gain on sale of business — — — 231', 'Gain on sale of business - - - 231', 'Gain on sale of business — (231) — (231)', 'Gain on sale of business 231']) assert.equal(gain(row) ?? null, null, row);
  assert.deepEqual(gain('Gain on sale of business (231) — (231) —'), { label: 'Gain on sale of business', value: 231 });
});
test('the total is read from more layouts, and never when the rows do not fit', () => {
  const bare = statementOf(statement(['REVENUES', 'Fees 2,005 1,489 6,000 5,000', 'Reimbursed costs 5,000 5,000 15,000 14,000', '7,005 6,489 21,000 19,000', 'OPERATING COSTS AND EXPENSES', 'Operating income 1,274 1,180 3,000 2,900']))!;
  assert.deepEqual(bare.sales, { now: 7005, before: 6489 });
  assert.equal(statementOf(statement(['Total revenues 1,925 1,800 5,000 4,800', 'Operating income 3,567 3,400 9,000 8,000'])), null);
  assert.equal(readRelease(release(['Net sales were $11.0 billion.'], NIKE)).statement?.prior, 12_427e6);
  assert.equal(readRelease(release(['•Net Revenues of $11.0 billion decreased 11% on a reported basis and 9% on an organic basis versus Q3 2025.'], NIKE)).sales?.change, -11);
});
