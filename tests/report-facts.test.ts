import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgar } from '@/lib/agents/edgar';
import { chooseParts, oneOffsIn, partNamed, partsInReport, trafficIn } from '@/lib/agents/report-facts';
import { concept, entity, fakeHttp, mission, submissions } from './fixtures/builders';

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

test('report: one-time amounts need a sentence with dollars', () => {
  assert.deepEqual(oneOffsIn('Sales rose on strong demand for our products and services.'), []);
  const found = oneOffsIn('During the three months ended September 30, 2026, we reversed $475 million of regulatory credits revenue recognized in earlier periods.');
  assert.deepEqual(found.map((o) => [o.what, o.on, o.amount]), [['credits', 'sales', -475e6]]);
});

test('release: visits and spend per visit are read together or not at all', () => {
  assert.equal(trafficIn('Comparable sales grew 5.6 percent.'), null);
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
