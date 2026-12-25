/**
 * Numeric hallucination gate. It fails closed: anything that looks like a quantity but has no exact
 * decimal value ("3/4", "doubled", "3x", "millions") normalises to a string that no allowed number can equal.
 */

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh',
  'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth'];

const SMALL = new Map<string, number>([
  ...UNITS.map((w, i) => [w, i] as const),
  ...TENS.map((w, i) => [w, (i + 2) * 10] as const),
  ...ORDINALS.map((w, i) => [w, i + 1] as const),
  ...TENS.map((w, i) => [w.replace(/y$/, 'ieth'), (i + 2) * 10] as const),
]);
/** Powers of ten, so "3.3 million" becomes 3.3e6 without floating point drift. */
const EXPONENT = new Map<string, number>([
  ['hundred', 2], ['thousand', 3], ['lakh', 5], ['million', 6], ['crore', 7], ['billion', 9], ['trillion', 12],
  ['k', 3], ['m', 6], ['mm', 6], ['mn', 6], ['mio', 6], ['b', 9], ['bn', 9], ['t', 12], ['tn', 12], ['trn', 12],
]);
const BIG = 'hundred|thousand|lakh|million|crore|billion|trillion|dozen';
const LETTER_SUFFIX = 'k|mm|mn|mio|m|bn|b|trn|tn|t';
const SMALL_ALT = [...SMALL.keys()].sort((a, b) => b.length - a.length).join('|');
const WORD = `(?:${SMALL_ALT}|${BIG})`;
const MULTIPLIER = `(?:[\\s-]?fold(?![a-z])|\\s+times(?![a-z])|\\s?[x×](?![a-z]))`;

// A hyphen after a letter, digit, % or bracket joins a range or a compound; it is not a minus sign.
const SIGN = `(?:(?<![\\p{L}\\p{N}%)])[-+]|(?<![a-z])(?:minus|negative)\\s+)?`;
const DIGITS = `(?:\\p{N}+(?:[.,'’:/⁄_]\\p{N}+)*|\\.\\p{N}+)`;
const NUMERIC = `${SIGN}(?:[$€£¥₹]\\s?[-+]?\\s?)?${DIGITS}(?:e[-+]?\\d+)?`
  + `(?:(?:[\\s-]+(?:${BIG})s?(?![a-z]))+|\\s?(?:${LETTER_SUFFIX})(?![\\p{L}\\p{N}&]))?${MULTIPLIER}?`;
const SPELLED = `(?<![a-z])(?:(?:minus|negative)\\s+)?(?:an?\\s+(?=${BIG}))?${WORD}`
  + `(?:(?:[\\s-]+|(?<=${BIG})\\s+and\\s+)${WORD}(?![a-z]))*(?:\\s+point(?:\\s+${WORD})+)?(?:${MULTIPLIER}|(?![a-z]))`;
const VAGUE = [
  '(?:half|halves|halv(?:e|ed|es|ing))',
  '(?:doubl|tripl|trebl|quadrupl|quintupl)(?:e|ed|es|ing|y)',
  'twice', 'thrice',
  '(?:dozen|hundred|thousand|lakh|million|crore|billion|trillion|ten)s',
  '(?:twent|thirt|fort|fift|sixt|sevent|eight|ninet)ies',
  '(?:thirds|fourths|fifths|sixths|sevenths|eighths|ninths|tenths|hundredths|thousandths)',
  `(?:an?|one|${WORD})[\\s-]+(?:quarters?|third|fourth|fifth|tenth)\\s+of`,
  `${WORD}[\\s-]quarters?`,
].join('|');
const TOKEN = new RegExp(`(?<![a-z])(?:${VAGUE})(?![a-z])|${NUMERIC}|${SPELLED}`, 'giu');

function clean(text: string): string {
  return text
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
    // Non-breaking and thin spaces between digits are thousands separators; NFKC would turn them into plain spaces.
    .replace(/(\p{N})[\u00a0\u2007\u2009\u202f](?=\p{N})/gu, '$1_')
    .normalize('NFKC')
    .replace(/[\u2010-\u2013\u2212]/g, '-');
}

/** Every quantity in the text, as written. "one" and "first" on their own are ordinary words, not claims. */
export function extractNumbers(text: string): string[] {
  const s = clean(text).replace(/third[\s-]part(?:y|ies)/gi, ' ');
  const out: string[] = [];
  for (const m of s.matchAll(TOKEN)) {
    const token = m[0].trim();
    if (/^(?:one|first)$/i.test(token) && !/^\s*(?:%|per\s?cent)/i.test(s.slice(m.index + m[0].length))) continue;
    out.push(token);
  }
  return out;
}

const canonical = (n: number) => String(Object.is(n, -0) ? 0 : n);

function parseDigits(raw: string): string | null {
  const strip = (x: string) => x.replace(/[,'’_]/g, '');
  if (/^\d*\.?\d+$/.test(raw)) return raw;
  if (/^\d{1,3}(?:([,'’_])\d{3})(?:\1\d{3})*(?:\.\d+)?$/.test(raw)) return strip(raw);
  if (/^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?$/.test(raw)) return strip(raw);
  if (/^\d+,\d+$/.test(raw)) return raw.replace(',', '.');
  return null;
}

function parseWords(words: string[]): number | null {
  let total = 0;
  let group: number | null = null;
  let last = Infinity;
  for (const w of words) {
    const small = SMALL.get(w);
    if (small !== undefined) {
      if (group === null) group = small;
      else if ((group % 100 === 0 && group > 0) || (group % 10 === 0 && group % 100 >= 20 && small > 0 && small < 10)) group += small;
      else return null;
    } else if (w === 'dozen') {
      group = (group ?? 1) * 12;
    } else {
      const exp = EXPONENT.get(w);
      if (exp === undefined) return null;
      if (exp === 2) group = (group ?? 1) * 100;
      else {
        if (exp >= last) return null;
        total += (group ?? 1) * 10 ** exp;
        group = null;
        last = exp;
      }
    }
  }
  return total + (group ?? 0);
}

/** Canonical decimal string ("1,200.50" -> "1200.5", "3M" -> "3000000"), or the token itself when it has no exact value. */
export function normalizeNumberString(s: string): string {
  const raw = clean(s).trim().toLowerCase();
  const opaque = `~${raw}`;
  if (new RegExp(`(?:${MULTIPLIER})$`, 'iu').test(raw) || /\spoint\s/.test(raw)) return opaque;

  const negative = /^(?:[$€£¥₹]?-|minus\s|negative\s)/.test(raw);
  const body = raw.replace(/^(?:minus|negative)\s+/, '').replace(/^[-+$€£¥₹\s]+/, '').replace(/\s*(?:%|per\s?cent|(?<=\d)(?:st|nd|rd|th))$/, '');
  const digits = /^([\d.,'’:/⁄_]*\d)(?:e([-+]?\d+))?[\s-]*([a-z\s-]*)$/.exec(body);
  let value: number | null;
  if (digits) {
    const base = parseDigits(digits[1]);
    if (base === null) return opaque;
    let exp = Number(digits[2] ?? 0);
    let factor = 1;
    for (const w of digits[3].split(/[\s-]+/).filter(Boolean)) {
      const word = w.replace(/^(\w{4,})s$/, '$1');
      const e = EXPONENT.get(word);
      if (word === 'dozen') factor *= 12;
      else if (e === undefined) return opaque;
      else exp += e;
    }
    value = Number(`${base}e${exp}`) * factor;
  } else {
    const words = body.replace(/^an?\s+/, '').split(/[\s-]+/).filter((w) => w && w !== 'and');
    value = words.length ? parseWords(words) : null;
  }
  if (value === null || !Number.isFinite(value)) return opaque;
  return canonical(negative ? -value : value);
}

export function allowedNumberSet(numbers: number[]): Set<string> {
  return new Set(numbers.filter(Number.isFinite).map(canonical));
}

/** true when every quantity in the text equals an allowed number exactly: same value, same sign, no rounding. */
export function validateLlmNumbers(text: string, allowed: Set<string>): boolean {
  return extractNumbers(text).every((n) => allowed.has(normalizeNumberString(n)));
}
