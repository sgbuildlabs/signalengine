import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRelease } from '@/lib/agents/release-text';
import { buildBrief, shownFacts } from '@/lib/readout/brief';
import { partsLine } from '@/lib/readout/explain';
import { even } from '@/lib/readout/known';
import { salesForecast } from '@/lib/readout/quotes';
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

test('a range or a floor is a goal, not a figure that was reached', () => {
  const statement = ['CONSOLIDATED STATEMENTS OF OPERATIONS', '(in millions, except per share data)', 'Three Months Ended Nine Months Ended', '2026 2025 2026 2025', 'Net sales 11,000 10,000 32,000 30,000', 'Other assets 1,111 1,112 1,113 1,114', 'Other debts 2,111 2,112 2,113 2,114'].join('\n');
  const said = (...body: string[]) => readRelease(['Example Corp Reports Third Quarter 2026 Results', ...body, statement].join('\n'), 'Example Corp').said.find((s) => s.about === 'comparable')?.text;
  assert.equal(said('Net sales increased 10% to $11.0 billion.', 'Organic growth of 13-15%'), undefined);
  assert.match(said('Net sales increased 10% to $11.0 billion.', 'Organic sales increased 7%.') ?? '', /7%/);
});

test('a comparison over another quarter does not say who is late, and growth is rounded once', () => {
  const other = acme(10, [], [field(30, 28, [27, 28, 29, 30], '2026-03-31')]);
  assert.doesNotMatch(other.text, /most of them have reported/);
  assert.match(other.text, /in the quarter around March 2026/);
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

test('its own sales forecast is one with a figure for sales', () => {
  for (const s of ['We expect revenue of $2 billion.', 'The Company expects net sales growth of 3% to 4%.']) assert.ok(salesForecast(s, ['Acme']), s);
  for (const s of ['We raised our outlook for comparable sales growth to 1.2% - 1.6%.', 'We expect Sales & Marketing expenses of $300 million.', 'We expect operating margin of 20 percent of revenue.', 'We expect cost of sales of $4 billion.', 'We expect Capital Markets revenue within a range of $90 million to $105 million.', 'Adjusted sales are expected to increase between 6% and 8%.']) assert.ok(!salesForecast(s, ['Acme']), s);
  assert.match(acme(3, [['outlook', 'We raised our outlook for net sales growth to 1.2% - 1.6%.']]).text, /Compare them with its own forecast for sales, further down/);
  assert.doesNotMatch(acme(-10, [['outlook', 'We expect Sales & Marketing expenses of $300 million.']]).text, /own forecast/);
});

test('what the divisions brought is told with what happened outside them', () => {
  const parts = (list: Array<[string, number, number]>, total: number, before: number): Parts => ({ by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total, before, list: list.map(([name, value, prior]) => ({ name, value, prior })) });
  assert.match(partsLine(parts([['Industry', 3.0e9, 2.8e9], ['Transport', 2.0e9, 1.933e9], ['Head office and other', 0.1e9, 0.3e9]], 5.1e9, 5.033e9)) ?? '', /together added \$267M, but sales outside them fell \$200M/);
  assert.match(partsLine(parts([['Refinery', 2.4e9, 1.23e9], ['Airline', 17e9, 14.66e9]], 19.4e9, 15.89e9)) ?? '', /^Airline brought in \$2\.34B of the \$3\.51B growth, and Refinery \$1\.17B/);
});

const divisions = (...list: Array<[string, number, number]>): Parts => ({ by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total: list.reduce((n, x) => n + x[1], 0) * 1e6, before: list.reduce((n, x) => n + x[2], 0) * 1e6, list: list.map(([name, v, p]) => ({ name, value: v * 1e6, prior: p * 1e6 })) });

test('the largest part has the word: with its amount, or when it goes the other way', () => {
  assert.equal(partsLine(divisions(['Air', 1160, 1000], ['Fuel', 180, 100])), 'Air brought in $160M of the $240M growth, and Fuel $80M');
  assert.equal(partsLine(divisions(['US', 967, 1000], ['Africa', 200, 130], ['Services', 30, 60], ['Asia', 210, 150])), 'Africa grew 54% while US fell 3.3%');
  assert.equal(partsLine(divisions(['Energy', 679, 262], ['Urban', 2330, 2340], ['Mission', 714, 761])), 'Only Energy grew, by $417M');
});

test('how long sales have been falling is a number, and then it is no bad quarter', () => {
  assert.match(acme(-8, [], [], [5, 4, 3, -3, -4]).summary, /Revenue has been below a year earlier for 3 quarters in a row/);
  assert.doesNotMatch(acme(-8, [], [], [5, 4, 3, 2, -4]).summary, /in a row/);
  assert.match(acme(-8, [], [], [5, -0.3, 3, 2, 4]).summary, /Revenue was below a year earlier in 2 of the last 6 quarters\./, 'a small fall is a fall');
});

test('growth that was much faster a quarter ago is told next to the new figure', () => {
  assert.match(acme(6.4, [], [], [6, 5, 5, 6, 27]).summary, /27%/);
  assert.match(acme(6.4, [], [], [6, 5, 5, 6, 7]).summary, /The quarter before, revenue grew 7%\./);
  assert.doesNotMatch(acme(-35, [], [], [55, 40, -21, -30, -18]).text, /its sales grew/, 'a smaller fall is no growth');
});

test('a public record from today does not make the figures newer', () => {
  const trials = doc({ id: 't', source: 'TRIALS', title: 'Acme leads 9 clinical trials recruiting now', url: 'https://clinicaltrials.gov/x', published_at: '2026-12-19', record: { kind: 'trials', unit: 'count', value: 9, prior: null } });
  const why = acme(10, [], [trials]).sure!.numbers.why;
  assert.match(why, /^from its own filings, the newest from September 2026, and from ClinicalTrials/);
});

