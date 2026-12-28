import { coreName, escaped } from '@/lib/agents/text';
import type { FactKind } from './brief-copy';
import { DAY } from './words';

/** Reads a leadership filing: whose job it is, how the person left, who takes over and when. When unsure, it claims less. */
export interface Leadership {
  kind: FactKind;
  how: 'forced' | 'sudden' | 'planned' | null;
  successor: { name: string; interim: boolean } | null;
  /** The day it takes effect. A loose date such as "early 2027" counts as its last day. */
  effect: number | null;
  /** It is still to come, and the filing gives no day. */
  pending: boolean;
}

const CHIEF_EXECUTIVE = '(?:[Cc]hief [Ee]xecutive(?: [Oo]fficer|(?! [Oo]fficer))|CEO)';
const CHIEF_FINANCIAL = '(?:[Cc]hief [Ff]inancial [Oo]fficer|CFO)';
const REGION = 'North|South|Latin|Asia|Europe|EMEA|Americas?|International|U[.․]?S[.․]?|China|India|Global';
const LEGAL_FORM = 'Inc|Incorporated|Corp|Corporation|Company|Co|Group|Holdings|plc|Ltd';
/** What may follow a title and a comma without naming a division: another title, a person, a date. */
const NOT_A_UNIT = 'Chief|President|Vice|Senior|Executive|Chair\\w*|Director|Treasurer|Secretary|General Counsel|Principal|Controller|Head|Interim|Member|Mr|Ms|Mrs|Dr|Effective|January|February|March|April|May|June|July|August|September|October|November|December';
const PAY = /award|compensation|deferred|retention|severance|bonus|incentive|salary|equity|stock option|\bplan\b/i;
/** Somebody comes or goes, said so plainly that a word about pay next to it does not matter. */
const PLAIN_MOVE = /\b(?:appointed|appointment (?:as|of)|interim (?=chief|president|C[EF]O)|named (?!executive)|resign(?:s|ed|ing)?|retir(?:es?|ed|ing)|(?:separation|retirement|transition) (?:agreement|date)|[’']s (?:separation|retirement|departure|resignation)|step(?:s|ped|ping)? (?:down|aside)|elected|ceas(?:e|es|ed|ing) (?:to (?:serve|be)|serving|being)|(?:leave|leaves|leaving|left) (?:the Company|her|his|their|its)|died|pass(?:ed|es|ing) away)\b/i;
const MOVE = /appoint|elect|succe(?:ed|ssor)|retir|resign|transition|depart|terminat\w+ (?:of )?(?:[\w.․’']+ ){0,4}employment|will (?:become|serve)|not (?:to )?stand/i;
/** Someone is dismissed "from" or "as" something. A plan is terminated too, and that is about pay. */
export const DISMISSED = /\b(?:terminated|removed|dismissed|ousted) (?:(?!\b(?:plan|agreement|award|program)\b)[^.;]){0,60}?\b(?:from|as) (?!of\b)/i;
export const DIED = /\b(?:died|passed away|passing away|death|passing) ?/i;

/** The dot of "Inc.", "Jr." or an initial ends no sentence. It gets a look-alike that the rules below do not stop at. */
const DOT = '․';
const softDots = (text: string) => text.replace(/\b(Mrs?|Ms|Messrs|Dr)\./g, `$1${DOT}`)
  .replace(/(?<![\p{L}\d])(Inc|Corp|Cos?|Ltd|Jr|Sr|St|\p{Lu}(?:․\p{Lu})?)\.(?!\s*$|\s+(?:The|On|In|As|He|She|His|Her|Mr|Ms|Mrs|Dr|This|It|Its|Upon|Under|Effective)\b)/gu, `$1${DOT}`)
  .replace(/(?<=[\p{Lu}]․\p{Lu})\.(?=[\s,])/gu, DOT);

/** The filing without what is said about other jobs: a boss, an old job, a job at another company. */
function withoutOthers(said: string, name: string, legalName: string): string {
  const legalWords = legalName.split(/[\s,]+/).filter((w) => /^\p{L}+$/u.test(w)).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
  const longer = [LEGAL_FORM, ...legalWords].join('|');
  let quote = softDots(said).replace(/,? (?:who (?:will )?)?report(?:s|ing)? (?:directly )?to [^.;]*/g, '')
    // "Special Advisor to the Chief Executive Officer" and "Deputy Chief Executive Officer" are other jobs.
    .replace(new RegExp(`\\b([Aa]dvis[eo]r|[Aa]ssistant|[Cc]ounsel(?:or)?|[Dd]eputy|[Cc]hief of [Ss]taff)(?: (?:to|of|for))?(?: (?:the|its|our|new|[Ii]ncoming|[\\p{L}]+[’']s|Group|President and|Chair\\w* and)){0,4} (?:${CHIEF_EXECUTIVE}|${CHIEF_FINANCIAL})`, 'gu'), '$1')
    .replace(/,? who (?:has |had |have |previously |formerly |most recently |currently )*(?:serve[sd]|was|is|held|been)\b[^,.;]*/g, '')
    // "retired Chief Executive Officer and Chairman of Acme Corp.": what somebody used to be.
    .replace(/,? (?:the |a )?(?:[Rr]etired|[Ff]ormer|[Ff]ormerly|[Pp]reviously|[Ee]x-?) ?(?=Chief|C[EF]O|Chair|President|Vice|Executive|Senior)[^,;]*?(?=[,;]|\.?$| (?:as|to|and (?:as|to|will|has|was)) )/g, '')
    // "elected Jane Doe, Chief Executive Officer of Acme, as a director": the new job comes after "as".
    .replace(/((?:[Aa]ppoint|[Ee]lect|[Nn]am)(?:s|es|ed|ing|ment of)? [^,;]{1,80}), [^;]{1,160}?,(?= (?:as|to serve as|to (?:the|its|our|[\w.․&’]+’s?)(?: [\w.․&’]+){0,3} Board)\b)/g, '$1');
  // "of Walmart" and ", Walmart Inc." are the company, "of Walmart U.S." is a part of it.
  for (const own of new Set([name, coreName(legalWords.join(' '))].filter(Boolean))) {
    quote = quote.replaceAll(new RegExp(`(?: (?:of|at|for)|(?<=Officer|Executive|CEO|CFO),)(?: [Tt]he)? ${escaped(own)}(?=(?:,? (?:${longer}|&)\\b[.․]?)*(?!\\s\\p{Lu}))(?!\\s(?!${longer}|&)\\p{Lu})`, 'gu'), ' of the Company');
  }
  return quote;
}

/** Whose job it is. The title has to be the one changing hands at this company. */
function kindOf(quote: string): FactKind {
  const plainly = DISMISSED.test(quote) || PLAIN_MOVE.test(quote);
  if (!plainly && PAY.test(quote)) return 'pay';
  if (!plainly && !MOVE.test(quote)) return 'unread';
  const elsewhere = `(?! (?:of|at) (?!(?:the|our|its) (?:Company|Firm|Corporation|Registrant)))(?! for \\p{Lu})(?! and (?:[\\p{L}-]+ ){1,3}(?:of|at|for) (?!the\\b)\\p{Lu})(?![\\s,–—-]*(?:${REGION})(?![\\p{L}\\d]))`;
  // ", Old Navy" is a division. After "the Company’s" the comma is followed by the person who has the job.
  const unit = `(?:(?<=(?:[’']s|\\b[Oo]ur|\\b[Ii]ts|\\b[Tt]he) (?:(?:[Cc]hairman|[Pp]resident|[Ii]nterim|[Cc]urrent|and),? )*${'TITLE'})|(?!, (?:the )?(?!(?:${NOT_A_UNIT})\\b)\\p{Lu}))`;
  const arriving = `(?:(?<!${/\b(?:died|passed away)\b/i.test(quote) ? 'never ' : 'serv(?:ed|es|ing) '})\\bas|\\b(?:appointed|named|elected|become)|\\b(?:role|position|office|retirement|resignation|departure|appointment|transition|death|passing) of|\\bnew|\\bceas\\w+ (?:to (?:serve|be)|serving|being)(?: as)?)`;
  // "Jane Doe, Chief Financial Officer, will retire": no other job or person may be named in between, and it is not the board she leaves.
  const leaving = '(?:(?!Chief|President|Officer|that (?:M[rs]+․ )?\\p{Lu})[^.;]){0,120}\\b(?:retir|resign|step(?:s|ped|ping)? (?:down|aside)|depart|dismiss|ceas|leav(?:e|es|ing)\\b|left\\b|died\\b|pass(?:ed|es|ing) away|(?:was|been|is) (?:terminat|remov|oust))(?!\\w* (?:from|off) (?:[\\p{L}’\']+ ){0,3}Board\\b)';
  const changesHands = (title: string) => {
    const here = `${title}${unit.replace('TITLE', title)}${elsewhere}`;
    return new RegExp(`${arriving} (?:(?!(?:to|for|with|by)\\b)[\\p{L}\\d()“”"․’'&-]+,? ){0,8}?${here}|${here}${leaving}`, 'u').test(quote);
  };
  if (changesHands(CHIEF_EXECUTIVE)) return 'ceo';
  if (changesHands(CHIEF_FINANCIAL)) return 'cfo';
  if (/accounting officer|controller/i.test(quote)) return 'finance_role';
  return /(?:as an?|as a new|an) (?:\w+ ){0,3}director|members? of (?:the|its) Board|, an? (?:Class \w+ |independent |non-executive )?director\b|size of (?:the|its) Board|to the (?:[\w&.․-]+ ){0,3}Board|from (?:the|its|our) (?:Company’s )?Board|serve on (?:the|its) Board|appointed (?:[\w.․’'-]+ ){1,8}to (?:the|its) (?:[\w,&-]+ ){1,6}Committee\b|Fill the resulting vacancy|elected .{0,80} as a director|not (?:to )?stand/i.test(quote) ? 'board' : 'executive';
}

/** From the filing's own words. A reason comes before a day, and a day before a plan. */
function howOf(quote: string, effect: number | null, published: number): Leadership['how'] {
  // "is not due to any disagreement" gives no reason.
  const text = quote.replace(/\bnot\b[^,.;]{0,60}\b(?:due|relat|result|because|involv)[^.;]*/gi, '');
  if (DISMISSED.test(text) || /\b(?:violat(?:ed|ion|ions|ing)|misconduct|wrongdoing|breach(?:ed|es)? of|(?<!without )cause\b(?=,| ?\.|$| (?:as|effective))|investigation|at the request of the (?:Board|Company)|(?:asked|required) (?:him |her )?to (?:resign|leave|step down)|terminated (?:his|her|the) employment|employment (?:was|has been) terminated)\b/i.test(text)) return 'forced';
  if (DIED.test(text)) return 'sudden';
  if (/succession (?:plan|process)|planned (?:retirement|transition|succession|departure)|orderly transition/i.test(text)) return 'planned';
  // A successor who starts at once says nothing about how the last one left.
  if (/\b(?:resign|retir|step\w* (?:down|aside)|ceas|depart|leav|left)/i.test(text) && /\bimmediately\b|with immediate effect|unexpectedly/i.test(text) && !/\b(?:appoint|elect|nam)(?:ed|s|ing|ment)\b[^.;]{0,160}\bimmediate/i.test(text)) return 'sudden';
  return /\b(?:plans?|inten(?:ds?|t|tion)|decision|decided|will|is|was|to) (?:to )?(?:retire|retiring)\b|\b(?:plans?|intends?|intention) to (?:resign|leave|step down)\b/i.test(text) || (effect !== null && effect - published >= 30 * DAY) ? 'planned' : null;
}

/** Who takes the job, when the filing says so in one breath with the title. */
function successorOf(quote: string, title: string): Leadership['successor'] {
  const word = '(?!(?:Chief|President|Executive|Senior|Vice|Interim|Acting|Chair\\w*|C[EF]O|Board|Company|Corporation|Director|Officer|The|He|She|They|On|In|As|It|Effective)(?![\\p{L}]))\\p{Lu}[\\p{L}’\'․-]*';
  const person = `((?:(?:M[rs]+|Dr)․ )?${word}(?: \\([^)]{1,20}\\)| [“"][^”"]{1,20}[”"]| (?:de|van|von|der|la|del|di|da)(?= )| ${word}){0,4}(?:,? [JS]r․)?)`;
  const job = `(?:[\\p{L}’'&․-]+,? ){0,10}?${title}`;
  const between = `(?:(?!\\b(?:[Cc]ommittee|search|find)\\b| and (?!C[EF]O|Chief|President)\\p{Lu}[^.;]{0,60} (?:as|to)\\b)[^.;]){0,200}?`;
  const m = [
    `\\b(?:[Aa]ppoint(?:ed|s|ment of)|[Ee]lect(?:ed|s|ion of)|[Nn]am(?:ed|es|ing)|[Dd]esignated|[Pp]romot(?:ed|ion of)) (?:(?:the|its|our)(?: [\\p{L}’'-]+){0,8}, )?${person}${between}${title}`,
    `${person}(?:, (?:(?!\\bthat\\b)[^.;]){1,120}?,)? (?:will|to|is to|would|has agreed to) (?:(?:succeed|replace) (?![^.;]{0,80}\\bas (?!${job}))|(?:become|assume the role of|serve as|be) ${job})`,
    `${person}(?:, (?:(?!\\bthat\\b)[^.;]){1,120}?,)? (?:was|has been|is being) (?:appointed|named|elected|promoted)[^.;]{0,60}?${title}`,
    `${person} (?:appointment|election|promotion) as ${job}`,
  ].map((p) => new RegExp(p, 'u').exec(quote)).find((x) => x && !/^[^.;]{0,30}\b(?:until|through|in (?:\w+ )?(?:19|20)\d\d)\b/.test(quote.slice(x.index + x[0].length)));
  if (!m) return null;
  const name = m[1].replace(/ \([^)]*\)| [“"][^”"]*[”"]/g, '').replace(/[’']s$/, '').replaceAll(DOT, '.');
  return { name, interim: new RegExp(`\\b(?:[Ii]nterim|[Aa]cting)(?:,? [\\p{L}&]+){0,5}?,? ${title}|interim basis`, 'u').test(quote) };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WHEN = new RegExp(`\\b(?:(${MONTHS.join('|')})(?: (\\d{1,2}),)? |(early|mid|late)[- ](?:in )?|(?:(first|second|third|fourth) quarter (?:of )?(?:fiscal (?:year )?)?)|(end of ))(20\\d\\d)\\b`, 'gi');
/** The first day after "effective", or else the first one after the filing. */
function effectOf(quote: string, published: number): number | null {
  const days = [...quote.matchAll(WHEN)].map((m) => {
    const [, month, date, part, quarter, , year] = m;
    const at = MONTHS.findIndex((x) => x.toLowerCase() === month?.toLowerCase());
    const last = part ? { early: 3, mid: 6, late: 12 }[part.toLowerCase()]! : quarter ? 3 * (['first', 'second', 'third', 'fourth'].indexOf(quarter.toLowerCase()) + 1) : month ? at + 1 : 12;
    return { index: m.index, ms: date ? Date.UTC(Number(year), at, Number(date)) : Date.UTC(Number(year), last, 0) };
  });
  const from = quote.search(/\beffective\b(?! (?:immediately|upon))/i);
  return (days.find((d) => from >= 0 && d.index > from && d.index - from <= 90) ?? days.find((d) => d.ms > published))?.ms ?? null;
}

export function readLeadership(said: string | undefined, { name = '', legalName = '', published = '' }: { name?: string; legalName?: string; published?: string } = {}): Leadership {
  if (!said) return { kind: 'executive', how: null, successor: null, effect: null, pending: false };
  const quote = withoutOthers(said, name, legalName);
  const kind = kindOf(quote);
  if (kind === 'pay' || kind === 'unread') return { kind, how: null, successor: null, effect: null, pending: false };
  const at = Date.parse(published);
  const effect = effectOf(said, Number.isFinite(at) ? at : Infinity);
  return {
    kind, effect, how: howOf(quote, effect, Number.isFinite(at) ? at : Infinity),
    successor: kind === 'ceo' || kind === 'cfo' ? successorOf(quote, kind === 'ceo' ? CHIEF_EXECUTIVE : CHIEF_FINANCIAL) : null,
    pending: effect === null && /\b(?:will|plans? to|intends? to|intention to) (?:\w+ )?(?:succeed|step down|retire|resign|become|depart|leave|transition|assume|join)\b|\bis (?:retiring|leaving)\b|\bto succeed\b|\b(?:Effective|Transition|Retirement) Date\b/.test(quote),
  };
}
export const leadershipKind = (said: string | undefined, name = '', legalName = ''): FactKind => readLeadership(said, { name, legalName }).kind;
/** Tells the one who leaves from the one who comes. */
export const surname = (name: string) => name.replace(/,? [JS]r\.$/, '').split(' ').at(-1)!;
