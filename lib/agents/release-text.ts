import type { Said } from '@/lib/types/contracts';
import { clean, DANGLING, itemSentences, MAX_QUOTE, MAX_SAID, sentences } from './filing-text';

/**
 * Reads what a company said about its own results. Every sentence is checked against the income statement in the same
 * release, because "revenue increased 7%" is just as often about one division as about the company.
 */

// ---------- Numbers ----------
const UP = 'growth of|up|increas(?:ed|e|ing)(?: by| of)?|grew(?: by)?|rose(?: by)?|higher by|gain(?:ed)? of';
const DOWN = 'down|decreas(?:ed|e|ing)(?: by| of)?|declin(?:ed|e|ing)(?: by| of)?|fell(?: by)?|lower by|dropp?ed(?: by)?';
const MOVED = /increas|decreas|grew|growth|grow\b|\bup\b|\bdown\b|higher|lower|\brose\b|\bfell\b|declin/i;
const PERCENT = '(\\d{1,3}(?:\\.\\d+)?)\\s?(?:%|percent)';
const CHANGE = new RegExp(`\\b(?:(${UP})|(${DOWN}))\\s*(?:approximately |about |an? [a-z]+ )?(?:[$€£][\\d,.]+ (?:billion|million),? (?:or|and) )?${PERCENT}|${PERCENT}\\s+(?:year.over.year\\s+)?(?:(growth|increase|higher)|(decline|decrease|lower))`, 'gi');
const SEQUENTIAL = /sequential|(?:prior|previous|preceding|linked|last) quarter(?! last year)|from (?:the )?(?:Q[1-4]|(?:first|second|third|fourth) quarter)(?! (?:of )?(?:fiscal )?(?:20\d\d|last year|a year))|quarter.over.quarter|\bQ\/Q\b|\bQoQ\b/i;
const YEARLY = /year.over.year|year.on.year|\bYoY\b|\bY\/Y\b|year ago|year earlier|(?:prior|previous|last|preceding).year|same (?:period|quarter)|(?:from|with|than|over|in) (?:the )?(?:(?:first|second|third|fourth|\w+ember) quarter|Q[1-4]) (?:of )?(?:fiscal )?(?:20\d\d|last year)/i;
/** Where the sentence stops being about sales. */
const NEXT_SUBJECT = /;|\bwhile\b|,? and (?:[\w-]+ ){0,3}(?:income|earnings|profit|EPS|margin|loss|expenses?|cash flow)\b/i;
/** A second percentage on another basis: "7% organic", "5% in local currency", "7.0 percent on a comparable basis". */
const TAGGED = /^\s*(?:(?:in|on an?|at) )?\(?(?:constant|local|organic|comparable|pro forma|underlying|like-for-like|currency|cc\b|operational|F\/X|FX)/i;
interface Change { change: number | null; yearly: boolean; /** Decimals given, which say how closely it can be checked. */ decimals: number }
function changeOf(sentence: string): Change {
  const main = sentence.split(NEXT_SUBJECT)[0];
  // "5% sequentially, driven by 7% growth in Europe": after the cause, the percentages are those of parts.
  const cause = REASON.exec(main)?.index;
  const clause = cause ? main.slice(0, cause) : main;
  const found = [...clause.matchAll(CHANGE)].map((m, i, all) => {
    const after = clause.slice(m.index + m[0].length, all[i + 1]?.index);
    // The second figure of "up 9.3% (up 8.6% in constant currency)" is not the reported one.
    const adjusted = i > 0 && TAGGED.test(after);
    const size = m[3] ?? m[4];
    return { change: m[2] || m[6] ? -Number(size) : Number(size), decimals: size.split('.')[1]?.length ?? 0, yearly: YEARLY.test(m[0] + after.slice(0, 60)), sequential: SEQUENTIAL.test(after), adjusted };
  }).filter((f) => !f.adjusted);
  const stated = found.find((f) => f.yearly) ?? found.find((f) => !f.sequential) ?? { change: null, yearly: false, decimals: 0 };
  return { change: stated.change, yearly: stated.yearly, decimals: stated.decimals };
}

/** "decreased $50 million to $1.6 billion": the size of the change is not the size of sales. */
const AMOUNT = /(?<!(?:creased|rose|fell|grew|declined|increase of|decrease of|decline of|up|down)(?: by)? )[$€£]\s?(\d[\d,]*(?:\.\d+)?)\s*([Bb]illion|[Mm]illion|bn|mm|B|M)\b/g;
const amountsOf = (s: string) => [...s.matchAll(AMOUNT)].map((m) => {
  const unit = /^b/i.test(m[2]) ? 1e9 : 1e6;
  return { index: m.index, value: Number(m[1].replace(/,/g, '')) * unit, step: unit * 10 ** -(m[1].split('.')[1]?.length ?? 0) };
});
export const amountIn = (quote: string): number | null => amountsOf(quote)[0]?.value ?? null;

// ---------- The income statement in the release ----------
interface Row { now: number; before: number }
interface Statement { sales: Row; /** Net sales, where fees and interest come on top. */ net: Row | null; /** What one unit in the table is worth. */ unit: number; profit: Row | null; gross: Row | null; overheads: Row | null; costs: Row | null; /** A one-time gain above the profit line. */ gain?: { label: string; value: number } | null }
const CELL = /\(?-?\s?[$€£]?\s?\(?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\)?(?:\s?\)?\s?(?:%|ppts?|bps?|pts?))?|[—–](?=\s|$)|\bn\/?\.?[ma]\b\.?/gi;
/** The figures right after a row label, in their columns. A percentage is null, a dash is nothing. */
function cellsAfter(text: string, from: number): Array<number | null> {
  // A lone hyphen is a dash.
  const all = /^(?:[^\p{L}]|\b(?:nm|n\/m|n\/a|n\.m\.)(?=\s)|(?<=\d\s?)(?:ppts?|bps?|pts?)\b){0,200}/iu.exec(text.slice(from, from + 600).replace(/(\s)-(?=\s)/g, '$1—').replace(/^(?:\s*\((?:[a-z]|\d|loss|GAAP)\))+/i, ''))![0];
  // Where every cell has a line of its own, the row runs on. Elsewhere the next line is another row.
  const first = all.split('\n')[0];
  const cells = ((first.match(CELL)?.length ?? 0) >= 2 ? first : all).match(CELL) ?? [];
  const size = (c: string) => Number(c.replace(/[^\d.]/g, '')) || 0;
  const large = Math.max(...cells.map(size));
  // An unmarked percent column: 12 among 22,855 and 20,432.
  return cells.map((c) => (/^[—–n]/i.test(c) ? 0 : /[%a-z]/i.test(c) || (large >= 1000 && size(c) <= 150 && size(c) < large / 20) ? null : size(c) * (/[(-]/.test(c) ? -1 : 1)));
}
/** Which two columns are this quarter and the same one a year ago. Most tables run newest first and quarter before year to date. */
function columns(all: Array<number | null>, oldestFirst: boolean, shares = false): [number, number] | null {
  const kept = all.flatMap((n, i) => (n === null ? [] : [i]));
  const cells = kept.map((i) => all[i]!);
  // "12,139 13 % 45,903 15 %": this quarter and this year, and nothing to compare them with.
  if (cells.length < 2 || (cells.length === 2 && kept[1] - kept[0] > 1 && !shares)) return null;
  const pick = (now: number, before: number): [number, number] => [kept[now], kept[before]];
  // Two or three divisions and their sum, side by side: no column holds last year.
  if (cells.length >= 4 && cells[0] > cells[2] && Math.abs(cells[0] + cells[1] + cells[2] - cells[3]) <= 1.01) return null;
  if (cells.length === 3 && Math.abs((cells[0] + cells[1]) / cells[2] - 1) < 0.04) return null;
  const difference = cells.length > 2 && Math.abs(Math.abs(cells[0] - cells[1]) - Math.abs(cells[2])) <= 1.01;
  // Banks list five quarters in a row. A year to date would be larger than its quarter.
  if (cells.length === 5 && !oldestFirst && cells[3] < cells[0] * 1.4 && cells[4] < cells[0] * 1.4) return pick(0, 4);
  // Quarter, the quarter before, the quarter a year ago, and then perhaps the year to date.
  if ((cells.length === 3 || cells.length === 5) && !difference && !oldestFirst) return pick(0, 2);
  // Nine months first, then the quarter.
  const at = cells.length >= 4 && !difference && cells[2] > 0 && cells[2] < cells[0] * 0.8 ? 2 : 0;
  return oldestFirst ? pick(at + 1, at) : pick(at, at + 1);
}
const STATEMENT = /statements? of (?:consolidated )?(?:comprehensive |current )?(?:income|operations|earnings|loss|results of operations)|(?:income|results of operations|operating) statements?\b|summary of operations/gi;
const LABELS = {
  sales: [/(?:^|[\s)])Total (?:net |operating )?(?:revenues?|sales)(?: and (?:revenues|other income))?(?=[\s$\d(])/gi,
    // Some leave the sum without a name: the last row before the costs.
    /\n(?=[ \t]*\$?[ \t]?\d[\d,.]*[ \t]+\$?[ \t]?\d[^\n\p{L}]*\n\s*(?:operating )?(?:costs|expenses)\b)/giu,
    /(?:^|\n)\s*(?:Net |Operating |Consolidated )*(?:revenues?|sales)(?:, net| and revenues)?(?=[\s$\d(])/gi],
  profit: [/(?:Total )?(?:Operating (?:income|profit|earnings|loss)|(?:Income|Earnings|Profit|Loss)(?:\s?\/?\s?\((?:loss|income)\))? from operations)(?:\s?\/?\s?\((?:loss|income)\))?(?=[\s$\d(—–-])/gi],
  gross: [/Gross (?:profit|margin)(?=[\s$\d(])/gi],
  cost: [/(?:Total )?Costs? of (?:goods sold|sales|net revenues?|revenues?|products? sold)(?=[\s$\d(])/gi, /merchandise costs[^\d\n]{0,160}/gi],
  overheads: [/(?:Total )?(?:Selling(?: and administrative|,? (?:general,?|informational)? ?(?:and|&) (?:administrative|general))(?: expenses?)?|Noninterest expenses?)(?=[\s$\d(])/gi],
  costs: [/Total (?:costs? and (?:operating )?expenses|operating (?:costs? and )?expenses|expenses|operating expense)(?=[\s$\d(])/gi],
};
const filled = (cells: Array<number | null>) => cells.filter((c) => c !== null);
/** "Gain on the sale of a plant" above the operating profit: money that comes once. Counts only in a row with a cell for every column of the sales row: else nobody can tell which year it is from. */
function gainIn(body: string, sales: Found): Statement['gain'] {
  const end = LABELS.profit[0].exec(body)?.index ?? 0;
  LABELS.profit[0].lastIndex = 0;
  const above = body.slice(0, end);
  for (const m of above.matchAll(/(?:^|\n)\s*((?:Net )?Gains? (?:on|from) (?:(?! - )[^\n\d$(—–]){3,70})(?=[\s$\d(—–-])/gi)) {
    if (/loss/i.test(m[1])) continue;
    const cells = filled(cellsAfter(above, m.index + m[0].length));
    const now = cells[filled(sales.cells.slice(0, sales.at[0])).length];
    if (cells.length === filled(sales.cells).length && now) return { label: m[1].replace(/[\s,$—–-]+$/, ''), value: Math.abs(now) };
  }
  return null;
}
/** Two years next to each other in the column titles. */
const YEARS = /\b(20\d\d)\b[^\d]{0,14}\b(20\d\d)\b/g;
type Found = { row: Row; at: [number, number]; cells: Array<number | null> };
function rowOf(body: string, labels: RegExp[], oldestFirst: boolean, at?: [number, number]): Found | null {
  for (const label of labels) for (const m of body.matchAll(label)) {
    const from = m.index + m[0].length;
    // Under a heading "Revenues:", a line "Sales" is one kind of them.
    if (/\b(?:revenues:?|sales:)\s*$/i.test(body.slice(Math.max(0, m.index - 30), m.index)) && !/total/i.test(m[0])) continue;
    const cells = cellsAfter(body, from);
    const place = at ?? columns(cells, oldestFirst, /^[^\p{L}]*?\b100(?:\.0+)?\s?%/u.test(body.slice(from, from + 60)));
    const [now, before] = place ? [cells[place[0]], cells[place[1]]] : [];
    if (place && typeof now === 'number' && typeof before === 'number') return { row: { now, before }, at: place, cells };
  }
  return null;
}
/** What one unit is worth: the first word on it counts, as share counts often come in another one. */
const inUnits = (near: string, size: number) => {
  const word = /(?:\bin|\bof|\()\s*(?:US |U\.S\. )?(?:dollars in )?\$?\s*(thousand|million|billion)s?|\$\s?000|\(000/i.exec(near);
  return size > 1_500_000 ? 1e3 : !word ? 1e6 : /^m/i.test(word[1] ?? '') ? 1e6 : /^b/i.test(word[1] ?? '') ? 1e9 : 1e3;
};
const believable = (row: Row) => row.now > 0 && row.before > row.now / 4 && row.before < row.now * 4;
export function statementOf(text: string): Statement | null {
  const refused = new Set<number>();
  for (const heading of [...text.matchAll(STATEMENT), ...text.matchAll(/consolidated (?:operating |financial )?results/gi)]) {
    const body = text.slice(heading.index, heading.index + 7_000);
    // A mention in running text, not a table.
    if ((body.slice(0, 2_500).match(/\d,\d{3}/g)?.length ?? 0) < 6) continue;
    const years = body.matchAll(YEARS).next().value;
    const oldestFirst = !!years && Number(years[1]) < Number(years[2]);
    // Deere sells machines and finances them, and only a bare "Total" holds both.
    const sales = rowOf(body, [...(/\n\s*net sales and revenues\s*\n/i.test(body) ? [/\n\s*Total(?=\s[$\d])/gi] : []), ...LABELS.sales], oldestFirst);
    if (!sales || !believable(sales.row)) continue;
    const like = (labels: RegExp[]) => rowOf(body, labels, oldestFirst, sales.at)?.row ?? null;
    const profit = like(LABELS.profit);
    // More profit than sales: the two rows are from different tables.
    if (profit && profit.now > sales.row.now) { refused.add(sales.row.now); continue; }
    const cost = like(LABELS.cost);
    const net = like([/(?:^|\n)\s*(?:Total )?net sales(?=[\s$\d(])/gi]);
    return {
      sales: sales.row, net: net && net.now > sales.row.now * 0.85 ? net : null, unit: inUnits(text.slice(heading.index, heading.index + 700) + text.slice(Math.max(0, heading.index - 200), heading.index), sales.row.now),
      profit, gain: gainIn(body, sales), overheads: like(LABELS.overheads), costs: like(LABELS.costs),
      gross: like(LABELS.gross) ?? (cost && { now: sales.row.now - Math.abs(cost.now), before: sales.row.before - Math.abs(cost.before) }),
    };
  }
  // General Electric shows its totals in a table of its own.
  for (const m of text.matchAll(/(?:^|\n)\s*(?:Total|Consolidated) (?:net |operating )?(?:revenues?|sales)(?: \(GAAP\))?(?=\s*[$\d])/gi)) {
    const above = [...text.slice(Math.max(0, m.index - 1_500), m.index).matchAll(YEARS)].at(-1);
    const row = rowOf(text.slice(m.index, m.index + 400), [new RegExp(m[0].trim().replace(/[()]/g, '\\$&'), 'gi')], !!above && Number(above[1]) < Number(above[2]))?.row;
    if (row && believable(row) && row.now >= 100 && !refused.has(row.now)) return { sales: row, net: null, unit: inUnits(text.slice(Math.max(0, m.index - 3_000), m.index), row.now), profit: null, gross: null, overheads: null, costs: null };
  }
  return null;
}

/** 'no': the figures in the sentence are not those of the row. null: it gives none. */
type Verdict = { by: 'amount' | 'percent' } | 'no' | null;
function compare(s: string, row: Row, unit: number): Verdict {
  const amount = amountsOf(s)[0];
  if (amount) return Math.abs(Math.abs(row.now) * unit - amount.value) <= amount.step * 0.56 ? { by: 'amount' } : 'no';
  const { change, decimals } = changeOf(s);
  if (change === null) return null;
  return row.before > 0 && Math.abs((row.now / row.before - 1) * 100 - change) <= 0.56 * 10 ** -decimals ? { by: 'percent' } : 'no';
}
function compareMargin(s: string, part: Row, whole: Row): Verdict {
  // After "from" or "compared with" stands the margin of a year ago. Another unit can have had then what the company has now.
  const shares = [...s.matchAll(/(\d{1,2}(?:\.\d+)?)\s?(?:%|percent)/g)].filter((m) => !/\b(?:from|versus|vs\.?|against|compared (?:to|with)) ?$/i.test(s.slice(0, m.index))).map((m) => ({ value: Number(m[1]), step: 10 ** -(m[1].split('.')[1]?.length ?? 0) }));
  if (shares.length === 0) return null;
  return shares.some((p) => Math.abs((part.now / whole.now) * 100 - p.value) <= 0.6 * p.step) ? { by: 'amount' } : 'no';
}

// ---------- The text as statements ----------
interface Line { text: string; /** A point in a list may be a phrase instead of a sentence. */ point: boolean; heading: boolean; /** The last heading or "expects:" line above it. */ under: string }
interface Unit { text: string; whole: boolean; line: Line; /** The company's own name, where a sentence opens with it. */ own: RegExp; /** Its place among all of them. */ at: number }
const BULLET = /^(?:[•●▪■◦○▸▶➤·‣]|o(?= ?\p{Lu}\p{Ll})|[–—-](?=\s*[\p{Lu}\d]))\s*/u;
const WHOLE = /[.!][”"’')]*$/;
/** Tables of figures and column titles. */
const TABLE = /^(?:[^\p{L}]*$|(?!.*\b(?:versus|vs\.?|from|with|to|than|over|in|of|for) (?:the )?Q[1-4] 20\d\d$).*\d[\d,.]*\)?\s?%?\s+[$(]?\d[\d,]*(?:\.\d+)?\)?\s?%?\s*$)/u;

/** "Second quarter revenues were $11.0 billion, down 11 percent": some leave out the full stop of a sentence that has a line to itself. */
const BARE = /^[^:.]{0,60}\b(?:revenues?|sales)\b[^:]{0,40}\b(?:was|were|increased|decreased|grew|rose|fell|declined)\b.*\d/;
function linesOf(text: string): Line[] {
  const raw = text.replace(/^\s*[\uE000-\uF8FF]\s*/gm, '•').replace(/[ \t]+(?=[•●▪■◦] ?\S)/g, '\n').replace(/\n([•●▪■◦])\n/g, '\n$1 ').split('\n').map((l) => l.trim()).filter((l) => l && !/^\d{1,3}$/.test(l) && !/^\*/.test(l));
  // Some filers break every line of a paragraph. There, a line without a full stop is a piece of a sentence.
  const broken = raw.filter((l, i) => l.length > 60 && !/[.:;!?”"]$/.test(l) && /^\p{Ll}/u.test(raw[i + 1] ?? '')).length > 15;
  const joined: string[] = [];
  for (const l of raw) {
    const last = joined.at(-1);
    const runsOn = last !== undefined && last.length < 3_000 && !/[.:;!?]$/.test(last) && !BULLET.test(l) && !TABLE.test(last)
      && (/^[\p{Ll}(,]/u.test(l) || (last.length > 40 && (DANGLING.test(last) || /,$/.test(last))) || (last.length > 60 && /^(?!20\d\d \p{Lu})[$€£\d]/u.test(l) && !TABLE.test(l)) || (broken && last.length > 90));
    if (runsOn) joined[joined.length - 1] = `${last} ${l}`;
    else joined.push(l);
  }
  let under = '';
  let titles: string[] = [];
  return joined.map((l, i) => {
    const point = BULLET.test(l) || (l.length > 60 && BARE.test(l) && !WHOLE.test(l) && !TABLE.test(l));
    const body = l.replace(BULLET, '');
    // "• Fourth Quarter 2026 Outlook:" stands over the points below it.
    const heading = (!point || (/:$/.test(l) && l.length < 80 && !MOVED.test(l))) && !TABLE.test(l) && ((/:$/.test(l) && (l.length < 120 || sentences(l).length === 1)) || (l.length < 110 && !/[.;!?]["”]?$/.test(l)));
    // "REPORTS FIRST QUARTER / FISCAL YEAR 2027 RESULTS": a title over two lines is one title.
    if (heading || (!point && /\b(?:outlook|guidance|expects?|forecast)\b/i.test(l) && l.length < 420)) under = heading && !EXPECTS.test(l) ? [...titles, l].join(' ') : l;
    titles = heading && !/\.htm/.test(l) ? [...titles, l].slice(-2) : [];
    return { text: body, // A point that is followed by another one was not cut off.
      point: point && (!broken || BULLET.test(joined[i + 1] ?? '')) && !heading, heading, under };
  });
}

/** What executives say about themselves is an opinion. Only the document's own voice is used. */
const SPOKEN = /“[^”]{40,}|^"|,[”"]\s|[a-z]\."|\b(?:said|commented|added|stated|continued|noted)\b[^.]{0,80}(?:[“"]|$)/;
/** "Comment from Jane Doe, Chief Executive Officer:" and then her words without quotation marks. */
const SPEAKER = /\b(?:comments?|message|letter|remarks) (?:from|by)\b|\bchief (?:executive|financial|operating) officer:$/i;
const BOILERPLATE = /forward-looking|non-GAAP (?:financial )?measures?|GAAP (?:financial )?measures?|uncertaint|may differ|could differ|reconcil|undue reliance|is defined as|are defined as|is calculated|calculated (?:as|by|using)|\bbelieves? (?:that )?(?:these|this|the presentation)|risk factors|conference call|webcast|refer to|\bsee (?:the|page|table|note)/i;
/** "Revenues: Net revenues grew 7%": the first word is a label. */
const LABEL = /^(?:(?:[A-Z][\w’'&,/ ]{2,45}(?::| --| [–—])|[A-Z][\w ]{3,50} (?:Overview|Highlights|Summary)|(?:Revenues?|Net sales|Sales)(?= (?:Total|Consolidated|Our) )) )(?=[\p{Lu}\d])/u;
const DATELINE = /^[A-Z][A-Za-z.,’' ]{2,50}\([A-Z][a-z]+\.? \d{1,2}, 20\d\d\)\s?[–—-]+\s?|^[A-Z][A-Za-z.,’' ]{2,50}(?:\([A-Z ]+\))?\s?(?:--?|[–—,])\s?(?:[A-Za-z]+\.? \d{1,2}, 20\d\d)?\s?(?:\([^)]{3,40}\)\s?)?(?:--?|[–—])\s?(?=[\p{Lu}])/u;
export const tidy = (s: string) => clean(s.replace(/(?<=[\p{L})%”"’\d.])\s?[*†‡¹²³⁴⁵⁶⁷⁸⁹⁰]+/gu, '').replace(/(?<=[\p{L}”"’*])\((?:\d|[a-z])\)(?:\([a-z\d]\))*/gu, '').replace(/(?<=\p{Ll}{3}|\)|%)\d(?:,\d)*(?=[\s,.;)]|$)/gu, ''))
  // "Fourth quarter 2026: revenue of...": that label says when.
  .replace(DATELINE, '').replace(LABEL, (label) => (/:/.test(label) && /quarter|year|\bFY|20\d\d|\b(?:was|were)\b/i.test(label) ? label : '')).trim();

function unitsOf(lines: Line[], name: string): Unit[] {
  const own = ownName(name);
  const units: Unit[] = [];
  let open = 0;
  for (const line of lines) {
    // A quotation can run over several paragraphs.
    const started = open > 0 && !line.point;
    // Each paragraph of a long quotation opens anew, and only the last one closes.
    open = line.heading || line.point ? 0 : Math.max(0, (/^“/.test(line.text) ? 0 : open) + (line.text.match(/“/g)?.length ?? 0) - (line.text.match(/”/g)?.length ?? 0));
    if (line.heading || started || TABLE.test(line.text) || SPEAKER.test(line.under)) continue;
    const all = sentences(line.text.replace(/\s+[*†‡]\s+/g, ' ').replace(DATELINE, ''));
    let speaking = false;
    for (const [i, raw] of all.entries()) {
      const s = tidy(raw).replace(line.point && i === all.length - 1 ? /\s*[;:,–—]$/ : /$^/, '');
      const spoken = speaking || SPOKEN.test(raw);
      speaking = /“[^”]*$/.test(raw) || (speaking && !/”/.test(raw));
      const whole = WHOLE.test(s);
      if (spoken || BOILERPLATE.test(s) || s.length < 20 || !/^[\p{Lu}\d]/u.test(s) || DANGLING.test(s) || /\b(?:reflecting|including|driven by|due to|led by)$/.test(s) || /\brespectively\b/.test(s)) { units.push({ text: '', whole: false, line, own, at: units.length }); continue; }
      // Only the last piece of a point may stop without a full stop.
      if (!whole && !(line.point && i === all.length - 1 && !/[,:;…–—-]$/.test(s))) continue;
      units.push({ text: s, whole, line, own, at: units.length });
    }
  }
  return units;
}

// ---------- What each sentence is about ----------
export const REASON = /\b(?:due (?:primarily |mainly |largely |principally )?to|driven (?:\w+ )?by|reflect(?:s|ed|ing)?|as a result of|because of|attribut(?:able|ed) (?:\w+ )?to|led by|resulting from|resulted (?:\w+ )?from|result of|fueled by|supported by|benefit(?:ed|ing) from|on (?:higher|lower|strong|stronger|improved|broad|broad-based|favorable|(?:an? )?(?:[\w-]+ )?(?:volume|price|pricing)))\b/i;
/** "The increase was primarily due to...": the reason comes in a sentence of its own. */
const FOLLOW_UP = /^(?:This|These|The) (?:[\w-]+ ){0,7}?(?:increase|decrease|decline|growth|improvement|change|difference|expansion|contraction|results?|was|were|is|reflects?)\b/i;
/** "Service revenue growth of 2.9 percent was offset by a 9.0 percent decline in equipment revenue." */
const OFFSET = /\b(?:revenues?|sales)\b.*\b(?:was|were) (?:\w+ )?offset by\b.*\b(?:revenues?|sales)\b/i;
const SALES = /\b(?:revenues?|net sales|sales|turnover)\b/i;
const PERIOD = 'Q[1-4]|FY|(?:first|second|third|fourth|[A-Z][a-z]+ember|March|June)|quarter(?:ly)?|three|months?|period|weeks|ended|fiscal|20\\d\\d|\\d{2,4}|year';
/** Every word is one of these. Word by word, because one expression over the whole text can take minutes on odd input. */
const onlyWords = (s: string, words: RegExp) => s.length <= 200 && s.split(/[\s,’'–—-]+/).every((w) => w === '' || words.test(w));
const NUMBER_WORD = '\\d[\\d.]*';
const PERIOD_WORD = 'Q[1-4]|FY\\d*|first|second|third|fourth|[a-z]+ember|march|june|quarter(?:ly)?|three|months?|period|weeks|ended|fiscal|year';
/** The words that may stand before "revenue" when it means all of it. */
const LEAD_WORD = new RegExp(`^(?:${NUMBER_WORD}|${PERIOD_WORD}|the|our|its|company|total|consolidated|worldwide|global|overall|net|reported|as|operating|GAAP|record|delivered|posted|generated|s|in|for|of|and|sales)$`, 'i');
const isCompanyLead = (s: string, own?: RegExp) => onlyWords(own ? s.replace(own, '') : s, LEAD_WORD);
/** "Example, Inc.'s revenue" is all of it. "Example Brand revenue" is not, as "Brand" stays. */
function ownName(name: string): RegExp {
  const core = name.replace(/^the /i, '').split(/,? (?=(?:Inc|Incorporated|Corp|Corporation|Company|Co|Companies|Holdings?|Group|plc|Ltd|LLC|L\.P|S\.A|N\.V)\b)/i)[0].trim();
  return core.length < 2 ? /$^/ : new RegExp(`^(?:The )?${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b(?:,? (?:Inc|Incorporated|Corp|Corporation|Company|Co|Holdings?|Group|plc|Ltd)\\b\\.?)*(?:[’']s)?(?= |$)`, 'i');
}
/** "Revenue for Theme Parks", "sales in Europe". */
const PART_AFTER = new RegExp(`^\\s+(?:for|from|in|of|at|by|within|attributable to)\\s+(?!(?:the\\s+)?(?:fiscal\\s+)?(?:${PERIOD}|[$€£]|approximately|about|nearly))`, 'i');
const PROFIT_WORD = /\b(?:income|earnings|profit|EPS|margins?|loss|cash flow|expenses?|orders|backlog)\b/i;
const LIKE_FOR_LIKE = /\b(?:comparable|same[- ]\w+(?= (?:\w+ )?(?:sales|revenues?|NOI))|identical|organic(?:ally)?|like-for-like|comp(?= sales))\b/i;
/** Results for a whole year or half, unless the sentence is about one quarter of it. */
export const isLongPeriod = (s: string) => /\bfiscal (?:year\b|20\d\d)|\b(?:full|entire|fiscal).year\b|\bannual\b|\bfor the year\b|\bFY\s?\d\d|\b(?:six|nine|twelve) months\b|\b(?:first|second) half\b|year.to.date/i.test(s) && !/\bquarter(?:ly)?\b|\bQ[1-4]\b/i.test(s);
/** "Updates Fiscal 2026 Guidance" is a headline of the release, not of a section on the year. */
const longSection = (l: Line) => isLongPeriod(l.under) && !/quarter|three months|guidance|outlook/i.test(l.under);
/** A sentence about how the guidance was met is no reason for the change itself. */
const VERSUS_PLAN = /\b(?:guidance|forecast|outlook|expectations?)\b/i;
const FUTURE = /\b(?:expects?|expected|anticipates?|will|forecast(?:s|ing)?|guidance|outlook|would|targets?)\b/i;
const SEGMENT = /\bsegments?(?:’s|'s)?\s+(?:revenues?|sales|net|operating|profit|income|results|margin|adjusted)|\bsegment\b(?!s)/i;

export interface ResultQuote {
  quote: string;
  /** Change in percent. */ change: number | null;
  /** True when the sentence itself, or the income statement next to it, says the change is on a year earlier. */ yearly: boolean;
  /** Total sales of the quarter in dollars, when the sentence gives them. */ value: number | null;
}
/** "Operating income $ 740 $ 413", trusted only when the margin printed right after it is the one these figures give. */
function statedProfit(text: string, st: Statement): { now: number; before: number } | null {
  for (const m of text.matchAll(/(?:^|\n)\s*Operating (?:income|profit)(?=\s*[$\d(])/gi)) {
    const [now, before] = cellsAfter(text, m.index + m[0].length);
    if (typeof now !== 'number' || typeof before !== 'number' || now <= 0 || before <= 0) continue;
    const near = text.slice(m.index, m.index + 300);
    if ([[now, st.sales.now], [before, st.sales.before]].every(([p, s]) => near.includes(`${((p / s) * 100).toFixed(1)}`))) return { now: now * st.unit, before: before * st.unit };
  }
  return null;
}
const REGION_NAME = /^(?:Americas|North America|Latin America|Europe|EMEA|Asia[\w ]*|Greater China|China[\w ]*|International|United States|U\.S\.|Japan|Canada|Rest of World)\b/;
/** "Americas net revenue decreased 16%": the region that lost most, where no sentence sums them up. */
function fallingRegion(units: Unit[]): string | null {
  const falls = units.flatMap((u) => {
    const m = REGION_NAME.test(u.text) && !/^[^\d]*\b(?:channel|foodservice|wholesale|retail|digital|products?|services?)\b[^\d]*\d/i.test(u.text) && u.text.length <= MAX_SAID && !longSection(u.line) ? /^.{0,40}?\b(?:net )?(?:revenues?|sales) (?:decreased|declined|fell|(?:were|was) down)(?: by)? (\d+(?:\.\d+)?)\s?%/i.exec(u.text) : null;
    return m ? [{ text: u.text, by: Number(m[1]) }] : [];
  });
  return falls.sort((a, b) => b.by - a.by)[0]?.text ?? null;
}
/** Some closures are announced with the results and never get a filing of their own. The company itself has to say that it will, and not what it might do or how such costs are counted. */
const LEAVES = /\b(?:we|it|company|board|management|inc\.?|corp\.?)\b[^.;]{0,60}?\b(?:(?:plans?|intends?|decided|expects?|(?:announced|made|approved) (?:its|the|a|our) (?:decision|plans?)) to|will|is|are|has begun|began) (?:exit|discontinu|wind(?:ing)? down|clos|ceas)\w*\b[^.;]*?\b(?:categor|business|stores?\b|facilit|plants?\b|factor|operations|brands?\b|markets?\b|restaurants|offices|warehouses|production)/i;
const NOT_DECIDED = /\b(?:such as|may|might|could|would|if|typically|generally|from time to time|non-GAAP|adjustments?|unpredictable|acquisitions?|transaction|merger|holidays?|Thanksgiving|Christmas)\b/i;
const leaving = (units: Unit[]) => units.find((u) => u.text.length <= MAX_SAID && !NOT_DECIDED.test(u.text) && LEAVES.test(u.text.replace(u.own, 'It')))?.text ?? null;
export interface Release { sales: ResultQuote | null; said: Said[]; /** From the income statement, in full amounts. */ statement: { sales: number; /** The same quarter a year ago. */ prior?: number | null; profit: number | null; /** Operating profit from a table of its own, where the statement has no such line. */ stated: { now: number; before: number } | null; gain: { label: string; value: number } | null } | null }

/** Some releases come without an income statement. Then the first total they give stands in for its top line. */
function headlineOf(units: Unit[]): Statement | null {
  const totals = units.slice(0, 80).flatMap((u) => {
    const m = SALES.exec(u.text);
    if (!m || isLongPeriod(u.text) || FUTURE.test(u.text) || SEGMENT.test(u.line.under) || longSection(u.line)) return [];
    const lead = u.text.slice(0, m.index);
    const tail = u.text.slice(m.index + m[0].length);
    const named = /\b(?:total|consolidated|worldwide)\b[\w\s-]{0,30}$/i.test(lead);
    if (!(named || isCompanyLead(lead, u.own)) || PART_AFTER.test(tail) || NOT_REPORTED.test(lead)) return [];
    const now = amountsOf(tail.split(NEXT_SUBJECT)[0])[0]?.value;
    const { change } = changeOf(tail);
    return now ? [{ named, now, before: change === null ? NaN : now / (1 + change / 100) }] : [];
  });
  const total = totals.find((t) => t.named) ?? totals[0];
  return total ? { sales: total, net: null, unit: 1, profit: null, gross: null, overheads: null, costs: null } : null;
}

/** "Revenue increased 3% compared to the second quarter of 2026", said about the third: that is the quarter before, although a year stands next to it. */
const ORDER = ['first', 'second', 'third', 'fourth'];
function aboutQuarter(text: string): (s: string) => boolean {
  const m = /\b(first|second|third|fourth)[- ]quarter|\bQ([1-4])\b|\b([1-4])Q/i.exec(text.slice(0, 4_000));
  const own = m && (m[1]?.toLowerCase() ?? ORDER[Number(m[2] ?? m[3]) - 1]);
  return (s) => {
    const other = /\b(?:compared (?:to|with)|versus|vs\.?|from|over|than) (?:the )?(first|second|third|fourth)[- ]quarter/i.exec(s)?.[1].toLowerCase();
    return !own || !other || other === own;
  };
}

/** How a statement stands to the company's total sales. */
function salesVerdict(u: Unit, st: Statement | null): Verdict {
  const m = SALES.exec(u.text);
  if (!m || m.index > 130 || isLongPeriod(u.text) || FUTURE.test(u.text)) return null;
  const tail = u.text.slice(m.index + m[0].length);
  const lead = u.text.slice(0, m.index);
  if (LIKE_FOR_LIKE.test(lead) || /\b(?:excluding|adjusted)\b/i.test(lead)) return null;
  if (!st) return null;
  // The first amount after the word, unless it opens with one: "Revenue of $24.2 billion".
  const checks = [st.sales, st.net].flatMap((row) => (row ? [compare(tail.split(NEXT_SUBJECT)[0], row, st.unit)] : []));
  const verdict = checks.find((v) => v && v !== 'no') ?? checks[0];
  if (verdict === null || verdict === 'no') return verdict;
  if (/\b(?:segment|subscription|brand|product|service|cloud|domestic|international|digital)\b/i.test(lead.slice(-40))) return 'no';
  if (verdict.by === 'amount') return verdict;
  // A percentage alone fits a division by chance, so nothing may hint at one.
  return isCompanyLead(lead, u.own) && !PART_AFTER.test(tail) && !SEGMENT.test(u.line.under) && !longSection(u.line) ? verdict : null;
}

/** The sentence with the one after it, when only that gives the reason. null: no reason given. */
function withReason(u: Unit, units: Unit[], from: number): string | null {
  const text = u.text;
  const cause = REASON.exec(text.slice(from));
  if (cause) return text.length <= MAX_SAID && !VERSUS_PLAN.test(text) ? text : null;
  const next = units[u.at + 1];
  if (!u.whole || !next?.text || next.line !== u.line || !next.whole || !((FOLLOW_UP.test(next.text) && REASON.test(next.text)) || OFFSET.test(next.text)) || VERSUS_PLAN.test(next.text)) return null;
  const both = `${text} ${next.text}`;
  return both.length <= MAX_SAID ? both : null;
}

const best = (found: Array<{ text: string; whole: boolean }>) => (found.find((f) => f.whole) ?? found[0])?.text ?? null;

/** "In Q3, revenue growth was driven by subscriptions": no figure to check, so it must stand near the top and name the quarter and nothing else. */
const PLAIN_REASON = /^In (?:Q[1-4]|the (?:first|second|third|fourth) quarter),? (?:our )?(?:total |net |consolidated )?(?:revenues?|sales) (?:growth|increase|decrease|decline) was (?:\w+ )?driven (?:\w+ )?by\b/i;
/** Measured against the quarter before and never against a year ago. */
const onQuarterBefore = (s: string) => SEQUENTIAL.test(s) && !YEARLY.test(s);
/** "a 14 percent increase at Example Systems", "growth in both segments": which part grew, and nothing on why. */
const WHERE_WORD = /^(?:[$€£]?[\d.,]+(?:%|th|st|nd|rd)?|(?:in|across|at|from|by|of|and|both|all|each|every|the|our|its|company[’']s|an?|as|well|with|including|for|on|percent|billion|million|(?:very )?strong|solid|broad|based|continued|sustained|strength|performance|results|momentum|growth|increas(?:e|es|ed)|decreas(?:e|es|ed)|declin(?:e|es)|gains?|higher|lower|significantly|net|sales|revenues?|(?:sub)?segments?|regions?|geograph(?:y|ies|ic)|divisions?|sectors?|business(?:es)?|categories|channels|markets?|areas|operating|reportable|primary|main|core|internationally|international|domestically|domestic|two|three|four|five|six|seven|eight|double|single|digits?|consecutive|quarters?|year|over|most|nearly|primarily|mainly|largely))$/i;
const NAME_WORD = /^\p{Lu}/u;
const PART_SALES = /^(?:an? )?(?:[\d.]+\s?(?:%|percent) )?(?:increase|decrease|growth|decline|higher|lower)\b(?: (?:in|of|from))?[^,]*\b(?:sales|revenues?)$/i;
type Kind = 'why' | 'where' | 'circular';
function kindOf(text: string, from: number): Kind | null {
  const at = REASON.exec(text.slice(from));
  if (!at) return OFFSET.test(text) ? 'where' : null;
  const cause = text.slice(from + at.index + at[0].length).split(/\bpartially\b|\boffset\b|;|\.(?:\s|$)/)[0].replace(/^[\s,]+|[\s,]+$/g, '');
  // "driven by underlying organic growth": growth is no reason for growth.
  if (/^[^,;]{0,60}\b(?:organic|underlying|like-for-like)\b[^,;]{0,30}\b(?:growth|sales|revenues?|increase|decrease|decline)\b/i.test(cause)) return 'circular';
  const words = cause.split(/[\s,()/–—-]+/).filter(Boolean);
  // A bare "Exampla and Samplex" names products, which is an answer. Places come with a word such as "growth in".
  const where = (words.every((w) => WHERE_WORD.test(w) || NAME_WORD.test(w)) && /\p{Ll}/u.test(cause) && /\b(?:growth|increas\w+|decreas\w+|declin\w+|gains?|higher|lower|performance|strength|results|segments?|regions?|divisions?)\b/.test(cause))
    || cause.split(/,? and (?=(?:an? )?[\d.]+\s?(?:%|percent))|, /).every((c) => PART_SALES.test(c));
  return !where ? 'why' : NAMED.test(` in ${cause}`) || /segment|region|sector|division|geograph|internationally|\b(?:sales|revenues?)$/i.test(cause) ? 'where' : null;
}
/** What the company says about the change in its total: why, only where, or that it grew because it grew. */
function explained(units: Unit[], st: Statement | null): Record<Kind, string | null> {
  const found = units.flatMap((u) => {
    const verdict = salesVerdict(u, st);
    if (!verdict || verdict === 'no') return [];
    const at = SALES.exec(u.text)!.index;
    const cause = REASON.exec(u.text.slice(at));
    // "Sales rose 7%, with comparable sales growth driven by traffic" explains the comparable sales.
    const between = cause ? u.text.slice(at + 5, at + cause.index) : '';
    if (cause && (LIKE_FOR_LIKE.test(between.replace(/\(?\d+% organic(?:ally)?\)?|and \d+% organic/i, '')) && !/reported|and organic/i.test(between) || PROFIT_WORD.test(between))) return [];
    const text = withReason(u, units, at);
    if (!text || !MOVED.test(text) || onQuarterBefore(u.text) || onQuarterBefore(text.slice(u.text.length))) return [];
    // A change that is not the one on a year ago has another reason.
    const { change, yearly } = changeOf(u.text.slice(at));
    if (change !== null && !yearly && [st!.sales, st!.net].every((row) => !row || Math.abs((row.now / row.before - 1) * 100 - change) > 1)) return [];
    const kind = kindOf(text, at);
    return kind ? [{ text, whole: u.whole, kind }] : [];
  });
  const of = (kind: Kind) => best(found.filter((f) => f.kind === kind));
  const plain = units.slice(0, 40).find((u) => u.whole && u.text.length <= MAX_SAID && PLAIN_REASON.test(u.text) && !SEGMENT.test(u.line.under) && !VERSUS_PLAN.test(u.text) && !onQuarterBefore(u.text) && kindOf(u.text, 0) === 'why');
  return { why: of('why') ?? plain?.text ?? null, where: of('where'), circular: of('circular') };
}

/** Names of places and parts, as opposed to "higher volume". */
const NAMED = /(?:\b(?:in|by|from|across|of|to|the|and|,)\s+)(?:\p{Lu}[\p{L}.]+)/u;
function regions(units: Unit[], st: Statement | null, taken: string | null): string | null {
  // "The operational decrease was driven by a decline in COVID-19 products": straight after the sentence on the total.
  const first = units.find((u) => u.text === taken);
  const next = first && units[first.at + 1];
  if (next?.whole && next.line === first?.line && next.text.length <= MAX_SAID && !VERSUS_PLAN.test(next.text)
    && /^(?:The|This) (?:\w+ ){0,2}(?:increase|decrease|growth|decline) (?:in (?:net )?(?:sales|revenues?) )?was (?:\w+ ){0,2}(?:driven by|due to|attributable to)/i.test(next.text) && NAMED.test(next.text.slice(10))) return next.text;
  const listed = units.find((u) => /^(?:Total |Net )?(?:revenues?|sales) by (?:geograph\w+|region|segment)/i.test(u.text) && (u.text.match(/\b(?:up|down|increased|decreased|grew|flat|rose|fell)\b/gi)?.length ?? 0) >= 2 && !longSection(u.line) && u.text.length <= MAX_SAID);
  if (listed) return listed.text;
  if (!st) return null;
  const total = (st.sales.now / st.sales.before - 1) * 100;
  // One part that is nearly the whole company, moving the same way, with the places that moved it.
  const part = units.find((u) => {
    const m = SALES.exec(u.text);
    if (!m || m.index > 50 || u.text === taken || onQuarterBefore(u.text) || u.text.length > MAX_SAID || isLongPeriod(u.text) || longSection(u.line) || FUTURE.test(u.text) || LIKE_FOR_LIKE.test(u.text.slice(0, m.index)) || /\b(?:excluding|adjusted|without)\b/i.test(u.text.slice(0, m.index + 40))) return false;
    const amount = amountsOf(u.text.slice(m.index).split(NEXT_SUBJECT)[0])[0];
    const { change } = changeOf(u.text);
    const share = (amount?.value ?? 0) / (st.sales.now * st.unit);
    const cause = REASON.exec(u.text.slice(m.index));
    return change !== null && share >= 0.85 && share <= 1.005 && Math.sign(change) === Math.sign(total) && !!cause && NAMED.test(u.text.slice(m.index + cause.index));
  });
  if (part) return part.text;
  return units.find((u) => /^(?:Net )?(?:sales|revenues?) (?:were|was|grew|increased|decreased|rose|fell|declined) (?:\w+ )?(?:higher |lower |up |down )?(?:in|across) (?:all|each|every|the (?:two|three|four|five)) (?:of (?:our|its|the) )?(?:[\w-]+ ){0,2}(?:segments?|regions?|geographies|divisions|businesses)\b/i.test(u.text) && u.text.length <= MAX_SAID && !longSection(u.line) && !SEGMENT.test(u.line.under))?.text ?? null;
}

/** No move is an answer too. */
const LEVEL = /\bflat\b|\bunchanged\b|\b(?:consistent|in line) with (?:the )?(?:prior|last|previous|same|year|(?:first|second|third|fourth) quarter)/i;
const LIKE = 'organic(?:ally)?|comparable|pro forma|underlying|like-for-like|same[- ]store|operational(?:ly)?';
const CURRENCY = 'constant[- ](?:currenc(?:y|ies)|dollars?)|local currenc(?:y|ies)|currency[- ]neutral|F\\/?X[- ]neutral|cc';
/** "up 1% reported and 7% organic", "organic sales up 0.2%": the figure and what it is measured on, side by side in the sentence on the total. */
const tagged = (basis: string) => new RegExp(`${PERCENT}\\)?(?: (?:growth|increase|decrease|decline|higher|lower))? \\(?(?:(?:on an?|in|at) )?(?:${basis})\\b|\\b(?:${basis}) (?:(?:net|store|sales|revenues?|growth) ?){1,3}[^.;,\\d]{0,30}${PERCENT}`, 'i');

/** "Organic growth of 13-15%", or a point under "Outlook" that says of no move that it happened. A finished quarter has one figure. */
const RANGE = /\d(?:\.\d+)?\s?(?:%|percent)?\s?(?:-|–|—|to)\s?[+-]?\d+(?:\.\d+)?\s?(?:%|percent)/i;
const aimed = (u: Unit) => RANGE.test(u.text) || (EXPECTS.test(u.line.under) && !REPORTED.test(u.line.under) && !/\b(?:was|were|grew|increased|decreased|rose|fell|declined)\b/i.test(u.text));

/** Growth without shops opened, businesses bought or currencies, for the company as a whole. */
function comparable(units: Unit[], st: Statement | null, taken: Array<string | null>): string | null {
  const WORD = new RegExp(`^(?:${NUMBER_WORD}|${PERIOD_WORD}|the|our|global|total|consolidated|worldwide|company|wide|enterprise|systemwide|reported|adjusted|and|net|in|for|of)$`, 'i');
  const all = (s: string) => onlyWords(s.slice(0, 200).replace(/^[^,\d]{1,80}, Inc\./, ''), WORD) && s.length <= 200;
  const own = units.filter((u) => {
    const m = LIKE_FOR_LIKE.exec(u.text);
    if (!m || taken.includes(u.text) || u.text.length > MAX_SAID || isLongPeriod(u.text) || longSection(u.line) || FUTURE.test(u.text) || aimed(u) || VERSUS_PLAN.test(u.text.slice(0, 200)) && !REASON.test(u.text)) return false;
    if (!/^[\w-]+\s(?:[\w-]+\s){0,2}(?:sales|revenues?|growth|NOI)/i.test(u.text.slice(m.index)) || !all(u.text.slice(0, m.index)) || SEGMENT.test(u.line.under)) return false;
    const tail = u.text.slice(m.index).replace(/^[\w-]+\s(?:[\w-]+\s){0,2}(?:sales|revenues?|growth|NOI)/i, '');
    // It must say that they moved. "Comparable sales exclude currencies" is a definition.
    return (new RegExp(CHANGE.source, 'i').test(tail) || /[+-]\d/.test(tail) || LEVEL.test(tail)) && !PART_AFTER.test(tail) && !/^\s+per\b/.test(tail) && !/\bexcludes?\b|\bmanagement\b/.test(tail);
  });
  const found = best(own.map((u) => ({ text: u.text, whole: u.whole })));
  if (found) return found;
  const isTotal = (u: Unit) => { const v = salesVerdict(u, st); return !!v && v !== 'no'; };
  const usable = units.filter((u) => u.text.length <= MAX_SAID && !taken.includes(u.text) && !isLongPeriod(u.text) && !longSection(u.line) && !FUTURE.test(u.text) && !aimed(u));
  // "Excluding fuel and the business sold, sales increased 0.5%", shortly after the total.
  const after = usable.find((u) => u.whole && (new RegExp(CHANGE.source, 'i').test(u.text) || LEVEL.test(u.text))
    && units.slice(Math.max(0, u.at - 4), u.at).some((p) => isTotal(p) && (p.line === u.line || (p.line.point && u.line.point && p.line.under === u.line.under && /, (?:(?:our|total|net|company|consolidated|pro forma|adjusted) )*(?:revenues?|sales)\b/i.test(u.text))))
    && (/^(?:Excluding|Adjust(?:ing|ed) for|On an? (?:pro forma|organic|comparable|like-for-like) basis)\b.*\b(?:revenues?|sales)\b/i.test(u.text) || /^(?:Net )?(?:sales|revenues?) (?:increased|decreased|grew|rose|fell|declined) [\d.]+(?:%| percent),? excluding\b/i.test(u.text)));
  if (after) return after.text;
  const both = usable.filter((u) => isTotal(u) && (u.text.match(new RegExp(PERCENT, 'gi'))?.length ?? 0) >= 2);
  return [LIKE, CURRENCY].flatMap((basis) => both.find((u) => tagged(basis).test(u.text)) ?? [])[0]?.text ?? null;
}

const OP_PROFIT = /\b(?:operating (?:income|profit|loss|earnings)(?!\s*margin|\s*\(?loss\)? margin| rate| as a)|(?:income|earnings|profit|loss) from operations(?! margin))/i;
const GROSS = /\bgross (?:profit )?margin(?: rate)?\b|\bgross profit (?:rate|margin)\b/i;
const OP_MARGIN = /\boperating (?:income |profit )?margin(?: rate)?\b/i;
const OVERHEADS = /\b(?:selling,? (?:general,? )?(?:and|&) (?:administrative|general)|SG&A|operating,? general,? and administrative|noninterest expenses?|operating expenses?|operating overhead)\b/i;
const NOT_REPORTED = /\b(?:adjusted|non-GAAP|core|comparable|underlying|segment|excluding|FIFO|product|services?|domestic|international)\b/i;

/** The first statement about a line of the accounts that gives a reason and carries the line's own figures. */
function lineReason(units: Unit[], subject: RegExp, taken: Array<string | null>, check: (tail: string, lead: string) => Verdict): string | null {
  return best(units.flatMap((u) => {
    const m = subject.exec(u.text);
    const lead = u.text.slice(0, m?.index ?? 0);
    if (!m || m.index > 75 || taken.includes(u.text) || isLongPeriod(u.text) || FUTURE.test(lead) || NOT_REPORTED.test(lead)) return [];
    const verdict = check(u.text.slice(m.index + m[0].length), lead);
    if (!verdict || verdict === 'no') return [];
    if (verdict.by === 'percent' && (SEGMENT.test(u.line.under) || longSection(u.line) || !isCompanyLead(lead.replace(/^[\p{L}&. ]+’s /u, '')))) return [];
    const text = withReason(u, units, m.index + m[0].length);
    return text && !onQuarterBefore(text) ? [{ text, whole: u.whole }] : [];
  }));
}

// ---------- What comes next ----------
const EXPECTS = /\b(?:expects?|expected|expecting|forecast(?:s|ing)?|anticipates?|we project|guidance|outlook|reaffirms?|reiterates?)\b/i;
const AHEAD = /\b(?:(?:total|consolidated|net|full[- ]year|fiscal|organic|company|comparable|adjusted|GAAP|non-GAAP|identical|its|the|FY\s?\d\d|20\d\d|Q[1-4]|\w+-quarter|quarter|of|for|annual|same-store|worldwide|now|overall)\s+(?:and\s+)?)*(revenues?|net sales|sales|gross margin|operating (?:income|profit|margin)|EBITDA(?: margin)?|total segment operating income)\b/gi;
const REPORTED = /\b(?:results?|reports?|beat\w*)\b/i;
const PART_WORD = /\b(?:subscription|cloud|service|services|product|products|advertising|ad|segment|division|equipment|wireless|broadband|eCommerce|online|digital|store|stores|Connectivity|retail|fuel|membership|licensing|hyperscalers|AI|royalty|collaboration|infrastructure|domestic|international|interest|rental|brand|cost of|marketing|online|capital)\s*(?:and\s+\w+\s+)?$/i;
const LATER = /\b(?:(?<!\()previously|excludes?|assum\w+|not (?:include|reflect)|exceed(?:ed|s|ing)|in[- ]line with|consistent with (?:the|our)|driving|savings|charges|tax rate|dividends?|repurchases?|based on|foreign exchange|capital expenditures|headwind|impact of|contributed?)\b/i;
/** Something to hold on to: an amount, a rate or a direction. */
const SOLID = /\d\s?(?:%|percent)|[$€£]\s?\d|\b(?:low|mid|high)[- ](?:to[- ]\w+[- ])?(?:single|double|teens|20s)|\bflat\b|\bbasis points\b/i;

function outlook(units: Unit[], name: string, st: Statement | null): string[] {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  // "UPS expects": some go by their initials.
  const initials = words.filter((w) => !/^(?:inc|corp|co|corporation|company|plc|ltd)$/i.test(w)).map((w) => w[0]).join('');
  const own = new RegExp(`\\b(?:we|company|it|management|inc|consolidated basis|${[...words.slice(0, 2), ...(initials.length > 2 ? [initials] : [])].join('|') || 'company'})\\b`, 'iu');
  const said: string[] = [];
  const figures = (s: string) => new Set(s.match(/\d+(?:\.\d+)?/g) ?? []);
  const add = (s: string) => {
    const mine = figures(s);
    if (!said.some((o) => { const theirs = figures(o); return [...mine].filter((n) => theirs.has(n)).length >= Math.min(2, mine.size, theirs.size) && mine.size > 0; })) said.push(s);
  };
  const usable = units.filter((u) => u.text.length <= MAX_SAID && SOLID.test(u.text) && !LATER.test(u.text) && !/\bsegments?\b(?! operating income)/i.test(u.text));
  const company = (u: Unit) => [...u.text.matchAll(AHEAD)].find((m) => !PART_WORD.test(u.text.slice(0, m.index)) && !/^\s+(?:for|from|in|of) (?!(?:the )?(?:fiscal|full|first|second|third|fourth|\d|FY|Q|at least|approx|about|the|our|\$|between|around|~|>|low|mid|high|constant|local|flat|a range|\w+ quarter))/i.test(u.text.slice(m.index + m[0].length)));
  // The points above the opening paragraph sum up the quarter, even under a title that ends in "raises guidance".
  const opening = units.find((u) => u.whole && !u.line.point && u.text.length > 80)?.at ?? 0;
  for (const u of usable) {
    const m = company(u);
    if (!m) continue;
    const verb = EXPECTS.exec(u.text);
    if (verb) {
      // "CES now expects revenue growth": a division speaks for itself.
      const subject = u.text.slice(0, verb.index);
      const speaks = /^(?:expects?|forecasts?|anticipates?|we project|reaffirms?|reiterates?)$/i.test(verb[0]) && subject.trim() !== '' && !SALES.test(subject);
      if (speaks && !own.test(subject)) continue;
      if (/\b(?:reported|delivered|achieved|was|were)\b/.test(subject)) continue;
      // "Revenues increased 9%, reflecting rates that cover expected costs": the quarter is over, and only the costs were expected.
      if (/\b(?:increased|decreased|grew|rose|fell|declined|improved|expanded|totaled|was|were)\b/i.test(u.text.slice(m.index, verb.index))) continue;
      // "This update is expected to provide $46 million": the figure is not the sales or the margin.
      if (/^expected$/i.test(verb[0]) && m.index > verb.index) continue;
      if (u.whole || /^(?:Raise[sd]?|Raising|Initiates?|Maintains?|Updates?|Reaffirms?|Reiterates?|Full[- ]year|Fiscal|FY|Expects?|Continues to|Forecasting|The company|Company|Net sales|Total|Revenues?|Adjusted|Comparable)\b/i.test(u.text)) add(u.text);
    } else if (u.at > opening && u.line.point && !(st && [compare(u.text, st.sales, st.unit)].some((v) => v && v !== 'no')) && /\b(?:expects?|outlook|guidance|forecast|targets?|expectations)\b/i.test(u.line.under) && !REPORTED.test(u.line.under) && !SEGMENT.test(u.line.under) && m.index <= 12 && !/\b(?:was|were|grew|increased|decreased|rose|fell)\b/i.test(u.text)) add(u.text);
  }
  // "Revenue between $1.19 billion and $1.20 billion": for the quarter or the year? Under two such headings nobody could tell.
  const dated = (s: string) => /\b(?:Q[1-4]|FY\s?\d*|quarter|(?:full[- ])?(?<!(?:over|prior|last|previous|preceding)[- ])year(?![- ]over)|annual|fiscal|20[2-4]\d)\b/i.test(s);
  const spans = new Set(units.filter((u) => u.line.point && SOLID.test(u.text) && EXPECTS.test(u.line.under) && !REPORTED.test(u.line.under))
    .map((u) => (/quarter|\bQ[1-4]\b/i.test(u.line.under) ? 'quarter' : 'year')));
  const places = new Set(usable.filter((u) => said.includes(u.text) && !dated(u.text)).map((u) => u.line.under));
  return said.filter((s) => dated(s) || (spans.size <= 1 && places.size === 1 && usable.some((u) => u.text === s && u.line.point))).slice(0, 3);
}

/** The opening statement of total sales. The one that carries the income statement's own figure beats any other. */
function salesQuote(units: Unit[], lines: Line[], st: Statement | null): ResultQuote | null {
  const measure = (u: Unit): ResultQuote => {
    const tail = u.text.slice(SALES.exec(u.text)!.index);
    const { change, yearly } = changeOf(tail);
    const amounts = amountsOf(tail.split(NEXT_SUBJECT)[0]);
    const v = st && salesVerdict(u, st);
    const checked = !!v && v !== 'no';
    // "$34.9 billion compared to $33.9 billion": the statement next to it has both to the last dollar.
    const row = st?.net && amounts[0] && compare(tail, st.sales, st.unit) === 'no' ? st.net : st?.sales;
    const pair = checked && row ? (row.now / row.before - 1) * 100 : null;
    const fits = change !== null && pair !== null && Math.abs(change - pair) <= 0.6;
    // "Marketplace and services both grew, 9.1% and 15.0%": when the sentence and the accounts disagree, the accounts are right.
    const own = pair !== null && Number.isFinite(pair) && !fits ? Math.round(pair * 10) / 10 : change;
    return { quote: u.text, change: own, yearly: yearly || (pair !== null && Number.isFinite(pair) && st!.unit !== 1), value: amounts[0] ? Math.round(amounts[0].value) : null };
  };
  const checked = units.filter((u) => { const v = salesVerdict(u, st); return v && v !== 'no' && u.text.length <= MAX_SAID && !longSection(u.line); });
  const rank = (u: Unit) => (u.whole ? 1 : 0) + (amountIn(u.text) !== null ? 2 : 0) + (changeOf(u.text.slice(SALES.exec(u.text)!.index)).change !== null ? 2 : 0) - (u.text.length > MAX_QUOTE ? 3 : 0) - (/\b(?:segment|EPS|per share|net (?:income|earnings))\b/i.test(u.text) ? 1 : 0);
  const full = checked.reduce<Unit | null>((top, u) => (top === null || rank(u) > rank(top) ? u : top), null);
  if (full) return measure(full);
  // Without a statement to check against, only a sentence that can hardly mean anything else.
  const top = new Set(lines.slice(0, 120));
  for (const u of units) {
    const c = u.text;
    if (!top.has(u.line) || c.length < 35 || c.length > MAX_QUOTE || !u.whole || isLongPeriod(c) || longSection(u.line) || SEGMENT.test(u.line.under) || /^(?:Excluding|Finally|In )/.test(c)) continue;
    if (!isCompanyLead(c.slice(0, SALES.exec(c)?.index ?? 0), u.own)) continue;
    const lead = /^(.{0,38}?)\b(?:revenues?|net sales|sales|turnover)\b/i.exec(c);
    if (!lead || PART_AFTER.test(c.slice(lead[0].length)) || !new RegExp(PERCENT, 'i').test(c)) continue;
    if (/\b(?:expect|outlook|guidance|anticipat|forecast|will be|comparable|same.store|organic|segment|e-?commerce|digital|direct|wholesale|recurring|cloud|adjusted|subscription|AWS|systemwide|annualized|run rate|product|services?|international|domestic|interest|full.year|brand|unit)\b/i.test(c.split(/,|;/)[0])) continue;
    if (!/\b(?:was|were|of|to|totall?ed|increased|decreased|grew|rose|fell|declined|up|down)\b/i.test(c)) continue;
    // The statement knows the total, and this is not it.
    if (st && salesVerdict(u, st) === 'no') continue;
    const { change, yearly } = changeOf(c);
    if (change === null && !/billion|million/.test(c)) continue;
    return { quote: c, change, yearly, value: null };
  }
  return null;
}

/** Everything worth quoting from a results release. `name` tells the company's own guidance from a division's. */
export function readRelease(whole: string, name = ''): Release {
  // No real figure is this long, and searching through one takes minutes.
  const text = whole.replace(/\d{31,}/g, ' ');
  const lines = linesOf(text);
  const yearly = aboutQuarter(text);
  const units = unitsOf(lines, name).map((u) => (yearly(u.text) ? u : { ...u, text: '', whole: false }));
  const st = statementOf(text) ?? headlineOf(units);
  const { why: reason, where, circular } = explained(units, st);
  const places = regions(units, st, reason ?? where) ?? where;
  const like = comparable(units, st, [reason, places]) ?? circular;
  const taken = [reason, places, like];
  const line = (row: Row | null | undefined) => (tail: string): Verdict => (st && row ? compare(tail.split(/;/)[0], row, st.unit) : null);
  const share = (row: Row | null | undefined) => (tail: string): Verdict => (st && row ? compareMargin(tail.split(/;/)[0], row, st.sales) : null);
  const margin = lineReason(units, GROSS, taken, share(st?.gross)) ?? lineReason(units, OP_MARGIN, taken, share(st?.profit));
  /** Without an income statement, the first expenses named after the company's own total are the company's. */
  const plain = units.flatMap((u) => { const m = SALES.exec(u.text); return m && isCompanyLead(u.text.slice(0, m.index), u.own) && amountIn(u.text) !== null ? [u] : []; });
  const firstCost = st?.unit === 1 ? units.find((u) => (OVERHEADS.exec(u.text)?.index ?? 99) === 0) : undefined;
  const follows = !!firstCost && !!plain.filter((u) => u.at < firstCost.at).at(-1) && salesVerdict(plain.filter((u) => u.at < firstCost.at).at(-1)!, st) !== 'no';
  const overheads = lineReason(units, OVERHEADS, [...taken, margin], (tail, lead) => {
    if (follows && lead === '' && firstCost!.text.endsWith(tail)) return { by: 'amount' };
    const own = [line(st?.overheads)(tail), line(st?.costs)(tail)];
    return own.find((v) => v && v !== 'no') ?? own[0] ?? null;
  });
  const profit = lineReason(units, OP_PROFIT, [...taken, margin, overheads], line(st?.profit))
    // Without a figure only the word "consolidated" can vouch for it.
    ?? lineReason(units, /^Consolidated operating (?:results|income|profit)\b/i, [...taken, margin, overheads], (tail) => (line(st?.profit)(tail) === 'no' ? 'no' : { by: 'amount' }));
  const next = outlook(units, name, st).filter((s) => ![reason, places, like, margin, overheads, profit].includes(s));
  const said: Said[] = ([['sales_reason', reason], ['regions', places ?? fallingRegion(units)], ['leaving', leaving(units)], ['comparable', like], ['margin_reason', margin], ['overheads', overheads], ['profit_reason', profit]] as const)
    .flatMap(([about, t]) => (t ? [{ about, text: t }] : []));
  const full = (n: number) => n * (st?.unit ?? 1);
  const statement = st && { sales: full(st.sales.now), prior: Number.isFinite(st.sales.before) ? full(st.sales.before) : null, profit: st.profit ? full(st.profit.now) : null, stated: st.profit ? null : statedProfit(text, st), gain: st.gain ? { label: st.gain.label, value: full(st.gain.value) } : null };
  return { statement, sales: salesQuote(units, lines, st), said: [...said, ...next.map((t): Said => ({ about: 'outlook', text: t }))] };
}
/** The opening statement of total sales and how they moved. */
export const resultQuote = (text: string): ResultQuote | null => readRelease(text).sales;

// ---------- Restructuring plans ----------
const ACTION = [
  /\bclos(?:e|es|ing|ure|ures)\b|\bshut/i, /\b(?:plants?|factor(?:y|ies)|facilit(?:y|ies)|campus|stores?|coffeehouses|offices?|sites?|warehouses?|supply chain)\b/i, /\bgeograph|\bregions?\b|operating model|organi[sz]ational structure|support organi[sz]ation/i,
  /\b(?:workforce|headcount|positions|roles|jobs|employees|team members)\b/i, /\b(?:reduc|eliminat|streamlin|consolidat|exit|outsourc|relocat|realign|moderni[sz])\w*/i, /\bend (?:vehicle )?production|\bdiscontinu/i,
];
const HEADS = /\b\d[\d,.]*\s?(?:%|percent|employees|positions|roles|jobs|operational)/i;
const MONEY = /[$€£]\s?\d/;
const CHARGES = /\b(?:charges?|costs?|expenses?|expenditures)\b/i;
const SAVES = /\bsav(?:ings?|e[sd]?|ing)\b/i;
const CAUTION = /\b(?:has been evaluating|continues to evaluate|subject to a number of assumptions|may differ|estimates? (?:of|are)|savings estimate is stated|could (?:lead|differ)|dependent on)\b/i;
const WHEN = /\b(?:fiscal|calendar)? ?(?:year )?20[2-4]\d\b|\bmonths\b|\bend of (?:this|the)\b/i;
/** The first amount in a sentence, by the noun it belongs to: "$5 million in expense savings" is a saving, "charges of $5 million" a cost. */
function firstAmount(s: string): { kind: 'saving' | 'cost'; value: number } | null {
  const m = /[$€£]\s?\d[\d,.]*(?:\s?(?:million|billion))?(?:\s?(?:to|and|-|–)\s?[$€£]?\s?\d[\d,.]*)?(?:\s?(?:million|billion))?/i.exec(s);
  const value = Math.max(0, ...amountsOf(s.slice(m?.index ?? s.length, (m?.index ?? 0) + (m?.[0].length ?? 0) + 1)).map((a) => a.value));
  if (!m || value === 0) return null;
  const after = /^ (?:(?:in|of) )?(?!per\b)([^,.;$]*)/.exec(s.slice(m.index + m[0].length))?.[1] ?? '';
  const before = s.slice(0, m.index);
  // "reduce annual costs by about $50 million".
  if (SAVES.test(after) || /\b(?:reduc|lower|decreas|cut)\w*\b[^.;$]{0,80}\bby\b[^.;$]{0,20}$/i.test(before)) return { kind: 'saving', value };
  if (CHARGES.test(after)) return { kind: 'cost', value };
  const [saved, spent] = [SAVES, CHARGES].map((re) => [...before.matchAll(new RegExp(re.source, 'gi'))].at(-1)?.index ?? -1);
  return saved < 0 && spent < 0 ? null : { kind: saved >= spent - 8 && saved >= 0 ? 'saving' : 'cost', value };
}
export function readPlan(text: string): Said[] {
  const all = (itemSentences(text, '2.05')[0] ?? []).map(tidy).filter((s) => s.length <= MAX_SAID && !CAUTION.test(s));
  const most = (list: string[], score: (s: string) => number) => list.reduce<string | null>((top, s) => (score(s) > (top === null ? 0 : score(top)) ? s : top), null);
  const amount = (kind: 'saving' | 'cost') => (s: string) => { const first = firstAmount(s); return first?.kind === kind ? first.value : 0; };
  // Told before and repeated is not this plan's saving. "Previously granted shares" is another matter.
  const saving = most(all.filter((s) => !/\bpreviously (?:announced|disclosed|reported|communicated|expected|estimated|identified)/i.test(s)), amount('saving'));
  const cost = most(all, amount('cost'));
  const rest = all.filter((s) => s !== saving && s !== cost);
  const when = rest.filter((s) => WHEN.test(s) && /\b(?:incurred|recogni[sz]ed|complet\w+|occur|paid|end)\b/i.test(s) && /\b(?:expects?|expected|will|anticipates?|estimated)\b/i.test(s));
  const timed = when.find((s) => /\b(?:remain\w+|majority|substantially|through|end of|over approximately)\b/i.test(s)) ?? when[0] ?? null;
  const others = rest.filter((s) => s !== timed);
  // A number of people or places says the most.
  const what = most(others, (s) => (/^(?:(?:The|These|Non-cash|Cash|Total|Pre-?tax) )*(?:charges|costs)\b/i.test(s) ? 0 : ACTION.filter((re) => re.test(s)).length) + (HEADS.test(s) ? 2 : 0) - (MONEY.test(s) ? 1 : 0))
    ?? others.find((s) => /\b(?:announced|approved|committed to)\b.*\b(?:plan|program|reorgani[sz]ation)\b/i.test(s)) ?? null;
  return ([['plan_what', what], ['plan_cost', cost], ['plan_when', timed], ['plan_savings', saving]] as const).flatMap(([about, t]) => (t ? [{ about, text: t }] : []));
}
