import { isConditional, isHypothetical } from './text';

/** Pulls the sentence that matters out of a company's own filing, so a reader sees what was said and not just what kind of form it was. */

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', reg: '', trade: '', copy: '', middot: '•', bull: '•', hellip: '…' };
export const decode = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
  const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
});

/** Raised numbers and letters that point to a footnote. Left in, "organic 1 growth" would read as an amount. "53rd" is raised too, but that belongs to the word. */
const RAISED = /<sup\b[^>]*>(?:\s*<[^>]*>)*([^<]{1,16})(?:<\/[^>]*>\s*)*?<\/sup>|<(span|font)\b[^>]*(?:vertical-align:\s*super|position:\s*relative;\s*(?:top:\s*-|bottom:\s*\d))[^>]*>([^<]{1,16})<\/\2>/gi;
const NOTE = /^(?:[\s,]*\(?(?:\d{1,2}|[a-z*†‡])\)?)+[\s,]*$/i;
export const withoutNotes = (html: string) => html.replace(RAISED, (whole, sup?: string, _tag?: string, styled?: string) => (NOTE.test(sup ?? styled ?? '') && !/^\s*(?:st|nd|rd|th|sm|tm)\s*$/i.test(sup ?? styled ?? '') ? (/\s$/.test(sup ?? styled ?? '') ? ' ' : '') : whole));

/** Many filers put a paragraph into every cell, which would tear a row of figures into lines. */
const flatCells = (html: string) => html.replace(/<t[dh]\b[^>]*>((?:(?!<t[dh]\b|<\/t[dh]>)[\s\S])*)<\/t[dh]>/gi, (whole, cell: string) => {
  const text = cell.replace(/<[^>]*>/g, ' ');
  return text.replace(/&nbsp;|&#160;|\s+/g, ' ').length < 200 ? ` ${text} ` : whole;
});

/** One line per block of text. Table cells stay on the line of their row. */
export function htmlToText(html: string): string {
  const text = decode(flatCells(withoutNotes(html.replace(/<(script|style|ix:header)\b[\s\S]*?<\/\1>/gi, ' '))).replace(/<\/t[dh]>/gi, ' ').replace(/<\/(?:p|div|tr|li|h\d)>|<br[^>]*>/gi, '\n').replace(/<[^>]*>/g, ''));
  return text.split('\n').map((l) => l.replace(/[\s\u00a0\u200b]+/g, ' ').trim()).filter(Boolean).join('\n');
}

export const MAX_QUOTE = 260;
/** The most a sentence taken word for word may run to. */
export const MAX_SAID = 420;
/** Words that take back or qualify what stands before them. A cut may not lose them. */
export const TURNS = /\b(?:offset|excluding|excludes|except|however|but|although|despite|without|net of|compared (?:to|with))\b/i;
/** Full stops that do not end a sentence. */
const ABBREVIATION = /(?:\b(?:Mr|Mrs|Ms|Dr|Jr|Sr|St|Inc|Corp|Co|Ltd|No|vs|approx|Messrs|Prof|Gen|Bros|U\.S|U\.K|N\.A|Ph\.D|Adj|Calif|Conn|Mass|Mich|Minn|Tenn|Tex|Wash|Md|Va|Jan|Feb|Aug|Sept?|Oct|Nov|Dec|[A-Z])\.)$/;
export function sentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?]['"”’)]*(?=\s+['"“‘(]?[\p{Lu}\d])/gu)) {
    const end = m.index + m[0].length;
    if (m[0][0] === '.' && ABBREVIATION.test(text.slice(from, m.index + 1))) continue;
    // "Example! Brands, Inc." is one name.
    if (m[0][0] === '!' && /^\s+\p{Lu}[\w&]*,? (?:Inc|Corp|Holdings|Group|Ltd|plc)\b/u.test(text.slice(end))) continue;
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

export const clean = (s: string) => s
  // "(the “Company”)", "(“Board”)": definitions for lawyers.
  .replace(/\s*\((?:the|each|collectively|together)?[^()]{0,60}[“"][^()]{0,120}\)/gi, '')
  .replace(/\s+([,.;])/g, '$1').replace(/\s+/g, ' ').trim();

const POINTER = /incorporated (?:herein )?by reference|is furnished|are furnished|filed as exhibit|attached (?:hereto )?as exhibit|set forth (?:in|under) item|forward-looking|shall not be deemed|no (?:other )?(?:arrangements?|understandings?|family|disagreement|changes)|not the result of|described (?:below|above)|has no direct or indirect/i;
/** An earlier filing told again, usually as the way into an update. It is not the news. */
const RETOLD = /\bfiled (?:a|its|an amended) (?:Current Report|Form 8-K)|\b(?:reported|disclosed) in (?:a|the|its|our) Current Report/i;
/** Often opens the very sentence that carries the news: "As previously announced, she retired today." */
const KNOWN_BEFORE = /\bpreviously (?:reported|disclosed|announced|communicated)/i;
/** Somebody comes or goes, which matters more than what they are paid. */
const MOVE = /resign|retir|step(?:s|ped|ping)? (?:down|aside)|depart|appoint|\belected|\bnamed (?!executive)|promoted|(?:was|were|been|is) (?:terminated|removed|dismissed)|terminated (?:[\w.’'-]+ ){1,5}(?:from|as)\b|succe(?:ed|ssor)|stand for|pass(?:ed|es|ing) away|transition\w* (?:from|to|into|out)\b|will (?:leave|join|become|cease|no longer)/i;
/** "Qualifying Termination", "the Retirement Agreement", the Compensation Committee: names in which no one moves and nothing is paid. */
const TERMS = /\b(?:Qualifying|Covered|Involuntary) Termination\b|\b(?:Retirement|Separation|Transition|Severance|Appointment) (?:\p{Lu}\p{Ll}+ )?(?:Plan|Agreement|Date|Benefits?|Policy)\b|\bCompensation (?:(?:and|&|\p{Lu}[\p{L},]+) ){0,5}Committee\b/gu;
const PAY = /salary|bonus|award|compensation|incentive|severance|equity|stock (?:option|unit)|\bpaid\b|payment/i;
const JOB = /\b(?:chief (?:[\w&,-]+ ){1,6}?officer|C[EFO]O|president|chair(?:man|woman|person)?|controller|general counsel|treasurer|director)\b|\b(?:from|to|of|on) (?:the|its|our) (?:Company’s )?Board\b(?! of Directors of)/i;
/** What lawyers add to the news. */
const RIDER = /^(?:As of the date of|Subject to|Under the|Pursuant to the|In the event)|\bnot (?:yet )?(?:determined|due to)|disagreement/i;
/** Says that something is not known or not planned. */
const NO_NEWS = /\bnot (?:yet )?expected to be (?:named|appointed|nominated)|\bno determination\b/i;
/** Nobody can tell who that is. */
const PRONOUN = /^(?:He|She|His|Her)\b/;
/** "Mr. Smith" was introduced by his full name in the sentence that has the news. */
const SURNAME = /\b(?:Mr|Ms|Mrs|Dr)\. [\p{Lu}][\p{L}’'-]+(?! \p{Lu}[\p{L}.])/u;
/** A sale, a purchase or a split-off that is done, and what it was. */
const DONE = /\b(?:complet|consummat|clos)ed\b[^.;]{0,120}?\b(?:separation|spin-?off|distribution|sale|divestiture|disposition|acquisition|merger|purchase)\b[^.;]{0,60}?\b(?:of|with)\b|\bacquired (?:all|100|substantially|the)\b|\bsale to\b[^.;]{0,80}? of\b|\bmergers? (?:was|were) (?:completed|consummated)\b/i;
/** What each kind of announcement is worth quoting for. */
const TELLING: Record<string, RegExp> = {
  '5.02': /resign|retir|step(?:ped|ping)? down|depart|appoint|elect(?:ed|ion)|terminat|succe(?:ed|ssor)|transition|stand for|separation|\bnamed\b|promot|ceas(?:e|ing)|leav(?:e|ing)|\bjoin|remov|dismiss|compensation|award|plan\b|pass(?:ed|ing) away/i,
  '2.05': /restructur|sav(?:e|ing)|charge|cost|workforce|employees|clos(?:e|ure)|reduc|layoff/i,
  '2.06': /impair|charge|write/i,
  '2.01': /complet|acqui|merger|sale|dispos|separat|spin/i,
  // Any other agreement is a loan, a lease or a license.
  '1.01': /\bentered into\b[^;]{0,200}?\bAgreement and Plan of Merger\b/i,
  '1.05': /incident|unauthori[sz]ed|cyber|access/i,
  '1.03': /chapter|bankruptcy|petition|receiver/i,
  '4.02': /no longer be relied|restat|error/i,
  '5.01': /control|acqui|merger/i,
};

const HEADING = /^[;,.\s]*(?:(?:Departures?|Resignations?|Elections?|Appointments?|Compensatory Arrangements?)\s+of\s+(?:Certain\s+)?(?:Directors?|(?:Principal\s+)?Officers?)(?:\s+(?:or|and)\s+(?:Certain\s+)?(?:Principal\s+)?(?:Officers?|Directors?))?\b|Costs Associated with Exit or Disposal Activities|Material Impairments?|Completion of (?:an )?Acquisition or Disposition of Assets|Material Cybersecurity Incidents?|Non-Reliance on [\s\S]{0,160}?(?:Review|Report)\b|Changes? in Control of (?:the )?Registrant|Bankruptcy or Receivership)[;,.\s]*/i;
const withoutHeading = (s: string): string => { const next = s.replace(HEADING, ''); return next === s ? s : withoutHeading(next); };
/** A line that ends like this goes on in the next one, however that starts. */
export const DANGLING = /\b(?:than|of|to|the|a|an|and|or|in|by|from|with|for|on|at|as|its|our|their|that|which|compared|versus)$/i;
/** Some filings put every phrase in a block of its own, so a line that just stops runs on into the next. A short one is a title. */
const joinLines = (s: string) => s.split('\n').reduce<string[]>((out, line) => {
  const last = out.at(-1);
  const open = last !== undefined && (!/[.:;!?”"]$/.test(last) ? /^[\p{Ll}(“$\d,]/u.test(line) || last.length > 80 || DANGLING.test(last) || /^(?:On|Effective) .*,/.test(last)
    // "appointed Dr. John M." and "of Example Inc.", and the sentence goes on.
    : /(?:^|\s)(?:Mr|Ms|Mrs|Dr|\p{Lu})\.$/u.test(last) || (/\b(?:Inc|Corp|Co|Ltd)\.$/.test(last) && /^[\p{Ll},]/u.test(line)));
  return open ? [...out.slice(0, -1), `${last} ${line}`] : [...out, line];
}, []);
/** Money, a share or a head count: the part of a cost plan people remember. */
const SIZE = /[$€£]\s?\d|\d\s?(?:%|percent)|\d[\d,]*\s+(?:employees|positions|roles|jobs)/i;

/** The complete sentences under each heading of an 8-K item, without the legal pointers. */
export function itemSentences(text: string, code: string): string[][] {
  const heading = new RegExp(`(?:^|\\n)\\s*(?:Section \\d[^\\n]{0,90}?)?Items?\\s*(?:\\d\\.\\d\\d(?:,| and|,? and|\\s*&)\\s*)*${code.replace('.', '\\.\\s*')}\\b[.:\\s–—-]*`, 'gi');
  return [...text.matchAll(heading)].map((m) => {
    const rest = text.slice(m.index + m[0].length);
    const end = rest.search(/\n\s*(?:Item\s*\d+\.\s*\d+|SIGNATURES?\b)/i);
    return joinLines(withoutHeading(rest.slice(0, end < 0 ? 12_000 : end))).flatMap((l) => sentences(clean(withoutHeading(l)).replace(/^\([a-z]\)\s*/, '')))
      .filter((s) => s.length > 40 && /^[“"]?[\p{Lu}\d]/u.test(s) && /[.”"]\d?$/.test(s) && /\s(?:\w+ed|is|are|was|were|has|have|will|may|expects?|includes?)\s/.test(s) && !POINTER.test(s));
  });
}

const BY_SIZE = new Set(['2.05', '2.06']);
/** How well a sentence tells the news of its item. The best is quoted, and the first of equals. */
function rank(s: string, code: string): number {
  const old = KNOWN_BEFORE.test(s) ? 0.5 : 0;
  if (BY_SIZE.has(code)) return (SIZE.test(s) ? 2 : 0) - (/\bsavings\b/i.test(s) ? 1 : 0) - old;
  if (code === '2.01') return (DONE.test(s) ? 2 : /\b(?:complet|consummat)ed\b/i.test(s) ? 1 : 0) - (/^(?:Immediately )?(?:Prior to|Before|Following|After|Upon|As a result|Pursuant to|In accordance with)\b/i.test(s) ? 1.5 : 0)
    // What the holders of shares or units got is not what was bought.
    - (/\b(?:holders?|unitholders|stockholders|shareholders)\b[^.;]{0,60}\b(?:redeem|receiv|exchang|entitled|elect)/i.test(s) ? 1 : 0) - old;
  if (code !== '5.02') return -old;
  const plain = s.replace(TERMS, '');
  // Who, which job, coming or going. Pay comes after that, and riders last.
  return (MOVE.test(plain) && !isHypothetical(plain) ? (JOB.test(plain) ? 3 : 2) - (PAY.test(plain) ? 1 : 0) - (SURNAME.test(s) ? 0.25 : 0) - old : 0) - (RIDER.test(s) ? 1.5 : 0) - (PRONOUN.test(s) ? 1 : 0);
}
const TOP_JOBS = [/chief executive|\bCEO\b/i, /chief financial|\bCFO\b/i];

const DAY = '(?:January|February|March|April|May|June|July|August|September|October|November|December) \\d{1,2}, 20\\d\\d';
/** "effective as of the Transition Date": the filing says once which day that is, in brackets that are cut out of the quote. */
function withDates(quote: string, text: string): string {
  const told = new Set<string>();
  return quote.replace(/\bthe ((?:\p{Lu}[\p{L}-]* ){1,3}Date)\b/gu, (whole, term: string) => {
    const day = new RegExp(`(${DAY}),?\\s*\\((?:the|such date,?(?: the)?)?\\s*[“"]${term}[”"]|[“"]${term}[”"]\\)? (?:means|is|will be) (${DAY})`).exec(text);
    if (!day || told.has(term)) return whole;
    told.add(term);
    return `${whole} [${day[1] ?? day[2]}]`;
  });
}

/** The sentence after the heading of an 8-K item that tells the news, or two short ones. */
export function itemQuote(text: string, code: string): string | null {
  // The day a change takes effect comes late in these sentences.
  const longest = code === '5.02' || code === '1.01' ? MAX_SAID : MAX_QUOTE;
  const cut = (s: string) => { const short = shorten(s, longest); return TURNS.test(s.slice(short.length - 1)) ? s : short; };
  const show = (s: string) => cut(withDates(s, text)).replace(/([.”])\d$/, '$1');
  for (const said of itemSentences(text, code)) {
    // "At that time, the Board had not yet..." goes on with an old story.
    const telling = said.filter((s) => (TELLING[code]?.test(s) ?? true) && !RETOLD.test(s) && !/^At (?:that|the) time\b/.test(s) && !(code === '5.02' && (isConditional(s) || NO_NEWS.test(s))));
    if (telling.length === 0) continue;
    const best = telling.reduce((top, s) => (rank(s, code) > rank(top, code) ? s : top));
    // "In connection with this announcement" needs the sentence that says what was announced.
    const first = /^(?:In connection with|As part of|As a result of) (?:this|these|the foregoing)\b/.test(best)
      ? said.slice(0, said.indexOf(best)).reverse().find((s) => /\bannounc|\bcommitted to\b|\bapproved an?\b|\bwill (?:close|end|reduce|cut|exit|shut)\b/i.test(s)) ?? said[said.indexOf(best) - 1] : code === '5.02' && PRONOUN.test(best) ? said[said.indexOf(best) - 1] : undefined;
    if (code === '5.02' && PRONOUN.test(best) && (!first || PRONOUN.test(first))) continue;
    if (first && !RETOLD.test(first)) return show(first.length + best.length < MAX_QUOTE - 20 ? `${first} ${best}` : first);
    const after = telling.filter((s) => said.indexOf(s) > said.indexOf(best) && (code !== '5.02' || rank(s, code) >= 1.75));
    // Who follows in the same job belongs to who leaves it.
    const next = after.find((s) => code === '5.02' && rank(s, code) >= 2.5 && best.length + s.length < MAX_SAID && TOP_JOBS.some((job) => job.test(best) && job.test(s)))
      ?? after.find((s) => s === said[said.indexOf(best) + 1] && best.length + s.length < MAX_QUOTE - 20);
    return show(next ? `${best} ${next}` : best);
  }
  return null;
}

/** The press release among the files of a results filing. Slide decks and data tables are not what people read. `main` is the form itself. */
export function pickRelease(files: string[], main = ''): string | null {
  // "abc-20261101.htm" is a form. "Deck" at the start is the name of a company.
  const pages = files.filter((f) => /\.html?$/i.test(f) && f !== main && !/^R\d+\.htm|index|presentation|slide|.deck|supplement|^[a-z.]{1,8}-\d{8}(?:x?8-?k\w*)?\.htm/i.test(f));
  // Etsy names its letter and its data tables "exhibit992...": 99.2 is not the release.
  for (const re of [/release/i, /ex[-_a-z]*99[-_.dx]?0?1(?!\d)/i, /99[-_.]?1(?!\d{2})/, /letter/i, /ex[-_a-z]*99(?![-_.]?[2-9])/i, /earn/i]) {
    const hit = pages.find((f) => re.test(f));
    if (hit) return hit;
  }
  // Delta's is called "deltaairlinesannouncessept.htm". With nothing else in the folder, that is the one.
  return pages.length === 1 ? pages[0] : null;
}
