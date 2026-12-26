import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBrief, leadershipKind, midSentence } from '../lib/readout/brief';
import { type Goal, GOALS, OPENERS, QUESTIONS_FOR, SO_WHAT, TOPIC_QUESTIONS } from '../lib/readout/brief-copy';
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
  assert.equal(headline('nike'), 'Nike’s revenue fell 11% last quarter and it is restructuring');
  assert.equal(headline('starbucks'), 'Starbucks’ revenue fell 4.5% last quarter while operating profit more than tripled');
  assert.equal(headline('jpmorgan'), 'The finance chief role is changing at JPMorgan and its revenue grew 8.1%');
  assert.equal(headline('kroger'), 'Kroger’s operating profit returned after a loss and its revenue grew 3%');
  assert.equal(headline('unilever'), 'Unilever’s revenue fell 3.8% last year');
  assert.equal(headline('stripe'), 'No big announcement found for Stripe');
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
  const copy = [...Object.values(SO_WHAT), ...TOPIC_QUESTIONS, ...OPENERS.flatMap((o) => Object.values(o)), ...Object.values(QUESTIONS_FOR).flatMap((q) => Object.values(q!))].join('\n');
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
  assert.equal(buildBrief(change(old, (r) => { r.evidence = []; r.raw_signals = []; r.series = []; })).headline, 'No big announcement found for Walmart');
});

test('old announcements fade and serious ones lead', () => {
  const with_ = (...items: EvidenceItem[]) => buildBrief(change(records.stripe, (r) => { r.evidence = items; }));
  assert.equal(with_(event('1.05', '2026-05-01')).changes.length, 0);
  assert.equal(with_(event('5.02', '2026-12-20', 'Jane Doe was appointed Chief Executive Officer.'), event('1.05', '2026-12-01')).headline, 'Stripe reported a serious cybersecurity incident and the chief executive role is changing');
  assert.equal(with_(event('2.01', '2026-12-01', 'Stripe completed its previously announced acquisition of Example.')).headline, 'Stripe bought another business');
  assert.equal(with_(event('2.01', '2026-12-01', 'Parent completed the acquisition of the Company.')).headline, 'Stripe completed a purchase or sale of a business');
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
  assert.match(mayo.soWhat, /does not publish here/);
  assert.equal(mayo.lead, null);
});

test('a rule that only mentions a subject in passing never makes the headline', () => {
  const b = buildBrief(records['cyber-security']);
  assert.doesNotMatch(b.headline, /rule/);
  assert.ok(b.changes.filter((f) => f.kind === 'rule').every((f) => /It mentions cybersecurity/.test(f.detail!)));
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

test('names keep their usual spelling', () => {
  const headline = (name: string) => buildBrief(change(records.walmart, (r) => { r.entity.name = name; r.entity.wikipedia_title = null; })).headline;
  assert.match(headline('McDonald\'s'), /^McDonald's revenue/);
  assert.match(headline('at&t'), /^AT&T’s/);
  assert.match(headline('3m'), /^3M’s/);
  assert.match(headline('nike'), /^Nike’s/);
});
