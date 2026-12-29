import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TURNS } from '@/lib/agents/filing-text';
import { buildBrief, shownFacts } from '@/lib/readout/brief';
import type { Goal } from '@/lib/readout/brief-copy';
import { checkClaims, FORBIDDEN, type Page, sentencesOf, type Violation } from '@/lib/readout/claims';
import { learn } from '@/lib/readout/known';
import { isWhole, quotesOf } from '@/lib/readout/quotes';
import { wordCount } from '@/lib/readout/words';
import type { EvidenceItem, Figure, Part, RunRecord, Said } from '@/lib/types/contracts';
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
/** The total as the release words it: our rate, another one, one with a figure that leaves something out, a list, and another period. */
const totalOf = (change: number) => { const [up, down] = [change < 0 ? 'decreased' : 'increased', Math.abs(change * 100)]; return [`Total revenue ${up} ${down.toFixed(1)}% to $1.2 billion.`, `Total revenue ${up} ${(down + 0.4).toFixed(1)} percent.`, `Revenue of $1.2 billion, ${change < 0 ? 'down' : 'up'} ${down.toFixed(0)}% year over year, or $1.3 billion excluding the $69.1 million impact.`,
  `Net sales ${up} ${down.toFixed(0)}% as reported, partially offset by a decline in China.`, 'Organic net sales decreased 1.5%.', 'Revenue for the first nine months increased 40%.', 'Sales of the North segment grew 22%.', `Total revenue ${up} ${(down + 6).toFixed(0)}% sequentially.`]; };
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
  'The Board appointed Jane Roe as Chief Executive Officer, effective October 1, 2026.', 'Mr. Doe and the Company entered into a letter agreement in connection with Mr. Doe’s assumption of the additional role of Chief Executive Officer.', 'John Doe, the President and Chief Executive Officer and principal executive officer under Section 16a-1(f), notified the Company of his intent to resign from his positions.',
  'The Company appointed Dr. Ann Poe, President and Chief Executive Officer of Waters Corporation, as an independent director.', 'Jane Roe will join Acme as Chief Financial Officer of The Acme Corporation.', 'The Compensation Committee approved a performance stock option award to the Chief Executive Officer, John Doe.', 'The Compensation Committee of the Board approved a plan under which executives may elect to defer their salary.'];

/** A company as odd as the records allow: missing figures, losses, gains, parts that move apart, releases that were not read. */
function made(seed: number): RunRecord {
  const d = dice(seed);
  const prior = d.between(2e8, 9e9);
  const change = d.pick([-0.4, -0.12, -0.05, -0.015, 0, 0.004, 0.02, 0.045, 0.06, 0.1, 0.25, 0.9]) + d.between(-0.004, 0.004);
  const value = prior * (1 + change);
  const evidence: EvidenceItem[] = [doc({})];
  const names = ['North', 'South', 'Primary', 'All Other', 'Services'].slice(0, d.pick([2, 3, 5]));
  const list: Part[] = names.map((name, i) => { const p = i === names.length - 1 && d.chance(0.15) ? 0 : (prior / names.length) * (i ? 0.9 : 1.1); return { name, prior: p, value: p ? Math.max(0, p * (1 + change + d.between(-0.5, 0.5))) : value * 0.3 }; });
  if (d.chance(0.93)) evidence.push(doc({ id: 'sales', figure: figure('sales', value, prior, { ...(d.chance(0.08) && { days: d.pick([[98, 91], [91, 98]]) as [number, number] }), ...(d.chance(0.1) && { restated: true }) }),
    ...(d.chance(0.6) && { parts: { by: d.pick(['segment', 'region', 'product']), period: 'quarter', end: '2026-09-30', currency: 'USD', total: value * d.pick([1, 1, 1, 2]), before: prior, list } }) }));
  const margin = d.pick([0.001, 0.05, 0.2, 0.4]);
  const kind = d.pick(['operating_profit', 'operating_profit', 'pretax_profit'] as const);
  const [then, now] = [prior * margin * d.pick([1, 1, 1, -1]), value * margin * d.pick([1, 1.02, 1.3, 0.8, 0.02, 3, -1, -1.6])];
  if (d.chance(0.85)) evidence.push(doc({ id: 'profit', figure: figure(kind, now, then, { ...(d.chance(0.1) && now > 0 && { gain: { label: 'Gain on sale of Lakes', value: now * 0.6 } }) }) }));
  if (d.chance(0.5)) evidence.push(doc({ id: 'net', figure: figure('net_result', now * d.pick([0.7, 0.7, 1.5, -0.4]), then * d.pick([0.7, 0.7, 1.8, -0.7])) }));
  if (d.chance(0.3)) evidence.push(doc({ id: 'backlog', figure: figure('backlog', value * d.pick([0.05, 0.5, 4]), value * d.pick([0.04, 0.6, 3])) }));
  for (const cost of ['research_cost', 'overhead_cost'] as const) if (d.chance(0.3)) evidence.push(doc({ id: cost, figure: figure(cost, value * d.between(0.05, 0.3), prior * d.between(0.05, 0.3)) }));
  const said: Said[] = [];
  if (d.chance(0.6)) said.push({ about: 'sales_reason', text: d.pick([...REASONS, ...totalOf(change)]) });
  if (d.chance(0.3)) said.push({ about: d.pick(['profit_reason', 'margin_reason']), text: d.pick(PROFIT) });
  if (d.chance(0.25)) said.push({ about: 'comparable', text: d.pick(COMPARABLE) });
  if (d.chance(0.25)) said.push({ about: 'overheads', text: d.pick(OVERHEADS) });
  if (d.chance(0.2)) said.push({ about: 'regions', text: 'The increase was driven by growth in the North and several other places.' });
  if (d.chance(0.6)) evidence.push(doc({ id: 'field', source: 'SECTOR', title: d.pick(TRADES), url: 'https://www.census.gov/x' }));
  if (d.chance(0.15)) said.push({ about: 'outlook', text: d.pick(['For the fourth quarter, we expect revenue of $2 billion.', 'We expect operating margin of 20 percent of revenue.', 'We expect more headcount reductions.', 'We expect Sales & Marketing expenses of $300 million.', 'We raised our outlook for comparable sales growth to 1.2% - 1.6%.']) });
  if (d.chance(0.85)) evidence.push(doc({ id: 'release', event: '2.02', title: 'Acme: Quarterly results (8-K item 2.02)', url: 'https://www.sec.gov/r', published_at: '2026-10-20', ...(d.chance(0.7) && { opened: d.chance(0.7) }), said, ...(d.chance(0.6) && { quote: d.pick(totalOf(change)) }),
    ...(d.chance(0.7) && { results_dates: d.chance(0.2) ? ['2026-12-15', '2026-10-20', '2026-07-21', '2026-04-21', '2026-01-20'] : ['2026-10-20', '2026-07-21', '2026-04-21', d.pick(['2026-01-20', '2025-12-10']), '2025-10-21'] }) }));
  if (d.chance(0.35)) { const quote = d.pick(BOSSES); evidence.push(doc({ id: 'boss', event: '5.02', url: 'https://www.sec.gov/b', published_at: '2026-12-02', quote })); if (d.chance(0.3)) evidence.push(doc({ id: 'boss2', event: '5.02', url: 'https://www.sec.gov/b2', published_at: '2026-11-20', quote: d.pick(BOSSES) })); }
  if (d.chance(0.12)) evidence.push(doc({ id: 'plan', event: '2.05', url: 'https://www.sec.gov/p', published_at: '2026-10-22', quote: d.pick(['The Company will close its Riverton plant in 2028.', 'The actions include a reduction of approximately 2.5% of the Company’s current workforce, with charges of $300 million.', 'The plan includes a reduction of the Company’s current global workforce by approximately 9%.', 'The plan will reduce the size of our workforce by approximately 220 employees, or approximately 12%.', 'Acme will cut its workforce by 5% to 7%.', 'On October 22, 2026, the Company committed to a restructuring plan and expects charges of $300 million.', 'In connection with the Mergers, the Board approved the Birch Integration Program, with pre-tax charges of $300 million.']),
    said: d.pick<Said[]>([[], [{ about: 'plan_when', text: 'The plan is expected to be completed by the end of the third quarter of 2026.' }], [{ about: 'plan_when', text: 'The plan is expected to be completed by December 31, 2028.' }], [{ about: 'plan_when', text: 'The plan is expected to be substantially complete by the end of 2029.' }, { about: 'plan_cost', text: 'The plan will result in charges of approximately $700 million, and is expected to generate annual savings of approximately $500 million.' }], [{ about: 'plan_when', text: 'The actions associated with the offices will be completed by fiscal 2027.' }], [{ about: 'plan_cost', text: 'The plan will result in charges of approximately $700 million, and reduce annual pre-tax expenses by approximately $500 million.' }], [{ about: 'plan_savings', text: 'The Company will reinvest savings of $50 million in new products.' }]]) }));
  if (d.chance(0.08)) evidence.push(doc({ id: 'signed', event: '1.01', url: 'https://www.sec.gov/s', published_at: d.pick(['2026-03-02', '2026-09-01', '2026-11-20']), quote: d.pick(['On the date before, Acme entered into an Agreement and Plan of Merger with Birch Energy, Inc.', 'Acme, Inc. entered into an Agreement and Plan of Merger among Parent, Cedar Speedway, Inc., a Delaware corporation and a wholly owned subsidiary of Parent, and Birch Energy, Inc.',
    'Acme, Inc., Cedar Corp., a wholly owned subsidiary of Acme, and Birch Energy, Inc., a Virginia corporation, entered into an Agreement and Plan of Merger.', 'Acme, Inc. entered into an Agreement and Plan of Merger with Birch Energy, Inc., and Cedar Corp., a wholly owned subsidiary of Birch Energy.']) }));
  if (d.chance(0.2)) evidence.push(doc({ id: 'deal', event: '2.01', url: 'https://www.sec.gov/d', published_at: d.pick(['2026-08-14', '2025-11-03', '2026-12-04', '2025-07-01']), quote: d.pick(['On August 14, 2026, the Company completed its acquisition of Brightline Software, Inc.', 'On August 14, 2026, the Company completed the spin-off of Lakes Corp.', 'On August 14, 2026, the Company completed the sale to Birch Corp of the rights to the Lakes business in Canada.', 'The number of Shares validly tendered pursuant to the Offer represented 80% of the outstanding Shares.', 'On August 14, 2026, all Acme plc Shares were acquired by Acme Corporation, one share for one.', undefined]) }));
  if (d.chance(0.06)) evidence.push(doc({ id: 'cyber', event: '1.05', url: 'https://www.sec.gov/c', published_at: d.pick(['2026-12-01', '2026-07-20']), quote: 'The Company identified unauthorized activity in its systems.' }));
  // The lines above and below the profit, a profit larger than sales, a margin of another unit, and newer results without a profit.
  if (d.chance(0.4)) evidence.push(doc({ id: 'gross', figure: figure('gross_profit', value * d.between(0.2, 0.7), prior * d.between(0.2, 0.7)) }));
  if (d.chance(0.05)) evidence.splice(evidence.findIndex((e) => e.id === 'profit'), evidence.some((e) => e.id === 'profit') ? 1 : 0, doc({ id: 'profit', figure: figure('operating_profit', value * 1.1, prior * 0.3) }));
  if (d.chance(0.1)) said.push({ about: 'margin_reason', text: 'Operating margin of 19.7% expanded from 10.8% in the prior year, driven by the sale of the Lakes business.' });
  const own = change * 100 + d.pick([0, 0, 0, 8]);
  if (d.chance(0.6)) evidence.push(doc({ id: 'peers', source: 'PEERS', title: `Acme ${own}%, the middle one of 24 other ${d.pick(['oil and gas producers', 'software makers', 'restaurant chains', 'electric and gas utilities', 'real estate investment trusts', 'payments companies'])} grew 8%`, url: 'https://www.sec.gov/f', published_at: '2026-09-30', record: { kind: 'peers', unit: 'percent', value: own, ...(d.chance(0.8) ? { prior: d.between(-10, 30), weighted: d.between(-10, 30) } : { prior: null }), of: 24, until: d.pick(['2026-09-30', '2026-03-31']),
    names: ((near) => ['Birch', 'Cedar', 'Dale', 'Elm', 'Fern'].map((name) => ({ name, value: near ? own + d.between(-1, 1) : d.between(-10, 40) })))(d.chance(0.4)) } }));
  const history = (last: number, spread: number) => { const points = ENDS.map((ts) => ({ ts, value: last + d.between(-spread, spread) })); points[5].value = last; return points; };
  /** Something was bought some quarters ago, and nobody filed it. */
  const jumped = d.chance(0.12) ? d.pick([1, 2, 3, 4, 5]) : null;
  const [growth, margins] = [history(change * 100, d.pick([2, 20])), history((now / value) * 100, 6)];
  if (jumped !== null) growth.forEach((p, i) => { p.value = i < jumped ? change * 100 - 35 : change * 100; });
  // Its own dice, so that the companies above stay as they were: a bank that tags its fees, a year ago of one segment, a deal that moved nothing, a jump of the whole field.
  const e = dice(seed * 7919);
  const [odd, own_] = [e.chance(0.25) ? e.pick(['bank', 'segment', 'still', 'field'] as const) : null, evidence.find((x) => x.id === 'sales')];
  const instead = (id: string, item: EvidenceItem) => { const at = evidence.findIndex((x) => x.id === id); evidence.splice(at < 0 ? evidence.length : at, at < 0 ? 0 : 1, item); };
  if (odd === 'bank') { instead('field', doc({ id: 'field', source: 'SECTOR', title: TRADES[0], url: 'https://www.census.gov/x' })); instead('profit', doc({ id: 'profit', figure: figure('pretax_profit', value * e.between(1.2, 3), prior * e.between(1.2, 3)) })); }
  if (odd === 'segment' && own_) instead('gross', doc({ id: 'gross', figure: figure('gross_profit', value * 0.5, prior * e.pick([0.3, 0.6])) }));
  if (odd === 'still') { instead('deal', doc({ id: 'deal', event: '2.01', url: 'https://www.sec.gov/d', published_at: '2026-08-14', quote: 'The proceeds of the notes were used to pay for the cash part of the mergers with Birch.' })); growth.forEach((p, i) => { p.value = change * 100 + (i % 2 ? 2 : 0); }); }
  if (odd === 'field' && change > 0) { growth.forEach((p, i) => { p.value = change * 100 - (i < 3 ? 30 : 0); }); instead('peers', doc({ id: 'peers', source: 'PEERS', title: `Acme ${change * 100}%, the middle one of 24 other oil and gas producers grew 8%`, url: 'https://www.sec.gov/f', published_at: '2026-09-30', record: { kind: 'peers', unit: 'percent', value: change * 100, prior: change * 100 - 2, weighted: change * 100 - 1, of: 24, until: '2026-09-30', names: [] } })); }
  const signal = (signal_type: string, points: Array<{ ts: string; value: number }>) => ({ ...base.raw_signals[0], source: 'EDGAR', signal_type, raw_value: points[5].value, timestamp: points[5].ts });
  const full = d.chance(0.8) && odd !== 'segment';
  // The results of the quarter before give their own like-for-like figure.
  if (d.chance(0.6)) evidence.push(doc({ id: 'release2', event: '2.02', title: 'Acme: Quarterly results (8-K item 2.02)', url: 'https://www.sec.gov/r2', published_at: '2026-07-21', said: [{ about: 'comparable', text: said.find((s) => s.about === 'comparable' && d.chance(0.7))?.text ?? d.pick(COMPARABLE) }] }));
  return { ...base, created_at: new Date(NOW).toISOString(), rules: 2, entity: { ...base.entity, name: 'Acme', legal_name: undefined, cik: '0000000001' }, evidence, sources: base.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)),
    raw_signals: full ? [signal('revenue_growth', growth), signal('operating_margin', margins)] : [], series: full ? [{ signal_type: 'revenue_growth', points: growth.slice(0, 5) }, { signal_type: 'operating_margin', points: margins.slice(0, 5) }] : [] } as unknown as RunRecord;
}
const GOALS: Goal[] = ['general', 'sell', 'buy', 'compete', 'join'];
/** The page as the reader gets it, against everything we know about the company. */
function check(r: RunRecord, goal: Goal = 'general') {
  const b = buildBrief(r, goal);
  const k = learn(r, 'Acme', [...b.changes, ...b.more], NOW);
  return { b, k, wrong: checkClaims(b, r, k) };
}

test('no sentence without its support, whatever the figures are', () => {
  const wrong: Array<Violation & { seed: number; goal: Goal }> = [];
  const seen = new Set<string>();
  for (let seed = 1; seed <= 500; seed++) for (const goal of GOALS) {
    const r = made(seed);
    const { b, k, wrong: list } = check(r, goal);
    wrong.push(...list.map((v) => ({ ...v, seed, goal })));
    for (const [kind, holds] of Object.entries({ deal: k.deal, jump: k.jump, stated: k.stated !== null, people: k.people.length, merger: k.merger, plan: k.plan, quote: k.quotes.sales, count: /of the last \d+ quarters/.test(b.summary), still: k.deal && !k.deal.moved && !k.deal.later, field: /its field grew/.test(b.summary) && k.jump, bank: !k.sales && !k.total && k.profit && /profit before tax/.test(b.headline), value: k.total && /^Revenue was|\. Revenue was/.test(b.summary) })) if (holds) seen.add(kind);
    // Worked out from the page alone, not with the rules.
    const said = [b.headline, b.summary, b.exhibit?.title, b.exhibit?.note, ...b.steps.map((s) => s.text), ...b.signs.map((s) => s.text), b.sure?.unknown, ...shownFacts(b).flatMap((f) => [f.title, f.detail, f.soWhat])].join('\n');
    const where = `seed ${seed}, ${goal}: ${said}`;
    assert.doesNotMatch(said, /undefined|NaN|\bnull\b|\[object|  |\. \.|\.\.(?!\.)/, where);
    for (const m of said.matchAll(/(?:brought in|made up) \$([\d.]+)([MB])\S* of the \$([\d.]+)([MB])/g)) assert.ok(+m[1] * (m[2] === 'B' ? 1000 : 1) < +m[3] * (m[4] === 'B' ? 1000 : 1), `a part is smaller than its whole. ${where}`);
    assert.ok(wordCount(b.headline) <= 20, where);
    assert.equal(new Set(b.steps.map((s) => s.text)).size, b.steps.length, `nothing twice. ${where}`);
    // Sentences of a release never come back in our words.
    for (const words of ['higher prices', 'North segment and', 'Lakes', 'Brightline', 'store closures', 'pension', 'impairment', 'headcount', 'China']) if (!r.evidence.some((e) => e.figure?.gain?.label.includes(words) || e.event === '1.01')) assert.ok(!said.includes(words), `${words}. ${where}`);
  }
  assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} sentences without support`);
  assert.deepEqual([...seen].sort(), ['bank', 'count', 'deal', 'field', 'jump', 'merger', 'people', 'plan', 'quote', 'stated', 'still', 'value'], 'the made-up companies reach every case');
});

// ---------- One company with what a rule needs, and its page with one sentence spoiled ----------
const sales = (change: number, history: number[] = []) => ({ item: doc({ id: 'sales', figure: figure('sales', 1e9 * (1 + change / 100), 1e9) }), history: [...history, change] });
function company(change: number, more: EvidenceItem[] = [], history: number[] = [5, 5, 5, 5, 5]): RunRecord {
  const { item, history: all } = sales(change, history);
  const ends = Array.from({ length: all.length }, (_, i) => new Date(Date.UTC(2026, 9 - 3 * i, 0)).toISOString()).reverse();
  return { ...base, created_at: new Date(NOW).toISOString(), rules: 2, entity: { ...base.entity, name: 'Acme', legal_name: 'Acme, Inc.', cik: '0000000001' }, evidence: [doc({}), item, ...more], sources: base.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)),
    raw_signals: [{ ...base.raw_signals[0], source: 'EDGAR', signal_type: 'revenue_growth', raw_value: change, timestamp: ends.at(-1)! }], series: [{ signal_type: 'revenue_growth', points: all.slice(0, -1).map((value, i) => ({ ts: ends[i], value })) }] } as unknown as RunRecord;
}
const released = (quote: string, more: Partial<EvidenceItem> = {}) => doc({ id: 'release', event: '2.02', title: 'Acme: Quarterly results (8-K item 2.02)', url: 'https://www.sec.gov/r', published_at: '2026-10-20', opened: true, quote, ...more });
const filed = (event: string, published_at: string, quote?: string) => doc({ id: event + published_at, event, url: 'https://www.sec.gov/e', published_at, quote });
const peers = doc({ id: 'peers', source: 'PEERS', title: 'Acme 40%, the middle one of 24 other software makers grew 3%', url: 'https://www.sec.gov/f', published_at: '2026-09-30', record: { kind: 'peers', unit: 'percent', value: 40, prior: 3, weighted: 3, of: 24, until: '2026-09-30', names: ['Birch', 'Cedar', 'Dale', 'Elm', 'Fern'].map((name, i) => ({ name, value: i })) } });
const rulesOf = (r: RunRecord, spoil: (b: Page) => Partial<Page> = () => ({})) => { const { b, k } = check(r); return checkClaims({ ...b, ...spoil(b) }, r, k).map((v) => v.rule); };

test('every forbidden kind of sentence is stopped, wherever it stands', () => {
  const says: Record<string, string[]> = {
    'says that something is missing': ['The release gives no reason.', 'What we read names no successor.', 'The company does not say it.', 'We found no filing since.'],
    'gives a cause': ['It puts the growth down to X.', 'Profit fell because of wages.', 'Sales rose, driven by prices.'],
    'lifts a rate out of a sentence': ['On its own organic measure it grew 5%.', 'Without currency it grew 5%.', 'It grew 5% at existing locations.', 'That is with other things working against it.'],
    'says how somebody came or went': ['Jane Roe takes over.', 'The chief executive stepped down.', 'It has a successor.'],
    'races a price or a customer': ['It has more customers.', 'Will the higher prices last?'],
  };
  assert.deepEqual(Object.keys(says).sort(), FORBIDDEN.map(([rule]) => rule).sort());
  const r = company(5);
  assert.deepEqual(rulesOf(r), []);
  for (const [rule, list] of Object.entries(says)) for (const text of list) {
    assert.ok(rulesOf(r, () => ({ summary: text })).includes(rule), text);
    assert.ok(rulesOf(r, (b) => ({ steps: [...b.steps, { label: 'x', text }] })).includes(rule), text);
  }
  assert.ok(rulesOf(r, () => ({ headline: 'Acme is restructuring' })).includes('restructuring without its filing'));
  assert.ok(rulesOf(r, () => ({ summary: 'This is a sentence that goes on and on, with one thing after another, until nobody who reads it can remember how it began.' })).includes('longer than 20 words'));
});

test('a number in our own words is on record or follows from two that are', () => {
  const r = company(5);
  for (const good of ['Revenue was $1.05B, against $1B a year earlier.', 'Revenue grew 5%.', 'That is $50M more.']) assert.deepEqual(rulesOf(r, () => ({ summary: good })), [], good);
  for (const bad of ['Revenue was $1.5B.', 'Revenue grew 6%.', 'That is $70M more.']) assert.deepEqual(rulesOf(r, () => ({ summary: bad })), ['number is not on record'], bad);
});

test('a quotation is word for word, whole, and never cut before it turns', () => {
  const turn = 'Net sales increased 5% to $1.05 billion on higher volume, partially offset by a decline in China.';
  const r = company(5, [released(turn)]);
  const { b } = check(r);
  const card = b.changes.find((f) => f.id === 'sales')!;
  assert.deepEqual([card.quote, /In its results release:$/.test(card.detail!)], [turn, true]);
  const quote = (text: string) => rulesOf(r, (page) => ({ changes: page.changes.map((f) => (f.id === 'sales' ? { ...f, quote: text } : f)) }));
  assert.deepEqual(quote('Net sales increased 5% to $1.05 billion on higher demand.'), ['quotation is not in the evidence']);
  assert.deepEqual(quote('Net sales increased 5% to $1.05 billion on higher volume'), ['quotation is a piece of a sentence']);
  assert.deepEqual(quote('Net sales increased 5% to $1.05 billion on higher volume…'), ['quotation is cut before it turns']);
  assert.ok(isWhole('Total revenue of $3.4 billion, up 7%') && !isWhole('Total revenue increased 7%, driven by') && !isWhole('Revenue rose 7% on…') && !isWhole('and sales rose 7%.'));
  assert.ok(TURNS.test('partially offset by a decline') && !TURNS.test('and by higher volume'));
});

test('the sentence on total sales comes first, with what it leaves out', () => {
  const of = (quote: string, ...said: Array<[Said['about'], string]>) => quotesOf(released(quote, { said: said.map(([about, text]) => ({ about, text })) }), ['Acme']);
  const [total, without] = ['Revenue of $1.8 billion, up 8% year over year.', 'Revenue of $1.8 billion, up 8% year over year, or $1.9 billion excluding the $69.1 million impact.'];
  assert.equal(of('Organic sales grew 3%.', ['sales_reason', total]).sales?.text, total);
  assert.equal(of(total, ['comparable', without]).sales?.text, without);
  assert.equal(of(total, ['profit_reason', 'Operating profit rose 4%, driven by lower costs.']).profit?.text, 'Operating profit rose 4%, driven by lower costs.');
  for (const [text, rate] of [['Total revenue growth of 8.2 percent includes 4.8 percent organic growth.', 8.2], ['Net sales decreased 1.6%, driven by lower volume.', -1.6], ['Acme’s revenue increased 15% vs. LY.', 15], ['Organic sales grew 3%.', null], ['North segment revenue grew 9%.', null], ['Revenue increased 6% sequentially.', null], ['Revenue for the first nine months increased 40%.', null]] as const) assert.equal(of(text).stated?.change ?? null, rate, text);
});

test('two rates for one quarter are both told, and one of them is rounded only', () => {
  const off = company(7.8, [released('Total revenue growth of 8.2 percent includes 1.3 percent growth from acquisitions.')]);
  assert.equal(check(off).b.headline, 'Acme’s revenue grew 7.8% in its report and 8.2% in its results release');
  assert.deepEqual(rulesOf(off), []);
  assert.ok(rulesOf(off, () => ({ headline: 'Acme’s revenue grew 7.8% last quarter' })).includes('release gives another rate'));
  for (const [change, text] of [[7.8, 'Total revenue increased 8%.'], [7.8, 'Total revenue increased 7.6%.'], [7.8, 'Net sales increased 5% to $0.9 billion.']] as const) assert.equal(check(company(change, [released(text)])).b.headline, 'Acme’s revenue grew 7.8% last quarter', text);
});

test('a rate far from ours that names no year is not shown, and nothing is guessed about it', () => {
  const page = (text: string) => { const { b, wrong } = check(company(6.4, [released(text)])); assert.deepEqual(wrong, []); return b; };
  const undated = page('Total net revenue increased 3 percent to $1.1 billion.');
  assert.doesNotMatch(JSON.stringify([undated.headline, undated.summary, shownFacts(undated)]), /3 percent|\b3%|may compare/);
  assert.equal(page('Total net revenue increased 3 percent from the prior year.').headline, 'Acme’s revenue grew 6.4% in its report and 3% in its results release');
});

test('a purchase or a jump is in the summary, and then nobody is raced', () => {
  for (const day of ['2026-02-02', '2025-10-02']) {
    const r = company(43, [filed('2.01', day), peers]);
    const { b } = check(r);
    assert.match(b.summary, /^It completed a deal by (?:February 2, 2026|October 2, 2025)\. Growth before and after that day does not compare\./);
    assert.ok(!shownFacts(b).some((f) => f.kind === 'peers') && !JSON.stringify([b.headline, b.summary, b.exhibit]).includes('its field'));
    assert.ok(rulesOf(r, () => ({ summary: 'Revenue was $1.43B, against $1B a year earlier.' })).includes('deal is not in the summary'));
    assert.ok(rulesOf(r, (page) => ({ summary: `${page.summary} The middle company in its field grew 3%.` })).includes('races its field across a deal'));
  }
  const jumped = company(36, [peers], [5, 5, 4, 33, 35]);
  assert.match(check(jumped).b.summary, /^Growth jumped in the quarter to March 2026, from 4% to 33%\. (?!Check|In the quarter)/);
  assert.deepEqual(rulesOf(jumped), []);
  assert.ok(rulesOf(jumped, () => ({ summary: 'Revenue was $1.36B, against $1B a year earlier.' })).includes('jump is not in the summary'));
  assert.doesNotMatch(check(company(36, [], [5, 5, 33, 4, 35])).b.summary, /March 2026, from/, 'it did not stay');
  assert.doesNotMatch(check(company(30, [], [-30, -25, -20, 25, 28])).b.summary, /jumped/, 'back from a slump');
  // A purchase after the last day of the quarter is told, and is not in its growth.
  const later = check(company(21, [filed('2.01', '2026-12-04')])).b;
  assert.match(later.summary, /^It completed a deal by December 4, 2026\. The figures here end before that day\. (?!Growth before)/);
  assert.doesNotMatch(JSON.stringify(later.steps), /comes from the deal/);
});

test('every filing on a top office is on the page with its sentence, and named by its day', () => {
  const odd = 'In connection with Mr. Doe’s assumption of the additional role of Chief Executive Officer, his letter agreement ended.';
  const r = company(5, [filed('5.02', '2026-10-29', odd), filed('5.02', '2026-08-24', 'The Board appointed Jane Roe as Chief Financial Officer, effective September 8, 2026.'), filed('5.02', '2026-12-01', 'The Committee approved a stock option award to the Chief Executive Officer, John Doe.'), filed('2.05', '2026-11-02', 'The Company approved a plan to cut 9% of its workforce.')]);
  const { b, wrong } = check(r);
  assert.deepEqual(wrong, []);
  assert.deepEqual(b.changes.filter((f) => ['ceo', 'cfo'].includes(f.kind)).map((f) => [f.title, f.quote === odd]), [['A filing about its chief executive', true], ['Jane Roe is named finance chief', false]]);
  assert.match(b.summary, /A filing of October 29, 2026 is about its chief executive\. A filing of August 24, 2026 is about its finance chief\./);
  assert.doesNotMatch(b.summary, /December 1/, 'an award is no change');
  assert.ok(rulesOf(r, (page) => ({ changes: page.changes.filter((f) => f.kind !== 'ceo') })).includes('filing on a top office has no card'));
  assert.ok(rulesOf(r, () => ({ summary: 'Revenue grew 5%.' })).includes('filing on a top office is not in the summary'));
  assert.ok(rulesOf(r, (page) => ({ changes: page.changes.map((f) => (f.kind === 'ceo' ? { ...f, title: 'John Doe is named chief executive' } : f)) })).includes('name without a certain change'));
});

test('one bad quarter is one, and more are counted', () => {
  const question = (history: number[]) => check(company(-3, [], history)).b.steps.find((s) => s.label === 'The open question')!.text;
  assert.match(question([5, 5, 5, 4, 4]), /one bad quarter/);
  assert.equal(question([5, 5, -2, 4, 4]), 'What would have to change for sales to grow again?');
  assert.ok(rulesOf(company(-3, [], [5, 5, -2, 4, 4]), () => ({ steps: [{ label: 'x', text: 'Is this one bad quarter?' }] })).includes('more than one bad quarter'));
});

test('results that are due first are read first', () => {
  const at = (dates: string[]) => buildBrief(company(5, [released('Total revenue increased 5%.', { results_dates: dates })]), 'sell').steps.find((s) => s.label === 'When')!.text;
  assert.match(at(['2026-10-20', '2026-07-21', '2026-04-21', '2026-01-10', '2025-10-21']), /^After the next results, around January 9\. Read them first/);
  assert.match(at(['2026-10-20', '2026-07-21', '2026-04-21', '2026-02-20', '2025-10-21']), /The next results are due around February 19\./);
});

test('the bars of a split add up to the change of the total', () => {
  const parts = { by: 'segment' as const, period: 'quarter' as const, end: '2026-09-30', currency: 'USD', total: 1.05e9, before: 1e9, list: [{ name: 'Air', value: 6.5e8, prior: 5.5e8 }, { name: 'Land', value: 4e8, prior: 4.5e8 }] };
  const r = company(5); r.evidence.find((e) => e.id === 'sales')!.parts = parts;
  assert.deepEqual(rulesOf(r), []);
  assert.equal(check(r).b.exhibit?.form, 'rows');
  assert.ok(rulesOf(r, (b) => ({ exhibit: { ...b.exhibit!, bars: b.exhibit!.bars.slice(1) } })).includes('bars do not add up'));
});

test('the stop of an abbreviation ends no sentence', () => {
  assert.deepEqual(sentencesOf('Net profit fell 68%. Express U.S. Domestic brought in $1.32B. John J. Morris takes over from St. Clair.'), ['Net profit fell 68%.', 'Express U.S. Domestic brought in $1.32B.', 'John J. Morris takes over from St. Clair.']);
});

// ---------- What 280 real pages taught ----------
test('a sentence starts where it starts: no heading, no bullet, no title of the notice', () => {
  const r = company(20, [released('First Quarter Fiscal Year 2027 Results \x95 Revenue increased 20% to $1.2 billion on higher usage.'), filed('5.02', '2026-10-29', 'Retirement of Jane Roe as Chief Financial Officer On October 27, 2026, Jane Roe told the Board of Acme that she will retire as Chief Financial Officer.')]);
  const { b, wrong } = check(r);
  assert.deepEqual(wrong, []);
  assert.deepEqual(shownFacts(b).filter((f) => f.quote).map((f) => f.quote!.split(' ').slice(0, 2).join(' ')).sort(), ['On October', 'Revenue increased']);
});

test('a sentence that leans on one before it, or names nothing, is left in the filing', () => {
  const card = (event: string, quote: string) => { const { b, wrong } = check(company(5, [filed(event, '2026-10-29', quote)])); assert.deepEqual(wrong, []); return [...b.changes, ...b.more].find((f) => f.url?.includes('2026-10-29') || f.published === '2026-10-29')!; };
  for (const quote of ['On October 29, 2026, the Company completed the Transaction.', 'As a result, the Company completed the sale of all of the shares and units that it held in the business on that day.']) assert.deepEqual([card('2.01', quote).quote, card('2.01', quote).detail], [null, 'Open the filing to see what the deal was.']);
  assert.equal(card('2.01', 'On October 29, 2026, the Company completed the sale of its Lakes business to Birch Corp for cash.').detail, null);
  // The words of a filing on a top office or a plan are shown as they are.
  assert.match(card('2.05', 'These actions include a reduction of approximately 2.5% of the current workforce.').quote!, /^These actions/);
});

test('what stands on the page once is not said again', () => {
  const plain = check(company(5, [released('Total revenue increased 5% to $1.05 billion.')], [5, 5, 5, 5, 8])).b;
  assert.ok(shownFacts(plain).every((f) => f.quote === null), 'the sentence repeats the headline');
  assert.ok(shownFacts(check(company(5, [released('Total revenue increased 5% to $1.05 billion on higher volume.')])).b).some((f) => f.quote));
  assert.equal((JSON.stringify([plain.summary, shownFacts(plain)]).match(/against \$1B a year earlier/g) ?? []).length, 1);
});

test('growth that was fast and got faster is no jump', () => {
  assert.doesNotMatch(check(company(366, [], [46, 57, 196, 346, 379])).b.summary, /jumped/);
  assert.match(check(company(36, [], [5, 5, 4, 5, 33])).b.summary, /jumped/);
});

test('a figure below zero keeps its sign, and all but nothing is not all', () => {
  const behind = check(company(-0.4, [{ ...peers, title: 'x', record: { ...peers.record!, value: -0.4, prior: 10, weighted: 10 } }])).b;
  assert.match(JSON.stringify(behind.steps), /passes the 10% of the middle company in its field \(now −0\.4%\)/);
  const amount = (id: string, kind: 'sales' | 'pretax_profit', value: number, prior: number): EvidenceItem => ({ ...company(5).evidence.find((e) => e.figure?.kind === 'sales')!, id, figure: { kind, value, prior, change: (value / prior - 1) * 100, currency: 'USD', period: 'quarter', end: '2026-09-30' } as Figure });
  const r = company(5); r.evidence = [...r.evidence.filter((e) => e.figure?.kind !== 'sales'), amount('s', 'sales', 1.05e9, 1e9), amount('p', 'pretax_profit', 1e6, 3e8)];
  assert.match(check(r).b.headline, /profit before tax fell more than 99%$/);
});

// ---------- What 72 companies nobody had seen taught ----------
const of = (id: string, kind: Figure['kind'], value: number, prior: number) => doc({ id, figure: figure(kind, value, prior) });
const words = (r: RunRecord) => { const pages = GOALS.map((g) => check(r, g)); for (const p of pages) assert.deepEqual(p.wrong, []); return { ...pages[0], all: JSON.stringify(pages.map(({ b }) => [b.headline, b.summary, b.exhibit, b.steps, b.tiles, shownFacts(b), b.more])) }; };

test('fees that a bank tags as revenue are told nowhere, and its profit leads', () => {
  const bank = (sector: string, profit: Figure['kind'] = 'pretax_profit') => company(3.5, [doc({ id: 'field', source: 'SECTOR', title: sector }), of('p', profit, 2.3e9, 2.35e9), of('n', 'net_result', 1.8e9, 1.9e9), peers]);
  const { b, k, all } = words(bank(TRADES[0]));
  assert.equal(b.headline, 'Acme’s profit before tax fell 2.1% last quarter');
  assert.equal(b.summary, 'Profit before tax was $2.3B, against $2.35B a year earlier.');
  assert.deepEqual([k.sales, k.history.growth, b.exhibit, /[Rr]evenue (?:grew|was)|\$1\.0[34]\dB|middle company/.test(all)], [null, [], null, false]);
  assert.match(b.steps.at(-1)!.text, /^Profit before tax is higher than a year earlier/);
  assert.match(words(bank('20% of US firms in manufacturing use AI', 'operating_profit')).b.headline, /revenue grew 3.5%/, 'elsewhere a gain can do that');
  assert.ok(rulesOf(bank(TRADES[0]), () => ({ summary: 'Its revenue grew.' })).includes('revenue without a total'));
});

test('a total of a year ago that is only a part is not compared with', () => {
  const r = (margin: number, history: boolean, ...more: EvidenceItem[]) => { const x = company(36, [of('g', 'gross_profit', 1.36e9 * 0.72, 1e9 * margin), of('p', 'operating_profit', 4e8, 3e8), ...more], [30, 31, 32, 33, 34]); return history ? x : { ...x, raw_signals: [], series: [] }; };
  const { b, k, all } = words(r(0.8, false));
  assert.deepEqual([k.sales, Math.round(k.total!.value), b.headline], [null, 1.36e9, 'Acme’s operating profit rose 33% last quarter']);
  assert.match(b.summary, /^Revenue was \$1\.36B in the quarter to September 30, 2026\. Operating profit was \$400M, against \$300M/);
  assert.doesNotMatch(all, /36%|\$1B/);
  assert.match(words(r(0.8, false, released('Net revenues of $1.36 billion, an increase of 23% from the prior year.'))).b.headline, /^Acme’s revenue grew 23% last quarter/);
  // A share of sales can move that much. Then the growth before it, or the release, bears the total out.
  for (const same of [r(0.8, true), r(0.75, false), r(0.8, false, released('Net revenues of $1.36 billion, an increase of 36% from the prior year.'))]) assert.match(words(same).b.headline, /^Acme’s revenue grew 36%/);
});

test('a deal is a date and a sentence, and says something on growth only where growth moved', () => {
  const quote = 'The net proceeds of the sale of the notes were used to pay the cash part of the price for the mergers.';
  const still = words(company(0.8, [filed('2.01', '2026-06-04', quote)], [1, 3, -3, 3, -0.4])).b;
  assert.match(still.summary, /^It completed a deal by June 4, 2026\. (?!Growth)/);
  assert.doesNotMatch(JSON.stringify(still.steps), /deal/);
  assert.deepEqual(shownFacts(still).filter((f) => f.kind === 'deal').map((f) => [f.title, f.quote]), [['Completed a deal', quote]]);
  const moved = words(company(30, [filed('2.01', '2026-06-04', quote)], [1, 3, -3, 3, 28])).b;
  assert.match(moved.summary, /Growth before and after that day does not compare\./);
  // Beside a jump and its field the sentence keeps its card.
  const crowded = words(company(22, [filed('2.01', '2026-12-06', quote), of('p', 'operating_profit', 2e8, 1e8), peers], [-1, -2, -2, -8, 28])).b;
  assert.match(crowded.summary, /The figures here end before that day\. Growth jumped/);
  assert.deepEqual(shownFacts(crowded).filter((f) => f.kind === 'deal').map((f) => f.quote), [quote]);
  assert.ok(rulesOf(company(0.8, [filed('2.01', '2026-06-04', quote)], [1, 3, -3, 3, -0.4]), (b) => ({ summary: `${b.summary} Growth before and after that day does not compare.` })).includes('says of a deal what growth does not show'));
});

test('beside a jump stands the middle company of the field, which may have jumped too', () => {
  const field = { ...peers, record: { ...peers.record!, value: 61, prior: 50 } };
  const { b } = words(company(61, [field], [-1, -2, -2, 8, 54]));
  assert.match(b.summary, /^Growth jumped in the quarter to June 2026, from 8% to 54%\. In the quarter around September 2026 the middle company in its field grew 50%\. Revenue was \$1\.61B/);
  assert.ok(shownFacts(b).some((f) => f.kind === 'peers'));
  assert.doesNotMatch(JSON.stringify(b.steps), /purchase|prices/);
});

test('sentences that many pages share hold on each of them', () => {
  assert.match(check(company(-0.7, [of('p', 'operating_profit', 0.9e8, 1e8)])).b.headline, /fell 0\.7% last quarter, and operating profit fell 10%/);
  const unknown = (text: string) => check(company(5, [released(text)])).b.sure!.unknown;
  assert.equal(unknown('Total revenue increased 5%, driven by higher volume in all markets.'), 'We quote the reasons the company gives and do not check them.');
  assert.equal(unknown('Total revenue increased 5%.'), 'These figures show what moved, not why.');
  const step = (r: RunRecord, goal: Goal, label: string) => words(r).b && check(r, goal).b.steps.find((s) => s.label === label)!.text;
  assert.equal(step(company(4, [of('p', 'operating_profit', 8e7, 1e8)]), 'general', 'The open question'), 'What held its profit back?');
  assert.equal(step(company(8, [of('p', 'operating_profit', 1.01e8, 1e8)]), 'general', 'The open question'), 'What would let profit grow as fast as sales?');
  const cash = (loss: number) => /money lasts/.test(step(company(4, [of('p', 'operating_profit', -loss, -loss * 1.1)]), 'join', 'Avoid'));
  assert.deepEqual([cash(5e7), cash(4e8)], [false, true]);
  // Two shares that round alike are the same only where profit and sales grew alike.
  const share = (now: number) => check(company(5, [of('p', 'operating_profit', now, 1e7)])).b;
  const card = (now: number) => [...share(now).changes, ...share(now).more].find((f) => f.id === 'profit')!.detail!;
  assert.match(card(1.05e7), /1\.0% of revenue, the same as a year earlier/);
  assert.match(card(1.09e7), /1\.04% of revenue, against 1\.00%/);
  // The split on the page answers where the fall comes from, and a comparison of another quarter names it.
  const split = company(-8); split.evidence.find((e) => e.id === 'sales')!.parts = { by: 'segment', period: 'quarter', end: '2026-09-30', currency: 'USD', total: 9.2e8, before: 1e9, list: [{ name: 'Air', value: 4e8, prior: 5e8 }, { name: 'Land', value: 5.2e8, prior: 5e8 }] };
  assert.doesNotMatch(step(split, 'compete', 'Find out'), /Which product/);
  assert.match(step(company(-8), 'compete', 'Find out'), /Which product/);
  const other = words(company(5, [{ ...peers, record: { ...peers.record!, value: -0.2, until: '2026-06-30' } }])).b;
  assert.match([...other.changes, ...other.more].find((f) => f.kind === 'peers')!.title, /Acme stood still, in the quarter around June 2026$/);
  assert.equal(buildBrief({ ...company(5), entity: { ...base.entity, name: 'News', legal_name: 'NEWS CORP', wikipedia_title: 'News Corp', cik: '1' } }).name, 'News Corp');
});
