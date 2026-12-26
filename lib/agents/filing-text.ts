/** Pulls the sentence that matters out of a company's own filing, so a reader sees what was said and not just what kind of form it was. */

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', reg: '', trade: '', copy: '' };
const decode = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
  const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
});

/** One line per block of text. Table cells stay on the line of their row. */
export function htmlToText(html: string): string {
  const text = decode(html.replace(/<(script|style|ix:header)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(?:p|div|tr|li|h\d)>|<br[^>]*>/gi, '\n').replace(/<[^>]*>/g, ''));
  return text.split('\n').map((l) => l.replace(/[\s\u00a0\u200b]+/g, ' ').trim()).filter(Boolean).join('\n');
}

const MAX_QUOTE = 260;
/** Full stops that do not end a sentence. */
const ABBREVIATION = /(?:\b(?:Mr|Mrs|Ms|Dr|Jr|Sr|St|Inc|Corp|Co|Ltd|No|vs|approx|Messrs|Prof|Gen|Bros|U\.S|U\.K|N\.A|Ph\.D|[A-Z])\.)$/;
export function sentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?]['"”’)]*(?=\s+['"“‘(]?[\p{Lu}\d])/gu)) {
    const end = m.index + m[0].length;
    if (m[0][0] === '.' && ABBREVIATION.test(text.slice(from, m.index + 1))) continue;
    out.push(text.slice(from, end).trim());
    from = end;
  }
  const rest = text.slice(from).trim();
  return rest ? [...out, rest] : out;
}

/** Cuts at a word, never in the middle of one. */
export function shorten(s: string, max = MAX_QUOTE): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).replace(/[\s,;:]+\S*$/, '')}…`;
}

const clean = (s: string) => s
  // "(the “Company”)", "(“Board”)": definitions for lawyers.
  .replace(/\s*\((?:the|each|collectively|together)?[^()]{0,60}[“"][^()]{0,120}\)/gi, '')
  .replace(/\s+([,.;])/g, '$1').replace(/\s+/g, ' ').trim();

const POINTER = /incorporated (?:herein )?by reference|is furnished|are furnished|filed as exhibit|attached (?:hereto )?as exhibit|set forth (?:in|under) item|forward-looking|shall not be deemed|no (?:other )?(?:arrangements?|understandings?|family|disagreement|changes)|not the result of|described (?:below|above)|has no direct or indirect/i;
/** An earlier filing told again, usually as the way into an update. It is not the news. */
const RETOLD = /\bfiled (?:a|its|an amended) (?:Current Report|Form 8-K)|\b(?:reported|disclosed) in (?:a|the|its|our) Current Report/i;
/** Often opens the very sentence that carries the news: "As previously announced, she retired today." */
const KNOWN_BEFORE = /\bpreviously (?:reported|disclosed|announced)/i;
/** Somebody comes or goes, which matters more than what they are paid. */
const MOVE = /resign|retir|step(?:ped|ping)? down|depart|appoint|elected|terminat|succe(?:ed|ssor)|not stand for|pass(?:ed|ing) away/i;
/** What each kind of announcement is worth quoting for. */
const TELLING: Record<string, RegExp> = {
  '5.02': /resign|retir|step(?:ped|ping)? down|depart|appoint|elect(?:ed|ion)|terminat|succe(?:ed|ssor)|transition|not stand for|compensation|award|plan\b|pass(?:ed|ing) away/i,
  '2.05': /restructur|sav(?:e|ing)|charge|cost|workforce|employees|clos(?:e|ure)|reduc|layoff/i,
  '2.06': /impair|charge|write/i,
  '2.01': /complet|acqui|merger|sale|dispos|separat|spin/i,
  '1.05': /incident|unauthori[sz]ed|cyber|access/i,
  '1.03': /chapter|bankruptcy|petition|receiver/i,
  '4.02': /no longer be relied|restat|error/i,
  '5.01': /control|acqui|merger/i,
};

const HEADING = /^[;,.\s]*(?:(?:Departures?|Resignations?|Elections?|Appointments?|Compensatory Arrangements?)\s+of\s+(?:Certain\s+)?(?:Directors?|(?:Principal\s+)?Officers?)(?:\s+(?:or|and)\s+(?:Certain\s+)?(?:Principal\s+)?(?:Officers?|Directors?))?\b|Costs Associated with Exit or Disposal Activities|Material Impairments?|Completion of (?:an )?Acquisition or Disposition of Assets|Material Cybersecurity Incidents?|Non-Reliance on [\s\S]{0,160}?(?:Review|Report)\b|Changes? in Control of (?:the )?Registrant|Bankruptcy or Receivership)[;,.\s]*/i;
const withoutHeading = (s: string): string => { const next = s.replace(HEADING, ''); return next === s ? s : withoutHeading(next); };
/** A line that ends like this goes on in the next one, however that starts. */
const DANGLING = /\b(?:than|of|to|the|a|an|and|or|in|by|from|with|for|on|at|as|its|our|their|that|which|compared|versus)$/i;
/** Some filings put every phrase in a block of its own, so a line that just stops runs on into the next. A short one is a title. */
const joinLines = (s: string) => s.split('\n').reduce<string[]>((out, line) => {
  const last = out.at(-1);
  const open = last !== undefined && !/[.:;!?”"]$/.test(last) && (/^[\p{Ll}(“$\d,]/u.test(line) || last.length > 80 || DANGLING.test(last));
  return open ? [...out.slice(0, -1), `${last} ${line}`] : [...out, line];
}, []);
/** Money, a share or a head count: the part of a cost plan people remember. */
const SIZE = /[$€£]\s?\d|\d\s?(?:%|percent)|\d[\d,]*\s+(?:employees|positions|roles|jobs)/i;

/** The first telling sentence, or two short ones, after the heading of an 8-K item. */
export function itemQuote(text: string, code: string): string | null {
  const heading = new RegExp(`(?:^|\\n)\\s*Item\\s*${code.replace('.', '\\.\\s*')}\\b[.:\\s–—-]*`, 'gi');
  for (const m of text.matchAll(heading)) {
    const rest = text.slice(m.index + m[0].length);
    const end = rest.search(/\n\s*(?:Item\s*\d+\.\s*\d+|SIGNATURES?\b)/i);
    const body = joinLines(withoutHeading(rest.slice(0, end < 0 ? 12_000 : end)));
    const said = body.flatMap((l) => sentences(clean(withoutHeading(l)).replace(/^\([a-z]\)\s*/, '')))
      .filter((s) => s.length > 40 && /^[“"]?[\p{Lu}\d]/u.test(s) && /[.”"]\d?$/.test(s) && /\s(?:\w+ed|is|are|was|were|has|have|will|expects?)\s/.test(s) && !POINTER.test(s));
    const matching = said.filter((s) => TELLING[code]?.test(s) ?? true);
    // "At that time, the Board had not yet..." goes on with an old story.
    const kept = matching.filter((s) => !RETOLD.test(s) && !/^At (?:that|the) time\b/.test(s));
    const fresh = kept.filter((s) => !KNOWN_BEFORE.test(s));
    const telling = (code === '5.02' ? fresh.some((s) => MOVE.test(s)) : fresh.length > 0) ? fresh : kept;
    const best = (code === '2.05' || code === '2.06' ? fresh.find((s) => SIZE.test(s)) ?? kept.find((s) => SIZE.test(s)) : undefined) ?? telling[0];
    if (!best) continue;
    // "In connection with this announcement" needs the sentence that says what was announced.
    const first = /^(?:In connection with|As part of|As a result of) (?:this|these|the foregoing)\b/.test(best)
      ? said.slice(0, said.indexOf(best)).reverse().find((s) => /\bannounc|\bcommitted to\b|\bapproved an?\b|\bwill (?:close|end|reduce|cut|exit|shut)\b/i.test(s)) ?? said[said.indexOf(best) - 1] : undefined;
    if (first && !RETOLD.test(first)) return first.length + best.length < MAX_QUOTE - 20 ? `${first} ${best}` : shorten(first);
    const second = said[said.indexOf(best) + 1];
    return shorten(second && best.length + second.length < MAX_QUOTE - 20 && telling.includes(second) ? `${best} ${second}` : best).replace(/([.”])\d$/, '$1');
  }
  return null;
}

export interface ResultQuote { quote: string; /** Change in percent. */ change: number | null; /** True when the sentence itself says the change is on a year earlier. */ yearly: boolean }
const UP = 'growth of|up|increas(?:ed|e|ing)(?: by| of)?|grew(?: by)?|rose(?: by)?|higher by|gain(?:ed)? of';
const DOWN = 'down|decreas(?:ed|e|ing)(?: by| of)?|declin(?:ed|e|ing)(?: by| of)?|fell(?: by)?|lower by|dropp?ed(?: by)?';
const PERCENT = '(\\d{1,3}(?:\\.\\d+)?)\\s?(?:%|percent)';
const CHANGE = new RegExp(`\\b(?:(${UP})|(${DOWN}))\\s*(?:approximately |about )?(?:[$€£][\\d,.]+ (?:billion|million),? (?:or|and) )?${PERCENT}|${PERCENT}\\s+(?:year.over.year\\s+)?(?:(growth|increase|higher)|(decline|decrease|lower))`, 'gi');
const SEQUENTIAL = /sequential|(?:prior|previous|preceding|linked|last) quarter|from (?:the )?(?:Q[1-4]|(?:first|second|third|fourth) quarter)(?! (?:of )?(?:fiscal )?(?:20\d\d|last year|a year))|quarter.over.quarter/i;
const YEARLY = /year.over.year|year.on.year|\bYoY\b|year ago|year earlier|(?:prior|previous|last|preceding).year|same (?:period|quarter)/i;
/** Where the sentence stops being about sales. */
const NEXT_SUBJECT = /;|\bwhile\b|,? and (?:[\w-]+ ){0,3}(?:income|earnings|profit|EPS|margin|loss|expenses?|cash flow)\b/i;
/** How sales moved, as the sentence has it. A change on the previous quarter is a different question. */
function changeOf(sentence: string): Pick<ResultQuote, 'change' | 'yearly'> {
  const clause = sentence.split(NEXT_SUBJECT)[0];
  const found = [...clause.matchAll(CHANGE)].map((m, i, all) => {
    const after = clause.slice(m.index + m[0].length, all[i + 1]?.index);
    const size = Number(m[3] ?? m[4]);
    return { change: m[2] || m[6] ? -size : size, yearly: YEARLY.test(m[0] + after), sequential: SEQUENTIAL.test(after) };
  });
  const best = found.find((f) => f.yearly) ?? found.find((f) => !f.sequential);
  return best ? { change: best.change, yearly: best.yearly } : { change: null, yearly: false };
}
/** Results for a whole year or half, unless the sentence is about one quarter of it. */
export const isLongPeriod = (s: string) => /\bfiscal (?:year\b|20\d\d)|\b(?:full|entire).year\b|\bannual\b|\bfor the year\b|\b(?:six|nine|twelve) months\b|\b(?:first|second) half\b|year.to.date/i.test(s) && !/\bquarter(?:ly)?\b|\bQ[1-4]\b/i.test(s);

/** The first full sentence of a results release that gives total sales and how they moved. */
export function resultQuote(text: string): ResultQuote | null {
  // Tables and speaker notes come later; the point is made at the top.
  const lines = text.slice(0, 15_000).split('\n').map((l) => l.replace(/^[•●▪■◦*·–—-]\s*/, '')).reduce<string[]>((out, line) => {
    const last = out.at(-1);
    return last && (DANGLING.test(last) || (/^\p{Ll}/u.test(line) && !/[.:;!?]$/.test(last))) ? [...out.slice(0, -1), `${last} ${line}`] : [...out, line];
  }, []);
  for (const s of lines.flatMap((l) => sentences(l))) {
    const c = clean(s).replace(/(?<=[a-z).])\d$|\*+$/, '');
    if (c.length < 35 || c.length > MAX_QUOTE || !/^[\p{Lu}\d]/u.test(c) || DANGLING.test(c) || isLongPeriod(c) || /[“”"]|[a-z][$€£]|^(?:Excluding|Finally|In )/.test(c)) continue;
    // Only the figure for the whole company counts, so the sentence must be about sales from the start.
    const lead = /^(.{0,38}?)\b(?:revenues?|net sales|sales|turnover)\b/i.exec(c);
    if (!lead || /^\s+of\s+\p{L}/u.test(c.slice(lead[0].length)) || !new RegExp(PERCENT, 'i').test(c)) continue;
    if (/\b(?:expect|outlook|guidance|anticipat|forecast|will be|comparable|same.store|organic|segment|e-?commerce|digital|direct|wholesale|recurring|cloud|adjusted|subscription|AWS|systemwide|annualized|run rate|product|services?|international|interest|full.year)\b/i.test(c.split(/,|;/)[0])) continue;
    if (!/\b(?:was|were|of|to|totall?ed|increased|decreased|grew|rose|fell|declined|up|down)\b/i.test(c)) continue;
    const moved = changeOf(c);
    if (moved.change === null && !/billion|million/.test(c)) continue;
    return { quote: c, ...moved };
  }
  return null;
}

/** The press release among the files of a results filing. Slide decks and data tables are not what people read. */
export function pickRelease(files: string[]): string | null {
  const pages = files.filter((f) => /\.html?$/i.test(f) && !/^R\d+\.htm|index|presentation|slide|deck|supplement/i.test(f));
  for (const re of [/release/i, /ex[-_a-z]*99[-_.]?0?1(?!\d)/i, /99[-_.]?1/, /ex[-_]?99/i, /earn/i]) {
    const hit = pages.find((f) => re.test(f));
    if (hit) return hit;
  }
  return null;
}
