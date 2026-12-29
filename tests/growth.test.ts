import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRelease } from '@/lib/agents/release-text';
import { buildBrief, shownFacts } from '@/lib/readout/brief';
import { market } from '@/lib/readout/claims';
import { lowPart, partsLine, partsSaid, reasonIn, topPart } from '@/lib/readout/explain';
import { besideOf, changeIn, countedOf, even, type Known, likeOf, salesForecast } from '@/lib/readout/point';
import type { EvidenceItem, HistoryPoint, Parts, RunRecord, Said } from '@/lib/types/contracts';
import saved from './fixtures/briefs.json';

const base = (saved as unknown as Record<string, RunRecord>).stripe;
const doc = (more: Partial<EvidenceItem>): EvidenceItem => ({ id: JSON.stringify(more).slice(0, 60), source: 'EDGAR', title: 'Acme: Quarterly report (10-Q)', url: 'https://www.sec.gov/q', published_at: '2026-10-25', ...more });
/** Sales of $10B a year ago, and the growth rates of the quarters before, the oldest first. */
function acme(change: number, said: Array<[Said['about'], string]>, more: EvidenceItem[] = [], history: number[] = [], quote = 'x') {
  const ends = ['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map((d) => `${d}T00:00:00Z`);
  const points = [...history, change].map((value, i, all) => ({ ts: ends[ends.length - all.length + i], value }));
  const evidence = [doc({ id: 'sales', figure: { kind: 'sales', value: 1e10 * (1 + change / 100), prior: 1e10, change, currency: 'USD', period: 'quarter', end: '2026-09-30' } }),
    doc({ id: 'release', event: '2.02', url: 'https://www.sec.gov/r', published_at: '2026-10-20', opened: true, quote, said: said.map(([about, text]) => ({ about, text })) }), ...more];
  const signal = history.length ? [{ ...base.raw_signals[0], source: 'EDGAR', signal_type: 'revenue_growth', raw_value: change, timestamp: ends[5] }] : [];
  const b = (goal: 'sell' | 'compete' = 'sell') => buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', legal_name: undefined, cik: '1' }, evidence, sources: base.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)),
    raw_signals: signal, series: history.length ? [{ signal_type: 'revenue_growth', points: points.slice(0, -1) }] : [] } as unknown as RunRecord, goal);
  const page = b();
  return { ...page, compete: b('compete'), text: JSON.stringify([page.headline, page.summary, page.steps, b('compete').steps, page.signs, page.sure, page.exhibit, shownFacts(page)]) };
}
const field = (own: number, median: number, names: number[], until = '2026-09-30', group = 'software makers'): EvidenceItem => doc({ id: 'peers', source: 'PEERS', title: `The middle company in its field grew ${median}%, Acme grew ${Math.round(own)}%: out of 24 other ${group} grew`, published_at: until,
  record: { kind: 'peers', unit: 'percent', value: own, prior: median, weighted: median, of: 24, until, names: names.map((value, i) => ({ name: `Rival ${i}`, value })) } });

test('a gap to existing locations is laid to openings only when the release names them', () => {
  const same: [Said['about'], string] = ['comparable', 'Comparable store sales increased 1.8%.'];
  const plain = acme(9.3, [same]);
  assert.match(plain.headline, /9\.3%.*1\.8%/);
  assert.match(plain.summary, /The locations it already had grew 1\.8%\. The rest of the growth came from elsewhere\./);
  assert.doesNotMatch(plain.text, /(?:comes from|in charge of new|where it) openings?|new locations|runs out of places/);
  assert.match(acme(9.3, [same, ['sales_reason', 'Net sales increased 9.3%, driven by new store openings.']]).summary, /growth comes from openings/);
  const fuel = acme(3, [['comparable', 'Identical sales without fuel increased 0.1%.']]);
  assert.match(fuel.summary, /already had were flat without fuel/);
  assert.match(fuel.text, /came from fuel, openings, something it bought or other sales/);
});

test('a range or a floor is a goal, not a figure that was reached', () => {
  for (const s of ['Organic growth of 13-15%', 'Organic growth of 13% to 15%', 'Organic sales growth of at least 5%']) assert.deepEqual([likeOf(s), changeIn(s)], [null, null], s);
  assert.doesNotMatch(acme(28, [['comparable', 'Organic growth of 13-15%']]).text, /15%/);
  assert.equal(changeIn('Sales changed −3%'), -3);
  const statement = ['CONSOLIDATED STATEMENTS OF OPERATIONS', '(in millions, except per share data)', 'Three Months Ended Nine Months Ended', '2026 2025 2026 2025', 'Net sales 11,000 10,000 32,000 30,000', 'Other assets 1,111 1,112 1,113 1,114', 'Other debts 2,111 2,112 2,113 2,114'].join('\n');
  const said = (...body: string[]) => readRelease(['Example Corp Reports Third Quarter 2026 Results', ...body, statement].join('\n'), 'Example Corp').said.find((s) => s.about === 'comparable')?.text;
  assert.equal(said('Net sales increased 10% to $11.0 billion.', 'Organic growth of 13-15%'), undefined);
  assert.match(said('Net sales increased 10% to $11.0 billion.', 'Organic sales increased 7%.') ?? '', /7%/);
});

test('a like-for-like figure is the one its own words stand next to', () => {
  assert.equal(besideOf('Reported sales growth of 14.5 percent; comparable sales growth of 7.0 percent', 'comparable'), 7);
  assert.equal(besideOf('Revenue increased 4% in U.S. dollars and 5% in local currency', 'currency'), 5);
  assert.equal(besideOf('Net sales rose 4.6%, while organic sales fell 3.6%', 'organic'), -3.6);
  assert.equal(likeOf('Sales increased 5.6% due to 3.1% organic growth and a 1.7-percentage-point benefit from acquisitions.', false)?.change, 3.1);
  assert.equal(likeOf('Sales increased 5.6%, driven by higher prices.', false), null);
  assert.match(acme(14.4, [['comparable', 'Reported sales growth of 14.5 percent; comparable sales growth of 7.0 percent']]).headline, /14%, but 7% on a comparable basis/);
});

test('growth of product sales on the whole total says that other revenue left it', () => {
  const s = 'Total third quarter product sales increased 13% to $8.3 billion.';
  assert.deepEqual(countedOf(s, 8.3e9, 6.8), { change: 13, how: 'without', words: 'counting product sales only' });
  assert.equal(countedOf(s, 9.1e9, 6.8), null, 'product sales are a part of the total');
});

test('the market is named only when most of the field stays together', () => {
  const k = (list: number[], more: Partial<Known> = {}) => ({ sales: { change: 10, prior: 1, end: '2026-09-30' }, compared: { own: 10, until: '2026-09-30' }, peers: { own: 10, median: 10, weighted: 10 }, rivals: { own: 10, list: list.map((value) => ({ name: 'x', value })) }, like: null, counted: null, commodity: false, ...more }) as unknown as Known;
  assert.equal(market(k([9, 10, 11, 12, 13])), true);
  assert.equal(market(k([39, 36, 10, 5.9, -4])), false);
  assert.equal(market(k([10, 10, 10])), false, 'too few to say');
  assert.equal(market(k([9, 10, 11, 12, 13], { like: { change: 3, how: 'underlying', words: 'without deals and currency' } })), false);
  // Whatever the headline is about, the words are about sales.
  assert.doesNotMatch(acme(10, [], [field(10, 10, [9, 10, 11, 12, 13])]).text, /(?:most|much) of this is the market/i);
});

test('behind its field says little where sales follow a market price', () => {
  const b = (group: string) => acme(9, [], [field(9, 25, [25, 24, 27, 30], '2026-09-30', group)]);
  assert.match(b('software makers').headline, /while its field grew/);
  assert.doesNotMatch(b('oil and gas producers').text, /closing that gap|market does not explain|whole trade/);
});

test('a comparison over another quarter does not say who is late, and growth is rounded once', () => {
  const other = acme(10, [], [field(30, 28, [27, 28, 29, 30], '2026-03-31')]);
  assert.doesNotMatch(other.text, /most of them have reported/);
  assert.match(other.text, /the last one we can compare it in/);
  const near = acme(14.46, [], [field(14.5, 6.6, [4, 6, 7, 20])]);
  assert.doesNotMatch(near.text, /Acme grew 15%/);
});

test('quarters with another number of weeks than a year earlier do not set the pace', () => {
  const at = (ts: string, value: number): HistoryPoint => ({ ts: `${ts}T00:00:00Z`, value }) as HistoryPoint;
  const all = [at('2025-04-25', 4), at('2025-07-25', 5), at('2025-10-24', 6), at('2026-01-23', 6), at('2026-04-24', 6), at('2026-07-31', 14), at('2026-10-30', 4.5)];
  assert.ok(!even(all).some((p) => p.value === 14));
  assert.equal(even(all).length, 6);
});

test('growth that halves over two quarters is called slowing', () => {
  assert.match(acme(1.1, [], [], [2, 3, 9, 9.4, 5]).text, /9\.4% two quarters before/);
  assert.doesNotMatch(acme(1.1, [], [], [2, 3, 1, 9.4, 5]).text, /slow/, 'one strong quarter is no pace');
});

test('with an extra week the next quarter is measured on its own', () => {
  const sales = doc({ id: 'long', figure: { kind: 'sales', value: 1.155e10, prior: 1e10, change: 15.5, currency: 'USD', period: 'quarter', end: '2026-09-30', days: [98, 91] } });
  const week = buildBrief({ ...base, created_at: '2026-12-20T00:00:00Z', entity: { ...base.entity, name: 'Acme', cik: '1' }, evidence: [sales], raw_signals: [], series: [] } as unknown as RunRecord, 'compete');
  assert.match(JSON.stringify(week.steps), /rate per day this time/);
  assert.doesNotMatch(JSON.stringify([week.steps, week.signs]), /extra week again/);
});

test('its own sales forecast is one with a figure for sales', () => {
  for (const s of ['We expect revenue of $2 billion.', 'The Company expects net sales growth of 3% to 4%.', 'We raised our outlook for comparable sales growth to 1.2% - 1.6%.']) assert.ok(salesForecast(s), s);
  for (const s of ['We expect Sales & Marketing expenses of $300 million.', 'We expect operating margin of 20 percent of revenue.', 'We expect cost of sales of $4 billion.']) assert.ok(!salesForecast(s), s);
  assert.match(acme(3, [['outlook', 'We raised our outlook for net sales growth to 1.2% - 1.6%.']]).text, /It has raised its own sales forecast/);
  assert.doesNotMatch(acme(-10, [['outlook', 'We expect Sales & Marketing expenses of $300 million.']]).text, /own forecast/);
});

test('the parts a release names are told, unless it names none', () => {
  assert.equal(partsSaid('Total revenue was up 24%, with product revenue up 32% and services revenue up 1%.'), 'Product revenue grew 32% and services revenue grew 1%.');
  const page = (s: string) => acme(5.4, [['regions', s]]).text;
  assert.match(page('Total revenues increased 5.4%, driven by growth in the Clinic and Insurance segments.'), /growth in the Clinic and Insurance segments/);
  assert.doesNotMatch(page('Total revenues increased 5.4%, reflecting increases in all operating segments.'), /It says where/);
});

test('what the divisions brought is told with what happened outside them', () => {
  const parts = (list: Array<[string, number, number]>, total: number, before: number): Parts => ({ by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total, before, list: list.map(([name, value, prior]) => ({ name, value, prior })) });
  assert.match(partsLine(parts([['Industry', 3.0e9, 2.8e9], ['Transport', 2.0e9, 1.933e9], ['Head office and other', 0.1e9, 0.3e9]], 5.1e9, 5.033e9)) ?? '', /together added \$267M, but sales outside them fell \$200M/);
  assert.match(partsLine(parts([['Refinery', 2.4e9, 1.23e9], ['Airline', 17e9, 14.66e9]], 19.4e9, 15.89e9)) ?? '', /^Airline brought in \$2\.34B of the \$3\.51B growth, and Refinery \$1\.17B/);
});

const divisions = (...list: Array<[string, number, number]>): Parts => ({ by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total: list.reduce((n, x) => n + x[1], 0) * 1e6, before: list.reduce((n, x) => n + x[2], 0) * 1e6, list: list.map(([name, v, p]) => ({ name, value: v * 1e6, prior: p * 1e6 })) });
const quarterBefore = (text: string) => doc({ id: 'release2', event: '2.02', url: 'https://www.sec.gov/r2', published_at: '2026-07-21', said: [{ about: 'comparable', text }] });

test('growth was not everywhere only when a named part stood still or fell', () => {
  assert.equal(lowPart(divisions(['Air', 70, 50], ['Land', 43, 40])), null, 'both grew');
  assert.equal(lowPart(divisions(['Air', 70, 50], ['Land', 35, 40]))?.name, 'Land');
  assert.equal(topPart(divisions(['Air', 55, 50], ['Land', 60, 40]))?.name, 'Land');
  assert.equal(lowPart(divisions(['US', 967, 1000], ['Africa', 200, 130], ['Services', 30, 60], ['Asia', 210, 150]))?.name, 'US', 'the part the summary names');
});

test('the largest part has the word: with its amount, or when it goes the other way', () => {
  assert.equal(partsLine(divisions(['Air', 1160, 1000], ['Fuel', 180, 100])), 'Air brought in $160M of the $240M growth, and Fuel $80M');
  assert.equal(partsLine(divisions(['US', 967, 1000], ['Africa', 200, 130], ['Services', 30, 60], ['Asia', 210, 150])), 'Africa grew 54% while US fell 3.3%');
  assert.equal(partsLine(divisions(['Energy', 679, 262], ['Urban', 2330, 2340], ['Mission', 714, 761])), 'Only Energy grew, by $417M');
});

test('a reported slowdown is not told as one when the like-for-like figure held', () => {
  const slow = (now: string, before: string) => acme(2.3, [['comparable', now]], [quarterBefore(before)], [8, 9, 9.5, 9, 7]).text;
  assert.match(slow('Organic sales grew 2.1%.', 'Organic sales grew 6%.'), /slowed/);
  assert.doesNotMatch(slow('Organic sales grew 2.1%.', 'Organic sales grew 2.2%.'), /slow/);
});

test('how long sales have been falling is a number, and then it is no bad quarter', () => {
  assert.match(acme(-8, [], [], [5, 4, 3, -3, -4]).summary, /Revenue has been below a year earlier for 3 quarters in a row/);
  assert.doesNotMatch(acme(-8, [], [], [5, 4, 3, 2, -4]).summary, /below a year earlier/);
});

test('growth that was much faster a quarter ago is told next to the new figure', () => {
  assert.match(acme(6.4, [], [], [6, 5, 5, 6, 27]).summary, /27%/);
  assert.doesNotMatch(acme(6.4, [], [], [6, 5, 5, 6, 7]).summary, /quarter before/);
  assert.doesNotMatch(acme(-35, [], [], [55, 40, -21, -30, -18]).text, /its sales grew/, 'a smaller fall is no growth');
});

test('a reason keeps its direction, and one that is not the first thing said is left out', () => {
  assert.match(acme(39, [['sales_reason', 'Revenue increased 39%, driven primarily by Airol and Landol.']]).text, /It says the growth came from “Airol and Landol”/);
  assert.doesNotMatch(acme(-0.2, [['sales_reason', 'Revenue was flat, reflecting lower sales of vaccines, largely offset by higher sales of tablets.']]).text, /vaccines/);
  assert.equal(reasonIn('Sales grew, driven by strong execution in infrastructure, and double-digit growth in cloud applications.'), null);
  assert.equal(reasonIn('Sales grew, driven by strong execution and higher prices.')?.text, 'higher prices');
});

test('service up and equipment down are both said', () => {
  assert.equal(partsSaid('Mobility service revenue growth of 2.9 percent was offset by a 9.0 percent year-over-year decline in equipment revenue.'), 'Mobility service revenue grew 2.9% and equipment revenue fell 9%.');
});

test('a forecast that is given next to the one before it was raised or lowered', () => {
  const moved = (text: string) => { const r = acme(10, [['outlook', text]]); return /it has (raised|lowered)/.exec(r.signs.map((s) => s.text).join(' '))?.[1] ?? null; };
  assert.equal(moved('Revenue of $43.0 billion to $43.3 billion, compared to prior guidance of $42.3 billion to $42.8 billion'), 'raised');
  assert.equal(moved('Total sales of approximately $91.5 billion (previously $92.0 billion)'), 'lowered');
  assert.equal(moved('Revenue of $42.0 billion to $43.3 billion, compared to prior guidance of $42.3 billion to $42.8 billion'), null, 'a wider range went neither way');
});

test('a public record from today does not make the figures newer', () => {
  const trials = doc({ id: 't', source: 'TRIALS', title: 'Acme leads 9 clinical trials recruiting now', url: 'https://clinicaltrials.gov/x', published_at: '2026-12-19', record: { kind: 'trials', unit: 'count', value: 9, prior: null } });
  const why = acme(10, [], [trials]).sure!.numbers.why;
  assert.match(why, /^from its own filings, the newest from September 2026, and from ClinicalTrials/);
});

test('a release that names a reason is never said to give none', () => {
  const b = acme(0.02, [['sales_reason', 'The increase in revenue was driven by the acquisition of Brightline.']]);
  assert.match(b.summary, /names “the acquisition of Brightline” as a reason/);
});
