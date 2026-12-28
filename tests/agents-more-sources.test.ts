import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { edgar, shareOfRevenue, toLevels, trailingYear } from '@/lib/agents/edgar';
import { outcomeOf } from '@/lib/agents/index';
import { industryOfName, industryOfSic } from '@/lib/agents/industries';
import { keysOf, loadStaffing, staffingKey, tidy, vendorKeyOf, vendorStaffing, type StaffingData } from '@/lib/agents/lca';
import { parseCensusTime, parseSurveyDate, sector } from '@/lib/agents/sector';
import type { Agent } from '@/lib/agents/shared';
import { completeQuarters, isRecipient, usaspending } from '@/lib/agents/usaspending';
import type { Mission, ResolvedEntity } from '@/lib/types/contracts';
import { concept, DAY, entity, fakeHttp, iso, mission, NOW, type Reply, submissions, TODAY } from './fixtures/builders';

const ENV = ['SEC_USER_AGENT', 'BLS_API_KEY', 'CENSUS_API_KEY'] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
beforeEach(() => { for (const k of ENV) delete process.env[k]; });
afterEach(() => { for (const k of ENV) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });

function run(agent: Agent, handler: (url: URL, init: RequestInit) => Reply, e: ResolvedEntity = entity(), m: Partial<Mission> = {}) {
  const net = fakeHttp(handler);
  return { ...net, result: agent({ entity: e, mission: mission(m), now: NOW, http: net.http }) };
}
const unexpected = (u: URL) => new Error(`unexpected request to ${u.href}`);
const code = (c: string) => (e: Error & { code?: string }) => e.code === c;

// ---------- SEC: announcements by type and further figures ----------
test('EDGAR: tells kinds of announcement apart and points out the telling ones', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const rows = [
    ...Array.from({ length: 6 }, (_, i) => ({ form: '8-K', date: iso(TODAY - (i + 1) * DAY), items: '7.01' })),
    { form: '8-K', date: iso(TODAY - 40 * DAY), items: '2.05, 9.01' }, { form: '8-K', date: iso(TODAY - 60 * DAY), items: '5.02' }, { form: '8-K', date: iso(TODAY - 65 * DAY), items: '1.01,2.03' },
    { form: '8-K', date: iso(TODAY - 70 * DAY), items: '5.02' }, { form: '8-K', date: iso(TODAY - 400 * DAY), items: '1.05' },
    { form: '10-Q', date: iso(TODAY - 1000 * DAY) },
  ];
  const r = await run(edgar, (u) => (u.pathname.startsWith('/submissions') ? submissions(rows) : new Response('', { status: 404 })), entity('Example Corp', { cik: '0000000001' })).result;
  const value = (t: string) => r.signals.find((s) => s.signal_type === t)?.raw_value;
  assert.deepEqual([value('material_events'), value('leadership_changes'), value('restructuring_events'), value('deal_activity')], [6, 2, 1, undefined]);
  const told = r.evidence.filter((e) => e.highlight);
  // The cyber incident is over a year old, and executive changes are kept, up to three.
  assert.deepEqual(told.map((e) => [e.published_at, e.title]), [
    [iso(TODAY - 40 * DAY), 'EXAMPLE CORP: Restructuring or exit costs (8-K)'], [iso(TODAY - 60 * DAY), 'EXAMPLE CORP: Leadership or board change (8-K)'], [iso(TODAY - 70 * DAY), 'EXAMPLE CORP: Leadership or board change (8-K)']]);
  assert.deepEqual(told.map((e) => e.event), ['2.05', '5.02', '5.02']);
  assert.deepEqual(told[0].signal_types, ['material_events', 'restructuring_events']);
});

test('EDGAR: older filings are fetched when the recent list is too short', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const recent = Array.from({ length: 100 }, (_, i) => ({ form: '8-K', date: iso(TODAY - (i + 1) * DAY), items: '5.02' }));
  const older = Array.from({ length: 900 }, (_, i) => ({ form: '8-K', date: iso(TODAY - (i + 101) * DAY), items: '' }));
  const { result, calls } = run(edgar, (u) => (u.pathname.endsWith('CIK0000000001.json') ? submissions(recent, [{ name: 'CIK0000000001-submissions-001.json', filingTo: older[0].date }])
    : u.pathname.endsWith('-001.json') ? submissions(older).filings.recent : new Response('', { status: 404 })), entity('Example Corp', { cik: '0000000001' }));
  const r = await result;
  assert.equal(calls.filter((c) => c.url.pathname.startsWith('/submissions')).length, 2);
  const s = r.series.find((x) => x.signal_type === 'leadership_changes')!;
  assert.equal(s.points.length, 8);
  assert.equal(r.signals.find((x) => x.signal_type === 'leadership_changes')!.raw_value, 90);
  assert.deepEqual(s.points.map((p) => p.value).slice(-2), [0, 10]);
});

test('figures are compared with a full year of revenue, and balances are read per date', () => {
  const quarters = Array.from({ length: 8 }, (_, i) => ({ start: Date.UTC(2024, i * 3, 1), end: Date.UTC(2024, i * 3 + 3, 0), value: 100 + i }));
  assert.deepEqual(trailingYear(quarters).map((q) => q.value), [406, 410, 414, 418, 422]);
  assert.deepEqual(trailingYear(quarters.filter((_, i) => i !== 5)).length, 2);
  const debt = toLevels([
    { end: '2025-12-31', val: 200, filed: '2026-02-01' }, { end: '2025-12-31', val: 211, filed: '2026-05-01' },
    { start: '2025-01-01', end: '2025-12-31', val: 9, filed: '2026-02-01' }, { end: 'bad', val: 1, filed: 'x' }]);
  assert.deepEqual(debt.map((d) => d.value), [211]);
  assert.deepEqual(shareOfRevenue(debt, quarters).map((d) => d.value), [50]);
  assert.deepEqual(shareOfRevenue(debt, []), []);
});

// ---------- Contracts ----------
test('contracts: only the company itself and its public-sector or national arms count', () => {
  for (const [company, name] of [['Accenture', 'ACCENTURE FEDERAL SERVICES LLC'], ['Accenture', 'ACCENTURE LLP'], ['Nike', 'NIKE USA, INC.'], ['Nike, Inc.', 'NIKE, INC.'],
    ['Microsoft', 'MICROSOFT CORPORATION'], ['Dell', 'DELL FEDERAL SYSTEMS L.P.']]) assert.ok(isRecipient(company, name), `${company} / ${name}`);
  for (const [company, name] of [['Nike', 'HENNIKER POLICE DEPARTMENT'], ['Accenture', 'COGNOSANTE LLC'], ['Target', 'TARGET CONTRACTORS LLC'], ['Target', 'TARGET SYSTEMS INC'], ['Target', 'TARGET SECURITY SERVICES INC'], ['Delta', 'DELTA DEFENSE SYSTEMS LLC'],
    ['Delta Air Lines', 'DELTA DENTAL OF CALIFORNIA'], ['Apple', 'APPLE VALLEY FARMS'], ['', 'ANY LLC']]) assert.ok(!isRecipient(company, name), `${company} / ${name}`);
});

test('contracts: quarters follow the federal year and wait for late defence data', () => {
  const q = completeQuarters(new Date('2026-06-10T00:00:00Z'), 3);
  assert.deepEqual(q.map((x) => [iso(x.start), x.fiscal]), [['2025-04-01', '2025Q3'], ['2025-07-01', '2025Q4'], ['2025-10-01', '2026Q1']]);
  assert.equal(iso(q[2].end), '2026-01-01');
  assert.equal(completeQuarters(new Date('2026-07-05T00:00:00Z'), 1)[0].fiscal, '2026Q2');
});

const awards = (names: string[]) => ({ results: names.map((name, i) => ({ name, uei: `UEI${i}`, id: `id-${i}`, recipient_level: 'R', amount: 5e6 / (i + 1) })) });
const spending = (amount: (i: number) => number) => ({
  results: completeQuarters(NOW, 16).map((q, i) => ({ aggregated_amount: amount(i), time_period: { fiscal_year: q.fiscal.slice(0, 4), quarter: q.fiscal.slice(5) } })),
});
type Body = { award_type?: string; filters: { recipient_search_text?: string[]; time_period: unknown }; page: number; keyword?: string };
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as Body;
/** The three questions about contracts, with nobody in the register of grants. */
const contracts = (names: string[], amount: (i: number) => number, paying: unknown = { results: [] }) => (u: URL, init: RequestInit): Reply => (u.pathname.endsWith('/v2/recipient/') ? (bodyOf(init).award_type === 'contracts' ? awards(names) : { results: [] })
  : u.pathname.includes('awarding_subagency') ? paying : spending(amount));
test('contracts: running yearly totals of the matched recipients only', async () => {
  const { result, calls } = run(usaspending, contracts(['EXAMPLE CORP', 'EXAMPLE FEDERAL SERVICES LLC', 'EXAMPLE CANDLES LLC'], (i) => (i % 4 === 3 ? 4e6 : 1e6) + (i >= 12 ? 1e6 : 0)));
  const r = await result;
  assert.equal(r.status, 'success');
  assert.equal(r.signals[0].raw_value, 11);
  assert.deepEqual([...new Set(r.series[0].points.slice(0, 8).map((p) => p.value))], [7]);
  assert.equal(r.series[0].points.length, 12);
  assert.equal(r.evidence.length, 3);
  const total = r.evidence.find((e) => e.figure)!.figure!;
  assert.deepEqual([total.kind, total.value, total.prior], ['contracts', 11e6, 7e6]);
  assert.equal(r.evidence[1].title, 'EXAMPLE CORP: $5M in US government contracts in the last 12 months');
  assert.equal(r.evidence[1].url, 'https://www.usaspending.gov/recipient/id-0/latest');
  const asked = (path: string) => bodyOf(calls.find((c) => c.url.pathname.includes(path))!.init);
  assert.deepEqual(asked('spending_over_time').filters.recipient_search_text, ['UEI0', 'UEI1']);
  assert.deepEqual(asked('spending_over_time').filters.time_period, [{ start_date: '2022-01-01', end_date: '2025-12-31' }]);
});
test('contracts: the agencies that pay are named only when they add up to the total', async () => {
  const paying = (navy: number) => ({ results: [{ name: 'Department of the Navy', agency_name: 'Department of Defense', amount: navy }, { name: 'Federal Acquisition Service', agency_name: 'General Services Administration', amount: 1e6 }] });
  const named = (await run(usaspending, contracts(['EXAMPLE CORP'], () => 1e6, paying(3e6))).result).evidence.find((e) => e.record);
  assert.equal(named!.title, 'US agencies that committed most to contracts with Example Corp in the year to December 2025: Department of the Navy ($3M), General Services Administration ($1M)');
  const { kind, value, prior, since, until, names } = named!.record!;
  assert.deepEqual([kind, value, prior, since, until, names![0]], ['contract_agencies', 4e6, 4e6, '2025-01-01', '2025-12-31', { name: 'Department of the Navy', value: 3e6 }]);
  assert.equal((await run(usaspending, contracts(['EXAMPLE CORP'], () => 1e6, paying(9e6))).result).evidence.some((e) => e.record), false);
  // Losing this answer must not cost the contracts themselves.
  const partial = await run(usaspending, contracts(['EXAMPLE CORP'], () => 1e6, new Response('', { status: 400 }))).result;
  assert.deepEqual([partial.status, partial.signals.length], ['partial', 1]);
});
test('contracts: parents, which bring in the companies they own, are never asked for', async () => {
  const rows = [{ name: 'EXAMPLE CORP', uei: 'A', id: 'a-P', recipient_level: 'P', amount: 900e6 }, { name: 'EXAMPLE CORP', uei: 'A', id: 'a-C', recipient_level: 'C', amount: 1e5 }, { name: 'EXAMPLE CORP', uei: 'B', id: 'b-C', recipient_level: 'C', amount: 10e6 }];
  const asked = (list: unknown[], each = 1e6) => run(usaspending, (u, init) => (bodyOf(init).award_type === 'contracts' ? { results: list } : contracts([], () => each)(u, init)));
  const { result, calls } = asked(rows);
  const r = await result;
  assert.deepEqual(bodyOf(calls.find((c) => c.url.pathname.includes('over_time'))!.init).filters.recipient_search_text, ['B']);
  // When the parent holds much itself, or the total is far from the register, there is no figure to give.
  await assert.rejects(asked([rows[0], { ...rows[1], amount: 5e6 }, rows[2]]).result, code('incomplete'));
  await assert.rejects(asked(rows, 9e6).result, code('incomplete'));
  assert.equal(r.evidence[1].title, 'EXAMPLE CORP: $10M in US government contracts in the last 12 months');
  assert.match(r.evidence[1].url, /b-C\/latest$/);
});
test('contracts: many registrations are asked for in parts, which add up', async () => {
  const { result, calls } = run(usaspending, contracts(Array(42).fill('EXAMPLE CORP'), () => 1e6));
  assert.equal((await result).signals[0].raw_value, 12);
  const sizes = calls.filter((c) => c.url.pathname.includes('over_time')).map((c) => bodyOf(c.init).filters.recipient_search_text!.length);
  assert.deepEqual(sizes, [15, 15, 12]);
});
test('contracts: nothing found, too little, or not clear who is meant', async () => {
  await assert.rejects(run(usaspending, contracts(['EXAMPLE CANDLES LLC'], () => 1e6)).result, code('no_results'));
  await assert.rejects(run(usaspending, contracts(['EXAMPLE CORP'], (i) => (i === 15 ? 5e6 : 0))).result, code('no_results'));
  await assert.rejects(run(usaspending, unexpected, entity('Mercury', { is_shared: true })).result, code('not_applicable'));
  await assert.rejects(run(usaspending, unexpected, entity('HP')).result, code('too_short'));
});

test('contracts: a crowded name is read page by page, and an unfinished list is not called empty', async () => {
  const strangers = Array.from({ length: 100 }, (_, i) => `EXAMPLED ${i} LLC`);
  const paged = (names: (page: number) => string[]) => (u: URL, init: RequestInit): Reply => contracts(u.pathname.endsWith('/v2/recipient/') ? names(bodyOf(init).page) : [], () => 1e6)(u, init);
  const second = await run(usaspending, paged((page) => (page === 1 ? strangers : ['EXAMPLE CORP']))).result;
  assert.equal(second.status, 'success');
  assert.equal(second.records_examined, 101);
  const { result, calls } = run(usaspending, paged(() => strangers));
  await assert.rejects(result, code('incomplete'));
  assert.equal(calls.filter((c) => bodyOf(c.init).award_type === 'contracts').length, 3);
});

// ---------- Sector ----------
test('industries: from SEC codes and from words', () => {
  assert.deepEqual(['3021', '6021', '5331', '7372', '4911', '5812', '8062', '1311', '3711', '4512', '7011', '2834'].map(industryOfSic), [31, 52, 44, 51, 22, 72, 62, 21, 31, 48, 72, 31]);
  assert.deepEqual([null, '', 'x', '9999', '7389'].map(industryOfSic), [null, null, null, null, null]);
  assert.deepEqual(['Retail banking', 'US healthcare', 'Automotive', 'Airlines', 'Insurance', 'Quantum things', 'Gas utilities', 'Property and casualty', 'Water transport', 'Pharmacies', 'Pharma', 'Oil and gas', 'Commercial real estate'].map(industryOfName),
    [52, 62, 31, 48, 52, null, 22, 52, 48, 44, 31, 21, 53]);
});
test('sector dates', () => {
  assert.equal(iso(parseSurveyDate('31-JUL-22 12.00.00.000000 AM')), '2022-07-31');
  assert.ok(Number.isNaN(parseSurveyDate('soon')) && Number.isNaN(parseSurveyDate('31-XXX-22')));
  assert.deepEqual(['2026-Q1', '2026-02', '2025-12'].map((s) => iso(parseCensusTime(s))), ['2026-03-31', '2026-02-28', '2025-12-31']);
  assert.ok(Number.isNaN(parseCensusTime('2026')));
});

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const surveyDate = (ms: number) => { const d = new Date(ms); return `${String(d.getUTCDate()).padStart(2, '0')}-${MONTHS[d.getUTCMonth()]}-${String(d.getUTCFullYear()).slice(2)} 12.00.00.000000 AM`; };
const OLD_AI = 'In the last two weeks, did this business use Artificial Intelligence (AI) in producing goods or services?';
const NEW_AI = 'In the last two weeks, did this business use Artificial Intelligence (AI) in any of its business functions?';
const RENAMED_AI = 'In the last two weeks, did this business use Super Intelligence or SI (formerly known as Artificial Intelligence or AI) in any of its business functions?';
/** Period 100 is under way, 99 has ended but is not out yet. Before 92 the AI question was a different one. */
function surveyReply(u: URL): Reply {
  if (u.pathname.endsWith('/periods')) return Array.from({ length: 100 }, (_, i) => ({ PERIOD_ID: String(i + 1), COLLECTION_END: surveyDate(TODAY - 7 * DAY + (i + 1 - 99) * 14 * DAY) }));
  const [, id, code] = /periods\/(\d+)\/data\/naics2\/(\d+)$/.exec(u.pathname) ?? [];
  if (!id) return unexpected(u);
  if (Number(id) >= 99) return null;
  assert.equal(code, '44');
  const row = (QUESTION: string, ANSWER: string, value: string, index: string | null) => ({ QUESTION, ANSWER, ESTIMATE_PERCENTAGE: value, STANDARD_ERROR: '1', INDEX_ESTIMATE_PERCENTAGE: index });
  const n = Number(id);
  return {
    1: row("Overall, how would you describe this business's current performance?", 'Excellent', '9', String(n / 2)), 2: row(n < 92 ? OLD_AI : n < 96 ? NEW_AI : RENAMED_AI, 'Yes', String(n - 70), null),
    3: row(NEW_AI, 'No', '70', null),
  };
}
const retail = { target_type: 'sector' as const, target: 'Grocery retail' };

test('sector: survey readings skip unpublished periods and never mix two AI questions', async () => {
  const r = await run(sector, surveyReply, entity('Grocery retail'), retail).result;
  assert.equal(r.status, 'success', r.errors.join());
  const by = Object.fromEntries(r.series.map((s) => [s.signal_type, s.points.map((p) => p.value)]));
  assert.deepEqual(r.signals.map((s) => s.raw_value), [49, 28]);
  // Fourteen periods are read; the newest has no results yet.
  assert.equal(by.sector_outlook.length, 12);
  assert.deepEqual(by.sector_ai_use, [22, 23, 24, 25, 26, 27]);
  assert.deepEqual(r.evidence.map((e) => e.title), ['US firms in retail rate their business 49 out of 100', '28% of US firms in retail use AI']);
});

const month = (i: number) => new Date(Date.UTC(2026, 3 - i, 1));
function keyed(u: URL, init: RequestInit): Reply {
  if (u.hostname === 'api.bls.gov') {
    const body = JSON.parse(String(init.body));
    assert.equal(body.registrationkey, 'bls-secret');
    return { status: 'REQUEST_SUCCEEDED', message: [], Results: { series: body.seriesid.map((seriesID: string) => ({
      seriesID, data: [{ year: '2025', period: 'M13', value: '1' }, ...Array.from({ length: 20 }, (_, i) => ({
        year: String(month(i).getUTCFullYear()), period: `M${String(month(i).getUTCMonth() + 1).padStart(2, '0')}`, value: i === 6 ? '-' : String(2400 - i),
      }))],
    })) } };
  }
  if (u.hostname === 'api.census.gov') {
    assert.equal(u.searchParams.get('key'), 'census-secret');
    assert.equal(u.searchParams.get('for'), 'us:*');
    const header = ['cell_value', 'category_code', 'data_type_code', 'seasonally_adj', 'time', 'category_code', 'data_type_code', 'seasonally_adj'];
    const echo = [u.searchParams.get('category_code'), u.searchParams.get('data_type_code'), u.searchParams.get('seasonally_adj')];
    if (u.pathname.endsWith('/qss')) {
      return [header, ...Array.from({ length: 21 }, (_, i) => [String(1000 * 1.1 ** (Math.floor(i / 4)) + 0), ...echo, `${2021 + Math.floor(i / 4)}-Q${(i % 4) + 1}`, ...echo]), ['5', 'OTHER', ...echo.slice(1), '2026-Q1', 'OTHER', ...echo.slice(1)]];
    }
    return [header, ...Array.from({ length: 16 }, (_, i) => [String(78_000 + i), ...echo, iso(Number(month(i))).slice(0, 7), ...echo]), [null, ...echo, '2026-05', ...echo]];
  }
  return surveyReply(u);
}
test('sector: free keys add jobs, revenue and orders; lost months are left out', async () => {
  process.env.BLS_API_KEY = 'bls-secret';
  process.env.CENSUS_API_KEY = 'census-secret';
  const r = await run(sector, keyed, entity('Grocery retail'), retail).result;
  assert.equal(r.status, 'success', r.errors.join());
  const by = Object.fromEntries(r.signals.map((s) => [s.signal_type, s]));
  assert.deepEqual(Object.keys(by).sort(), ['equipment_orders', 'it_services_jobs', 'it_services_revenue', 'sector_ai_use', 'sector_job_openings', 'sector_outlook']);
  assert.equal(by.it_services_jobs.raw_value, 2400);
  assert.equal(by.it_services_jobs.timestamp.slice(0, 10), '2026-04-30');
  assert.equal(r.series.find((s) => s.signal_type === 'it_services_jobs')!.points.length, 12);
  assert.ok(Math.abs(by.it_services_revenue.raw_value - 10) < 1e-6);
  assert.equal(by.equipment_orders.raw_value, 78_000);
  assert.ok(!JSON.stringify(r).includes('secret'));
});
test('sector: one refusal costs only its own signals and never repeats a key', async () => {
  process.env.BLS_API_KEY = 'bls-secret';
  const refuse = (u: URL, init: RequestInit) => (u.hostname === 'api.bls.gov' ? { status: 'REQUEST_NOT_PROCESSED', message: ['The key:bls-secret provided by the User is invalid.'], Results: {} } : keyed(u, init));
  const r = await run(sector, refuse, entity('Grocery retail'), retail).result;
  assert.equal(r.status, 'partial');
  assert.deepEqual(r.signals.map((s) => s.signal_type), ['sector_outlook', 'sector_ai_use']);
  assert.ok(!JSON.stringify(r).includes('secret'));
});
test('sector: a key that is wrong or not activated is named as the cause, for both services', async () => {
  process.env.BLS_API_KEY = 'bls-secret';
  process.env.CENSUS_API_KEY = 'census-secret';
  const reply = (u: URL): Reply => {
    if (u.hostname === 'api.bls.gov') return { status: 'REQUEST_NOT_PROCESSED', message: ['The key:bls-secret provided by the User is invalid.'], Results: {} };
    if (u.hostname !== 'api.census.gov') return surveyReply(u);
    const page = new Response('<html><title>Invalid Key</title></html>');
    Object.defineProperty(page, 'url', { value: 'https://api.census.gov/data/invalid_key.html' });
    return page;
  };
  const r = await run(sector, reply, entity('Grocery retail'), retail).result;
  assert.equal(r.status, 'partial');
  assert.deepEqual(r.errors.map((e) => e.split(' ').slice(0, 2).join(' ')), ['key_refused: api.bls.gov:', 'key_refused: api.census.gov:', 'key_refused: api.census.gov:']);
  assert.match(outcomeOf({ agent: 'SECTOR', ...r, records_returned: 4 }).message!, /did not accept its key/);
  assert.ok(!JSON.stringify(r).includes('secret'));
});
test('sector: a refusal is not remembered, and one lost dataset or period costs only itself', async () => {
  process.env.BLS_API_KEY = 'bls-secret';
  process.env.CENSUS_API_KEY = 'census-secret';
  let refusals = 0;
  const net = fakeHttp((u, init) => {
    if (u.hostname === 'api.bls.gov' && refusals++ === 0) return { status: 'REQUEST_NOT_PROCESSED', message: ['daily threshold reached'], Results: {} };
    if (u.pathname.endsWith('/advm3') || u.pathname.includes('/periods/90/')) return new Response('', { status: 400 });
    return keyed(u, init);
  });
  const go = () => sector({ entity: entity('Grocery retail'), mission: mission(retail), now: NOW, http: net.http });
  const first = await go();
  assert.ok(first.errors.some((e) => /^rate_limited/.test(e)));
  assert.deepEqual(first.signals.map((s) => s.signal_type), ['sector_outlook', 'sector_ai_use', 'it_services_revenue']);
  assert.equal(first.series.find((s) => s.signal_type === 'sector_outlook')!.points.length, 7);
  assert.ok((await go()).signals.some((s) => s.signal_type === 'it_services_jobs'));
});
test('sector: a failed industry lookup is reported even when the national figures arrive', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  process.env.BLS_API_KEY = 'bls-secret';
  const r = await run(sector, (u, init) => (u.hostname === 'data.sec.gov' ? new Response('', { status: 400 }) : keyed(u, init)), entity('Example Corp', { cik: '0000000001' })).result;
  assert.equal(r.status, 'partial');
});
test('sector: a company is placed by its SEC code; an unknown one still gets the national figures', async () => {
  await assert.rejects(run(sector, unexpected).result, code('no_sector'));
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const store = (u: URL, init: RequestInit) => (u.hostname === 'data.sec.gov' ? { ...submissions([]), sic: '5331' } : keyed(u, init));
  const r = await run(sector, store, entity('Example Corp', { cik: '0000000001' })).result;
  assert.deepEqual(r.signals.map((s) => s.signal_type), ['sector_outlook', 'sector_ai_use']);
  process.env.BLS_API_KEY = 'bls-secret';
  const national = await run(sector, keyed, entity('Private Firm')).result;
  assert.deepEqual(national.signals.map((s) => s.signal_type), ['it_services_jobs']);
});

// ---------- Vendors ----------
const staffing: StaffingData = {
  quarters: ['2025Q1', '2025Q2', '2025Q3', '2025Q4', '2026Q1', '2026Q2'],
  totals: [10_000, 10_000, 20_000, 10_000, 10_000, 10_000],
  clients: {
    example: ['Example Corp', [10, 10, 20, 10, 10, 40], [['big it', [[0, 10], [1, 10], [2, 20], [3, 10], [4, 10], [5, 20]]], ['newcomer', [[5, 20]]]]],
    'example bank': ['Example Bank NA', [0, 0, 0, 0, 0, 5], [['big it', [[5, 5]]]]],
    'example candles': ['Example Candles', [9, 9, 9, 9, 9, 9], [['big it', [[0, 9]]]]],
  },
  vendors: { 'big it': ['Big IT Ltd', [100, 100, 200, 100, 100, 50]], newcomer: ['Newcomer LLC', [0, 0, 0, 0, 0, 20]] },
};
test('vendors: who files to place people at a client, as a share of all filings', async () => {
  const r = await run(vendorStaffing(async () => staffing), unexpected).result;
  assert.deepEqual(r.series[0].points.map((p) => p.value), [10, 10, 10, 10, 10]);
  assert.equal(r.signals[0].raw_value, 45);
  assert.equal(r.signals[0].timestamp.slice(0, 10), '2026-03-31');
  assert.deepEqual(r.evidence.map((e) => e.title), [
    'Big IT: visa filings for 65 IT roles at Example, Apr 2025 to Mar 2026',
    'Newcomer: visa filings for 20 IT roles at Example, Apr 2025 to Mar 2026; no earlier ones under this name since Oct 2024']);
});
test('vendors: the largest are pointed out, a new one as new', async () => {
  const r = await run(vendorStaffing(async () => staffing), unexpected).result;
  assert.match(r.evidence[0].highlight!, /^Probably working here already/);
  assert.match(r.evidence[1].highlight!, /^It looks new here/);
});
test('vendors: a rival is read from the other side', async () => {
  const r = await run(vendorStaffing(async () => staffing), unexpected, entity('Big IT'), { target_type: 'competitor' }).result;
  assert.equal(r.signals[0].raw_value, 50);
  assert.match(r.evidence[0].title, /^Big IT: visa filings for 60 IT roles at Example, /);
  await assert.rejects(run(vendorStaffing(async () => staffing), unexpected, entity('Nobody')).result, code('no_results'));
  await assert.rejects(run(vendorStaffing(async () => staffing), unexpected, entity(), { target_type: 'sector' }).result, code('not_applicable'));
});
test('vendors: known under another spelling is not called new, and several namesakes are not added up', async () => {
  const known: StaffingData = { ...staffing, clients: { ...staffing.clients, 'example holdings trustees': ['Example Holdings Trustees', [0, 5, 0, 0, 0, 0], [['newcomer us', [[1, 5]]]]] } };
  const r = await run(vendorStaffing(async () => known), unexpected).result;
  assert.ok(r.evidence.every((e) => !/no earlier/.test(e.title)));
  assert.equal(vendorKeyOf('Insight', ['insight global', 'insight technologies']), null);
  assert.equal(vendorKeyOf('Insight', ['insight', 'insight global']), 'insight');
  assert.equal(vendorKeyOf('Cognizant', ['cognizant technology solutions', 'cognition']), 'cognizant technology solutions');
});
test('vendors: names match across spellings, never across companies', () => {
  assert.deepEqual(['The Boeing Company', 'JPMorgan Chase & Co.', 'Nike, Inc.', 'Example Corp through Big IT', 'L’Oréal USA', 'JPMORGAN CHASE BANK, NATIONAL ASSOCIATION', 'Bank of America', 'Bank of America NA', 'Amazon.com Services LLC', 'CVS Health (Remote Work Location)', 'Remote Location'].map(staffingKey), ['boeing', 'jpmorgan chase', 'nike', 'example', 'loreal', 'jpmorgan chase bank', 'bank of america', 'bank of america', 'amazon services', 'cvs health', '']);
  assert.deepEqual(keysOf('JPMorgan', ['jp morgan', 'j p morgan chase', 'jpmorgan chase bank', 'jpm']), ['jp morgan', 'j p morgan chase', 'jpmorgan chase bank']);
  assert.deepEqual(keysOf('Hewlett Packard', ['hewlett packard', 'hewlett packard enterprise']), ['hewlett packard']);
  assert.deepEqual(keysOf('Accenture', ['accenture', 'accenture bank of america']), ['accenture']);
  assert.deepEqual(['INFOSYS LIMITED', 'The Capital Group Companies, Inc.', 'UST Global Inc', 'JPMorgan Chase Bank, National Association', 'Citibank NA'].map(tidy), ['Infosys', 'The Capital Group Companies', 'UST Global', 'JPMorgan Chase Bank', 'Citibank']);
  assert.deepEqual(keysOf('Target', ['target', 'target technology services', 'target labs', 'retarget']), ['target', 'target technology services']);
});
test('vendors: the shipped data is complete and holds company names only', async () => {
  const d = await loadStaffing();
  const n = d.quarters.length;
  assert.ok(n >= 13 && d.totals.length === n && d.totals.every((t) => t > 1000), d.totals.join());
  assert.ok(Object.values(d.clients).every((c) => c[1].length === n) && Object.values(d.vendors).every((v) => v[1].length === n));
  assert.ok(Object.keys(d.clients).length > 1000);
  assert.ok(!/@|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/.test(JSON.stringify(d)), 'an email address or phone number');
  assert.ok(!Object.keys(d.clients).some((k) => /residence|beneficiar|home (address|office|work)|telecommut|telework|^remote|^office address|^employee$|residential address/.test(k)), 'somebody\'s home');
  for (const k of ['nike', 'jpmorgan chase', 'microsoft']) assert.equal(staffingKey(d.clients[k][0]), k);
});

test('universities and hospitals are found under the names they are registered with', () => {
  for (const [name, registered] of [
    ['Stanford University', 'THE LELAND STANFORD JUNIOR UNIVERSITY'], ['Harvard University', 'PRESIDENT AND FELLOWS OF HARVARD COLLEGE'],
    ['Harvard University', 'HARVARD COLLEGE PRESIDENT & FELLOWS OF'], ['University of Michigan', 'REGENTS OF THE UNIVERSITY OF MICHIGAN'],
    ['University of Pennsylvania', 'TRUSTEES OF THE UNIVERSITY OF PENNSYLVANIA, THE'], ['Columbia University', 'THE TRUSTEES OF COLUMBIA UNIVERSITY IN THE CITY OF NEW YORK'],
    ['Cleveland Clinic', 'CLEVELAND CLINIC LERNER COLLEGE OF MEDICINE OF CASE WESTERN RESERVE UNIVERSITY'],
  ]) assert.ok(isRecipient(name, registered), registered);
  assert.ok(!isRecipient('Columbia University', 'GOVERNMENT OF THE DISTRICT OF COLUMBIA'));
  assert.ok(!isRecipient('Cleveland Clinic', "CLEVELAND CHILDREN'S CLINIC PLLC"));
});
