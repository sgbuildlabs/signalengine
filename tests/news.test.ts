import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { parallelHeadlines } from '@/lib/agents/parallel';
import { isAnswerable } from '@/lib/agents/press';
import { newsPhrase, pickHeadlines, rankHeadlines } from '@/lib/agents/headlines';
import { createHttpClient } from '@/lib/agents/http';
import { createMemoryCache, createMemoryLimiter } from '@/lib/agents/http-memory';
import { plain as withoutAccents } from '@/lib/agents/text';
import { type Label, NEWS_CASES } from './fixtures/news-titles';

const articles = (titles: string[], about: Record<number, string> = {}) => titles.map((title, i) => ({ title, url: `https://news.example/${i}`, seendate: '20261224', description: about[i] }));
const pick = (name: string, titles: string[], o: { ticker?: string; topic?: boolean; about?: Record<number, string> } = {}) => pickHeadlines(articles(titles, o.about), name, !o.topic, { ticker: o.ticker }).map((h) => h.title);
/** Each title alone next to one that shows the name is also an everyday word. */
const accepted = (name: string, titles: string[], ordinary: string, ticker?: string) => titles.filter((t) => pick(name, [t, ordinary], { ticker }).includes(t));

test('real headlines: what is shown is mostly worth reading, and little of it is about something else', (t) => {
  const before: Label[] = [];
  const after: Label[] = [];
  let useful = 0;
  let empty = 0;
  for (const c of NEWS_CASES) {
    const stories = c.stories.map(([label, day, title], i) => ({ label, title, url: `https://news.example/${i}`, seendate: day }));
    const shown = new Set(pickHeadlines(stories, c.name, !c.topic, { ticker: c.ticker }).map((h) => h.url));
    before.push(...stories.map((s) => s.label));
    after.push(...stories.filter((s) => shown.has(s.url)).map((s) => s.label));
    if (stories.some((s) => s.label === 'keep')) { useful++; if (!stories.some((s) => s.label === 'keep' && shown.has(s.url))) empty++; }
  }
  const share = (list: Label[], label: Label) => list.filter((l) => l === label).length / list.length;
  const say = (l: Label[]) => `${l.length} shown, ${Math.round(share(l, 'keep') * 100)}% keep, ${Math.round(share(l, 'drop') * 100)}% drop`;
  t.diagnostic(`before: ${say(before)}; after: ${say(after)}`);
  assert.ok(before.length >= 80);
  assert.ok(share(after, 'keep') >= 0.7, say(after));
  assert.ok(share(after, 'drop') <= 0.08, say(after));
  assert.equal(empty, 0, `${empty} of ${useful} names with a useful story show none of them`);
});

// The titles below are made up to test one rule each.
test('an everyday word counts only where it is clearly the company', () => {
  const target = ['Target CEO outlines plan for holiday quarter', 'Target raises wages at 300 stores', 'Target to close nine stores', "Why Target's sales fell", 'Shares slide at Target Corp after forecast cut', 'Walmart and Target cut prices on groceries', 'Retailer (NYSE: TGT) cuts its forecast'];
  assert.deepEqual(accepted('Target', target, 'How to hit your savings target', 'TGT'), target);
  assert.deepEqual(accepted('Target', ['Analyst Lifts Price Target on Nvidia', 'City Misses Target Zero Deadline for Road Deaths', 'Fed Keeps Inflation Target Unchanged', 'Bill Would Target Investors Who Buy Homes', 'New Sales Target Announced by Ford', 'Target Date Funds Raise Fees'], 'How to hit your savings target', 'TGT'), []);
  assert.deepEqual(accepted('Visa', ['Visa sued over debit card fees', 'Visa stock falls after court ruling', 'US Visa Rules Tighten for Students', 'H-1B Visa Fee Raised to $100,000', 'New Visa Bans Announced', 'Visa Waiver Program Expands'], 'Student visa delays grow', 'V'), ['Visa sued over debit card fees', 'Visa stock falls after court ruling']);
  assert.deepEqual(accepted('Gap', ['Gap shares jump on earnings beat', 'Gender Pay Gap Widens', 'Closing the Gap: States Raise School Funding', 'Gap opens 20 stores'], 'The wage gap grows', 'GAP'), ['Gap shares jump on earnings beat', 'Gap opens 20 stores']);
  assert.deepEqual(accepted('Block', ['Block lays off 900 workers', 'Block Party Closes Main Street', 'Cell Block Fire Investigated'], 'A city block closes', 'XYZ'), ['Block lays off 900 workers']);
  // The summary under the title settles what the title leaves open.
  const vague = ['Can Target win back shoppers after a year of falling sales?', 'Discount fight: Target against everyone as costs rise'];
  assert.deepEqual(pick('Target', [...vague, 'A savings target'], { ticker: 'TGT' }), []);
  assert.deepEqual(pick('Target', ['Costs rise at Target this winter', 'A savings target'], { about: { 0: 'Target Corp. said on Tuesday' } }), ['Costs rise at Target this winter']);
  assert.ok(rankHeadlines(articles(['Target opens a store'], { 0: 'a sales target' }), 'Target', true).everyday);
  assert.ok(!rankHeadlines(articles(['Target opens a store'], { 0: 'see target.com' }), 'Target', true).everyday);
});
test('amounts, longer names and company tags are not the company', () => {
  assert.deepEqual(pick('3M', ['Startup raises $3M', 'Fund closes at €3M', 'App passes 3M users after launch', 'Loss of 1.3M jobs', '3M to cut 2,500 jobs', "3M's settlement approved by judge"]), ['3M to cut 2,500 jobs', "3M's settlement approved by judge"]);
  assert.deepEqual(pick('GE', ['GE Vernova: turbine orders surge', 'GE Vernova’s orders jump as demand grows', 'GE Shipping steps up expansion with two tanker orders', 'Evotec wins a contract - GE Aerospace (NYSE:GE), Boeing', 'GE to invest $1 billion in US factories']), ['GE to invest $1 billion in US factories']);
  assert.deepEqual(pick('Toyota', ['Rockets reopen Toyota Center after renovation deal', 'Toyota recalls 100,000 trucks']), ['Toyota recalls 100,000 trucks']);
  assert.deepEqual(pick('Delta Air Lines', ['Delta raises profit forecast', 'Delta Dental sued over data breach', 'Delta variant cases rise', 'Delta Air Lines orders 60 jets'], { about: { 0: 'Delta Air Lines said on Friday' } }).sort(), ['Delta Air Lines orders 60 jets', 'Delta raises profit forecast']);
  assert.deepEqual(pick('General Motors', ['General strike closes ports', 'General Motors cuts 1,000 jobs']), ['General Motors cuts 1,000 jobs']);
  assert.deepEqual(pick('Nestlé', ['Nestle to cut 16,000 jobs']), ['Nestle to cut 16,000 jobs']);
});
test('real business news is not mistaken for tips and adverts', () => {
  for (const title of ['Acme seeks funding at a $40 billion valuation', 'Acme wins contract that Nvidia invested in', 'Acme hires law firm to investigate data breach', 'Acme agrees to a buyout by rival', 'Judge approves class action settlement against Acme']) assert.deepEqual(pick('Acme', [title]), [title]);
  for (const title of ['Acme price target raised to $90', 'Acme Is a Strong Buy', '4,210 Shares of Acme Bought by Hill Capital LLC', 'SHAREHOLDER ALERT: Law Offices of Smith remind Acme investors', 'CVE-2026-1 | Acme plugin disclosure', 'Is Acme stock undervalued?']) assert.deepEqual(pick('Acme', [title]), [], title);
});
test('one event is one story, but two events at one company are two', () => {
  assert.equal(pick('Ford', ['Ford warns gas leak tied to 2 deaths on Bronco, Escape SUVs', 'Ford reverses recall guidance, warns exhaust leaks pose risk', 'Ford raises warning over Bronco, Escape exhaust leak']).length, 1);
  assert.equal(pick('EV', ['$460 million in EV rebates claimed this year but Canadian sales still lag', 'Canadians claimed $460M in EV rebates through November, but EV sales still lag'], { topic: true }).length, 1);
  assert.equal(pick('Boeing', ['Boeing wins $2 billion Air Force contract', 'Boeing wins $3 billion Navy contract', 'Boeing cuts 400 jobs', 'Boeing names new chief executive']).length, 4);
  const [a, b] = ['20261201', '20261224'].map((seendate, i) => ({ title: 'Acme quarterly results beat forecasts', url: `https://news.example/${i}`, seendate }));
  assert.equal(pickHeadlines([a, b], 'Acme', true).length, 2, 'weeks apart');
});
test('a title is shown as published, without the outlet at the end', () => {
  const show = (title: string) => pick('Acme', [title])[0];
  assert.equal(show("Acme CEO dismissed the 'big' cuts - News Example"), "Acme CEO dismissed the 'big' cuts");
  assert.equal(show("Acme cuts jobs in the 'heart' of 'Texas'"), "Acme cuts jobs in the 'heart' of 'Texas'");
  // GDELT puts spaces around punctuation.
  assert.equal(show("Acme ' s profit falls , and jobs go"), "Acme's profit falls, and jobs go");
  assert.equal(show('Acme cuts 900 jobs - What we know'), 'Acme cuts 900 jobs - What we know');
});

afterEach(() => { delete process.env.PARALLEL_API_KEY; });
const NOW = Date.UTC(2026, 11, 27);
/** Answers each request with the next list of titles and records what was asked. */
function parallel(...replies: string[][]) {
  process.env.PARALLEL_API_KEY = 'k';
  const asked: { objective: string; search_queries: string[]; advanced_settings: { source_policy: { after_date: string } } }[] = [];
  const reply = (async (_: string | URL, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ results: (replies[asked.length - 1] ?? []).map((title, i) => ({ title, url: `https://news.example/${asked.length}/${i}`, publish_date: '2026-12-24', excerpts: null })) });
  }) as typeof fetch;
  return { asked, http: createHttpClient({ cache: createMemoryCache(), limiter: createMemoryLimiter(), fetch: reply }) };
}
test('a page title is shown without the rest of the site', () => {
  const show = (title: string) => pick('Acme', [title])[0];
  assert.equal(show('Acme to invest $80 million in Ohio plant | Company News | Example Standard'), 'Acme to invest $80 million in Ohio plant');
  assert.equal(show('Acme cuts 900 jobs — ExampleView News'), 'Acme cuts 900 jobs');
  assert.equal(show('Acme earnings outlook trails consensus (ACM:NYSE)'), 'Acme earnings outlook trails consensus');
  assert.equal(show('Acme warns of outage as users targeted - Acme (NASDAQ:ACM) - ExampleWire'), 'Acme warns of outage as users targeted');
  assert.equal(show('Exclusive | Acme cuts 900 jobs'), 'Acme cuts 900 jobs');
  assert.deepEqual(pick('Acme', ['Acme Inc. (ACM) Stock Price, News, Quote & History', 'Acme (ACM) Jumps 0.8%, GF Score 75/100', 'ETFs Bought $79.0M of Acme (ACM) on Wednesday', 'Acme controller sells $2.37M in stock', 'Acme president Jo Example sells $8.18M in company stock', 'Acme CEO Jo Example sells nearly $2 million in company stock', 'Acme (ACM) Director Jo Example Sells 2,637 Shares', 'Acme Has Just Delivered Incredible News, Making the Stock a No-Brainer Buy']), []);
});
test('one event told in the ways that finance sites, wires and local papers tell it', () => {
  const day = (title: string, seendate: string, i: number) => ({ title, seendate, url: `https://news.example/${i}` });
  const count = (...stories: Array<[string, string]>) => pickHeadlines(stories.map(([t, d], i) => day(t, d, i)), 'Acme', true).length;
  assert.equal(count(['Acme stock sinks 10% on weak earnings and revenue forecast', '20261202'], ['Acme shares fall 10% after hours on weak outlook, CNBC reports', '20261202']), 1);
  assert.equal(count(['Berkshire increases Acme stake for three straight days, surpassing 10%', '20261221'], ['Berkshire Hathaway increases Acme stake to 10.6%', '20261222']), 1);
  assert.equal(count(['Acme weighs cutting at least 10,000 jobs in AI push: Bloomberg', '20261127'], ["Acme's second 10,000-job overhaul in two years cuts deep", '20261127']), 1);
  assert.equal(count(['Acme data breach exposed information of 1 million accounts', '20261221'], ['Acme says it was hit by cyberattack, impacting some consumer data', '20261210']), 1);
  assert.equal(count(['Acme posts strong quarter, reaffirms growth guidance for 2027', '20261217'], ['Acme Q1 revenue rises 4% to $19.4bn as FX trims EPS outlook', '20261223'], ['Acme revenues boosted by surge in demand', '20261217']), 1);
  assert.equal(count(["Acme's 60000-worker buyout offer deadline is near", '20261203'], ['Why Acme employees are taking voluntary exit buyouts', '20261215']), 1);
  assert.equal(count(['Acme names 2 C-suite executives as it reshapes its leadership ranks', '20261221'], ['Acme announces senior leadership appointments', '20261221']), 1);
  assert.equal(count(['Acme sales rise 7% in India', '20261221'], ['Acme sales rise 12% in France', '20261222']), 2);
});
test('share-tip sites are left out here, because leaving them out of the search empties it', () => {
  const from = (host: string) => pickHeadlines([{ title: 'Acme cuts 900 jobs', url: `https://${host}/a` }], 'Acme', true).length;
  assert.deepEqual(['www.fool.com', '247wallst.com', 'news.example'].map(from), [0, 0, 1]);
});
test('a search of the whole web: the press comes first, and sites nobody signs for only make up the numbers', () => {
  const page = (host: string, title: string) => ({ title, url: `https://${host}/${title.length}` });
  const hosts = (...pages: ReturnType<typeof page>[]) => { const { headlines, good } = rankHeadlines(pages, 'Acme', true, { pressFirst: true }); return [good, ...headlines.map((h) => new URL(h.url).hostname)]; };
  const unsigned = [page('acmereport.com', 'Acme sues rival over patents'), page('briefs.example', 'Acme opens a plant in Ohio')];
  assert.deepEqual(hosts(...unsigned, page('www.reuters.com', 'Acme cuts 900 jobs'), page('news.acme.com', 'Acme names new chief executive'), page('www.sec.gov', 'Acme fined $5 million over filings')), [3, 'www.reuters.com', 'news.acme.com', 'www.sec.gov']);
  assert.equal(hosts(...unsigned, page('www.reuters.com', 'Acme cuts 900 jobs')).length, 4, 'two of them fill in');
  assert.deepEqual(hosts(page('briefs.example', 'Acme cuts 900 jobs in Ohio'), page('apnews.com', 'Acme cuts 900 jobs')), [1, 'apnews.com'], 'the same event is told by the press');
  for (const [url, yes] of [['https://m.economictimes.com/a', true], ['https://notreuters.com/a', false], ['https://reuters.com.evil.example/a', false], ['https://global.toyota/en', true], ['https://toyotareport.com/a', false]] as const) assert.equal(isAnswerable(url, 'Toyota'), yes, url);
});
test('Generative AI is called AI in headlines', () => {
  assert.equal(pickHeadlines([{ title: 'EU delays AI rules for companies', url: 'https://news.example/a' }], 'Generative AI', false).length, 1);
});
test('Parallel: the results of one visit are not kept for the next', async () => {
  const net = parallel(['Acme cuts 900 jobs'], []);
  for (let i = 0; i < 2; i++) await parallelHeadlines('Acme', true, net.http, undefined, undefined, NOW);
  assert.equal(net.asked.length, 4, 'week and month, for each visit');
});
test('Parallel: an everyday word gets a sharper second question, and there is never a third', async () => {
  const word = parallel(['Analyst lifts price target on Nvidia', 'Fed misses inflation target'], ['Target CEO to step down in May']);
  assert.deepEqual((await parallelHeadlines('Target', true, word.http, undefined, undefined, NOW))!.map((h) => h.title), ['Target CEO to step down in May']);
  assert.equal(word.asked.length, 2);
  assert.deepEqual(word.asked.map((q) => q.search_queries[0]), ['Target company news', 'Target CEO company news']);
  const plain = parallel(['Acme cuts 900 jobs'], []);
  await parallelHeadlines('Acme', true, plain.http, undefined, undefined, NOW);
  assert.deepEqual(plain.asked.map((q) => q.advanced_settings.source_policy.after_date), ['2026-12-20', '2026-11-27']);
  const accent = parallel([], []);
  await parallelHeadlines('Nestlé', true, accent.http, undefined, undefined, NOW);
  assert.deepEqual(accent.asked.map((q) => q.search_queries[0]), ['Nestlé company news', 'Nestle company news']);
  const long = parallel([], []);
  await parallelHeadlines('Chipotle Mexican Grill, Inc.', true, long.http, undefined, undefined, NOW);
  assert.deepEqual(long.asked.map((q) => q.search_queries[0]), ['Chipotle Mexican Grill company news', 'Chipotle company news']);
  assert.match(long.asked[1].objective, /Chipotle Mexican Grill/);
  assert.equal(withoutAccents('トヨタ自動車 Nestlé'), 'トヨタ自動車 Nestle');
});

test('a longer name on either side of the target belongs to somebody else', () => {
  assert.deepEqual(pick('Ford', ['Doug Ford says Ontario will raise electricity prices for US states', 'Tom Ford names new creative chief', 'Ford recalls 1.9 million vehicles', 'Harrison Ford to retire from acting after next film', 'Automaker Ford cuts jobs in Germany'], { ticker: 'F' }).sort(), ['Automaker Ford cuts jobs in Germany', 'Ford recalls 1.9 million vehicles']);
  assert.deepEqual(pick('GE', ['GE Vernova raises 2027 revenue outlook', 'GE HealthCare cuts profit forecast on tariffs', 'GE Appliances invests $3 billion in US plants', 'GE raises forecast on engine demand'], { ticker: 'GE' }), ['GE raises forecast on engine demand']);
  assert.deepEqual(pick('Citi', ['Citi Trends names new CEO', 'Citi cuts 1,000 jobs']), ['Citi cuts 1,000 jobs']);
  assert.deepEqual(pick("Joe's Pizza", ["Trader Joe's pizza recall expands to 12 states", "Joe's Pizza opens in Miami"]), ["Joe's Pizza opens in Miami"]);
  // Its own second name, its own region, and titles where every word has a capital.
  for (const title of ['Ford Motor cuts 900 jobs', 'Ford Europe cuts 900 jobs', 'Why Ford cuts 900 jobs now', 'Report Says Ford Raises Prices']) assert.deepEqual(pick('Ford', [title]), [title]);
});
test('a word with two capitalised senses is judged without help from the other headlines', () => {
  assert.deepEqual(pick('Visa', ['Visa ban expands to 30 countries', 'Visa rules for students to change as costs rise', 'Visa fraud probe leads to 12 arrests in Texas', 'Visa agrees $38bn settlement with merchants'], { ticker: 'V' }), ['Visa agrees $38bn settlement with merchants']);
  assert.deepEqual(pick('Amazon', ['Amazon deforestation falls to 10-year low, Brazil says', 'Amazon tribes sue oil company over spill', 'Amazon fires rise 30% as drought bites', 'Amazon lays off 14,000 corporate staff'], { ticker: 'AMZN' }), ['Amazon lays off 14,000 corporate staff']);
  assert.deepEqual(pick('Dow', ['Dow falls 500 points as tech stocks slump', 'Dow jumps to record high after Fed cuts rates', 'Dow to close three European plants'], { ticker: 'DOW' }), ['Dow to close three European plants']);
});
test('the initials a company goes by count, in a company context', () => {
  assert.deepEqual(pick('General Motors', ['GM cuts 1,700 jobs at two Michigan plants', 'Lakers GM says trade talks go on'], { ticker: 'GM' }), ['GM cuts 1,700 jobs at two Michigan plants']);
  assert.deepEqual(pick('Johnson & Johnson', ['J&J to acquire Intra-Cellular for $14.6bn'], { ticker: 'JNJ' }), ['J&J to acquire Intra-Cellular for $14.6bn']);
  assert.deepEqual(pick('Bank of America', ['BofA to cut jobs in investment bank'], { ticker: 'BAC' }), ['BofA to cut jobs in investment bank']);
});

test('a group is searched for by its whole name, a listed company by its short one', () => {
  assert.equal(newsPhrase('Compass Group'), 'Compass Group');
  assert.equal(newsPhrase('Compass Group PLC', 'CMPGY'), 'Compass Group');
  assert.equal(newsPhrase('UnitedHealth Group', 'UNH'), 'UnitedHealth');
  assert.equal(newsPhrase('Ford Motor Company', 'F'), 'Ford Motor');
});
