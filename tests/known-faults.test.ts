import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchCompany } from '@/lib/agents/entity';
import { extractTarget } from '@/lib/llm/target';
import { buildBrief } from '@/lib/readout/brief';
import { readLeadership } from '@/lib/readout/leadership';
import { looksBack } from '@/lib/readout/quotes';
import type { RunRecord } from '@/lib/types/contracts';
import saved from './fixtures/known-faults.json';

/** Pages a blind exam found seriously wrong, as the live site collected them on 29 December 2026. */
const record = (name: keyof typeof saved) => structuredClone(saved[name]) as unknown as RunRecord;
const cards = (r: RunRecord) => buildBrief(r).changes.map((f) => f.title);

test('a listed name keeps its small words', () => assert.equal(extractTarget('Jack in the Box')?.text, 'Jack in the Box'));
test('a name filed surname first is found ahead of the funds that start with it', () => {
  const rows = [{ cik_str: 2, ticker: 'TKNZ', title: 'T. Rowe Price Active Crypto ETF' }, { cik_str: 1113169, ticker: 'TROW', title: 'PRICE T ROWE GROUP INC' }];
  assert.equal(matchCompany('T. Rowe Price', rows)?.ticker, 'TROW');
});
test('an old plan is a dated card, not the headline', () => {
  const b = buildBrief(record('Nutanix'));
  assert.doesNotMatch(b.headline, /restructuring/);
  assert.ok(b.changes.some((f) => f.title === 'Filed a restructuring plan in August 2026'));
});
test('a result measured against guidance is not told as what comes next', () => {
  assert.ok(looksBack('Revenue of $842.0 million, up 19.2%, above the high end of the guidance range'));
  assert.ok(!looksBack('We expect revenue above our prior guidance'));
  assert.equal(buildBrief(record('Insulet')).outlook, null);
});
test('the head of a region is not the chief executive', () => {
  for (const said of ['John Roe, currently the Chief Executive Officer, Americas of Acme Energy Company, will resign.', 'John Roe will resign as CEO Europe.']) assert.equal(readLeadership(said, ['Acme']).kind, 'executive');
  assert.equal(readLeadership('John Roe will resign as CEO of Acme.', ['Acme']).kind, 'ceo');
});
test('a loss in the quiet quarter is told as that', () => {
  const r = record('Vail-Resorts');
  assert.doesNotMatch(buildBrief(r).summary, /quiet quarter/, 'nothing is said without the sales of other quarters');
  r.evidence.find((e) => e.figure?.kind === 'sales')!.figure!.peak = 1_300_000_000;
  const b = buildBrief(r);
  assert.match(b.summary, /quiet quarter for it: revenue was \$275\.9M, against \$1\.3B/);
  assert.ok(b.steps.some((s) => /quiet season/.test(s.text)));
});
test('a split, done or ahead, and a write-down are told on the first screen', () => {
  assert.ok(cards(record('Corteva')).includes('Split off part of the business'));
  assert.ok(cards(record('Genuine-Parts')).includes('A filing speaks of a separation ahead'));
  assert.ok(cards(record('Textron')).includes('Wrote down the value of assets'));
  // A spin-off is not told as a deal it completed.
  assert.match(buildBrief(record('Corteva')).summary, /It split off part of its business by/);
});
