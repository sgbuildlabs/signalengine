import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBrief, leadershipKind, midSentence } from '../lib/readout/brief';
import { type Goal, GOALS, OPENERS, QUESTIONS_FOR, SO_WHAT, TOPIC_FACT_QUESTION, TOPIC_QUESTIONS } from '../lib/readout/brief-copy';
import { briefToMarkdown } from '../lib/readout/markdown';
import type { EvidenceItem, RunRecord } from '../lib/types/contracts';
import saved from './fixtures/briefs.json';

/** Real runs of 26 December 2026, cut down to what a brief reads. */
const records = Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, v as unknown as RunRecord]));
const all = Object.values(records);
const BANNED = /no clear shift|steady|mixed picture|momentum|pressure|signals?\b|dimension|z-score|undefined|\bnan\b|\bnull\b|IT services leader/i;
const change = (r: RunRecord, edit: (r: RunRecord) => void) => { const c = structuredClone(r); edit(c); return c; };
const event = (code: string, date: string, quote?: string): EvidenceItem => ({ id: `e${code}${date}`, source: 'EDGAR', title: 'x', url: 'https://www.sec.gov/x', published_at: date, event: code, ...(quote && { quote }) });

test('real companies get a headline about something that happened', () => {
  const headline = (k: string) => buildBrief(records[k]).headline;
  assert.equal(headline('nike'), 'Nike’s revenue fell 11% last quarter and it plans cuts or closures');
  assert.equal(headline('starbucks'), 'Starbucks’ revenue fell 4.5% last quarter while operating profit more than tripled');
  assert.equal(headline('jpmorgan'), 'The finance chief role is changing at JPMorgan and its revenue grew 8.1%');
  assert.equal(headline('kroger'), 'Kroger’s revenue grew 3% last quarter');
  assert.equal(headline('unilever'), 'Unilever’s revenue fell 3.8% in 2025');
  assert.equal(headline('stripe'), 'Could not check Stripe properly this time');
  assert.equal(new Set(all.map((r) => buildBrief(r).headline)).size, all.length, 'no two names share a headline');
});

test('every brief stays short, plain and sourced', () => {
  for (const r of all) for (const goal of Object.keys(GOALS) as Goal[]) {
    const b = buildBrief(r, goal);
    assert.ok(b.headline.split(' ').length <= 14, b.headline);
    assert.ok(b.changes.length <= 3 && b.tiles.length <= 3 && b.news.length <= 5);
    assert.equal(b.questions.length, 3, b.name);
    assert.equal(new Set(b.questions.map((q) => q.text)).size, 3);
    for (const f of [...b.changes, ...b.more]) { assert.match(f.url, /^https:\/\//); assert.ok(f.date, f.title); }
    for (const t of b.tiles) assert.match(t.url, /^https:\/\//);
    const ours = [b.headline, b.summary, b.gap ?? '', ...b.changes.flatMap((f) => [f.title, f.detail ?? '', f.soWhat]), ...b.tiles.flatMap((t) => [t.label, t.value, t.before ?? '', t.period]), ...b.questions.map((q) => q.text)].join('\n');
    assert.doesNotMatch(ours, BANNED);
    assert.match(briefToMarkdown(b, r), /^# .+\n/);
  }
  const copy = [...Object.values(SO_WHAT), ...Object.values(TOPIC_FACT_QUESTION), ...Object.values(TOPIC_QUESTIONS).flat(), ...OPENERS.flatMap((o) => Object.values(o)), ...Object.values(QUESTIONS_FOR).flatMap((q) => Object.values(q!))].join('\n');
  assert.doesNotMatch(copy, /no clear shift|steady|momentum|signal|z-score/i);
});

test('what the reader is there to do changes the questions and nothing else', () => {
  const [sell, join] = [buildBrief(records.nike, 'sell'), buildBrief(records.nike, 'join')];
  assert.notDeepEqual(sell.questions.map((q) => q.text), join.questions.map((q) => q.text));
  assert.deepEqual({ ...sell, questions: 0 }, { ...join, questions: 0 });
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
  assert.equal(with_(event('5.02', '2026-12-20', 'Jane Doe was appointed Chief Executive Officer.'), event('1.05', '2026-12-01')).headline, 'Stripe reported a serious cybersecurity incident and the chief executive role is changing');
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
  assert.match(mayo.soWhat, /cannot say how much this matters/);
  assert.equal(mayo.lead, null);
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
  assert.equal(missing.questions.length, 0);
  assert.deepEqual(missing.sources.used, [], 'figures on the whole economy are not about this name');
  assert.equal(missing.recheck, false);

  const unanswered = as({ WIKIMEDIA: 'rate_limited' });
  assert.equal(unanswered.coverage, 'unanswered');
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
  assert.doesNotMatch(down.soWhat, /More attention/);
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
  assert.doesNotMatch(JSON.stringify([boeing.headline, boeing.summary, boeing.changes, boeing.questions]), /returned after|will it last/);
  assert.ok([...boeing.changes, ...boeing.more].some((f) => f.title === 'Made an operating profit, against a loss a year earlier'));
  const back = buildBrief(withFigures('walmart', { operating_profit: [5e9, -1e9] }, (r) => { r.series.find((s) => s.signal_type === 'operating_margin')!.points.at(-1)!.value = -2; }));
  assert.ok(back.changes.some((f) => f.title === 'Operating profit returned after a loss'));
});

test('a share of revenue is never told as a change in the amount, nor lower profit as a thinner margin', () => {
  for (const kind of ['debt_up', 'cash_down', 'profit_down', 'contracts_up'] as const) assert.doesNotMatch([SO_WHAT[kind], ...Object.values(QUESTIONS_FOR[kind]!)].join(' '), /new borrowing|where did the cash go|spend the cash|margin|growing part/i);
  const b = buildBrief(change(records.walmart, (r) => {
    r.raw_signals = r.raw_signals.filter((x) => x.signal_type !== 'debt_level');
    r.series = r.series.filter((x) => x.signal_type !== 'debt_level');
    r.raw_signals.push({ source: 'EDGAR', entity: 'x', signal_type: 'debt_level', raw_value: 40, unit: '%', timestamp: '2026-10-31', window_days: 91, trace: [] });
    r.series.push({ source: 'EDGAR', signal_type: 'debt_level', points: [{ ts: '2025-10-31', value: 20 }] });
  }));
  assert.ok([...b.changes, ...b.more].some((f) => f.title === 'Long-term debt is up against revenue'));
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
  assert.doesNotMatch(homes.soWhat, /teams/);
  assert.match(deal('The Company completed its acquisition of all of the outstanding shares of Example, Inc.').soWhat, /teams/);
});

test('official documents keep their title, their author and their stage', () => {
  const doc = (title: string) => buildBrief(change(records['cyber-security'], (r) => { r.evidence = [{ id: 'n', source: 'FEDREG', title, url: 'https://www.federalregister.gov/d/1', published_at: '2026-12-20' }]; r.raw_signals = []; r.series = []; }));
  const signed = doc('Presidential Document: Strengthening Cybersecurity');
  assert.equal(signed.changes[0].detail, 'Signed by the US President.');
  assert.match(signed.headline, /signed by the US President/);
  assert.equal(signed.questions[0].because, '“Strengthening Cybersecurity”');
  assert.match(doc('Rule: Cybersecurity Program; Interim Final Rule With Comment Period').changes[0].detail!, /^Interim rule from a US agency\. It asks for comments\./);
});
