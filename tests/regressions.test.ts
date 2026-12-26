import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgar } from '@/lib/agents/edgar';
import { matchCompany } from '@/lib/agents/entity';
import { itemQuote } from '@/lib/agents/filing-text';
import { pickHeadlines, rankHeadlines } from '@/lib/agents/headlines';
import { parseIntentRules } from '@/lib/llm/intent-rules';
import { leadershipKind } from '@/lib/readout/brief';
import { entity, fakeHttp, mission, NOW } from './fixtures/builders';

const read = (text: string): [string, string | null] => { const r = parseIntentRules(text, 'client_partner'); return [r.mission.target, r.versus ?? null]; };
const typeOf = (text: string) => parseIntentRules(text, 'client_partner').mission.target_type;

test('a legal form that contradicts the registered one is another firm', () => {
  const rows = [{ cik_str: 1, ticker: 'COMP', title: 'Compass, Inc.' }, { cik_str: 2, ticker: 'TM', title: 'TOYOTA MOTOR CORP/' }, { cik_str: 3, ticker: 'SONY', title: 'Sony Group Corp' }, { cik_str: 4, ticker: 'BP', title: 'BP PLC' }];
  assert.equal(matchCompany('Compass Group', rows), null);
  assert.equal(matchCompany('Compass Group plc', rows), null);
  for (const [name, ticker] of [['Compass', 'COMP'], ['Compass Inc', 'COMP'], ['Toyota Motor Corporation', 'TM'], ['Sony Corporation', 'SONY'], ['BP plc', 'BP']]) assert.equal(matchCompany(name, rows)?.ticker, ticker, name);
});

test('names that open with an ordinary word are kept whole', () => {
  assert.deepEqual(read('Check Point Software'), ['Check Point Software', null]);
  assert.deepEqual(read('Google Cloud'), ['Google Cloud', null]);
  assert.deepEqual(read('google Nike'), ['Nike', null]);
  for (const t of ['bank of america', 'interview at bank of america tomorrow', 'bank of montreal']) assert.ok(['client', 'prospect'].includes(typeOf(t)), t);
});

test('both sides of a comparison are read, however they are typed', () => {
  for (const [a, b] of [['corning', 'walmart'], ['us foods', 'sysco'], ['five below', 'dollar tree'], ['fastly', 'cloudflare'], ['Nike', 'Adidas']]) assert.deepEqual(read(`${a} vs ${b}`), [a, b]);
  assert.deepEqual(read('job offer from Databricks vs Snowflake'), ['Databricks', 'Snowflake']);
  assert.deepEqual(read('Should I join Google or Meta?'), ['Google', 'Meta']);
  assert.equal(read('We are pitching vs Accenture at Nike')[1], null);
});

test('a sentence is not a name', () => {
  assert.equal(read('thinking of leaving Meta for OpenAI')[0], 'OpenAI');
  assert.notEqual(read('Nippon Steel buying US Steel')[0], 'Nippon Steel buying US Steel');
  assert.equal(read('I sell HR software to hospitals')[0].toLowerCase(), 'hospitals');
});

test('a departure announced before is still the news, not the award after it', () => {
  const left = 'As previously announced, John Smith retired as Chief Executive Officer of the Company on September 21, 2026.';
  const pay = 'On September 21, 2026, the Compensation Committee approved a one-time cash award of $500,000 for Mr. Smith.';
  assert.match(itemQuote(`Item 5.02 \n${left}\n${pay}\nSIGNATURES`, '5.02') ?? '', /retired as Chief Executive/);
});

test('two firms that share a first word keep their own headlines', () => {
  const story = (title: string) => [{ url: 'https://example.com/a', title }];
  assert.equal(rankHeadlines(story('Prudential plc names new chief executive'), 'Prudential Financial', true, { ticker: 'PRU' }).headlines.length, 0);
  assert.equal(rankHeadlines(story('Prudential Financial cuts 1,000 jobs in New Jersey'), 'Prudential plc', true, { ticker: 'PUK' }).headlines.length, 0);
  assert.equal(rankHeadlines(story('Prudential Financial cuts 1,000 jobs in New Jersey'), 'Prudential Financial', true, { ticker: 'PRU' }).headlines.length, 1);
});

test('spaces that the news service adds are taken out, and nothing is cut in the middle', () => {
  const title = (t: string, name: string) => pickHeadlines([{ url: 'https://example.com/a', title: t }], name, true)[0]?.title;
  assert.equal(title('SAP plans to lay off 10, 000 employees', 'SAP'), 'SAP plans to lay off 10,000 employees');
  assert.equal(title('UK Orders Meta To Open WhatsApp To Third - Party Rivals', 'Meta'), 'UK Orders Meta To Open WhatsApp To Third-Party Rivals');
  assert.equal(title('Nike cuts jobs in Oregon - Reuters', 'Nike'), 'Nike cuts jobs in Oregon');
});

test('a seat on the board or a committee is not a change in senior leadership', () => {
  assert.equal(leadershipKind('On October 21, 2026, the Board of Directors of Example increased the size of the Board from 12 directors to 14 directors and appointed Ann Lee and Bo Kim to serve on the Board, effective immediately.', 'Example'), 'board');
  assert.equal(leadershipKind('On September 21, 2026, the Board appointed Mr. Althoff to the Audit Committee, effective as of that date.', 'GE'), 'board');
});

test('a cost plan is quoted with what was announced', () => {
  const plan = 'Example GmbH announced today that it will end vehicle production at its Cologne plant in June 2028.';
  const text = `Item 2.05. \n${plan} The plan was approved on November 30, 2026 and affected employees were notified today. In connection with this announcement, the Company expects to record charges of up to $2.2 billion.\nSIGNATURES`;
  assert.ok(itemQuote(text, '2.05')?.startsWith(plan));
});

test('filings are not looked up again once a name is known to be nobody on the list', async () => {
  const saved = process.env.SEC_USER_AGENT;
  process.env.SEC_USER_AGENT = 'test-agent contact@example.com';
  const net = fakeHttp(() => ({ 0: { cik_str: 7, ticker: 'TME', title: 'Tencent Music Entertainment Group' } }));
  try {
    await assert.rejects(edgar({ entity: { ...entity('Tencent'), cik: null }, mission: mission(), now: NOW, http: net.http, snapshot: 0, signal: AbortSignal.timeout(5_000) } as unknown as Parameters<typeof edgar>[0]), /no confident match/);
    assert.equal(net.calls.length, 0);
  } finally { if (saved === undefined) delete process.env.SEC_USER_AGENT; else process.env.SEC_USER_AGENT = saved; }
});
