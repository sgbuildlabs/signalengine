import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgar } from '@/lib/agents/edgar';
import { chooseParts, fiscalOf, memberName, partNamed, partsInReport } from '@/lib/agents/report-facts';
import { partsLine } from '@/lib/readout/explain';
import type { Parts } from '@/lib/types/contracts';
import { concept, entity, fakeHttp, mission, submissions } from './fixtures/builders';

const END = '2026-09-30';
const addsUp = (p: Parts) => {
  const all = [...p.list, ...(p.rest ? [p.rest] : [])];
  assert.deepEqual([all.reduce((n, x) => n + x.value, 0), all.reduce((n, x) => n + x.prior, 0)], [p.total, p.before]);
};
/** A small inline XBRL report: one context per member and period, one figure per context. */
function report(rows: Array<[member: string | null, now: number, before: number]>, axis = 'us-gaap:StatementBusinessSegmentsAxis', tag = 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax'): string {
  const periods = [['n', '2026-07-01', '2026-09-30'], ['b', '2025-07-01', '2025-09-30']];
  const contexts = rows.flatMap(([m], i) => periods.map(([p, from, to]) => `<xbrli:context id="c${i}${p}"><xbrli:entity><xbrli:identifier scheme="http://www.sec.gov/CIK">0000000001</xbrli:identifier>${m ? `<xbrli:segment><xbrldi:explicitMember dimension="${axis}">x:${m}</xbrldi:explicitMember></xbrli:segment>` : ''}</xbrli:entity><xbrli:period><xbrli:startDate>${from}</xbrli:startDate><xbrli:endDate>${to}</xbrli:endDate></xbrli:period></xbrli:context>`)).join('');
  const figure = (id: string, v: number) => `<td><ix:nonFraction contextRef="${id}" name="${tag}" unitRef="usd" decimals="-6" scale="6" format="ixt:num-dot-decimal">${v.toLocaleString('en-US')}</ix:nonFraction></td>`;
  return `<html xmlns:ix="http://www.xbrl.org/2013/inlineXBRL"><ix:header><ix:resources>${contexts}<xbrli:unit id="usd"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit></ix:resources></ix:header><table>${rows.map(([m, now, before], i) => `<tr><td>${m ? m.replace(/Member$/, '').replace(/([a-z])([A-Z])/g, '$1 $2') : 'Total'}</td>${figure(`c${i}n`, now)}${figure(`c${i}b`, before)}</tr>`).join('')}</table></html>`;
}

test('report: divisions are read with both quarters, and have to add up to the total', () => {
  const { sets } = partsInReport(report([[null, 100, 90], ['AirMember', 60, 45], ['LandMember', 40, 45]]));
  const parts = chooseParts(sets)!;
  assert.deepEqual([parts.by, parts.period, parts.end, parts.total, parts.before], ['segment', 'quarter', '2026-09-30', 100e6, 90e6]);
  assert.deepEqual(parts.list.map((p) => [p.name, p.value, p.prior]), [['Air', 60e6, 45e6], ['Land', 40e6, 45e6]]);
  assert.equal(chooseParts(partsInReport(report([[null, 100, 90], ['AirMember', 60, 45], ['LandMember', 20, 25]])).sets), null, 'a fifth of the sales is missing');
  assert.equal(chooseParts(partsInReport('<html>no figures</html>').sets), null);
});

test('report: a division is found by its own name in its parent’s report', () => {
  const { sets } = partsInReport(report([[null, 100, 90], ['AcmeConsumerGroupMember', 70, 65], ['AcmeBusinessGroupMember', 30, 25]]));
  assert.equal(partNamed(sets, 'Acme Business', 'Acme')?.own, 'Acme Business Group');
  assert.equal(partNamed(sets, 'Acme Rockets', 'Acme'), null);
});

test('report: a division comes before a product line of the same name', () => {
  const product = partsInReport(report([[null, 100, 90], ['AcmeBusinessMember', 60, 65], ['OtherMember', 40, 25]], 'srt:ProductOrServiceAxis')).sets;
  const segment = partsInReport(report([[null, 100, 90], ['AcmeConsumerMember', 30, 30], ['AcmeBusinessMember', 70, 60]])).sets;
  assert.equal(product[0].by, 'product');
  assert.equal(partNamed([...product, ...segment], 'Acme Business', 'Acme')?.by, 'segment');
});

test('report: parts that do not add up to both years are left out', () => {
  assert.equal(chooseParts(partsInReport(report([[null, 100, 90], ['AirMember', 60, 45], ['LandMember', 40, 30]])).sets), null, 'a year ago a part is missing');
  assert.equal(chooseParts(partsInReport(report([[null, 100, 90], ['AirMember', 50, 45], ['LandMember', 40, 36]])).sets), null, 'a tenth is missing and nothing says why');
  const withTotals = chooseParts(partsInReport(report([[null, 100, 90], ['AirMember', 60, 50], ['LandMember', 40, 40], ['AirAndLandMember', 100, 90]])).sets)!;
  assert.deepEqual(withTotals.list.map((p) => p.name), ['Air', 'Land'], 'a subtotal is no part');
});

test('report: another split is used only when it shows twice as much', () => {
  const set = (by: 'segment' | 'region', a: number): Parts => ({ by, period: 'quarter', end: END, currency: 'USD', total: 200, before: 200, list: [{ name: 'A', value: 100 + a, prior: 100 }, { name: 'B', value: 100 - a, prior: 100 }] });
  assert.equal(chooseParts([set('segment', 5), set('region', 10)])!.by, 'region');
  assert.equal(chooseParts([set('segment', 5), set('region', 9)])!.by, 'segment');
});

const TODAY = new Date('2026-12-01T12:00:00Z');
const quarters = (tag: string, now: number, before: number) => concept(tag, [['2025-07-01', '2025-09-30', before, '2025-11-01'], ['2026-07-01', '2026-09-30', now, '2026-11-01']]);
/** What the filings service has: a report with a split, a purchase from ten months ago and a list of orders. */
const world = (html: string | Error) => fakeHttp((u) => {
  if (u.pathname.endsWith('/company_tickers.json')) return { 0: { cik_str: 1, ticker: 'ACME', title: 'ACME COMMUNICATIONS INC' } };
  if (u.pathname.includes('/submissions/')) return submissions([{ form: '10-Q', date: '2026-11-01' }, { form: '8-K', date: '2026-01-20', items: '2.01' }, { form: '8-K', date: '2026-01-10', items: '5.02' }]);
  if (u.pathname.endsWith('/Revenues.json')) return quarters('Revenues', 100e6, 90e6);
  if (u.pathname.endsWith('/RevenueRemainingPerformanceObligation.json')) return { units: { USD: [{ end: '2025-09-30', val: 200e6, filed: '2025-11-01', form: '10-Q' }, { end: '2026-09-30', val: 260e6, filed: '2026-11-01', form: '10-Q' }] } };
  if (u.pathname.includes('/Archives/')) return html instanceof Error ? html : new Response(html);
  return new Response('', { status: 404 });
});
const SPLIT = report([[null, 100, 90], ['AcmeConsumerGroupMember', 70, 65], ['AcmeBusinessGroupMember', 30, 25]]);
const read = (html: string | Error, who: Parameters<typeof entity>) => edgar({ entity: entity(...who), mission: mission(), now: TODAY, http: world(html).http, signal: AbortSignal.timeout(5000) });

test('EDGAR: the split goes with the sales it adds up to, and a report that cannot be read costs nothing', async () => {
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const r = await read(SPLIT, ['Acme', { cik: '0000000001' }]);
  const sales = r.evidence.find((e) => e.figure?.kind === 'sales')!;
  assert.deepEqual(sales.parts?.list.map((p) => p.name).sort(), ['Acme Business Group', 'Acme Consumer Group']);
  const none = await read(new Error('blocked'), ['Acme', { cik: '0000000001' }]);
  assert.equal(none.evidence.find((e) => e.figure?.kind === 'sales')!.parts, undefined);
  assert.deepEqual([none.status, none.errors], [r.status, r.errors], 'nothing is reported as missing');
});

test('EDGAR: orders are kept with the year before, and a purchase stays on record for a year', async () => {
  const r = await read(new Error('blocked'), ['Acme', { cik: '0000000001' }]);
  const orders = r.evidence.find((e) => e.figure?.kind === 'backlog')!.figure!;
  assert.deepEqual([orders.value, orders.prior, Math.round(orders.change!)], [260e6, 200e6, 30]);
  assert.ok(r.evidence.some((e) => e.event === '2.01'));
  assert.ok(!r.evidence.some((e) => e.event === '5.02'), 'other announcements are history after half a year');
});

test('EDGAR: a division gets its own figures from its parent’s report', async () => {
  const r = await read(SPLIT, ['Acme Business', { cik: null, parent: 'Acme Communications' }]);
  const sales = r.evidence.find((e) => e.figure?.kind === 'sales')!;
  assert.deepEqual([sales.figure!.value, sales.figure!.prior, sales.parts!.own], [30e6, 25e6, 'Acme Business Group']);
  await assert.rejects(read(SPLIT, ['Acme Rockets', { cik: null, parent: 'Acme Communications' }]), (e: { code?: string }) => e.code === 'not_listed');
});

test('EDGAR: a split of another total is not used', async () => {
  const sales = (await read(report([[null, 80, 70], ['AcmeConsumerGroupMember', 50, 45], ['AcmeBusinessGroupMember', 30, 25]]), ['Acme', { cik: '0000000001' }])).evidence.find((e) => e.figure?.kind === 'sales')!;
  assert.equal(sales.parts, undefined);
});

test('report: a head office that swings from plus to minus is shown, and no part is called a share of the growth', () => {
  const head = (now: number, before: number) => report([['CorporateReconcilingItemsAndEliminationsMember', now, before]], 'srt:ConsolidationItemsAxis').replace(/id="([^"]+)"/g, 'id="h$1"').replace(/contextRef="([^"]+)"/g, 'contextRef="h$1"').replace(/unitRef="([^"]+)"/g, 'unitRef="h$1"');
  // A bank's report has its divisions as columns, so the rows do not name them.
  const { sets } = partsInReport(report([[null, 502, 464], ['CommercialInvestmentBankMember', 227, 199], ['ConsumerCommunityBankingMember', 212, 195], ['AssetandWealthManagementMember', 69, 60]]).replace(/<td>[^<]*<\/td>/g, '<td></td>') + head(-6, 10)
    + '<p>Our segments are Consumer &amp; Community Banking, Commercial &amp; Investment Bank and Asset &amp; Wealth Management.</p>');
  const parts = chooseParts(sets)!;
  assert.deepEqual(parts.list.map((p) => p.name), ['Commercial & Investment Bank', 'Consumer & Community Banking', 'Asset & Wealth Management']);
  assert.deepEqual(parts.rest, { name: 'Head office and other', value: -6e6, prior: 10e6 });
  addsUp(parts);
  assert.match(partsLine(parts)!, /^Commercial & Investment Bank grew the most, by /);
});

test('names from tags: no word twice, and a brand stays a brand', () => {
  assert.equal(memberName('tgt:OtherOtherMember'), 'Other');
  const { sets } = partsInReport(report([[null, 100, 90], ['BrandLoyaltyMember', 60, 45], ['CreditCardsMember', 40, 45]]) + '<p>Brand Loyalty and Credit Cards.</p>');
  assert.deepEqual(sets[0].list.map((p) => p.name), ['Brand Loyalty', 'Credit Cards']);
});

const PRODUCT = 'srt:ProductOrServiceAxis';
const REGION = 'srt:StatementGeographicalAxis';
/** The same report without words in its rows, as when divisions are columns. `said` is its running text. */
const columns = (html: string, said: string) => html.replace(/<td>[^<]*<\/td>/g, '<td></td>') + `<p>${said}</p>`;
/** Two tables in one report. */
const both = (a: string, b: string) => a + b.replace(/(id|contextRef|unitRef)="([^"]+)"/g, '$1="z$2"');
const shown = (html: string) => chooseParts(partsInReport(html).sets);
const names = (html: string) => shown(html)?.list.map((p) => p.name) ?? null;

test('split: what is missing is a row of its own, and a gap that explains the change ends the split', () => {
  const p = shown(report([[null, 1000, 900], ['AirMember', 600, 540], ['LandMember', 390, 355]]))!;
  assert.deepEqual(p.rest, { name: 'Everything else', value: 10e6, prior: 5e6 });
  addsUp(p);
  const between = shown(report([[null, 1000, 900], ['AirMember', 700, 600], ['LandMember', 315, 312]]))!;
  assert.deepEqual(between.rest, { name: 'Everything else', value: -15e6, prior: -12e6 });
  addsUp(between);
  assert.equal(shown(report([[null, 1000, 1000], ['AirMember', 600, 610], ['LandMember', 385, 400]])), null, 'the gap moved more than a fifth of what the parts did');
  assert.equal(shown(report([[null, 1000, 900], ['EuropeMember', 700, 600], ['AsiaMember', 315, 312]], REGION)), null, 'regions that add up to more overlap');
});

test('split: the most detail wins over a subtotal, and a sum under a tagging word is no part', () => {
  const rows: Array<[string | null, number, number]> = [[null, 1000, 900], ['AirMember', 400, 380], ['LandMember', 350, 310], ['AirAndLandMember', 750, 690], ['SeaMember', 250, 210]];
  const p = shown(report(rows))!;
  assert.deepEqual(p.list.map((x) => x.name), ['Air', 'Land', 'Sea']);
  assert.equal(p.rest, undefined);
  assert.equal(partNamed(partsInReport(report(rows)).sets, 'Air Land', 'Acme')?.own, 'Air And Land', 'a division that is a sum of others still has its page');
  assert.equal(names(report([[null, 1000, 900], ['ReportableSegmentAggregationBeforeOtherOperatingSegmentMember', 930, 820], ['OtherOperatingSegmentsMember', 70, 80]])), null);
  // The subtotal goes too when something else is missing.
  const near = shown(report([[null, 1000, 900], ['AirMember', 600, 540], ['LandMember', 230, 205], ['SeaMember', 160, 150], ['LandAndSeaMember', 390, 355]]))!;
  assert.deepEqual(near.list.map((x) => x.name), ['Air', 'Land', 'Sea']);
  addsUp(near);
});

test('split: a part that is new this year needs no figure for the year before', () => {
  const html = report([[null, 1000, 900], ['AirMember', 700, 600], ['LandMember', 250, 300], ['SeaMember', 50, 7]]).replace(/<td><ix:nonFraction contextRef="c3b"[\s\S]*?<\/td>/, '<td>—</td>');
  const p = shown(html)!;
  assert.deepEqual(p.list.at(-1), { name: 'Sea', value: 50e6, prior: 0 });
  addsUp(p);
});

test('split: one that says nothing is passed over for the next', () => {
  const region = report([[null, 1000, 900], ['EuropeMember', 600, 500], ['AsiaMember', 400, 400]], REGION);
  for (const [a, b, why] of [['MainThing', 'SideThing', 'nearly the whole company'], ['SalesAndOtherOperating', 'OtherIncome', 'lines of the income statement'], ['Product', 'Collaboration', 'kinds of accounting'], ['Primary', 'AllOther', 'no word on what it is']] as const) {
    const top = why === 'nearly the whole company' ? 960 : 880;
    const weak = report([[null, 1000, 900], [`${a}Member`, top, top - 100], [`${b}Member`, 1000 - top, 1000 - top]], why === 'nearly the whole company' || a === 'Primary' ? undefined : PRODUCT);
    assert.equal(shown(weak), null, why);
    assert.equal(shown(both(weak, region))?.by, 'region', why);
  }
});

test('split: too many parts become the largest ones and everything else', () => {
  const rows = Array.from({ length: 11 }, (_, i): [string, number, number] => [`${'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliet Kilo'.split(' ')[i]}Member`, 200 - i * 10, 180 - i * 10]);
  const total = (k: 1 | 2) => rows.reduce((n, r) => n + r[k], 0);
  const html = report([[null, total(1), total(2)], ...rows]);
  const p = shown(html)!;
  assert.deepEqual([p.list.length, p.list[0].name, p.rest?.name], [7, 'Alpha', 'Everything else']);
  addsUp(p);
  const own = partNamed(partsInReport(html).sets, 'Kilo', 'Acme')!;
  assert.ok(own.list.some((x) => x.name === own.own), 'the part a page is about is never folded');
  addsUp(own);
});

test('split: what the company calls the remainder is the rest', () => {
  const office = shown(report([[null, 1000, 900], ['AirMember', 600, 540], ['LandMember', 350, 310], ['CorporateAndOtherMember', 50, 50]]))!;
  assert.deepEqual([office.list.length, office.rest], [2, { name: 'Head office and other', value: 50e6, prior: 50e6 }]);
  const other = shown(report([[null, 1000, 900], ['AirMember', 600, 540], ['LandMember', 350, 310], ['AllOtherMember', 50, 50]]))!;
  assert.equal(other.rest?.name, 'Everything else');
  assert.deepEqual(names(report([[null, 1000, 900], ['AirMember', 600, 540], ['CorporateBankingMember', 400, 360]])), ['Air', 'Corporate Banking'], 'a business with "corporate" in its name');
});

test('names: as a person wrote them in the row', () => {
  const row = (label: string) => names(report([[null, 1000, 900], ['XMember', 600, 540], ['LandMember', 400, 360]], PRODUCT).replace('<td>X</td>', `<td>${label}</td>`))?.[0];
  for (const [label, name] of [
    ['Supply Lines (&#8220;SL&#8221;)', 'Supply Lines'], ['U.S.Domestic Package', 'U.S. Domestic Package'], ['Wholesale sales and revenues', 'Wholesale'], ['Retail bicycle sales, net', 'Retail bicycle'],
    ['Recycling Processing and Sales', 'Recycling Processing and Sales'], ['Purchased tin<sup>a</sup>', 'Purchased tin'], ['Acme Services total', 'Acme Services'], ['Total sprockets', 'Sprockets'], ['Pharmaceutical segment', 'Pharmaceuticals'], ['U.S.', 'US'],
  ]) assert.equal(row(label), name, label);
});

test('names: from a tag, as the report writes them', () => {
  const tag = (member: string, said: string) => names(columns(report([[null, 1000, 900], [member, 600, 540], ['LandMember', 400, 360]]), said))?.[0];
  assert.equal(tag('A.PacificMember', 'Our regions are Asia Pacific and Land.'), 'Asia Pacific');
  assert.equal(tag('AcmeCoFoodsMember', 'Sales of AcmeCo Foods rose.'), 'AcmeCo Foods');
  assert.equal(tag('BobsClubUSMember', 'Sales of Bob’s Club U.S. rose.'), 'Bob’s Club U.S.');
  assert.equal(tag('CDBUMember', 'Our Core Data Center Business Unit (“CDBU”) grew.'), 'Core Data Center Business Unit');
  assert.equal(tag('MCBUMember', 'the Mobile and Client Business Unit (MCBU) grew.'), 'Mobile and Client Business Unit');
  assert.equal(tag('AMIMember', 'We report AM International (“AMI”) apart.'), 'AM International');
  assert.equal(tag('ESPMember', 'Nothing explains it.'), 'ESP');
  // A tag every company shares is in the tag maker's words. Without them in the report, nobody at the company calls it that.
  const shared = (said: string) => names(columns(report([[null, 1000, 900], ['BankServicingMember', 600, 540], ['LandMember', 400, 360]]), said).replace('x:BankServicing', 'us-gaap:BankServicing').replace(/x:BankServicing/g, 'us-gaap:BankServicing'));
  assert.equal(shared('Land did well.'), null);
  assert.deepEqual(shared('Bank servicing and land did well.'), ['Bank Servicing', 'Land']);
  assert.equal(memberName('us-gaap:NonUsMember'), 'Outside the US');
  assert.equal(memberName('us-gaap:ProductAndServiceOtherMember'), 'Other');
});

test('report: total sales come with their days, a utility’s too, and not from a rounded sentence', () => {
  const utility = report([[null, 6701, 6247]], undefined, 'us-gaap:RegulatedAndUnregulatedOperatingRevenue');
  const contracts = report([[null, 6100, 6000]]);
  const { sales } = partsInReport(both(utility, contracts));
  assert.deepEqual(sales, { value: 6701e6, prior: 6247e6, period: 'quarter', end: END, currency: 'USD', days: [92, 92] });
  const rounded = report([[null, 6800, 6200]], undefined, 'us-gaap:RegulatedAndUnregulatedOperatingRevenue').replace(/decimals="-6"/g, 'decimals="-8"');
  assert.equal(partsInReport(both(rounded, utility)).sales?.value, 6701e6);
});

test('report: a kind of table or a subtotal is no part', () => {
  const by = (name: string) => chooseParts(partsInReport(report([[null, 100, 90], [name, 60, 45], ['LandMember', 40, 45]], PRODUCT)).sets);
  assert.ok(by('AirMember'));
  assert.equal(by('RevenueByClientTypeMember'), null);
  assert.equal(by('TotalrevenuesexcludingreimbursablerevenuesMember'), null);
});

test('report: a division that is most of the company is opened when its regions add up', () => {
  const region = (m: string, now: number, before: number) => report([[m, now, before]], REGION).replace(/<\/xbrli:segment>/g, '<xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">x:CareMember</xbrldi:explicitMember></xbrli:segment>')
    .replace(/id="([^"]+)"/g, `id="${m}$1"`).replace(/contextRef="([^"]+)"/g, `contextRef="${m}$1"`).replace(/unitRef="([^"]+)"/g, `unitRef="${m}$1"`);
  const base = report([[null, 100, 96], ['CareMember', 80, 78], ['PetsMember', 20, 18]]);
  const names = (html: string) => chooseParts(partsInReport(html).sets)!.list.map((p) => p.name).sort();
  assert.deepEqual(names(base + region('NorthMember', 50, 45) + region('SouthMember', 30, 33)), ['North', 'Pets', 'South']);
  assert.deepEqual(names(base + region('NorthMember', 50, 45) + region('SouthMember', 20, 33)), ['Care', 'Pets'], 'the regions miss a part');
});

test('report: its cover says which quarter of its own year it is about', () => {
  const cover = (tag: string, text: string) => `<ix:nonNumeric contextRef="c" name="dei:${tag}">${text}</ix:nonNumeric>`;
  assert.deepEqual(fiscalOf(cover('DocumentFiscalYearFocus', '2027') + cover('DocumentFiscalPeriodFocus', 'Q3') + cover('DocumentPeriodEndDate', 'October 31, 2026')), { year: 2027, quarter: 3, end: '2026-10-31' });
  assert.equal(fiscalOf('<p>none</p>'), null);
});
