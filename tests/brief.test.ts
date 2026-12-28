import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBrief, leadershipKind } from '../lib/readout/brief';
import { midSentence } from '../lib/readout/words';
import { type Goal, GOALS } from '../lib/readout/brief-copy';
import { amountIn, changeIn, firstCause, handover, placesOf } from '../lib/readout/point';
import { briefToMarkdown } from '../lib/readout/markdown';
import type { EvidenceItem, PublicRecord, Research, RunRecord, Said } from '../lib/types/contracts';
import saved from './fixtures/briefs.json';

/** Real runs of 26 December 2026, cut down to what a brief reads. */
const records = Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, v as unknown as RunRecord]));
const all = Object.values(records);
const BANNED = /no clear shift|steady|mixed picture|momentum|pressure|signals?\b|dimension|z-score|undefined|\bnan\b|\bnull\b|IT services leader/i;
const change = (r: RunRecord, edit: (r: RunRecord) => void) => { const c = structuredClone(r); edit(c); return c; };
const event = (code: string, date: string, quote?: string): EvidenceItem => ({ id: `e${code}${date}`, source: 'EDGAR', title: 'x', url: 'https://www.sec.gov/x', published_at: date, event: code, ...(quote && { quote }) });

test('real companies get a headline about something that happened', () => {
  const headline = (k: string) => buildBrief(records[k]).headline;
  assert.equal(headline('nike'), 'Nike is restructuring while its sales fall 11%');
  assert.equal(headline('starbucks'), 'Starbucks is restructuring while its sales fall 4.5%');
  assert.equal(headline('jpmorgan'), 'JPMorgan’s revenue grew 8.1% last quarter', 'the new finance chief is months away');
  assert.equal(headline('kroger'), 'Kroger’s revenue grew 3% last quarter');
  assert.equal(headline('unilever'), 'Unilever’s sales fell 3.8% in 2025, yet it keeps more of what it sells');
  assert.equal(headline('stripe'), 'No US company filings found for Stripe');
  assert.equal(new Set(all.map((r) => buildBrief(r).headline)).size, all.length, 'no two names share a headline');
});

test('every brief stays short, plain and sourced', () => {
  for (const r of all) for (const goal of Object.keys(GOALS) as Goal[]) {
    const b = buildBrief(r, goal);
    assert.ok(b.headline.split(' ').length <= 18, b.headline);
    assert.ok(b.changes.length <= (b.study === 'leads' ? 6 : 3) && b.tiles.length <= 3 && b.news.length <= 5);
    assert.equal(new Set(b.steps.map((x) => x.label)).size, b.steps.length);
    if (b.sure) assert.ok(b.steps.length >= 2 && b.steps.length <= 4 && b.signs.length > 0, b.name);
    for (const f of [...b.changes, ...b.more]) { assert.match(f.url, /^https:\/\//); assert.ok(f.date, f.title); }
    for (const t of b.tiles) assert.match(t.url, /^https:\/\//);
    const ours = [b.headline, b.summary, b.gap ?? '', ...b.changes.flatMap((f) => [f.title, f.detail ?? '', f.soWhat ?? '']), ...b.tiles.flatMap((t) => [t.label, t.value, t.before ?? '', t.period]), ...b.steps.map((x) => x.text), ...b.signs.map((x) => x.text), b.sure?.numbers.why ?? '', b.sure?.ours.why ?? '', b.sure?.unknown ?? ''].join('\n');
    assert.doesNotMatch(ours, BANNED);
    assert.match(briefToMarkdown(b, r), /^# .+\n/);
  }
});

test('what the reader is there to do changes what to do and nothing else', () => {
  const [sell, join] = [buildBrief(records.nike, 'sell'), buildBrief(records.nike, 'join')];
  assert.notDeepEqual(sell.steps, join.steps);
  assert.deepEqual({ ...sell, steps: 0 }, { ...join, steps: 0 });
});

test('newer results replace older figures; without a usable sentence the brief says so', () => {
  const plain = change(records.nike, (r) => { for (const e of r.evidence) if (e.event === '2.02') { delete e.figure; delete e.quote; } r.evidence = r.evidence.filter((e) => e.event !== '2.05'); });
  const b = buildBrief(plain);
  assert.equal(b.headline, 'Nike has just published new results');
  assert.match(b.changes[0].detail!, /report before/);
  assert.ok(![b.headline, ...b.changes.map((f) => f.title)].some((t) => /4\.3%/.test(t)));
});

test('briefs saved before figures and quotes were kept still open', () => {
  const old = change(records.walmart, (r) => { r.evidence = r.evidence.filter((e) => !e.figure).map(({ event: _e, quote: _q, ...e }) => e); });
  const b = buildBrief(old);
  assert.equal(b.headline, 'Walmart’s revenue grew 5.2% last quarter');
  assert.equal(b.tiles[0].value, '+5.2%');
  assert.equal(buildBrief(change(old, (r) => { r.evidence = []; r.raw_signals = []; r.series = []; })).headline, 'Could not read the figures in Walmart’s US filings');
});

test('old announcements fade and serious ones lead', () => {
  const with_ = (...items: EvidenceItem[]) => buildBrief(change(records.stripe, (r) => { r.evidence = items; }));
  assert.equal(with_(event('1.05', '2026-05-01')).changes.length, 0);
  assert.equal(with_(event('5.02', '2026-12-20', 'Jane Doe was appointed Chief Executive Officer.'), event('1.05', '2026-12-01')).headline, 'Stripe reported a serious cybersecurity incident');
  assert.equal(with_(event('2.01', '2026-12-01', 'Stripe completed its previously announced acquisition of Example.')).headline, 'Stripe completed an acquisition');
  assert.equal(with_(event('2.01', '2026-12-01', 'Parent completed the acquisition of the Company.')).headline, 'Stripe completed a big purchase or sale');
});

test('leadership filings are told apart by whose job it is', () => {
  const kind = (q: string, name?: string) => leadershipKind(q, name);
  assert.equal(kind('Jane Doe will succeed John Roe as Chief Financial Officer of the Firm.'), 'cfo');
  assert.equal(kind('FedEx announced the appointment of Jane Doe as Executive Vice President and Chief Financial Officer of FedEx.', 'FedEx'), 'cfo');
  assert.equal(kind('The Board elected Jane Doe, Chief Executive Officer of Cognite, as a director.'), 'board');
  assert.equal(kind('The Board appointed Jane Doe and John Roe as members of the Board.'), 'board');
  assert.equal(kind('The Committee approved retention awards for the Chief Executive Officer.'), 'pay');
  assert.equal(kind('Jane Doe was appointed Chief Accounting Officer.'), 'finance_role');
  assert.equal(kind('Jane Doe was appointed Chief Operating Officer.'), 'executive');
  assert.equal(leadershipKind(undefined), 'executive');
});

test('a claim about size is only made when the size is known', () => {
  const mayo = buildBrief(records['mayo-clinic']).changes.find((f) => f.kind === 'contracts_up')!;
  assert.match(mayo.soWhat!, /cannot say how much this matters/);
});

test('a rule that only mentions a subject in passing never makes the headline', () => {
  const b = buildBrief(records['cyber-security']);
  assert.doesNotMatch(b.headline, /rule/);
  assert.ok(b.changes.filter((f) => f.kind === 'rule').every((f) => /It mentions Cybersecurity\.$/.test(f.detail!)));
  const named = buildBrief(change(records['cyber-security'], (r) => { r.evidence.push({ id: 'n', source: 'FEDREG', title: 'Rule: Cybersecurity Reporting for Pipelines', url: 'https://www.federalregister.gov/d/1', published_at: '2026-12-20' }); }));
  assert.equal(named.headline, 'Cybersecurity: a new US rule');
});

test('links cannot break out of the exported brief', () => {
  const r = change(records.stripe, (x) => { x.evidence = [{ id: 'x', source: 'GDELT', title: 'Hi](https://evil.example) <img>', url: 'https://a.example/x)![p](https://evil.example/p.png', published_at: null }]; });
  const line = briefToMarkdown(buildBrief(r), r).split('\n').find((l) => l.includes('a.example/x'))!;
  assert.match(line, /x%29!\[p\]%28https/);
  assert.doesNotMatch(line, /\]\(https:\/\/evil/);
});

test('mid-sentence text keeps the capitals that belong there', () => {
  assert.equal(midSentence('US government contracts rose'), 'US government contracts rose');
  assert.equal(midSentence('Revenue fell'), 'revenue fell');
});

test('a boss, an old job or one region is not a change at the top', () => {
  const kind = (q: string, name = 'Walmart') => leadershipKind(q, name);
  assert.equal(kind('Jane Doe was appointed Chief Operating Officer, reporting to John Smith, Chief Executive Officer.'), 'executive');
  assert.equal(kind('Walmart appointed Jane Doe as President and Chief Executive Officer of Walmart U.S., effective February 1, 2027.'), 'executive');
  assert.equal(kind('Jane Doe was appointed as Chief Executive Officer, North America.'), 'executive');
  assert.equal(kind('The Board appointed Jane Doe, who served as Chief Financial Officer until 2020, as Chief Operating Officer.'), 'executive');
  assert.equal(kind('The Board appointed Jane Doe as Chief Financial Officer and principal accounting officer.'), 'cfo');
  assert.equal(kind('Jane Doe was appointed Chief Accounting Officer, reporting to the Chief Financial Officer.'), 'finance_role');
  assert.equal(kind('Jane Doe will become President and Chief Executive Officer of Walmart Inc. on February 1, 2027.'), 'ceo');
  assert.equal(kind('John Roe has transitioned from his role as Chief Business Officer to the role of Senior Advisor to the CEO.'), 'executive');
  assert.equal(kind('Jane Doe has been elected to the Walmart Board of Directors, effective October 1, 2026.'), 'board');
  assert.equal(kind('John Roe notified the Board of his decision to resign as Chief Executive Officer.'), 'ceo');
});

test('a smaller loss is never called money to invest', () => {
  const withProfit = (value: number, prior: number) => buildBrief(change(records.walmart, (r) => { const f = r.evidence.find((e) => e.figure?.kind === 'operating_profit')!.figure!; f.value = value; f.prior = prior; f.change = null; }), 'sell');
  const smaller = withProfit(-1e9, -3e9);
  const fact = smaller.changes.find((f) => f.id === 'profit')!;
  assert.equal(fact.title, 'Operating loss narrowed');
  assert.equal(fact.tone, 'ask');
  assert.doesNotMatch(JSON.stringify(smaller), /extra profit|room for investment/);
  assert.equal(withProfit(-3e9, -1e9).changes.find((f) => f.id === 'profit')!.title, 'Operating loss widened');
  assert.equal(withProfit(-1e9, 1e9).changes.find((f) => f.id === 'profit')!.title, 'Operating profit turned into a loss');
});

test('silence from the main source is not reported as nothing happening', () => {
  const b = buildBrief(change(records.nike, (r) => { r.evidence = []; r.raw_signals = []; r.series = []; r.sources = r.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'failed' } : s)); }));
  assert.equal(b.headline, 'Could not read company filings for Nike this time');
  assert.doesNotMatch(b.summary, /no big change/);
  const unset = buildBrief(change(records.nike, (r) => { r.evidence = []; r.raw_signals = []; r.series = []; r.sources = r.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'failed', message: 'Not connected yet. It needs a one-time setup before it can be used.' } : s)); }));
  assert.match(unset.summary, /not set up/);
});

test('finding nothing, having nothing to read, getting no answer and a quiet company are told apart', () => {
  const as = (statuses: Record<string, string>, edit: (r: RunRecord) => void = () => {}) => buildBrief(change(records.stripe, (r) => {
    r.evidence = []; r.raw_signals = []; r.series = []; r.entity.wikipedia_title = null;
    r.sources = r.sources.map((s) => ({ ...s, status: (statuses[s.source] ?? 'no_data') as typeof s.status }));
    edit(r);
  }));
  const missing = as({ FRED: 'success', SECTOR: 'success' });
  assert.equal(missing.coverage, 'not_found');
  assert.equal(missing.headline, 'Nothing found on record for Stripe');
  assert.equal(missing.steps.length, 0);
  assert.deepEqual(missing.sources.used, [], 'figures on the whole economy are not about this name');
  assert.equal(missing.recheck, false);

  const unanswered = as({ WIKIMEDIA: 'rate_limited' });
  assert.equal(unanswered.coverage, 'thin', 'the company records did answer');
  assert.match(unanswered.summary, /renamed or no longer listed/);
  assert.ok(unanswered.recheck);

  const unlisted = as({ WIKIMEDIA: 'success' }, (r) => { r.entity.wikipedia_title = 'Stripe, Inc.'; });
  assert.equal(unlisted.headline, 'No US company filings found for Stripe');
  assert.deepEqual(unlisted.about?.text, null);

  const listing = (r: RunRecord) => { r.entity.cik = '1'; r.evidence = [{ ...event('', '2026-12-08'), title: 'STRIPE: Report of foreign private issuer (6-K)', event: undefined }]; };
  const unreadable = as({ EDGAR: 'partial' }, listing);
  assert.equal(unreadable.coverage, 'unreadable');
  assert.equal(unreadable.filing?.text, 'Report of foreign private issuer (6-K)');

  const quiet = as({ EDGAR: 'success' }, (r) => { listing(r); r.raw_signals = [{ source: 'EDGAR', entity: 'x', signal_type: 'material_events', raw_value: 0, unit: 'n', timestamp: '2026-12-20', window_days: 90, trace: [] }]; });
  assert.equal(quiet.headline, 'No big announcement in Stripe’s recent US filings');
  for (const b of [missing, unanswered, unlisted, unreadable]) assert.doesNotMatch(`${b.headline} ${b.summary}`, /no big|nothing stood out/i);
});

test('a dismissal is a change of people, a cancelled plan is about pay', () => {
  assert.equal(leadershipKind('Accenture plc terminated John Walsh from his role as Chief Executive Officer—Americas, effective immediately.', 'Accenture'), 'executive');
  assert.equal(leadershipKind('The Board removed Jane Doe as Chief Executive Officer.'), 'ceo');
  assert.equal(leadershipKind('The Committee terminated the 2020 Bonus Plan as from January 1, 2027.'), 'pay');
  assert.equal(leadershipKind('Upon termination of employment, all unvested retention awards are forfeited.'), 'pay');
});

test('a leadership filing nobody could read is listed, not presented as a change', () => {
  const b = buildBrief(change(records.stripe, (r) => { r.evidence = [event('5.02', '2026-12-20')]; }));
  assert.equal(b.changes.length, 0);
  assert.match(b.more[0].detail!, /could not read what changed/);
});

test('wording follows size and direction', () => {
  const walmart = (sales: [number, number], profit: [number, number]) => buildBrief(change(records.walmart, (r) => {
    r.evidence = r.evidence.filter((e) => e.event !== '2.02');
    for (const [kind, [value, prior]] of [['sales', sales], ['operating_profit', profit]] as const) Object.assign(r.evidence.find((e) => e.figure?.kind === kind)!.figure!, { value, prior, change: (value / prior - 1) * 100 });
  }), 'buy');
  const kind = (b: ReturnType<typeof buildBrief>, id: string) => [...b.changes, ...b.more].find((f) => f.id === id)!.kind;
  assert.equal(kind(walmart([120e9, 100e9], [11e9, 10e9]), 'profit'), 'profit_thin');
  assert.equal(kind(walmart([120e9, 100e9], [5e9, -1e9]), 'profit'), 'profit_swing', 'the quarter before made money too');
  assert.equal(kind(walmart([103e9, 100e9], [11e9, 10e9]), 'sales'), 'sales_flat');
  const amounts = walmart([1.5612e9, 1.4488e9], [2e8, 1e8]).changes.find((f) => f.id === 'sales')!;
  assert.match(amounts.detail!, /\$1\.56B .* \$1\.45B/);
});

test('contracts cancelled on balance are not shown as an amount', () => {
  const b = buildBrief(change(records['mayo-clinic'], (r) => { Object.assign(r.evidence.find((e) => e.figure?.kind === 'contracts')!.figure!, { value: -150_000, prior: 43.7e6, change: -100.3 }); }));
  const f = [...b.changes, ...b.more].find((x) => x.id === 'contracts')!;
  assert.equal(f.title, 'No new US government contract money on balance');
  assert.doesNotMatch(f.detail!, /-|−/);
});

test('interest is news only outside its usual range, and one spike does not move what is usual', () => {
  const views = (value: number, history: number[]) => buildBrief(change(records['renewable-energy'], (r) => {
    r.evidence = []; r.raw_signals = [{ source: 'WIKIMEDIA', entity: 'x', signal_type: 'public_attention', raw_value: value, unit: 'views', timestamp: '2026-12-25', window_days: 14, source_url: 'https://en.wikipedia.org/x', trace: [] }];
    r.series = [{ source: 'WIKIMEDIA', signal_type: 'public_attention', points: history.map((v, i) => ({ ts: new Date(Date.parse('2026-12-11') - (history.length - i) * 14 * 86_400_000).toISOString(), value: v })) }];
  }));
  assert.equal(views(509, [545, 506, 424, 425, 532, 608, 1343]).changes.length, 0);
  // Most pages dip by a quarter around the holidays.
  assert.equal(views(193, [233, 355, 258, 301, 429, 326, 267]).changes.length, 0);
  const down = views(120, [233, 355, 258, 301, 429, 326, 267]).changes[0];
  assert.equal(down.kind, 'interest_down');
  assert.doesNotMatch(down.soWhat!, /More attention/);
});

test('the page says what the typed words were understood as', () => {
  const r = change(records.walmart, (x) => { x.entity.typed = 'walmrt'; });
  const b = buildBrief(r);
  assert.equal(b.typed, 'walmrt');
  assert.match(briefToMarkdown(b, r), /Showing Walmart for “walmrt”/);
});

test('names keep their usual spelling', () => {
  const headline = (name: string) => buildBrief(change(records.walmart, (r) => { r.entity.name = name; r.entity.wikipedia_title = null; })).headline;
  assert.match(headline('McDonald\'s'), /^McDonald's revenue/);
  assert.match(headline('at&t'), /^AT&T’s/);
  assert.match(headline('3m'), /^3M’s/);
  assert.match(headline('nike'), /^Nike’s/);
});

// ---------- Claims that go no further than the record ----------
test('a job at another organisation or in one division is never the top job here', () => {
  const cases: Array<[string, string, string?]> = [
    ['board', 'On December 8, 2026, the Board of Directors elected Jane Doe, retired Chief Executive Officer and Chairman of Acme Corp., as a director.', 'Target'],
    ['board', 'The Board elected Jane Doe, former Chief Financial Officer for Pfizer, to the Board.', 'Target'],
    ['executive', 'The Company appointed Jane Doe as President and Chief Executive Officer, Old Navy, effective February 1, 2027.', 'Gap'],
    ['executive', 'Jane Doe was appointed Chief Executive Officer, Sam’s Club.', 'Walmart'],
    ['executive', 'Jane Doe was appointed Chief Executive Officer, Walmart International.', 'Walmart'],
    ['executive', 'The Board appointed Jane Doe, the Company’s Chief Financial Officer, as Chief Operating Officer.'],
    ['ceo', 'The Board appointed Jane Doe as Chief Executive Officer and Chairman of the Board.'],
    ['ceo', 'The Company announced the retirement of its Chief Executive Officer, John Roe, effective March 1, 2027.'],
    ['ceo', 'The Board of Directors named Jane Doe, 51, Chief Executive Officer, effective immediately.'],
  ];
  for (const [kind, quote, name] of cases) assert.equal(leadershipKind(quote, name), kind, quote);
});

test('every plain way of leaving is a departure, and pay is only what speaks of pay', () => {
  assert.equal(leadershipKind('On December 8, 2026, Mr. Roe, the Company’s Chief Executive Officer, passed away unexpectedly.'), 'ceo');
  assert.equal(leadershipKind('Jane Doe informed the Company that she will leave her role as Chief Financial Officer.'), 'cfo');
  assert.equal(leadershipKind('Mr. Roe will cease to serve as Chief Executive Officer effective January 1, 2027.'), 'ceo');
  assert.equal(leadershipKind('Jane Doe resigned as Chief Executive Officer and will receive severance of $2 million.'), 'ceo');
  assert.equal(leadershipKind('The Committee approved equity awards for the named executive officers.'), 'pay');
  assert.equal(leadershipKind('The Company and Mr. Roe signed a letter about his service as Chief Executive Officer.'), 'unread');
});

const withFigures = (key: string, figures: Record<string, [value: number, prior: number]>, edit: (r: RunRecord) => void = () => {}) => change(records[key], (r) => {
  r.evidence = r.evidence.filter((e) => e.event !== '2.02');
  for (const [kind, [value, prior]] of Object.entries(figures)) Object.assign(r.evidence.find((e) => e.figure?.kind === kind)!.figure!, { value, prior, change: (value / prior - 1) * 100 });
  edit(r);
});

test('a quarter that is long over is named, not called the last one', () => {
  const b = buildBrief(withFigures('walmart', { sales: [120e9, 100e9], operating_profit: [11e9, 9e9] }, (r) => { r.created_at = '2027-06-20T00:00:00Z'; }));
  assert.doesNotMatch(`${b.headline} ${b.summary} ${b.changes.map((f) => f.title).join(' ')}`, /last quarter|yearly/);
  assert.match(b.headline, /in the quarter to \w+ 2026/);
  assert.match(b.summary, /figures are from the quarter to .* the newest we could read/);
  assert.match(buildBrief(records.unilever).summary, /yearly figures/);
});

test('profit "returned" only when the quarter just before was a loss', () => {
  const boeing = buildBrief(records.boeing);
  assert.doesNotMatch(JSON.stringify([boeing.headline, boeing.summary, boeing.changes, boeing.steps]), /returned after|will it last/);
  assert.ok([...boeing.changes, ...boeing.more].some((f) => f.title === 'Made an operating profit, against a loss a year earlier'));
  const back = buildBrief(withFigures('walmart', { operating_profit: [5e9, -1e9] }, (r) => { r.series.find((s) => s.signal_type === 'operating_margin')!.points.at(-1)!.value = -2; }));
  assert.ok(back.changes.some((f) => f.title === 'Operating profit returned after a loss'));
});

test('a topic is unanswered only when a record that would know it is silent', () => {
  const topic = (failed: string) => buildBrief(change(records['quantum-computing'], (r) => {
    r.evidence = []; r.raw_signals = []; r.series = [];
    r.sources = r.sources.map((s) => ({ ...s, status: s.source === failed ? 'rate_limited' : 'no_data' }));
  }));
  assert.equal(topic('GITHUB').coverage, 'thin');
  assert.equal(topic('FEDREG').coverage, 'unanswered');
});

test('a filing we could not read is never covered by "nothing stood out"', () => {
  const b = buildBrief(change(records.stripe, (r) => { r.evidence = [event('5.02', '2026-12-20')]; r.sources = r.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)); }));
  assert.equal(b.headline, 'Could not read a leadership filing from Stripe');
  assert.doesNotMatch(b.summary, /nothing stood out/i);
});

test('a registered company is not told that it has no filings, and a source nobody asked found nothing out', () => {
  const as = (edit: (r: RunRecord) => void) => buildBrief(change(records.walmart, (r) => { r.evidence = []; r.raw_signals = []; r.series = []; edit(r); }));
  const registered = as((r) => { r.sources = r.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'no_data' } : s)); });
  assert.equal(registered.coverage, 'unreadable');
  assert.equal(registered.gap, null);
  assert.ok(!registered.sources.empty.includes('EDGAR'));
  assert.doesNotMatch(`${registered.headline} ${registered.summary}`, /found none|No US company filings/);
  assert.equal(as((r) => { r.sources = r.sources.filter((s) => s.source !== 'EDGAR'); }).coverage, 'unanswered');
});

test('buildings are bought without merging teams', () => {
  const deal = (quote: string) => buildBrief(change(records.stripe, (r) => { r.evidence = [event('2.01', '2026-12-10', quote)]; })).changes[0];
  const homes = deal('On December 10, 2026, the Company completed its previously announced acquisition of a portfolio of 12 industrial properties for $400 million.');
  assert.equal(homes.title, 'Completed an acquisition');
  assert.equal(homes.kind, 'asset_deal');
  assert.equal(deal('The Company completed its acquisition of all of the outstanding shares of Example, Inc.').kind, 'deal');
});

test('official documents keep their title, their author and their stage', () => {
  const doc = (title: string) => buildBrief(change(records['cyber-security'], (r) => { r.evidence = [{ id: 'n', source: 'FEDREG', title, url: 'https://www.federalregister.gov/d/1', published_at: '2026-12-20' }]; r.raw_signals = []; r.series = []; }));
  const signed = doc('Presidential Document: Strengthening Cybersecurity');
  assert.equal(signed.changes[0].detail, 'Signed by the US President.');
  assert.match(signed.headline, /signed by the US President/);
  assert.match(doc('Rule: Cybersecurity Program; Interim Final Rule With Comment Period').changes[0].detail!, /^Interim rule from a US agency\. It asks for comments\./);
});

// ---------- The point: facts joined by rules ----------
const NOW = Date.parse('2026-12-26');
const release = (change: number, said: Array<[Said['about'], string]>, dates?: string[]): EvidenceItem => ({ id: 'release', source: 'EDGAR', title: 'Results', url: 'https://www.sec.gov/r', published_at: '2026-12-17', event: '2.02',
  quote: 'x', figure: { kind: 'sales', value: null, prior: null, change, currency: 'USD', period: 'quarter', end: null }, said: said.map(([about, text]) => ({ about, text })), ...(dates && { results_dates: dates }) });
const plan: EvidenceItem = { ...event('2.05', '2026-10-01', 'x'), said: [
  { about: 'plan_what', text: 'The program includes a new campus in India.' }, { about: 'plan_cost', text: 'It is expected to result in pre-tax charges of approximately $1.0 billion, in addition to approximately $0.3 billion recognized before.' },
  { about: 'plan_when', text: 'Approximately $0.3 billion falls in fiscal 2027, with the remainder through fiscal 2031.' }, { about: 'plan_savings', text: 'The program is expected to deliver approximately $2.5 billion in savings through fiscal 2031.' }] };
const record = (source: EvidenceItem['source'], title: string, rec: Partial<PublicRecord> & Pick<PublicRecord, 'kind'>, more: Partial<EvidenceItem> = {}): EvidenceItem => ({ id: `${source}-${rec.kind}-${title}`, source, title, url: 'https://example.gov/x', published_at: '2026-12-01', record: { value: null, prior: null, unit: 'count', ...rec }, ...more });
const company = (items: EvidenceItem[], goal: Goal = 'sell') => buildBrief(change(records.stripe, (r) => {
  r.entity.name = 'Acme'; r.entity.cik = '1'; r.evidence = items; r.raw_signals = []; r.series = []; r.created_at = new Date(NOW).toISOString();
  r.sources = r.sources.map((x) => (x.source === 'EDGAR' ? { ...x, status: 'success' } : x));
}), goal);
const text = (b: ReturnType<typeof buildBrief>) => JSON.stringify([b.headline, b.summary, b.steps, b.signs, b.sure, b.changes.map((f) => [f.title, f.detail, f.soWhat])]);

test('a plan and falling sales become one point, with its cost, end and savings', () => {
  const b = company([release(-11, [['regions', 'Brand revenues were down 11 percent, primarily due to declines in Greater China, North America and EMEA.']], ['2026-12-17', '2026-10-01', '2026-06-25', '2026-03-19', '2025-12-18']), plan]);
  assert.equal(b.headline, 'Acme is spending about $1 billion to restructure while its sales fall 11%');
  const f = b.changes.find((x) => x.kind === 'restructuring')!;
  assert.equal(f.detail, 'It costs about $1 billion. It expects to save about $2.5 billion. It runs to fiscal 2031.');
  assert.equal(f.quote, 'The program includes a new campus in India.');
  assert.match(b.changes[0].soWhat!, /Greater China, North America and EMEA/);
  assert.match(b.signs[0].text, /around March 18/);
});

test('a fall caused by what is counted is never read as weak demand', () => {
  for (const [reason, like] of [
    ['Consolidated net revenues decreased 4% to $9.1 billion, primarily driven by the conversion of retail operations in China to a licensed joint venture model', 'Global comparable sales increased 7.2%'],
    ['Net sales decreased 4 percent, primarily due to the divestiture of the snacks business.', null],
  ] as const) {
    const b = company([release(-4, [['sales_reason', reason], ...(like ? [['comparable', like] as [Said['about'], string]] : [])]), plan]);
    assert.doesNotMatch(text(b), /tighter approvals|under review|losing ground|Cost comes before/);
    assert.match(b.headline, like ? /fell 4%, but it grew 7\.2% at existing locations/ : /no longer counted/);
  }
  const bought = company([release(14, [['sales_reason', 'Net sales increased 14 percent, driven by the acquisition of Example.']])]);
  assert.match(bought.headline, /mostly by buying another business/);
  const organic = company([release(1, [['comparable', 'Sales were up 1% reported and organic sales up 7%, driven by broad-based growth.']])]);
  assert.doesNotMatch(organic.headline, /undefined|NaN/);
});

test('new locations are told apart from growth at the ones it has', () => {
  assert.equal(company([release(10, [['comparable', 'Comparable restaurant sales increased 1.1%']])]).headline, 'Acme grew 10%, but only 1.1% at the locations it already had');
});

test('a cause named after "partially offset by" does not count', () => {
  assert.equal(firstCause('Net revenues increased 2.3 percent driven by Organic growth of 2.1 percent, partially offset by a divestiture.'), 'Organic growth of 2.1 percent');
  assert.equal(firstCause('Sales rose.'), '');
});

test('amounts and changes are read as written', () => {
  assert.equal(amountIn('pre-tax charges of up to $2.2 billion, including about $500 million in 2026'), 'up to $2.2 billion');
  assert.equal(amountIn('costs to range from $175 million to $275 million, substantially all cash'), '$175 million to $275 million');
  assert.equal(amountIn('no amount'), null);
  assert.equal(amountIn('$9 per share'), null);
  assert.equal(changeIn('Operating income decreased 18 percent to $820 million'), -18);
  assert.equal(changeIn('primarily driven by a 5.2% increase in average ticket'), 5.2);
  assert.equal(changeIn('Operating margin was 7.4 percent'), null);
});

test('its field is only blamed or credited when the figures say so', () => {
  const peers = (own: number, median: number) => record('PEERS', `Acme's sales fell 8% in the quarter around September 2026, while the middle company of 31 other clothing brands grew ${median}%`, { kind: 'peers', value: own, prior: median, weighted: median, unit: 'percent', of: 31, until: '2026-09-30' });
  const own = company([release(-8, []), peers(-8, 3)]);
  assert.equal(own.headline, 'Acme’s sales fell 8% while its field grew 3%');
  assert.match(own.summary, /field grew 3%, so the market does not explain the fall/);
  assert.equal(company([release(-8, []), record('PEERS', 'Sales fell 8%, while the middle company of 9 other clothing brands grew 3%', { kind: 'peers', value: -8, prior: 3, unit: 'percent', of: 9, until: '2026-09-30' })]).headline, 'Acme’s revenue fell 8% last quarter', 'without knowing where most of the money went, its field is not blamed');
  const field = company([release(-8, []), peers(-8, -7)]);
  assert.match(field.headline, /and so did most of its field/);
  assert.match(field.changes.find((f) => f.kind === 'peers')!.soWhat!, /the market, not the company/);
  assert.equal(company([release(-8, []), peers(-8, -4)]).changes.find((f) => f.kind === 'peers')!.soWhat, null);
});

test('a new boss who has not started does not decide yet', () => {
  const b = company([release(8, []), event('5.02', '2026-11-20', 'Jane Doe will succeed John Roe as Chief Financial Officer of the Company, following its fourth-quarter 2026 results.')]);
  assert.match(b.steps[0].text, /The current finance chief until its fourth quarter 2026 results/);
  const later = company([release(8, []), event('5.02', '2026-11-20', 'Jane Doe will succeed John Roe as Chief Financial Officer of the Company, following its first-quarter 2027 results.')]);
  assert.equal(later.headline, 'Acme’s revenue grew 8% last quarter', 'a change months away is not the point of the page');
  assert.ok(later.changes.some((f) => f.kind === 'cfo'));
  const started = company([release(8, []), event('5.02', '2026-11-20', 'Jane Doe was appointed Chief Financial Officer, effective December 1, 2026.')]);
  assert.doesNotMatch(text(started), /until December/);
});

test('a private company leads with money before talk', () => {
  const b = company([record('LOBBYING', 'Acme reported lobbying on “Stablecoins” in the first quarter of 2026', { kind: 'lobbying', words: ['Stablecoins'] }, { highlight: 'new' }),
    record('USASPENDING', 'Acme won $320M in federal grants', { kind: 'grants_won', value: 3.2e8, prior: 3e8, unit: 'usd', names: [{ name: 'National Institutes of Health', value: 2.8e8 }] })]);
  assert.equal(b.headline, 'Acme won $320M in US government grants, mostly from National Institutes of Health');
  assert.match(b.steps[0].text, /manages grants/);
  const talk = company([record('LOBBYING', 'Acme reported lobbying on “Stablecoins” in the first quarter of 2026', { kind: 'lobbying', words: ['Stablecoin rules for banks'] }, { highlight: 'new' })]);
  assert.match(talk.summary, /not what it will spend/);
  assert.equal(talk.sure!.ours.word, 'Thin');
});

test('a subject with money, winners and dates says where to start; talk alone says so', () => {
  const topic = (items: EvidenceItem[]) => buildBrief(change(records['cyber-security'], (r) => { r.evidence = items; r.raw_signals = []; r.series = []; r.created_at = new Date(NOW).toISOString(); }));
  const b = topic([record('USASPENDING', 'Contracts that mention cybersecurity', { kind: 'contract_agencies', value: 4.1e9, prior: 3.6e9, unit: 'usd', names: [{ name: 'Department of Defense', value: 2e9 }] }),
    record('FEDREG', 'Comments close January 14, 2027: Cybersecurity for Pipelines', { kind: 'rule_date', due: { what: 'comments_close', date: '2027-01-14' } }), record('SECSEARCH', '183 filings', { kind: 'mentions', value: 183, prior: 120 })]);
  assert.equal(b.headline, 'Cybersecurity: US agencies put $4.1B into contracts that mention it, up 14%');
  assert.match(b.steps[0].text, /^Department of Defense\. It put \$2B/);
  assert.match(b.signs[0].text, /January 14/);
  const talk = topic([record('SECSEARCH', '183 filings', { kind: 'mentions', value: 183, prior: 120 })]);
  assert.match(talk.headline, /talk is not spending/);
  assert.match(talk.summary, /no record of who pays/);
});

test('a person gets a description and nothing else, and a shared name says so', () => {
  const person = buildBrief(change(records.walmart, (r) => { r.entity.is_person = true; }));
  assert.match(person.summary, /companies, industries and topics, not on people/);
  assert.deepEqual([person.changes.length, person.steps.length, person.around.length], [0, 0, 0]);
  const shared = change(records.walmart, (r) => { r.entity.is_shared = true; });
  assert.equal(buildBrief(shared).around.length, 0);
  assert.match(briefToMarkdown(buildBrief(shared), shared), /Several companies are called/);
});

test('no advice is repeated between companies in different situations', () => {
  // JPMorgan and Walmart are both simply growing, so only one of them is here.
  const lines = ['nike', 'unilever', 'mayo-clinic', 'walmart', 'kroger'].map((k) => new Set(buildBrief(records[k], 'sell').steps.filter((x) => x.label !== 'When').map((x) => x.text)));
  for (const [i, a] of lines.entries()) for (const b of lines.slice(i + 1)) assert.ok(![...a].some((x) => b.has(x)), [...a].join(' | '));
});

test('a figure without deals or a named product is used as the company gives it, and a better one is good news', () => {
  const honeywell = company([release(1, [['sales_reason', 'The company reported third-quarter sales of $5.0 billion, up 1% reported and 7% organic, driven by broad-based strength.']])]);
  assert.equal(honeywell.headline, 'Acme’s revenue grew 1%, but 7% without deals and currency');
  assert.match(honeywell.summary, /Deals and currency took about 6 points off its growth/);
  const pfizer = company([release(0.2, [['comparable', 'Excluding contributions from Comirnaty and Paxlovid, revenues for the third quarter grew 7% operationally.']])]);
  assert.match(pfizer.headline, /7% without Comirnaty and Paxlovid/);
  assert.doesNotMatch(text(pfizer), /existing locations|openings/);
});

test('growth far behind its field is told as a gap, not as growth', () => {
  const b = company([release(3.9, []), record('PEERS', "Acme's sales grew 4% in the quarter around September 2026, while the middle company of 34 other aerospace and defense companies grew 14%", { kind: 'peers', value: 3.9, prior: 14, weighted: 12, unit: 'percent', of: 34, until: '2026-09-30' })]);
  assert.equal(b.headline, 'Acme’s sales grew 3.9% while its field grew 14%');
  assert.match(b.steps.find((x) => x.label === 'Say')!.text, /The middle company in your field grew 14%/);
  assert.doesNotMatch(text(b), /customers come|wins customers|losing (?:ground|customers)/, 'the figures do not say why');
  const fact = b.changes.find((f) => f.kind === 'peers')!;
  assert.equal(fact.title, 'The middle company in its field grew 14%, Acme grew 3.9%');
  assert.match(fact.detail!, /34 other aerospace and defense companies/);
});

test('two different quarters on one page are explained', () => {
  const b = company([release(-11, []), record('PEERS', "Acme's sales fell 4% in the quarter around September 2026, while the middle company of 25 other clothing brands grew 4%", { kind: 'peers', value: -4.3, prior: 3.5, unit: 'percent', of: 25, until: '2026-09-30' })]);
  assert.match(b.changes.find((f) => f.kind === 'peers')!.soWhat!, /a different quarter/);
});

test('a date is told with the contract it belongs to', () => {
  const b = buildBrief(change(records['cyber-security'], (r) => { r.raw_signals = []; r.series = []; r.created_at = new Date(NOW).toISOString(); r.evidence = [
    record('USASPENDING', '2 large US contracts end', { kind: 'contract_ending', unit: 'usd', due: { what: 'contract_ends', date: '2027-08-05' }, names: [{ name: 'Large Firm (ends September 29, 2027)', value: 9e7 }, { name: 'Small Firm (ends August 5, 2027)', value: 1e7 }] })]; }));
  assert.match(b.steps.map((x) => x.text).join(' '), /Small Firm’s contract ends August 5/);
  assert.match(b.signs[0].text, /Small Firm/);
});

test('lobbying is left out where the figures say more, and a plan that is over has no deadline', () => {
  const b = company([release(-3, []), record('LOBBYING', 'Acme reported lobbying on “Medals”', { kind: 'lobbying', words: ['Medals'] }, { highlight: 'new' }),
    { ...plan, said: [{ about: 'plan_cost', text: 'about $300 million of charges' }, { about: 'plan_when', text: 'The closures will be completed by the end of fiscal 2026.' }] }]);
  assert.ok(!b.changes.some((f) => f.kind === 'lobbying'));
  assert.doesNotMatch(text(b), /fiscal 2026/);
});

// ---------- What a review of 60 real briefs found wrong ----------
const reported = (kind: 'sales' | 'operating_profit', value: number, prior: number, extra: object = {}): EvidenceItem => ({ ...event('10-Q', '2026-11-01', undefined as unknown as string), event: undefined, id: kind, title: kind, figure: { kind, value, prior, change: (value / prior - 1) * 100, currency: 'USD', period: 'quarter', end: '2026-10-23', ...extra } }) as EvidenceItem;

test('money that came once is not counted as doing better', () => {
  const b = company([reported('sales', 9.3e9, 8.9e9), reported('operating_profit', 3.4e9, 1.7e9, { gain: { label: 'Gain on MiniMed separation', value: 2e9 } })]);
  assert.doesNotMatch(text(b), /keeps? more of/);
  const profit = b.changes.find((f) => f.id === 'profit')!;
  assert.match(profit.detail!, /includes a gain of \$2B, listed as “Gain on MiniMed separation”/);
  assert.match(profit.soWhat!, /Without that gain it keeps 15\.1% of revenue, against 19\.1%/);
});

test('only the newest release speaks for the company', () => {
  const b = company([{ ...release(-9, []), published_at: '2026-12-10' }, { ...release(4, [['regions', 'Sales were down, primarily due to declines in Greater China.']]), id: 'old', published_at: '2026-09-10' }]);
  assert.doesNotMatch(text(b), /Greater China/);
});

test('when a new boss starts is read from the date, and never guessed', () => {
  const now = Date.parse('2026-12-28');
  assert.equal(handover('Ms. Doe will begin as Chief Executive Officer on, January 1, 2027.', now).from, 'January 1');
  assert.equal(handover('to succeed John Roe following its first-quarter 2027 financial reporting', now).from, 'its first quarter 2027 results');
  assert.deepEqual(handover('Jane Doe will become Chief Financial Officer, effective as of the Effective Date.', now), { from: null, date: null, pending: true, near: false });
  assert.deepEqual(handover('Jane Doe was appointed Chief Financial Officer, effective December 1, 2026.', now), { from: null, date: null, pending: false, near: true });
  assert.equal(handover('following the third-quarter 2026 results', now).from, null, 'those are out');
});

test('where sales fell is a place or nothing', () => {
  assert.equal(placesOf('Americas net revenue decreased 16%, China Mainland net revenue decreased 2%.'), 'Americas');
  assert.equal(placesOf('primarily due to declines in Greater China, North America and EMEA.'), 'Greater China, North America and EMEA');
  assert.equal(placesOf('declines in customer traffic and lower prices'), null);
  assert.equal(placesOf('Total net sales decreased 5%'), null);
});

test('a field where the money went another way is no gap', () => {
  const beside = (weighted: number) => company([release(1.2, []), record('PEERS', 'Sales grew 1%, while the middle company of 9 other carmakers grew 18%', { kind: 'peers', value: 1.2, prior: 18, weighted, unit: 'percent', of: 9, until: '2026-09-30' })]);
  assert.match(beside(15).headline, /while its field grew 18%/);
  assert.doesNotMatch(beside(2).headline, /field/);
});

test('products left out of a figure were not sold', () => {
  const b = company([release(-0.4, [['comparable', 'Excluding contributions from Comirnaty and Paxlovid, revenues for the third quarter grew 7% operationally.']])]);
  assert.doesNotMatch(text(b), /what is left after|which company you now|carry over/i);
  assert.match(b.changes[0].quote!, /Excluding contributions/, 'the 7% in the headline can be read on the page');
});

test('a source with a fact on the page is never listed as having nothing', () => {
  for (const r of Object.values(records)) {
    const b = buildBrief(r);
    const shown = new Set([...b.changes, ...b.more.filter((f) => f.points > 0)].map((f) => f.by));
    assert.ok(![...b.sources.other, ...b.sources.empty].some((id) => shown.has(id)), b.name);
  }
});

test('no lines above "Do this" promise what the reader cannot see: who already works there is named', () => {
  const b = buildBrief(change(records.stripe, (r) => {
    r.entity.name = 'Kaiser Permanente'; r.evidence = [1, 2].map((n) => ({ ...r.evidence[0], source: 'LCA', id: `l${n}`, url: 'https://www.dol.gov/', event: undefined, quote: undefined, figure: undefined, title: `Vendor ${n}: visa filings for ${40 / n} IT roles at Kaiser Permanente, October 2025 to June 2026` })) as EvidenceItem[]; r.raw_signals = []; r.series = [];
  }), 'sell');
  assert.equal(b.headline, 'Vendor 1 filed to place 40 IT people at Kaiser Permanente');
  assert.match(b.steps.find((x) => x.label === 'Say')!.text, /Vendor 1 and Vendor 2/);
});

test('praise is not a reason for growth', () => {
  const b = (why: string) => company([release(20, [['sales_reason', `Revenue increased 20%, driven by ${why}.`]])]);
  assert.doesNotMatch(text(b('continued strong execution in infrastructure')), /you credit/);
  assert.match(text(b('higher membership fees')), /you credit higher membership fees/);
});

const STUDY: Research = {
  headline: 'Revenue grew while a shutdown waits', why: 'Sales rose 2.6%. A regulator wants more time.', unknown: 'Full-year results are not out.', made_at: '2026-12-28T00:00:00Z',
  findings: ['a', 'b', 'c', 'd'].map((x, i) => ({ title: `Finding ${x}`, detail: `Detail ${x}.`, date: `2026-1${i % 3}-05`, tone: (['good', 'hard', 'ask'] as const)[i % 3], sources: [{ url: `https://www.${x}.example/page`, title: x }, { url: `https://${x}2.example/`, title: x }] })),
  actions: [{ reader: 'anyone', label: 'Ask', text: 'Ask about it.' }, { reader: 'anyone', label: 'Check', text: 'Check it.' }, { reader: 'sell', label: 'Offer', text: 'Offer it.' }, { reader: 'buy', label: 'Hold', text: 'Hold off.' }],
  watch: [{ text: 'Results come out', date: '2027-01-29', url: 'https://ir.example/' }],
};
test('the web study leads where records make no point, and only adds where they do', () => {
  for (const r of all) {
    const plain = buildBrief(r);
    const b = buildBrief({ ...r, research: STUDY });
    if (b.person) { assert.equal(b.study, null); continue; }
    if (!b.topic && plain.sure && r.entity.cik) {
      assert.deepEqual([b.study, b.headline, b.steps.length, b.web.length], ['adds', plain.headline, plain.steps.length, 4]);
    } else {
      assert.deepEqual([b.study, b.headline, b.changes.length, b.web.length, b.sure?.ours.word], ['leads', STUDY.headline, 4, 0, 'Fair']);
      assert.deepEqual(buildBrief({ ...r, research: STUDY }, 'sell').steps.map((s) => s.label), b.topic ? ['Ask', 'Check'] : ['Offer', 'Ask', 'Check']);
      assert.ok(plain.changes.every((f) => b.more.some((m) => m.id === f.id)), 'what the records said is still on the page');
    }
    const text = briefToMarkdown(b, { ...r, research: STUDY });
    for (const f of STUDY.findings) assert.ok(text.includes(f.title) && text.includes(f.sources[0].url));
    assert.match(text, /AI/);
  }
});
test('a damaged web study is left out and does not break the brief', () => {
  const r = all[0];
  for (const bad of [{}, { ...STUDY, findings: [{}] }, { ...STUDY, watch: null }]) assert.deepEqual(buildBrief({ ...r, research: bad as unknown as Research }), buildBrief(r));
});
