import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { edgar, factsInReport, yearPair } from '@/lib/agents/edgar';
import { displayName, isMisspelling, matchCompany, matchMisspelled, recordName, resolveEntity } from '@/lib/agents/entity';
import { itemQuote } from '@/lib/agents/filing-text';
import { industryOfDescription, industryOfName } from '@/lib/agents/industries';
import { keysOf, type StaffingData, vendorStaffing } from '@/lib/agents/lca';
import { output } from '@/lib/agents/shared';
import { wikimedia } from '@/lib/agents/wikimedia';
import { executeRun } from '@/lib/pipeline/execute';
import type { EntityMemory, TargetType } from '@/lib/types/contracts';
import { entity, fakeHttp, mission, NOW, pageviews, submissions } from './fixtures/builders';
import { LISTED } from './fixtures/listed-names';

const saved = process.env.SEC_USER_AGENT;
beforeEach(() => { process.env.SEC_USER_AGENT = 'test-agent contact@example.com'; });
afterEach(() => { if (saved === undefined) delete process.env.SEC_USER_AGENT; else process.env.SEC_USER_AGENT = saved; });

// ---------- A small copy of the two lists a name is checked against ----------
const named: Record<number, [string, string]> = {
  2: ['MSFT', 'MICROSOFT CORP'], 5: ['META', 'Meta Platforms, Inc.'], 12: ['JPM', 'JPMORGAN CHASE & CO'], 20: ['GE', 'GENERAL ELECTRIC CO'], 24: ['HD', 'HOME DEPOT, INC.'], 25: ['AMD', 'ADVANCED MICRO DEVICES INC'],
  60: ['MRK', 'Merck & Co., Inc.'], 130: ['GM', 'General Motors Co'], 200: ['DAL', 'DELTA AIR LINES, INC.'], 210: ['F', 'FORD MOTOR CO'], 250: ['CMG', 'CHIPOTLE MEXICAN GRILL INC'],
  1700: ['MTA', 'Meta Something Corp'], 1701: ['DLA', 'Delta Apparel Inc'], 1702: ['HOMB', 'Home Bancshares Inc'], 1703: ['ADV', 'Advanced Widgets Inc'],
};
const rows = Array.from({ length: 1800 }, (_, i) => ({ cik_str: i + 1, ticker: named[i]?.[0] ?? `Q${i}`, title: named[i]?.[1] ?? `Zq${i} Inc` }));
const ticker = (t: string) => matchCompany(t, rows)?.ticker ?? null;

interface Fake { desc?: string; text?: string; disambiguation?: true }
const PAGES: Record<string, Fake> = {
  Microsoft: { desc: 'American technology company', text: 'Microsoft Corporation is an American technology conglomerate headquartered in Redmond, Washington.' },
  'Meta Platforms': { desc: 'American technology conglomerate', text: 'Meta Platforms, Inc. (doing business as Meta) is an American multinational technology company.' },
  'Meta (academic company)': { desc: 'Canadian company', text: 'Meta was a Canadian artificial intelligence company that analysed papers.' },
  Meta: { disambiguation: true },
  'Delta Air Lines': { desc: 'American airline', text: 'Delta Air Lines, Inc. is a major airline in the United States headquartered in Atlanta.' },
  'Delta (company)': { desc: 'Dutch cable operator', text: 'DELTA is a cable operator in the Netherlands, providing television.' },
  Delta: { disambiguation: true },
  'Ford Motor Company': { desc: 'American automobile manufacturer', text: 'The Ford Motor Company is an American multinational automobile manufacturer.' },
  Ford: { disambiguation: true },
  'Chipotle Mexican Grill': { desc: 'American restaurant chain', text: 'Chipotle Mexican Grill, Inc. is an American chain of fast casual restaurants.' },
  'JPMorgan Chase': { desc: 'American bank', text: 'JPMorgan Chase & Co. is an American multinational finance corporation.' },
  'General Electric': { desc: 'American conglomerate', text: 'General Electric Company (GE) was an American multinational conglomerate headquartered in Boston.' },
  'GE Vernova': { desc: 'American energy company', text: 'GE Vernova Inc. is an energy equipment manufacturing company.' },
  'GE Aerospace': { desc: 'American aircraft engine company', text: 'General Electric Company, doing business as GE Aerospace, is an American aircraft engine supplier.' },
  'Solid-state battery': { desc: 'type of battery', text: 'A solid-state battery is an electrical battery that uses a solid electrolyte.' },
  Mercury: { disambiguation: true },
  'Mercury Records': { desc: 'American record label company', text: 'Mercury Records was an American record label.' },
  'Jane Roe': { desc: 'American teacher (born 1985)', text: 'Jane Roe (born 1985) is an American teacher.' },
  IKEA: { desc: 'Swedish furniture company', text: 'IKEA is a multinational conglomerate that sells ready-to-assemble furniture.' },
};
const REDIRECTS: Record<string, string> = {
  Microsft: 'Microsoft', 'Microsoft Corp': 'Microsoft', 'Delta Air Lines, Inc.': 'Delta Air Lines', 'Meta Platforms, Inc.': 'Meta Platforms', 'Ford Motor Co': 'Ford Motor Company',
  Chipotle: 'Chipotle Mexican Grill', JPMorgan: 'JPMorgan Chase', 'General Electric Co': 'General Electric', GE: 'General Electric', Ikea: 'IKEA',
};
const shown = (title: string, index?: number) => {
  const p = PAGES[title];
  return p ? { ns: 0, title, index, extract: p.text, pageprops: p.disambiguation ? { disambiguation: '' } : { 'wikibase-shortdesc': p.desc! } } : { ns: 0, title, missing: true };
};
function wikipedia(u: URL): unknown {
  const titles = u.searchParams.get('titles')?.split('|');
  if (!titles) {
    const word = u.searchParams.get('gsrsearch')!.replace(/ company$|"/g, '').toLowerCase().replaceAll('-', ' ').replace(/ies$/, '');
    // Worst first, so that nothing passes just by being on top.
    return { query: { pages: Object.keys(PAGES).filter((t) => `${t} ${PAGES[t].text}`.toLowerCase().replaceAll('-', ' ').includes(word)).sort((a, b) => a.length - b.length).map((t, i) => shown(t, i + 1)) } };
  }
  const first = (t: string) => t[0].toUpperCase() + t.slice(1);
  return { query: {
    normalized: titles.filter((t) => t !== first(t)).map((t) => ({ from: t, to: first(t) })),
    redirects: titles.map(first).filter((t) => REDIRECTS[t]).map((t) => ({ from: t, to: REDIRECTS[t] })),
    pages: [...new Set(titles.map(first).map((t) => REDIRECTS[t] ?? t))].map((t) => shown(t)),
  } };
}
const world = (u: URL): unknown => (u.hostname === 'www.sec.gov' ? { ...rows } : u.hostname === 'en.wikipedia.org' ? wikipedia(u) : new Response('', { status: 404 }));
const resolved = async (target: string, targetType: TargetType = 'client', handler: (u: URL) => unknown = world) => {
  const net = fakeHttp(handler);
  return { ...await resolveEntity({ target, targetType, mode: 'live', http: net.http }), asked: net.calls.filter((c) => c.url.hostname === 'en.wikipedia.org').length };
};

// ---------- Which company ----------
test('a plain word reaches the giant it stands for, and generic words reach nobody', () => {
  assert.equal(ticker('Meta'), 'META');
  assert.equal(ticker('Delta'), 'DAL');
  assert.equal(ticker('Home'), null);
  assert.equal(ticker('Advanced'), null);
  assert.equal(ticker('General'), null);
});
test('one slip in a well-known name is seen, a different name is not', () => {
  assert.ok(isMisspelling('microsft', 'MICROSOFT CORP'));
  assert.ok(isMisspelling('Mircosoft', 'Microsoft'));
  assert.ok(!isMisspelling('Costar', 'Costco'));
  assert.ok(!isMisspelling('Microsoft', 'MICROSOFT CORP'), 'the same name is no slip');
  assert.ok(!isMisspelling('Visa', 'Vista'));
  assert.equal(matchMisspelled('Mircosoft', rows)?.ticker, 'MSFT');
  assert.equal(matchMisspelled('Generall', rows), null, 'one word is not enough for General Electric or General Motors');
});
test('registered names are shown without shouting', () => {
  assert.deepEqual(['DELTA AIR LINES, INC.', 'CVS HEALTH CORP', 'BANK OF AMERICA CORP /DE/', 'TOYOTA MOTOR CORP/', 'COCA COLA CO', 'HP INC', '3M CO', 'GAP INC'].map(displayName),
    ['Delta Air Lines', 'CVS Health', 'Bank of America', 'Toyota Motor', 'Coca Cola', 'HP', '3M', 'Gap']);
});

// ---------- One organisation, one name ----------
test('the name shown is the company that was matched, as people write it', async () => {
  const names = async (t: string) => { const e = await resolved(t); return [e.name, e.typed, e.ticker, e.wikipedia_title]; };
  assert.deepEqual(await names('Delta'), ['Delta Air Lines', 'Delta', 'DAL', 'Delta Air Lines']);
  assert.deepEqual(await names('Meta'), ['Meta', undefined, 'META', 'Meta Platforms']);
  assert.deepEqual(await names('Meta Platforms'), ['Meta', undefined, 'META', 'Meta Platforms']);
  assert.deepEqual(await names('microsft'), ['Microsoft', 'microsft', 'MSFT', 'Microsoft']);
  assert.deepEqual(await names('Mircosoft'), ['Microsoft', 'Mircosoft', 'MSFT', 'Microsoft']);
  assert.deepEqual(await names('Ford'), ['Ford', undefined, 'F', 'Ford Motor Company']);
  assert.deepEqual(await names('$F'), ['Ford', '$F', 'F', 'Ford Motor Company']);
  assert.deepEqual(await names('chipotle'), ['Chipotle', undefined, 'CMG', 'Chipotle Mexican Grill']);
  assert.deepEqual(await names('JPMorgan'), ['JPMorgan', undefined, 'JPM', 'JPMorgan Chase']);
  assert.deepEqual(await names('General Motors'), ['General Motors', undefined, 'GM', null]);
  assert.deepEqual(await names('ikea'), ['IKEA', undefined, undefined, 'IKEA']);
  assert.equal((await resolved('microsft')).key, 'microsft', 'memory stays with what was typed');
});
test('a page about somebody else is never used for a listed company', async () => {
  const e = await resolved('Delta');
  assert.match(e.description!, /^Delta Air Lines/);
  const without = await resolved('Delta', 'client', (u) => {
    const reply = world(u) as { query?: { redirects?: unknown[]; pages?: Array<{ title: string }> } };
    if (u.hostname === 'en.wikipedia.org') { reply.query!.pages = reply.query!.pages!.filter((p) => p.title !== 'Delta Air Lines'); }
    return reply;
  });
  assert.deepEqual([without.ticker, without.wikipedia_title, without.description], ['DAL', null, undefined]);
});
test('a company that files today is not described by what it used to be', async () => {
  const e = await resolved('GE');
  assert.deepEqual([e.name, e.wikipedia_title], ['GE', 'GE Aerospace']);
  assert.match(e.description!, /doing business as GE Aerospace, is an American/);
  const old = await resolved('GE', 'client', (u) => (u.searchParams.has('gsrsearch') ? { batchcomplete: true } : world(u)));
  assert.deepEqual([old.wikipedia_title, old.description], ['General Electric', null]);
});
test('page and introduction come in one request', async () => {
  assert.equal((await resolved('Microsoft')).asked, 1);
  assert.equal((await resolved('Delta')).asked, 1);
});
test('a busy Wikipedia is asked once more, and silence is not "no such page"', async () => {
  let n = 0;
  const e = await resolved('Microsoft', 'client', (u) => (u.hostname === 'en.wikipedia.org' && n++ === 0 ? { error: { code: 'cirrussearch-too-busy-error' } } : world(u)));
  assert.equal(e.wikipedia_title, 'Microsoft');
  const silent = await resolved('Microsoft', 'client', (u) => (u.hostname === 'en.wikipedia.org' ? new Response('', { status: 503 }) : world(u)));
  assert.equal(silent.asked, 2);
  assert.equal(silent.name, 'Microsoft');
  assert.equal(silent.wikipedia_title, undefined);
  assert.equal((await resolved('Qwerty Uiop')).wikipedia_title, null);
});
test('a company is not taken for a subject while the list of companies cannot be read', async () => {
  const goal = { query: { pages: [{ ns: 0, title: 'Target', extract: 'A target is something people aim at.', pageprops: { 'wikibase-shortdesc': 'Thing to aim at' } }] } };
  const target = (list: unknown) => resolved('Target', 'client', (u) => (u.hostname === 'www.sec.gov' ? list : u.searchParams.has('titles') ? goal : { batchcomplete: true }));
  assert.equal((await target(new Response('', { status: 503 }))).is_topic, undefined);
  assert.equal((await target({ ...rows })).is_topic, true);
});
test('a known absence is not looked up again', async () => {
  const net = fakeHttp(world);
  await assert.rejects(wikimedia({ entity: entity('Qwerty', { wikipedia_title: null }), mission: mission(), now: NOW, http: net.http }), /no_page|no confident/);
  assert.equal(net.calls.length, 0);
});
test('a page found later in the run still describes the target', async () => {
  let down = true;
  const net = fakeHttp((u) => {
    if (u.hostname === 'en.wikipedia.org') return down ? new Response('', { status: 503 }) : wikipedia(u);
    if (u.hostname === 'wikimedia.org') return pageviews(210, () => 100);
    return world(u);
  });
  const memory: EntityMemory = { beliefs: {}, weights: {}, hypotheses: [], forecasts: [], prior_run: null, run_count: 0 };
  const record = await executeRun({
    runId: 'r', mission: mission({ target: 'Microsoft' }), evidenceMode: 'live', storageMode: 'ephemeral', memory, now: NOW, http: net.http,
    // The first source to start means the first lookup is over.
    emit: (e) => { if (e.phase === 'fetching') down = false; },
  });
  assert.equal(record.entity.wikipedia_title, 'Microsoft');
  assert.match(record.entity.description!, /^Microsoft Corporation is/);
});

// ---------- Searching by the right name ----------
test('records are searched by the name they use', () => {
  assert.equal(recordName(entity('GE', { legal_name: 'GENERAL ELECTRIC CO' })), 'General Electric');
  assert.equal(recordName(entity('Ford', { legal_name: 'FORD MOTOR CO' })), 'Ford');
  assert.equal(recordName(entity('Stripe')), 'Stripe');
});
test('staffing filings are read under the everyday and the registered name, each once', async () => {
  const client = (name: string, n: number): StaffingData['clients'][string] => [name, [n, n, n, n, n, n], [['big it', [[5, n]]]]];
  const data: StaffingData = {
    quarters: ['2025Q1', '2025Q2', '2025Q3', '2025Q4', '2026Q1', '2026Q2'], totals: [1e4, 1e4, 1e4, 1e4, 1e4, 1e4],
    clients: { ge: client('GE', 10), 'general electric': client('General Electric', 30), 'general mills': client('General Mills', 99) }, vendors: { 'big it': ['Big IT', [50, 50, 50, 50, 50, 50]] },
  };
  assert.deepEqual(keysOf('General Electric', Object.keys(data.clients)), ['general electric']);
  const r = await vendorStaffing(async () => data)({ entity: entity('GE', { legal_name: 'GENERAL ELECTRIC CO' }), mission: mission(), now: NOW, http: fakeHttp(() => ({})).http });
  assert.equal(r.signals[0].raw_value, 40);
});

// ---------- What a source says about itself ----------
test('nothing found because a source stopped answering is that failure, not "no data"', () => {
  const ctx = { entity: entity() };
  const of = (errors: string[]) => { const r = output(ctx, [], [], errors, 0); return [r.status, r.errors[0]]; };
  assert.deepEqual(of([]), ['no_data', 'no_results: nothing found']);
  assert.deepEqual(of(['incomplete: x']), ['no_data', 'incomplete: x']);
  assert.deepEqual(of(['incomplete: x', 'rate_limited: y']), ['rate_limited', 'rate_limited: y']);
  assert.deepEqual(of(['timeout: y']), ['failed', 'timeout: y']);
});

// ---------- Companies that report once a year ----------
const yearRows = (values: Array<[string, number]>) => values.map(([end, val]) => ({ start: `${Number(end.slice(0, 4)) - 1}-04-01`, end, val, filed: '2026-06-09', accn: 'a', form: '20-F' }));
const foreign = (concepts: Record<string, unknown>) => fakeHttp((u) => {
  if (u.pathname.startsWith('/submissions/')) return submissions([{ form: '20-F', date: '2026-06-09' }]);
  const reply = concepts[u.pathname.split('/').slice(-2).join('/').replace('.json', '')];
  return reply instanceof Response ? reply : reply ? { units: reply } : new Response('', { status: 404 });
}).http;
const yearly = (concepts: Record<string, unknown>) => edgar({ entity: entity('Example', { cik: '0000000001' }), mission: mission(), now: NOW, http: foreign(concepts) });
test('EDGAR: yearly figures come in any currency, under either set of rules, from the newest name used', async () => {
  const figures = async (c: Record<string, unknown>) => (await yearly(c)).evidence.flatMap((e) => (e.figure ? [[e.figure.kind, e.figure.value, e.figure.currency, e.figure.period]] : []));
  const now: Array<[string, number]> = [['2026-03-31', 50e9], ['2025-03-31', 45e9]];
  assert.deepEqual(await figures({ 'ifrs-full/Revenue': { JPY: yearRows(now) }, 'ifrs-full/ProfitLossFromOperatingActivities': { JPY: yearRows([['2026-03-31', 5e9], ['2025-03-31', 4e9]]) } }),
    [['sales', 50e9, 'JPY', 'year'], ['operating_profit', 5e9, 'JPY', 'year']]);
  assert.deepEqual(await figures({ 'ifrs-full/Revenue': { USD: yearRows([['2023-03-31', 1e9], ['2022-03-31', 1e9]]) }, 'ifrs-full/RevenueFromContractsWithCustomers': { USD: yearRows(now) } }), [['sales', 50e9, 'USD', 'year']]);
  // A convenience translation covers one year only, so it has nothing to compare with.
  assert.deepEqual(await figures({ 'us-gaap/Revenues': { CNY: yearRows(now), USD: yearRows([['2026-03-31', 7e9]]) } }), [['sales', 50e9, 'CNY', 'year']]);
});
test('EDGAR: why yearly figures are missing is on record', async () => {
  const errors = async (c: Record<string, unknown>) => (await yearly(c)).errors.join('\n');
  assert.match(await errors({}), /no yearly figure for sales/);
  assert.match(await errors({ 'ifrs-full/Revenue': { USD: yearRows([['2023-03-31', 1e9], ['2022-03-31', 1e9]]) } }), /newest yearly figure for sales ends 2023-03-31/);
  assert.match(await errors({ 'ifrs-full/Revenue': new Response('', { status: 403 }) }), /unavailable: data\.sec\.gov: HTTP 403/);
});

// ---------- Reading filings and descriptions ----------
test('an earlier filing told again is not the news', () => {
  const recap = 'On June 11, 2026, Example Company filed a Current Report on Form 8-K under which it announced that the Board had elected Jane Doe to the Board.';
  const news = 'On September 21, 2026, the Board appointed Jane Doe to its Audit Committee.';
  assert.equal(itemQuote(`Item 5.02 \n${recap}\n${news}\nSIGNATURES`, '5.02'), news);
  assert.equal(itemQuote(`Item 5.02 \n${recap}\nSIGNATURES`, '5.02'), null);
  const effective = 'As previously announced, John Smith retired as Chief Financial Officer on September 21, 2026.';
  assert.equal(itemQuote(`Item 5.02 \n${effective}\nSIGNATURES`, '5.02'), effective);
});
test('food, furniture and AI makers have an industry; services around food do not become factories', () => {
  assert.deepEqual(['Swiss multinational food and drink processing conglomerate', 'sells ready-to-assemble furniture', 'furniture manufacturer', 'American artificial intelligence company', 'a chain of fast food restaurants',
    'online food delivery company', 'food bank'].map(industryOfName), [31, 44, 31, 51, 72, null, 52]);
});

// ---------- Two firms, one word ----------
const Q = (pages: Record<string, Fake>, found: string[], extra: Array<[rank: number, ticker: string, title: string]> = []) => (u: URL): unknown => {
  const page = (t: string, index?: number) => (pages[t] ? { ns: 0, title: t, index, extract: pages[t].text, pageprops: pages[t].disambiguation ? { disambiguation: '' } : { 'wikibase-shortdesc': pages[t].desc! } } : { ns: 0, title: t, missing: true });
  if (u.hostname === 'www.sec.gov') return { ...rows.map((r, i) => { const x = extra.find(([rank]) => rank === i); return x ? { ...r, ticker: x[1], title: x[2] } : r; }) };
  if (u.hostname !== 'en.wikipedia.org') return new Response('', { status: 404 });
  const titles = u.searchParams.get('titles')?.split('|');
  return { query: { pages: titles ? titles.map((t) => page(t)) : found.map((t, i) => page(t, i + 1)) } };
};
test('figures and description always come from the same firm', async () => {
  const pages: Record<string, Fake> = {
    Vertex: { disambiguation: true }, 'Vertex Pharmaceuticals': { desc: 'American biopharmaceutical company', text: 'Vertex Pharmaceuticals Incorporated is an American biopharmaceutical company based in Boston.' },
    'Premier Inn': { desc: 'British hotel chain', text: 'Premier Inn is a British hotel chain and the largest hotel brand in the country.' },
  };
  const small = await resolved('Vertex', 'client', Q(pages, ['Vertex Pharmaceuticals'], [[210, 'VRTX', 'VERTEX PHARMACEUTICALS INC / MA'], [1210, 'VERX', 'Vertex, Inc.']]));
  assert.deepEqual([small.name, small.typed, small.wikipedia_title], ['Vertex, Inc.', 'Vertex', null]);
  const giant = await resolved('Vertex', 'client', Q(pages, ['Vertex Pharmaceuticals'], [[100, 'VRTX', 'VERTEX PHARMACEUTICALS INC / MA'], [1210, 'VERX', 'Vertex, Inc.']]));
  assert.deepEqual([giant.name, giant.typed, giant.ticker, giant.wikipedia_title], ['Vertex Pharmaceuticals', 'Vertex', 'VRTX', 'Vertex Pharmaceuticals']);
  const exact = await resolved('Vertex, Inc.', 'client', Q(pages, ['Vertex Pharmaceuticals'], [[100, 'VRTX', 'VERTEX PHARMACEUTICALS INC / MA'], [1210, 'VERX', 'Vertex, Inc.']]));
  assert.deepEqual([exact.ticker, exact.typed], ['VERX', undefined], 'the legal form was typed, so it is meant');
  const premier = await resolved('Premier', 'client', Q(pages, ['Premier Inn'], [[830, 'PINC', 'Premier, Inc.']]));
  assert.deepEqual([premier.ticker, premier.wikipedia_title], ['PINC', null]);
});
test('a name that exists, or is typed with its legal form, is not corrected into a big company', async () => {
  const emerson: Array<[number, string, string]> = [[219, 'EMR', 'EMERSON ELECTRIC CO']];
  assert.equal((await resolved('Emmerson', 'client', Q({ Emmerson: { disambiguation: true } }, [], emerson))).ticker, undefined);
  assert.equal((await resolved('Emmerson plc', 'client', Q({}, [], emerson))).ticker, undefined);
  assert.equal((await resolved('Emmerson', 'client', Q({}, [], emerson))).ticker, 'EMR', 'nobody else goes by it');
});
test('broadcasters, fashion houses and online services are organisations, and a regulation is not', async () => {
  const topic = async (name: string, desc: string, text: string) => (await resolved(name, 'client', Q({ [name]: { desc, text } }, []))).is_topic ?? false;
  assert.equal(await topic('CNN', 'American news channel', 'Cable News Network (CNN) is a multinational news channel.'), false);
  assert.equal(await topic('Chanel', 'French luxury house', 'Chanel is a French luxury fashion house founded in 1910.'), false);
  assert.equal(await topic('TikTok', 'Video app', 'TikTok is a social media and short-form online video service.'), false);
  assert.equal(await topic('GDPR', 'EU law', 'The General Data Protection Regulation is a European Union regulation on information privacy.'), true);
  assert.equal(await topic('Photosynthesis', 'Biological process', 'Photosynthesis is a system of biological processes by which plants convert light.'), true);
});

test('a giant listed under several share classes still counts once, and a tiny namesake does not change its name', () => {
  const rows = Array.from({ length: 9000 }, (_, i) => ({ cik_str: 100_000 + i, ticker: `T${i}`, title: `Firm${i} Inc` }));
  rows[5] = { cik_str: 1326801, ticker: 'META', title: 'Meta Platforms, Inc.' };
  rows[6276] = { cik_str: 1999111, ticker: 'MTTAF', title: 'Meta Critical Minerals Inc.' };
  rows[8268] = { cik_str: 1326801, ticker: 'METAM', title: 'Meta Platforms, Inc.' };
  assert.equal(matchCompany('Meta', rows)?.ticker, 'META');
});

test('yearly figures are read from the report itself: whole company only, in its own currency', () => {
  const context = (id: string, start: string, end: string, extra = '') => `<context id="${id}"><entity><identifier scheme="x">1</identifier>${extra}</entity><period><startDate>${start}</startDate>\n<endDate>${end}</endDate></period></context>`;
  const xml = `<xbrl>${context('now', '2025-04-01', '2026-03-31')}${context('then', '2024-04-01', '2025-03-31')}${context('cars', '2025-04-01', '2026-03-31', '<segment><x/></segment>')}
    <unit id="Y"><measure>iso4217:JPY</measure></unit>
    <ifrs-full:Revenue\n contextRef="cars" unitRef="Y">7</ifrs-full:Revenue><ifrs-full:Revenue\n contextRef="now"\n decimals="-6" unitRef="Y">50</ifrs-full:Revenue><ifrs-full:Revenue unitRef="Y" contextRef="then">40</ifrs-full:Revenue></xbrl>`;
  const pair = yearPair(factsInReport(xml, '2026-06-10')('Revenue').JPY);
  assert.deepEqual(pair, { value: 50, prior: 40, end: Date.parse('2026-03-31'), oneReport: true });
  assert.deepEqual(factsInReport(xml, '2026-06-10')('ProfitLoss'), {});
});

test('a plural is not a misspelling', () => {
  assert.equal(isMisspelling('Restaurants', 'Restaurant'), false);
  assert.equal(isMisspelling('microsft', 'Microsoft'), true);
});

test('a partial match gives way to the firm that goes by that name, and is only offered when nobody could say', async () => {
  const list = Array.from({ length: 1200 }, (_, i) => ({ cik_str: i + 1, ticker: `Q${i}`, title: `Zq${i} Inc` }));
  list[696] = { cik_str: 9001, ticker: 'TME', title: 'Tencent Music Entertainment Group' };
  const page = { query: { pages: [{ ns: 0, title: 'Tencent', extract: 'Tencent Holdings Ltd. is a Chinese multinational technology conglomerate.', pageprops: { 'wikibase-shortdesc': 'Chinese technology company' } }] } };
  const sec = (u: URL, wiki: unknown) => (u.hostname === 'www.sec.gov' ? { ...list } : wiki);
  const right = await resolved('Tencent', 'client', (u) => sec(u, page));
  assert.deepEqual([right.name, right.cik, right.wikipedia_title], ['Tencent', null, 'Tencent']);
  const unsure = await resolved('Tencent', 'client', (u) => sec(u, new Response('', { status: 404 })));
  assert.deepEqual([unsure.name, unsure.cik, unsure.maybe], ['Tencent', null, 'Tencent Music Entertainment']);
});

test('a small foreign share gives way to the private firm of that name', async () => {
  const list = Array.from({ length: 5000 }, (_, i) => ({ cik_str: i + 1, ticker: `Q${i}`, title: `Zq${i} Inc` }));
  list[4000] = { cik_str: 9002, ticker: 'VNTXF', title: 'Vanta Holdings Inc.' };
  const page = { query: { pages: [{ ns: 0, title: 'Vanta (company)', index: 1, extract: 'Vanta is an American software company that sells compliance software.', pageprops: { 'wikibase-shortdesc': 'American software company' } }] } };
  const right = await resolved('Vanta', 'client', (u) => (u.hostname === 'www.sec.gov' ? { ...list } : page));
  assert.deepEqual([right.name, right.cik, right.ticker], ['Vanta', null, undefined]);
  const unsure = await resolved('Vanta', 'client', (u) => (u.hostname === 'www.sec.gov' ? { ...list } : new Response('', { status: 404 })));
  assert.deepEqual([unsure.name, unsure.cik, unsure.maybe], ['Vanta', null, 'Vanta Holdings Inc.']);
});

test('a plural subject typed as a name leads to the subject', async () => {
  const e = await resolved('solid state batteries');
  assert.equal(e.is_topic, true);
  assert.equal(e.wikipedia_title, 'Solid-state battery');
});
test('a name shared by many says so and borrows nobody’s description', async () => {
  const e = await resolved('Mercury');
  assert.equal(e.is_shared, true);
  assert.equal(e.description ?? null, null);
});
test('a person is recognised as one', async () => {
  assert.equal((await resolved('Jane Roe')).is_person, true);
  assert.equal((await resolved('Microsoft')).is_person, undefined);
});
test('a group with many trades gets no industry', () => {
  assert.equal(industryOfDescription('Siemens AG is a German technology conglomerate focused on industrial automation, rail transport and health technology.'), null);
  assert.equal(industryOfDescription('Delta Air Lines is a major airline in the United States.'), 48);
});

test('initials, inverted names and brand names lead to the registered company', () => {
  const rows = [['HON', 1, 'HONEYWELL INTERNATIONAL INC'], ['HONA', 2, 'Honeywell Aerospace Inc.'], ['ORLY', 3, 'O REILLY AUTOMOTIVE INC'], ['DHI', 4, 'HORTON D R INC /DE/'], ['JBHT', 5, 'HUNT J B TRANSPORT SERVICES INC'], ['VFC', 6, 'V F CORP'], ['GLPI', 7, 'Gaming & Leisure Properties, Inc.'], ['LULU', 8, 'lululemon athletica inc.'], ['TME', 9, 'Tencent Music Entertainment Group']]
    .map(([ticker, cik_str, title]) => ({ ticker, cik_str, title }) as { ticker: string; cik_str: number; title: string });
  for (const [typed, ticker] of [['Honeywell', 'HON'], ["O'Reilly Automotive", 'ORLY'], ['D.R. Horton', 'DHI'], ['J.B. Hunt', 'JBHT'], ['VF Corp', 'VFC'], ['Gaming and Leisure Properties', 'GLPI'], ['Lululemon', 'LULU']] as const) assert.equal(matchCompany(typed, rows)?.ticker, ticker, typed);
});

test('a division of a company is an organization, and its page names the parent', async () => {
  const pages = (title: string, extract: string, desc: string) => (u: URL): unknown => (u.hostname === 'www.sec.gov' ? { ...rows }
    : u.hostname === 'en.wikipedia.org' ? { query: { pages: [{ ns: 0, title, extract, pageprops: { 'wikibase-shortdesc': desc } }] } } : new Response('', { status: 404 }));
  const verizon = await resolved('Verizon Business', 'client', pages('Verizon Business', 'Verizon Business is a division of Verizon Communications based in Basking Ridge, New Jersey, that provides services and products.', 'Division of Verizon'));
  assert.deepEqual([verizon.is_topic, verizon.parent, verizon.cik], [undefined, 'Verizon Communications', null]);
  const unit = await resolved('Kilogram Test', 'client', pages('Kilogram Test', 'The kilogram test is a unit of mass in the metric system.', 'Unit of mass'));
  assert.equal(unit.parent, undefined);
});

// ---------- Listed companies by their everyday names ----------
const listedRows = Array.from({ length: 2000 }, (_, i) => ({ cik_str: i + 1, ticker: `Q${i}`, title: `Zq${i} Inc` }));
for (const [rank, symbol, title] of LISTED) listedRows[rank] = { cik_str: rank + 1, ticker: symbol, title };
/** Every title asked for has a page that says `text`. A search finds nothing. */
const pagesSaying = (list: typeof listedRows, desc: string, text: (t: string) => string, only: (t: string) => boolean = () => true) => (u: URL): unknown => (u.hostname === 'www.sec.gov' ? { ...list }
  : { query: { pages: (u.searchParams.get('titles')?.split('|') ?? []).map((t) => (only(t) ? { ns: 0, title: t, extract: text(t), pageprops: { 'wikibase-shortdesc': desc } } : { ns: 0, title: t, missing: true })) } });

test('a large listed company is found by the name people use, however it is registered', () => {
  assert.ok(LISTED.length >= 80);
  for (const [, symbol, , names] of LISTED) for (const name of names) for (const typed of [name, name.toLowerCase()]) assert.equal(matchCompany(typed, listedRows)?.ticker, symbol, typed);
});
test('no everyday word, no brand page and no missing page takes a large listed company away', async () => {
  // The shortest name says the least, so it is the one most easily lost.
  const names = LISTED.flatMap(([, symbol, , typed]) => (typed.length ? [[symbol, typed.reduce((a, b) => (b.length < a.length ? b : a))] as const] : []));
  const asTyped = new Set(names.map(([, name]) => name));
  const worlds = [
    pagesSaying(listedRows, 'Everyday thing', (t) => `The ${t} is a thing that people know from daily life and from sport.`, (t) => asTyped.has(t)),
    pagesSaying(listedRows, 'Brand name', (t) => `${t} is a brand name used by several companies around the world.`, (t) => asTyped.has(t)),
    pagesSaying(listedRows, '', () => '', () => false),
  ];
  for (const world of worlds) for (const [symbol, name] of names) {
    const e = await resolved(name, 'client', world);
    assert.deepEqual([e.ticker, e.is_topic, e.maybe], [symbol, undefined, undefined], name);
  }
});
test('only another organisation of that very name displaces a listed company, which is then offered', async () => {
  const at = (rank: number, title: string) => listedRows.map((r, i) => (i === rank ? { ...r, ticker: 'HRLW', title } : r));
  const ask = (typed: string, rank: number, title: string, desc: string, text: string) => resolved(typed, 'client', pagesSaying(at(rank, title), desc, () => text, (t) => t === typed));
  const rival = await ask('Harlow', 300, 'Harlow Interactive, Inc.', 'British furniture company', 'Harlow is a British furniture company based in Leeds.');
  assert.deepEqual([rival.cik, rival.maybe, rival.wikipedia_title], [null, 'Harlow Interactive', 'Harlow']);
  // Replies are remembered by address, so each name is asked for once.
  for (const [name, desc, text] of [
    ['Marlow', 'Group of riders', 'In a race, the marlow is the main group of riders.'],
    ['Denby', 'Brand of soap', 'Denby is a brand of soap sold in Europe by several firms.'],
    ['Corwen', 'American film studio', 'Corwen is an American film studio and a subsidiary of Corwen Interactive.'],
    ['Aldan', 'American film studio', 'Aldan is an American film studio in Burbank that Aldan Interactive bought in 2019.'],
  ]) {
    const e = await ask(name, 640, `${name} Interactive, Inc.`, desc, text);
    assert.deepEqual([e.ticker, e.maybe, e.is_topic], ['HRLW', undefined, undefined], text);
  }
  // A subject written small stays one, and so does one that only a small company shares.
  assert.equal((await ask('tidal energy', 640, 'Tidal Energy Fuels Corp', 'Form of power', 'Tidal energy is power taken from the tides.')).is_topic, true);
  assert.equal((await ask('Harlow Tide', 1800, 'Harlow Tide Metals Corp', 'Kind of tide', 'A harlow tide is a very low tide.')).is_topic, true);
});
test('a country after a name describes it, in front it is part of the name', () => {
  const list = [['HRLW', 'Harlow US, Inc.'], ['USGR', 'US Granger Corp'], ['GLPY', 'Global Alder Inc']].map(([symbol, title], i) => ({ cik_str: i + 1, ticker: symbol, title }));
  assert.equal(matchCompany('Harlow', list)?.ticker, 'HRLW');
  assert.equal(matchCompany('US Granger', list)?.ticker, 'USGR');
  assert.equal(matchCompany('Granger', list), null);
  assert.equal(matchCompany('Alder', list), null);
});
test('a name registered in another order is shown the way people write it', async () => {
  const list = listedRows.map((r, i) => (i === 60 ? { ...r, ticker: 'ALDR', title: 'ALDER JOHN CORP' } : r));
  const page = { ns: 0, title: 'John Alder Corporation', extract: 'The John Alder Corporation is an American bank.', pageprops: { 'wikibase-shortdesc': 'American bank' } };
  for (const [typed, name] of [['$ALDR', 'John Alder'], ['John Alder', 'John Alder'], ['Alder', 'Alder']]) {
    const e = await resolved(typed, 'client', (u) => (u.hostname === 'www.sec.gov' ? { ...list } : { query: { redirects: [{ from: typed, to: page.title }], pages: [page] } }));
    assert.deepEqual([e.ticker, e.name, e.wikipedia_title], ['ALDR', name, page.title]);
  }
});

test('a small listed company is found by its plain name once the name is known to be a company', () => {
  const rows = [...Array.from({ length: 2000 }, (_, i) => ({ cik_str: i + 10, ticker: `T${i}`, title: `Filler${i} Corp` })), { cik_str: 5, ticker: 'JBLU', title: 'JETBLUE AIRWAYS CORP' }, { cik_str: 6, ticker: 'EQX', title: 'Equinox Gold Corp' }];
  assert.equal(matchCompany('JetBlue', rows), null);
  assert.equal(matchCompany('JetBlue', rows, true)?.ticker, 'JBLU');
  assert.equal(matchCompany('Equinox', rows, true), null);
});

test('household names are found without asking Wikipedia', () => {
  const row = (cik_str: number, t: string, title: string) => ({ cik_str, ticker: t, title });
  const rows = [row(1, 'XOM', 'ExxonMobil Holdings Corp'), row(2, 'SLB', 'SLB LIMITED/NV'), row(3, 'HOOD', 'Robinhood Markets, Inc.'), row(4, 'RVI', 'Robinhood Ventures Fund I'), row(5, 'PTON', 'PELOTON INTERACTIVE, INC.')];
  assert.deepEqual(['Exxon Mobil', 'ExxonMobil', 'Schlumberger', 'Robinhood', 'Peloton', 'Mobil'].map((t) => matchCompany(t, rows)?.ticker ?? null), ['XOM', 'XOM', 'SLB', 'HOOD', 'PTON', null]);
});

test('the one listed company whose name starts that way is offered, and taken where its page says so', async () => {
  const at = (...titles: string[]) => [...rows, ...titles.map((title, i) => ({ cik_str: 9100 + i, ticker: `HL${i}`, title }))];
  const ask = (typed: string, list: unknown[], wiki: unknown) => resolved(typed, 'client', (u) => (u.hostname === 'www.sec.gov' ? { ...list } : wiki));
  const silent = new Response('', { status: 404 });
  const page = (extract: string) => ({ query: { pages: [{ ns: 0, title: 'Harlo', extract, pageprops: { 'wikibase-shortdesc': 'American retailer' } }] } });
  const offered = await ask('Harlo', at('Harlo Health & Wellness Company, Inc.'), silent);
  assert.deepEqual([offered.cik, offered.maybe], [null, 'Harlo Health & Wellness']);
  assert.equal((await ask('Harlo', at('Harlo Old Country Store, Inc'), page('HLOCS Properties, Inc., doing business as Harlo, is an American chain of restaurant and gift stores.'))).maybe, 'Harlo Old Country Store');
  const taken = await ask('Harlo', at('Harlo Outdoor Goods Inc'), page('Harlo Outdoor Goods, Inc. is an American retailer.'));
  assert.deepEqual([taken.ticker, taken.maybe], ['HL0', undefined]);
  assert.equal((await ask('Harlo', at('Harlo Metals Inc', 'Harlo Foods Inc'), silent)).maybe, undefined, 'one of two would be a guess');
});
test('a name that would be an ordinary word keeps its legal form', async () => {
  const list = [...rows, { cik_str: 9200, ticker: 'NWSA', title: 'NEWS CORP' }];
  const page = (title: string) => ({ query: { pages: [{ ns: 0, title, extract: `${title} is an American mass media company.`, pageprops: { 'wikibase-shortdesc': 'American media company' } }] } });
  assert.equal((await resolved('News Corp', 'client', (u) => (u.hostname === 'www.sec.gov' ? { ...list } : page('News Corp')))).name, 'News Corp');
});
