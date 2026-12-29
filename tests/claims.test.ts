import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBrief, type Fact, shownFacts } from '@/lib/readout/brief';
import type { Goal } from '@/lib/readout/brief-copy';
import { broken, checkClaims, CLAIMS, type Ctx, keep, sentencesOf, topJob, type Violation } from '@/lib/readout/claims';
import { diagnose, type Known, learn } from '@/lib/readout/point';
import { contact } from '@/lib/readout/steps';
import { wordCount } from '@/lib/readout/words';
import type { EvidenceItem, Figure, OneOff, Part, RunRecord, Said } from '@/lib/types/contracts';
import saved from './fixtures/briefs.json';

/** The same numbers every time, so a failure can be looked at again. */
function dice(seed: number) {
  let s = seed;
  const next = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  return { chance: (p: number) => next() < p, between: (a: number, b: number) => a + next() * (b - a), pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] };
}
const NOW = Date.parse('2026-12-20T00:00:00Z');
const base = (saved as unknown as Record<string, RunRecord>).stripe;
const ENDS = ['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map((d) => `${d}T00:00:00Z`);
const doc = (more: Partial<EvidenceItem>): EvidenceItem => ({ id: JSON.stringify(more).slice(0, 60), source: 'EDGAR', title: 'Acme: Quarterly report (10-Q)', url: 'https://www.sec.gov/q', published_at: '2026-10-25', ...more });
const figure = (kind: Figure['kind'], value: number, prior: number, more: Partial<Figure> = {}): Figure => ({ kind, value, prior, change: prior > 0 && value > 0 ? (value / prior - 1) * 100 : null, currency: 'USD', period: 'quarter', end: '2026-09-30', ...more });
const REASONS = ['Sales changed, driven by higher prices.', 'Sales changed, driven by higher volume and higher prices, partially offset by currency.', 'Sales changed, driven by growth in our North segment.', 'Sales changed, reflecting strong execution.', 'Sales changed, due to the sale of the Lakes business.', 'Sales changed, due to store closures.',
  'Sales changed, driven by the acquisition of Brightline.', 'Sales changed 3% from the prior quarter, driven by higher rates.', 'Sales changed, driven by 3.1% organic growth and a 1.7-percentage-point benefit from acquisitions.', 'Sales changed, driven by higher surcharges, 6% volume growth, core pricing gains and increased other revenue.', 'Sales changed, driven by new restaurant openings and higher comparable sales.',
  'Sales changed, reflecting an operational decrease of $57 million and an unfavorable impact of foreign exchange of $15 million.', 'Sales changed, primarily reflecting higher defense volume and less favorable delivery mix.', 'Sales changed, driven by double-digit growth in cloud applications from new and existing customers, which more than offset lower license sales.',
  'Sales changed, driven by new restaurant openings and higher prices.', 'Sales changed, driven by growth in equipment revenues, which include the impact of the Company’s first-quarter acquisition of Brightline’s fiber business.',
  'Sales changed, on a volume increase of 3% year-over-year, and higher fuel surcharges.', 'Sales changed, primarily from lower royalty revenue, partially offset by higher advertising funds.', 'Sales changed, driven by growth in the North and South, partially offset by a decline in China.', 'Sales changed, driven by our 13th consecutive quarter of growth.'];
const OVERHEADS = ['Operating expenses increased 14%, driven by higher compensation.', 'Operating expenses increased 7.1 percent primarily due to the impact of the Brightline acquisition, as well as higher compensation.', 'Operating expenses decreased 2%, reflecting an 8% reduction in headcount.'];
const TRADES = ['US firms in finance and insurance rate their outlook 60 of 100', '20% of US firms in utilities use AI', '20% of US firms in manufacturing use AI', '20% of US firms in retail trade use AI'];
const PROFIT = ['Operating profit fell, due to higher wages.', 'Operating profit rose, driven by a goodwill impairment a year ago.', 'Operating profit rose, driven by lower freight costs.', 'Operating profit fell, driven by the decrease in the pension adjustment.', 'Operating margin decreased, due to the decrease in the FAS/CAS operating adjustment.', 'Gross margin increased, primarily driven by a favorable change in mark-to-market impacts from commodity derivatives.', 'Operating profit rose, driven by higher prices, tariff refunds and lower commodity costs, which more than offset higher wages.', 'Operating profit fell, due to a restructuring charge.'];
const COMPARABLE = ['Comparable sales increased 2.1%.', 'Comparable sales decreased 4%.', 'Organic sales grew 3%.', 'Excluding fuel, sales increased 0.5%.', 'On a pro forma basis, revenue was consistent with the prior year.', 'Comparable restaurant sales increased 1.1%.', 'Identical sales without fuel increased 0.1%.',
  'Organic growth of 13-15%.', 'Reported sales growth of 14.5 percent; comparable sales growth of 7.0 percent', 'Sales increased 5.6% due to 3.1% organic growth and a 1.7-percentage-point benefit from acquisitions.', 'Revenue increased 4% in U.S. dollars and 5% in local currency.',
  'Organic sales declined 1.3 percent, including an approximately 270 basis point headwind from the China disruption, as well as inventory movements.', 'Comparable sales, including e-commerce, increased 2.4%.', 'Organic sales, which exclude acquisitions and foreign currency, grew 7%.', 'Organic sales increased 18%, reflecting the impact of lapping an inventory drawdown in the year-ago quarter.', 'Same-store revenue of $300 million in the current quarter, an increase of 1%.'];
const BOSSES = ['On December 1, 2026, the Board appointed Jane Roe as Chief Executive Officer, effective January 1, 2027.', 'On December 1, 2026, John Doe, Chief Executive Officer, resigned due to violations of the Code of Conduct.', 'On December 1, 2026, John Doe notified the Company that he will retire as Chief Financial Officer, effective March 31, 2027.',
  'On December 1, 2026, Jane Roe was appointed Chief Financial Officer, effective immediately.', 'On December 1, 2026, John Doe, Special Advisor to the Chief Executive Officer, notified the Company of his intention to retire, effective December 31, 2026.', 'On December 1, 2026, John Doe, Chief Financial Officer, resigned effective immediately.',
  // What would happen, two jobs with two dates, a last day beside a first one, a unit, somebody already in the job, leave, the board.
  'If Mr. Doe’s service as Chief Executive Officer is terminated in an Involuntary Termination, any PSUs will be deemed earned.', 'Upon the retirement of the CEO, the Company may provide office support for three years.', 'Upon a termination for any reason, other than for cause, the participant will receive pro-rata vesting.',
  'On December 1, 2026, the Board elected Jane Roe as President and Chief Operating Officer, effective January 1, 2027 until February 9, 2027, and as President and Chief Executive Officer, effective as of February 10, 2027.',
  'The Board appointed Jane Roe as Chief Financial Officer of the Company, effective as of February 3, 2027. Ms. Roe will succeed John Doe, who will cease to serve as Chief Financial Officer effective as of February 2, 2027.',
  'On December 1, 2026, Jane Roe was appointed Interim Chief Financial Officer, effective immediately.', 'John Doe resigned from his position as Burger Barn CEO and all other positions with the Company effective December 1, 2026.',
  'The Board appointed Jane Roe, currently the Company’s Chief Financial Officer, as the Company’s Chief Operating Officer & Chief Financial Officer, effective as of December 1, 2026.',
  'John Doe, Chief Financial Officer of the Company, would retire from his role as Chief Financial Officer in February 2027. The Company expects that Jane Roe will serve as Chief Financial Officer upon Mr. Doe’s retirement.',
  'On December 1, 2026, the Company announced that John Doe, Chief Executive Officer, will take a temporary medical leave from his role.', 'He was also appointed to serve as a member of the Audit Committee of the Board, effective January 1, 2027.', 'John Doe will step down as Executive Chair of the Board, effective December 31, 2026.',
  // Leaders below the top, a deal behind a departure, a start some months ago, a committee that decides on pay.
  'On December 1, 2026, Jane Roe was appointed Chief Operating Officer, effective immediately.', 'John Doe, President of North, notified the Company that he will retire, effective January 31, 2027.', 'Ann Poe, Chief Marketing Officer, resigned from her position as Chief Marketing Officer effective December 1, 2026, in connection with the closing of the Lakes Transaction.',
  // A list of offices, a successor told in passing, a handover within the first week of the year.
  'Acme announced that the Board and John Doe, the Company’s Chair, Chief Executive Officer and President, have agreed that Mr. Doe will retire from the Company once a new chief starts.', 'John Doe will resign from his role as Chief Executive Officer on December 31, 2026, and Jane Roe, who currently serves as Chief Operating Officer of the Company, has been appointed CEO of the Company, effective January 1, 2027.',
  'Following the appointment of Jane Roe as the President and Chief Executive Officer of the Company, the Committee approved an award of stock units.', 'Mr. Fox will assume the role of Chief Financial Officer in March 2027, effective with Jane Roe’s transition to the role of Chief Executive Officer.', 'The Board has elected Jane Roe as chief executive officer (CEO) effective January 5, 2027. John Doe, currently CEO, will retire on that date.',
  'John Doe, Chief Financial Officer of the Company, resigned effective December 1, 2026, and the Board has asked Jane Roe to lead the finance team.',
  'The Board appointed Jane Roe as Chief Executive Officer, effective October 1, 2026.', 'The Compensation Committee of the Board approved a plan under which executives may elect to defer their salary.'];

/** A company as odd as the records allow: missing figures, losses, gains, parts that move apart, releases that were not read. */
function made(seed: number): RunRecord {
  const d = dice(seed);
  const prior = d.between(2e8, 9e9);
  const change = d.pick([-0.4, -0.12, -0.05, -0.015, 0, 0.004, 0.02, 0.045, 0.06, 0.1, 0.25, 0.9]) + d.between(-0.004, 0.004);
  const value = prior * (1 + change);
  const evidence: EvidenceItem[] = [doc({})];
  const names = ['North', 'South', 'Primary', 'All Other', 'Services'].slice(0, d.pick([2, 3, 5]));
  const list: Part[] = names.map((name, i) => { const p = i === names.length - 1 && d.chance(0.15) ? 0 : (prior / names.length) * (i ? 0.9 : 1.1); return { name, prior: p, value: p ? Math.max(0, p * (1 + change + d.between(-0.5, 0.5))) : value * 0.3 }; });
  // Whatever the parts miss is there for the page to find.
  const once: OneOff[] = d.chance(0.12) ? [{ what: d.pick(['bought', 'refund', 'credits']), on: 'sales', amount: value * d.between(-0.04, 0.06), name: 'Brightline', text: '' }] : [];
  if (d.chance(0.93)) evidence.push(doc({ id: 'sales', figure: figure('sales', value, prior, { ...(d.chance(0.08) && { days: d.pick([[98, 91], [91, 98]]) as [number, number] }), ...(d.chance(0.1) && { restated: true }) }), ...(once.length && { one_offs: once }),
    ...(d.chance(0.6) && { parts: { by: d.pick(['segment', 'region', 'product']), period: 'quarter', end: '2026-09-30', currency: 'USD', total: value * d.pick([1, 1, 1, 2]), before: prior, list } }) }));
  const margin = d.pick([0.001, 0.05, 0.2, 0.4]);
  const kind = d.pick(['operating_profit', 'operating_profit', 'pretax_profit'] as const);
  const [then, now] = [prior * margin * d.pick([1, 1, 1, -1]), value * margin * d.pick([1, 1.02, 1.3, 0.8, 0.02, 3, -1, -1.6])];
  if (d.chance(0.85)) evidence.push(doc({ id: 'profit', figure: figure(kind, now, then, { ...(d.chance(0.1) && now > 0 && { gain: { label: 'Gain on sale of Lakes', value: now * 0.6 } }) }) }));
  if (d.chance(0.5)) evidence.push(doc({ id: 'net', figure: figure('net_result', now * d.pick([0.7, 0.7, 1.5, -0.4]), then * d.pick([0.7, 0.7, 1.8, -0.7])) }));
  if (d.chance(0.3)) evidence.push(doc({ id: 'backlog', figure: figure('backlog', value * d.pick([0.05, 0.5, 4]), value * d.pick([0.04, 0.6, 3])) }));
  for (const cost of ['research_cost', 'overhead_cost'] as const) if (d.chance(0.3)) evidence.push(doc({ id: cost, figure: figure(cost, value * d.between(0.05, 0.3), prior * d.between(0.05, 0.3)) }));
  const said: Said[] = [];
  if (d.chance(0.6)) said.push({ about: 'sales_reason', text: d.pick(REASONS) });
  if (d.chance(0.3)) said.push({ about: d.pick(['profit_reason', 'margin_reason']), text: d.pick(PROFIT) });
  if (d.chance(0.25)) said.push({ about: 'comparable', text: d.pick(COMPARABLE) });
  if (d.chance(0.25)) said.push({ about: 'overheads', text: d.pick(OVERHEADS) });
  if (d.chance(0.2)) said.push({ about: 'regions', text: 'The increase was driven by growth in the North and several other places.' });
  if (d.chance(0.6)) evidence.push(doc({ id: 'field', source: 'SECTOR', title: d.pick(TRADES), url: 'https://www.census.gov/x' }));
  if (d.chance(0.15)) said.push({ about: 'outlook', text: d.pick(['For the fourth quarter, we expect revenue of $2 billion.', 'We expect operating margin of 20 percent of revenue.', 'We expect more headcount reductions.', 'We expect Sales & Marketing expenses of $300 million.', 'We raised our outlook for comparable sales growth to 1.2% - 1.6%.']) });
  if (d.chance(0.85)) evidence.push(doc({ id: 'release', event: '2.02', title: 'Acme: Quarterly results (8-K item 2.02)', url: 'https://www.sec.gov/r', published_at: '2026-10-20', ...(d.chance(0.7) && { opened: d.chance(0.7) }), said, ...(d.chance(0.15) && { traffic: { visits: d.between(-5, 5), spend: d.between(-3, 6) } }),
    ...(d.chance(0.7) && { results_dates: d.chance(0.2) ? ['2026-12-15', '2026-10-20', '2026-07-21', '2026-04-21', '2026-01-20'] : ['2026-10-20', '2026-07-21', '2026-04-21', d.pick(['2026-01-20', '2025-12-10']), '2025-10-21'] }) }));
  if (d.chance(0.35)) { const quote = d.pick(BOSSES); evidence.push(doc({ id: 'boss', event: '5.02', url: 'https://www.sec.gov/b', published_at: '2026-12-02', quote })); if (d.chance(0.3)) evidence.push(doc({ id: 'boss2', event: '5.02', url: 'https://www.sec.gov/b2', published_at: '2026-11-20', quote: d.pick(BOSSES) })); }
  if (d.chance(0.12)) evidence.push(doc({ id: 'plan', event: '2.05', url: 'https://www.sec.gov/p', published_at: '2026-10-22', quote: d.pick(['The Company will close its Riverton plant in 2028.', 'The actions include a reduction of approximately 2.5% of the Company’s current workforce, with charges of $300 million.', 'The plan includes a reduction of the Company’s current global workforce by approximately 9%.', 'The plan will reduce the size of our workforce by approximately 220 employees, or approximately 12%.', 'Acme will cut its workforce by 5% to 7%.', 'On October 22, 2026, the Company committed to a restructuring plan and expects charges of $300 million.', 'In connection with the Mergers, the Board approved the Birch Integration Program, with pre-tax charges of $300 million.']),
    said: d.pick<Said[]>([[], [{ about: 'plan_when', text: 'The plan is expected to be completed by the end of the third quarter of 2026.' }], [{ about: 'plan_when', text: 'The plan is expected to be completed by December 31, 2028.' }], [{ about: 'plan_when', text: 'The plan is expected to be substantially complete by the end of 2029.' }, { about: 'plan_cost', text: 'The plan will result in charges of approximately $700 million, and is expected to generate annual savings of approximately $500 million.' }], [{ about: 'plan_when', text: 'The actions associated with the offices will be completed by fiscal 2027.' }], [{ about: 'plan_cost', text: 'The plan will result in charges of approximately $700 million, and reduce annual pre-tax expenses by approximately $500 million.' }], [{ about: 'plan_savings', text: 'The Company will reinvest savings of $50 million in new products.' }]]) }));
  if (d.chance(0.08)) evidence.push(doc({ id: 'signed', event: '1.01', url: 'https://www.sec.gov/s', published_at: d.pick(['2026-03-02', '2026-09-01', '2026-11-20']), quote: d.pick(['On the date before, Acme entered into an Agreement and Plan of Merger with Birch Energy, Inc.', 'Acme, Inc. entered into an Agreement and Plan of Merger among Parent, Cedar Speedway, Inc., a Delaware corporation and a wholly owned subsidiary of Parent, and Birch Energy, Inc.',
    'Acme, Inc., Cedar Corp., a wholly owned subsidiary of Acme, and Birch Energy, Inc., a Virginia corporation, entered into an Agreement and Plan of Merger.', 'Acme, Inc. entered into an Agreement and Plan of Merger with Birch Energy, Inc., and Cedar Corp., a wholly owned subsidiary of Birch Energy.']) }));
  if (d.chance(0.12)) evidence.push(doc({ id: 'deal', event: '2.01', url: 'https://www.sec.gov/d', published_at: '2026-08-14', quote: d.pick(['On August 14, 2026, the Company completed its acquisition of Brightline Software, Inc.', 'On August 14, 2026, the Company completed the spin-off of Lakes Corp.', 'On August 14, 2026, the Company completed the sale to Birch Corp of the rights to the Lakes business in Canada.', 'The number of Shares validly tendered pursuant to the Offer represented 80% of the outstanding Shares.', 'On August 14, 2026, all Acme plc Shares were acquired by Acme Corporation, one share for one.', undefined]) }));
  if (d.chance(0.06)) evidence.push(doc({ id: 'cyber', event: '1.05', url: 'https://www.sec.gov/c', published_at: d.pick(['2026-12-01', '2026-07-20']), quote: 'The Company identified unauthorized activity in its systems.' }));
  // The lines above and below the profit, a profit larger than sales, a margin of another unit, and newer results without a profit.
  if (d.chance(0.4)) evidence.push(doc({ id: 'gross', figure: figure('gross_profit', value * d.between(0.2, 0.7), prior * d.between(0.2, 0.7)) }));
  if (d.chance(0.05)) evidence.splice(evidence.findIndex((e) => e.id === 'profit'), evidence.some((e) => e.id === 'profit') ? 1 : 0, doc({ id: 'profit', figure: figure('operating_profit', value * 1.1, prior * 0.3) }));
  if (d.chance(0.1)) said.push({ about: 'margin_reason', text: 'Operating margin of 19.7% expanded from 10.8% in the prior year, driven by the sale of the Lakes business.' });
  const own = change * 100 + d.pick([0, 0, 0, 8]);
  if (d.chance(0.6)) evidence.push(doc({ id: 'peers', source: 'PEERS', title: `Acme ${own}%, the middle one of 24 other ${d.pick(['oil and gas producers', 'software makers', 'restaurant chains', 'electric and gas utilities', 'real estate investment trusts', 'payments companies'])} grew 8%`, url: 'https://www.sec.gov/f', published_at: '2026-09-30', record: { kind: 'peers', unit: 'percent', value: own, ...(d.chance(0.8) ? { prior: d.between(-10, 30), weighted: d.between(-10, 30) } : { prior: null }), of: 24, until: d.pick(['2026-09-30', '2026-03-31']),
    names: ((near) => ['Birch', 'Cedar', 'Dale', 'Elm', 'Fern'].map((name) => ({ name, value: near ? own + d.between(-1, 1) : d.between(-10, 40) })))(d.chance(0.4)) } }));
  const history = (last: number, spread: number) => { const points = ENDS.map((ts) => ({ ts, value: last + d.between(-spread, spread) })); points[5].value = last; return points; };
  const [growth, margins] = [history(change * 100, d.pick([2, 20])), history((now / value) * 100, 6)];
  const signal = (signal_type: string, points: Array<{ ts: string; value: number }>) => ({ ...base.raw_signals[0], source: 'EDGAR', signal_type, raw_value: points[5].value, timestamp: points[5].ts });
  const full = d.chance(0.8);
  // The results of the quarter before give their own like-for-like figure.
  if (d.chance(0.6)) evidence.push(doc({ id: 'release2', event: '2.02', title: 'Acme: Quarterly results (8-K item 2.02)', url: 'https://www.sec.gov/r2', published_at: '2026-07-21', said: [{ about: 'comparable', text: said.find((s) => s.about === 'comparable' && d.chance(0.7))?.text ?? d.pick(COMPARABLE) }] }));
  return { ...base, created_at: new Date(NOW).toISOString(), rules: 2, entity: { ...base.entity, name: 'Acme', legal_name: undefined, cik: '0000000001' }, evidence, sources: base.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)),
    raw_signals: full ? [signal('revenue_growth', growth), signal('operating_margin', margins)] : [], series: full ? [{ signal_type: 'revenue_growth', points: growth.slice(0, 5) }, { signal_type: 'operating_margin', points: margins.slice(0, 5) }] : [] } as unknown as RunRecord;
}
const GOALS: Goal[] = ['general', 'sell', 'buy', 'compete', 'join'];
/** The page as the reader gets it, against everything we know about the company. */
function check(r: RunRecord, goal: Goal) {
  const b = buildBrief(r, goal);
  // A sales card can carry a sentence of the release. The figure is still that of the report.
  const facts = [...b.changes, ...b.more].map((f) => (f.id === 'sales' && /^\S+ in the /.test(f.detail ?? '') ? { ...f, source: 'SEC filing' } : f));
  const k = learn(r, 'Acme', facts, NOW);
  const id = diagnose(k, facts, NOW);
  return { b, k, id, wrong: checkClaims(b as never, k, facts, id, goal === 'sell' ? contact(k, NOW).day : NOW) };
}

test('no sentence without its support, whatever the figures are', () => {
  const seen = new Set<string>();
  const wrong: Array<Violation & { seed: number; goal: Goal }> = [];
  for (let seed = 1; seed <= 400; seed++) for (const goal of GOALS) {
    const { b, id, wrong: list } = check(made(seed), goal);
    seen.add(id);
    wrong.push(...list.map((v) => ({ ...v, seed, goal })));
    // Worked out from the page alone, not with the rules.
    const said = [b.headline, b.summary, b.exhibit?.title, b.exhibit?.note, ...b.steps.map((s) => s.text), ...b.signs.map((s) => s.text), b.sure?.unknown, ...shownFacts(b).map((f) => f.soWhat)].join('\n');
    const where = `seed ${seed}, ${goal}: ${said}`;
    assert.doesNotMatch(said, /undefined|NaN|\bnull\b|\[object|  |\. \./, where);
    for (const m of said.matchAll(/(?:brought in|made up) \$([\d.]+)([MB])\S* of the \$([\d.]+)([MB])/g)) assert.ok(+m[1] * (m[2] === 'B' ? 1000 : 1) < +m[3] * (m[4] === 'B' ? 1000 : 1), `a part is smaller than its whole. ${where}`);
    assert.ok(wordCount(b.headline) <= 20, where);
    assert.equal(new Set(b.steps.map((s) => s.text)).size, b.steps.length, `nothing twice. ${where}`);
  }
  assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} sentences without support`);
  for (const id of ['trouble', 'recount', 'shrink', 'shrink_plan', 'thin', 'profit', 'slow', 'new_boss', 'grow', 'lag', 'loss', 'steady', 'new_sites', 'refocus', 'merger']) assert.ok(seen.has(id), `the records reach ${id}`);
});

const nothing: Known = {
  name: 'Acme', parent: null, sales: { change: 10, when: 'last quarter', date: '2026-09-30', end: '2026-09-30', value: 110e6, prior: 100e6, currency: 'USD', yearAgo: null, before: null, period: 'quarter' }, history: { growth: [], margin: [] }, slowing: null, profit: null, net: null, lastProfit: null, fallingSince: null, collapsed: false, everProfit: false, oddYearAgo: false,
  margins: null, parts: null, once: [], cleanProfit: null, backlog: null, cost: null, cleared: [], costs: null, costWhy: null, traffic: null, reason: null, profitWhy: null, credit: null, drivers: { price: false, volume: false }, release: { state: 'unknown', date: null }, deal: null, rivals: null, like: null, likes: null, basis: null, opened: false, halves: null, forecastMoved: null, counted: null, days: null, smaller: false, where: null, whereSaid: false,
  plan: null, earlierPlan: false, cutting: null, joined: null, trade: 'goods', kept: null, peers: null, compared: null, commodity: false, boss: null, next: null, nextAbout: null, refund: false, forecast: false, publicMove: null,
};
const PLAN = { cost: null, savings: null, until: null, site: null, act: 'closing' };
const sales = (change: number, more: object = {}) => ({ sales: { ...nothing.sales!, change, ...more } });
/** Growth now, then that of the quarters before it, the newest first. */
const past = (now: number, ...before: number[]) => ({ ...sales(now), history: { growth: before.map((value, i) => ({ ts: new Date(Date.parse('2026-06-30') - i * 91 * 86_400_000).toISOString(), value })).reverse(), margin: [] } });
const field = (own: number, median: number) => ({ ...sales(own), peers: { own, median, weighted: median, of: 24, group: 'mills', date: '2026-09-30' }, compared: { own, until: '2026-09-30' }, rivals: { own, list: [-0.5, 0, 0.2, 0.5, 30].map((v, i) => ({ name: `Rival ${i}`, value: median + v })) } });
const profit = (value: number, prior: number, more: object = {}) => ({ kind: 'operating_profit' as const, value, prior, change: value > 0 && prior > 0 ? (value / prior - 1) * 100 : null, currency: 'USD', ...more });
const net = (value: number, prior: number) => ({ ...profit(value, prior), kind: 'net_result' as const });
const split = (...list: Array<[string, number, number]>) => ({ sales: { ...nothing.sales!, value: list.reduce((n, x) => n + x[1], 0) * 1e6, prior: list.reduce((n, x) => n + x[2], 0) * 1e6 }, parts: { by: 'segment' as const, period: 'quarter' as const, end: '2026-09-30', currency: 'USD', total: list.reduce((n, x) => n + x[1], 0) * 1e6, before: list.reduce((n, x) => n + x[2], 0) * 1e6, list: list.map(([name, v, p]) => ({ name, value: v * 1e6, prior: p * 1e6 })) } });
const boss = { role: 'chief executive' as const, from: null, date: null, pending: false, near: true, how: null, arrives: false, name: null, left: null, interim: false, holder: null, others: 0 };
const why = { text: 'higher prices', where: false, whole: true };
const fact = (kind: Fact['kind'], more: Partial<Fact> = {}): Fact => ({ id: kind, kind, tone: 'ask', points: 5, title: kind, detail: null, quote: null, soWhat: null, source: 'SEC filing', url: '', date: null, published: null, ...more }) as unknown as Fact;

/** For every rule: a sentence, a company it is false for, and one it is true for. `null`: no company, ever. */
const CASES: Record<string, [says: string, not: Partial<Known>, holds: Partial<Known> | null, not_?: Partial<Ctx>, holds_?: Partial<Ctx>]> = {
  'part of the change': ['Air brought in $20M of the $15M growth', split(['Air', 70, 50], ['Land', 40, 45]), null],
  'all of the change': ['All of the growth came from Air', split(['Air', 70, 50], ['Land', 50, 40]), split(['Air', 70, 50], ['Land', 40, 40])],
  'keeps more of each dollar': ['Acme grew 10% and keeps more of each dollar', { kept: 'less' }, { kept: 'more' }],
  'keeps less of each dollar': ['Acme keeps less of each dollar', {}, { kept: 'less' }],
  'cents of each dollar': ['Acme keeps 9.0 cents of each dollar it sells, against 12.0 a year ago', { margins: [9, 11] }, { margins: [9, 12] }],
  'costs grew faster': ['Acme’s costs grew 14% while its revenue grew 10%', {}, { costs: 14 }],
  'a cost behind the move': ['Research rose from 10.0% to 14.0% of sales in a year.', { profit: profit(11e6, 30e6), cost: { name: 'Research', now: 14, before: 10 } }, { profit: profit(22e6, 25e6), cost: { name: 'Research', now: 14, before: 10 } }],
  'a squeeze needs a cost': ['Then the squeeze is over.', { profit: profit(8, 10) }, { cost: { name: 'Research', now: 14, before: 10 } }],
  'a profit without its name': ['See whether profit falls again.', { profit: profit(8, 10), net: net(12, 10) }, {}],
  'why it fell': ['A filing that says why operating profit fell.', { profit: profit(12, 10), net: net(8, 10) }, { profit: profit(8, 10) }],
  'not the reason': ['Gross profit rose 22%, so the cost of what it sells is not the reason.', {}, { cleared: [{ name: 'Gross profit', change: 22 }] }],
  'a one-time charge': ['Check for a one-time charge.', { collapsed: true }, { profitWhy: { ...why, what: 'profit', down: true, once: true } }],
  'net against the profit above': ['Net profit more than doubled, although operating profit fell.', { profit: profit(8, 10, { clean: true }), net: net(28, 13) }, { profit: profit(8, 10), net: net(28, 13) }],
  'net apart from the profit above': ['The difference comes from tax and other items.', { profit: profit(714, 552), net: net(289, 151) }, { profit: profit(10.3, 10), net: net(13, 10) }],
  'a net loss under a profit': ['Its net loss was $116M, against a profit of $4M a year earlier, despite an operating profit.', { profit: profit(5, 4), net: net(1, -4) }, { profit: profit(5, -4), net: net(-1, -5) }],
  'a profit above sales': ['Operating profit more than tripled from $33M to $120M.', { profit: profit(120, 33, { over: true }) }, { profit: profit(100, 33) }],
  'more than sales': ['Operating profit was more than sales.', { profit: profit(100, 33) }, { profit: profit(120, 33, { over: true }) }],
  'refunds in the profit': ['Operating profit rose 76% from $948M to $1.67B.', { cleanProfit: { change: 24, how: 'Without duty refunds' } }, {}, { at: 'summary' }, { at: 'summary' }],
  'profit falls: still to come': ['Operating profit falls while sales grow.', { profit: profit(8, 10), net: net(12, 10) }, { profit: profit(12, 10), net: net(8, 10) }, { at: 'sign' }, { at: 'sign' }],
  'a mark that differs from today': ['Profit before tax for a quarter drops below $1.06B, the level of a year ago (now $1.06B).', {}, null],
  'less each year': ['Each year since 2023, it has kept less of each dollar in this quarter of the year.', {}, { fallingSince: 2023 }],
  'growth is slowing': ['Growth slowed to 10%, from 20% a year ago.', { slowing: { from: 20, when: 'a year ago' }, likes: [5.8, 3.8] }, { slowing: { from: 20, when: 'a year ago' }, likes: [3, 7] }],
  'a run of falls': ['Revenue has been below a year earlier for 3 quarters in a row.', past(-8, -2, 3, -4), past(-8, -2, -3, 4)],
  'one bad quarter': ['Is this a bad quarter, or a lasting change in what people buy?', past(-8, -2, -3, 4), past(-8, 2, 3, 4)],
  'the pace before': ['The quarter before, its revenue grew 27%.', past(-35, -27), past(6, 27)],
  'it says why': ['It puts the growth down to “higher prices”.', {}, { reason: why }],
  'where, not why': ['It puts the growth down to “higher prices”.', { reason: { ...why, where: true } }, { reason: why }],
  'the company says so': ['the company says so itself', { reason: { ...why, where: true } }, { reason: why }],
  'we do not know prices': ['We do not know whether the growth comes from more customers or higher prices.', { drivers: { price: true, volume: false } }, {}],
  'no release found': ['We found no results release to read a reason from.', {}, null],
  'release gives no reason': ['Its results release gives no reason that we could read.', { release: { state: 'unread', date: null } }, { release: { state: 'read', date: null } }],
  'release not read': ['Its results came out on October 20, but we could not read them.', { release: { state: 'read', date: null } }, { release: { state: 'unread', date: null } }],
  'no reason read': ['We could not read a reason for this from its filings.', { reason: why }, {}],
  'the market': ['Most of its field grew about as fast, so much of the sales growth is the market.', field(10, 9), null],
  'whose quarter is missing': ['This compares a different quarter, the last one most of them have reported.', {}, null],
  'the gap to its field': ['If it grows as fast as its field, the gap is closing.', field(2, 4), field(-3, 12)],
  'faster than its field': ['Acme is growing faster than its field: 20% against 8%', field(10, 8), field(20, 8)],
  'most of its field': ['Acme’s revenue fell 8%, and so did most of its field', field(-8, 3), field(-8, -7)],
  'whole field': ['Its whole field is down.', field(-8, -7), null],
  'you have said': ['“You have said you want to grow.”', {}, null],
  'back to profit': ['It is back to profit.', {}, { everProfit: true }],
  'nothing here': ['Sales and profit moved little on a year earlier.', { ...sales(2), profit: profit(30, 20) }, { ...sales(2), profit: profit(21, 20) }],
  'more customers': ['Will the new visitors stay when offers end?', { traffic: { visits: -2, spend: 4 } }, { traffic: { visits: 3, spend: 1 } }],
  'revenue under contract': ['Revenue under contract but not yet earned is $5M, up 60% in a year.', { backlog: { value: 5e6, prior: 3e6, change: 60 } }, { backlog: { value: 200e6, prior: 125e6, change: 60 } }],
  'a chief who leaves': ['Acme’s chief executive resigned', { boss }, { boss: { ...boss, left: 'resigned' } }],
  'the new chief': ['Someone who reports to the new chief executive.', { boss }, { boss: { ...boss, arrives: true } }],
  'somebody had to go': ['The chief executive was dismissed', {}, {}, { facts: [fact('ceo', { title: 'The chief executive was dismissed', quote: 'If Mr. Roe’s service as Chief Executive Officer is terminated, any PSUs will vest.' })] }, { facts: [fact('ceo', { title: 'The chief executive was dismissed', quote: 'The Board terminated Mr. Roe as Chief Executive Officer.' })] }],
  'a change at the top': ['Change involving the chief executive', {}, {}, { facts: [fact('ceo', { title: 'Change involving the chief executive', quote: 'Mr. Roe resigned as Burger Barn CEO.' })] }, { facts: [fact('ceo', { title: 'Change involving the chief executive', quote: 'Mr. Roe resigned as Chief Executive Officer.' })] }],
  'who takes over': ['Jane Doe takes over.', { boss: { ...boss, name: 'Jane Doe', interim: true } }, { boss: { ...boss, name: 'Jane Doe' } }],
  'the start date': ['The new finance chief starts, planned for February 2.', { boss: { ...boss, arrives: true } }, { boss: { ...boss, arrives: true } }, { facts: [fact('cfo', { quote: 'Ms. Roe will cease to serve as Chief Financial Officer effective as of February 2, 2027.' })] }, { facts: [fact('cfo', { quote: 'Ms. Doe will serve as Chief Financial Officer effective as of February 2, 2027.' })] }],
  'still in the job': ['The current chief executive until January 1.', { boss: { ...boss, date: '2027-01-01' } }, { boss: { ...boss, date: '2027-02-01' } }],
  conduct: ['Acme’s chief executive resigned over conduct violations', { boss: { ...boss, left: 'resigned' } }, { boss: { ...boss, left: 'resigned' } }, {}, { facts: [fact('ceo', { quote: 'He resigned due to violations of the Code of Conduct.' })] }],
  'on hold now': ['Normal plans are on hold until this is dealt with.', {}, null],
  'report splits it': ['The quarterly report splits it.', {}, null],
  'its own forecast': ['Compare them with its own forecast, quoted on this page.', {}, { forecast: true }],
  'the first plan': ['Then the first plan was not enough.', { earlierPlan: true }, {}],
  'cuts still to come': ['A plan to cut costs in spite of growth.', { cutting: 'headcount reductions' }, {}],
  cutting: ['Acme is cutting while its revenue grows 6%', { plan: { ...PLAN, over: true } }, { plan: PLAN }],
  'a plan still ahead': ['Someone has to deliver this by 2028.', { plan: PLAN }, { plan: { ...PLAN, until: '2028' } }],
  'moving money': ['What it is moving money into.', { plan: PLAN }, { plan: { ...PLAN, moves: true } }],
  'sales are not falling': ['Do not assume that sales are falling.', sales(-0.4), sales(6)],
  'a merger': ['Acme signed a merger agreement with Birch', {}, { merger: { name: 'Birch', signed: true } }],
  'a loss against sales': ['Acme made an operating loss of $5M on $110M of sales', { profit: profit(-5e6, 4e6) }, { profit: profit(-50e6, 4e6) }],
  'part of it was sold': ['It sold Lakes on August 14, 2026.', {}, { deal: { what: 'left', sold: true, name: 'Lakes', date: '2026-08-14', url: '' } }],
  'one site only': ['Other parts of the company may not notice.', {}, null],
  'change in what is counted': ['Then the change in what is counted is not the whole story.', {}, { counted: 'left' }],
  'existing locations': ['Sales at existing locations start to fall.', {}, { like: { change: 2, how: 'existing', words: 'at existing locations' } }],
  'its own like-for-like figure': ['Without deals and currency it grew 15%.', { like: { change: 15, how: 'underlying', words: 'without deals and currency' }, basis: { quote: 'Organic growth of 13-15%', url: '', date: null } }, { like: { change: 15, how: 'underlying', words: 'without deals and currency' }, basis: { quote: 'Organic sales, which leave out acquisitions and currency, grew 15%.', url: '', date: null } }],
  openings: ['Most of the growth comes from openings.', { like: { change: 2, how: 'existing', words: 'at existing locations' } }, { opened: true }],
  'the extra week again': ['Compare the figure without the extra week again, not the total.', { counted: 'week' }, null],
  'the forecast moved': ['It has raised its own sales forecast.', { forecast: true }, { forecast: true, forecastMoved: 'raised' }],
  'extra week': ['Acme’s revenue grew 16%, but 7.3% without the extra week', {}, { counted: 'week' }],
  'losing money': ['Acme is losing money while its revenue grows 10%', { profit: profit(5, -4) }, { profit: profit(-5, -4) }],
  'one-time charge': ['Without a one-time gain, operating profit fell 20%.', { profit: profit(8, 10) }, { profit: profit(8, 10, { clean: true }) }],
  'government work': ['It was awarded less government work than the year before.', {}, {}, {}, { facts: [fact('contracts_down')] }],
  'a sales level tests it': ['Sales for a quarter drop below $100M, the level of a year ago (now $110M).', sales(10), sales(2), { id: 'steady' }, { id: 'steady' }],
  'a whole phrase': ['It puts the growth down to “higher prices, which more than”.', { reason: why }, { reason: why }, { at: 'summary' }, { at: 'step' }],
  'nobody is named': ['What we read names no successor.', { boss: { ...boss, left: 'resigned' } }, { boss: { ...boss, left: 'resigned', open: true } }],
  'side of a merger': ['A date for the vote of its shareholders.', { merger: { name: 'Birch', signed: true } }, null],
  'higher volume': ['We do not know whether the higher volume will last.', {}, { drivers: { price: false, volume: true } }],
  'higher visits': ['Will the higher number of visits last?', { traffic: { visits: -2, spend: 4 } }, { traffic: { visits: 5, spend: 1 } }],
  'delivers something': ['Prices, delivery dates and a named contact.', { trade: 'money' }, {}],
  'reasons it gives': ['Will the reasons it gives last another year?', {}, { reason: why }],
  'growth everywhere': ['Do not read it as growth everywhere: Land fell 13%.', split(['Air', 70, 50], ['Land', 45, 40]), split(['Air', 70, 50], ['Land', 35, 40])],
  'the part that grew': ['What is behind the growth in Air, the part that added the most sales: $20M.', split(['Air', 60, 50], ['Land', 70, 50]), split(['Air', 70, 50], ['Land', 45, 40])],
  'a business it bought': ['It bought Brightline, and that is part of these figures.', {}, { joined: 'Brightline' }],
  'lost, by which measure': ['It lost $144M, more than the $100M of a year earlier.', { profit: profit(-144e6, -100e6), net: net(-257e6, -143e6) }, null],
  'both signs': ['A loss of $74M in the quarter to Oct 3, 2026, against $47M a year earlier.', { net: net(-74e6, 47e6) }, { net: net(-74e6, -47e6) }],
  'the loss of one quarter': ['What made the loss so much larger in one quarter.', { profit: profit(-20e6, 5e6) }, { profit: profit(-40e6, -5e6), history: { growth: [], margin: ['2025-09-30', '2026-06-30'].map((ts) => ({ ts, value: -5 })) } }],
  'a profit that turned': ['What turned its profit into a loss.', { profit: profit(-20e6, -5e6) }, { profit: profit(-20e6, 5e6) }],
  'how long it can last': ['We do not know how long it can go on like this.', { profit: profit(-1e6, -2e6) }, { profit: profit(-40e6, -30e6) }, { id: 'loss' }, { id: 'loss' }],
  'the lowest growth': ['Growth of 2.1% is the lowest of the last 9 quarters.', past(2.1, 3, 4, 5, 6, 7, 8, 9), { ...past(2.1, 3, 4, 5, 6, 7, 8, 9, 5), ...sales(2.1, { before: 3 }) }],
  'the same measure before': ['The quarter before, the same measure grew 4.7%.', {}, { like: { change: 0, how: 'underlying', words: 'without the parts that left' }, likes: [0, 4.7] }],
  'a rank among the parts': ['Both parts grew, Air by the most: $20M', split(['Air', 70, 50], ['Land', 70, 40]), split(['Air', 70, 50], ['Land', 45, 40])],
  'sales of a bank': ['Is this a lasting change in what people buy?', { trade: 'money' }, {}],
  'a contract to renew': ['Ask if it plans to change prices at your next renewal.', {}, null],
  'a buyer who can bargain': ['Ask if it will offer more to keep you.', { backlog: { value: 5e6, prior: 3e6, change: 60 } }, {}],
  'the rest of the field': ['Revenue was down 9%, more than in the rest of your field.', field(-9, 4), null],
  'a team being cut': ['Ask first if the job cuts touch it.', {}, { cutting: 'headcount reductions' }],
  'what cuts are for': ['Which teams lose people, and what does the money go to instead?', { cutting: 'headcount reductions' }, null],
  'a share of its workforce': ['Acme is cutting about 2.5% of its workforce', { plan: PLAN }, { plan: { ...PLAN, staff: 'about 2.5%' } }],
  'charges are not spending': ['Acme expects to spend about $3.1 billion on combining with Birch', { plan: PLAN, merger: { name: 'Birch', signed: false } }, null],
  'a deal nobody read': ['It reported a completed purchase or sale on April 1, 2026.', { deal: { what: 'closed', name: null, date: '2026-04-01', url: '' } }, { deal: { what: 'closed', name: null, date: '2026-04-01', url: '' } }, { at: 'summary' }, { at: 'card' }],
  'how many filings': ['One of 3 such filings in the past six months.', {}, null],
  'too early to say': ['“Has the new chief executive changed what matters?”', { boss: { ...boss, arrives: true } }, null],
  'the last one left': ['Do not open with why the last one left.', { boss: { ...boss, arrives: true } }, { boss: { ...boss, left: 'resigned' } }],
  'old figures as if new': ['Revenue is up 10%.', { sales: { ...nothing.sales!, when: 'in 2025' } }, {}],
  'guesses at what is usual': ['A new owner usually changes suppliers.', {}, null],
};

test('every rule stops a sentence that is false, and lets the same sentence stand where it is true', () => {
  assert.deepEqual(Object.keys(CASES).sort(), CLAIMS.map((c) => c.id).sort(), 'each rule has a case');
  for (const [id, [says, not, holds, a, b]] of Object.entries(CASES)) {
    const at = (more: Partial<Ctx> = {}): Ctx => ({ id: id === 'nothing here' ? 'steady' : 'grow', facts: [], at: 'step', day: Date.parse('2027-01-04'), ...more });
    assert.ok(broken(says, { ...nothing, ...not }, at(a)).includes(id), `stopped: ${id}`);
    assert.equal(keep(says, { ...nothing, ...not }, at(a)), null, `left out: ${id}`);
    if (holds) assert.ok(!broken(says, { ...nothing, ...holds }, at(b)).includes(id), `stands: ${id}`);
  }
});

test('the whole page: pairs that cannot both be true, and what must not be missing', () => {
  const page = (more: object) => ({ headline: 'Acme’s revenue grew 10% last quarter', summary: '', changes: [], exhibit: null, steps: [], signs: [], sure: null, ...more }) as never;
  const rules = (p: never, k: Partial<Known> = {}, facts: Fact[] = []) => checkClaims(p, { ...nothing, ...k }, facts, 'grow').map((v) => v.rule);
  assert.deepEqual(rules(page({})), []);
  assert.ok(rules(page({ summary: 'It puts the growth down to “higher prices”. We could not read a reason for this from its filings.' }), { reason: why }).includes('no reason, and a reason'));
  assert.ok(rules(page({ steps: [{ label: 'Talk to', text: 'Nobody yet.' }, { label: 'When', text: 'The first full week of January.' }] })).includes('nobody, and when'));
  assert.ok(rules(page({ summary: 'This is a sentence that goes on and on, with one thing after another, until nobody who reads it can remember how it began.' })).includes('at most 20 words'));
  assert.ok(broken('A filing that says why operating profit fell.', { ...nothing, profit: profit(8, 10), costWhy: why }, { id: 'thin', facts: [], at: 'step', day: Date.parse('2027-01-04') }).includes('why it fell'), 'the page has the reason already');
  const sure = { numbers: { word: 'Solid', why: '' }, ours: { word: 'Fair', why: 'we worked it out from 3 facts. The company does not say it' }, reading: 'It says the fall came from “lower demand”.', unknown: '' };
  assert.ok(rules(page({ sure }), { reason: why }).includes('quoted, and not said'));
  assert.ok(rules(page({ sure: { ...sure, reading: 'Operating profit rose 4%.' } })).includes('not our arithmetic'));
  assert.ok(!rules(page({ sure: { ...sure, reading: 'The middle company in its field grew 8%.' } })).includes('not our arithmetic'));
  assert.ok(rules(page({ summary: 'Growth before and after that day cannot be compared. Growth slowed to 4%, from 12% the quarter before.' }), { slowing: { from: 12, when: 'the quarter before' } }).includes('growth across a sale'));
  assert.ok(rules(page({ headline: 'Did you mean Acme Foods?', summary: 'We found none under this name.' })).includes('a name, and no name'));
  const leans = { steps: [{ label: 'The open question', text: 'Will the reasons it gives last another year?' }] };
  assert.ok(rules(page(leans), { reason: why }).includes('a reason nobody sees'));
  assert.ok(!rules(page({ ...leans, summary: 'It puts the growth down to “higher prices”.' }), { reason: why }).includes('a reason nobody sees'));
  const cut = { steps: [{ label: 'Talk to', text: 'The head of the area you serve. Ask first if the job cuts touch it.' }] };
  assert.ok(rules(page(cut), { cutting: 'headcount reductions' }).includes('cuts nobody sees'));
  assert.ok(!rules(page({ ...cut, summary: 'Its results speak of “headcount reductions”.' }), { cutting: 'headcount reductions' }).includes('cuts nobody sees'));
  const again = { signs: [{ text: 'Net profit falls again. Then growth is not reaching the bottom line.', date: null }] };
  assert.ok(rules(page(again)).includes('again, but never told'));
  assert.ok(!rules(page({ ...again, summary: 'Net profit fell 2.4%, although operating profit rose.' }), { profit: profit(16, 10), net: net(9.76, 10) }).includes('again, but never told'));
  for (const kind of ['ceo', 'cfo', 'loss', 'late'] as const) assert.ok(rules(page({}), {}, [fact(kind)]).includes('always visible'), kind);
  assert.ok(rules(page({}), { profit: profit(5, 10) }, [fact('profit_down', { id: 'profit' })]).includes('always visible'), 'a profit that halved');
  const parts = split(['Air', 70, 50], ['Land', 40, 40]);
  const bars = (list: number[]) => page({ exhibit: { form: 'rows', title: 'x', note: 'Change in quarterly sales on a year earlier, by division.', bars: list.map((value) => ({ label: 'x', value })), table: { head: [], rows: [] }, stands: null } });
  assert.ok(rules(page({ changes: [fact('restructuring', { detail: 'It costs $1B. It runs to 2029.', soWhat: 'It runs to 2029.' })] })).includes('twice on a card'));
  assert.ok(rules(bars([20e6, 5e6]), parts).includes('bars add up to the total'));
  assert.ok(!rules(bars([20e6, 0]), parts).includes('bars add up to the total'));
});

test('an adviser to the chief executive is not the chief executive, and neither is the head of a region', () => {
  const job = (kind: 'ceo' | 'cfo', quote: string) => topJob(fact(kind, { quote }));
  assert.equal(job('ceo', 'Jane Roe, Special Advisor to the Chief Executive Officer, will retire.'), false);
  assert.equal(job('ceo', 'Acme terminated John Doe from his role as Chief Executive Officer—Americas.'), false);
  assert.equal(job('ceo', 'Jane Roe, Chief Executive Officer of the Company, will retire.'), true);
  assert.equal(job('cfo', 'The Board appointed Jane Roe, Assistant to the Chief Executive Officer, as Chief Financial Officer.'), true);
});

test('the stop of an abbreviation ends no sentence', () => {
  assert.deepEqual(sentencesOf('Net profit fell 68%. Express U.S. Domestic brought in $1.32B. John J. Morris takes over from St. Clair.'), ['Net profit fell 68%.', 'Express U.S. Domestic brought in $1.32B.', 'John J. Morris takes over from St. Clair.']);
});

test('somebody already in the job is not said to take it over', () => {
  const quote = 'The Board appointed Jane Doe, currently the Company’s Chief Financial Officer, as the Company’s Chief Operating Officer & Chief Financial Officer.';
  assert.ok(broken('Jane Doe takes over.', nothing, { id: 'grow', facts: [fact('cfo', { quote })], at: 'card' }).includes('who takes over'));
});
