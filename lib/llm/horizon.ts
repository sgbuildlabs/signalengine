import type { HorizonDays } from '@/lib/types/contracts';

const WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, couple: 2, three: 3, few: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
  eighteen: 18, thirty: 30, sixty: 60, ninety: 90,
};
const COUNT = `(?:\\d{1,3}|(?:a\\s+)?(?:couple(?:\\s+of)?|few)|${Object.keys(WORDS).filter((w) => w !== 'couple' && w !== 'few').join('|')})`;
const LEAD = `(?:(?:over|in|within|for|during|across|through|by|until|to)\\s+)?(?:the\\s+)?(?:(?:next|coming|last|past|following|previous)\\s+)?`;
const TAIL = `(?:\\s+(?:horizon|window|view|outlook|ahead|out|time|from now|ago))?`;
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|march|april|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day(?!\\.)';
const YEAR = `(?:\\s*(?:20\\d{2}|['’]?\\d{2}))?`;

const COUNTED = new RegExp(`(?<![\\p{L}\\p{N}])${LEAD}(${COUNT})[\\s-]*(day|week|wk|month|mth|quarter|qtr|year|yr)s?(?![\\p{L}\\p{N}])${TAIL}`, 'giu');
/** "90d", "6mo" and, only behind a time word, "6m": on its own "3M" is a company. */
const SHORT = new RegExp(`(?<![\\p{L}\\p{N}])(?:${LEAD}(\\d{1,3})\\s?(d|w|mo|mos|y)|(?:over|within|next|last|past|make it|it)\\s+(?:the\\s+)?(?:next\\s+)?(\\d{1,2})\\s?(m))(?![\\p{L}\\p{N}&])`, 'gu');
const RELATIVE = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:over|in|within|for|during|across|by|until|since|before|from|on|at)\\s+)?(?:the\\s+)?(?:end of\\s+)?(?:the\\s+)?(next|this|last|coming|current|past|previous)\\s+(?:fiscal\\s+|calendar\\s+)?(week|month|quarter|year|half|${DAY})(?:'s)?(?![\\p{L}\\p{N}])`, 'giu');
const PERIOD = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:over|in|within|for|during|by|until|since|before|after)\\s+)?(?:early\\s+|late\\s+)?(q[1-4]|h[12]|fy)${YEAR}(?![\\p{L}\\p{N}])`, 'giu');
const LONG = /(?<![\p{L}])(?:(?:over|in|for)\s+)?(?:the\s+)?(?:long(?:er)?[\s-](?:term|run|view)|(?:by\s+)?(?:the\s+)?(?:year[\s-]?end|end of (?:the\s+)?year|eoy)|half[\s-](?:a[\s-])?year)(?![\p{L}])/giu;
const NEAR = /(?<![\p{L}])(?:(?:over|in|for)\s+)?(?:the\s+)?(?:(?:short|near)(?:er)?[\s-]term|(?:by\s+)?(?:the\s+)?(?:month[\s-]?end|end of (?:the\s+)?month))(?![\p{L}])/giu;
const DATES = [
  new RegExp(`(?<![\\p{L}\\p{N}])(?:in|by|before|since|until|from|on|after|early|late)\\s+(?:the\\s+)?(?:(?:early|late|mid)[\\s-]+)?(?:\\d{1,2}(?:st|nd|rd|th)?\\s+)?${MONTH}(?:\\s+\\d{1,4}(?:st|nd|rd|th)?)?(?![\\p{L}\\p{N}])`, 'giu'),
  new RegExp(`(?<![\\p{L}\\p{N}])(?:on\\s+|by\\s+|before\\s+)?(?<!(?:black|cyber|ruby)\\s)${DAY}(?:\\s+(?:morning|afternoon))?(?![\\p{L}\\p{N}])`, 'giu'),
  /(?<![\p{L}\p{N}])(?:(?:by|for|since|until|before)\s+)?(?:today|tomorrow|tmrw|yesterday|tonight|this (?:morning|afternoon|evening))(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])(?:in|by|for|during|since)\s+20\d{2}(?![\p{L}\p{N}])/giu,
];

const UNIT_DAYS: Record<string, number> = { d: 1, day: 1, w: 7, week: 7, wk: 7, m: 30, mo: 30, mos: 30, month: 30, mth: 30, quarter: 90, qtr: 90, y: 365, year: 365, yr: 365 };
const PERIOD_DAYS: Record<string, HorizonDays> = { month: 30, quarter: 90, half: 180, year: 180 };

const snap = (days: number): HorizonDays => (days <= 45 ? 30 : days <= 135 ? 90 : 180);
function count(raw: string): number {
  const s = raw.toLowerCase().replace(/\s+of$/, '').replace(/^a\s+/, '');
  return WORDS[s] ?? Number(s);
}

/** The planning window named in the text, snapped to 30, 90 or 180 days. "Next week" is a meeting date, not a window. */
export function parseHorizon(text: string): HorizonDays | null {
  for (const m of text.matchAll(COUNTED)) {
    const days = count(m[1]) * UNIT_DAYS[m[2].toLowerCase()];
    if (days > 0) return snap(days);
  }
  for (const m of text.matchAll(SHORT)) {
    const days = Number(m[1] ?? m[3]) * UNIT_DAYS[(m[2] ?? m[4]).toLowerCase()];
    if (days > 0) return snap(days);
  }
  if (text.match(LONG)) return 180;
  if (text.match(NEAR)) return 30;
  for (const m of text.matchAll(RELATIVE)) {
    const days = PERIOD_DAYS[m[2].toLowerCase()];
    if (days) return days;
  }
  for (const m of text.matchAll(PERIOD)) return /^q/i.test(m[1]) ? 90 : 180;
  return null;
}

/** Replaces every time phrase with a comma, so what stood on either side of it is not read as one name. */
export function stripTime(text: string): string {
  return [COUNTED, SHORT, LONG, NEAR, RELATIVE, PERIOD, ...DATES].reduce((t, re) => t.replace(re, ' , '), text);
}
