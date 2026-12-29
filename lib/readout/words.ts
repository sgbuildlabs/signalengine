/** Small wording helpers shared by the files that write a brief. American dates, exact amounts, no jargon. */
export const DAY = 86_400_000;
const usDate = (iso: string | number, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
export const day = (iso: string) => usDate(iso, { day: 'numeric', month: 'short', year: 'numeric' });
export const monthYear = (iso: string) => usDate(iso, { month: 'long', year: 'numeric' });
export const shortDay = (iso: string | number) => usDate(iso, { day: 'numeric', month: 'long' });
export const pct = (v: number) => { const a = Math.abs(v); return `${a >= 10 ? Math.round(a) : Number(a.toFixed(1))}%`; };
export const signed = (v: number) => v >= 1000 ? 'more than 10 times' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${pct(v)}`;
/** Three digits, or four for $112.7B, so that the percentage next to two amounts can be worked out from them. */
export const money = (n: number, currency = 'USD', more = 0) => new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumSignificantDigits: (Math.floor(Math.log10(Math.abs(n) || 1)) % 3 === 2 ? 4 : 3) + more }).format(n);
/** Two amounts next to each other, with as many digits as it takes to tell them apart. */
export const moneyPair = (a: number, b: number, currency = 'USD'): [string, string] => { const more = [0, 1, 2, 3].find((d) => money(a, currency, d) !== money(b, currency, d)) ?? 0; return [money(a, currency, more), money(b, currency, more)]; };
/** Mid-sentence, but "US rules" keeps its capitals. */
export const midSentence = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
export const possessive = (name: string) => /['’]s$/i.test(name) ? name : `${name}${/s$/i.test(name) ? '’' : '’s'}`;
/** Growth from a small base makes silly percentages. */
export const rise = (v: number) => (v >= 900 ? 'rose to more than 10 times as much' : v >= 300 ? `rose to about ${Math.round(v / 100 + 1)} times as much` : v >= 200 ? 'more than tripled' : v >= 100 ? 'more than doubled' : `rose ${pct(v)}`);
/** All but nothing is not all. */
export const share = (v: number) => (Math.abs(v) >= 99.5 && Math.abs(v) < 100 ? 'more than 99%' : pct(v));
export const grew = (v: number) => (Math.abs(v) < 0.5 ? 'was flat' : `${v < 0 ? 'fell' : 'grew'} ${pct(v)}`);
/** "a, b and c" */
export const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
export const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
