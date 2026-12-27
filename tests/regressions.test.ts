import assert from 'node:assert/strict';
import { sameEvent, telling } from '@/lib/agents/same-event';
import { test } from 'node:test';
import { edgar, toQuarters, yearOnYear } from '@/lib/agents/edgar';
import { matchCompany } from '@/lib/agents/entity';
import { itemQuote } from '@/lib/agents/filing-text';
import { pickHeadlines, rankHeadlines } from '@/lib/agents/headlines';
import { parseIntentRules } from '@/lib/llm/intent-rules';
import { industryOfName, industryOfSic } from '@/lib/agents/industries';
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

// ---------- Seen on the live site on 26 Dec 2026 ----------
const shown = (name: string, titles: string[], o: { ticker?: string; about?: string[]; topic?: boolean; hosts?: string[] } = {}) =>
  rankHeadlines(titles.map((title, i) => ({ title, url: `https://${o.hosts?.[i] ?? 'news.example'}/${i}`, seendate: '20261224', description: o.about?.[i] })), name, !o.topic, { ticker: o.ticker }).headlines.map((h) => h.title);

test('a firm that only shares the first word brings no headlines', () => {
  assert.deepEqual(shown('Compass Group', ['Compass Pathways Stock Jumps as FDA Flags No Review Issues in Psilocybin Filing', 'Compass Group raises profit forecast'], { about: ['Compass Pathways plc said', ''] }), ['Compass Group raises profit forecast']);
  assert.deepEqual(shown('Compass Group', ['Compass lifts guidance after strong year'], { about: ['Compass Group plc, the caterer, said on Tuesday'] }), ['Compass lifts guidance after strong year']);
  assert.deepEqual(shown('Equinox', ['Miner deal: funding raised for Equinox Gold (EQX)', 'Equinox opens 12 clubs in expansion']), ['Equinox opens 12 clubs in expansion']);
  assert.deepEqual(shown('GE', ["GE Vernova Doubled Its Dividend—And That's Not the Only Reason to Be Bullish", 'GE to invest $1 billion in US plants'], { ticker: 'GE' }), ['GE to invest $1 billion in US plants']);
  assert.deepEqual(shown('Delta Air Lines', ['Delta Air Lines (DAL) raises profit forecast'], { ticker: 'DAL' }), ['Delta Air Lines (DAL) raises profit forecast']);
});

test('law firm notices, ratings, code and self-published posts are not news', () => {
  assert.deepEqual(shown('Caterpillar', ['Kaplan Fox Encourages Investors of Caterpillar Inc. (NYSE: CAT) Who Suffered Losses to Contact the Firm Before February 19, 2027', 'CATERPILLAR STOCKHOLDER ALERT: Julie & Holleman LLP Investigates Potential Claims on Behalf of Caterpillar Inc. Investors', 'Caterpillar sued by shareholders over dealer inventory'], { ticker: 'CAT' }), ['Caterpillar sued by shareholders over dealer inventory']);
  assert.deepEqual(shown('Bank of America', ['Bank of America resets SpaceX stock forecast', 'Bank of America Securities Sticks to Its Buy Rating for Triple Flag Precious Metals (TFPM)', 'A $1.6 trillion retirement wave is coming for your S&P 500 index fund, Bank of America warns', 'Bank of America to cut 1,000 jobs'], { ticker: 'BAC' }), ['Bank of America to cut 1,000 jobs']);
  assert.deepEqual(shown('Tencent', ["Tencent's New Agent Costs 6 CENTS a Task. Sell One for $5", 'Tencent profit rises 20%'], { hosts: ['dev.to', 'news.example'] }), ['Tencent profit rises 20%']);
  assert.deepEqual(shown('GDPR', ['GitHub - anthropic-gdpr-toolkit: GDPR rules and templates'], { hosts: ['github.com'], topic: true }), []);
  assert.deepEqual(shown('Generative AI', ['Themes China Generative AI ETF declares $0.0396 dividend', 'Generative AI in Logistics Market Growth, Automation and Trends', 'China drafts generative AI law with penalties'], { topic: true }), ['China drafts generative AI law with penalties']);
});

test('one story told twice in other words is shown once', () => {
  const both = ['Delta Passenger Agreed To Pay $113 For A Flight — Airline Took $8,037', 'Delta Air Lines Plunges Traveler Into the Red After Adding Mystery $8,000 Fee to Flight Booking'];
  const about = ['A Delta Air Lines customer booked a ticket for $113 and saw $8,037 taken from the bank account, which was overdrawn days before Christmas.', 'A Delta Air Lines customer who booked a $113 ticket had thousands taken from a bank account just before Christmas, leaving it overdrawn.'];
  const [a, b] = both.map((title, i) => telling(title, about[i], new Set(['delta', 'air', 'lines']), 0));
  assert.ok(sameEvent(a, b, 0));
  // One traveller's trouble is not company news, once or twice.
  assert.deepEqual(shown('Delta Air Lines', both, { ticker: 'DAL', about }), []);
  assert.equal(shown('Delta Air Lines', ['Delta Air Lines orders 60 jets', 'Delta Air Lines sued over data breach'], { ticker: 'DAL', about: ['Delta Air Lines will buy 60 Airbus jets for delivery in 2030.', 'Passengers filed a claim against Delta Air Lines after records leaked.'] }).length, 2);
});

test('the trade is read from what an organisation is, not from a word in passing', () => {
  assert.equal(industryOfName('American luxury fitness company that runs health clubs'), 71);
  assert.equal(industryOfName('an American waste disposal company'), 56);
  assert.equal(industryOfSic('4953'), 56);
  assert.equal(industryOfSic('4911'), 22);
});

test('growth compares two figures from one report, also after a restatement', () => {
  const f = (start: string, end: string, val: number, filed: string, accn: string) => ({ start, end, val, filed, accn });
  const facts = [
    f('2024-07-01', '2024-09-30', 100, '2024-10-30', 'a'),
    f('2024-07-01', '2024-09-30', 100, '2025-10-30', 'b'), f('2025-07-01', '2025-09-30', 110, '2025-10-30', 'b'),
    f('2025-07-01', '2025-09-30', 120, '2026-10-30', 'c'), f('2026-07-01', '2026-09-30', 126, '2026-10-30', 'c'),
  ];
  assert.deepEqual(toQuarters(facts).map((q) => q.growth && Math.round(q.growth)), [undefined, 10, 5]);
  assert.equal(Math.round(yearOnYear(toQuarters(facts)).at(-1)!.value), 5);
});

test('stories about the target survive its legal form, its divisions and its deals', () => {
  for (const [name, ticker, title, about] of [
    ['Apple', 'AAPL', 'Apple Inc. to invest $100 billion in US plants', 'Apple Inc. said on Monday it will invest more.'],
    ['Volkswagen Group', undefined, 'Volkswagen Group to cut 35,000 jobs in Germany', 'Volkswagen Group said on Friday'],
    ['Volkswagen Group', undefined, 'Volkswagen to cut 35,000 jobs in Germany', 'Volkswagen said on Friday it reached a deal with unions'],
    ['Volkswagen Group', undefined, 'Volkswagen Group (VWAGY) raises profit forecast', ''],
    ['Google', 'GOOGL', 'Google Cloud signs $10 billion deal with Meta', 'Google Cloud has signed a six-year contract'],
    ['Amazon', 'AMZN', 'Amazon Web Services to invest $50 billion in AI for government', 'Amazon Web Services said'],
    ['Apple', 'AAPL', 'Apple Announces Stock Buyback of $100 Billion', ''],
    ['Meta', 'META', 'Meta CEO Shares Plan to Cut Costs', ''],
    ['Pfizer', 'PFE', 'Pfizer Acquires Metsera (MTSR) in $10 Billion Deal', ''],
    ['Walmart', 'WMT', 'Walmart To Buy Vizio (VZIO) for $2.3 Billion', ''],
    ['Alphabet', 'GOOGL', 'Alphabet Class C (GOOG) raises $17 billion in bond sale', ''],
    ['Chipotle', 'CMG', 'Chipotle Mexican Grill raises prices again', 'Chipotle Mexican Grill, Inc. said'],
    ['Meta', 'META', 'EU investigates Meta over misleading claims on ads', ''],
    ['Volkswagen', 'VWAGY', 'Volkswagen suffered losses of $1.5 billion on tariffs', ''],
    ['Apple', 'AAPL', 'Apple grows market share in China as rivals cut prices, trends show', ''],
  ] as const) assert.deepEqual(shown(name, [title], { ticker, about: [about] }), [title], title);
});

test('two events in the same press-office words stay two stories', () => {
  const open = 'DEARBORN, Mich., Dec. 22, 2026 /PRNewswire/ -- Ford Motor Company (NYSE: F) today announced';
  assert.equal(shown('Ford', ['Ford Motor Company names new chief financial officer', 'Ford Motor Company to build battery plant in Michigan'], { ticker: 'F', about: [`${open} that Ann Lee will become chief financial officer.`, `${open} a battery plant in Marshall.`] }).length, 2);
  assert.equal(shown('Ford', ['Ford recalls 1.4 million trucks over transmission', 'Ford recalls 200,000 SUVs over rearview camera'], { ticker: 'F', about: ['The National Highway Traffic Safety Administration said Ford will recall 1.4 million trucks.', 'The National Highway Traffic Safety Administration said Ford will recall 200,000 vehicles.'] }).length, 2);
});

test('the summary tells the two Prudentials apart', () => {
  assert.deepEqual(shown('Prudential Financial', ['Prudential raises Asia profit guidance and launches buyback'], { ticker: 'PRU', about: ['Prudential plc, the London-listed insurer, said'] }), []);
  assert.deepEqual(shown('Prudential plc', ['Prudential to cut jobs in Newark'], { ticker: 'PUK', about: ['Prudential Financial Inc said'] }), []);
});

test('a corrected report replaces the growth it corrects', () => {
  const f = (end: string, val: number, filed: string, accn: string) => ({ start: `${end.slice(0, 4)}-07-01`, end, val, filed, accn });
  const facts = [f('2024-09-30', 100, '2025-10-30', 'a'), f('2025-09-30', 110, '2025-10-30', 'a'), f('2024-09-30', 100, '2025-12-15', 'b'), f('2025-09-30', 90, '2025-12-15', 'b')];
  assert.equal(Math.round(toQuarters(facts).at(-1)!.growth!), -10);
});

test('a brand that makes sports clothes is not a gym', () => {
  assert.equal(industryOfName('Gymshark Ltd. is a British fitness apparel and accessories brand, manufacturer and retailer'), 44);
});
