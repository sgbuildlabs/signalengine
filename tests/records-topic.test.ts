import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, test } from 'node:test';
import { cisa, vendorsOf } from '@/lib/agents/cisa';
import { grants } from '@/lib/agents/grants';
import { ALLOWED_HOSTS } from '@/lib/agents/http';
import { filedName, isDistinctive, secSearch } from '@/lib/agents/sec-search';
import type { Agent } from '@/lib/agents/shared';
import { isCampus, registeredName, usaspending } from '@/lib/agents/usaspending';
import type { Mission, ResolvedEntity } from '@/lib/types/contracts';
import { entity, fakeHttp, mission, NOW, type Reply } from './fixtures/builders';

before(() => { for (const host of ['efts.sec.gov', 'api.grants.gov', 'www.cisa.gov']) ALLOWED_HOSTS.add(host); });
const saved = process.env.SEC_USER_AGENT;
beforeEach(() => { process.env.SEC_USER_AGENT = 'test-agent contact@example.com'; });
afterEach(() => { if (saved === undefined) delete process.env.SEC_USER_AGENT; else process.env.SEC_USER_AGENT = saved; });

function run(agent: Agent, handler: (url: URL, init: RequestInit) => Reply, e: ResolvedEntity = entity(), m: Partial<Mission> = {}) {
  const net = fakeHttp(handler);
  return { ...net, result: agent({ entity: e, mission: mission(m), now: NOW, http: net.http }) };
}
const topic = { target_type: 'offering' } as const;
const unexpected = (u: URL) => new Error(`unexpected request to ${u.href}`);
const code = (c: string) => (e: Error & { code?: string }) => e.code === c;
const kind = (k: string) => (e: Error & { kind?: string }) => e.kind === k;
const listed = (name: string, page: string | null = name, over: Partial<ResolvedEntity> = {}) => entity(name, { cik: null, wikipedia_title: page, ...over });

// ---------- Mentions in filings ----------
const hit = (company: string, cik: number, n: number, score: number, sic: string | null = '7372', file = 'ex99.htm') => {
  const adsh = `0000000001-26-${String(n).padStart(6, '0')}`;
  return { _id: `${adsh}:${file}`, _score: score, _source: { adsh, ciks: [String(cik).padStart(10, '0')], display_names: [`${company}  (ABC)  (CIK ${cik})`], sics: sic ? [sic] : [], file_date: '2026-05-01' } };
};
const found = (hits: unknown[], total = hits.length) => ({ took: 1, hits: { total: { value: total, relation: 'eq' }, hits } });

test('mentions: filings are counted once, companies named once, the most relevant first', async () => {
  const { result, calls } = run(secSearch, (u) => (u.searchParams.get('enddt') === '2026-06-09'
    ? found([hit('CME GROUP INC.', 10, 1, 5), hit('CME GROUP INC.', 10, 1, 9, '7372', 'main.htm'), hit('Shell Acquisition Corp', 11, 2, 20, '6770'), hit('IonQ, Inc.', 12, 3, 7)])
    : found([hit('IonQ, Inc.', 12, 4, 7)])), entity('Quantum computing'), topic);
  const [item] = (await result).evidence;
  assert.equal(item.title, '3 company filings mentioned “Quantum computing” in the 90 days to June 9, 2026, against 1 a year earlier');
  assert.deepEqual([item.record!.kind, item.record!.value, item.record!.prior, item.record!.since, item.record!.until], ['mentions', 3, 1, '2026-03-12', '2026-06-09']);
  assert.deepEqual(item.record!.names, [{ name: 'CME Group', url: 'https://www.sec.gov/Archives/edgar/data/10/000000000126000001/main.htm' }, { name: 'IonQ, Inc.'.replace(',', ''), url: 'https://www.sec.gov/Archives/edgar/data/12/000000000126000003/ex99.htm' }]);
  const spans = calls.map((c) => (Date.parse(c.url.searchParams.get('enddt')!) - Date.parse(c.url.searchParams.get('startdt')!)) / 864e5);
  assert.deepEqual(spans, [89, 89]);
  assert.equal(calls[0].url.searchParams.get('q'), '"Quantum computing"');
});
test('mentions: long lists are read to the end, and phrases that are everywhere say nothing', async () => {
  const pages = (u: URL) => { const from = Number(u.searchParams.get('from') ?? 0); return found(Array.from({ length: Math.min(100, 250 - from) }, (_, i) => hit(`Firm ${from + i} Inc`, from + i + 1, from + i, 1)), 250); };
  assert.equal((await run(secSearch, pages, entity('Renewable energy'), topic).result).evidence[0].record!.value, 250);
  const { result, calls } = run(secSearch, () => found([hit('Any Inc', 1, 1, 1)], 4432), entity('Cybersecurity'), topic);
  await assert.rejects(result, code('no_results'));
  assert.equal(calls.length, 2);
  await assert.rejects(run(secSearch, () => found([hit('Any Inc', 1, 1, 1)], 90), entity('Renewable energy'), topic).result, code('incomplete'));
  await assert.rejects(run(secSearch, () => found(Array.from({ length: 8 }, (_, i) => hit(`Fund ${i} LLC`, i + 1, i, 1, null))), entity('IT services'), topic).result, code('no_results'));
  await assert.rejects(run(secSearch, unexpected, entity('Retail'), topic).result, code('no_results'));
});
test('mentions: a company needs a name that means nobody else', async () => {
  for (const e of [listed('Stripe', 'Stripe, Inc.'), listed('Mercury', null), listed('Mercury', 'Mercury', { is_shared: true }), listed('Target', 'Target Corporation'), listed('Block', 'Block, Inc.'),
    listed('Deloitte'), entity('Apollo', { cik: '0001858681', wikipedia_title: 'Apollo' }), entity('Cargill', { wikipedia_title: 'Cargill' }), listed('Taylor Swift', 'Taylor Swift', { is_person: true })]) {
    await assert.rejects(run(secSearch, unexpected, e).result, code('not_applicable'), e.name);
  }
  assert.ok(isDistinctive(listed('Mayo Clinic')) && isDistinctive(listed('Cargill')));
  assert.ok(!isDistinctive(listed('Summit Health', 'Summit')));
});
test('mentions: what a company files about itself is not a mention', async () => {
  const e = listed('SpaceX', 'SpaceX', { description: 'Space Exploration Technologies Corp., doing business as SpaceX, is an American space company.' });
  const r = await run(secSearch, () => found([hit('SPACE EXPLORATION TECHNOLOGIES CORP', 1, 1, 9), hit('Tesla, Inc.', 2, 2, 5)]), e).result;
  assert.equal(r.evidence[0].title, '1 company filing mentioned SpaceX in the 90 days to June 9, 2026, against 1 a year earlier');
  assert.deepEqual(r.evidence[0].record!.names!.map((n) => n.name), ['Tesla Inc.']);
});
test('mentions: a changed reply is refused, a lost year costs only the comparison', async () => {
  await assert.rejects(run(secSearch, () => ({ results: [] }), entity('Quantum computing'), topic).result, kind('schema'));
  await assert.rejects(run(secSearch, () => ({ ...found([]), timed_out: true }), entity('Quantum computing'), topic).result, kind('timeout'));
  const half = await run(secSearch, (u) => (u.searchParams.get('enddt') === '2026-06-09' ? found([hit('IonQ, Inc.', 1, 1, 1)]) : new Response('{"message":"Internal server error"}', { status: 500 })), entity('Quantum computing'), topic).result;
  assert.deepEqual([half.status, half.evidence[0].record!.prior], ['partial', null]);
  assert.equal(half.evidence[0].title, '1 company filing mentioned “Quantum computing” in the 90 days to June 9, 2026');
  // Nothing from the reply may lead anywhere but to a filing.
  const odd = { ...hit('Odd Name Inc', 1, 1, 1), _id: '0000000001-26-000001:../../evil?x' };
  await assert.rejects(run(secSearch, () => found([odd]), entity('Quantum computing'), topic).result, code('no_results'));
});
test('filed names lose the legal form and keep what tells them apart', () => {
  assert.deepEqual(['CME GROUP INC.', 'BALL Corp', 'THE MITRE CORPORATION', 'Rivian Automotive, Inc. / DE', 'BOOZ ALLEN HAMILTON INC'].map(filedName), ['CME Group', 'Ball Corp', 'Mitre Corporation', 'Rivian Automotive', 'Booz Allen Hamilton']);
});

// ---------- Open grants ----------
const grant = (id: number, title: string, closeDate: string, over: Record<string, unknown> = {}) => ({ id: String(id), title, agency: 'Science Foundation ', openDate: '01/05/2026', closeDate, oppStatus: 'posted', ...over });
test('grants: only open ones with the subject in the title, the next deadline that leaves time', async () => {
  const { result, calls } = run(grants, () => ({ errorcode: 0, data: { oppHits: [
    grant(1, 'Cybersecurity &amp; Schools', '09/01/2026'), grant(2, 'Cybersecurity Research', '06/12/2026'), grant(3, 'Water Systems', '07/01/2026'), grant(4, 'Cybersecurity Later', '', { oppStatus: 'forecasted' }),
    grant(5, 'Cybersecurity of 2018', '', { openDate: '10/30/2018' }), grant(6, 'Cybersecurity Training', '07/15/2026'), grant(7, 'Cybersecurity training', '07/15/2026')] } }), entity('Cybersecurity'), topic);
  const [item] = (await result).evidence;
  assert.equal(item.title, '3 open federal grants have “Cybersecurity” in the title; the next closes on July 15, 2026');
  assert.deepEqual(item.record!.due, { what: 'applications_close', date: '2026-07-15' });
  assert.deepEqual(item.record!.names!.map((n) => n.name), ['Cybersecurity Training (Science Foundation, closes July 15, 2026)', 'Cybersecurity & Schools (Science Foundation, closes September 1, 2026)', 'Cybersecurity Research (Science Foundation, closes June 12, 2026)']);
  assert.equal(item.url, 'https://www.grants.gov/search-results-detail/6');
  assert.equal(calls[0].init.method, 'POST');
});
test('grants: nothing about it, not a subject, or a reply that cannot be read', async () => {
  await assert.rejects(run(grants, () => ({ data: { oppHits: [grant(1, 'Retailer Networks', '07/15/2026')] } }), entity('Quantum computing'), topic).result, code('no_results'));
  await assert.rejects(run(grants, unexpected).result, code('not_applicable'));
  await assert.rejects(run(grants, unexpected, entity('Retail'), topic).result, code('no_results'));
  await assert.rejects(run(grants, () => ({ data: null }), entity('Quantum computing'), topic).result, kind('schema'));
});

// ---------- Flaws under attack ----------
const flaw = (vendorProject: string, product: string, dateAdded: string) => ({ cveID: 'CVE-1', vendorProject, product, dateAdded });
const maker = (name: string, over: Partial<ResolvedEntity> = {}) => entity(name, { description: `${name} is an American technology company.`, ...over });
test('flaws: a subject compares two equal periods and names the vendors', async () => {
  const [item] = (await run(cisa, () => ({ vulnerabilities: [flaw('Mitel', 'A', '2026-06-01'), flaw('Mitel', 'B', '2026-05-01'), flaw('Cisco', 'C', '2026-03-12'), flaw('Cisco', 'C', '2026-03-11'), flaw('Cisco', 'C', '2025-12-01')] }), entity('Cybersecurity'), topic).result).evidence;
  assert.equal(item.title, '3 software flaws joined the US list of flaws under attack in the 90 days to June 9, 2026, against 1 in the 90 days before');
  assert.deepEqual([item.record!.value, item.record!.prior, item.record!.since, item.record!.until], [3, 1, '2026-03-12', '2026-06-09']);
  assert.deepEqual(item.record!.names, [{ name: 'Mitel', value: 2 }, { name: 'Cisco', value: 1 }]);
  await assert.rejects(run(cisa, unexpected, entity('Renewable energy'), topic).result, code('not_applicable'));
});
test('flaws: a company is matched by its whole name, and only when it makes such products', async () => {
  const vendors = ['Microsoft', 'Google', 'Android', 'Delta Electronics', 'Apache', 'Quantum', 'Block Tools', 'Vanderbilt University', 'Palo Alto Networks'];
  assert.deepEqual(vendorsOf(maker('Microsoft', { legal_name: 'MICROSOFT CORP' }), vendors), ['Microsoft']);
  assert.deepEqual(vendorsOf(entity('Alphabet'), vendors), ['Google', 'Android']);
  for (const e of [maker('Delta'), maker('Delta Air Lines'), maker('Block'), maker('Quantum Computing', { legal_name: 'Quantum Computing Inc.' }), maker('Apache'), entity('Vanderbilt University', { description: 'A private research university.' })]) assert.deepEqual(vendorsOf(e, vendors), [], e.name);
  const list = () => ({ vulnerabilities: [flaw('Microsoft', 'Office', '2026-06-01'), flaw('Microsoft', 'Windows', '2026-06-02'), flaw('Microsoft', 'Windows', '2026-02-01'), flaw('Cisco', 'IOS', '2026-06-01')] });
  const [item] = (await run(cisa, list, maker('Microsoft')).result).evidence;
  assert.equal(item.title, '3 flaws in Microsoft products joined the US list of flaws under attack in the 12 months to June 9, 2026, against none in the 12 months before');
  assert.deepEqual(item.record!.names!.map((n) => n.name), ['Windows (added June 2, 2026)', 'Office (added June 1, 2026)']);
  await assert.rejects(run(cisa, list, maker('Stripe')).result, code('no_results'));
  await assert.rejects(run(cisa, unexpected, entity('Target', { description: 'Target is an American retailer.' })).result, code('not_applicable'));
});
test('flaws: an old copy or an unknown shape gives nothing', async () => {
  await assert.rejects(run(cisa, () => ({ vulnerabilities: [flaw('Mitel', 'A', '2026-01-01')] }), entity('Cybersecurity'), topic).result, code('incomplete'));
  await assert.rejects(run(cisa, () => ({ vulnerabilities: [{ vendor: 'x' }] }), entity('Cybersecurity'), topic).result, kind('schema'));
});

// ---------- Grants won ----------
const clinic = listed('Mayo Clinic');
const register = [
  { id: 'a-P', name: 'MAYO CLINIC', uei: 'M1', amount: 290e6 }, { id: 'a-C', name: 'MAYO CLINIC', uei: 'M1', amount: 290e6 }, { id: 'b-R', name: 'MAYO CLINIC AMBULANCE', uei: 'M2', amount: 1e6 },
  { id: 'c-R', name: 'RAMADA ROCHESTER MAYO CLINIC AREA', uei: null, amount: 9e6 }];
const paid = (u: URL, init: RequestInit): Reply => {
  if (u.pathname.endsWith('/v2/recipient/')) return { results: JSON.parse(String(init.body)).award_type === 'grants' ? register : [] };
  if (!u.pathname.includes('awarding_subagency')) return { results: [] };
  const latest = JSON.parse(String(init.body)).filters.time_period[0].end_date === '2025-12-31';
  return { page_metadata: { hasNext: false }, results: [{ name: 'National Institutes of Health', agency_name: 'Department of Health and Human Services', amount: latest ? 280e6 : 200e6 }, { name: 'Defense Health Agency', amount: 9e6 }] };
};
test('grants won: by registration, for two equal years, with the codes that came in with fiscal 2026', async () => {
  const { result, calls } = run(usaspending, paid, clinic);
  const r = await result;
  assert.deepEqual([r.status, r.signals.length, r.evidence.length], ['success', 0, 1]);
  const [item] = r.evidence;
  assert.equal(item.title, 'Mayo Clinic: $289M in US government grants in the year to December 2025, $209M the year before');
  assert.deepEqual([item.record!.kind, item.record!.value, item.record!.prior, item.record!.since, item.record!.until], ['grants_won', 289e6, 209e6, '2025-01-01', '2025-12-31']);
  assert.deepEqual(item.record!.names![0], { name: 'National Institutes of Health', value: 280e6 });
  assert.deepEqual(item.signal_types, []);
  const { filters } = JSON.parse(String(calls.find((c) => c.url.pathname.includes('awarding_subagency'))!.init.body));
  assert.deepEqual(filters, { award_type_codes: ['02', '03', '04', '05', 'F001', 'F002'], time_period: [{ start_date: '2025-01-01', end_date: '2025-12-31' }], recipient_search_text: ['M1'] });
});
test('grants won: a name that others share finds nobody', async () => {
  await assert.rejects(run(usaspending, (u) => (u.pathname.endsWith('/v2/recipient/') ? { results: [{ id: 'x', name: 'STRIPE LLC', uei: 'S', amount: 9e6 }] } : { results: [] }), listed('Stripe', 'Stripe, Inc.')).result, code('no_results'));
});

// ---------- Contracts about a subject ----------
const award = (recipient: string, amount: number, end: string, description: string, id = 'CONT_AWD_1') => ({ 'Recipient Name': recipient, 'Award Amount': amount, 'End Date': end, Description: description, generated_internal_id: id });
const market = (list: unknown[], agencies = [{ name: 'Department of the Navy', amount: 6e6 }, { name: 'Department of Energy', amount: 3e6 }]) => (u: URL): Reply => (u.pathname.includes('awarding_subagency') ? { results: agencies }
  : u.pathname.includes('category/recipient') ? { results: [{ name: 'DOMESTIC AWARDEES (UNDISCLOSED)', amount: 8e6 }, { name: 'BOOZ ALLEN HAMILTON INC', recipient_id: 'r-1', amount: 5e6 }] } : { results: list });
test('contracts about a subject: who buys, who wins, and what ends within a year', async () => {
  const { result, calls } = run(usaspending, market([award('PERATON INC.', 50e6, '2027-01-31', 'CLOUD  MIGRATION SUPPORT'), award('OLD LLC', 40e6, '2026-01-01', 'CLOUD MIGRATION'), award('SOON LLC', 30e6, '2026-06-20', 'CLOUD MIGRATION'),
    award('SMALL LLC', 1e5, '2027-01-31', 'CLOUD MIGRATION'), award('THE EATON CORPORATION', 7e6, '2026-09-30', 'CLOUD MIGRATIONS')]), entity('Cloud migration'), topic);
  const r = await result;
  const [buying, winning, ending] = r.evidence;
  assert.deepEqual([r.status, r.signals.length, r.evidence.length], ['success', 0, 3]);
  assert.equal(buying.title, 'US agencies committed $9M to contracts that mention “Cloud migration” in the year to December 2025, against $9M the year before');
  assert.equal(winning.title, 'Largest winners of contracts that mention “Cloud migration” in the year to December 2025: Booz Allen Hamilton ($5M)');
  assert.equal(ending.title, '2 large US contracts that mention “Cloud migration” end within 12 months unless extended, the first on September 30, 2026');
  assert.deepEqual(ending.record!.due, { what: 'contract_ends', date: '2026-09-30' });
  assert.deepEqual(ending.record!.names![0], { name: 'Peraton (ends January 31, 2027)', value: 50e6, url: 'https://www.usaspending.gov/award/CONT_AWD_1' });
  assert.deepEqual(ending.record!.words, ['CLOUD MIGRATION SUPPORT', 'CLOUD MIGRATIONS']);
  assert.ok(calls.filter((c) => c.init.body).every((c) => JSON.parse(String(c.init.body)).filters.description === 'Cloud migration'));
});
test('contracts about a subject: no totals when the search found something else', async () => {
  const ships = award('SHIP TRACKING LLC', 11e6, '2027-04-30', 'AIS GOVERNANCE SUPPORT SERVICES');
  await assert.rejects(run(usaspending, market([ships]), entity('AI governance'), topic).result, code('no_results'));
  const mixed = await run(usaspending, market([ships, award('GBS CORP', 2e6, '2027-03-01', 'AI GOVERNANCE SUPPORT')]), entity('AI governance'), topic).result;
  assert.deepEqual(mixed.evidence.map((e) => e.record!.kind), ['contract_ending']);
  // "IT, services" is a list. Money taken back can leave one agency above the total.
  await assert.rejects(run(usaspending, market([award('X LLC', 5e6, '2027-03-01', 'INCLUDING IT, SERVICES, SOFTWARE')]), entity('IT services'), topic).result, code('no_results'));
  const negative = await run(usaspending, market([award('X LLC', 5e6, '2026-01-01', 'CLOUD MIGRATION')], [{ name: 'Navy', amount: 9e6 }, { name: 'Army', amount: -3e6 }]), entity('Cloud migration'), topic).result;
  assert.deepEqual(negative.evidence.map((e) => e.record!.kind), ['contract_winners']);
});
test('contracts about a subject: short or everyday words are not asked about; one lost answer costs only itself', async () => {
  await assert.rejects(run(usaspending, unexpected, entity('AI'), topic).result, code('too_short'));
  await assert.rejects(run(usaspending, unexpected, entity('Retail'), topic).result, code('no_results'));
  const list = [award('X LLC', 5e6, '2027-03-01', 'CLOUD MIGRATION')];
  const r = await run(usaspending, (u) => (u.pathname.includes('awarding_subagency') ? { results: 'none' } : market(list)(u)), entity('Cloud migration'), topic).result;
  assert.deepEqual([r.status, r.evidence.map((e) => e.record!.kind)], ['partial', ['contract_winners', 'contract_ending']]);
  await assert.rejects(run(usaspending, () => ({ results: 'none' }), entity('Cloud migration'), topic).result, kind('schema'));
});

test('contracts about a subject: one with option years left does not end', async () => {
  const list = [award('YEARLY LLC', 9e6, '2026-10-05', 'CLOUD MIGRATION HELP', 'CONT_AWD_Y'), award('LAST LLC', 5e6, '2027-01-31', 'CLOUD MIGRATION', 'CONT_AWD_L')];
  const { result } = run(usaspending, (u) => (u.pathname.includes('/awards/') ? { period_of_performance: { potential_end_date: u.pathname.includes('_Y') ? '2029-10-05' : '2027-01-31' }, awarding_agency: { toptier_agency: { name: 'Department of Energy' } } } : market(list)(u)), entity('Cloud migration'), topic);
  const ending = (await result).evidence.at(-1)!.record!;
  assert.deepEqual(ending.due, { what: 'contract_ends', date: '2027-01-31' });
  assert.equal(ending.names![0].name, 'Yearly (ends October 5, 2026, can be extended to October 5, 2029)');
  assert.equal(ending.names![0].note, 'for Department of Energy: cloud migration help');
});
test('grants won: campuses count, other bodies with the same first words do not', () => {
  for (const n of ['MAYO CLINIC JACKSONVILLE (A NONPROFIT CORPORATION)', 'MAYO CLINIC ARIZONA', 'Mayo Clinic Foundation']) assert.ok(isCampus('Mayo Clinic', n), n);
  assert.ok(!isCampus('Mayo Clinic', 'MAYO CLINIC AMBULANCE'));
  assert.ok(!isCampus('University of Texas', 'University of Texas Austin'));
  assert.ok(!isCampus('Target', 'Target Texas'));
});

test('contracts are looked up under the legal name when the brand is not in it', () => {
  const of = (name: string, legal_name: string | null) => registeredName(entity(name, legal_name ? { legal_name } : {})).toLowerCase();
  assert.match(of('SpaceX', 'SPACE EXPLORATION TECHNOLOGIES CORP'), /^space exploration technologies/);
  assert.equal(of('Ford', 'FORD MOTOR CO'), 'ford');
  assert.equal(of('Google', 'Alphabet Inc.'), 'google');
  assert.equal(of('Stripe', null), 'stripe');
});
