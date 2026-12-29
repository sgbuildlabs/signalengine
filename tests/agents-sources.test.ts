import assert from 'node:assert/strict';
import { newsQuestion, parallelHeadlines, withoutSite } from '@/lib/agents/parallel';
import { afterEach, beforeEach, test } from 'node:test';
import { edgar, marginSeries, mergeTags, toQuarters, yearOnYear } from '@/lib/agents/edgar';
import { isRecipient } from '@/lib/agents/usaspending';
import { displayName, findWikipediaTitle, matchCompany, resolveEntity } from '@/lib/agents/entity';
import { fedreg, isAboutTopic } from '@/lib/agents/fedreg';
import { fred, parseFredCsv } from '@/lib/agents/fred';
import { gdelt } from '@/lib/agents/gdelt';
import { gdeltQuery, headlinesUrl, pickHeadlines } from '@/lib/agents/headlines';
import { github, orgCandidates } from '@/lib/agents/github';
import { hackernews, monthWindows } from '@/lib/agents/hackernews';
import { outcomeOf, runAgents } from '@/lib/agents';
import { ALLOWED_HOSTS, createHttpClient } from '@/lib/agents/http';
import { createMemoryCache, createMemoryLimiter } from '@/lib/agents/http-memory';
import { reddit } from '@/lib/agents/reddit';
import { type Agent, aboutTarget, countWindows, coreName, nameTokens, trailingWindows } from '@/lib/agents/shared';
import { wikimedia } from '@/lib/agents/wikimedia';
import { SOURCE_IDS } from '@/lib/catalog/sources';
import type { AgentResult, Mission, ResolvedEntity } from '@/lib/types/contracts';
import tickers from './fixtures/company_tickers.json';
import { concept, DAY, entity, fakeHttp, iso, mission, NOW, pageviews, type Reply, submissions, TODAY, wikiPage } from './fixtures/builders';

const ENV = ['SEC_USER_AGENT', 'FRED_API_KEY', 'BLS_API_KEY', 'CENSUS_API_KEY', 'GITHUB_TOKEN', 'REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET'] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
beforeEach(() => { for (const k of ENV) delete process.env[k]; });
afterEach(() => { for (const k of ENV) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });

function run(agent: Agent, handler: (url: URL, init: RequestInit) => Reply, e: ResolvedEntity = entity(), m: Partial<Mission> = {}) {
  const net = fakeHttp(handler);
  return { ...net, result: agent({ entity: e, mission: mission(m), now: NOW, http: net.http }) };
}
const theme = { target_type: 'offering' } as const;
const NASTY = 'A&B "x" OR y:/../?q=1#f ../../etc';

// ---------- Shared ----------
test('windows are consecutive, equal, newest first and stop before today', () => {
  const w = trailingWindows(TODAY, 14, 8);
  assert.equal(w.length, 9);
  assert.equal(w[0].end, TODAY);
  for (let i = 0; i < w.length; i++) {
    assert.equal(w[i].end - w[i].start, 14 * DAY);
    if (i) assert.equal(w[i].end, w[i - 1].start);
  }
});

test('countWindows keeps the unbroken recent run and fails when too little is left', async () => {
  const w = trailingWindows(TODAY, 7, 8);
  const failAt = (n: number) => countWindows(w, async (_, i) => { if (i >= n) throw new Error('x'); return i; }, 2);
  const some = await failAt(6);
  assert.deepEqual(some.counts, [0, 1, 2, 3, 4, 5]);
  assert.ok(some.issue);
  await assert.rejects(failAt(3));
  await assert.rejects(failAt(0));
});

// ---------- Entity ----------
test('company matching: exact names, share classes, tickers, and no guessing', () => {
  const rows = Object.values(tickers);
  const cik = (t: string) => matchCompany(t, rows)?.cik ?? null;
  assert.equal(cik('Apple'), '0000320193');
  assert.equal(cik('apple inc'), '0000320193');
  assert.equal(cik('Amazon.com'), '0001018724');
  assert.equal(cik('Amazon'), '0001018724');
  assert.equal(matchCompany('Alphabet', rows)?.ticker, 'GOOGL');
  assert.equal(cik('JPMorgan'), '0000019617');
  assert.equal(cik('Ford'), '0000037996');
  assert.equal(cik('AT&T'), '0000732717');
  assert.equal(cik('AAPL'), '0000320193');
  assert.equal(cik('BRK.B'), '0001067983');
  assert.equal(cik('aapl'), null);
  assert.equal(cik('American'), null);
  assert.equal(cik('App'), null);
  assert.equal(cik('Northwind Retail'), null);
  assert.equal(cik('!!'), null);
  assert.equal(matchCompany('Apple', []), null);
});

test('a company name wins over another company\'s ticker unless the ticker is marked', () => {
  const rows = [{ cik_str: 47217, ticker: 'HPQ', title: 'HP INC' }, { cik_str: 46765, ticker: 'HP', title: 'Helmerich & Payne, Inc.' }];
  assert.equal(matchCompany('HP', rows)?.ticker, 'HPQ');
  assert.equal(matchCompany('HP', rows)?.byTicker, false);
  assert.equal(matchCompany('$HP', rows)?.ticker, 'HP');
  assert.equal(matchCompany('HPQ', rows)?.ticker, 'HPQ');
});

test('a one-word partial match is not trusted for a small company', () => {
  const filler = Array.from({ length: 1600 }, (_, i) => ({ cik_str: i + 1, ticker: `Z${i}`, title: `Filler${i} Inc` }));
  const rows = [...filler, { cik_str: 9999, ticker: 'CRVS', title: 'Corvus Pharmaceuticals, Inc.' }];
  assert.equal(matchCompany('Corvus', rows), null);
  assert.equal(matchCompany('Corvus Pharmaceuticals', rows)?.ticker, 'CRVS');
});

test('names are compared without legal suffixes and shown the way people write them', () => {
  assert.deepEqual(nameTokens('The Coca-Cola Company'), ['coca', 'cola']);
  assert.deepEqual(nameTokens('BANK OF AMERICA CORP /DE/'), ['bank', 'of', 'america']);
  assert.equal(displayName('MICROSOFT CORP'), 'Microsoft');
  assert.equal(displayName('AT&T INC.'), 'AT&T');
  assert.equal(displayName('AMAZON COM INC'), 'Amazon');
});

test('wikipedia: a company name never becomes the fruit or a disambiguation page', async () => {
  const net = fakeHttp((u) => (u.searchParams.get('titles')
    ? wikiPage('Apple', 'Fruit that grows on a tree')
    : { query: { pages: [
      { ns: 0, title: 'Apple (disambiguation)', index: 1, pageprops: { disambiguation: '' } },
      { ns: 0, title: 'Apple Music', index: 2, pageprops: { 'wikibase-shortdesc': 'Music streaming service' } },
      { ns: 0, title: 'Apple Inc.', index: 3, pageprops: { 'wikibase-shortdesc': 'American multinational technology company' } }] } }));
  assert.equal(await findWikipediaTitle('Apple', 'client', net.http), 'Apple Inc.');
});

test('wikipedia: themes take exact pages only; section redirects and near misses are refused', async () => {
  const theme = (direct: unknown, search: unknown) =>
    findWikipediaTitle('Data engineering', 'capability', fakeHttp((u) => (u.searchParams.get('titles') ? direct : search)).http);
  const missing = { query: { pages: [{ title: 'Data engineering', ns: 0, missing: true }] } };
  assert.equal(await theme(wikiPage('Data engineering', 'Software engineering approach'), {}), 'Data engineering');
  assert.equal(await theme({ query: { redirects: [{ from: 'Data engineering', to: 'Databases', tofragment: 'History' }], pages: [{ ns: 0, title: 'Databases' }] } }, {}), null);
  assert.equal(await theme(missing, { batchcomplete: true }), null);
  assert.equal(await theme(missing, wikiPage('Data engineering in Norway', 'x', { index: 1 })), null);
});

test('wikipedia: the target cannot add titles or reach another namespace', async () => {
  const net = fakeHttp(() => ({ batchcomplete: true }));
  await findWikipediaTitle('Foo|User:Bar#x', 'sector', net.http);
  assert.equal(net.calls[0].url.searchParams.get('titles'), 'Foo User Bar x');
  assert.equal(net.calls[0].url.hostname, 'en.wikipedia.org');
});

test('resolveEntity never throws, stays offline in demo mode, and keeps the typed key', async () => {
  const dead = fakeHttp(() => new TypeError('fetch failed'));
  assert.deepEqual(await resolveEntity({ target: '  Example   Corp ', targetType: 'client', mode: 'live', http: dead.http }),
    { key: 'example corp', name: 'Example Corp' }, 'no answer is not the same as no page');
  const demo = fakeHttp(() => ({}));
  assert.deepEqual(await resolveEntity({ target: 'Northwind Retail', targetType: 'client', mode: 'demo', http: demo.http }), { key: 'northwind retail', name: 'Northwind Retail' });
  assert.equal(demo.calls.length, 0);

  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const live = fakeHttp((u) => (u.hostname === 'www.sec.gov' ? tickers : wikiPage('Apple Inc.', 'Technology company')));
  const e = await resolveEntity({ target: 'AAPL', targetType: 'client', mode: 'live', http: live.http });
  assert.deepEqual(e, { key: 'aapl', name: 'Apple', typed: 'AAPL', cik: '0000320193', ticker: 'AAPL', legal_name: 'Apple Inc.', wikipedia_title: 'Apple Inc.', description: null });
  for (const c of live.calls) {
    const ua = (c.init.headers as Record<string, string>)['User-Agent'];
    assert.equal(ua, c.url.hostname.endsWith('sec.gov') ? 'test-agent contact@example.com' : 'SignalEngine/1.0 (+https://signalengine-five.vercel.app)');
  }
});

// ---------- EDGAR ----------
const QUARTERS = [['01-01', '03-31'], ['04-01', '06-30'], ['07-01', '09-30'], ['10-01', '12-31']];
type Row = [string, string, number, string];
const quarterRows = (from: number, to: string, value: (y: number, q: number) => number): Row[] => {
  const rows: Row[] = [];
  for (let y = from; ; y++) for (let q = 0; q < 4; q++) {
    const end = `${y}-${QUARTERS[q][1]}`;
    if (end > to) return rows;
    rows.push([`${y}-${QUARTERS[q][0]}`, end, value(y, q), `${end}x`]);
  }
};
const facts = (rows: Row[]) => rows.map(([start, end, val, filed]) => ({ start, end, val, filed }));

test('quarters come from discrete facts, year-to-date differences and full years; a difference takes both totals as they stood then', () => {
  const q = toQuarters(facts([
    ['2025-01-01', '2025-03-31', 90, '2025-05-01'], ['2025-01-01', '2025-03-31', 100, '2026-05-01'],
    ['2025-01-01', '2025-06-30', 210, '2025-08-01'], ['2025-01-01', '2025-09-30', 330, '2025-11-01'],
    ['2025-01-01', '2025-12-31', 480, '2026-02-01'],
  ]));
  assert.deepEqual(q.map((x) => [iso(x.start), iso(x.end), x.value]), [
    ['2025-01-01', '2025-03-31', 100], ['2025-04-01', '2025-06-30', 120], ['2025-07-01', '2025-09-30', 120], ['2025-10-01', '2025-12-31', 150]]);
  assert.deepEqual(toQuarters(facts([['2025-01-01', '2025-12-31', 480, '2026-02-01']])), []);
  assert.deepEqual(toQuarters([{ end: '2025-12-31', val: 1, filed: 'x' }, { start: 'bad', end: '2025-12-31', val: 1, filed: 'x' }]), []);
});

test('growth and margin skip meaningless bases and stop at a gap', () => {
  const rev = toQuarters(facts(quarterRows(2023, '2026-03-31', (y) => 100 * 1.1 ** (y - 2023))));
  assert.equal(yearOnYear(rev).length, 9);
  for (const p of yearOnYear(rev)) assert.ok(Math.abs(p.value - 10) < 1e-9);
  const holed = rev.filter((q) => iso(q.end) !== '2025-03-31');
  assert.equal(iso(yearOnYear(holed)[0].end), '2025-06-30');
  assert.deepEqual(yearOnYear(rev.map((q) => ({ ...q, value: 0 }))), []);
  assert.deepEqual(marginSeries(rev.map((q) => ({ ...q, value: 0 })), rev), []);
  assert.deepEqual(yearOnYear([]), []);
});

const secHandler = (over: Record<string, Reply> = {}) => (u: URL): Reply => {
  const tag = /us-gaap\/(\w+)\.json$/.exec(u.pathname)?.[1] ?? (u.pathname.startsWith('/submissions') ? 'submissions' : 'tickers');
  if (tag in over) return over[tag];
  if (u.pathname.endsWith('/index.json')) return { directory: { item: [{ name: 'ex991.htm' }] } };
  if (u.pathname.startsWith('/Archives/')) return new Response('<p>The company published its results today.</p>');
  if (tag === 'tickers') return tickers;
  if (tag === 'submissions') {
    return submissions([
      { form: '4', date: '2026-06-09' }, { form: '8-K', date: '2026-06-10', items: '7.01' }, { form: '8-K', date: '2026-06-09', items: '5.02,9.01' },
      { form: '8-K', date: '2026-05-20', items: '2.02' }, { form: '10-Q', date: '2026-05-01' }, { form: '8-K', date: '2026-04-20', items: '9.01' }, { form: '8-K', date: '2024-01-01' }]);
  }
  if (tag === 'SalesRevenueNet') return concept(tag, quarterRows(2015, '2018-06-30', () => 5));
  if (tag === 'Revenues') return concept(tag, quarterRows(2022, '2026-03-31', (y, q) => 1000 * 1.05 ** (y - 2022) * (y === 2026 ? 1.1 : 1) + q));
  if (tag === 'OperatingIncomeLoss') return concept(tag, quarterRows(2022, '2026-03-31', () => 120));
  return new Response('<Error>NoSuchKey</Error>', { status: 404 });
};
const listed = entity('Example Corp', { cik: '0000000001' });

test('EDGAR: three signals, native periods, links to filings', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const { result, calls } = run(edgar, secHandler(), listed);
  const r = await result;
  assert.equal(r.status, 'success', r.errors.join());
  const by = Object.fromEntries(r.signals.map((s) => [s.signal_type, s]));
  // 10 June is today and 2 of the last 30 complete days hold an 8-K.
  assert.equal(by.material_events.raw_value, 2);
  assert.equal(by.material_events.timestamp.slice(0, 10), '2026-06-09');
  assert.equal(by.material_events.window_days, 30);
  assert.ok(Math.abs(by.revenue_growth.raw_value - 15.5) < 0.1);
  assert.equal(by.revenue_growth.timestamp.slice(0, 10), '2026-03-31');
  assert.ok(by.operating_margin.raw_value > 8 && by.operating_margin.raw_value < 10);
  assert.ok(r.series.every((s) => s.points.length >= 8));
  assert.equal(r.evidence[0].url, 'https://www.sec.gov/Archives/edgar/data/1/000000000126000001/exm-1.htm');
  assert.match(r.evidence[1].title, /Leadership or board change \(8-K\)/);
  assert.deepEqual(r.evidence.map((e) => e.signal_types), [['material_events'], ['material_events', 'leadership_changes'], ['material_events'],
    ['revenue_growth', 'operating_margin', 'rd_intensity', 'overhead_ratio', 'restructuring_cost', 'debt_level', 'cash_level'], ['material_events'], ['revenue_growth'], ['operating_margin']]);
  const sales = r.evidence.find((e) => e.figure?.kind === 'sales')!.figure!;
  assert.ok(Math.abs(sales.change! - by.revenue_growth.raw_value) < 1e-9 && sales.end === '2026-03-31' && sales.period === 'quarter');
  // The biggest of the last four quarters, which here is the newest.
  assert.equal(sales.peak, sales.value);
  assert.ok(calls.every((c) => (c.init.headers as Record<string, string>)['User-Agent'].startsWith('test-agent')));
});

test('EDGAR: periods older than the listed filings are unknown, not zero', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const rows = Array.from({ length: 200 }, (_, i) => ({ form: '8-K', date: iso(TODAY - (i + 1) * DAY) }));
  const r = await run(edgar, secHandler({ submissions: submissions(rows, [{ name: 'more.json' }]) }), listed).result;
  const events = r.series.find((s) => s.signal_type === 'material_events')!;
  assert.deepEqual(events.points.map((p) => p.value), [30, 30, 30, 30, 30]);
});

test('EDGAR: the latest periodic report is kept when newer announcements would crowd it out', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const rows = [...Array.from({ length: 6 }, (_, i) => ({ form: '8-K', date: iso(TODAY - (i + 1) * DAY) })), { form: '10-Q', date: '2026-05-01' }, { form: '10-K', date: '2026-02-01' }];
  const r = await run(edgar, secHandler({ submissions: submissions(rows) }), listed).result;
  assert.equal(r.evidence.filter((e) => !e.figure).length, 5);
  assert.deepEqual(r.evidence.filter((e) => !e.figure && e.signal_types!.includes('revenue_growth')).map((e) => e.published_at), ['2026-05-01']);
});

test('EDGAR: months before a new registrant owed any 8-K are unknown, not zero', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const steady = (months: number) => [
    ...Array.from({ length: months * 3 }, (_, i) => ({ form: '8-K', date: iso(TODAY - (i * 10 + 1) * DAY) })),
    { form: 'S-1', date: iso(TODAY - 400 * DAY) }];
  const four = await run(edgar, secHandler({ submissions: submissions(steady(4)) }), listed).result;
  assert.ok(!four.signals.some((s) => s.signal_type === 'material_events'));
  assert.ok(four.errors.some((e) => /^incomplete: .*filing history/.test(e)));
  const seven = await run(edgar, secHandler({ submissions: submissions(steady(7)) }), listed).result;
  assert.deepEqual(new Set(seven.series.find((s) => s.signal_type === 'material_events')!.points.map((p) => p.value)), new Set([3]));
});

test('EDGAR: a change of revenue tag keeps growth and margin; tags that disagree are never mixed', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const value = (y: number, q: number) => 1000 * 1.1 ** (y - 2022) + q;
  const old = quarterRows(2021, '2025-12-31', value);
  const fresh: Row[] = [['2025-01-01', '2025-03-31', value(2025, 0), '2026-05-01'], ['2026-01-01', '2026-03-31', value(2026, 0), '2026-05-01']];
  const tag = 'RevenueFromContractWithCustomerExcludingAssessedTax';
  const r = await run(edgar, secHandler({ [tag]: concept(tag, old), Revenues: concept('Revenues', fresh) }), listed).result;
  assert.equal(r.status, 'success', r.errors.join());
  const growth = r.signals.find((s) => s.signal_type === 'revenue_growth')!;
  assert.ok(Math.abs(growth.raw_value - 10) < 0.1);
  assert.equal(r.series.find((s) => s.signal_type === 'revenue_growth')!.points.length, 12);
  assert.ok(r.signals.some((s) => s.signal_type === 'operating_margin'));

  const [a, b] = [toQuarters(facts(old)), toQuarters(facts(fresh))];
  assert.equal(mergeTags([a, [], b]).length, a.length + 1);
  assert.deepEqual(mergeTags([a.map((q) => ({ ...q, value: q.value * 1.05 })), b]), b);
  assert.deepEqual(mergeTags([a.slice(0, 4), b]), b);
  assert.deepEqual(mergeTags([[], []]), []);
});

test('EDGAR: missing figures or one failed call give a partial result; total failure throws', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const noIncome = await run(edgar, secHandler({ OperatingIncomeLoss: new Response('', { status: 404 }) }), listed).result;
  assert.equal(noIncome.status, 'partial');
  assert.deepEqual(noIncome.signals.map((s) => s.signal_type), ['material_events', 'leadership_changes', 'revenue_growth']);
  const noFilings = await run(edgar, secHandler({ submissions: { surprise: true } }), listed).result;
  assert.equal(noFilings.status, 'partial');
  assert.equal(noFilings.signals.length, 2);
  await assert.rejects(run(edgar, () => new TypeError('fetch failed'), listed).result);
});

test('EDGAR: not connected, not applicable, not listed', async () => {
  await assert.rejects(run(edgar, secHandler(), listed).result, /SEC_USER_AGENT/);
  await assert.rejects(run(edgar, secHandler(), entity('Banking'), { target_type: 'sector' }).result, { code: 'not_applicable' });
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  await assert.rejects(run(edgar, secHandler(), entity('Northwind Retail')).result, { code: 'not_listed' });
});

// ---------- GDELT ----------
test('GDELT: one question, headlines about the target only, each story once', async () => {
  const { result, calls } = run(gdelt, () => ({ articles: [
    { url: 'https://news.example/a', title: 'Example Corp opens a plant - News Example', seendate: '20260609T101500Z' },
    { url: 'https://other.example/b', title: 'Example Corp opens a plant', seendate: '20260609T111500Z' },
    { url: 'https://other.example/c', title: 'Markets close higher' }, { url: 'javascript:alert(1)', title: 'Example Corp bad link' }] }));
  const r = await result;
  assert.equal(r.status, 'success', r.errors.join());
  assert.deepEqual(r.evidence.map((e) => [e.url, e.title, e.published_at]), [['https://news.example/a', 'Example Corp opens a plant', '2026-06-09T10:15:00.000Z']]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.searchParams.get('query'), 'Example sourcelang:english');
});

test('GDELT: refusals and empty replies are told apart', async () => {
  const text = (body: string, status = 200) => run(gdelt, () => new Response(body, { status })).result;
  await assert.rejects(text('Please limit requests to one every 5 seconds or contact us.'), { kind: 'rate_limited' });
  await assert.rejects(text('Please limit requests to one every 5 seconds.', 429), { kind: 'rate_limited' });
  await assert.rejects(text('The specified phrase is too short.'), { code: 'too_short' });
  await assert.rejects(text('One or more of your keywords contained an illegal character.'), { kind: 'schema' });
  await assert.rejects(run(gdelt, () => ({})).result, { code: 'no_results' });
  await assert.rejects(run(gdelt, () => ({ articles: [{ url: 'https://news.example/a', title: 'Markets close higher' }] })).result, { code: 'no_results' });
});

test('GDELT: queries carry no operators', () => {
  assert.equal(gdeltQuery('Accenture'), 'Accenture');
  assert.equal(gdeltQuery('Cloud migration'), '"Cloud migration"');
  assert.equal(gdeltQuery('F-16'), '"F-16"');
  assert.equal(gdeltQuery('OR'), '"OR"');
  assert.equal(gdeltQuery('foo" domain:evil.com (x) -y'), '"foo domain evil com x y"');
  assert.equal(gdeltQuery('X'), null);
  assert.equal(headlinesUrl('X'), null);
});

// ---------- Parallel ----------
const story = (title: string, i: number) => ({ title, url: `https://news.example/${i}`, publish_date: '2026-06-09', excerpts: [''] });
const asked = (c: { init: RequestInit }) => JSON.parse(String(c.init.body)) as { mode: string; advanced_settings: { max_results: number; source_policy: { after_date: string } } };
const NEWS_DAY = Date.UTC(2026, 5, 10);
const inWeek = (init: RequestInit) => asked({ init }).advanced_settings.source_policy.after_date === '2026-06-03';
const withKey = async (body: () => Promise<void>) => { process.env.PARALLEL_API_KEY = 'secret-key'; try { await body(); } finally { delete process.env.PARALLEL_API_KEY; } };
const titles = async (name: string, company: boolean, net: ReturnType<typeof fakeHttp>) => (await parallelHeadlines(name, company, net.http, undefined, undefined, NEWS_DAY))!.map((h) => h.title);

test('Parallel: the week is asked for first and the month only when that gives too little, the key only in the header', async () => {
  const net = fakeHttp((_, init) => ({ results: inWeek(init) ? [story('Example profit falls', 1), story('Markets close', 2)] : [story('Example shoe lands', 3), story('Example opens a plant', 6), story('Example profit falls', 1)] }));
  assert.equal(await parallelHeadlines('Example', true, net.http), null, 'no key, no request');
  assert.equal(net.calls.length, 0);
  await withKey(async () => {
    const found = (await parallelHeadlines('Example Corp', true, net.http, undefined, undefined, NEWS_DAY))!;
    assert.deepEqual(found.map((h) => h.title).sort(), ['Example opens a plant', 'Example profit falls']);
    assert.match(found[0].date!, /^2026-06-09/);
    assert.deepEqual(net.calls.map((c) => [inWeek(c.init), asked(c).mode, asked(c).advanced_settings.max_results]), [[true, 'fast', 10], [false, 'fast', 10]]);
    assert.ok(net.calls.every((c) => !(c.url.href + String(c.init.body)).includes('secret-key') && new Headers(c.init.headers).get('x-api-key') === 'secret-key'));
    const enough = fakeHttp(() => ({ results: Array.from({ length: 10 }, (_, i) => story(`Example ${['cuts jobs', 'opens plant', 'names chair', 'sues rival', 'buys startup'][i % 5]} ${i}`, i)) }));
    assert.equal((await titles('Example', true, enough)).length, 5);
    assert.equal(enough.calls.length, 1);
  });
});
test('Parallel: a refusal is reported, but a failed second request keeps the first', () => withKey(async () => {
  const refuse = (status: number) => parallelHeadlines('Example', true, fakeHttp(() => new Response('{}', { status })).http);
  await assert.rejects(refuse(429), { kind: 'rate_limited' });
  await assert.rejects(refuse(401), { status: 401 });
  await assert.rejects(refuse(402), { status: 402 }, 'the credit is used up');
  assert.deepEqual(await titles('Example', true, fakeHttp((_, init) => (inWeek(init) ? { results: [story('Example profit falls', 1)] } : new Response('{}', { status: 500 })))), ['Example profit falls']);
}));
test('shopping offers are not company news, but mergers and results are', () => {
  const keep = ['Example nears $2 billion deal for rival', 'Example Black Friday sales beat forecasts', 'Example stock is 40% off its high', 'Example cuts prices'];
  const drop = ['Example Office 2019 is on sale for only $19.97', '18 best Example Boxing Day deals: save up to 40%', 'Example promo codes for June', 'Get $50 off Example shoes'];
  assert.deepEqual(pickHeadlines([...keep, ...drop].map((title, i) => ({ title, url: `https://news.example/${i}` })), 'Example', true).map((h) => h.title).sort(), keep.sort());
});
test('Parallel: names stay names in the query', () => {
  const first = (name: string, company = true) => newsQuestion(name, company)?.search_queries[0] ?? null;
  assert.equal(first('AT&T Inc.'), 'AT&T company news');
  assert.equal(first('foo" OR (bar)'), 'foo OR bar company news');
  assert.equal(first('Robotics', false), 'Robotics industry news');
  assert.equal(first('X'), null);
  assert.ok(newsQuestion('a'.repeat(200), true)!.search_queries.every((q) => q.length <= 200), 'the service allows 200 characters');
});
test("Parallel: the site's own name is not part of the headline", () => {
  assert.equal(withoutSite('Example expands its AI push — CX Today', 'https://cxtoday.com/a'), 'Example expands its AI push');
  assert.equal(withoutSite('Example says users buy more · Infercline', 'https://www.infercline.com/a'), 'Example says users buy more');
  for (const kept of ['Example cuts 900 jobs — union objects', 'Example nears deal - sources']) assert.equal(withoutSite(kept, 'https://news.example/a'), kept);
});
test('Parallel: pages without a date, a title or a recent date are not news', () => withKey(async () => {
  const page = (title: string | null, publish_date: string | null, i: number) => ({ title, publish_date, url: `https://news.example/${i}` });
  assert.deepEqual(await titles('Example', true, fakeHttp(() => ({ results: [page('Example cuts 900 jobs', null, 1), page(null, '2026-06-09', 2), page('Example sues rival', '2024-01-01', 3), page('Example opens a plant', '2026-06-08', 4)] }))), ['Example opens a plant']);
}));

// ---------- FRED ----------
const months = (n: number) => Array.from({ length: n }, (_, i) => iso(Date.UTC(2026, 4 - n + i, 1)));
const fredCsv = (id: string): string => `observation_date,${id}\n${months(20).map((d, i) => `${d},${i === 5 ? '.' : 100 + i}`).join('\n')}\n`;

test('FRED: two monthly indicators, gaps ignored, no key needed', async () => {
  const { result, calls } = run(fred, (u) => new Response(fredCsv(u.searchParams.get('id')!)));
  const r = await result;
  assert.equal(r.status, 'success', r.errors.join());
  const by = Object.fromEntries(r.signals.map((s, i) => [s.signal_type, { s, points: r.series[i].points }]));
  assert.equal(by.industrial_output.s.raw_value, 119);
  assert.equal(by.industrial_output.s.timestamp.slice(0, 10), '2026-04-30');
  assert.equal(by.industrial_output.points.length, 12);
  assert.deepEqual(calls.map((c) => c.url.searchParams.get('id')).sort(), ['INDPRO', 'JTS540099JOL']);
  assert.equal(r.evidence[0].url, 'https://fred.stlouisfed.org/series/INDPRO');
  assert.deepEqual(r.evidence.map((e) => e.signal_types), [['industrial_output'], ['services_job_openings']]);
});

test('FRED: tolerates the older header, refuses a web page, survives one bad series', async () => {
  assert.deepEqual(parseFredCsv('DATE,INDPRO\r\n2026-01-01,101.5\r\n2026-02-01,.\r\nbad,1\r\n', 'INDPRO'), [{ day: Date.parse('2026-01-01'), value: 101.5 }]);
  assert.throws(() => parseFredCsv('<html>Maintenance</html>', 'INDPRO'), { kind: 'schema' });
  assert.throws(() => parseFredCsv('', 'INDPRO'), { kind: 'schema' });
  const r = await run(fred, (u) => new Response(u.searchParams.get('id') === 'INDPRO' ? '<html>' : fredCsv(u.searchParams.get('id')!))).result;
  assert.equal(r.status, 'partial');
  assert.equal(r.signals.length, 1);
  await assert.rejects(run(fred, () => new Response('<html>')).result);
});

test('FRED: with a key the official service is used, and the key never reaches a message', async () => {
  process.env.FRED_API_KEY = 'secret-key';
  const rows = (id: string) => fredCsv(id).trim().split('\n').slice(1).map((l) => l.split(',')).map(([date, value]) => ({ date, value }));
  const { result, calls } = run(fred, (u) => ({ observations: rows(u.searchParams.get('series_id')!) }));
  const r = await result;
  assert.equal(r.status, 'success', r.errors.join());
  assert.deepEqual(r.signals.map((x) => x.raw_value), [119, 119]);
  assert.ok(calls.every((c) => c.url.hostname === 'api.stlouisfed.org' && c.url.searchParams.get('api_key') === 'secret-key'));
  assert.doesNotMatch(JSON.stringify(r), /secret-key/);
  await assert.rejects(run(fred, () => new Response('{}', { status: 400 })).result, (e: Error) => !/secret-key/.test(e.message));
});

test('FRED: without a key a silent server is asked once per series', async () => {
  const { result, calls } = run(fred, () => new TypeError('fetch failed'));
  await assert.rejects(result);
  assert.equal(calls.length, 2);
});

// ---------- Wikimedia ----------
const wikiEntity = entity('Example Corp', { wikipedia_title: 'AT&T / Example' });
test('Wikimedia: daily average per window, late feed tolerated, title encoded as one path segment', async () => {
  // Yesterday has not been published yet; one quiet day is absent.
  const { result, calls } = run(wikimedia, () => pageviews(190, (ago) => (ago === 1 || ago === 20 ? null : ago <= 15 ? 200 : 100)), wikiEntity);
  const r = await result;
  assert.equal(r.status, 'success');
  assert.equal(r.signals[0].raw_value, 200);
  assert.equal(r.signals[0].timestamp.slice(0, 10), '2026-06-08');
  assert.equal(r.series[0].points.length, 12);
  assert.equal(r.series[0].points[11].value, 1300 / 14);
  assert.equal(calls[0].url.pathname.split('/')[9], 'AT%26T_%2F_Example');
  assert.ok(calls[0].url.pathname.endsWith('/20260609'));
});

test('Wikimedia: a feed that stopped counts as zero recent views; new pages and unknown pages have no reading', async () => {
  const stopped = await run(wikimedia, () => pageviews(190, (ago) => (ago < 40 ? null : 100)), wikiEntity).result;
  assert.equal(stopped.signals[0].raw_value, 0);
  await assert.rejects(run(wikimedia, () => pageviews(30, () => 5), wikiEntity).result, { code: 'no_results' });
  await assert.rejects(run(wikimedia, () => new Response('', { status: 404 }), wikiEntity).result, { code: 'no_results' });
  await assert.rejects(run(wikimedia, () => ({ batchcomplete: true })).result, { code: 'no_page' });
});

// ---------- Hacker News ----------
test('Hacker News: quoted phrase, counts per window, hiring by month', async () => {
  const { result, calls } = run(hackernews, (u) => {
    const [from] = u.searchParams.get('numericFilters')!.match(/\d+/g)!.map(Number);
    const current = from * 1000 >= Date.parse('2026-05-08');
    return u.searchParams.get('tags') === 'comment' ? { nbHits: current ? 9 : 4, hits: [] }
      : { nbHits: from * 1000 >= TODAY - 14 * DAY ? 12 : 3, hits: u.searchParams.get('hitsPerPage') === '5' ? [{ objectID: '42', title: 'Example Corp opens its API', url: 'https://x.example', created_at: '2026-06-08T10:00:00Z', points: 88 }] : [] };
  });
  const r = await result;
  assert.equal(r.status, 'success', r.errors.join());
  assert.deepEqual(r.signals.map((s) => [s.signal_type, s.raw_value]), [['community_discussion', 12], ['hiring_mentions', 9]]);
  assert.deepEqual(r.series[0].points.map((p) => p.value), Array(8).fill(3));
  assert.equal(r.evidence[0].url, 'https://news.ycombinator.com/item?id=42');
  assert.equal(calls[0].url.searchParams.get('query'), '"Example Corp"');
  assert.equal(calls.length, 18);
  assert.deepEqual(r.evidence[0].signal_types, ['community_discussion']);
  // Each link repeats the search and period behind its own number.
  const links = r.signals.map((s) => Object.fromEntries(new URL(s.source_url!).searchParams));
  const secs = (d: string) => String(Date.parse(d) / 1000);
  assert.deepEqual(links, [
    { q: '"Example Corp"', type: 'story', dateRange: 'custom', dateStart: secs('2026-05-27'), dateEnd: secs('2026-06-10') },
    { q: '"Example Corp" hiring', type: 'comment', dateRange: 'custom', dateStart: secs('2026-05-08'), dateEnd: secs('2026-06-08') }]);
});

test('Hacker News: month windows touch, end by today, and each holds exactly one first-weekday thread', () => {
  for (const [day, end] of [['2026-08-03', '2026-07-08'], ['2026-11-02', '2026-10-08'], ['2026-03-02', '2026-02-08'], ['2026-06-10', '2026-06-08'], ['2026-06-08', '2026-06-08'], ['2026-01-05', '2025-12-08'], ['2028-02-29', '2028-02-08']]) {
    const w = monthWindows(Date.parse(day), 8);
    assert.equal(iso(w[0].end), end);
    for (let i = 0; i < w.length; i++) {
      if (i) assert.equal(w[i].end, w[i - 1].start, day);
      let threads = 0;
      for (let d = w[i].start; d < w[i].end; d += DAY) {
        const [date, weekday] = [new Date(d).getUTCDate(), new Date(d).getUTCDay()];
        if ((date === 1 && weekday >= 1 && weekday <= 5) || (weekday === 1 && (date === 2 || date === 3))) threads++;
      }
      assert.equal(threads, 1, `${day} window ${i}`);
    }
  }
});

test('Hacker News: silence everywhere is no data; a quiet current period is a real zero', async () => {
  const silent = await run(hackernews, () => ({ nbHits: 0, hits: [] })).result;
  assert.equal(silent.status, 'no_data');
  assert.equal(silent.signals.length, 0);
  const quiet = await run(hackernews, (u) => ({ nbHits: u.searchParams.get('hitsPerPage') === '5' ? 0 : 6, hits: [] })).result;
  assert.equal(quiet.signals[0].raw_value, 0);
});

// ---------- Relevance ----------
test('a text is about the target only when it names it', () => {
  const about = (name: string, text: string, company = true) => aboutTarget(name, company, [text])[0];
  assert.ok(about('Boeing', 'Airworthiness Directives; The Boeing Company Airplanes'));
  assert.ok(about('AT&T', "AT&T's application") && about('Yahoo!', 'Yahoo! Inc.') && about('Bank of America', 'BANK OF\nAMERICA, N.A.'));
  assert.ok(!about('Ford', 'Medford Airport') && !about('Nike', 'Nikename'));
  assert.ok(!about('Microsoft', 'Attendees may join via Microsoft Teams.') && about('Microsoft', 'Microsoft Corp. petition, discussed over Microsoft Teams'));
  assert.ok(!about('Zoom', 'will hold a public meeting via Zoom. The purpose') && about('Zoom', 'Zoom Communications; consent order'));
  assert.ok(!about('Visa', 'changes to the visa waiver program') && about('visa', 'Visa Inc. settlement'));
  assert.ok(about('semiconductors', 'imports of semiconductor articles', false) && about('data center', 'large Data Centers', false));
  for (const [name, text] of [['Nike Inc', 'Nike, Inc.; Consent Order'], ['The Boeing Company', 'Boeing Model 757'], ['Microsoft Corp', 'Microsoft Corporation; Petition'], ['Yahoo!', 'Yahoo Inc. order'],
    ['McDonald\u2019s', "McDonald's Corp. petition"], ['Procter and Gamble', 'The Procter & Gamble Co.'], ['Coca-Cola', 'Coca Cola Co.'], ['JPMorgan Chase & Co.', 'JPMorgan Chase Bank'], ['3M', '3M Company']]) assert.ok(about(name, text), name);
  for (const [name, text] of [['batteries', 'Lithium Battery Safety'], ['emerging technology', 'Emerging Technologies'], ['zero-trust', 'Zero Trust Architecture'], ['Microsoft Teams', 'Use of Microsoft Teams in Agencies'], ['business', 'Small Business Programs'], ['AI', 'Uses of AI']]) assert.ok(about(name, text, false), name);
  // A name that is also an everyday word needs more than a capital letter.
  assert.deepEqual(aboutTarget('Visa', true, ['Visa Waiver Program', 'fees for a visa', 'Visa Inc.; settlement']), [false, false, true]);
  assert.deepEqual(aboutTarget('Boeing', true, ['Boeing Airplanes', 'other']), [true, false]);
  assert.deepEqual(aboutTarget('!!', true, ['x']), [false]);
  assert.equal(coreName('The Boeing Company'), 'Boeing');
  assert.ok(about('artificial intelligence', 'Use of Artificial Intelligence', false));
});

// ---------- Federal Register ----------
const doc = (title: string, abstract: string | null = null) => ({ document_number: title, title, abstract, type: 'Proposed Rule', html_url: 'https://www.federalregister.gov/documents/x', publication_date: '2026-06-01' });
test('Federal Register: counts and cites only documents about the target', async () => {
  const { result, calls } = run(fedreg, (u) => (u.searchParams.get('conditions[publication_date][lte]') === '2026-06-09'
    ? { count: 4, results: [doc('Advisory Committee on Reactor Safeguards', 'Join by phone.'), doc('Example Corp; consent order'), doc('Petition for exemption', 'Example Corp asks for relief.'), doc('Removal of Reporting Requirements')] }
    : { count: 1, results: [doc('Example Corp airplanes')] }));
  const r = await result;
  assert.equal(r.status, 'success');
  assert.equal(r.signals[0].raw_value, 2);
  assert.deepEqual(r.series[0].points.map((p) => p.value), Array(8).fill(1));
  assert.deepEqual(r.evidence.map((e) => e.title), ['Proposed Rule: Example Corp; consent order', 'Proposed Rule: Petition for exemption']);
  const p = calls[0].url.searchParams;
  assert.deepEqual([p.get('conditions[term]'), p.get('conditions[publication_date][gte]'), p.get('conditions[publication_date][lte]')], ['"Example"', '2026-05-27', '2026-06-09']);
});

test('Federal Register: passing mentions are no reading, and a cut-off list is said to be partial', async () => {
  const passing = await run(fedreg, () => ({ count: 1, results: [doc('Unrelated notice')] })).result;
  assert.deepEqual([passing.status, passing.signals.length, passing.evidence.length], ['no_data', 0, 0]);
  assert.equal((await run(fedreg, () => ({ count: 0 })).result).status, 'no_data');
  assert.equal((await run(fedreg, () => ({ count: 1200, results: [doc('Example Corp')] })).result).status, 'partial');
});

test('Federal Register: dates ahead come first, and only for rules about the subject', async () => {
  const rule = (title: string, over: Record<string, unknown>, abstract: string | null = null) => ({ ...doc(title, abstract), ...over });
  const { result, calls } = run(fedreg, (u) => {
    const p = u.searchParams;
    if (p.has('conditions[comment_date][gte]')) {
      return { count: 3, results: [
        rule('Drone Safety Labels', { comments_close_on: '2026-07-14', agency_names: ['Transportation Department', 'Federal Aviation Administration'] }, 'Drones are common. The agency proposes labels for small drones. More text.'),
        rule('Oil Platform Systems', { comments_close_on: '2026-06-20' }, 'This rule proposes new checks. It answers a report on "Drone Risks" regarding drone risks at sea.'),
        rule('Labels for Toys', { comments_close_on: '2026-06-25' }, 'One drone is mentioned.')] };
    }
    if (p.has('conditions[effective_date][gte]')) return { count: 1, results: [rule('Final Drone Rule', { type: 'Rule', effective_on: '2026-07-01' })] };
    return { count: 2, results: [doc('Drone Notice', 'This notice announces a drone test site.'), doc('Drone Committee; meeting')] };
  }, entity('Drones'), theme);
  const r = await result;
  assert.deepEqual(r.evidence.map((e) => e.title), ['Takes effect July 1, 2026: Final Drone Rule', 'Comments close July 14, 2026: Drone Safety Labels', 'Proposed Rule: Drone Notice']);
  assert.deepEqual(r.evidence.map((e) => e.record?.due), [{ what: 'takes_effect', date: '2026-07-01' }, { what: 'comments_close', date: '2026-07-14' }, undefined]);
  assert.deepEqual(r.evidence[1].record!.words, ['The agency proposes labels for small drones.']);
  assert.deepEqual(r.evidence[1].record!.names, [{ name: 'Federal Aviation Administration' }, { name: 'Transportation Department' }]);
  assert.equal(calls.length, 11);
  // Losing the dates costs only the dates.
  const partial = await run(fedreg, (u) => (u.searchParams.has('conditions[type][]') ? { count: 'many' } : { count: 1, results: [doc('Drone Notice')] }), entity('Drones'), theme).result;
  assert.deepEqual([partial.status, partial.evidence.length], ['partial', 1]);
});
test('Federal Register: an agency that carries the subject in its name does not make a document about it', () => {
  assert.equal(isAboutTopic('Cybersecurity', 'Information Collection by the Cybersecurity and Infrastructure Security Agency', null), false);
  assert.equal(isAboutTopic('Renewable energy', 'Meeting of the Office of Renewable Energy', null), false);
  assert.equal(isAboutTopic('Cybersecurity', 'Cybersecurity Labeling for Internet of Things', null), true);
  assert.equal(isAboutTopic('Retail', 'Self-Regulatory Organizations; Retail Order Rule', null), false);
});

// ---------- GitHub ----------
const repos = (n: number, incomplete = false) => ({ total_count: n, incomplete_results: incomplete, items: [{ full_name: 'a/b', html_url: 'https://github.com/a/b', description: null, created_at: '2026-06-01T00:00:00Z' }] });
test('GitHub: five requests without a token, nine with one', async () => {
  const anon = run(github, () => repos(5), undefined, theme);
  const r = await anon.result;
  assert.equal(r.status, 'success');
  assert.equal(anon.calls.length, 5);
  assert.equal(r.series[0].points.length, 4);
  assert.equal(anon.waits.length, 0);
  assert.equal(anon.calls[0].url.searchParams.get('q'), '"Example Corp" created:2026-05-27..2026-06-09');
  assert.equal((anon.calls[0].init.headers as Record<string, string>).Authorization, undefined);
  // Strangers' projects are counted, never linked one by one.
  assert.equal(r.evidence.length, 1);
  assert.match(r.evidence[0].url, /^https:\/\/github\.com\/search\?/);
  process.env.GITHUB_TOKEN = 'test-token';
  const authed = run(github, () => repos(5), undefined, theme);
  await authed.result;
  assert.equal(authed.calls.length, 9);
  assert.equal((authed.calls[0].init.headers as Record<string, string>).Authorization, 'Bearer test-token');
});

test('GitHub: a company is read only from its own verified account', async () => {
  assert.deepEqual(orgCandidates('Nike, Inc.'), ['nike', 'nike-inc', 'nikeinc', 'nikehq']);
  assert.deepEqual(orgCandidates('Bank of America').slice(0, 2), ['bankofamerica', 'bank-of-america']);
  assert.deepEqual(orgCandidates('!!'), []);
  const orgs: Record<string, unknown> = {
    nike: { login: 'nike', name: 'Nike', is_verified: false }, 'nike-inc': { login: 'Nike-Inc', name: 'Nike, Inc.', is_verified: true },
    delta: { login: 'delta', name: 'Delta Faucets', is_verified: true },
  };
  const net = (u: URL) => (u.pathname.startsWith('/orgs/') ? orgs[u.pathname.slice(6)] ?? new Response('{}', { status: 404 }) : repos(5));
  const good = run(github, net, entity('Nike'));
  const r = await good.result;
  assert.equal(r.status, 'success');
  assert.equal(r.evidence[0].url, 'https://github.com/a/b');
  const searches = good.calls.filter((c) => c.url.pathname === '/search/repositories');
  assert.equal(searches.length, 5);
  assert.ok(searches.every((c) => c.url.searchParams.get('q')!.startsWith('org:Nike-Inc created:')));
  // Accounts may use the short or the long form of the name.
  const other: Record<string, unknown> = { cisco: { login: 'cisco', name: 'Cisco Systems', is_verified: true }, ibm: { login: 'ibm', name: 'International Business Machines', is_verified: true } };
  for (const name of ['Cisco', 'Cisco Systems', 'IBM']) assert.equal((await run(github, (u) => (u.pathname.startsWith('/orgs/') ? other[u.pathname.slice(6)] ?? new Response('{}', { status: 404 }) : repos(5)), entity(name)).result).status, 'success', name);
  // "No such account" is remembered.
  const twice = fakeHttp(net);
  const ask = () => github({ entity: entity('Northwind'), mission: mission(), now: NOW, http: twice.http });
  await assert.rejects(ask());
  const before = twice.calls.length;
  await assert.rejects(ask(), { code: 'no_account' });
  assert.equal(twice.calls.length, before);
  for (const name of ['Delta', 'Northwind']) {
    const none = run(github, net, entity(name));
    await assert.rejects(none.result, { code: 'no_account' });
    assert.ok(none.calls.every((c) => c.url.pathname.startsWith('/orgs/')));
  }
  await assert.rejects(run(github, () => new Response('{}', { status: 500 }), entity('Nike')).result, { kind: 'http' });
});

test('GitHub: without a token two runs fit in a minute; a third gives up instead of holding the readout', async () => {
  let clock = 0;
  const now = () => clock;
  const http = createHttpClient({
    cache: createMemoryCache(now), limiter: createMemoryLimiter(now), now, fetch: async () => Response.json(repos(5)),
    sleep: async (ms) => { clock += ms; },
  });
  const at = (ms: number) => { clock = ms; return github({ entity: entity(`Corp ${ms}`), mission: mission(theme), now: NOW, http }); };
  assert.equal((await at(0)).status, 'success');
  assert.equal((await at(12_000)).status, 'success');
  await assert.rejects(at(24_000), { kind: 'rate_limited' });
  assert.equal((await at(90_000)).status, 'success');
});

test('GitHub: truncated searches and a limit part-way are partial; an early limit is rate limited', async () => {
  assert.equal((await run(github, () => repos(5, true), undefined, theme).result).status, 'partial');
  const limited = () => new Response('', { status: 429, headers: { 'retry-after': '900' } });
  let n = 0;
  process.env.GITHUB_TOKEN = 'test-token';
  const late = await run(github, () => (++n > 7 ? limited() : repos(n)), undefined, theme).result;
  assert.equal(late.status, 'partial');
  assert.ok(late.series[0].points.length >= 4 && late.series[0].points.length < 8);
  await assert.rejects(run(github, limited, undefined, theme).result, { kind: 'rate_limited' });
});

// ---------- Reddit ----------
test('Reddit: needs credentials, never caches the token, and shortens windows for very busy topics', async () => {
  await assert.rejects(run(reddit, () => ({})).result, { code: 'not_connected' });
  process.env.REDDIT_CLIENT_ID = 'id';
  process.env.REDDIT_CLIENT_SECRET = 'secret';
  const post = (i: number, ago: number) => ({ kind: 't3', data: { id: `p${i}`, title: `Post ${i}`, permalink: `/r/x/comments/p${i}/`, created_utc: (TODAY - ago * DAY) / 1000 - 60, score: i } });
  const listing = (pageOf: (after: string | null) => unknown) => (u: URL): Reply => (u.hostname === 'www.reddit.com' ? { access_token: 't', expires_in: 3600 } : pageOf(u.searchParams.get('after')));

  const calm = run(reddit, listing(() => ({ data: { after: null, children: [post(1, 1), post(2, 3), post(3, 20)] } })));
  const r = await calm.result;
  assert.equal(r.signals[0].raw_value, 2);
  assert.equal(r.signals[0].window_days, 14);
  assert.equal(r.evidence[0].url, 'https://www.reddit.com/r/x/comments/p2/');
  assert.equal(calm.calls[0].init.method, 'POST');

  // Five full pages that reach back 20 days only: two-day windows.
  const busy = await run(reddit, listing((after) => {
    const page = Number(after ?? 0);
    return { data: { after: String(page + 1), children: Array.from({ length: 100 }, (_, i) => post(page * 100 + i, page * 4 + i / 25)) } };
  })).result;
  assert.equal(busy.signals[0].window_days, 2);
  assert.deepEqual(new Set(busy.series[0].points.map((p) => p.value)), new Set([50]));
});

test('Reddit: a list that stops near the search cap is not read as complete history', async () => {
  process.env.REDDIT_CLIENT_ID = 'id';
  process.env.REDDIT_CLIENT_SECRET = 'secret';
  // Five posts a day, but the search ends after 250 of them.
  const r = await run(reddit, (u) => {
    if (u.hostname === 'www.reddit.com') return { access_token: 't' };
    const page = Number(u.searchParams.get('after') ?? 0);
    const children = Array.from({ length: page === 2 ? 50 : 100 }, (_, i) => page * 100 + i)
      .map((n) => ({ data: { id: `p${n}`, title: `Post ${n}`, permalink: `/r/x/${n}/`, created_utc: (TODAY - (n / 5) * DAY) / 1000 - 60 } }));
    return { data: { after: page === 2 ? null : String(page + 1), children } };
  }, entity(), { horizon_days: 30 }).result;
  assert.equal(r.signals[0].window_days, 5);
  assert.deepEqual([r.signals[0].raw_value, ...r.series[0].points.map((p) => p.value)], Array(9).fill(25));
});

// ---------- Everything together ----------
test('a hostile target changes neither host nor path of any request', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const net = fakeHttp(() => new Response('{}', { status: 400 }));
  await runAgents({ entity: entity(NASTY), mission: mission({ target: NASTY, ...theme }), now: NOW, mode: 'live', snapshot: 0, http: net.http });
  const seen = new Set(net.calls.map((c) => c.url.hostname + c.url.pathname));
  // A host counts from the day the client may call it.
  assert.deepEqual([...seen].sort(), [
    'api.github.com/search/repositories', 'api.grants.gov/v1/api/search2', 'api.usaspending.gov/api/v2/search/spending_by_award/',
    'api.usaspending.gov/api/v2/search/spending_by_category/awarding_subagency/', 'api.usaspending.gov/api/v2/search/spending_by_category/recipient/',
    'efts.sec.gov/LATEST/search-index', 'en.wikipedia.org/w/api.php', 'fred.stlouisfed.org/graph/fredgraph.csv',
    'www.federalregister.gov/api/v1/documents.json'].filter((path) => ALLOWED_HOSTS.has(path.split('/')[0])));
  const gh = net.calls.find((c) => c.url.hostname === 'api.github.com')!.url.searchParams;
  assert.equal((gh.get('q')!.match(/"/g) ?? []).length, 2);
  // As a company, the name also becomes a path: only letters, digits and hyphens may get there.
  const asCompany = fakeHttp(() => new Response('{}', { status: 404 }));
  await runAgents({ entity: entity(NASTY), mission: mission({ target: NASTY }), now: NOW, mode: 'live', snapshot: 0, http: asCompany.http });
  assert.ok(asCompany.calls.some((c) => c.url.hostname + c.url.pathname === 'www.sec.gov/files/company_tickers.json'));
  const asked = fakeHttp(() => new Response('{}', { status: 404 }));
  await github({ entity: entity(NASTY), mission: mission({ target: NASTY }), now: NOW, http: asked.http }).catch(() => undefined);
  const lookups = asked.calls.filter((c) => c.url.hostname === 'api.github.com');
  assert.ok(lookups.length > 0 && lookups.every((c) => /^\/orgs\/[a-z0-9-]+$/.test(c.url.pathname) && !c.url.search));
});

test('runAgents: failures stay contained, order is fixed, finished sources are not repeated', async () => {
  const net = fakeHttp((u) => {
    if (u.hostname === 'www.federalregister.gov') return { count: 1, results: [doc('Example Corp')] };
    if (u.hostname === 'api.github.com') return { unexpected: true };
    return new TypeError('fetch failed');
  });
  const started: string[] = [];
  const reported: string[] = [];
  const done: AgentResult = { agent: 'FRED', status: 'success', signals: [], series: [], evidence: [], errors: [], records_examined: 1, records_returned: 0 };
  const rs = await runAgents({
    entity: entity(), mission: mission(theme), now: NOW, mode: 'live', snapshot: 0, http: net.http, done: [done],
    onStart: (s) => { started.push(s); }, onResult: async (r) => { reported.push(r.agent); },
  });
  assert.deepEqual(rs.map((r) => r.agent), SOURCE_IDS);
  assert.equal(rs[2], done);
  assert.ok(!started.includes('FRED') && !reported.includes('FRED') && reported.length === SOURCE_IDS.length - 1);
  const by = Object.fromEntries(rs.map((r) => [r.agent, r]));
  assert.deepEqual([by.EDGAR.status, by.GDELT.status, by.WIKIMEDIA.status, by.FEDREG.status, by.GITHUB.status, by.REDDIT.status],
    ['skipped', 'skipped', 'failed', 'success', 'failed', 'skipped']);
  // What never helps a company brief is not asked for one.
  const forCompany = Object.fromEntries((await runAgents({ entity: entity(), mission: mission(), now: NOW, mode: 'live', snapshot: 0, http: net.http })).map((r) => [r.agent, r]));
  assert.deepEqual(['EDGAR', 'GDELT', 'HACKERNEWS', 'FEDREG', 'GITHUB'].map((id) => forCompany[id].status), ['failed', 'skipped', 'skipped', 'skipped', 'skipped']);
  assert.match(outcomeOf(forCompany.EDGAR).message!, /^Not connected yet/);
  assert.match(outcomeOf({ ...by.GITHUB, status: 'rate_limited', errors: ['rate_limited: x'] }).message!, /limited how often/);
  assert.equal(outcomeOf(by.FEDREG).message, null);
  for (const r of rs) assert.doesNotMatch(outcomeOf(r).message ?? '', /https?:|SEC_USER|REDDIT_|\bat \/|undefined/);
});

test('runAgents: callback errors reach the caller', async () => {
  process.env.SIGNAL_DEMO_DELAY = '0';
  await assert.rejects(runAgents({ entity: entity(), mission: mission(), now: NOW, mode: 'demo', snapshot: 0, onResult: () => { throw new Error('checkpoint failed'); } }), /checkpoint failed/);
});

test('contracts of a namesake are not the company\'s own', () => {
  assert.equal(isRecipient('Zoom', 'ZOOM GROUP INC', 'Zoom Communications, Inc.'), false);
  assert.equal(isRecipient('Zoom', 'ZOOM INC.', 'Zoom Communications, Inc.'), false);
  assert.equal(isRecipient('Zoom', 'ZOOM COMMUNICATIONS, INC.', 'Zoom Communications, Inc.'), true);
  assert.equal(isRecipient('Boeing', 'THE BOEING COMPANY', 'BOEING CO'), true);
  assert.equal(isRecipient('Dell', 'DELL FEDERAL SYSTEMS L.P.', 'Dell Technologies Inc.'), true);
});
test('initials a small company trades under are not taken for it', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({ cik_str: i + 1, ticker: `T${i}`, title: `Filler ${i} Corp` }));
  rows.push({ cik_str: 9001, ticker: 'BCGX', title: 'Binah Capital Group, Inc.' });
  assert.equal(matchCompany('BCGX', rows), null);
  assert.equal(matchCompany('$BCGX', rows)?.title, 'Binah Capital Group, Inc.');
  assert.equal(matchCompany('$NOPE', rows), null);
});

test('EDGAR: a signed merger is an item until a later filing says it closed, and any other agreement is none', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const signed = async (text: string, later: Array<{ form: string; date: string; items?: string }> = []) => {
    const base = secHandler({ submissions: submissions([...later, { form: '8-K', date: '2026-05-20', items: '1.01' }, { form: '10-Q', date: '2026-05-01' }]) });
    const { result } = run(edgar, (u) => (u.pathname.startsWith('/Archives/') && !u.pathname.endsWith('/index.json') ? new Response(`<p>Item 1.01 Entry into a Material Definitive Agreement.</p><p>${text}</p><p>Item 9.01 Exhibits.</p>`) : base(u)), listed);
    return (await result).evidence.filter((e) => e.event === '1.01').map((e) => e.quote);
  };
  const merger = 'On May 18, 2026, the Company entered into an Agreement and Plan of Merger with Birch Energy, Inc. and Cedar Merger Sub, LLC.';
  assert.deepEqual(await signed(merger), [merger]);
  assert.deepEqual(await signed('On May 18, 2026, the Company entered into a credit agreement with Birch Bank for $300 million.'), []);
  assert.deepEqual(await signed(merger, [{ form: '8-K', date: '2026-06-05', items: '2.01' }]), []);
});
