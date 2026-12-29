import assert from 'node:assert/strict';
import { test } from 'node:test';
import { htmlToText, itemQuote, pickRelease, sentences, shorten } from '../lib/agents/filing-text';
import { resultQuote } from '../lib/agents/release-text';

const filing = (item: string, body: string) => `<html><body><p>Item 8.01 Other Events</p><p>Nothing here.</p><p>Item ${item}</p>${body}<p>Item 9.01 Financial Statements and Exhibits</p><p>Exhibit 99.1</p><p>SIGNATURE</p></body></html>`;

test('text is read out of filing pages without markup or scripts', () => {
  assert.equal(htmlToText('<style>p{}</style><p>Sales&nbsp;rose &amp; <b>pro</b>fit fell</p><script>x()</script><div>Next&#8217;s</div>'), 'Sales rose & profit fell\nNext’s');
});
test('sentences survive titles and initials', () => {
  assert.deepEqual(sentences('Mr. John A. Smith resigned from Example Inc. on Monday. The Board thanked him.').length, 2);
});
test('long quotes are cut between words', () => {
  const s = shorten('word '.repeat(100).trim(), 50);
  assert.ok(s.length <= 50 && /word…$/.test(s));
});
test('the telling sentence of an item is quoted, not its heading or legal pointers', () => {
  const quote = itemQuote(htmlToText(filing('5.02', '<p>Departure of Directors or Certain Officers.</p><p>On May 1, 2026, Jane Doe notified the Company of her decision to resign as Chief Financial Officer.</p><p>A copy is attached hereto as Exhibit 99.1 and is incorporated by reference.</p>')), '5.02');
  assert.equal(quote, 'On May 1, 2026, Jane Doe notified the Company of her decision to resign as Chief Financial Officer.');
  assert.equal(itemQuote(htmlToText(filing('5.02', '<p>The information is incorporated by reference.</p>')), '5.02'), null);
  assert.equal(itemQuote('No items at all', '2.05'), null);
});
test('company-wide revenue is read from a results release, and nothing is guessed', () => {
  const found = resultQuote('Example Corp Reports Second Quarter Results\nSecond quarter revenues were $11.0 billion, down 11 percent compared to the prior year\nNet income was $0.9 billion');
  assert.equal(found?.change, -11);
  assert.match(found!.quote, /\$11\.0 billion/);
  assert.equal(resultQuote('Example Corp today announced its results. Management will host a call.'), null);
});
test('the press release is told apart from other files', () => {
  assert.equal(pickRelease(['R1.htm', 'ex-index.htm', 'exm-20261217.htm', 'exm-ex991_12.htm', 'exm-ex992_13.htm']), 'exm-ex991_12.htm');
  assert.equal(pickRelease(['q2earningsrelease.htm', 'q2presentation-ex991.htm']), 'q2earningsrelease.htm');
  assert.equal(pickRelease(['R1.htm', 'logo.jpg']), null);
  // Names used by Ford, Delta, Best Buy and Verizon.
  assert.equal(pickRelease(['f-20261028.htm', 'exhibit99tooctober282026.htm', 'R2.htm'], 'f-20261028.htm'), 'exhibit99tooctober282026.htm');
  assert.equal(pickRelease(['dal-20261009.htm', 'deltaairlinesannouncessept.htm'], 'dal-20261009.htm'), 'deltaairlinesannouncessept.htm');
  assert.equal(pickRelease(['bby-20261124.htm', 'bby-fy27q3xexx99.htm'], 'bby-20261124.htm'), 'bby-fy27q3xexx99.htm');
  assert.equal(pickRelease(['vz-20261026.htm', 'a2026q3exhibit99.htm', 'a2026q3exhibit992.htm'], 'vz-20261026.htm'), 'a2026q3exhibit99.htm');
});
test('footnote marks go, ordinals stay, and table rows keep their cells apart', () => {
  assert.equal(htmlToText('<p>Organic sales<sup>1</sup> rose in the 53<sup>rd</sup> week</p><table><tr><td><p>Net sales</p></td><td><p>1,200</p></td><td><p>1,000</p></td></tr></table>'), 'Organic sales rose in the 53rd week\nNet sales 1,200 1,000');
});
test('a leadership sentence keeps the day it takes effect', () => {
  const long = `On May 1, 2026, Jane Doe notified the Company of her decision to resign as Chief Financial Officer in order to pursue ${'another opportunity in a different industry, '.repeat(4)}effective as of the close of business on June 30, 2026.`;
  assert.ok(long.length > 260 && long.length < 420);
  assert.equal(itemQuote(htmlToText(filing('5.02', `<p>${long}</p>`)), '5.02'), long);
});
test('only a change in revenue on a year earlier counts as growth', () => {
  const read = (s: string) => { const q = resultQuote(s); return q && [q.change, q.yearly]; };
  assert.deepEqual(read('Record revenue of $68.1 billion, up 20% from Q3 and up 73% from a year ago.'), [73, true]);
  assert.deepEqual(read('Total revenue of $5.2 billion, up 3% sequentially and down 4% year over year.'), [-4, true]);
  assert.deepEqual(read('Net sales were $4.0 billion and operating income increased 25% to $500 million.'), [null, false]);
  assert.deepEqual(read('Total revenues decreased $50 million or 3% while net income increased 20%.'), [-3, false]);
  assert.deepEqual(read('Total net revenue increased 3 percent to $16.3 billion.'), [3, false]);
  assert.equal(read('Fiscal 2026 net sales increased 5.2 percent compared with the prior year.'), null);
});
test('sentences broken over lines are put back together', () => {
  const q = resultQuote('Net revenues were $18.68 billion for the third quarter of 2026, 23% higher than\nthe third quarter of 2025 and 5% lower than the prior quarter.');
  assert.equal(q?.change, 23);
  assert.match(q!.quote, /prior quarter\.$/);
  assert.equal(resultQuote('Net revenues were $18.68 billion for the third quarter of 2026, 23% higher than'), null);
  assert.match(itemQuote('Item 5.02\nOn May 1, 2026, Jane Doe told the\nGovernance Committee of the Board that she would retire from the Board and will not be nominated.', '5.02')!, /^On May 1/);
});

const item = (code: string, ...lines: string[]) => itemQuote(`Item ${code} Heading\n${lines.join('\n')}\nItem 9.01 Exhibits`, code);
test('who comes or goes is quoted before pay, terms and riders', () => {
  const news = 'On May 1, 2026, John Roe, Chief Financial Officer of Example Holdings, Inc., notified the Company of his decision to resign, effective June 30, 2026.';
  for (const other of [
    'Mr. Roe’s separation will be treated as a “Qualifying Termination” under the Severance Plan.',
    'Subject to the terms and conditions of the Retirement Agreement, Mr. Roe will continue employment through the Retirement Date.',
    'As of the date of this Current Report, the Compensation Committee has not determined any changes to Ms. Poe’s compensation in connection with her appointment as Chief Financial Officer.',
    'Under the Separation Agreement, Mr. Roe will continue to receive his current base salary until he leaves.',
    'In connection with Ms. Poe’s appointment as Interim Chief Financial Officer her base salary was increased to $700,000.',
    'Mr. Roe’s resignation from the Company is not due to any disagreement with the Company or the Board.',
  ]) {
    assert.ok(item('5.02', other, news)?.startsWith(news), other);
    assert.ok(item('5.02', news, other)?.startsWith(news), other);
  }
  // With no move in it, pay is the news.
  assert.match(item('5.02', 'On May 1, 2026, the Compensation Committee approved a retention award of $5 million for Jane Doe, Chief Executive Officer.')!, /retention award/);
  // An initial at the end of a line does not end the sentence.
  assert.match(item('5.02', 'On May 1, 2026, the Board of Directors appointed Dr. John M.', 'Roe as a director of the Company.')!, /John M\. Roe as a director/);
});
test('a date the filing defines goes with the quote that uses its name', () => {
  const q = item('5.02', 'On May 1, 2026, Example Corp announced a change that takes place on July 1, 2026 (the “Transition Date”).', 'Jane Doe was appointed Chief Executive Officer, effective as of the Transition Date.');
  assert.match(q!, /as of the Transition Date \[July 1, 2026\]/);
  assert.match(item('5.02', 'Jane Doe was appointed Chief Executive Officer, effective as of the Transition Date.')!, /as of the Transition Date\.$/);
});
test('a finished sale or split is quoted before what the business once was', () => {
  const news = 'On June 1, 2026, Example Corp completed the spin-off of Sample Freight, Inc. into an independent company.';
  assert.ok(item('2.01', 'Immediately prior to the consummation of the Spin-Off, Sample Freight was a wholly owned subsidiary of the Company.', news)?.startsWith(news));
});
test('a plan is quoted by its size, not by savings told before', () => {
  assert.match(item('2.05', 'The Company has previously communicated that it is pursuing $2 billion in cost savings.', 'The Company will close 40 stores and expects charges of $90 million.')!, /^The Company will close 40 stores/);
});

test('a leadership filing is quoted for what happened, not for what would happen or for a pronoun', () => {
  const item = (...p: string[]) => itemQuote(htmlToText(filing('5.02', p.map((x) => `<p>${x}</p>`).join(''))), '5.02');
  const news = 'On December 1, 2026, Example Corp appointed Jane Doe as Executive Vice President, Merchandising.';
  assert.ok(item('If Mr. Roe resigns as Chief Executive Officer or is terminated for cause, all awards will be forfeited.', news)?.startsWith(news));
  assert.equal(item('In the event of a termination of the Chief Executive Officer without cause, the options will vest.'), null);
  assert.equal(item('Mr. Roe is not expected to be named to any committee of the Board.'), null);
  assert.doesNotMatch(item('On December 1, 2026, the Board elected John Roe as a director.', 'He was also appointed to serve as a member of the Audit Committee of the Board, effective January 1, 2027.') ?? '', /^He /);
  assert.match(item('On December 1, 2026, John Roe, an officer of Example! Brands, Inc., resigned from his position as Burger Barn CEO.')!, /^On December 1/);
});

test('the closing is quoted before what holders of units got, and an agreement only when it is a merger', () => {
  const closing = 'On July 22, 2026, the Company completed the merger with Birch Storage.';
  assert.equal(itemQuote(htmlToText(filing('2.01', `<p>Pursuant to the Special Redemption, which was completed under the Merger Agreement, certain electing holders of units redeemed their units.</p><p>${closing}</p>`)), '2.01'), closing);
  assert.equal(itemQuote(htmlToText(filing('1.01', '<p>On May 30, 2026, the Company entered into a credit agreement with Birch Bank.</p>')), '1.01'), null);
  assert.match(itemQuote(htmlToText(filing('1.01', '<p>On May 30, 2026, the Company entered into an Agreement and Plan of Merger with Birch Energy, Inc. and Cedar Merger Sub, LLC.</p>')), '1.01')!, /Birch Energy/);
});

test('EDGAR: a sentence that turns at its end is kept whole', () => {
  const long = `On May 1, 2026, the Company approved a plan to reduce its workforce, close its plants in ${Array.from({ length: 28 }, (_, i) => `Town ${i}`).join(', ')}`;
  const read = (tail: string) => itemQuote(htmlToText(filing('2.05', `<p>${long}${tail}.</p>`)), '2.05')!;
  assert.match(read(' and expects charges of $300 million, partially offset by gains on the sale of land'), /partially offset by gains on the sale of land\.$/);
  assert.match(read(' and expects to finish the plan by the end of next year'), /…$/);
});
