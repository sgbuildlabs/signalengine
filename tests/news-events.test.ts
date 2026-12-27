import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rankHeadlines } from '@/lib/agents/headlines';

type Label = 'keep' | 'lower' | 'drop';
interface Week { name: string; ticker?: string; topic?: boolean; stories: Array<[label: Label, event: string, day: string, title: string, summary: string]> }
/** Made-up weeks of news, written and labelled without sight of the rules. */
const WEEKS: Week[] = JSON.parse(readFileSync(new URL('./fixtures/news-weeks.json', import.meta.url), 'utf8'));
const shown = (name: string, titles: string[], company = true, ticker?: string) => rankHeadlines(titles.map((title, i) => ({ title, url: `https://news.example/${i}`, seendate: '20261224' })), name, company, { ticker }).headlines.map((h) => h.title);

test('a week of news: what is shown is of consequence, and each event is told once', (t) => {
  let all = 0, keep = 0, drop = 0, repeats = 0, possible = 0, found = 0;
  for (const w of WEEKS) {
    const picked = rankHeadlines(w.stories.map(([, , day, title, description], i) => ({ title, description, seendate: day.replace(/-/g, ''), url: `https://news.example/${i}` })), w.name, !w.topic, { ticker: w.ticker }).headlines.map((h) => w.stories[Number(h.url.split('/').pop())]);
    const events = new Set(picked.map(([, event]) => event));
    all += picked.length;
    keep += picked.filter(([label]) => label === 'keep').length;
    drop += picked.filter(([label]) => label === 'drop').length;
    repeats += picked.length - events.size;
    const useful = new Set(w.stories.filter(([label]) => label === 'keep').map(([, event]) => event));
    possible += Math.min(5, useful.size);
    found += [...useful].filter((e) => events.has(e)).length;
  }
  const says = `${all} shown, ${keep} of consequence, ${drop} about something else, ${repeats} repeats, ${found} of ${possible} events found`;
  t.diagnostic(says);
  assert.ok(keep / all >= 0.9, says);
  assert.ok(drop / all <= 0.02, says);
  assert.ok(repeats / all <= 0.08, says);
  assert.ok(found / possible >= 0.72, says);
});

test('grave news is shown, whoever the title opens with', () => {
  for (const line of `Marks & Spencer||Marks & Spencer says customer data stolen in cyberattack
JD Sports||JD Sports customer data hacked in cyberattack
T-Mobile|TMUS|FCC fines T-Mobile over sale of user location data
Spirit Airlines|SAVE|Spirit Airlines files for Chapter 11 protection
Spirit Airlines|SAVE|Spirit Airlines ceases operations after rescue talks collapse
Evergrande||Evergrande ordered into liquidation in Hong Kong
WeWork||WeWork defaults on bond payments
Thames Water||Thames Water nears collapse as lenders walk away
Boeing|BA|Boeing pleads guilty to criminal conspiracy
Intel|INTC|Intel fires chief executive
Intel|INTC|Intel delays Ohio chip fab to 2030
Volkswagen||Volkswagen ends vehicle production in Dresden
Boeing|BA|Boeing 787 crash: investigators find fuel switches were cut off
Boeing|BA|Boeing 737 MAX crash trial: jury orders $28 million payout
Tesla|TSLA|Tesla car crash probe widened by US regulator
Air India||Air India plane crash: government orders safety checks
Hyundai||Hyundai truck plant evacuated after gas leak halts production
Kering||Gucci owner Kering cuts 1,000 jobs as sales slump
Inditex||Zara owner Inditex reports slower sales growth
ByteDance||TikTok owner ByteDance agrees deal to sell US business
IAG||British Airways owner IAG orders 53 jets
Alibaba|BABA|Alibaba founder Jack Ma returns to push AI strategy
Foxconn||Foxconn founder Terry Gou resigns from board
Telegram||Telegram founder Pavel Durov charged in France over crime on app
Volkswagen||Former Volkswagen CEO Winterkorn goes on trial for fraud
Nissan||Former Nissan chairman Ghosn sues carmaker for $1 billion
Tesla|TSLA|Tesla market share drops to eight-year low in Europe
Amazon|AMZN|Amazon driver strike hits seven US hubs
Uber|UBER|Uber driver union wins recognition in California
Amazon|AMZN|Amazon worker deaths prompt Senate investigation
Boeing|BA|Boeing engineer testifies to Senate on 787 safety flaws
Ryanair||Ryanair passenger numbers fall as Boeing delays jets
Netflix|NFLX|Netflix user growth slows after price rise
Samsung||Samsung family sells $2 billion stake
Tesla|TSLA|Tesla quietly lays off hundreds in China
OpenAI||OpenAI quietly files for IPO
Bosch||Bosch plant closed until after Christmas as orders dry up
Southwest Airlines|LUV|Southwest Airlines cuts holiday schedule amid pilot shortage
Stop & Shop||Stop & Shop to close 32 stores`.split('\n')) {
    const [name, ticker, title] = line.split('|');
    assert.deepEqual(shown(name, [title], true, ticker || undefined), [title]);
  }
  for (const title of ["Supreme Court strikes down president's power to impose tariffs", 'Freight volumes slump at US ports as tariffs hit imports', 'Canada threatens to cut electricity exports to US over tariffs']) assert.deepEqual(shown('Tariffs', [title], false), [title]);
});
test('a name that is also advice is still a name', () => {
  for (const title of ['Best Buy to close 25 stores in 2027 as it shifts to smaller formats', 'Best Buy names new chief financial officer']) assert.deepEqual(shown('Best Buy', [title]), [title]);
});
test('one person, one shop day and one teaser are not company news', () => {
  for (const [name, title] of [['Visa', "Visa executive working at FIFA World Cup says hotel won't pay for losing $100,000 in jewelry"], ['Delta Air Lines', "Delta Air Lines Plunges Traveler Into the Red After Adding Mystery $8,000 'Service Fee' to Flight Booking"], ['Bank of America', 'Bank of America reduces hours on Christmas Eve 2026'], ['Bank of America', 'Bank of America’s year-end data exposes big U.S. economy surprise'], ['Airbus', 'Former Airbus engineer opens bakery in Toulouse suburb'], ['Airbus', 'Airbus A321 diverts to Shannon after passenger falls ill'], ['Tesla', 'Tesla stock slides 3% as traders lock in gains before holidays']]) assert.deepEqual(shown(name, [title]), [], title);
  assert.deepEqual(shown('Tariffs', ['Natural gas prices to rise, minimum tariff set at 65 tetri per cubic meter'], false), []);
});
test('one event in other words is one story', () => {
  for (const [name, a, b] of [
    ['Meta', 'Judge bans Meta glasses in the Netherlands', 'Dutch court orders Meta to halt sales of smart glasses in the Netherlands'],
    ['Samsung', 'Samsung’s Top India Executive Summoned In Tax Evasion Probe Over OLED TV Parts: Report', 'Indian tax agency summonses Samsung’s South-west Asia CEO and others, sources say'],
    ['Infosys', 'Infosys, TCS H-1B Approvals Soar, But There’s A Catch: Fresh Applications Have Collapsed Over 90%', 'Infosys H-1B approvals: Infosys, TCS see US H-1B approvals rise, but registrations plunge after $100,000 fee'],
    ['McKinsey', 'McKinsey Cracks Down on AI Use by Its Consultants', "McKinsey curbs 'mindless' AI spending by consultants as costs soar"],
    ['Intel', 'Intel to lay off 24,000 workers', 'Intel cuts 15% of workforce, cancels German and Polish plants'],
    ['Acme', 'Acme cuts jobs', 'Acme cuts jobs'],
  ]) assert.equal(shown(name, [a, b]).length, 1, a);
});
test('two events in like words stay two', () => {
  for (const [name, a, b] of [
    ['Amazon', 'FTC sues Amazon over Prime cancellations', 'Amazon sued by authors over AI training data'],
    ['Meta', 'Meta sued by school districts over teen addiction', 'Meta sues maker of nudify apps'],
    ['Walmart', 'Walmart recalls ground beef over E. coli risk', 'Walmart recalls frozen shrimp over radioactive contamination'],
    ['Target', 'Target names new chief merchandising officer', 'Target appoints new chief technology officer'],
    ['Honda', 'Honda India motorcycle output rises 7% in November', 'Honda global output falls 7% in November'],
    ['FedEx', 'FedEx to close Indianapolis-area sort facility, affecting 480 workers', 'FedEx to close Fresno sort facility, 210 workers affected'],
    ['Starbucks', 'Starbucks names former Target executive as chief supply chain officer', 'Starbucks names former Nike executive as chief marketing officer'],
    ['Marriott', 'Marriott signs agreement to open 50 hotels across India by 2030', 'Marriott signs agreement to open 50 hotels across Saudi Arabia by 2030'],
  ]) assert.equal(shown(name, [a, b]).length, 2, a);
});
