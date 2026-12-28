import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { ALLOWED_HOSTS } from '@/lib/agents/http';
import { inHouseTotal, isNewIssue, isOwnName, issuesInReport, latestReports, legalNameOf, lobbying, splitIssue, tidyIssue } from '@/lib/agents/lobbying';
import { byEvent, cpsc, fda, isMaker, isSoldAt, nhtsa, twoYears } from '@/lib/agents/recalls';
import type { Agent } from '@/lib/agents/shared';
import { isAboutTopic, stoppedSince, trials } from '@/lib/agents/trials';
import type { Mission, ResolvedEntity } from '@/lib/types/contracts';
import { entity, fakeHttp, mission, NOW, type Reply } from './fixtures/builders';

const ENV = ['SEC_USER_AGENT', 'LDA_API_KEY', 'OPENFDA_API_KEY'] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
beforeEach(() => { for (const k of ENV) delete process.env[k]; for (const h of ['lda.gov', 'clinicaltrials.gov', 'api.fda.gov', 'www.saferproducts.gov', 'data.transportation.gov']) ALLOWED_HOSTS.add(h); });
afterEach(() => { for (const k of ENV) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });

function run(agent: Agent, handler: (url: URL, init: RequestInit) => Reply, e: ResolvedEntity, m: Partial<Mission> = {}) {
  const net = fakeHttp(handler);
  return { ...net, result: agent({ entity: e, mission: mission(m), now: NOW, http: net.http }) };
}
const code = (c: string) => (e: Error & { code?: string; kind?: string }) => (e.code ?? e.kind) === c;
const never = () => new Error('nothing should be asked');
const listed = (name: string, legal: string, over: Partial<ResolvedEntity> = {}) => entity(name, { legal_name: legal, ...over });
const FORD = listed('Ford', 'FORD MOTOR CO', { description: 'The Ford Motor Company is an American multinational automobile manufacturer.' });
const TARGET = listed('Target', 'TARGET CORP', { description: 'Target Corporation is an American retail corporation and discount department store chain that sells food.' });
const PFIZER = listed('Pfizer', 'PFIZER INC', { description: 'Pfizer Inc. is an American multinational pharmaceutical corporation.' });
const MEDTRONIC = listed('Medtronic', 'Medtronic plc', { description: 'Medtronic plc is an international medical device company.' });

// ---------- Names ----------
test('a record belongs to a company only when its name says so in full', () => {
  const own = (e: ResolvedEntity, names: string[], arms = false) => names.filter((n) => isOwnName(e, n, arms));
  assert.deepEqual(own(TARGET, ['TARGET CORPORATION', 'Target, Inc.', 'TARGET HOSPITALITY', 'BULLSEYE TARGET SYSTEMS, LLC', 'Target ALS Foundation, Inc.', 'Target Group Inc.']), ['TARGET CORPORATION', 'Target, Inc.']);
  assert.deepEqual(own(listed('Visa', 'VISA INC.'), ['VISA, INC.', 'VISA U.S.A. INC.', 'VISABILITY', 'CITY OF VISALIA, CA']), ['VISA, INC.', 'VISA U.S.A. INC.']);
  assert.deepEqual(own(listed('Block', 'Block, Inc.'), ['BLOCK INC.', 'H&R BLOCK, INC.', 'BLOCKCHAIN ASSOCIATION', 'JENNER & BLOCK LLP', 'Block Communications, Inc.']), ['BLOCK INC.']);
  assert.deepEqual(own(listed('Delta Air Lines', 'DELTA AIR LINES, INC.'), ['DELTA AIR LINES INC', 'Delta Dental', 'Delta Faucet Company']), ['DELTA AIR LINES INC']);
  assert.deepEqual(own(listed('Apollo Global Management', 'Apollo Global Management, Inc.'), ['APOLLO GLOBAL MANAGEMENT. INC.', 'Apollo Endosurgery, Inc.']), ['APOLLO GLOBAL MANAGEMENT. INC.']);
  assert.deepEqual(own(listed('Gap', 'GAP INC'), ['THE GAP INC.', 'GAP Solutions, Inc.']), ['THE GAP INC.']);
  assert.deepEqual(own(FORD, ['FORD MOTOR COMPANY, INC.', 'Ford Motor Credit Company LLC', 'HENRY FORD HEALTH', 'FORDHAM UNIVERSITY']), ['FORD MOTOR COMPANY, INC.', 'Ford Motor Credit Company LLC']);
  assert.deepEqual(own(listed('Eli Lilly', 'ELI LILLY & Co'), ['Eli Lilly and Company']), ['Eli Lilly and Company']);
  // One word may only be the start of a name where all records are of one trade.
  assert.deepEqual(own(MEDTRONIC, ['Medtronic Vascular']), []);
  assert.deepEqual(own(MEDTRONIC, ['Medtronic Vascular', 'Seagen, a wholly owned subsidiary of Medtronic'], true), ['Medtronic Vascular']);
  assert.deepEqual(own(listed('Merck', 'Merck & Co., Inc.'), ['Merck Sharp & Dohme LLC', 'Merck KGaA, Darmstadt, Germany'], true), ['Merck Sharp & Dohme LLC']);
});
test('a private company is known by the name its page opens with', () => {
  const publix = entity('Publix', { description: 'Publix Super Markets, Inc., doing business as Publix, is an American supermarket chain.' });
  assert.equal(legalNameOf(publix), 'Publix Super Markets');
  assert.ok(isOwnName(publix, 'PUBLIX SUPER MARKETS, INC.'));
  assert.equal(legalNameOf(entity('Mercury', { description: 'Venus Holdings, Inc. is a bank.' })), null);
});
test('names that several share, people and subjects are not looked up at all', async () => {
  for (const agent of [lobbying, trials, fda, cpsc, nhtsa]) {
    await assert.rejects(run(agent, never, entity('Mercury', { is_shared: true })).result, code('not_applicable'));
    await assert.rejects(run(agent, never, entity('Johns Hopkins', { is_person: true })).result, code('not_applicable'));
    await assert.rejects(run(agent, never, entity('Zero trust'), { target_type: 'capability' }).result, code('not_applicable'));
  }
});

// ---------- Lobbying ----------
let posted = 0;
const filing = (year: number, q: number, over: Record<string, unknown> = {}) => ({
  filing_uuid: `u-${year}-${q}-${posted++}`, filing_type: `Q${q}`, filing_year: year, filing_period: ['first_quarter', 'second_quarter', 'third_quarter', 'fourth_quarter'][q - 1],
  filing_document_url: `https://lda.gov/filings/public/filing/${year}-${q}/print/`, income: null, expenses: '100000.00', dt_posted: `${q === 4 ? year + 1 : year}-${String((q * 3 + 1) % 12).padStart(2, '0')}-20T10:00:00-04:00`,
  registrant: { id: 1, name: 'TARGET CORPORATION' }, client: { name: 'TARGET CORPORATION' }, posted_by_name: 'someone',
  lobbying_activities: [{ general_issue_code: 'TAX', general_issue_code_display: 'Taxation/Internal Revenue Code', description: 'Corporate tax rate. Extension of The Work Opportunity Tax Credit.' }], ...over,
});
const QUARTERS: Array<[number, number]> = [[2026, 1], [2025, 4], [2025, 3], [2025, 2], [2025, 1], [2024, 4], [2024, 3], [2024, 2]];
const page = (results: unknown[]) => ({ count: results.length, next: null, previous: null, results });
const printed = (areas: Array<[string, string]>) => areas.map(([c, t]) => `<p>\n 15. General issue area code ${c}</p>\n<p>16. Specific lobbying issues</p>\n<p class="lightbox">${t}</p><p>17. House(s) of Congress</p>`).join('');

test('lobbying: totals a year without counting twice, and points out what is new', async () => {
  const own = QUARTERS.map(([y, q]) => filing(y, q));
  own.push(filing(2025, 3, { expenses: '190000.00', filing_type: '3A', dt_posted: '2026-01-21T10:00:00-05:00' }));
  own.push(filing(2026, 1, { registrant: { id: 9, name: 'TARGET HOSPITALITY' }, client: { name: 'TARGET HOSPITALITY' }, expenses: '900000.00' }));
  const r = run(lobbying, (u) => (u.pathname.startsWith('/api') ? page(own)
    : new Response(printed([['TAX', 'Corporate tax rate. <br>H.R. 7230/S. 1919, Buying American Cotton Act of 2025. <br>'], ['HCR', 'Surprise medical billing &amp; prices.<br>'], ['BUD', '']]))), TARGET);
  const { evidence: [item], signals, status } = await r.result;
  assert.equal(status, 'success');
  assert.deepEqual(signals, []);
  assert.equal(item.title, 'Target reported lobbying on “Surprise medical billing & prices” in the first quarter of 2026');
  assert.equal(item.highlight, 'new');
  assert.deepEqual(item.record, {
    kind: 'lobbying', value: 490000, prior: 400000, unit: 'usd', since: '2025-04-01', until: '2026-03-31', words: ['Surprise medical billing & prices', 'Buying American Cotton Act of 2025'],
    names: [{ name: 'Taxation/Internal Revenue Code' }, { name: 'HCR' }, { name: 'BUD' }],
  });
  assert.equal(r.calls.length, 2);
  assert.equal(r.calls[0].url.searchParams.get('registrant_name'), 'TARGET');
  assert.equal(new Headers(r.calls[0].init.headers).get('authorization'), null);
});
test('lobbying: without in-house reports it adds up what outside firms were paid, but not their subcontractors', async () => {
  process.env.LDA_API_KEY = 'secret-key';
  const firm = (id: number, name: string, client = 'STRIPE, INC.') => QUARTERS.map(([y, q]) => filing(y, q, { registrant: { id, name }, client: { name: client }, expenses: null, income: '60000.00',
    lobbying_activities: [{ general_issue_code: 'FIN', general_issue_code_display: 'Financial Institutions', description: 'Issues related to stablecoins' }] }));
  const all = [...firm(2, 'MINDSET ADVOCACY, LLC'), ...firm(3, 'CORNERSTONE'), ...firm(4, 'JGB & ASSOCIATES, LLC', 'CORNERSTONE OBO STRIPE, INC.'), ...firm(5, 'X LLC', 'STRIPE COLLEGE')];
  const r = run(lobbying, (u) => (!u.pathname.startsWith('/api') ? new Response('', { status: 404 }) : page(u.searchParams.has('registrant_name') ? [] : all)), entity('Stripe'));
  const { evidence: [item] } = await r.result;
  assert.equal(item.title, 'Lobbyists for Stripe reported lobbying on “stablecoins” in the first quarter of 2026');
  assert.equal(item.highlight, undefined);
  assert.deepEqual([item.record?.value, item.record?.prior, item.record?.words], [480000, 480000, ['stablecoins']]);
  assert.equal(new Headers(r.calls[0].init.headers).get('authorization'), 'Token secret-key');
});
test('lobbying: a missing quarter gives no total, and old reports are not news', async () => {
  const gap = QUARTERS.filter(([y, q]) => !(y === 2025 && q === 3)).map(([y, q]) => filing(y, q));
  const { evidence: [item] } = await run(lobbying, (u) => (u.pathname.startsWith('/api') ? page(gap) : new Response('')), TARGET).result;
  assert.deepEqual([item.record?.value, item.record?.prior, item.record?.since, item.record?.until], [null, null, '2026-01-01', '2026-03-31']);
  await assert.rejects(run(lobbying, () => page([filing(2022, 1)]), TARGET).result, code('no_results'));
  await assert.rejects(run(lobbying, () => page([]), TARGET).result, code('no_results'));
  await assert.rejects(run(lobbying, () => ({ results: [{ filing_year: 'soon' }] }), TARGET).result, code('schema'));
});
test('lobbying: an amount below the threshold is not a zero', () => {
  const reports = (over: Record<string, unknown>) => latestReports(QUARTERS.slice(0, 4).map(([y, q], i) => filing(y, q, i ? {} : over)) as never);
  assert.equal(inHouseTotal(reports({}), 2026 * 4), 400000);
  assert.equal(inHouseTotal(reports({ expenses: null }), 2026 * 4), null);
  assert.equal(inHouseTotal(reports({ expenses: null, filing_type: 'Q1Y' }), 2026 * 4), 300000);
  assert.equal(latestReports([filing(2026, 1, { filing_type: 'RR' })] as never).length, 0);
});
test('lobbying: takes issue lists apart and keeps the words as filed', () => {
  assert.deepEqual(splitIssue('H.R. 3633 - Digital Asset Market Clarity ACT\nArtificial Intelligence & Agentic Commerce\nPayments'), ['Digital Asset Market Clarity ACT', 'Artificial Intelligence & Agentic Commerce', 'Payments']);
  assert.deepEqual(splitIssue('Issues related to climate change; Issues related to U.S. tariffs.'), ['climate change', 'U.S. tariffs']);
  assert.deepEqual(splitIssue('Policy proposals related to labor. H.R. 5408/S. 844, Faster Labor Contracts Act. No Bill Number.'), ['labor', 'Faster Labor Contracts Act']);
  assert.equal(tidyIssue('Issues relating to the Credit Card Competition Act (S.3623, H.R. 7035).'), 'Credit Card Competition Act');
  assert.equal(tidyIssue('FDA-2026-N-4699 - Expedited Investigational New Drug (IND) pilot program'), 'Expedited Investigational New Drug (IND) pilot program');
  assert.equal(tidyIssue('Fair Act, H.R. 6503'), 'Fair Act');
  for (const s of ['H.R. 1', 'S.4784', 'General issues', 'optimization P.L. 119-21 (H.R. 1): implementation', 'x'.repeat(200)]) assert.equal(tidyIssue(s), null, s);
  assert.deepEqual(issuesInReport(printed([['FIN', 'One thing<br>R&amp;E credit <br>']])), [{ area: 'FIN', text: 'One thing\nR&E credit' }]);
  assert.deepEqual(issuesInReport('<p>changed</p>'), []);
});
test('lobbying: new means that the subject was not there before, not a new wording or year', () => {
  const before = 'Issues related to corporate tax rate. Healthcare Transparency & Quality. Medicare Reimbursement. FY26 Defense appropriations';
  for (const s of ['Corporate tax rate', 'Medicare Transparency & Quality', 'FY27 Defense appropriations']) assert.equal(isNewIssue(s, before), false, s);
  assert.equal(isNewIssue('Surprise medical billing', before), true);
});

// ---------- Trials ----------
const study = (n: number, sponsor: string, status: Record<string, unknown> = {}, phases: string[] = ['PHASE2']) => ({ protocolSection: {
  identificationModule: { nctId: `NCT${String(n).padStart(8, '0')}`, briefTitle: `Study ${n} of obesity` }, statusModule: { overallStatus: 'RECRUITING', studyFirstPostDateStruct: { date: `2026-01-${String(n).padStart(2, '0')}` }, ...status },
  sponsorCollaboratorsModule: { leadSponsor: { name: sponsor } }, designModule: { phases }, conditionsModule: { conditions: ['Obesity'] },
} });
const register = (open: unknown[], ended: unknown[] = [], totalCount = open.length) => (u: URL) => (u.pathname.endsWith('/version') ? { apiVersion: '2.0.5', dataTimestamp: '2026-06-08T10:00:05' }
  : { totalCount, studies: u.searchParams.get('filter.overallStatus') === 'RECRUITING' ? open : ended });

test('trials: counts what the company leads, and says how fresh the register is', async () => {
  const ended = (n: number, status: string, date: string, why: string | null) => study(n, 'Pfizer', { overallStatus: status, completionDateStruct: { date }, lastUpdatePostDateStruct: { date: '2026-03-01' }, whyStopped: why }, ['PHASE3']);
  const r = await run(trials, register([study(1, 'Pfizer'), study(2, 'Pfizer', {}, ['PHASE2', 'PHASE3']), study(3, 'Pfizer Foundation Partners Trust'), study(4, 'Seagen, a wholly owned subsidiary of Pfizer'), study(5, 'Stranger')],
    [ended(11, 'TERMINATED', '2026-02', 'Strategic business decision'), ended(12, 'TERMINATED', '2023-01-05', 'Old story'), ended(13, 'WITHDRAWN', '2028-01-01', 'Dr. Smith left the site')]), PFIZER).result;
  assert.deepEqual(r.evidence.map((e) => e.title), ['Pfizer leads 3 clinical trials recruiting now, 1 of them late-stage, as of June 8, 2026', 'Pfizer reported 2 clinical trials as ended early, paused or withdrawn in the 12 months to June 8, 2026']);
  assert.deepEqual(r.evidence[0].record, { kind: 'trials', value: 3, prior: null, unit: 'count', since: '2026-06-08', until: '2026-06-08', names: [{ name: 'Study 2 of obesity', url: 'https://clinicaltrials.gov/study/NCT00000002' }] });
  // A reason that names a person stays out.
  assert.deepEqual([r.evidence[1].record?.words, r.evidence[1].record?.names?.length, r.evidence[1].record?.since], [['Strategic business decision'], 1, '2025-06-09']);
});
test('trials: hospitals by their exact name, others not at all', async () => {
  const mayo = entity('Mayo Clinic', { description: 'Mayo Clinic is a private American academic medical center.' });
  const r = await run(trials, register([study(1, 'Mayo Clinic'), study(2, 'Mayo Clinical Labs'), study(3, 'Cleveland Clinic')]), mayo).result;
  assert.equal(r.evidence[0].record?.value, 1);
  await assert.rejects(run(trials, never, TARGET).result, code('not_applicable'));
  await assert.rejects(run(trials, register([]), listed('Johnson & Johnson', 'JOHNSON & JOHNSON', { description: 'It is a pharmaceutical company.' })).result, code('no_results'));
  assert.equal((await run(trials, register([study(1, 'Stranger')]), PFIZER).result).status, 'no_data');
  await assert.rejects(run(trials, (u) => (u.pathname.endsWith('/version') ? {} : { studies: 'none' }), PFIZER).result, code('schema'));
});
test('trials: a health subject is counted, another one is not', async () => {
  const obesity = [1, 2, 3, 4, 5].map((n) => study(n, 'X'));
  const r = run(trials, register(obesity, [], 1526), entity('obesity'), { target_type: 'sector' });
  assert.match((await r.result).evidence[0].title, /^1,526 clinical trials on obesity are recruiting/);
  assert.equal(r.calls.find((c) => c.url.pathname.endsWith('/studies'))?.url.searchParams.get('query.cond'), 'obesity');
  await assert.rejects(run(trials, register(obesity), entity('diabetes'), { target_type: 'sector' }).result, code('no_results'));
  await assert.rejects(run(trials, never, entity('artificial intelligence'), { target_type: 'capability' }).result, code('not_applicable'));
  const gene = run(trials, register(obesity), entity('gene therapy'), { target_type: 'capability' });
  await assert.rejects(gene.result, code('no_results'));
  assert.equal(gene.calls.find((c) => c.url.pathname.endsWith('/studies'))?.url.searchParams.get('query.titles'), '"gene therapy"');
  assert.equal(isAboutTopic("Alzheimer's disease", obesity.map((s) => s.protocolSection)), false);
  assert.equal(stoppedSince([study(1, 'X', { overallStatus: 'TERMINATED' }).protocolSection], '2025-01-01', '2026-01-01').length, 0);
});

// ---------- Recalls ----------
test('recalls: two periods of the same length', () => {
  const r = twoYears([{ date: '2026-06-08' }, { date: '2025-06-09' }, { date: '2025-06-08' }, { date: '2024-06-09' }, { date: '2024-06-08' }, { date: '2026-06-09' }], '2026-06-08');
  assert.deepEqual([r.now.length, r.before.length, r.since], [2, 2, '2025-06-09']);
});
const row = (event_id: string, date: string, over: Record<string, unknown> = {}) => ({
  event_id, recalling_firm: 'Medtronic Inc.', report_date: date, classification: 'Class II', product_description: 'Simplera Sensor, REF: MMT-5100JD1', product_quantity: '1,440 units', reason_for_recall: 'The label may not adhere. More detail.', ...over,
});
const enforcement = (results: unknown[]) => ({ meta: { last_updated: '2026-06-03', results: { skip: 0, limit: 1000, total: results.length } }, results });
test('FDA: counts events, not products, up to the day the data end', async () => {
  process.env.OPENFDA_API_KEY = 'fda-key';
  const r = run(fda, (u) => (u.pathname.startsWith('/device') ? enforcement([row('1', '20260506'), row('2', '20260401'), row('2', '20260401', { classification: 'Class I', reason_for_recall: 'Tip may detach.' }),
    row('3', '20250501', { recalling_firm: 'Medtronic Vascular' }), row('4', '20260401', { recalling_firm: 'Not Medtronic LLC' })]) : new Response('{"error":{"code":"NOT_FOUND"}}', { status: 404 })), MEDTRONIC);
  const { evidence: [item], status } = await r.result;
  assert.equal(status, 'success');
  assert.equal(item.title, 'Medtronic had 2 medical device recalls in the 12 months to June 3, 2026, against 1 the year before');
  assert.deepEqual(item.record, {
    kind: 'recalls', value: 2, prior: 1, unit: 'count', since: '2025-06-04', until: '2026-06-03', words: ['Tip may detach.'],
    names: [{ name: 'Simplera Sensor (1,440 units): The label may not adhere.', value: 1440, url: 'https://www.accessdata.fda.gov/scripts/ires/?Event=1' }, { name: 'Simplera Sensor and 1 more: Tip may detach.', url: 'https://www.accessdata.fda.gov/scripts/ires/?Event=2' }],
  });
  assert.deepEqual(r.calls.map((c) => c.url.pathname).sort(), ['/device/enforcement.json', '/drug/enforcement.json']);
  assert.equal(r.calls[0].url.searchParams.get('api_key'), 'fda-key');
  assert.equal(byEvent([row('x"', '20260506')] as never)[0].url, null);
});
test('FDA: strangers, other trades and odd replies give nothing', async () => {
  const shop = run(fda, () => enforcement([row('1', '20260506', { recalling_firm: 'Target Medical Supplies' })]), TARGET);
  await assert.rejects(shop.result, code('no_results'));
  assert.deepEqual(shop.calls.map((c) => c.url.pathname), ['/food/enforcement.json']);
  await assert.rejects(run(fda, never, FORD).result, code('not_applicable'));
  await assert.rejects(run(fda, () => ({ meta: {}, results: [] }), MEDTRONIC).result, code('schema'));
});
const notice = (id: number, date: string, over: Record<string, unknown> = {}) => ({
  RecallID: id, RecallDate: `${date}T00:00:00`, Title: 'Acme Recalls Sandals Due to Risk of Serious Injury or Death from Choking Hazard; Sold at Shops', URL: 'https://www.cpsc.gov/Recalls/1', Products: [{ Name: "Children's Sandals", NumberOfUnits: 'About 211,000' }],
  Manufacturers: [], Importers: [], Retailers: [], Hazards: [{ Name: 'The pearls can fall off, posing a choking hazard. Stop using them.' }], ...over,
});
test('CPSC: keeps what it brought in apart from what it only sold', async () => {
  const imported = notice(1, '2026-05-01', { Importers: [{ Name: 'Target Corporation, of Minneapolis, Minnesota' }], Retailers: [{ Name: 'Sold At:\nTarget stores nationwide' }] });
  const sold = notice(2, '2026-04-01', { Retailers: [{ Name: 'Sold At:\nWalmart, Target and other stores nationwide' }], Products: [{ Name: 'Blenders', NumberOfUnits: 'About 31.5 Million' }] });
  const stranger = notice(3, '2026-04-01', { Importers: [{ Name: 'Target Sport LLC, of Dallas, Texas' }], URL: 'javascript:alert(1)' });
  const r = await run(cpsc, (u) => (u.searchParams.has('Importer') ? [imported, stranger] : u.searchParams.has('Retailer') ? [imported, sold] : []), TARGET).result;
  assert.deepEqual(r.evidence.map((e) => e.title), ['Target had 1 consumer product recall of goods it made or imported in the 12 months to June 10, 2026, against none the year before',
    '1 recall covered other makers’ goods sold at Target in the 12 months to June 10, 2026, against none the year before']);
  assert.deepEqual(r.evidence[0].record?.names, [{ name: "Children's Sandals (about 211,000 units): serious injury or death from choking hazard", value: 211000, url: 'https://www.cpsc.gov/Recalls/1' }]);
  assert.deepEqual(r.evidence[0].record?.words, ['The pearls can fall off, posing a choking hazard.']);
  assert.equal(r.evidence[1].record?.names?.[0].value, 31500000);
});
test('CPSC: a slow list of shops does not cost the rest, and a car maker is not asked about', async () => {
  const own = notice(1, '2026-05-01', { Importers: [{ Name: 'Target, of Minneapolis, Minnesota' }] });
  const r = await run(cpsc, (u) => (u.searchParams.has('Retailer') ? new Response('', { status: 500 }) : u.searchParams.has('Importer') ? [own] : []), TARGET).result;
  assert.deepEqual([r.status, r.evidence.length], ['partial', 1]);
  await assert.rejects(run(cpsc, never, FORD).result, code('not_applicable'));
  await assert.rejects(run(cpsc, () => ({ error: 'no' }), TARGET).result, code('schema'));
});
test('CPSC: finds the shop in a list, not the word in another name', () => {
  const at = (name: string, s: string) => isSoldAt(name, [s]);
  for (const s of ['Sold At:\nTarget stores', 'Online at Target.com and Amazon.com', 'Walmart, Target and Nordstrom stores', 'online at target.com']) assert.ok(at('Target', s), s);
  for (const s of ['Super Target Outdoors in Ohio', 'Target Sports USA stores', 'shops that target runners']) assert.equal(at('Target', s), false, s);
});
const campaign = (id: string, date: string, over: Record<string, unknown> = {}) => ({
  nhtsa_id: id, report_received_date: `${date}T00:00:00.000`, manufacturer: 'Ford Motor Company', subject: 'Brake Light May Fail/FMVSS 108', recall_type: 'Vehicle', potentially_affected: '1772', do_not_drive: 'No', fire_risk_when_parked: 'No',
  defect_summary: 'Ford Motor Company (Ford) is recalling certain 2025 F-250 vehicles. The brake light may fail.', recall_link: { url: `https://www.nhtsa.gov/recalls?nhtsaId=${id}` }, ...over,
});
test('NHTSA: vehicle recalls against the year before', async () => {
  const r = await run(nhtsa, (u) => (u.searchParams.get('$select')?.startsWith('max') ? [{ newest: '2026-06-05T00:00:00.000' }] : [campaign('26V1', '2026-06-01'),
    campaign('26V2', '2026-01-01', { do_not_drive: 'Yes', subject: 'Do Not Drive: Wheel May Detach', defect_summary: 'Ford is recalling certain vehicles. The wheel may detach.' }), campaign('26E1', '2026-01-01', { recall_type: 'Equipment' }),
    campaign('25V1', '2025-01-01'), campaign('26V3', '2026-05-01', { manufacturer: 'Fordham Trailers' })]), FORD).result;
  const [item] = r.evidence;
  assert.equal(item.title, 'Ford had 2 vehicle recalls in the 12 months to June 5, 2026, against 1 the year before');
  assert.deepEqual(item.record, {
    kind: 'recalls', value: 2, prior: 1, unit: 'count', since: '2025-06-06', until: '2026-06-05', words: ['The wheel may detach.'],
    names: [{ name: 'Brake Light May Fail (up to 1,772 vehicles)', value: 1772, url: 'https://www.nhtsa.gov/recalls?nhtsaId=26V1' }, { name: 'Wheel May Detach (up to 1,772 vehicles)', value: 1772, url: 'https://www.nhtsa.gov/recalls?nhtsaId=26V2' }],
  });
});
test('NHTSA: knows makers that file under another name, and nobody else', async () => {
  const honda = { entity: listed('Honda', 'HONDA MOTOR CO LTD') };
  assert.ok(isMaker(honda, 'Honda (American Honda Motor Co.)'));
  assert.ok(isMaker({ entity: listed('General Motors', 'General Motors Co') }, 'General Motors, LLC'));
  assert.equal(isMaker({ entity: listed('Toyota', 'TOYOTA MOTOR CORP/') }, 'Gulf States Toyota, Inc.'), false);
  await assert.rejects(run(nhtsa, never, TARGET).result, code('not_applicable'));
  await assert.rejects(run(nhtsa, () => ({ message: 'busy' }), FORD).result, code('schema'));
});
