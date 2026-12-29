import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { edgar, exhibitsIn, type Fact, marginSeries, toQuarters, totalSales, yearOnYear } from '@/lib/agents/edgar';
import { reportTotals } from '@/lib/agents/report-totals';
import type { EvidenceItem } from '@/lib/types/contracts';
import { entity, fakeHttp, mission, type Reply } from './fixtures/builders';

beforeEach(() => { process.env.SEC_USER_AGENT = 'test-agent contact@example.com'; });
const M = 1e6;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// ---------- A small report ----------
type Line = [tag: string, now: number, before: number];
const PERIODS = { now: ['2026-07-01', '2026-09-30'], before: ['2025-07-01', '2025-09-30'] };
const TAX: Line = ['IncomeTaxExpenseBenefit', 1, 1];
const EPS = '<td><ix:nonFraction contextRef="now" name="us-gaap:EarningsPerShareBasic" unitRef="each" decimals="2">1.10</ix:nonFraction></td>';
const cell = (tag: string, context: string, v: number, scale = 6) => `<ix:nonFraction contextRef="${context}" name="us-gaap:${tag}" unitRef="usd" scale="${scale}"${v < 0 ? ' sign="-"' : ''}>${Math.abs(v).toLocaleString('en-US')}</ix:nonFraction>`;
const rows = (lines: Line[]) => lines.map(([tag, now, before]) => `<tr><td>${tag}</td><td>${cell(tag, 'now', now)}</td><td>${cell(tag, 'before', before)}</td></tr>`).join('');
function report(statement: Line[], note: Line[] = [], prose = '', periods: Record<string, string[]> = PERIODS): string {
  const context = (id: string, [start, end]: string[], member = '') => `<xbrli:context id="${id}"><xbrli:entity>${member}</xbrli:entity><xbrli:period><xbrli:startDate>${start}</xbrli:startDate><xbrli:endDate>${end}</xbrli:endDate></xbrli:period></xbrli:context>`;
  const part = '<xbrli:segment><xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">x:ToolsMember</xbrldi:explicitMember></xbrli:segment>';
  return `<html><ix:header>${Object.entries(periods).map(([id, p]) => context(id, p)).join('')}${context('part', periods.now, part)}<xbrli:unit id="usd"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit></ix:header>
    <table>${rows(statement)}<tr>${EPS}</tr></table><table><tr><td>${cell('Revenues', 'part', 7)}</td></tr>${rows(note)}</table>${prose}</html>`;
}

// ---------- The filings service ----------
interface World { /** The one file with every tag comes as well. */ whole?: boolean; service?: Record<string, Fact[] | Error>; html?: string | Error; forms?: Array<[form: string, date: string, covers: string, items?: string]>; sic?: string; files?: Record<string, string | Error> }
const NOW = new Date('2026-12-01T12:00:00Z');
const accession = (i: number) => `0000000001-26-${String(i).padStart(6, '0')}`;
const TEN_Q: NonNullable<World['forms']>[number] = ['10-Q', '2026-11-04', '2026-09-30'];
const RESULTS: NonNullable<World['forms']>[number] = ['8-K', '2026-10-28', '2026-10-28', '2.02,9.01'];
function run({ whole = false, service = {}, html = new Error('blocked'), forms = [TEN_Q], sic, files = {} }: World) {
  const { http, calls } = fakeHttp((u): Reply => {
    if (u.pathname.startsWith('/submissions/')) return {
      name: 'INITRODE CORP', ...(sic && { sic }), filings: { files: [], recent: {
        accessionNumber: forms.map((_, i) => accession(i)), form: forms.map((f) => f[0]), filingDate: forms.map((f) => f[1]), reportDate: forms.map((f) => f[2]), items: forms.map((f) => f[3] ?? ''),
        primaryDocument: forms.map((_, i) => `form${i}.htm`) } } };
    if (whole && u.pathname.startsWith('/api/xbrl/companyfacts/')) return { facts: { 'us-gaap': Object.fromEntries(Object.entries(service).map(([tag, f]) => [tag, { units: { USD: f } }])) } };
    const tag = /us-gaap\/(\w+)\.json$/.exec(u.pathname)?.[1];
    if (tag) { const f = service[tag]; return f instanceof Error ? f : f ? { units: { USD: f } } : new Response('', { status: 404 }); }
    const file = u.pathname.split('/').at(-1)!;
    if (file in files) { const f = files[file]; return f instanceof Error ? f : new Response(f); }
    if (forms[Number(/^form(\d+)\.htm$/.exec(file)?.[1])]?.[0].startsWith('10-')) return html instanceof Error ? html : new Response(html);
    return new Response('', { status: 404 });
  });
  return { calls, result: edgar({ entity: entity('Initrode', { cik: '0000000001' }), mission: mission(), now: NOW, http, signal: AbortSignal.timeout(20_000) }) };
}
const figure = (r: { evidence: EvidenceItem[] }, kind: string) => r.evidence.find((e) => e.figure?.kind === kind && e.figure.end !== null);
const pair = (r: { evidence: EvidenceItem[] }, kind: string) => { const f = figure(r, kind)?.figure; return f && [f.value! / M, f.prior === null ? null : f.prior / M, f.end]; };

/** Quarters ending with the months of the calendar, each with the year before in the same filing. */
function filed(value: (year: number, quarter: number) => number, last = '2026-09-30', from = 2023): Fact[] {
  const out: Fact[] = [];
  for (let y = from, n = 0; ; y++) for (let q = 0; q < 4; q++, n++) {
    const span = (year: number) => ({ start: day(Date.UTC(year, q * 3, 1)), end: day(Date.UTC(year, q * 3 + 3, 0)) });
    if (span(y).end > last) return out;
    const filing = { filed: day(Date.UTC(y, q * 3 + 4, 4)), accn: `old-${n}` };
    out.push({ ...span(y), val: value(y, q) * M, ...filing }, { ...span(y - 1), val: value(y - 1, q) * M, ...filing });
  }
}
const steady = (base: number) => (y: number) => base * 1.1 ** (y - 2023);

// ---------- The report ----------
test('report totals: whole company only, exact before rounded, two tags on one number', () => {
  const nested = `<p>Sales were <ix:nonFraction contextRef="now" name="us-gaap:Revenues" unitRef="usd" scale="9">0.1</ix:nonFraction> billion and costs <ix:nonFraction contextRef="now" name="us-gaap:CostsAndExpenses" unitRef="usd" scale="6">${cell('OperatingExpenses', 'now', 80)}</ix:nonFraction></p>`;
  const r = reportTotals(report([['Revenues', 123, 100], ['OperatingIncomeLoss', -5, 4]], [], nested), '2026-11-04', 'a')!;
  assert.deepEqual(r.facts('Revenues').map((f) => f.val / M), [123, 100]);
  assert.deepEqual(r.facts('OperatingIncomeLoss').map((f) => f.val / M), [-5, 4]);
  assert.deepEqual(['CostsAndExpenses', 'OperatingExpenses'].map((t) => r.facts(t)[0].val / M), [80, 80]);
  assert.equal(r.end, '2026-09-30');
  assert.equal(reportTotals('<html>No tags.</html>', '2026-11-04', 'a'), null);
});

test('report totals: operating profit counts as such only as a line of the income statement', () => {
  const of = (html: string) => reportTotals(html, '2026-11-04', 'a')!.operatingLine;
  assert.equal(of(report([['Revenues', 100, 90], ['OperatingIncomeLoss', 20, 18]])), true);
  assert.equal(of(report([['Revenues', 100, 90]], [['OperatingIncomeLoss', 20, 18], TAX])), false, 'a table of divisions, even one with the tax line');
  assert.equal(of(report([['Revenues', 100, 90]])), null);
});

test('EDGAR: when the data service trails the newest report, the figures come from that report', async () => {
  const lagging = { Revenues: filed(steady(100), '2026-03-31'), OperatingIncomeLoss: filed(steady(20), '2026-03-31'), NetIncomeLoss: filed(steady(10), '2026-03-31') };
  const html = report([['Revenues', 150, 120], ['ResearchAndDevelopmentExpense', 12, 9], ['SellingGeneralAndAdministrativeExpense', 30, 25], ['OperatingIncomeLoss', 30, 27], ['NetIncomeLoss', 8, 16]]);
  const r = await run({ service: lagging, html }).result;
  assert.deepEqual(['sales', 'operating_profit', 'net_result', 'research_cost', 'overhead_cost'].map((k) => pair(r, k)),
    [[150, 120, '2026-09-30'], [30, 27, '2026-09-30'], [8, 16, '2026-09-30'], [12, 9, '2026-09-30'], [30, 25, '2026-09-30']]);
  assert.match(figure(r, 'sales')!.url, /form0\.htm$/);
  // The report cannot be read: a figure of two quarters ago is not passed off as the newest.
  const without = await run({ service: lagging }).result;
  assert.ok(!without.evidence.some((e) => e.figure));
  assert.ok(without.errors.some((e) => /quarter to 2026-09-30 could not be read/.test(e)), without.errors.join());
  assert.ok(!without.signals.some((s) => s.signal_type === 'revenue_growth'));
});

test('EDGAR: one tag that is refused costs that tag only, and last year never stands in for a quarter on file', async () => {
  const year: Fact[] = [2024, 2025].map((y) => ({ start: `${y}-01-01`, end: `${y}-12-31`, val: y * M, filed: '2026-02-20', accn: 'k' }));
  const r = await run({ service: { Revenues: new TypeError('fetch failed'), RevenueFromContractWithCustomerExcludingAssessedTax: year }, html: report([['Revenues', 150, 120], ['OperatingIncomeLoss', 30, 27]]) }).result;
  assert.deepEqual([pair(r, 'sales'), pair(r, 'operating_profit')], [[150, 120, '2026-09-30'], [30, 27, '2026-09-30']]);
  assert.equal(r.status, 'partial');
  const none = await run({ service: { RevenueFromContractWithCustomerExcludingAssessedTax: year } }).result;
  assert.equal(figure(none, 'sales'), undefined);
});

test('EDGAR: operating profit that is no line of the income statement gives way to profit before tax', async () => {
  const PRETAX = 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest';
  const service = { Revenues: filed(steady(100)), OperatingIncomeLoss: filed(steady(30)), [PRETAX]: filed(steady(20)), NetIncomeLoss: filed(steady(15)) };
  const note = await run({ service, html: report([['Revenues', 133.1, 121]], [['OperatingIncomeLoss', 40, 36], TAX]) }).result;
  assert.equal(figure(note, 'operating_profit'), undefined);
  assert.ok(figure(note, 'pretax_profit'));
  assert.ok(!note.signals.some((s) => s.signal_type === 'operating_margin'));
  const line = await run({ service, html: report([['Revenues', 133.1, 121], ['OperatingIncomeLoss', 40, 36]]) }).result;
  assert.ok(figure(line, 'operating_profit') && !figure(line, 'pretax_profit'));
  // With no report to look at, a lender's figure is not trusted, nor one below the final result.
  assert.equal(figure(await run({ service, sic: '6311' }).result, 'operating_profit'), undefined);
  assert.equal(figure(await run({ service: { ...service, NetIncomeLoss: filed(steady(60)) }, sic: '3571' }).result, 'operating_profit'), undefined);
  assert.ok(figure(await run({ service, sic: '3571' }).result, 'operating_profit'));
});

test('EDGAR: a remainder of contracts is told where work is sold ahead, or where it is a year of sales', async () => {
  const levels = (v: number): Fact[] => [{ end: '2025-09-30', val: v * M, filed: '2025-11-04', accn: 'o1' }, { end: '2026-09-30', val: 1.2 * v * M, filed: '2026-11-04', accn: 'o2' }];
  const backlog = async (v: number, sic: string) => pair(await run({ service: { Revenues: filed(steady(100)), RevenueRemainingPerformanceObligation: levels(v) }, sic }).result, 'backlog');
  assert.equal(await backlog(60, '7990'), undefined);
  assert.deepEqual(await backlog(60, '3721'), [72, 60, '2026-09-30']);
  assert.ok(await backlog(900, '7990'));
});

// ---------- Which tag, which quarter ----------
test('total sales: the whole wins over a part of it, for utilities and lenders too', () => {
  const q = (base: number) => toQuarters(filed(steady(base)));
  const newest = (...tags: Array<[string, number]>) => Math.round(totalSales(tags.map(([t, v]) => [t, q(v)])).at(-1)!.value / M / 1.331);
  const CONTRACTS = 'RevenueFromContractWithCustomerExcludingAssessedTax';
  assert.equal(newest([CONTRACTS, 60], ['RevenuesNetOfInterestExpense', 100]), 100);
  assert.equal(newest([CONTRACTS, 90], ['RegulatedAndUnregulatedOperatingRevenue', 100]), 100);
  assert.equal(newest([CONTRACTS, 110], ['Revenues', 100]), 100, 'losses on hedges can put the total below the contracts');
  assert.equal(newest([CONTRACTS, 100], ['Revenues', 5]), 100, 'one small line is no total');
  assert.equal(newest(['RevenueFromContractWithCustomerIncludingAssessedTax', 120], [CONTRACTS, 100]), 100, 'taxes collected for the state are not sales');
  assert.deepEqual(totalSales([['Revenues', []]]), []);
});

test('quarters of 12 to 17 weeks form one history, and a longer quarter is marked', async () => {
  const weeks = [12, 12, 12, 16];
  const facts: Fact[] = [];
  let start = Date.parse('2022-09-05');
  for (let i = 0; i < 16; i++) { const end = start + (weeks[i % 4] * 7 - 1) * 86_400_000; facts.push({ start: day(start), end: day(end), val: 100 + i, filed: day(end + 20 * 86_400_000), accn: `w${i}` }); start = end + 86_400_000; }
  const quarters = toQuarters(facts);
  assert.equal(quarters.length, 16);
  assert.equal(yearOnYear(quarters).length, 12);
  assert.equal(marginSeries(quarters, quarters).length, 16);

  const long = { now: ['2026-06-28', '2026-10-03'], before: ['2025-06-29', '2025-09-27'] };
  const longer = await run({ html: report([['Revenues', 116, 100]], [], '', long), forms: [['10-Q', '2026-11-04', '2026-10-03']] }).result;
  assert.deepEqual(figure(longer, 'sales')!.figure!.days, [98, 91]);
  assert.equal(figure(await run({ html: report([['Revenues', 116, 100]]) }).result, 'sales')!.figure!.days, undefined);
});

test('a fourth quarter is the year less nine months on one basis, or it is left out', () => {
  const f = (start: string, end: string, val: number, on: string, accn: string): Fact => ({ start, end, val, filed: on, accn });
  const old = [f('2024-01-01', '2024-09-30', 270, '2024-10-30', 'q24'), f('2024-01-01', '2024-12-31', 360, '2025-02-20', 'k24')];
  const nine = [f('2025-01-01', '2025-09-30', 300, '2025-10-30', 'q25'), f('2024-01-01', '2024-09-30', 270, '2025-10-30', 'q25')];
  const year = (before: number) => [f('2025-01-01', '2025-12-31', 408, '2026-02-20', 'k25'), f('2024-01-01', '2024-12-31', before, '2026-02-20', 'k25')];
  // Next year's report puts the nine months on a new basis. The year stays on the old one.
  const later = f('2025-01-01', '2025-09-30', 330, '2026-10-30', 'q26');
  const fourth = (facts: Fact[]) => toQuarters(facts).find((q) => day(q.end) === '2025-12-31');
  assert.deepEqual([fourth([...old, ...nine, ...year(360), later])!.value, fourth([...old, ...nine, ...year(360), later])!.growth!.toFixed(1)], [108, '20.0']);
  assert.equal(fourth([...old, ...nine, ...year(340)]), undefined, 'the yearly report changed the year before and the nine months did not');
  const moved = [f('2025-01-01', '2025-09-30', 300, '2025-10-30', 'q25'), f('2024-01-01', '2024-09-30', 255, '2025-10-30', 'q25')];
  assert.equal(fourth([...old, ...moved, ...year(340)])!.before!.value, 85, 'both were changed the same way');
});

// ---------- The results release ----------
const statement = (now: number, before: number, profit?: [number, number]) => `<p>CONSOLIDATED STATEMENTS OF INCOME (in millions)</p><p>Three months ended September 30, 2026 2025</p><table>${[['Total revenues', now, before], ['Cost of sales', 40, 38], ['Selling, general and administrative', 20, 19], ...(profit ? [['Operating income', ...profit]] : []), ['Net income', 11, 10], ['Weighted shares', 1234, 1240], ['Diluted shares', 1250, 1260], ['Cash', 1100, 1300]].map((r) => `<tr>${r.map((c) => `<td>${typeof c === 'number' ? c.toLocaleString('en-US') : c}</td>`).join('')}</tr>`).join('')}</table>`;
const release = (now: number, before: number, profit?: [number, number]) => `<p>Third-quarter total revenues were $${(now / 1000).toFixed(3)} billion, up ${((now / before - 1) * 100).toFixed(1)} percent from the third quarter of 2025.</p>${statement(now, before, profit)}`;
const folder = (...names: string[]) => JSON.stringify({ directory: { item: names.map((name) => ({ name })) } });

test('EDGAR: a release with a larger total for the same quarter shows that the filed one is a part', async () => {
  const service = { RevenueFromContractWithCustomerExcludingAssessedTax: filed(steady(1000)), OperatingIncomeLoss: filed(steady(200)) };
  const said = async (now: number, before: number) => run({ service, forms: [TEN_Q, RESULTS], files: { 'index.json': folder('form1.htm', 'ex991.htm'), 'ex991.htm': release(now, before) } }).result;
  const r = await said(2010, 1844);
  assert.deepEqual(pair(r, 'sales'), [2010, 1844, '2026-09-30']);
  assert.match(figure(r, 'sales')!.url, /ex991\.htm$/);
  assert.deepEqual(r.signals.map((s) => s.signal_type).filter((t) => /growth|margin/.test(t)), []);
  const same = await said(1331, 1210);
  assert.match(figure(same, 'sales')!.url, /form0\.htm$/);
  assert.ok(same.signals.some((s) => s.signal_type === 'revenue_growth'));
});

test('EDGAR: a fourth quarter that no report has comes from its release', async () => {
  const service = { Revenues: filed(steady(1000), '2026-06-30'), OperatingIncomeLoss: filed(steady(200), '2026-06-30') };
  const r = await run({ service, forms: [['10-K', '2026-11-20', '2026-09-30'], RESULTS], files: { 'index.json': folder('form1.htm', 'ex991.htm'), 'ex991.htm': release(1400, 1250, [300, 240]) } }).result;
  assert.deepEqual([pair(r, 'sales'), pair(r, 'operating_profit')], [[1400, 1250, '2026-09-30'], [300, 240, '2026-09-30']]);
  assert.match(figure(r, 'sales')!.url, /ex991\.htm$/);
  // With nothing to compare it with, the total next to a yearly report may be the year's.
  const alone = async (form: string) => pair(await run({ forms: [[form, '2026-11-20', '2026-09-30'], RESULTS], files: { 'index.json': folder('form1.htm', 'ex991.htm'), 'ex991.htm': release(1400, 1250) } }).result, 'sales');
  assert.deepEqual([await alone('10-K'), await alone('10-Q')], [undefined, [1400, 1250, '2026-09-30']]);
});

test('EDGAR: every announcement of results says whether its release was read, and a failure is on record', async () => {
  const service = { Revenues: filed(steady(1000)), OperatingIncomeLoss: filed(steady(200)) };
  const results = async (files: World['files']) => { const r = await run({ service, forms: [TEN_Q, RESULTS], files }).result; return { e: r.evidence.find((x) => x.event === '2.02')!, errors: r.errors.filter((x) => /results release/.test(x)) }; };
  const read = await results({ 'index.json': folder('form1.htm', 'ex991.htm'), 'ex991.htm': release(1331, 1210) });
  assert.deepEqual([read.e.opened, read.errors], [true, []]);
  const silent = await results({ 'index.json': folder('form1.htm', 'ex991.htm'), 'ex991.htm': '<p>We published our results.</p>' });
  assert.deepEqual([silent.e.opened, silent.errors], [true, []]);
  assert.match(silent.e.url, /ex991\.htm$/, 'the link stays with the release');
  const broken: Array<NonNullable<World['files']>> = [{}, { 'index.json': folder('form1.htm', 'ab12.htm', 'cd34.htm') }, { 'index.json': folder('form1.htm', 'ex991.htm'), 'ex991.htm': new TypeError('fetch failed') }];
  for (const files of broken) {
    const unread = await results(files);
    assert.equal(unread.e.opened, false);
    assert.equal(unread.errors.length, 1);
    assert.match(unread.errors[0], /^incomplete: results release of 2026-10-28 not read: /);
  }
});

test('EDGAR: a release is found by the type of the document when its name says nothing', async () => {
  const row = (type: string, file: string) => `<tr><td>1</td><td><a href="/Archives/edgar/data/1/2/${file}">${file}</a></td><td>${type}</td></tr>`;
  const index = `<table>${row('8-K', 'form1.htm')}${row('EX-99.2', 'q3deck.htm')}${row('EX-99.3', 'q3tables.htm')}${row('EX-99.1', 'q3pr.htm')}${row('EX-10.1', 'plan.htm')}</table>`;
  assert.deepEqual(exhibitsIn(index), ['q3pr.htm', 'q3tables.htm', 'q3deck.htm']);
  const r = await run({ service: { Revenues: filed(steady(1000)) }, forms: [TEN_Q, RESULTS], files: { 'index.json': folder('form1.htm', 'q3deck.htm', 'q3tables.htm', 'q3pr.htm'), [`${accession(1)}-index.htm`]: index, 'q3pr.htm': release(1331, 1210) } }).result;
  const e = r.evidence.find((x) => x.event === '2.02')!;
  assert.match(e.url, /q3pr\.htm$/);
  assert.equal(e.opened, true);
});

test('EDGAR: the newest release is asked for before costs, debt, older news and the report', async () => {
  const { result, calls } = run({ service: { Revenues: filed(steady(1000)) }, html: report([['Revenues', 1331, 1210]]), forms: [TEN_Q, RESULTS, ['8-K', '2026-09-01', '2026-09-01', '5.02']], files: { 'index.json': folder('form1.htm', 'ex991.htm'), 'ex991.htm': release(1331, 1210) } });
  await result;
  const at = (part: string) => calls.findIndex((c) => c.url.pathname.includes(part));
  for (const later of ['SellingGeneral', 'LongTermDebt', 'GrossProfit', 'form0.htm', 'form2.htm']) assert.ok(at('ex991.htm') < at(later), later);
  assert.equal(calls.filter((c) => c.url.pathname.endsWith('/form0.htm')).length, 1, 'the report is downloaded once');
});

test('all figures come in one request, and tag by tag only when that fails', async () => {
  const world: World = { service: { Revenues: filed(steady(100)), OperatingIncomeLoss: filed(steady(10)), NetIncomeLoss: filed(steady(8)) }, html: report([['Revenues', 133.1, 121], ['OperatingIncomeLoss', 13.31, 12.1], TAX]) };
  const [one, many] = [run({ ...world, whole: true }), run(world)];
  const [a, b] = [await one.result, await many.result];
  assert.deepEqual(a.evidence, b.evidence);
  assert.ok(figure(a, 'sales'));
  const asked = (x: typeof one) => x.calls.filter((c) => String(c.url).includes('/xbrl/')).length;
  assert.equal(asked(one), 1);
  assert.ok(asked(many) > 10);
});

test('a bank without a total is counted as interest kept plus fees', async () => {
  const service = { InterestIncomeExpenseNet: filed(steady(70)), NoninterestIncome: filed(steady(30)) };
  const told = pair(await run({ service, sic: '6021' }).result, 'sales')!;
  assert.deepEqual([Math.round(Number(told[0]) * 10), Math.round(Number(told[1]) * 10), told[2]], [1331, 1210, '2026-09-30']);
  assert.equal(pair(await run({ service, sic: '3711' }).result, 'sales'), undefined);
  // What it tags as revenue can be its fees alone. Their split and history go with it.
  const fees = { ...service, RevenueFromContractWithCustomerExcludingAssessedTax: filed(steady(28)) };
  for (const more of [{}, { html: report([['InterestIncomeExpenseNet', 93.17, 84.7], ['NoninterestIncome', 39.93, 36.3], ['RevenueFromContractWithCustomerExcludingAssessedTax', 37.268, 33.88]]) }]) assert.equal(Math.round(Number(pair(await run({ service: fees, sic: '6021', ...more }).result, 'sales')![0]) * 10), 1331);
  assert.equal(Math.round(Number(pair(await run({ service: { ...service, Revenues: filed(steady(104)) }, sic: '6021' }).result, 'sales')![0])), 138, 'a larger total stays');
});

test('of two tags that give this quarter alike, the one with a whole year ago is told', async () => {
  const [whole, part] = [steady(100), (y: number) => steady(100)(y) * (y < 2026 ? 0.9 : 1)];
  const told = pair(await run({ service: { RevenueFromContractWithCustomerExcludingAssessedTax: filed(whole), Revenues: filed(part) } }).result, 'sales')!;
  assert.deepEqual([told[0], told[1]].map((v) => Math.round(Number(v) * 10)), [1331, 1210]);
});
