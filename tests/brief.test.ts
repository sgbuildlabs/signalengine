import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgar } from '../lib/agents/edgar';
import { buildBrief, EVENT_KINDS, leadershipKind, NOT_EVENTS, shownFacts } from '../lib/readout/brief';
import { readLeadership } from '../lib/readout/leadership';
import { midSentence } from '../lib/readout/words';
import { type Goal, GOALS } from '../lib/readout/brief-copy';
import { briefToMarkdown } from '../lib/readout/markdown';
import type { EvidenceItem, Figure, PublicRecord, Research, RunRecord, Said } from '../lib/types/contracts';
import saved from './fixtures/briefs.json';
import { entity, fakeHttp, mission, submissions } from './fixtures/builders';

/** Real runs of 26 December 2026, cut down to what a brief reads. */
const records = Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, v as unknown as RunRecord]));
const all = Object.values(records);
const BANNED = /no clear shift|steady|mixed picture|momentum|pressure|signals?\b|dimension|z-score|undefined|\bnan\b|\bnull\b|IT services leader/i;
const change = (r: RunRecord, edit: (r: RunRecord) => void) => { const c = structuredClone(r); edit(c); return c; };
const event = (code: string, date: string, quote?: string): EvidenceItem => ({ id: `e${code}${date}`, source: 'EDGAR', title: 'x', url: 'https://www.sec.gov/x', published_at: date, event: code, ...(quote && { quote }) });

test('real companies get a headline about something that happened', () => {
  const headline = (k: string) => buildBrief(records[k]).headline;
  assert.equal(headline('nike'), 'Nike filed a restructuring plan, and its revenue fell 11% last quarter');
  assert.equal(headline('starbucks'), 'Starbucks filed a restructuring plan, and its revenue fell 4.5% last quarter');
  assert.equal(headline('jpmorgan'), 'JPMorgan’s revenue grew 8.1% last quarter, and profit before tax rose 7.4%', 'a new finance chief is a card, not the headline');
  assert.equal(headline('kroger'), 'Kroger’s revenue grew 3%, and it made an operating profit of $996M, after a loss a year earlier');
  assert.equal(headline('unilever'), 'Unilever’s revenue fell 3.8% in 2025, and operating profit rose 2.4%');
  assert.equal(headline('stripe'), 'We read no US company filings for Stripe');
  assert.equal(new Set(all.map((r) => buildBrief(r).headline)).size, all.length, 'no two names share a headline');
});

test('every brief stays short, plain and sourced', () => {
  for (const r of all) for (const goal of Object.keys(GOALS) as Goal[]) {
    const b = buildBrief(r, goal);
    assert.ok(b.headline.split(' ').length <= 18, b.headline);
    assert.ok(b.changes.length <= (b.study === 'leads' ? 6 : 3) + b.changes.filter((f) => ['ceo', 'cfo'].includes(f.kind)).length && b.tiles.length <= 3 && b.news.length <= 5);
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
  assert.equal(with_(event('2.01', '2026-12-01', 'Stripe completed its previously announced acquisition of Example.')).headline, 'Stripe completed a purchase, sale or split-off');
  assert.equal(with_(event('2.01', '2026-12-01', 'Parent completed the acquisition of the Company.')).headline, 'Stripe completed a purchase, sale or split-off');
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
  assert.equal(leadershipKind(undefined), 'unread');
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
  assert.equal(kind('The Board appointed Jane Doe, who served as Chief Financial Officer until 2020, as Chief Operating Officer.'), 'cfo', 'it mentions the office, so its sentence is on the page');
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
  assert.match(unanswered.summary, /bought by another company/);
  assert.ok(unanswered.recheck);

  const unlisted = as({ WIKIMEDIA: 'success' }, (r) => { r.entity.wikipedia_title = 'Stripe, Inc.'; });
  assert.equal(unlisted.headline, 'We read no US company filings for Stripe');
  assert.deepEqual(unlisted.about?.text, null);

  const listing = (r: RunRecord) => { r.entity.cik = '1'; r.evidence = [{ ...event('', '2026-12-08'), title: 'STRIPE: Report of foreign private issuer (6-K)', event: undefined }]; };
  const unreadable = as({ EDGAR: 'partial' }, listing);
  assert.equal(unreadable.coverage, 'unreadable');
  assert.equal(unreadable.filing?.text, 'Report of foreign private issuer (6-K)');

  const quiet = as({ EDGAR: 'success' }, (r) => { listing(r); r.raw_signals = [{ source: 'EDGAR', entity: 'x', signal_type: 'material_events', raw_value: 0, unit: 'n', timestamp: '2026-12-20', window_days: 90, trace: [] }]; });
  assert.equal(quiet.headline, 'Stripe’s US filings, without its figures');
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
    ['cfo', 'The Board appointed Jane Doe, the Company’s Chief Financial Officer, as Chief Operating Officer.'],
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
  assert.equal(leadershipKind('The Company and Mr. Roe signed a letter about his service as Chief Executive Officer.'), 'ceo', 'it speaks of the office, so it is on the page');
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
  { about: 'plan_when', text: 'Approximately $0.3 billion is expected to be recognized in fiscal 2027, with the remainder through fiscal 2031.' }, { about: 'plan_savings', text: 'The program is expected to deliver approximately $2.5 billion in savings through fiscal 2031.' }] };
const record = (source: EvidenceItem['source'], title: string, rec: Partial<PublicRecord> & Pick<PublicRecord, 'kind'>, more: Partial<EvidenceItem> = {}): EvidenceItem => ({ id: `${source}-${rec.kind}-${title}`, source, title, url: 'https://example.gov/x', published_at: '2026-12-01', record: { value: null, prior: null, unit: 'count', ...rec }, ...more });
const company = (items: EvidenceItem[], goal: Goal = 'sell') => buildBrief(change(records.stripe, (r) => {
  r.entity.name = 'Acme'; r.entity.cik = '1'; r.evidence = items; r.raw_signals = []; r.series = []; r.created_at = new Date(NOW).toISOString();
  r.sources = r.sources.map((x) => (x.source === 'EDGAR' ? { ...x, status: 'success' } : x));
}), goal);
const text = (b: ReturnType<typeof buildBrief>) => JSON.stringify([b.headline, b.summary, b.steps, b.signs, b.sure, b.changes.map((f) => [f.title, f.detail, f.soWhat])]);

test('a plan and falling sales become one point, and what it costs is left to the filing', () => {
  const b = company([release(-11, [['regions', 'Brand revenues were down 11 percent, primarily due to declines in Greater China, North America and EMEA.']], ['2026-12-17', '2026-10-01', '2026-06-25', '2026-03-19', '2025-12-18']), plan]);
  assert.equal(b.headline, 'Acme filed a restructuring plan, and its revenue fell 11% last quarter');
  assert.match(b.summary, /It reported the plan on October 1, 2026\./);
  assert.equal(b.changes.find((x) => x.kind === 'restructuring')!.title, 'Filed a restructuring plan');
  assert.doesNotMatch(text(b), /Greater China|\$1 billion|\$2\.5 billion/, 'amounts and places in a sentence stay in the sentence');
  assert.match(b.signs[0].text, /around March 18/);
});

test('a reason stands on the page as the company’s own sentence, and nowhere else', () => {
  for (const [change, reason, like] of [
    [-4, 'Consolidated net revenues decreased 4% to $9.1 billion, primarily driven by the conversion of retail operations in China to a licensed joint venture model', 'Global comparable sales increased 7.2%'],
    [-4, 'Net sales decreased 4 percent, primarily due to the divestiture of the snacks business.', null], [14, 'Net sales increased 14 percent, driven by the acquisition of Example.', null],
    [1, 'Revenue was up 1% reported and organic sales up 7%, driven by broad-based growth.', null],
  ] as const) {
    const b = company([release(change, [['sales_reason', reason], ...(like ? [['comparable', like] as [Said['about'], string]] : [])]), plan]);
    assert.equal(b.changes.find((f) => f.id === 'sales')!.quote, reason);
    assert.doesNotMatch(text(b), /snacks|China|Example|7\.2%|7%|organic|existing|losing ground/, 'none of it is said again in our words');
  }
});

test('its field is two figures side by side, and explains nothing', () => {
  const peers = (own: number, median: number) => record('PEERS', `Acme's sales fell 8% in the quarter around September 2026, while the middle company of 31 other clothing brands grew ${median}%`, { kind: 'peers', value: own, prior: median, weighted: median, unit: 'percent', of: 31, until: '2026-09-30', names: [-1, 0, 0.5, 1, 20].map((v, i) => ({ name: `Rival ${i}`, value: median + v })) });
  const own = company([release(-8, []), peers(-8, 3)]);
  const field = company([release(-8, []), peers(-8, -7)]);
  assert.equal(own.changes.find((f) => f.kind === 'peers')!.title, 'The middle company in its field grew 3%, Acme fell 8%');
  assert.equal(field.changes.concat(field.more).find((f) => f.kind === 'peers')!.title, 'The middle company in its field fell 7%, Acme fell 8%');
  for (const b of [own, field]) { assert.equal(b.headline, 'Acme’s revenue fell 8% last quarter'); assert.doesNotMatch(text(b), /market|because|losing|did most of its field/); }
});

test('a private company leads with money before talk', () => {
  const b = company([record('LOBBYING', 'Acme reported lobbying on “Stablecoins” in the first quarter of 2026', { kind: 'lobbying', words: ['Stablecoins'] }, { highlight: 'new' }),
    record('USASPENDING', 'Acme won $320M in federal grants', { kind: 'grants_won', value: 3.2e8, prior: 3e8, unit: 'usd', names: [{ name: 'National Institutes of Health', value: 2.8e8 }] })]);
  assert.equal(b.headline, 'Acme won $320M in US government grants, mostly from National Institutes of Health');
  assert.match(b.steps[0].text, /manages grants/);
  const talk = company([record('LOBBYING', 'Acme reported lobbying on “Stablecoins” in the first quarter of 2026', { kind: 'lobbying', words: ['Stablecoin rules for banks'] }, { highlight: 'new' })]);
  assert.match(talk.summary, /^This comes from public records, not from its own accounts\.$/);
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

test('growth far behind its field is told as a gap, not as growth', () => {
  const b = company([release(3.9, []), record('PEERS', "Acme's sales grew 4% in the quarter around September 2026, while the middle company of 34 other aerospace and defense companies grew 14%", { kind: 'peers', value: 3.9, prior: 14, weighted: 12, unit: 'percent', of: 34, until: '2026-09-30' })]);
  assert.equal(b.headline, 'Acme’s revenue grew 3.9% last quarter, and the middle company in its field grew 14%');
  assert.doesNotMatch(text(b), /customers come|wins customers|losing (?:ground|customers)/, 'the figures do not say why');
  const fact = b.changes.find((f) => f.kind === 'peers')!;
  assert.equal(fact.title, 'The middle company in its field grew 14%, Acme grew 3.9%');
  assert.match(fact.detail!, /34 other aerospace and defense companies/);
});

test('a comparison names its quarter', () => {
  const b = company([release(-11, []), record('PEERS', "Acme's sales fell 4% in the quarter around September 2026, while the middle company of 25 other clothing brands grew 4%", { kind: 'peers', value: -4.3, prior: 3.5, unit: 'percent', of: 25, until: '2026-09-30' })]);
  assert.match(b.changes.concat(b.more).find((f) => f.kind === 'peers')!.detail!, /in the quarter around September 2026/);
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
  assert.doesNotMatch(text(b), /(?:by|runs to|ends in) fiscal 2026/);
});

// ---------- What a review of 60 real briefs found wrong ----------
const reported = (kind: 'sales' | 'operating_profit', value: number, prior: number, extra: object = {}): EvidenceItem => ({ ...event('10-Q', '2026-11-01', undefined as unknown as string), event: undefined, id: kind, title: kind, figure: { kind, value, prior, change: (value / prior - 1) * 100, currency: 'USD', period: 'quarter', end: '2026-10-23', ...extra } }) as EvidenceItem;

test('money that came once is not counted as doing better', () => {
  const b = company([reported('sales', 9.3e9, 8.9e9), reported('operating_profit', 3.4e9, 1.7e9, { gain: { label: 'Gain on MiniMed separation', value: 2e9 } })]);
  assert.doesNotMatch(text(b), /keeps? more of/);
  const profit = b.changes.find((f) => f.id === 'profit')!;
  assert.match(profit.detail!, /includes a gain of \$2B, listed as “Gain on MiniMed separation”/);
  assert.match(profit.soWhat!, /Without that gain it is 15\.1% of revenue, against 19\.1% a year earlier/);
});

test('only the newest release speaks for the company', () => {
  const b = company([{ ...release(-9, []), published_at: '2026-12-10' }, { ...release(4, [['regions', 'Revenue was down, primarily due to declines in Greater China.']]), id: 'old', published_at: '2026-09-10' }]);
  assert.doesNotMatch(text(b), /Greater China/);
});

test('a field where the money went another way is no gap', () => {
  const beside = (weighted: number) => company([release(1.2, []), record('PEERS', 'Sales grew 1%, while the middle company of 9 other carmakers grew 18%', { kind: 'peers', value: 1.2, prior: 18, weighted, unit: 'percent', of: 9, until: '2026-09-30' })]);
  assert.match(beside(15).headline, /and the middle company in its field grew 18%/);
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

// ---------- What an audit of 122 real briefs found wrong ----------
const factsOf = (items: EvidenceItem[], edit: (r: RunRecord) => void = () => {}) => {
  const b = buildBrief(change(records.stripe, (r) => {
    r.entity.name = 'Acme'; r.entity.cik = '1'; r.evidence = items; r.raw_signals = []; r.series = []; r.created_at = new Date(NOW).toISOString();
    r.sources = r.sources.map((x) => (x.source === 'EDGAR' ? { ...x, status: 'success' } : x));
    edit(r);
  }));
  return Object.assign(b, { of: (id: string) => [...b.changes, ...b.more].find((f) => f.id === id || f.kind === id) });
};
const amountOf = (kind: Figure['kind'], value: number, prior: number, extra: Partial<Figure> = {}): EvidenceItem => ({ id: kind, source: 'EDGAR', title: kind, url: 'https://www.sec.gov/q', published_at: '2026-09-30', figure: { kind, value, prior, change: prior > 0 ? (value / prior - 1) * 100 : null, currency: 'USD', period: 'quarter', end: '2026-09-30', ...extra } });
const report = (date: string, form = '10-Q'): EvidenceItem => ({ id: `r${date}`, source: 'EDGAR', title: `ACME: Report (${form})`, url: 'https://www.sec.gov/q', published_at: date });
/** Quarters before September 30, 2026, the newest last. */
const growthBefore = (...values: number[]) => (r: RunRecord) => { r.series = [{ source: 'EDGAR', signal_type: 'revenue_growth', points: values.map((value, i) => ({ ts: new Date(Date.UTC(2026, 9 - 3 * (values.length - i), 0)).toISOString(), value })) }]; };

test('every event a filing can carry becomes a fact, or is left out on purpose', async () => {
  const saved = process.env.SEC_USER_AGENT;
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  try {
    const seen = new Set<string>();
    const codes = ['1.01', '1.02', '1.03', '1.04', '1.05', '2.01', '2.02', '2.03', '2.04', '2.05', '2.06', '3.01', '3.02', '3.03', '4.01', '4.02', '5.01', '5.02', '5.03', '5.05', '5.07', '7.01', '8.01', '9.01'];
    for (const row of [...codes.map((items) => ({ form: '8-K', items })), { form: 'NT 10-Q' }, { form: 'NT 10-K' }]) {
      const { http } = fakeHttp((url) => (url.pathname.startsWith('/submissions/') ? submissions([{ ...row, date: '2026-06-01' }]) : new Response('', { status: 404 })));
      const out = await edgar({ mission: mission(), entity: entity('Example Corp', { cik: '0000000001' }), http, now: new Date('2026-06-10T15:30:00Z') } as Parameters<typeof edgar>[0]);
      for (const e of out.evidence) if (e.event) seen.add(e.event);
    }
    assert.ok(seen.has('NT') && seen.has('5.02') && seen.size >= 10, [...seen].join());
    for (const code of seen) assert.notEqual(code in EVENT_KINDS, NOT_EVENTS.has(code), code);
    for (const code of Object.keys(EVENT_KINDS)) assert.ok(factsOf([event(code, '2026-12-20')]).more.length + factsOf([event(code, '2026-12-20')]).changes.length > 0, code);
  } finally { if (saved === undefined) delete process.env.SEC_USER_AGENT; else process.env.SEC_USER_AGENT = saved; }
});

test('a late report leads while it is missing, and is a line with both dates once it is out', () => {
  const late: EvidenceItem = { ...event('NT', '2026-11-12'), title: 'ACME: Quarterly report late (NT 10-Q)' };
  const missing = factsOf([late]).of('late')!;
  assert.deepEqual([missing.points, missing.tone], [7, 'hard']);
  assert.match(missing.detail!, /quarterly report would be late\.$/);
  const filed = factsOf([late, report('2026-11-20')]).of('late')!;
  assert.equal(filed.points, 3);
  assert.match(filed.detail!, /followed on Nov 20, 2026/);
});

test('a leadership filing is read past dots, pay and other people’s titles', () => {
  const cases: Array<[string, string]> = [
    ['cfo', 'On August 24, 2026, Jane Doe, the Chief Financial Officer of Acme Widgets, Inc., notified the Company of her decision to resign effective October 30, 2026.'],
    ['cfo', 'In connection with Mr. Roe’s appointment as Interim Chief Financial Officer his base salary was increased to $400,000 per year.'],
    ['ceo', 'The Board of Directors of Acme, Inc. elected Dana M. McRoe Chief Executive Officer of the Company effective January 1, 2027.'],
    ['ceo', 'The Board has not determined any changes to Mr. Roe’s compensation in connection with his appointment as Chief Executive Officer.'],
    ['ceo', 'The Board appointed the Company’s President, John J. Roe, Jr., to succeed Mr. Poe as President and CEO, effective as of the Transition Date.'],
    ['executive', 'Jane Doe, Executive Vice President, Special Advisor to the Chief Executive Officer, notified the Company of her intention to retire, effective December 31, 2026.'],
    ['executive', 'Jane Doe, Assistant to the CEO, will retire on January 5, 2027.'],
    ['executive', 'The Deputy Chief Executive Officer will retire on January 5, 2027.'],
    ['pay', 'Under the Separation Agreement, Mr. Roe will continue to receive his current base salary through the Separation Date.'],
    ['pay', 'Mr. Roe’s separation will be treated as a “Qualifying Termination” for purposes of the Executive Severance Plan.'],
    ['ceo', 'The Chief Executive Officer announced that Jane Doe will retire on January 5, 2027.'],
    ['ceo', 'John Roe, Chief Executive Officer of the Company, will retire from the Board on January 5, 2027.'],
    ['pay', 'The Committee approved the Executive Severance Plan, which will govern all future separations of its executive officers.'],
  ];
  for (const [kind, quote] of cases) assert.equal(leadershipKind(quote, 'Acme', 'ACME WIDGETS, INC.'), kind, quote);
});

test('a serious event stops leading after 60 days and then carries its month', () => {
  for (const [code, most] of [['1.05', 6], ['4.02', 4]] as const) {
    const [fresh, old] = ['2026-12-01', '2026-10-01'].map((d) => factsOf([event(code, d)]).of(EVENT_KINDS[code])!);
    assert.ok(fresh.points >= 8 && old.points <= most);
    assert.match(old.title, / in October 2026$/);
  }
});

test('the bottom line is told when it goes against operating profit, falls much further, or is all we have', () => {
  const sales = amountOf('sales', 100e9, 95e9);
  const against = factsOf([sales, amountOf('operating_profit', 11e9, 10e9), amountOf('net_result', 3e9, 9e9)]).of('net')!;
  assert.deepEqual([against.kind, against.title, against.tone, against.margins], ['net_result', 'Net profit fell 67%, while operating profit rose', 'hard', undefined]);
  assert.match(factsOf([sales, amountOf('operating_profit', 8.6e9, 10e9), amountOf('net_result', 5e9, 9.5e9)]).of('net')!.title, /far more than operating profit/);
  assert.equal(factsOf([sales, amountOf('operating_profit', 11e9, 10e9), amountOf('net_result', 9.3e9, 9e9)]).of('net'), undefined);
  assert.equal(factsOf([sales, amountOf('operating_profit', 11e9, 10e9), amountOf('net_result', 8.5e9, 9e9)]).of('net'), undefined, 'a small move is no story');
  const alone = factsOf([sales, amountOf('net_result', 2.1e9, 3.7e9)]);
  assert.equal(alone.of('net')!.title, 'Net profit fell 43%');
  assert.ok(alone.of('net')!.points >= 5);
  assert.ok(alone.tiles.some((t) => t.label === 'Net profit'));
  assert.equal(factsOf([sales]).gap, 'We could not read its profit from its filings.');
});

test('only operating profit is given as a share of sales', () => {
  for (const kind of ['pretax_profit', 'net_result'] as const) {
    const b = factsOf([amountOf('sales', 105.6e9, 95e9), amountOf(kind, 27.1e9, 38.1e9)]);
    const f = b.of(kind === 'net_result' ? 'net' : 'profit')!;
    assert.equal(f.margins, undefined);
    assert.doesNotMatch(JSON.stringify(f), /% of revenue/);
    assert.doesNotMatch(`${b.headline} ${b.summary}`, /of each dollar|costs grew faster/);
  }
});

test('the period covered decides which results lead, not the day they were filed', () => {
  const release = (published_at: string, figure = true): EvidenceItem => ({ ...event('2.02', published_at, 'Sales rose 13%.'), url: 'https://www.sec.gov/release', ...(figure && { figure: { kind: 'sales', value: 8.8e9, prior: null, change: 13, currency: 'USD', period: 'quarter', end: null } as Figure }) });
  const march = [amountOf('sales', 8.4e9, 7.8e9, { end: '2026-03-31' }), amountOf('operating_profit', 2e9, 1e9, { end: '2026-03-31' })];
  // Filed on the same day as a report whose figures we do not have.
  const b = factsOf([release('2026-11-05'), report('2026-11-05'), ...march]);
  assert.deepEqual([b.of('sales')!.change, b.of('sales')!.published, b.of('sales')!.source, b.of('profit')!.points], [13, '2026-11-05', 'Results release', 0]);
  assert.equal(factsOf([release('2026-10-20'), report('2026-11-05')]).of('sales')!.change, 13, 'no filed figure for that quarter');
  assert.equal(factsOf([release('2026-11-20'), report('2026-11-05'), amountOf('sales', 8.8e9, 8e9)]).of('sales')!.source, 'SEC filing', 'the same quarter, with exact amounts');
  const stale = factsOf([report('2026-11-05'), ...march.map((e) => structuredClone(e)).map((e) => { e.figure!.end = '2026-06-30'; return e; })]);
  assert.match(stale.of('sales')!.title, /in the quarter to Jun 2026/);
  assert.equal(stale.of('sales')!.published, null, 'the newer report did not say this');
  assert.match(stale.summary, /A newer report is out/);
});

test('growth is called slowing only when the quarters between agree', () => {
  const detail = (now: number, before: number[], extra: Partial<Figure> = {}) => factsOf([amountOf('sales', 100 + now, 100, extra)], growthBefore(...before)).of('sales')!.detail!;
  assert.doesNotMatch(detail(38, [78, -26, 11, 27]), /slow/, 'it has picked up three times in a row');
  const slowed = (now: number, before: number[]) => { const b = factsOf([amountOf('sales', 100 + now, 100)], growthBefore(...before)); return `${b.headline} ${b.summary}`; };
  assert.match(slowed(2.5, [7.7, 7.5, 6.8, 4.7]), /slowed to 2\.5%, from 7\.7% a year ago/);
  assert.doesNotMatch(detail(6.4, [7, 6.4, 31, 53, 53, 52, 27]), /slow/, 'a purchase that dropped out of the comparison');
  assert.doesNotMatch(detail(2.5, [7.7, 7.5, 6.8, 4.7], { restated: true }), /slow/);
});

test('a longer quarter is said to be longer, with growth per day', () => {
  const f = factsOf([amountOf('sales', 108, 100, { days: [98, 91] })], growthBefore(20, 20, 20, 20)).of('sales')!;
  assert.match(f.detail!, /98 days, against 91 a year earlier\. Per day, revenue was flat\.$/);
});

test('a profit that is almost gone while sales hold is unusual, and not rounded to all of it', () => {
  const f = factsOf([amountOf('sales', 25.4e9, 24e9), amountOf('pretax_profit', 34e6, 7.49e9)]).of('profit')!;
  assert.deepEqual([f.title, f.unusual, f.points], ['Profit before tax fell more than 99%', true, 7]);
  assert.equal(factsOf([amountOf('sales', 12e9, 24e9), amountOf('pretax_profit', 3e9, 7.49e9)]).of('profit')!.unusual, undefined, 'sales did not hold');
});

test('profit that stands still while sales grow is a fact, and a gain does not make a fall a rise', () => {
  const still = factsOf([amountOf('sales', 104.6e8, 100e8), amountOf('operating_profit', 20.05e8, 20e8)]).of('profit')!;
  assert.ok(still.points >= 4);
  assert.equal(still.soWhat, 'Sales grew 4.6%, so profit did not keep up.');
  const gain = factsOf([amountOf('sales', 9.4e9, 9e9), amountOf('operating_profit', 3.3e9, 1.7e9, { gain: { label: 'Gain on separation', value: 2e9 } })]).of('profit')!;
  assert.deepEqual([gain.kind, gain.title], ['profit_down', 'Without a gain of $2B, operating profit fell 24%']);
});

test('a year ago with a loss of its own is no normal base', () => {
  const f = factsOf([amountOf('sales', 3.7e9, 3.4e9), amountOf('gross_profit', 2e8, -4.5e8)]).of('sales')!;
  assert.equal(f.unusual, true);
  assert.equal(f.soWhat, null);
  assert.match(factsOf([amountOf('sales', 3.7e9, 3.4e9), amountOf('gross_profit', 2e8, -4.5e8)]).summary, /unusual loss/);
});

test('a filing on leadership that we could not read is mentioned next to any other finding', () => {
  const items = [amountOf('sales', 110, 100), amountOf('operating_profit', 20, 18)];
  assert.match(factsOf([...items, event('5.02', '2026-11-16')]).gap!, /leadership or pay on Nov 16, 2026 that we could not read/);
  assert.equal(factsOf(items).gap, null);
});

test('a purchase or sale stays on the page for five quarters, read or not', () => {
  const quote = 'Immediately prior to the consummation of the Spin-Off, Acme Freight was a wholly owned subsidiary of the Company.';
  for (const [day, items] of [['2026-06-01', [event('2.01', '2026-06-01', quote)]], ['2026-06-01', [event('2.01', '2026-06-01')]], ['2025-12-01', [event('2.01', '2025-12-01', quote)]]] as const) {
    const b = company([...quarter(110, 100), ...items]);
    assert.ok([...b.changes, ...b.more].some((f) => f.title === 'Completed a purchase, sale or split-off'), day);
    assert.match(b.summary, /^By (?:June 1, 2026|December 1, 2025) it completed a purchase, sale or split-off\. So growth before and after that day does not compare\./);
  }
  assert.doesNotMatch(company([...quarter(110, 100), event('2.01', '2025-06-01', quote)]).summary, /completed/, 'both quarters have it in them');
});

test('boilerplate announces no closure, savings are no cost, and a look back is no forecast', () => {
  const release = (about: Said['about'], text: string): EvidenceItem => ({ ...event('2.02', '2026-12-01'), said: [{ about, text }] });
  assert.equal(factsOf([release('leaving', 'Events that lead to non-GAAP adjustments, such as a decision to exit part of the business, are unpredictable.')]).of('restructuring'), undefined);
  assert.equal(factsOf([release('leaving', 'The Company will close its Example Outlet business.')]).of('restructuring'), undefined, 'a plan is what a filing under item 2.05 reports');
  assert.equal(factsOf([release('outlook', 'Third quarter revenues increased 9%, to cover expected increases in medical costs.')]).outlook, null);
  assert.ok(factsOf([release('outlook', 'The Company expects revenues to grow 9%.')]).outlook);
  const cut: EvidenceItem = { ...event('2.05', '2026-12-01', 'x'), said: [{ about: 'plan_cost', text: 'The reduction is estimated to result in $5.0 million to $6.0 million in cash compensation expense savings.' }] };
  assert.doesNotMatch(factsOf([cut]).of('restructuring')!.detail ?? '', /costs/);
});

test('when the chart stands for a card, the next important fact takes its place', () => {
  const b = factsOf([amountOf('sales', 120e9, 100e9), amountOf('operating_profit', 15e9, 10e9), amountOf('net_result', 3e9, 9e9), event('5.02', '2026-12-01', 'Jane Doe will retire as Chief Financial Officer on March 31, 2027.')], (r) => {
    growthBefore(12, 14, 15, 16, 17)(r);
    r.raw_signals = [{ source: 'EDGAR', entity: 'x', signal_type: 'revenue_growth', raw_value: 20, unit: '%', timestamp: '2026-09-30', window_days: 91, trace: [] }];
  });
  assert.equal(b.exhibit?.stands, 'sales');
  assert.deepEqual(shownFacts(b).map((f) => f.id).sort(), ['e5.022026-12-01', 'net', 'profit']);
});

const reading = (quote: string) => readLeadership(quote, ['Acme', 'ACME, INC.']);
test('what would happen, and what a pay plan says, is no change of people', () => {
  for (const quote of ['If Mr. Roe resigns other than for good reason or is terminated for cause, all unvested PSUs will be forfeited.',
    'If Mr. Roe’s service as Chief Executive Officer is terminated following a Change in Control, any PSUs shall be deemed earned.',
    'Upon the retirement of the CEO, Acme may continue to provide office support for three years.',
    'Further, upon a termination for any reason, other than for cause, the participant will receive pro-rata vesting.',
    'In the event of a termination by the Company without cause, the Performance Option will vest.', 'Mr. Roe is not expected to be named to any committee of the Board.']) {
    assert.ok(['pay', 'unread', 'board'].includes(reading(quote).kind), quote);
    assert.doesNotMatch(company([...quarter(110, 100), event('5.02', '2026-12-01', quote)]).summary, /chief executive/, quote);
  }
});

test('the office is that of the whole company, and somebody already in it takes nothing over', () => {
  assert.equal(reading('John Roe resigned from his position as Burger Barn CEO and all other positions with the Company effective September 1, 2026.').kind, 'executive');
  assert.equal(reading('The Board appointed Jane Doe, currently Acme’s Chief Financial Officer, as Acme’s Chief Operating Officer & Chief Financial Officer, effective as of December 1, 2026.').sure, null);
  for (const quote of ['John Roe, a member of the Company’s Board of Directors, notified the Company that he will not stand for re-election.', 'The Board has elected Jane Doe to succeed Mr. Roe as Lead Independent Director.',
    'He was also appointed to serve as a member of the Audit and Risk Committee of the Board, effective January 1, 2027.']) assert.ok(['board', 'unread'].includes(reading(quote).kind), quote);
  assert.equal(reading('John Roe will step down as Executive Chair of the Board, effective December 31, 2026.').kind, 'executive');
});

test('leave is not a departure, and a later filing we could not read is mentioned', () => {
  const quote = 'On December 1, 2026, Acme announced that John Roe, Chair, President and Chief Executive Officer, will take a temporary medical leave from his role.';
  const { changes, more } = factsOf([event('5.02', '2026-12-01', quote), { ...event('5.02', '2026-12-10'), quote: undefined }]);
  const f = [...changes, ...more].find((x) => x.kind === 'ceo')!;
  assert.equal(f.title, 'A filing about its chief executive');
  assert.equal(f.quote, quote);
});

test('a new chief leads only when the filing is certain, with the day it gives', () => {
  const b = (from: string, goal: Goal = 'join') => company([...quarter(108, 100), event('5.02', '2026-12-10', `On December 9, 2026, the Board appointed Jane Doe as Chief Executive Officer, effective ${from}.`)], goal);
  assert.equal(b('January 20, 2027').headline, 'Acme has named Jane Doe as chief executive, and its revenue grew 8% last quarter');
  assert.match(b('January 20, 2027').summary, /^A filing of December 10, 2026 is about its chief executive\./);
  assert.ok(b('January 20, 2027').signs.some((s) => s.text === 'January 20, 2027: the day its filing gives for the new chief executive.' && s.date === '2027-01-20'));
  assert.match(b('January 6, 2027', 'sell').steps.map((s) => s.text).join('\n'), /After January 6, when the job of chief executive changes hands/);
  for (const goal of ['sell', 'join'] as const) assert.doesNotMatch(text(b('January 1, 2027', goal)), /[Hh]as the new|so far|the last one left|Plans agreed|takes over/);
});

test('a filing on leadership is read for what it proves', () => {
  assert.equal(reading('The Compensation Committee of the Board approved an Executive Deferred Compensation Plan, under which participants may elect to defer their salary.').kind, 'pay');
  assert.equal(reading('Subject to the terms and conditions of the Retirement Agreement, Ms. Klein will continue employment with the Company until March 31, 2027 and be deemed to have resigned from all officer positions with the Company.').sure, null);
});

// ---------- Plans, deals and mergers ----------
test('two companies of one group that become one are no deal, and a sale that is done has nothing left to separate', () => {
  const own = company([...quarter(108, 100), event('2.01', '2026-11-07', 'All Acme plc Shares were acquired by Acme Corporation, and each holder received one share for one.')]);
  assert.ok(![...own.changes, ...own.more].some((f) => f.kind === 'deal'));
  const sold = company([...quarter(103, 100), event('2.01', '2026-11-07', 'On November 7, 2026, the Company completed the sale to Birch Corp of the rights to the Lakes business in Canada.')]);
  assert.doesNotMatch(text(sold), /timetable|have to be separated|sites and suppliers will be kept/);
});

const quarter = (sales: number, prior: number, profit = 20, before = 19): EvidenceItem[] => [amountOf('sales', sales * 1e6, prior * 1e6), amountOf('operating_profit', profit * 1e6, before * 1e6)];
const planned = (...said: Array<[Said['about'], string]>): EvidenceItem => ({ ...event('2.05', '2026-10-01', 'The Company approved a restructuring plan.'), said: said.map(([about, text]) => ({ about, text })) });

test('a signed merger leads, and says it is not done', () => {
  const quote = 'On July 18, 2026, Acme, Inc. entered into an Agreement and Plan of Merger by and among the Company, Birch Energy, Inc., a Delaware corporation, and Cedar Merger Sub, LLC.';
  const b = company([...quarter(124, 100), event('1.01', '2026-07-20', quote)]);
  assert.equal(b.headline, 'Acme signed a merger agreement, and its revenue grew 24% last quarter');
  assert.match(b.summary, /^It reported the merger agreement on July 20, 2026\./);
  assert.equal(b.changes[0].quote, quote);
  assert.equal(b.changes[0].detail, null, 'the names stand in its sentence');
  assert.match(b.sure!.unknown, /not a completed one/);
});

test('a loss of a quarter of sales outweighs a small plan', () => {
  const b = company([...quarter(64.5, 70.2, -93, -98), planned(['plan_cost', 'Charges of approximately $1.4 million.'])]);
  assert.equal(b.headline, 'Acme made an operating loss of $93M last quarter, and its revenue fell 8.1%');
  assert.ok(b.changes.some((f) => f.kind === 'restructuring'));
});

test('growth that fell when a part was sold is told as the sale, not as a slower pace', () => {
  const r = (items: EvidenceItem[]) => buildBrief(change(records.stripe, (x) => { x.entity.name = 'Acme'; x.entity.cik = '1'; x.evidence = items; x.raw_signals = []; x.created_at = new Date(NOW).toISOString();
    x.series = [{ ...(records.nike.series[0] ?? {}), signal_type: 'revenue_growth', points: [11, 11, 12, 12, 12].map((value, i) => ({ value, ts: `${['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'][i]}T00:00:00Z` })) }] as typeof x.series;
    x.sources = x.sources.map((s) => (s.source === 'EDGAR' ? { ...s, status: 'success' } : s)) as typeof x.sources; }));
  const sale = event('2.01', '2026-08-07', 'On August 7, 2026, the Company completed the sale to Birch Corp of the rights to the Lakes business in the PRC.');
  assert.match(r(quarter(103.8, 100)).headline, /slowed/);
  const sold = r([...quarter(103.8, 100), sale]);
  assert.doesNotMatch(text(sold), /slow/);
  assert.match(sold.summary, /^By August 7, 2026 it completed a purchase, sale or split-off\. So growth before and after that day does not compare\./);
});

test('after newer results the last full report stays as dated cards', () => {
  const parts = { by: 'segment' as const, period: 'quarter' as const, end: '2026-08-31', currency: 'USD', total: 91e6, before: 100e6, list: [{ name: 'West', value: 40e6, prior: 52e6 }, { name: 'East', value: 51e6, prior: 48e6 }] };
  const on = { end: '2026-08-31' };
  const b = company([release(-18, []), { ...amountOf('sales', 91e6, 100e6, on), published_at: '2026-10-02', parts }, { ...amountOf('pretax_profit', 4e6, 8e6, on), published_at: '2026-10-02' }]);
  assert.match(b.headline, /fell 18%|fall 18%/);
  assert.match(text(b), /Where sales moved in the quarter to August 2026/);
  assert.match(text(b), /Profit before tax fell 50% in the quarter to Aug/);
});

test('a company Wikipedia describes in the past is not on the list, and Wikipedia did answer', () => {
  const b = buildBrief(change(records.stripe, (r) => { r.entity.cik = null; r.entity.description = 'Acme Media, Inc. was an American media company.'; r.evidence = []; r.sources = r.sources.map((x) => (x.source === 'WIKIMEDIA' ? { ...x, status: 'failed' } : x)) as typeof r.sources; }));
  assert.match(b.headline, /is not on the SEC’s list of listed companies today$/);
  assert.doesNotMatch(b.summary, /did not answer/);
});

// ---------- What 216 real briefs taught ----------
test('the parties of a merger are left to its own sentence, and no sentence says who buys', () => {
  const withs = [['On August 6, 2026, Acme, Inc., a Delaware corporation, entered into an Agreement and Plan of Merger among Parent, Cedar Speedway, Inc., a Delaware corporation and a wholly owned direct Subsidiary of Parent, and Birch Energy, Inc.', 'Birch Energy'],
    ['On August 6, 2026, Acme, Inc., a Utah corporation, Cedar Corp., a direct wholly owned subsidiary of Acme, and Birch Energy, Inc., a Virginia corporation, entered into an Agreement and Plan of Merger.', 'Birch Energy'],
    ['On August 6, 2026, Acme, Inc. entered into an Agreement and Plan of Merger with Birch Energy, Inc. (Birch), Cedar Corp., a wholly owned subsidiary of Birch Energy, and Dale LLC, as the representative of the Sellers.', 'Birch Energy'],
    ['On August 6, 2026, Acme, Inc. entered into an Agreement and Plan of Merger with Cedar Corp., a wholly owned subsidiary of the Company.', '']];
  for (const [quote, other] of withs) for (const goal of ['sell', 'buy', 'join', 'general'] as const) {
    const b = company([...quarter(110, 100, 12, 20), event('1.01', '2026-08-07', quote)], goal);
    assert.equal(b.headline, 'Acme signed a merger agreement, and its revenue grew 10% last quarter');
    assert.match(b.summary, /^It reported the merger agreement on August 7, 2026\. Operating profit fell 40%/);
    const card = b.changes.find((f) => f.kind === 'signed')!;
    assert.equal(card.quote, quote);
    assert.ok(!other || !text(b).includes(other), text(b));
    assert.doesNotMatch(text(b), /shareholders|before it is done|wait for the merger|buys|bought|combined/);
  }
});

test('an old agreement is a dated card and not the news', () => {
  const b = company([...quarter(110, 100), event('1.01', '2026-03-02', 'Acme, Inc. entered into an Agreement and Plan of Merger with Birch Energy, Inc.')]);
  assert.doesNotMatch(b.headline, /merger/);
  assert.ok([...b.changes, ...b.more].some((f) => f.kind === 'signed' && f.published === '2026-03-02'));
});

test('the office is read from a list of offices, and a name only next to its verb and office', () => {
  const read = (quote: string) => { const r = reading(quote); return [r.kind, r.sure?.name ?? null]; };
  assert.deepEqual(read('The Board and Ann Poe, the Company’s Chair, Chief Executive Officer and President, have agreed that Ms. Poe will retire from the Company.'), ['ceo', null]);
  assert.deepEqual(read('John Doe will resign as Chief Executive Officer on December 31, 2026, and Jane Roe, who currently serves as President of the Company, has been appointed CEO of the Company, effective January 1, 2027.'), ['ceo', null], 'two people in one sentence');
  assert.deepEqual(read('Following the appointment of Jane Roe as the President and Chief Executive Officer of Acme, the Committee approved an award of stock units.'), ['ceo', 'Jane Roe']);
  assert.equal(read('Ann Poe, Chief Executive Officer, announced that Mr. Doe will retire from the Company.')[1], null, 'who announces it goes nowhere');
});

test('a near match on the list is asked for, and nothing says that there is none', () => {
  const near = (maybe?: string) => buildBrief(change(records.stripe, (r) => { r.entity.maybe = maybe; }));
  assert.equal(near('Stripe Foods').headline, 'Did you mean Stripe Foods?');
  assert.doesNotMatch(`${near('Stripe Foods').summary} ${near('Stripe Foods').gap}`, /private|foreign|none|Nothing|Did you mean/);
  assert.match(near().summary, /bought by another company/);
});

test('a filing that reports no quarter does not move the day of the next results', () => {
  const next = (...dates: string[]) => company([...quarter(110, 100), release(10, [], dates)]).signs[0].text;
  assert.match(next('2026-12-17', '2026-11-04', '2026-08-06', '2026-04-29', '2026-02-04'), /around February 3/);
  assert.match(next('2026-11-04', '2026-08-06', '2026-04-29', '2026-02-04', '2025-11-05'), /around February 3/);
});

test('which office a filing speaks of, and when a name is certain', () => {
  const read = (quote: string, ...own: string[]) => { const r = readLeadership(quote, own.length ? own : ['Acme', 'Acme, Inc.']); return [r.kind, r.sure && [r.sure.name, r.sure.does, r.sure.date]]; };
  const cases: Array<[string, unknown[]]> = [
    ['The Board elected Jane Doe as President and Chief Executive Officer of the Company, effective January 1, 2027.', ['ceo', ['Jane Doe', 'comes', '2027-01-01']]],
    ['John J. Roe resigned as Chief Financial Officer, effective December 5, 2026.', ['cfo', ['John J. Roe', 'goes', '2026-12-05']]],
    ['Jane Doe was appointed interim Chief Executive Officer.', ['ceo', null]],
    ['Mr. Roe, the Company’s Chief Executive Officer, is taking a temporary medical leave of absence.', ['ceo', null]],
    ['Jane Doe will join as Executive Vice President and Chief Financial Officer of The Acme Corporation.', ['cfo', null]],
    ['The Company appointed Jane Doe, President and Chief Executive Officer of Waters Corporation, as a director.', ['board', null]],
    ['Jane Doe was appointed Chief Executive Officer, Birch Division.', ['executive', null]],
    ['The Committee approved a stock option award to the Chief Executive Officer, John Roe.', ['pay', null]],
    ['John Roe will move to the role of Senior Advisor to the Chief Executive Officer.', ['executive', null]],
  ];
  for (const [quote, wanted] of cases) assert.deepEqual(read(quote), wanted, quote);
  assert.equal(read('Jane Doe becomes Chief Executive Officer of The Wendy’s Company.', "Wendy's Co")[0], 'ceo', 'both ways to write an apostrophe');
});
