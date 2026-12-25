import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowedNumberSet, extractNumbers, normalizeNumberString, validateLlmNumbers } from '@/lib/llm/numeric-validator';

const values = (text: string) => extractNumbers(text).map(normalizeNumberString);
const ok = (text: string, allowed: number[]) => validateLlmNumbers(text, allowedNumberSet(allowed));

test('reads the exact value of every written form', () => {
  const cases: Array<[string, string[]]> = [
    ['', []],
    ['No numbers at all here.', []],
    ['Score is 34.', ['34']],
    ['It was 1,234,567.50 in total', ['1234567.5']],
    ['12,34,567 users', ['1234567']],
    ['1\u00a0234 and 1\u202f234', ['1234', '1234']],
    ['$5, €6.5 and £ 7', ['5', '6.5', '7']],
    ['12% and 4.50 per cent', ['12', '4.5']],
    ['fell -5 then \u22127', ['-5', '-7']],
    ['a drop of -$5', ['-5']],
    ['minus five, negative 3', ['-5', '-3']],
    ['between 3-5 or 3\u20135', ['3', '5', '3', '5']],
    ['3%-5%', ['3', '5']],
    ['(-12 to 8)', ['-12', '8']],
    ['.5 and 0.50', ['0.5', '0.5']],
    ['the 3rd and 21st', ['3', '21']],
    ['1.2e3 or 3E-2', ['1200', '0.03']],
    ['3M, 2bn, 4.1k, 1.5 trillion', ['3000000', '2000000000', '4100', '1500000000000']],
    ['3.3 million', ['3300000']],
    ['3-million deal', ['3000000']],
    ['3 hundred million', ['300000000']],
    ['seven signals', ['7']],
    ['Twenty-three of them', ['23']],
    ['two hundred and five', ['205']],
    ['three million four hundred thousand', ['3400000']],
    ['a hundred, a dozen, two dozen', ['100', '12', '24']],
    ['ninety days', ['90']],
    ['the second and twentieth', ['2', '20']],
    ['one percent', ['1']],
    ['\uff13\uff14 points', ['34']],
    ['a 30-day view', ['30']],
    ['3\u200b4 points', ['34']],
  ];
  for (const [text, want] of cases) assert.deepEqual(values(text), want, text);
});

test('ordinary uses of one, first and third party are not numbers', () => {
  for (const t of ['No one knows, and this one matters.', 'one of the drivers', 'the first sign', 'a third-party report', 'done, often, weight, attend', 'component of the tone']) {
    assert.deepEqual(extractNumbers(t), [], t);
  }
});

test('the same digits with another magnitude, unit or shape do not slip through', () => {
  const allowed = [3, 4, 5, 2, 0.5, 100];
  for (const t of ['3 million', '3M', '3m', '3 bn', '3k', '3 thousand', 'three hundred', '3x growth', '3 x', '3-fold', 'threefold', 'three times',
    '3 times', '3/4 of clients', '3:1', '3.5', '3,5', '3½', '-3', '\u22123', '3e2', '3,000', 'half of it', 'halved', 'double', 'doubling', 'tripled',
    'twice', 'two thirds', 'three quarters', 'a third of', 'millions', 'dozens of', 'the nineties', 'three point five', '٣', '2024-05-03', '1.2.3', 'four hundred']) {
    assert.equal(ok(`It was ${t} this time`, allowed), false, t);
  }
});

test('accepts exact matches, including across notation, and rejects rounding', () => {
  assert.equal(ok('Score 34 with a range of -12 to 48.5, over ninety days.', [34, -12, 48.5, 90]), true);
  assert.equal(ok('A score of 62.4', [62.37]), false);
  assert.equal(ok('A score of 62.370', [62.37]), true);
  assert.equal(ok('A fall of 12', [-12]), false);
  assert.equal(ok('No figures.', []), true);
  assert.equal(ok('Just 1', []), false);
});

test('allowed set ignores non-finite values and normalises zero', () => {
  assert.deepEqual([...allowedNumberSet([NaN, Infinity, -Infinity, -0, 1.5])], ['0', '1.5']);
  assert.equal(ok('NaN and Infinity', [NaN]), true);
  assert.equal(ok('zero change', [-0]), true);
  assert.equal(ok('1e999', [Infinity]), false);
});

test('normalising is stable and never lets an opaque token equal a number', () => {
  for (const t of ['3/4', 'half', '3x', 'millions', '', 'banana', '1-2']) {
    assert.ok(Number.isNaN(Number(normalizeNumberString(t))), t);
  }
  assert.equal(normalizeNumberString(' 1,200.50 '), '1200.5');
  assert.equal(normalizeNumberString('-0'), '0');
});
